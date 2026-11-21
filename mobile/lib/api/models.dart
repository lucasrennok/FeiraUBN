// Modelos que espelham as respostas da API (ubn-app-api, /api/v1).

DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse(v.toString())?.toLocal();
int _int(dynamic v) => v is int ? v : int.tryParse('${v ?? 0}') ?? 0;
double? _double(dynamic v) => v == null ? null : (v is num ? v.toDouble() : double.tryParse('$v'));

/// dd/mm hh:mm no horário do aparelho.
String formatDateTime(DateTime? d) {
  if (d == null) return '';
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)}/${two(d.month)} ${two(d.hour)}:${two(d.minute)}';
}

/// Etnia (raça/cor) nas categorias do IBGE. Chave enviada à API -> rótulo.
const Map<String, String> ethnicities = {
  'branca': 'Branca',
  'preta': 'Preta',
  'parda': 'Parda',
  'amarela': 'Amarela',
  'indigena': 'Indígena',
  'nao_informar': 'Prefiro não informar',
};

class Participant {
  final int id;
  final int? badgeId;
  final String name;
  final String? email;
  final String? phone;
  final String? university;
  final String? course;
  final String? linkedinUrl;

  /// Autodeclaração (categorias do IBGE); veja [ethnicities].
  final String? ethnicity;

  /// O CPF nunca volta da API; só se ele já foi informado.
  final bool hasCpf;

  /// Obrigatórios que faltam: ethnicity | course | phone | cpf.
  final List<String> missingFields;

  Participant({
    this.ethnicity,
    this.hasCpf = false,
    this.missingFields = const [],
    required this.id,
    this.badgeId,
    required this.name,
    this.email,
    this.phone,
    this.university,
    this.course,
    this.linkedinUrl,
  });

  factory Participant.fromJson(Map<String, dynamic> j) => Participant(
        id: _int(j['id']),
        badgeId: j['badgeId'] as int?,
        name: (j['name'] ?? '') as String,
        email: j['email'] as String?,
        phone: j['phone'] as String?,
        university: j['university'] as String?,
        course: j['course'] as String?,
        linkedinUrl: j['linkedinUrl'] as String?,
        ethnicity: j['ethnicity'] as String?,
        hasCpf: j['hasCpf'] == true,
        missingFields: (j['missingFields'] as List?)?.map((e) => e.toString()).toList() ?? const [],
      );

  String get subtitle => [course, university].whereType<String>().where((s) => s.isNotEmpty).join(' · ');
}

class Company {
  final int id;
  final String name;
  final String? description;
  final String? website;
  final String? location;
  final String? logoUrl;
  final String? tier;
  final String? status;
  final String? reviewNote;
  final String? cnpj;
  final String? contactName;
  final String? contactEmail;
  final String? contactPhone;
  final DateTime? createdAt;

  /// Posição do estande no mapa (0 a 1 da largura/altura da planta).
  final double? mapX;
  final double? mapY;

  /// Permissão (dada pela organização) de exportar o mailing do evento.
  final bool mailingAccess;

  Company({
    this.mailingAccess = false,
    this.mapX,
    this.mapY,
    required this.id,
    required this.name,
    this.description,
    this.website,
    this.location,
    this.logoUrl,
    this.tier,
    this.status,
    this.reviewNote,
    this.cnpj,
    this.contactName,
    this.contactEmail,
    this.contactPhone,
    this.createdAt,
  });

  factory Company.fromJson(Map<String, dynamic> j) => Company(
        id: _int(j['id']),
        name: (j['name'] ?? '') as String,
        description: j['description'] as String?,
        website: j['website'] as String?,
        location: j['location'] as String?,
        logoUrl: j['logoUrl'] as String?,
        tier: j['tier'] as String?,
        status: j['status'] as String?,
        reviewNote: j['reviewNote'] as String?,
        cnpj: j['cnpj'] as String?,
        contactName: j['contactName'] as String?,
        contactEmail: j['contactEmail'] as String?,
        contactPhone: j['contactPhone'] as String?,
        createdAt: _date(j['createdAt']),
        mapX: _double(j['mapX']),
        mapY: _double(j['mapY']),
        mailingAccess: j['mailingAccess'] == true,
      );

  bool get onMap => mapX != null && mapY != null;

  String get tierLabel => switch (tier) {
        'master' => 'Master',
        'jornada' => 'Jornada',
        'encontro' => 'Encontro',
        _ => '',
      };

