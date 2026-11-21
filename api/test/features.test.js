// Entrega 2: termo de aceite, funcionários de empresa, mapa, missões,
// sorteios e exportação protegida por senha.
const test = require('node:test');
const assert = require('node:assert/strict');
const XlsxPopulate = require('xlsx-populate');
const { ZipReader, Uint8ArrayReader, TextWriter } = require('@zip.js/zip.js');
const { makeApp } = require('./helpers');
const { generateExportPassword, PW_SETS } = require('../src/security/crypto');
const { pickRandom } = require('../src/services/raffles');

let t;
let staff;

test.before(async () => {
  t = await makeApp();
  staff = await t.login('staff@test.dev', 'staffpass123');
});
test.after(async () => t.close());

let seq = 0;
async function approvedCompany(name) {
  seq += 1;
  const email = `dono${seq}${Date.now()}@empresa.dev`;
  const reg = await t.api('post', '/auth/register/company').send({
    companyName: name,
    cnpj: '11.222.333/0001-81',
    contactName: 'Dona',
    email,
    password: 'empresa123',
    acceptTerms: true,
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const id = reg.body.account.company.id;
  assert.equal((await t.api('post', `/staff/companies/${id}/approve`, staff).send({})).status, 200);
  return { id, token: reg.body.token, email };
}

async function visitor(data = {}) {
  const p = await t.registerParticipant(data);
  const qr = (await t.api('get', '/me/qr', p.token)).body.qr;
  return { ...p, qr };
}

const scan = (company, person) => t.api('post', '/company/scans', company.token).send({ qr: person.qr, clientKey: t.key() });

async function decryptXlsx(b64, password) {
  const wb = await XlsxPopulate.fromDataAsync(Buffer.from(b64, 'base64'), { password });
  return wb.sheet(0).usedRange().value();
}

// ── 6. Termo de Aceite ─────────────────────────────────────────────────────

test('termo: obrigatório no cadastro e pedido no primeiro login', async () => {
  const terms = await t.api('get', '/auth/terms');
  assert.equal(terms.status, 200);
  assert.match(terms.body.terms.text, /LGPD/);
  const version = terms.body.terms.version;

  // Cadastro sem aceitar o termo é recusado (participante e empresa).
  const noP = await t
    .api('post', '/auth/register/participant')
    .send({ name: 'Sem Termo', email: 'semtermo@test.dev', password: 'senha12345' });
  assert.equal(noP.status, 400);
  const noC = await t.api('post', '/auth/register/company').send({
    companyName: 'Sem Termo',
    cnpj: '11222333000181',
    contactName: 'X Y',
    email: 'semtermo@empresa.dev',
    password: 'empresa123',
    acceptTerms: false,
  });
  assert.equal(noC.status, 400);

  // Com aceite, a conta já nasce com o termo aceito.
  const p = await t.registerParticipant();
  assert.equal(p.account.termsAccepted, true);
  assert.equal(p.account.termsVersion, version);

  // Conta criada por outra pessoa (staff) precisa aceitar no primeiro login.
  await t.api('post', '/staff/accounts', staff).send({ email: 'novo.staff@test.dev', password: 'novostaff123', name: 'Novo Staff' });
  const first = await t.loginRaw('novo.staff@test.dev', 'novostaff123');
  assert.equal(first.account.termsAccepted, false);
  const blocked = await t.api('get', '/staff/dashboard', first.token);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, 'terms_required');
  // GET /me continua funcionando, para o app saber que precisa mostrar o termo.
  assert.equal((await t.api('get', '/me', first.token)).status, 200);

  const outdated = await t.api('post', '/me/terms/accept', first.token).send({ version: '1999-01-v0' });
  assert.equal(outdated.status, 409);
  assert.equal(outdated.body.error, 'terms_outdated');

  const ok = await t.api('post', '/me/terms/accept', first.token).send({ version });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.account.termsAccepted, true);
  assert.equal((await t.api('get', '/staff/dashboard', first.token)).status, 200);

  // Fica a prova do aceite.
  const proof = await t.ctx.models.TermsAcceptance.findAll({ where: { accountId: first.account.id } });
  assert.equal(proof.length, 1);
  assert.equal(proof[0].version, version);
  assert.equal(proof[0].context, 'login');
});

