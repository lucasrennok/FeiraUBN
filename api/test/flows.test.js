const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp } = require('./helpers');

let t;
let staff;

test.before(async () => {
  t = await makeApp();
  staff = await t.login('staff@test.dev', 'staffpass123');
});
test.after(async () => t.close());

async function approvedCompany(name = 'Empresa X', extra = {}) {
  const email = `${name.replace(/\W/g, '').toLowerCase()}${Date.now()}@empresa.dev`;
  const reg = await t.api('post', '/auth/register/company').send({
    companyName: name, cnpj: '11.222.333/0001-81', contactName: 'Recrutadora', email, password: 'empresa123',
    description: 'Descrição da empresa', acceptTerms: true, ...extra,
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const id = reg.body.account.company.id;
  const ok = await t.api('post', `/staff/companies/${id}/approve`, staff).send({});
  assert.equal(ok.status, 200);
  return { id, token: reg.body.token, email };
}

test('1. QR de entrada: emite, lê na portaria, é idempotente e revogável', async () => {
  const p = await t.registerParticipant({ name: 'Ana Lima' });
  const qr = (await t.api('get', '/me/qr', p.token)).body.qr;
  assert.match(qr, /^UBN1\./);
  // O mesmo QR volta em chamadas seguidas (o app pode mostrar offline).
  assert.equal((await t.api('get', '/me/qr', p.token)).body.qr, qr);

  const key = t.key();
  const first = await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: key, gate: 'Portão 1' });
  assert.equal(first.status, 201);
  assert.equal(first.body.result, 'checked_in');
  assert.equal(first.body.participant.name, 'Ana Lima');

  const resend = await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: key });
  assert.equal(resend.status, 200);
  assert.equal(resend.body.result, 'resync');

  const again = await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: t.key() });
  assert.equal(again.body.result, 'already_checked_in');

  // Outro dia conta separado (feira de vários dias).
  const dayTwo = await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: t.key(), capturedAt: new Date(Date.now() - 2 * 24 * 3600_000).toISOString() });
  assert.equal(dayTwo.status, 201);

  // QR inventado no formato certo e QR revogado: mesma resposta 404.
  const forged = await t.api('post', '/staff/checkins', staff).send({ qr: `UBN1.${'A'.repeat(43)}`, clientKey: t.key() });
  assert.equal(forged.status, 404);
  assert.equal(forged.body.error, 'qr_invalid');

  const rotated = (await t.api('post', '/me/qr/rotate', p.token)).body.qr;
  assert.notEqual(rotated, qr);
  const old = await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: t.key() });
  assert.equal(old.status, 404);
});

test('2. empresa: solicita, fica pendente, staff aprova ou recusa', async () => {
  const reg = await t.api('post', '/auth/register/company').send({
    companyName: 'Startup Pendente', cnpj: '11222333000181', contactName: 'Joana', email: 'joana@startup.dev', password: 'empresa123', acceptTerms: true,
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.account.company.status, 'pending');

  // Não aparece na vitrine nem pode ler QR enquanto pendente.
  const list = await t.api('get', '/companies');
  assert.ok(!list.body.companies.some((c) => c.name === 'Startup Pendente'));
  const blocked = await t.api('post', '/company/scans', reg.body.token).send({ qr: 'UBN1.x', clientKey: t.key() });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, 'company_not_approved');
  // Mas consegue ver o próprio status.
  assert.equal((await t.api('get', '/me', reg.body.token)).body.account.company.status, 'pending');

  // CNPJ inválido é recusado.
  const bad = await t.api('post', '/auth/register/company').send({
    companyName: 'Fake', cnpj: '11222333000182', contactName: 'X', email: 'fake@x.dev', password: 'empresa123', acceptTerms: true,
  });
  assert.equal(bad.status, 400);

  const pending = await t.api('get', '/staff/companies?status=pending', staff);
  assert.ok(pending.body.companies.some((c) => c.name === 'Startup Pendente'));

  const rej = await t.api('post', `/staff/companies/${reg.body.account.company.id}/reject`, staff).send({ note: 'CNPJ não confere' });
  assert.equal(rej.status, 200);
  // Recusada: sessão derrubada e login bloqueado.
  assert.equal((await t.api('get', '/me', reg.body.token)).status, 401);
  const relog = await t.api('post', '/auth/login').send({ email: 'joana@startup.dev', password: 'empresa123' });
  assert.equal(relog.status, 403);
});