  String get cnpjFormatted {
    final d = cnpj ?? '';
    if (d.length != 14) return d;
    return '${d.substring(0, 2)}.${d.substring(2, 5)}.${d.substring(5, 8)}/${d.substring(8, 12)}-${d.substring(12)}';
  }
}

class Account {
  final int id;
  final String role; // staff | company | participant
  final String email;
  final String? name;
  final String status;
  final Participant? participant;
  final Company? company;
  final String? username;
  final String? jobTitle;

  /// Empresa: owner (conta principal) ou member (funcionário).
  final String? companyRole;

  /// Aceitou o Termo de Aceite na versão atual?
  final bool termsAccepted;

  /// Participante com todos os obrigatórios preenchidos (nome, etnia, curso,
  /// e-mail, CPF e telefone). Sem isso, o app pede os dados antes do termo.
  final bool profileComplete;

  /// JSON original, guardado no aparelho para abrir o app sem internet.
  final Map<String, dynamic> raw;

  Account({
    this.username,
    this.jobTitle,
    this.companyRole,
    this.termsAccepted = true,
    this.profileComplete = true,
    this.raw = const {},
    required this.id,
    required this.role,
    required this.email,
    this.name,
    required this.status,
    this.participant,
    this.company,
  });

  factory Account.fromJson(Map<String, dynamic> j) => Account(
        raw: j,
        id: _int(j['id']),
        role: j['role'] as String,
        email: j['email'] as String,
        name: j['name'] as String?,
        status: (j['status'] ?? 'active') as String,
        participant: j['participant'] == null ? null : Participant.fromJson(j['participant'] as Map<String, dynamic>),
        company: j['company'] == null ? null : Company.fromJson(j['company'] as Map<String, dynamic>),
        username: j['username'] as String?,
        jobTitle: j['jobTitle'] as String?,
        companyRole: j['companyRole'] as String?,
        // Versões antigas da API não mandam o campo: não bloqueia o app.
        termsAccepted: j['termsAccepted'] != false,
        profileComplete: j['profileComplete'] != false,
      );

  bool get isCompanyOwner => isCompany && companyRole != 'member';
  bool get isStaff => role == 'staff';
  bool get isCompany => role == 'company';
  bool get isParticipant => role == 'participant';
  bool get companyApproved => company?.status == 'approved';
}

/// Resultado de uma leitura de QR (portaria ou estande).
class ScanResult {
  final String result; // checked_in | already_checked_in | registered | already_registered | resync | queued
  final Participant? participant;
  final DateTime? at;
  final bool outsideEventDays;

  ScanResult({required this.result, this.participant, this.at, this.outsideEventDays = false});

  factory ScanResult.fromJson(Map<String, dynamic> j) {
    final inner = (j['checkin'] ?? j['interest']) as Map<String, dynamic>?;
    return ScanResult(
      result: j['result'] as String,
      participant: j['participant'] == null ? null : Participant.fromJson(j['participant'] as Map<String, dynamic>),
      at: _date(inner?['checkedInAt'] ?? inner?['capturedAt']),
      outsideEventDays: j['outsideEventDays'] == true,
    );
  }

  bool get isNew => result == 'checked_in' || result == 'registered';
  bool get isQueued => result == 'queued';
}

class InterestEntry {
  final int id;
  final DateTime? capturedAt;
  final String? note;
  final int? rating;
  final Participant participant;

  /// Já sorteado em algum sorteio desta empresa.
  final bool awarded;

  /// Quem da empresa leu o QR (conta principal ou funcionário).
  final String? scannedBy;

  InterestEntry({
    required this.id,
    this.capturedAt,
    this.note,
    this.rating,
    required this.participant,
    this.awarded = false,
    this.scannedBy,
  });

  factory InterestEntry.fromJson(Map<String, dynamic> j) => InterestEntry(
        id: _int(j['id']),
        capturedAt: _date(j['capturedAt']),
        note: j['note'] as String?,
        rating: j['rating'] as int?,
        participant: Participant.fromJson(j['participant'] as Map<String, dynamic>),
        awarded: j['awarded'] == true,
        scannedBy: j['scannedBy'] as String?,
      );
}

// ── Termo de Aceite ────────────────────────────────────────────────────────
class Terms {
  final String version;
  final String title;
  final String text;

  Terms({required this.version, required this.title, required this.text});

