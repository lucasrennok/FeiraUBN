// Modelos que espelham as respostas da API (ubn-app-api, /api/v1).

DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse(v.toString())?.toLocal();
int _int(dynamic v) => v is int ? v : int.tryParse('${v ?? 0}') ?? 0;

class Participant {
  final int id;
  final int? badgeId;
  final String name;
  final String? email;
  final String? phone;
  final String? university;
  final String? course;
  final String? linkedinUrl;
  final bool shareContact;

  Participant({
    required this.id,
    this.badgeId,
    required this.name,
    this.email,
    this.phone,
    this.university,
    this.course,
    this.linkedinUrl,
    this.shareContact = false,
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
        shareContact: j['shareContact'] == true,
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

  Company({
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
      );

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
  /// JSON original, guardado no aparelho para abrir o app sem internet.
  final Map<String, dynamic> raw;

  Account({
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
      );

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

  InterestEntry({required this.id, this.capturedAt, this.note, this.rating, required this.participant});

  factory InterestEntry.fromJson(Map<String, dynamic> j) => InterestEntry(
        id: _int(j['id']),
        capturedAt: _date(j['capturedAt']),
        note: j['note'] as String?,
        rating: j['rating'] as int?,
        participant: Participant.fromJson(j['participant'] as Map<String, dynamic>),
      );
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