// ── 3. Funcionários da empresa ─────────────────────────────────────────────

test('funcionários: a conta principal cadastra, eles usam a área da empresa', async () => {
  const co = await approvedCompany('Equipe SA');
  const member = {
    name: 'Carlos Recrutador',
    jobTitle: 'Analista de RH',
    email: 'carlos@equipe.dev',
    username: 'carlos.rh',
    password: 'carlos12345',
    acceptTerms: true,
  };

  // Sem a declaração do termo não cadastra.
  const noTerms = await t.api('post', '/company/members', co.token).send({ ...member, acceptTerms: undefined });
  assert.equal(noTerms.status, 400);

  const created = await t.api('post', '/company/members', co.token).send(member);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.member.companyRole, 'member');
  assert.equal(created.body.member.jobTitle, 'Analista de RH');
  assert.equal(created.body.member.passwordHash, undefined);

  const dupUser = await t.api('post', '/company/members', co.token).send({ ...member, email: 'outro@equipe.dev' });
  assert.equal(dupUser.status, 409);
  assert.equal(dupUser.body.error, 'username_in_use');

  // Funcionário entra com o usuário, aceita o termo e lê QR como a empresa.
  const raw = await t.loginRaw('carlos.rh', 'carlos12345');
  assert.equal(raw.account.termsAccepted, false);
  assert.equal(raw.account.companyRole, 'member');
  const tok = await t.login('carlos.rh', 'carlos12345');
  const person = await visitor({ name: 'Visitante Equipe' });
  const s = await t.api('post', '/company/scans', tok).send({ qr: person.qr, clientKey: t.key() });
  assert.equal(s.status, 201);
  const list = await t.api('get', '/company/interests', co.token);
  assert.equal(list.body.interests[0].scannedBy, 'Carlos Recrutador');

  // Só a conta principal gerencia a equipe.
  assert.equal((await t.api('get', '/company/members', tok)).body.error, 'owner_only');
  const members = await t.api('get', '/company/members', co.token);
  assert.equal(members.body.members.length, 2);

  // Desativar derruba a sessão e bloqueia o login.
  const off = await t.api('patch', `/company/members/${created.body.member.id}`, co.token).send({ status: 'disabled' });
  assert.equal(off.body.member.status, 'disabled');
  assert.equal((await t.api('get', '/me', tok)).status, 401);
  assert.equal((await t.api('post', '/auth/login').send({ login: 'carlos.rh', password: 'carlos12345' })).status, 403);

  // Outra empresa não mexe nos funcionários desta.
  const other = await approvedCompany('Outra Equipe');
  assert.equal((await t.api('patch', `/company/members/${created.body.member.id}`, other.token).send({ status: 'active' })).status, 404);

  // Reativar e trocar a senha.
  await t.api('patch', `/company/members/${created.body.member.id}`, co.token).send({ status: 'active' });
  assert.equal(
    (await t.api('post', `/company/members/${created.body.member.id}/password`, co.token).send({ password: 'novasenha123' })).status,
    204
  );
  await t.login('carlos.rh', 'novasenha123');
});

// ── 1. Mapa do evento ──────────────────────────────────────────────────────

