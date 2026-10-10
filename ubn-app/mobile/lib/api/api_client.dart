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
  Future<(String, Account)> login(String email, String password) async {
    final j = await _send('POST', '/auth/login', body: {'email': email, 'password': password});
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

  // ── Participante ─────────────────────────────────────────────────────────
  Future<String> myQr() async => (await _send('GET', '/me/qr'))['qr'] as String;
  Future<String> rotateQr() async => (await _send('POST', '/me/qr/rotate'))['qr'] as String;

  Future<Account> updateProfile(Map<String, dynamic> data) async =>
      Account.fromJson((await _send('PATCH', '/me/profile', body: data))['account']);

  Future<Map<String, dynamic>> myActivity() async => (await _send('GET', '/me/activity')) as Map<String, dynamic>;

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

  // ── Staff ────────────────────────────────────────────────────────────────
  Future<ScanResult> staffCheckin(Map<String, dynamic> data) async =>
      ScanResult.fromJson(await _send('POST', '/staff/checkins', body: data));

  Future<List<Company>> staffCompanies(String status) async {
    final j = await _send('GET', '/staff/companies', query: {'status': status});
    return (j['companies'] as List).map((c) => Company.fromJson(c)).toList();
  }

  Future<void> approveCompany(int id) => _send('POST', '/staff/companies/$id/approve', body: {});
  Future<void> rejectCompany(int id, String note) => _send('POST', '/staff/companies/$id/reject', body: {'note': note});

  Future<Dashboard> dashboard() async => Dashboard.fromJson(await _send('GET', '/staff/dashboard'));

  Future<List<Participant>> absent({String? day}) async {
    final j = await _send('GET', '/staff/absent', query: {if (day != null) 'day': day, 'limit': '500'});
    return (j['participants'] as List).map((p) => Participant.fromJson(p)).toList();
  }

  /// Envia uma leitura guardada na fila offline (o tipo decide a rota).
  Future<ScanResult> sendQueued(String kind, Map<String, dynamic> data) =>
      kind == 'checkin' ? staffCheckin(data) : companyScan(data);
}
