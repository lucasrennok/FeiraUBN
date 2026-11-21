import 'package:flutter_test/flutter_test.dart';
import 'package:ubn_app/api/models.dart';
import 'package:ubn_app/state/scan_queue.dart';
import 'package:ubn_app/ui/auth/register_company_screen.dart';
import 'package:ubn_app/ui/auth/register_participant_screen.dart';

void main() {
  test('CNPJ: dígitos verificadores', () {
    expect(cnpjValid('11.222.333/0001-81'), isTrue);
    expect(cnpjValid('11.222.333/0001-82'), isFalse);
    expect(cnpjValid('00000000000000'), isFalse);
  });

  test('CPF: dígitos verificadores (mesma regra da API)', () {
    expect(cpfValid('529.982.247-25'), isTrue);
    expect(cpfValid('52998224725'), isTrue);
    expect(cpfValid('529.982.247-24'), isFalse);
    expect(cpfValid('111.111.111-11'), isFalse);
    expect(cpfValid('1234'), isFalse);
    expect(cpfValid(null), isFalse);
  });

  test('Cadastro: etnia, CPF informado e permissão de mailing', () {
    final p = Participant.fromJson({'id': 1, 'name': 'Ana', 'ethnicity': 'parda', 'hasCpf': true});
    expect(ethnicities[p.ethnicity], 'Parda');
    expect(p.hasCpf, isTrue);
    expect(Participant.fromJson({'id': 2, 'name': 'Bia'}).hasCpf, isFalse);
    expect(Company.fromJson({'id': 3, 'name': 'X', 'mailingAccess': true}).mailingAccess, isTrue);
    // Empresa nova (ou resposta antiga, sem o campo): sem permissão.
    expect(Company.fromJson({'id': 4, 'name': 'Y'}).mailingAccess, isFalse);

    // Conta antiga: faltam dados obrigatórios; o app pede antes do termo.
    final antiga = Account.fromJson({
      'id': 5,
      'role': 'participant',
      'email': 'a@x.dev',
      'termsAccepted': false,
      'profileComplete': false,
      'participant': {
        'id': 6,
        'name': 'Antiga',
        'missingFields': ['ethnicity', 'cpf']
      },
    });
    expect(antiga.profileComplete, isFalse);
    expect(antiga.participant!.missingFields, ['ethnicity', 'cpf']);
  });

  test('Account.fromJson lê participante e empresa', () {
    final p = Account.fromJson({
      'id': 1,
      'role': 'participant',
      'email': 'a@b.dev',
      'status': 'active',
      'participant': {'id': 7, 'name': 'Ana', 'badgeId': 1001},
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

  test('Account: termo pendente e papel na empresa', () {
    final m = Account.fromJson({
      'id': 9,
      'role': 'company',
      'email': 'joao@acme.dev',
      'status': 'active',
      'username': 'joao.acme',
      'jobTitle': 'Analista de RH',
      'companyRole': 'member',
      'termsAccepted': false,
      'company': {'id': 1, 'name': 'Acme', 'status': 'approved', 'mapX': 0.2, 'mapY': 0.5},
    });
    expect(m.termsAccepted, isFalse);
    expect(m.profileComplete, isTrue); // só participante tem cadastro a completar
    expect(m.isCompanyOwner, isFalse);
    expect(m.company!.onMap, isTrue);
    // Resposta antiga, sem o campo: não trava o app.
    expect(Account.fromJson({'id': 1, 'role': 'staff', 'email': 's@x.dev'}).termsAccepted, isTrue);
  });

  test('Mission calcula o progresso', () {
    final m = Mission.fromJson(
        {'id': 1, 'title': 'Explorador', 'type': 'stands_visited', 'target': 4, 'current': 1, 'completed': false});
    expect(m.progress, 0.25);
    // Visitado só quando a empresa leu o QR (sem marcação manual).
    final s = StandInfo.fromJson({
      'company': {'id': 2, 'name': 'X'},
      'scannedAt': null,
      'markedVisited': true,
    });
    expect(s.visited, isFalse);
    expect(s.company.onMap, isFalse);
    final lido = StandInfo.fromJson({
      'company': {'id': 3, 'name': 'Y'},
      'scannedAt': '2026-11-20T15:00:00.000Z',
    });
    expect(lido.visited, isTrue);
  });

  test('clientKey é único e no formato aceito pela API', () {
    final a = newClientKey();
    expect(a, matches(RegExp(r'^app-[0-9a-f]{32}$')));
    expect(newClientKey(), isNot(a));
  });
}