test('mapa: estandes com posição, visita confirmada e anotações pessoais', async () => {
  const co = await approvedCompany('Mapa Ltda');
  assert.equal((await t.api('put', '/staff/event-map', staff).send({ imageUrl: 'http://inseguro.dev/mapa.png' })).status, 400);
  const set = await t.api('put', '/staff/event-map', staff).send({ imageUrl: 'https://ubn.dev/planta.png' });
  assert.equal(set.body.imageUrl, 'https://ubn.dev/planta.png');
  assert.equal((await t.api('patch', `/staff/companies/${co.id}`, staff).send({ mapX: 1.5 })).status, 400);
  await t.api('patch', `/staff/companies/${co.id}`, staff).send({ mapX: 0.25, mapY: 0.75, location: 'Estande 9' });

  const p = await visitor();
  let stands = (await t.api('get', '/me/stands', p.token)).body;
  assert.equal(stands.imageUrl, 'https://ubn.dev/planta.png');
  let mine = stands.stands.find((s) => s.company.id === co.id);
  assert.equal(mine.company.mapX, 0.25);
  assert.equal(mine.scannedAt, null);
  assert.equal(mine.visited, false);

  const note = await t.api('put', `/me/stands/${co.id}`, p.token).send({ note: 'Perguntar sobre estágio', wantToVisit: true });
  assert.equal(note.status, 200);
  // Não existe mais marcação manual: o campo é ignorado.
  await t.api('put', `/me/stands/${co.id}`, p.token).send({ visited: true });
  stands = (await t.api('get', '/me/stands', p.token)).body;
  assert.equal(stands.stands.find((s) => s.company.id === co.id).visited, false);

  // Visitado vem só da leitura do QR pela empresa.
  await scan(co, p);
  stands = (await t.api('get', '/me/stands', p.token)).body;
  mine = stands.stands.find((s) => s.company.id === co.id);
  assert.ok(mine.scannedAt);
  assert.equal(mine.visited, true);
  assert.equal(mine.markedVisited, undefined);
  assert.equal(mine.wantToVisit, true);
  assert.equal(mine.note, 'Perguntar sobre estágio');

  // As anotações são só da pessoa.
  const other = await visitor();
  const theirs = (await t.api('get', '/me/stands', other.token)).body.stands.find((s) => s.company.id === co.id);
  assert.equal(theirs.note, null);

  // Empresa e staff veem a planta.
  assert.equal(
    (await t.api('get', '/event/map', co.token)).body.stands.some((s) => s.id === co.id),
    true
  );
});

// ── 2. Missões (gamificação) ───────────────────────────────────────────────

test('missões: staff cadastra, progresso pelos QR lidos, prêmio entregue uma vez', async () => {
  const a = await approvedCompany('Missão A');
  const b = await approvedCompany('Missão B');

  const bad = await t.api('post', '/staff/missions', staff).send({ title: 'Sem estandes', type: 'specific_stands', companyIds: [] });
  assert.equal(bad.status, 400);

  const general = await t
    .api('post', '/staff/missions', staff)
    .send({ title: 'Explorador', type: 'stands_visited', target: 2, reward: 'Caneca UBN' });
  assert.equal(general.status, 201, JSON.stringify(general.body));
  const specific = await t.api('post', '/staff/missions', staff).send({ title: 'Rota A', type: 'specific_stands', companyIds: [a.id] });
  assert.equal(specific.body.mission.target, 1);
  const days = await t.api('post', '/staff/missions', staff).send({ title: 'Presença', type: 'checkin_days', target: 1 });
  const gid = general.body.mission.id;

  const p = await visitor({ name: 'Gamer' });
  // Tentar marcar "visitei" à mão não conta para missão.
  await t.api('put', `/me/stands/${a.id}`, p.token).send({ visited: true });
  let ms = (await t.api('get', '/me/missions', p.token)).body.missions;
  assert.equal(ms.find((m) => m.id === gid).current, 0);

  await scan(a, p);
  ms = (await t.api('get', '/me/missions', p.token)).body.missions;
  assert.equal(ms.find((m) => m.id === gid).current, 1);
  assert.equal(ms.find((m) => m.id === specific.body.mission.id).completed, true);
  assert.equal(ms.find((m) => m.id === days.body.mission.id).completed, false);

  // Antes de concluir não entrega o prêmio.
  const early = await t.api('post', `/staff/missions/${gid}/redeem`, staff).send({ qr: p.qr });
  assert.equal(early.status, 409);
  assert.equal(early.body.error, 'mission_not_completed');

  await scan(b, p);
  await t.api('post', '/staff/checkins', staff).send({ qr: p.qr, clientKey: t.key() });
  ms = (await t.api('get', '/me/missions', p.token)).body.missions;
  assert.ok(ms.filter((m) => [gid, days.body.mission.id].includes(m.id)).every((m) => m.completed));

  // Balcão de prêmios: lê o QR, vê as missões e entrega uma única vez.
  const look = await t.api('post', '/staff/rewards/lookup', staff).send({ qr: p.qr });
  assert.equal(look.body.participant.name, 'Gamer');
  const r1 = await t.api('post', `/staff/missions/${gid}/redeem`, staff).send({ qr: p.qr });
  assert.equal(r1.status, 201);
  const r2 = await t.api('post', `/staff/missions/${gid}/redeem`, staff).send({ qr: p.qr });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.result, 'already_redeemed');
  assert.ok((await t.api('get', '/me/missions', p.token)).body.missions.find((m) => m.id === gid).redeemedAt);

  const done = await t.api('get', `/staff/missions/${gid}/completions`, staff);
  assert.ok(done.body.completions.some((c) => c.participant.name === 'Gamer' && c.redeemedAt));
  const list = await t.api('get', '/staff/missions', staff);
  assert.ok(list.body.missions.find((m) => m.id === gid).redeemedCount >= 1);

  // Só staff cadastra missões.
  assert.equal((await t.api('post', '/staff/missions', p.token).send({ title: 'X', type: 'stands_visited', target: 1 })).status, 403);

  // Missão com prêmio entregue é desativada, não apagada; inativa some do app.
  const del = await t.api('delete', `/staff/missions/${gid}`, staff);
  assert.equal(del.body.deactivated, true);
  assert.ok(!(await t.api('get', '/me/missions', p.token)).body.missions.some((m) => m.id === gid));
});

