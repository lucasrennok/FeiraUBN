import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';
import 'models.dart';

/// Erro HTTP vindo da API (4xx/5xx). `code` é o campo `error` da resposta.
class ApiException implements Exception {
  final int status;
  final String code;
  final String message;
  final List<String> fieldErrors;

  ApiException(this.status, this.code, this.message, [this.fieldErrors = const []]);

  @override
  String toString() => fieldErrors.isEmpty ? message : '$message: ${fieldErrors.join('; ')}';
}

/// Sem conexão com a API (rede caiu, servidor fora). Leituras de QR que
/// falham assim vão para a fila offline.
class OfflineException implements Exception {
  final Object cause;
  OfflineException(this.cause);
  @override
  String toString() => 'Sem conexão com o servidor';
}

class ApiClient {
  ApiClient({http.Client? client, String? baseUrl})
      : _client = client ?? http.Client(),
        _base = (baseUrl ?? apiUrl).replaceAll(RegExp(r'/+$'), '');

  final http.Client _client;
  final String _base;
  String? token;

  /// Chamado quando a API responde 401 numa chamada autenticada (sessão
  /// expirada ou revogada) — a Session volta para a tela de login.
  void Function()? onUnauthorized;

  static const _timeout = Duration(seconds: 12);

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  Future<dynamic> _send(String method, String path, {Object? body, Map<String, String>? query}) async {
    final uri = Uri.parse('$_base$path').replace(queryParameters: query);
    http.Response res;
    try {
      final req = http.Request(method, uri)..headers.addAll(_headers);
      if (body != null) req.body = jsonEncode(body);
      final streamed = await _client.send(req).timeout(_timeout);
      res = await http.Response.fromStream(streamed);
    } on TimeoutException catch (e) {
      throw OfflineException(e);
    } on http.ClientException catch (e) {
      throw OfflineException(e);
    } catch (e) {
      // SocketException/HandshakeException etc. (dart:io não existe no Web).
      throw OfflineException(e);
    }

    if (res.statusCode == 204) return null;
    dynamic data;
    try {
      data = res.body.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      data = null;
    }
    if (res.statusCode >= 200 && res.statusCode < 300) return data;

    if (res.statusCode == 401 && token != null && !path.startsWith('/auth/')) {
      onUnauthorized?.call();
    }
    final map = data is Map<String, dynamic> ? data : <String, dynamic>{};
    final fields = (map['fields'] is List)
        ? (map['fields'] as List).map((f) => '${f['path']}: ${f['message']}').toList()
        : <String>[];
    throw ApiException(
      res.statusCode,
      (map['error'] ?? 'http_${res.statusCode}') as String,
      (map['message'] ?? 'Erro ${res.statusCode}') as String,
      fields,
    );
  }

  // ── Autenticação ─────────────────────────────────────────────────────────
  /// `login` = e-mail ou usuário (funcionários de empresa entram com usuário).
  Future<(String, Account)> login(String login, String password) async {
    final j = await _send('POST', '/auth/login', body: {'login': login, 'password': password});
    return (j['token'] as String, Account.fromJson(j['account']));
  }

  Future<(String, Account)> registerParticipant(Map<String, dynamic> data) async {
    final j = await _send('POST', '/auth/register/participant', body: data);
    return (j['token'] as String, Account.fromJson(j['account']));
  }

  Future<(String, Account)> registerCompany(Map<String, dynamic> data) async {
    final j = await _send('POST', '/auth/register/company', body: data);
    return (j['token'] as String, Account.fromJson(j['account']));
  }

  Future<void> logout() => _send('POST', '/auth/logout');

  Future<Account> me() async => Account.fromJson((await _send('GET', '/me'))['account']);

  // ── Termo de Aceite ──────────────────────────────────────────────────────
  Future<Terms> terms() async => Terms.fromJson((await _send('GET', '/auth/terms'))['terms']);

  Future<Account> acceptTerms(String version) async =>
      Account.fromJson((await _send('POST', '/me/terms/accept', body: {'version': version}))['account']);

  Future<void> changePassword(String current, String next) async {
    final j = await _send('POST', '/me/password', body: {'currentPassword': current, 'newPassword': next});
    // A troca derruba as outras sessões e devolve um token novo para este aparelho.
    token = j['token'] as String;
  }

  // ── Participante ─────────────────────────────────────────────────────────
  Future<String> myQr() async => (await _send('GET', '/me/qr'))['qr'] as String;