  factory Terms.fromJson(Map<String, dynamic> j) =>
      Terms(version: j['version'] as String, title: (j['title'] ?? '') as String, text: (j['text'] ?? '') as String);
}

// ── Mapa do evento ─────────────────────────────────────────────────────────
class StandInfo {
  final Company company;

  /// A empresa leu o QR da pessoa no estande: é isso que marca o estande como
  /// visitado (automático; não existe marcação manual).
  final DateTime? scannedAt;
  final bool wantToVisit;
  final String? note;

  StandInfo({required this.company, this.scannedAt, this.wantToVisit = false, this.note});

  factory StandInfo.fromJson(Map<String, dynamic> j) => StandInfo(
        company: Company.fromJson(j['company'] as Map<String, dynamic>),
        scannedAt: _date(j['scannedAt']),
        wantToVisit: j['wantToVisit'] == true,
        note: j['note'] as String?,
      );

  bool get visited => scannedAt != null;
}

class EventMapData {
  final String? imageUrl;
  final List<StandInfo> stands;

  EventMapData({this.imageUrl, required this.stands});
}

// ── Missões (gamificação) ──────────────────────────────────────────────────
class Mission {
  final int id;
  final String title;
  final String? description;
  final String type; // stands_visited | specific_stands | checkin_days
  final String typeLabel;
  final int target;
  final List<int> companyIds;
  final String? reward;
  final bool active;
  final int sortOrder;
  // Progresso (só nas missões do participante).
  final int current;
  final bool completed;
  final DateTime? redeemedAt;
  // Contagens (só na lista do staff).
  final int completedCount;
  final int redeemedCount;

  Mission({
    required this.id,
    required this.title,
    this.description,
    required this.type,
    this.typeLabel = '',
    required this.target,
    this.companyIds = const [],
    this.reward,
    this.active = true,
    this.sortOrder = 0,
    this.current = 0,
    this.completed = false,
    this.redeemedAt,
    this.completedCount = 0,
    this.redeemedCount = 0,
  });

  factory Mission.fromJson(Map<String, dynamic> j) => Mission(
        id: _int(j['id']),
        title: (j['title'] ?? '') as String,
        description: j['description'] as String?,
        type: (j['type'] ?? 'stands_visited') as String,
        typeLabel: (j['typeLabel'] ?? '') as String,
        target: _int(j['target']),
        companyIds: ((j['companyIds'] as List?) ?? const []).map(_int).toList(),
        reward: j['reward'] as String?,
        active: j['active'] != false,
        sortOrder: _int(j['sortOrder']),
        current: _int(j['current']),
        completed: j['completed'] == true,
        redeemedAt: _date(j['redeemedAt']),
        completedCount: _int(j['completedCount']),
        redeemedCount: _int(j['redeemedCount']),
      );

  double get progress => target <= 0 ? 0 : (current / target).clamp(0, 1).toDouble();
}

class MissionCompletion {
  final Participant participant;
  final DateTime? redeemedAt;

  MissionCompletion({required this.participant, this.redeemedAt});

  factory MissionCompletion.fromJson(Map<String, dynamic> j) => MissionCompletion(
        participant: Participant.fromJson(j['participant'] as Map<String, dynamic>),
        redeemedAt: _date(j['redeemedAt']),
      );
}

class RewardLookup {
  final Participant participant;
  final List<Mission> missions;

  RewardLookup({required this.participant, required this.missions});

  factory RewardLookup.fromJson(Map<String, dynamic> j) => RewardLookup(
        participant: Participant.fromJson(j['participant'] as Map<String, dynamic>),
        missions: (j['missions'] as List).map((m) => Mission.fromJson(m as Map<String, dynamic>)).toList(),
      );
}

// ── Funcionários da empresa ────────────────────────────────────────────────
class Member {
  final int id;
  final String? name;
  final String email;
  final String? username;
  final String? jobTitle;
  final String companyRole; // owner | member
  final String status; // active | disabled
  final bool termsAccepted;

  Member({
    required this.id,
    this.name,
    required this.email,
    this.username,
    this.jobTitle,
    required this.companyRole,
    required this.status,
    this.termsAccepted = false,
  });

  factory Member.fromJson(Map<String, dynamic> j) => Member(
        id: _int(j['id']),
        name: j['name'] as String?,
        email: (j['email'] ?? '') as String,
        username: j['username'] as String?,
        jobTitle: j['jobTitle'] as String?,
        companyRole: (j['companyRole'] ?? 'owner') as String,
        status: (j['status'] ?? 'active') as String,
        termsAccepted: j['termsAccepted'] == true,
      );