// ── 4. Sorteios ────────────────────────────────────────────────────────────

test('sorteios: entre os interessados, sem premiar a mesma pessoa duas vezes', async () => {
  const co = await approvedCompany('Sorteio SA');
  const empty = await t.api('post', '/company/raffles', co.token).send({ title: 'Brinde', count: 1 });
  assert.equal(empty.status, 409);

  const people = [];
  for (let i = 0; i < 3; i += 1) {
    const p = await visitor({ name: `Sorteável ${i}` });
    await scan(co, p);
    people.push(p);
  }

  const first = await t.api('post', '/company/raffles', co.token).send({ title: 'Fone de ouvido', prize: 'Fone', count: 2 });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const w1 = first.body.raffle.winners.map((w) => w.id);
  assert.equal(w1.length, 2);
  assert.equal(new Set(w1).size, 2);
  assert.equal(first.body.eligible, 1);

  // Pediu 5, mas só sobrou 1 que ainda não foi premiado.
  const second = await t.api('post', '/company/raffles', co.token).send({ title: 'Camiseta', count: 5 });
  assert.equal(second.body.raffle.winners.length, 1);
  assert.ok(!w1.includes(second.body.raffle.winners[0].id));
  assert.equal(second.body.raffle.requested, 5);

  const third = await t.api('post', '/company/raffles', co.token).send({ title: 'Mais um', count: 1 });
  assert.equal(third.status, 409);
  assert.equal(third.body.error, 'no_eligible_participants');

  const hist = await t.api('get', '/company/raffles', co.token);
  assert.equal(hist.body.raffles.length, 2);
  assert.equal(hist.body.awarded, 3);
  const interests = (await t.api('get', '/company/interests', co.token)).body.interests;
  assert.ok(interests.every((i) => i.awarded === true));
  // Contato do ganhador vai para a empresa (condição do termo).
  const all = hist.body.raffles.flatMap((r) => r.winners);
  assert.ok(all.every((w) => typeof w.email === 'string' && w.email.includes('@')));

  // Cada empresa sorteia só entre os seus interessados.
  const other = await approvedCompany('Outro Sorteio');
  await scan(other, people[0]);
  const o = await t.api('post', '/company/raffles', other.token).send({ title: 'Kit', count: 3 });
  assert.deepEqual(
    o.body.raffle.winners.map((w) => w.id),
    [people[0].account.participant.id]
  );
});

test('sorteio: escolha uniforme e sem repetição', () => {
  const counts = new Map();
  for (let i = 0; i < 3000; i += 1) {
    const pick = pickRandom([1, 2, 3, 4, 5, 6], 2);
    assert.equal(new Set(pick).size, 2);
    pick.forEach((x) => counts.set(x, (counts.get(x) || 0) + 1));
  }
  // Cada um deveria sair ~1000 vezes; tolerância ampla para não ser instável.
  for (const n of counts.values()) assert.ok(n > 800 && n < 1200, `distribuição desigual: ${[...counts]}`);
});

// ── 5. Exportação protegida por senha ──────────────────────────────────────

test('senha de exportação: forte, aleatória e com todos os tipos de caractere', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i += 1) {
    const pw = generateExportPassword();
    assert.equal(pw.length, 16);
    for (const set of Object.values(PW_SETS))
      assert.ok(
        [...pw].some((ch) => set.includes(ch)),
        `${pw} sem ${set}`
      );
    seen.add(pw);
  }
  assert.equal(seen.size, 300);
});

