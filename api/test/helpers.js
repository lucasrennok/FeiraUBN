// Cria um app isolado para cada arquivo de teste.
// TEST_DATABASE_URL=postgres://... roda a mesma suíte em PostgreSQL.
const crypto = require('node:crypto');
const request = require('supertest');
const { Client } = require('pg');
const { createApp } = require('../src/app');

const DB_URL = process.env.TEST_DATABASE_URL || 'sqlite::memory:';

async function resetPostgres(url) {
  const client = new Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();
}

function fakeFairMonitor() {
  const calls = [];
  return {
    calls,
    enabled: true,
    logoUrl: (p) => p,
    async forwardVisit({ company, participant, interest }) {
      calls.push({ token: company.fairMonitorToken, badgeId: participant.badgeId, clientKey: interest.clientKey });
      if (!company.fairMonitorToken || !participant.badgeId) return { status: 'skipped' };
      return { status: 'sent' };
    },
  };
}

async function makeApp(overrides = {}, deps = {}) {
  if (DB_URL.startsWith('postgres')) await resetPostgres(DB_URL);
  const fairMonitor = deps.fairMonitor || fakeFairMonitor();
  const app = await createApp(
    {
      databaseUrl: DB_URL,
      dbAutoMigrate: true,
      disableRateLimit: true,
      qrSecret: 'test-qr-secret-0123456789abcdef0123456789',
      piiSecret: 'test-pii-secret-0123456789abcdef012345678',
      bootstrapStaff: { email: 'staff@test.dev', password: 'staffpass123', name: 'Staff' },
      // E-mails ficam em memória (t.mailer.sent), nada sai da máquina.
      mail: { mode: 'memory', from: 'Feira UBN <teste@ubn.dev>' },
      ...overrides,
    },
    { fairMonitor }
  );
  const agent = request(app);
  const api = (method, path, token) => {
    const r = agent[method](`/api/v1${path}`);
    return token ? r.set('Authorization', `Bearer ${token}`) : r;
  };
  // Login "cru": devolve o corpo inteiro (para testar o termo pendente).
  async function loginRaw(login, password) {
    const res = await api('post', '/auth/login').send({ login, password });
    if (res.status !== 200) throw new Error(`login ${login}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  }
  // Login como o app faz: se o termo estiver pendente, aceita antes de seguir.
  async function login(id, password) {
    const body = await loginRaw(id, password);
    if (!body.account.termsAccepted) {
      const terms = await api('get', '/auth/terms');
      const ok = await api('post', '/me/terms/accept', body.token).send({ version: terms.body.terms.version });
      if (ok.status !== 200) throw new Error(`terms ${id}: ${ok.status} ${JSON.stringify(ok.body)}`);
    }
    return body.token;
  }
  async function registerParticipant(data = {}) {
    const n = crypto.randomBytes(4).toString('hex');
    // Senha aleatória por pessoa (sem credencial fixa no código de teste).
    const body = {
      name: `Pessoa ${n}`,
      email: `p${n}@test.dev`,
      password: crypto.randomBytes(12).toString('base64url'),
      cpf: randomCpf(),
      ethnicity: 'parda',
      phone: '(19) 90000-0000',
      course: 'Engenharia',
      acceptTerms: true,
      ...data,
    };
    const res = await api('post', '/auth/register/participant').send(body);
    if (res.status !== 201) throw new Error(`register: ${res.status} ${JSON.stringify(res.body)}`);
    return { ...res.body, email: body.email };
  }
  const key = () => `k-${crypto.randomUUID()}`;
  return {
    app,
    api,
    login,
    loginRaw,
    registerParticipant,
    key,
    randomCpf,
    fairMonitor,
    ctx: app.locals.ctx,
    mailer: app.locals.ctx.mailer,
    close: app.locals.close,
  };
}

/** CPF aleatório com dígitos verificadores válidos (só para testes). */
function randomCpf() {
  const d = Array.from({ length: 9 }, () => crypto.randomInt(10));
  if (d.every((x) => x === d[0])) d[8] = (d[0] + 1) % 10;
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((acc, x, i) => acc + x * (len + 1 - i), 0);
    const r = (sum * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join('');
}

module.exports = { makeApp, fakeFairMonitor, DB_URL, randomCpf };