test('3. vitrine pública mostra só empresas aprovadas, sem dados internos', async () => {
  await approvedCompany('Vitrine Co', { description: 'Fazemos foguetes' });
  const res = await t.api('get', '/companies?q=foguete');
  assert.equal(res.status, 200);
  assert.equal(res.body.companies.length, 1);
  const c = res.body.companies[0];
  assert.equal(c.name, 'Vitrine Co');
  assert.equal(c.cnpj, undefined);
  assert.equal(c.fairMonitorToken, undefined);
  assert.equal(c.contactEmail, undefined);
});

test('4 e 5. lista de interesse por QR, com LinkedIn e consentimento', async () => {
  const co = await approvedCompany('Interesse SA');
  const p = await t.registerParticipant({ name: 'Bruno Costa', phone: '(19) 99999-0000', shareContact: true });
  const badLink = await t.api('patch', '/me/profile', p.token).send({ linkedinUrl: 'javascript:alert(1)' });
  assert.equal(badLink.status, 400);
  const prof = await t.api('patch', '/me/profile', p.token).send({ linkedinUrl: 'https://www.linkedin.com/in/bruno-costa' });
  assert.equal(prof.body.account.participant.linkedinUrl, 'https://www.linkedin.com/in/bruno-costa');

  const qr = (await t.api('get', '/me/qr', p.token)).body.qr;
  const scan = await t.api('post', '/company/scans', co.token).send({ qr, clientKey: t.key(), note: 'Interesse em dados', rating: 5 });
  assert.equal(scan.status, 201);
  assert.equal(scan.body.participant.email, p.email);
  assert.equal(scan.body.participant.linkedinUrl, 'https://www.linkedin.com/in/bruno-costa');

  const dup = await t.api('post', '/company/scans', co.token).send({ qr, clientKey: t.key() });
  assert.equal(dup.body.result, 'already_registered');

  const list = await t.api('get', '/company/interests', co.token);
  assert.equal(list.body.count, 1);
  assert.equal(list.body.interests[0].note, 'Interesse em dados');

  // O CSV sem senha foi substituído pela exportação protegida (ver features.test.js).
  assert.equal((await t.api('get', '/company/interests.csv', co.token)).status, 404);

  // Outra empresa não vê esta lista.
  const other = await approvedCompany('Outra Ltda');
  assert.equal((await t.api('get', '/company/interests', other.token)).body.count, 0);

  // Opt-in: quem não marcou "compartilhar" no cadastro não tem o contato entregue.
  const shy = await t.registerParticipant({ name: 'Carla Reservada', phone: '(19) 98888-0000' });
  assert.equal(shy.account.participant.shareContact, false);
  const shyQr = (await t.api('get', '/me/qr', shy.token)).body.qr;
  const s2 = await t.api('post', '/company/scans', co.token).send({ qr: shyQr, clientKey: t.key() });
  assert.equal(s2.body.participant.name, 'Carla Reservada');
  assert.equal(s2.body.participant.email, null);
  assert.equal(s2.body.participant.phone, null);

  // Quem autoriza depois no perfil passa a ser entregue; ao revogar, deixa de ser.
  const other2 = await approvedCompany('Segunda SA');
  await t.api('patch', '/me/profile', shy.token).send({ shareContact: true });
  const s3 = await t.api('post', '/company/scans', other2.token).send({ qr: shyQr, clientKey: t.key() });
  assert.equal(s3.body.participant.email, shy.email);
  await t.api('patch', '/me/profile', shy.token).send({ shareContact: false });
  const third = await approvedCompany('Terceira SA');
  const s4 = await t.api('post', '/company/scans', third.token).send({ qr: shyQr, clientKey: t.key() });
  assert.equal(s4.body.participant.email, null);

  // O participante vê por onde passou.
  const act = await t.api('get', '/me/activity', p.token);
  assert.equal(act.body.companies[0].company.name, 'Interesse SA');
});