test('exportação: Excel e CSV com senha, sem credenciais, com o contato de todos os interessados', async () => {
  const co = await approvedCompany('Export SA');
  const open = await visitor({ name: 'Aberta Contato', phone: '(19) 91111-0000' });
  const shy = await visitor({ name: 'Reservada Contato', phone: '(19) 92222-0000' });
  await scan(co, open);
  await scan(co, shy);

  const x = await t.api('post', '/company/exports', co.token).send({ format: 'xlsx' });
  assert.equal(x.status, 200, JSON.stringify(x.body));
  assert.equal(x.headers['cache-control'], 'no-store');
  assert.match(x.body.fileName, /\.xlsx$/);
  assert.equal(x.body.rows, 2);
  assert.equal(x.body.password.length, 16);
  const rows = await decryptXlsx(x.body.data, x.body.password);
  const flat = JSON.stringify(rows);
  assert.match(flat, /Aberta Contato/);
  assert.match(flat, new RegExp(open.email));
  assert.match(flat, new RegExp(shy.email)); // o termo prevê o compartilhamento com a empresa
  assert.doesNotMatch(flat, /Compartilh/); // não existe mais a coluna de opção
  assert.doesNotMatch(flat, /scrypt|password|senha/i);
  await assert.rejects(() => decryptXlsx(x.body.data, 'senha-errada'));

  const c = await t.api('post', '/company/exports', co.token).send({ format: 'csv' });
  assert.match(c.body.fileName, /\.csv\.zip$/);
  const reader = new ZipReader(new Uint8ArrayReader(Buffer.from(c.body.data, 'base64')));
  const [entry] = await reader.getEntries();
  assert.equal(entry.encrypted, true);
  const text = await entry.getData(new TextWriter(), { password: c.body.password });
  assert.match(text, /Reservada Contato/);
  await assert.rejects(() => entry.getData(new TextWriter(), { password: 'errada' }));

  // Organização: todos os participantes, sem campos de credencial.
  const s = await t.api('post', '/staff/exports', staff).send({ dataset: 'participants', format: 'xlsx' });
  const all = JSON.stringify(await decryptXlsx(s.body.data, s.body.password));
  assert.match(all, /Reservada Contato/);
  assert.doesNotMatch(all, /scrypt\$|password|senha/i);
  const si = await t.api('post', '/staff/exports', staff).send({ dataset: 'interests', format: 'csv' });
  assert.equal(si.status, 200);

  // Participante não exporta; cada exportação fica registrada (sem a senha).
  assert.equal((await t.api('post', '/company/exports', open.token).send({ format: 'xlsx' })).status, 403);
  const logs = await t.ctx.models.ExportLog.findAll({ raw: true });
  assert.ok(logs.length >= 4);
  assert.ok(!JSON.stringify(logs).includes(x.body.password));
});

test('PATCH do perfil só altera os campos enviados', async () => {
  const p = await t.registerParticipant({ phone: '(19) 93333-0000', university: 'PUC-Campinas' });
  const r = await t.api('patch', '/me/profile', p.token).send({ linkedinUrl: 'https://www.linkedin.com/in/so-o-link' });
  assert.equal(r.body.account.participant.phone, '(19) 93333-0000');
  assert.equal(r.body.account.participant.university, 'PUC-Campinas');
});

