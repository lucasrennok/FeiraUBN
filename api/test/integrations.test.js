const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { Sequelize } = require('sequelize');
const { makeApp } = require('./helpers');
const { fairMonitorClient, readFairMonitorRoster, readFairMonitorStands } = require('../src/integrations/fairMonitor');
const { rosterQuery } = require('../src/integrations/bigquery');

// Um banco no formato do fair-monitor (as colunas que ele realmente tem).
async function makeFairMonitorDb() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fm-')), 'fair-monitor.db');
  const db = new Sequelize({ dialect: 'sqlite', storage: file, logging: false });
  await db.query(
    `CREATE TABLE stands (id INTEGER PRIMARY KEY, name TEXT, token TEXT, slug TEXT, tier TEXT, logo TEXT, logo_bg TEXT, created_at TEXT)`
  );
  await db.query(
    `CREATE TABLE participants (id INTEGER PRIMARY KEY, name TEXT, email TEXT, phone TEXT, whatsapp TEXT, cpf TEXT, linkedin TEXT, university TEXT, course TEXT, gender TEXT)`
  );
  await db.query(
    `INSERT INTO stands VALUES (1,'DHL','aaaabbbbccccdddd0000111122223333','dhl','master','/img/stands/dhl.jpg','light',''),(2,'Ambev','eeeeffff00001111222233334444aaaa','ambev','jornada','/img/stands/ambev.png','light','')`
  );
  await db.query(`INSERT INTO participants VALUES
    (1001,'Maria Souza','maria@sympla.dev','(19) 98888-1111','5519988881111','12345678909','https://www.linkedin.com/in/maria-s','Unicamp','Economia','x'),
    (1002,'José Lima','jose@sympla.dev',NULL,NULL,'98765432100',NULL,'USP','Direito','y')`);
  await db.close();
  return file;
}

test('importa inscritos e estandes do banco do fair-monitor; participante reivindica a inscrição com CPF', async () => {
  const fmDb = await makeFairMonitorDb();
  const t = await makeApp({
    fairMonitor: { dbPath: fmDb, baseUrl: 'http://fm.local', timeoutMs: 1000 },
    roster: { source: 'fair-monitor-sqlite' },
  });
  const staff = await t.login('staff@test.dev', 'staffpass123');

  const imp = await t.api('post', '/staff/integrations/roster/import', staff).send({});
  assert.equal(imp.status, 200, JSON.stringify(imp.body));
  assert.equal(imp.body.imported, 2);
  // Reimportar não duplica (upsert pelo número do crachá).
  assert.equal((await t.api('post', '/staff/integrations/roster/import', staff).send({})).body.updated, 2);

  const stands = await t.api('post', '/staff/integrations/fair-monitor/import-stands', staff).send({});
  assert.deepEqual(stands.body, { created: 2, updated: 0, total: 2 });
  const vitrine = await t.api('get', '/companies');
  assert.deepEqual(
    vitrine.body.companies.map((c) => c.name),
    ['Ambev', 'DHL']
  );

  // Mesmo e-mail da inscrição: CPF é obrigatório; CPF errado recusa; certo vincula.
  const base = {
    name: 'Maria',
    email: 'maria@sympla.dev',
    password: 'senha12345',
    acceptTerms: true,
    ethnicity: 'preta',
    phone: '(19) 98888-0000',
    course: 'Direito',
  };
  const noCpf = await t.api('post', '/auth/register/participant').send(base);
  assert.equal(noCpf.status, 400);
  const invalid = await t.api('post', '/auth/register/participant').send({ ...base, cpf: '111.111.111-11' });
  assert.equal(invalid.status, 400);
  const wrong = await t.api('post', '/auth/register/participant').send({ ...base, cpf: '529.982.247-25' });
  assert.equal(wrong.status, 403);
  const ok = await t.api('post', '/auth/register/participant').send({ ...base, cpf: '123.456.789-09' });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const me = ok.body.account.participant;
  assert.equal(me.badgeId, 1001);
  assert.equal(me.name, 'Maria Souza');
  assert.equal(me.linkedinUrl, 'https://www.linkedin.com/in/maria-s');
  // LinkedIn editado no app sobrevive a uma nova importação.
  await t.api('patch', '/me/profile', ok.body.token).send({ linkedinUrl: 'https://www.linkedin.com/in/maria-nova' });
  await t.api('post', '/staff/integrations/roster/import', staff).send({});
  assert.equal((await t.api('get', '/me', ok.body.token)).body.account.participant.linkedinUrl, 'https://www.linkedin.com/in/maria-nova');

  // Leitura por empresa importada → encaminhada ao fair-monitor com o número do crachá.
  const dhl = (await t.api('get', '/staff/companies?status=approved', staff)).body.companies.find((c) => c.name === 'DHL');
  assert.equal(dhl.fairMonitorLinked, true);
  await t.api('post', `/staff/companies/${dhl.id}/accounts`, staff).send({ email: 'rh@dhl.dev', password: 'dhl1234567' });
  const dhlTok = await t.login('rh@dhl.dev', 'dhl1234567');
  const qr = (await t.api('get', '/me/qr', ok.body.token)).body.qr;
  const scan = await t.api('post', '/company/scans', dhlTok).send({ qr, clientKey: t.key() });
  assert.equal(scan.status, 201);
  const call = t.fairMonitor.calls.at(-1);
  assert.equal(call.token, 'aaaabbbbccccdddd0000111122223333');
  assert.equal(call.badgeId, 1001);
  // O envio roda em segundo plano: espera o status chegar a 'sent'.
  let sent = 0;
  for (let i = 0; i < 40 && sent !== 1; i += 1) {
    sent = (await t.api('get', '/staff/dashboard', staff)).body.integrations.fairMonitorForwarding.sent || 0;
    if (sent !== 1) await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(sent, 1);
  await t.close();
});

test('fair-monitor com schema alterado: coluna obrigatória ausente falha com mensagem clara', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fm-')), 'fair-monitor.db');
  const db = new Sequelize({ dialect: 'sqlite', storage: file, logging: false });
  await db.query('CREATE TABLE stands (id INTEGER PRIMARY KEY, name TEXT)'); // sem token
  await db.query('CREATE TABLE participants (id INTEGER PRIMARY KEY, name TEXT, email TEXT)'); // sem colunas opcionais
  await db.close();
  await assert.rejects(readFairMonitorStands(file), /stands.*token/);
  assert.deepEqual(await readFairMonitorRoster(file), []);
});