test('permissões: cada papel só acessa a própria área', async () => {
  const p = await t.registerParticipant();
  assert.equal((await t.api('get', '/staff/dashboard', p.token)).status, 403);
  assert.equal((await t.api('post', '/company/scans', p.token).send({ qr: 'x', clientKey: t.key() })).status, 403);
  assert.equal((await t.api('get', '/staff/dashboard')).status, 401);
  assert.equal((await t.api('get', '/staff/dashboard', 'token-invalido-aaaaaaaaaaaaaaaa')).status, 401);
  const co = await approvedCompany('Perm Co');
  assert.equal((await t.api('post', '/staff/checkins', co.token).send({ qr: 'x', clientKey: t.key() })).status, 403);
  assert.equal((await t.api('get', '/me/qr', co.token)).status, 403);
});

test('login não revela se o e-mail existe', async () => {
  const a = await t.api('post', '/auth/login').send({ email: 'naoexiste@x.dev', password: 'qualquer123' });
  const b = await t.api('post', '/auth/login').send({ email: 'staff@test.dev', password: 'errada12345' });
  assert.equal(a.status, 401);
  assert.deepEqual(a.body, b.body);
});

test('6. dashboard: empresas, participantes, faltas e movimento por dia', async () => {
  await t.api('put', '/staff/event-days', staff).send({ days: [{ day: '2026-10-20', label: 'Dia 1' }, { day: '2026-10-21', label: 'Dia 2' }] });
  const res = await t.api('get', '/staff/dashboard', staff);
  assert.equal(res.status, 200);
  const d = res.body;
  assert.ok(d.companies.approved >= 4);
  assert.ok(d.companies.rejected >= 1);
  assert.ok(d.participants.registered >= 4);
  assert.equal(d.participants.absentAllDays, d.participants.registered - d.participants.attendedAnyDay);
  assert.ok(d.days.find((x) => x.day === '2026-10-20' && x.label === 'Dia 1'));
  assert.ok(d.days.some((x) => x.checkins > 0));
  assert.ok(d.topCompanies[0].interests >= 1);

  const absent = await t.api('get', '/staff/absent', staff);
  assert.equal(absent.body.total, d.participants.absentAllDays);
  const today = d.days.find((x) => x.checkins > 0).day;
  const hourly = await t.api('get', `/staff/dashboard/hourly?day=${today}`, staff);
  assert.equal(hourly.body.hours.length, 24);
  assert.ok(hourly.body.hours.reduce((s, h) => s + h.checkins, 0) > 0);
});

test('staff cria outro funcionário e empresa já aprovada com login', async () => {
  const acc = await t.api('post', '/staff/accounts', staff).send({ email: 'staff2@test.dev', password: 'outrastaff1', name: 'Staff 2' });
  assert.equal(acc.status, 201);
  await t.login('staff2@test.dev', 'outrastaff1');
  const co = await t.api('post', '/staff/companies', staff).send({ name: 'Patrocinadora', tier: 'master', location: 'Estande 1' });
  assert.equal(co.status, 201);
  const login = await t.api('post', `/staff/companies/${co.body.company.id}/accounts`, staff).send({ email: 'rh@patro.dev', password: 'patro12345' });
  assert.equal(login.status, 201);
  const tok = await t.login('rh@patro.dev', 'patro12345');
  assert.equal((await t.api('get', '/company/profile', tok)).body.company.name, 'Patrocinadora');
});