  bool get isOwner => companyRole == 'owner';
  bool get active => status == 'active';
}

// ── Sorteios ───────────────────────────────────────────────────────────────
class Raffle {
  final int id;
  final String title;
  final String? prize;
  final int requested;
  final int eligibleCount;
  final DateTime? drawnAt;
  final String? drawnBy;
  final List<Participant> winners;

  Raffle({
    required this.id,
    required this.title,
    this.prize,
    required this.requested,
    required this.eligibleCount,
    this.drawnAt,
    this.drawnBy,
    required this.winners,
  });

  factory Raffle.fromJson(Map<String, dynamic> j) => Raffle(
        id: _int(j['id']),
        title: (j['title'] ?? '') as String,
        prize: j['prize'] as String?,
        requested: _int(j['requested']),
        eligibleCount: _int(j['eligibleCount']),
        drawnAt: _date(j['drawnAt']),
        drawnBy: j['drawnBy'] as String?,
        winners:
            ((j['winners'] as List?) ?? const []).map((w) => Participant.fromJson(w as Map<String, dynamic>)).toList(),
      );
}

class RaffleBoard {
  final int interested;
  final int awarded;
  final int eligible;
  final int maxPerDraw;
  final List<Raffle> raffles;

  RaffleBoard(
      {required this.interested,
      required this.awarded,
      required this.eligible,
      required this.maxPerDraw,
      required this.raffles});

  factory RaffleBoard.fromJson(Map<String, dynamic> j) => RaffleBoard(
        interested: _int(j['interested']),
        awarded: _int(j['awarded']),
        eligible: _int(j['eligible']),
        maxPerDraw: j['maxPerDraw'] == null ? 50 : _int(j['maxPerDraw']),
        raffles: ((j['raffles'] as List?) ?? const []).map((r) => Raffle.fromJson(r as Map<String, dynamic>)).toList(),
      );
}

// ── Exportação protegida ───────────────────────────────────────────────────
class ExportFile {
  final String fileName;
  final String mimeType;
  final int rows;

  /// Senha de abertura. Só existe nesta resposta: o servidor não guarda.
  final String password;
  final List<int> bytes;

  ExportFile(
      {required this.fileName,
      required this.mimeType,
      required this.rows,
      required this.password,
      required this.bytes});
}

/// Arquivo baixado da API (ex.: QR Code em PNG ou PDF).
class DownloadedFile {
  final String fileName;
  final String mimeType;
  final List<int> bytes;

  DownloadedFile({required this.fileName, required this.mimeType, required this.bytes});
}

class DashboardDay {
  final String day;
  final String? label;
  final int checkins;
  final int absent;
  final int interests;
  final int uniqueVisitorsAtStands;

  DashboardDay.fromJson(Map<String, dynamic> j)
      : day = j['day'] as String,
        label = j['label'] as String?,
        checkins = _int(j['checkins']),
        absent = _int(j['absent']),
        interests = _int(j['interests']),
        uniqueVisitorsAtStands = _int(j['uniqueVisitorsAtStands']);

  String get title {
    final parts = day.split('-');
    final d = parts.length == 3 ? '${parts[2]}/${parts[1]}' : day;
    return label == null || label!.isEmpty ? d : '$label · $d';
  }
}

class Dashboard {
  final int companiesApproved;
  final int companiesPending;
  final int companiesRejected;
  final int participantsRegistered;
  final int participantsWithApp;
  final int attendedAnyDay;
  final int absentAllDays;
  final List<DashboardDay> days;
  final List<MapEntry<String, int>> topCompanies;

  Dashboard.fromJson(Map<String, dynamic> j)
      : companiesApproved = _int(j['companies']['approved']),
        companiesPending = _int(j['companies']['pending']),
        companiesRejected = _int(j['companies']['rejected']),
        participantsRegistered = _int(j['participants']['registered']),
        participantsWithApp = _int(j['participants']['withAppAccount']),
        attendedAnyDay = _int(j['participants']['attendedAnyDay']),
        absentAllDays = _int(j['participants']['absentAllDays']),
        days = (j['days'] as List).map((d) => DashboardDay.fromJson(d as Map<String, dynamic>)).toList(),
        topCompanies = (j['topCompanies'] as List)
            .map((c) => MapEntry((c['name'] ?? '—') as String, _int(c['interests'])))
            .toList();
}