test('staff cadastra empresa já aprovada, com login da conta principal', async () => {
  const r = await t.api('post', '/staff/companies', staff).send({
    name: 'Patrocinadora Direta',
    cnpj: '45.997.418/0001-53',
    description: 'Cadastrada pela organização',
    tier: 'master',
    contactName: 'Paula Direta',
    account: { email: 'paula@direta.dev', password: 'direta12345', name: 'Paula Direta' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.company.status, 'approved');
  assert.equal(r.body.account.email, 'paula@direta.dev');

  // Não aparece entre as pendentes e já está na vitrine.
  const pend = await t.api('get', '/staff/companies?status=pending', staff);
  assert.ok(!pend.body.companies.some((c) => c.id === r.body.company.id));
  assert.ok((await t.api('get', '/companies')).body.companies.some((c) => c.id === r.body.company.id));

  // O login funciona direto na área da empresa (depois de aceitar o termo).
  const raw = await t.loginRaw('paula@direta.dev', 'direta12345');
  assert.equal(raw.account.companyRole, 'owner');
  assert.equal(raw.account.termsAccepted, false);
  const tok = await t.login('paula@direta.dev', 'direta12345');
  assert.equal((await t.api('get', '/company/interests', tok)).status, 200);

  // CNPJ e e-mail repetidos são recusados, sem criar nada pela metade.
  const dup = await t.api('post', '/staff/companies', staff).send({ name: 'Outra', cnpj: '45997418000153' });
  assert.equal(dup.body.error, 'cnpj_in_use');
  const dupMail = await t
    .api('post', '/staff/companies', staff)
    .send({ name: 'Mais uma', account: { email: 'paula@direta.dev', password: 'x12345678' } });
  assert.equal(dupMail.body.error, 'email_in_use');
  // Só staff cadastra por aqui.
  assert.equal((await t.api('post', '/staff/companies', tok).send({ name: 'Intrusa' })).status, 403);
});

test('exportação da empresa traz ID do participante, nome, e-mail e horário de registro', async () => {
  const co = await approvedCompany('Colunas SA');
  const p = await visitor({ name: 'Pessoa Colunas' });
  await scan(co, p);
  const x = await t.api('post', '/company/exports', co.token).send({ format: 'xlsx' });
  const [header, row] = await decryptXlsx(x.body.data, x.body.password);
  assert.deepEqual(header.slice(0, 4), ['ID do participante', 'Nome', 'E-mail', 'Horário de registro no estande']);
  assert.equal(row[0], p.account.participant.id);
  assert.equal(row[1], 'Pessoa Colunas');
  assert.equal(row[2], p.email);
  assert.match(row[3], /^\d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}$/);
});

// ── Cadastro completo e permissão de mailing ───────────────────────────────

test('cadastro exige nome, etnia, curso, e-mail, CPF e telefone; CPF fica cifrado', async () => {
  const base = {
    name: 'Cadastro Completo',
    email: 'completo@test.dev',
    password: 'senha12345',
    acceptTerms: true,
    ethnicity: 'indigena',
    course: 'Medicina',
    phone: '(19) 97777-0000',
    cpf: t.randomCpf(),
  };
  for (const missing of ['ethnicity', 'course', 'phone', 'cpf']) {
    const { [missing]: _drop, ...body } = base;
    const r = await t.api('post', '/auth/register/participant').send({ ...body, email: `sem-${missing}@test.dev` });
    assert.equal(r.status, 400, `${missing} deveria ser obrigatório`);
  }
  assert.equal((await t.api('post', '/auth/register/participant').send({ ...base, ethnicity: 'outra' })).status, 400);

  const ok = await t.api('post', '/auth/register/participant').send(base);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const me = ok.body.account.participant;
  assert.equal(me.ethnicity, 'indigena');
  assert.equal(me.hasCpf, true);
  assert.equal(me.cpf, undefined); // o CPF nunca volta para o app

  // No banco: nada do CPF em texto puro.
  const row = await t.ctx.models.Participant.findByPk(me.id, { raw: true });
  assert.ok(row.cpfEnc.startsWith('v1.'));
  assert.ok(!JSON.stringify(row).includes(base.cpf));

  // Um CPF, uma conta.
  const dup = await t.api('post', '/auth/register/participant').send({ ...base, email: 'outro@test.dev' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'cpf_in_use');

  // Etnia pode ser alterada no perfil; CPF não pode ser trocado por lá.
  const tok = ok.body.token;
  const upd = await t.api('patch', '/me/profile', tok).send({ ethnicity: 'nao_informar' });
  assert.equal(upd.body.account.participant.ethnicity, 'nao_informar');
  assert.equal((await t.api('patch', '/me/profile', tok).send({ cpf: t.randomCpf() })).body.error, 'cpf_locked');
});

test('mailing: staff libera empresas com checkbox; empresa exporta quem aceitou o termo atual', async () => {
  const a = await approvedCompany('Mailing A');
  const b = await approvedCompany('Mailing B');
  const cpfYes = t.randomCpf();
  const yes = await t.registerParticipant({ name: 'Consentiu Mailing', ethnicity: 'preta', cpf: cpfYes, course: 'Economia' });
  // Termo antigo (sem o aceite da versão atual): fora do mailing das empresas.
  const no = await t.registerParticipant({ name: 'Nao Consentiu Mailing' });
  await t.ctx.models.Account.update({ termsVersion: '2026-11-v2' }, { where: { participantId: no.account.participant.id } });
  // Inscrito do Sympla que nunca entrou no app: não aceitou o termo.
  await t.ctx.models.Participant.create({ name: 'Inscrito Sem App', email: 'semapp@test.dev', source: 'roster', badgeId: 99001 });

  // Toda empresa começa sem permissão.
  assert.equal((await t.api('get', '/me', a.token)).body.account.company.mailingAccess, false);
  const denied = await t.api('post', '/company/exports', a.token).send({ format: 'xlsx', dataset: 'participants' });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error, 'mailing_not_allowed');

  // Staff marca só a empresa A e salva.
  const save = await t.api('put', '/staff/companies/mailing-access', staff).send({ companyIds: [a.id] });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  assert.equal(save.body.companies.find((c) => c.id === a.id).mailingAccess, true);
  assert.equal(save.body.companies.find((c) => c.id === b.id).mailingAccess, false);
  assert.equal((await t.api('get', '/me', a.token)).body.account.company.mailingAccess, true);

  const x = await t.api('post', '/company/exports', a.token).send({ format: 'xlsx', dataset: 'participants' });
  assert.equal(x.status, 200, JSON.stringify(x.body));
  const [header, ...rows] = await decryptXlsx(x.body.data, x.body.password);
  for (const col of ['Nome', 'Etnia', 'Curso', 'E-mail', 'CPF', 'Telefone']) assert.ok(header.includes(col), col);
  const flat = JSON.stringify(rows);
  assert.match(flat, /Consentiu Mailing/);
  assert.doesNotMatch(flat, /Nao Consentiu Mailing/); // sem o termo atual, fora do mailing da empresa
  assert.doesNotMatch(flat, /Inscrito Sem App/);
  void yes;
  const mine = rows.find((r) => r[header.indexOf('Nome')] === 'Consentiu Mailing');
  assert.equal(mine[header.indexOf('CPF')], `${cpfYes.slice(0, 3)}.${cpfYes.slice(3, 6)}.${cpfYes.slice(6, 9)}-${cpfYes.slice(9)}`);
  assert.equal(mine[header.indexOf('Etnia')], 'Preta');
  assert.equal(mine[header.indexOf('Curso')], 'Economia');

  // Empresa B continua bloqueada; a lista do staff é a lista final.
  assert.equal((await t.api('post', '/company/exports', b.token).send({ format: 'csv', dataset: 'participants' })).status, 403);
  await t.api('put', '/staff/companies/mailing-access', staff).send({ companyIds: [b.id] });
  assert.equal((await t.api('post', '/company/exports', a.token).send({ format: 'csv', dataset: 'participants' })).status, 403);
  assert.equal((await t.api('post', '/company/exports', b.token).send({ format: 'csv', dataset: 'participants' })).status, 200);

  // Staff: mailing geral com todos, e a coluna de quem aceitou o termo atual.
  const s = await t.api('post', '/staff/exports', staff).send({ dataset: 'participants', format: 'xlsx' });
  const [sHeader, ...sRows] = await decryptXlsx(s.body.data, s.body.password);
  const all = JSON.stringify(sRows);
  assert.match(all, /Nao Consentiu Mailing/);
  assert.match(all, /Inscrito Sem App/);
  const noRow = sRows.find((r) => r[sHeader.indexOf('Nome')] === 'Nao Consentiu Mailing');
  assert.equal(noRow[sHeader.indexOf('Aceitou o termo atual')], 'não');

  // Empresa recusada perde a permissão; só staff altera permissões.
  await t.api('post', `/staff/companies/${b.id}/reject`, staff).send({ note: 'teste de recusa' });
  const list = await t.api('get', '/staff/companies?status=rejected', staff);
  assert.equal(list.body.companies.find((c) => c.id === b.id).mailingAccess, false);
  assert.equal((await t.api('put', '/staff/companies/mailing-access', a.token).send({ companyIds: [a.id] })).status, 403);
  assert.equal((await t.api('put', '/staff/companies/mailing-access', staff).send({ companyIds: [b.id] })).status, 400);
});