  /// Gera um QR novo (o anterior, inclusive o do e-mail do cadastro, para de valer).
  Future<String> rotateQr() async => (await _send('POST', '/me/qr/rotate'))['qr'] as String;

  /// QR Code de entrada em arquivo. `format`: png | pdf.
  Future<DownloadedFile> qrFile(String format) async {
    final j = await _send('GET', '/me/qr/file', query: {'format': format});
    return DownloadedFile(
      fileName: j['fileName'] as String,
      mimeType: j['mimeType'] as String,
      bytes: base64Decode(j['data'] as String),
    );
  }

  /// Primeiro acesso com cadastro incompleto: manda os obrigatórios que faltam.
  Future<Account> completeProfile(Map<String, dynamic> data) async =>
      Account.fromJson((await _send('POST', '/me/complete-profile', body: data))['account']);

  Future<Account> updateProfile(Map<String, dynamic> data) async =>
      Account.fromJson((await _send('PATCH', '/me/profile', body: data))['account']);

  Future<Map<String, dynamic>> myActivity() async => (await _send('GET', '/me/activity')) as Map<String, dynamic>;

  // ── Mapa e missões do participante ───────────────────────────────────────
  Future<EventMapData> myStands() async {
    final j = await _send('GET', '/me/stands');
    return EventMapData(
      imageUrl: j['imageUrl'] as String?,
      stands: (j['stands'] as List).map((s) => StandInfo.fromJson(s as Map<String, dynamic>)).toList(),
    );
  }

  Future<void> saveStandNote(int companyId, {String? note, bool? wantToVisit}) =>
      _send('PUT', '/me/stands/$companyId', body: {
        if (note != null) 'note': note,
        if (wantToVisit != null) 'wantToVisit': wantToVisit,
      });

  Future<List<Mission>> myMissions() async {
    final j = await _send('GET', '/me/missions');
    return (j['missions'] as List).map((m) => Mission.fromJson(m as Map<String, dynamic>)).toList();
  }

  /// Planta do evento (qualquer conta): imagem e estandes com posição.
  Future<EventMapData> eventMap() async {
    final j = await _send('GET', '/event/map');
    return EventMapData(
      imageUrl: j['imageUrl'] as String?,
      stands:
          (j['stands'] as List).map((c) => StandInfo(company: Company.fromJson(c as Map<String, dynamic>))).toList(),
    );
  }

  // ── Vitrine ──────────────────────────────────────────────────────────────
  Future<List<Company>> companies({String? q}) async {
    final j = await _send('GET', '/companies', query: q == null || q.isEmpty ? null : {'q': q});
    return (j['companies'] as List).map((c) => Company.fromJson(c)).toList();
  }

  // ── Empresa ──────────────────────────────────────────────────────────────
  Future<ScanResult> companyScan(Map<String, dynamic> data) async =>
      ScanResult.fromJson(await _send('POST', '/company/scans', body: data));

  Future<List<InterestEntry>> interests() async {
    final j = await _send('GET', '/company/interests');
    return (j['interests'] as List).map((i) => InterestEntry.fromJson(i)).toList();
  }

  Future<void> updateInterest(int id, {String? note, int? rating}) =>
      _send('PATCH', '/company/interests/$id', body: {'note': note, 'rating': rating});

  Future<void> deleteInterest(int id) => _send('DELETE', '/company/interests/$id');

  Future<Company> updateCompanyProfile(Map<String, dynamic> data) async =>
      Company.fromJson((await _send('PATCH', '/company/profile', body: data))['company']);

  // Funcionários (só a conta principal).
  Future<List<Member>> members() async {
    final j = await _send('GET', '/company/members');
    return (j['members'] as List).map((m) => Member.fromJson(m as Map<String, dynamic>)).toList();
  }

  Future<Member> createMember(Map<String, dynamic> data) async =>
      Member.fromJson((await _send('POST', '/company/members', body: data))['member']);

  Future<Member> updateMember(int id, Map<String, dynamic> data) async =>
      Member.fromJson((await _send('PATCH', '/company/members/$id', body: data))['member']);

  Future<void> resetMemberPassword(int id, String password) =>
      _send('POST', '/company/members/$id/password', body: {'password': password});

  // Sorteios.
  Future<RaffleBoard> raffles() async => RaffleBoard.fromJson(await _send('GET', '/company/raffles'));

  Future<Raffle> drawRaffle({required String title, String? prize, required int count}) async {
    final j = await _send('POST', '/company/raffles', body: {'title': title, 'prize': prize, 'count': count});
    return Raffle.fromJson(j['raffle'] as Map<String, dynamic>);
  }

