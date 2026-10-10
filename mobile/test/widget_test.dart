import 'package:flutter_test/flutter_test.dart';
import 'package:ubn_app/api/models.dart';
import 'package:ubn_app/state/scan_queue.dart';
import 'package:ubn_app/ui/auth/register_company_screen.dart';

void main() {
  test('CNPJ: dígitos verificadores', () {
    expect(cnpjValid('11.222.333/0001-81'), isTrue);
    expect(cnpjValid('11.222.333/0001-82'), isFalse);
    expect(cnpjValid('00000000000000'), isFalse);
  });

  test('Account.fromJson lê participante e empresa', () {
    final p = Account.fromJson({
      'id': 1,
      'role': 'participant',
      'email': 'a@b.dev',
      'status': 'active',
      'participant': {'id': 7, 'name': 'Ana', 'badgeId': 1001, 'shareContact': true},
      'company': null,
    });
    expect(p.isParticipant, isTrue);
    expect(p.participant!.badgeId, 1001);

    final c = Account.fromJson({
      'id': 2,
      'role': 'company',
      'email': 'rh@x.dev',
      'status': 'active',
      'participant': null,
      'company': {'id': 3, 'name': 'X', 'status': 'pending', 'cnpj': '11222333000181'},
    });
    expect(c.companyApproved, isFalse);
    expect(c.company!.cnpjFormatted, '11.222.333/0001-81');
  });

  test('ScanResult reconhece leitura nova e repetida', () {
    final r = ScanResult.fromJson({
      'result': 'checked_in',
      'participant': {'id': 1, 'name': 'Ana'},
      'checkin': {'checkedInAt': '2026-10-20T15:00:00.000Z'},
    });
    expect(r.isNew, isTrue);
    expect(ScanResult.fromJson({'result': 'already_checked_in'}).isNew, isFalse);
  });

  test('clientKey é único e no formato aceito pela API', () {
    final a = newClientKey();
    expect(a, matches(RegExp(r'^app-[0-9a-f]{32}$')));
    expect(newClientKey(), isNot(a));
  });
}