test('cliente HTTP do fair-monitor: envia a visita no formato da API dele e trata 410', async () => {
  const received = [];
  let mode = 'open';
  const fm = express();
  fm.use(express.json());
  fm.post('/api/stands/:token/visits', (req, res) => {
    received.push({ token: req.params.token, ...req.body });
    if (mode === 'closed') return res.status(410).json({ closed: true });
    return res.status(201).json({ inserted: true });
  });
  const server = http.createServer(fm).listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const client = fairMonitorClient({ fairMonitor: { baseUrl: url, timeoutMs: 2000 } });
  const args = {
    company: { fairMonitorToken: 'abc123abc123abc1' },
    participant: { badgeId: 1001 },
    interest: { clientKey: 'k-1', capturedAt: new Date('2026-10-20T15:00:00Z') },
  };
  assert.deepEqual(await client.forwardVisit(args), { status: 'sent' });
  assert.deepEqual(received[0], {
    token: 'abc123abc123abc1',
    participantId: '1001',
    clientKey: 'ubn-app:k-1',
    capturedAt: '2026-10-20T15:00:00.000Z',
  });
  mode = 'closed';
  assert.equal((await client.forwardVisit(args)).status, 'failed');
  assert.equal((await client.forwardVisit({ ...args, participant: { badgeId: null } })).status, 'skipped');
  server.close();
  const down = fairMonitorClient({ fairMonitor: { baseUrl: 'http://127.0.0.1:1', timeoutMs: 500 } });
  assert.equal((await down.forwardVisit(args)).status, 'failed');
});

test('consulta do BigQuery usa a tabela gold e as colunas do formulário do Sympla', () => {
  const sql = rosterQuery('ubn-data.gold.tabela');
  assert.match(sql, /`id_inscricao_simplificado` AS `id`/);
  assert.match(sql, /`Qual é o seu LinkedIn_` AS `linkedin`/);
  assert.match(sql, /FROM `ubn-data.gold.tabela`/);
  assert.doesNotMatch(sql, /gênero|Raça|PCD/);
});