  // Exportação protegida por senha. `format`: xlsx | csv.
  Future<ExportFile> exportCompanyInterests(String format) async =>
      _exportFile(await _send('POST', '/company/exports', body: {'format': format}));

  /// Mailing do evento (só para empresas que a organização liberou). Traz
  /// os participantes que aceitaram o Termo de Aceite atual.
  Future<ExportFile> exportCompanyMailing(String format) async =>
      _exportFile(await _send('POST', '/company/exports', body: {'format': format, 'dataset': 'participants'}));

  Future<ExportFile> exportStaff(String dataset, String format) async =>
      _exportFile(await _send('POST', '/staff/exports', body: {'dataset': dataset, 'format': format}));

  ExportFile _exportFile(dynamic j) => ExportFile(
        fileName: j['fileName'] as String,
        mimeType: j['mimeType'] as String,
        rows: (j['rows'] as num).toInt(),
        password: j['password'] as String,
        bytes: base64Decode(j['data'] as String),
      );

  // ── Staff ────────────────────────────────────────────────────────────────
  Future<ScanResult> staffCheckin(Map<String, dynamic> data) async =>
      ScanResult.fromJson(await _send('POST', '/staff/checkins', body: data));

  Future<List<Company>> staffCompanies(String status) async {
    final j = await _send('GET', '/staff/companies', query: {'status': status});
    return (j['companies'] as List).map((c) => Company.fromJson(c)).toList();
  }

  /// Staff cadastra uma empresa já aprovada (e, se pedir, o login dela).
  Future<Company> staffCreateCompany(Map<String, dynamic> data) async =>
      Company.fromJson((await _send('POST', '/staff/companies', body: data))['company']);

  /// Salva quem pode exportar o mailing: a lista enviada é a lista final
  /// (empresas fora dela perdem a permissão). Devolve as empresas aprovadas.
  Future<List<Company>> setMailingAccess(List<int> companyIds) async {
    final j = await _send('PUT', '/staff/companies/mailing-access', body: {'companyIds': companyIds});
    return (j['companies'] as List).map((c) => Company.fromJson(c)).toList();
  }

  Future<void> approveCompany(int id) => _send('POST', '/staff/companies/$id/approve', body: {});
  Future<void> rejectCompany(int id, String note) => _send('POST', '/staff/companies/$id/reject', body: {'note': note});

  Future<Dashboard> dashboard() async => Dashboard.fromJson(await _send('GET', '/staff/dashboard'));

  // Missões (staff).
  Future<List<Mission>> staffMissions() async {
    final j = await _send('GET', '/staff/missions');
    return (j['missions'] as List).map((m) => Mission.fromJson(m as Map<String, dynamic>)).toList();
  }

  Future<void> saveMission(int? id, Map<String, dynamic> data) =>
      id == null ? _send('POST', '/staff/missions', body: data) : _send('PATCH', '/staff/missions/$id', body: data);

  Future<void> deleteMission(int id) => _send('DELETE', '/staff/missions/$id');

  Future<List<MissionCompletion>> missionCompletions(int id) async {
    final j = await _send('GET', '/staff/missions/$id/completions');
    return (j['completions'] as List).map((c) => MissionCompletion.fromJson(c as Map<String, dynamic>)).toList();
  }

  Future<RewardLookup> rewardLookup(String qr) async =>
      RewardLookup.fromJson(await _send('POST', '/staff/rewards/lookup', body: {'qr': qr}));

  /// Entrega o prêmio. Devolve `redeemed` ou `already_redeemed`.
  Future<String> redeemMission(int missionId, String qr) async =>
      (await _send('POST', '/staff/missions/$missionId/redeem', body: {'qr': qr}))['result'] as String;

  // Mapa (staff).
  Future<void> setEventMapImage(String? url) => _send('PUT', '/staff/event-map', body: {'imageUrl': url ?? ''});

  Future<void> setStandPosition(int companyId, double? x, double? y) =>
      _send('PATCH', '/staff/companies/$companyId', body: {'mapX': x, 'mapY': y});

  Future<List<Participant>> absent({String? day}) async {
    final j = await _send('GET', '/staff/absent', query: {if (day != null) 'day': day, 'limit': '500'});
    return (j['participants'] as List).map((p) => Participant.fromJson(p)).toList();
  }

  /// Envia uma leitura guardada na fila offline (o tipo decide a rota).
  Future<ScanResult> sendQueued(String kind, Map<String, dynamic> data) =>
      kind == 'checkin' ? staffCheckin(data) : companyScan(data);
}
