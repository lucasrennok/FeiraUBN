// Limites de requisição com a feira em mente: todo mundo no Wi-Fi do local sai
// pelo mesmo IP. Os limites contam por conta; o limite por IP é só um teto.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { makeApp } = require('./helpers');

const wrong = () => crypto.randomBytes(9).toString('base64url');
// O helper não devolve a senha: passamos uma e guardamos.
async function person(t) {
  const password = crypto.randomBytes(12).toString('base64url');
  const p = await t.registerParticipant({ password });
  return { ...p, password };
}

test('muitas pessoas entram pelo mesmo IP (Wi-Fi da feira)', async () => {
  const t = await makeApp({ disableRateLimit: false });
  try {
    // 25 cadastros + 25 logins do mesmo IP: antes parava no 21º.
    const people = [];
    for (let i = 0; i < 25; i += 1) people.push(await person(t));
    for (const p of people) {
      const res = await t.api('post', '/auth/login').send({ login: p.email, password: p.password });
      assert.equal(res.status, 200, `login de ${p.email}`);
    }
  } finally {
    await t.close();
  }
});

test('força bruta numa conta é bloqueada sem travar as outras', async () => {
  const t = await makeApp({ disableRateLimit: false });
  try {
    const victim = await person(t);
    const other = await person(t);
    // O cadastro já contou 1 para esse e-mail: + 19 erradas = 20, o limite.
    for (let i = 0; i < 19; i += 1) {
      const res = await t.api('post', '/auth/login').send({ login: victim.email, password: wrong() });
      assert.equal(res.status, 401);
    }
    // Maiúsculas e espaços não driblam o limite.
    const blocked = await t.api('post', '/auth/login').send({ login: `  ${victim.email.toUpperCase()} `, password: wrong() });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error, 'too_many_requests');
    const stillBlocked = await t.api('post', '/auth/login').send({ login: victim.email, password: victim.password });
    assert.equal(stillBlocked.status, 429);

    const ok = await t.api('post', '/auth/login').send({ login: other.email, password: other.password });
    assert.equal(ok.status, 200);
  } finally {
    await t.close();
  }
});

test('teto por IP (AUTH_IP_LIMIT) para quem testa muitas contas', async () => {
  const t = await makeApp({ disableRateLimit: false, authIpLimit: 5 });
  try {
    for (let i = 0; i < 5; i += 1) {
      const res = await t.api('post', '/auth/login').send({ login: `x${i}@test.dev`, password: wrong() });
      assert.equal(res.status, 401);
    }
    const res = await t.api('post', '/auth/login').send({ login: 'x9@test.dev', password: wrong() });
    assert.equal(res.status, 429);
  } finally {
    await t.close();
  }
});

test('limite de leitura de QR é por leitor, não por IP', async () => {
  const t = await makeApp({ disableRateLimit: false });
  try {
    const staffA = await t.login('staff@test.dev', 'staffpass123');
    const pwB = crypto.randomBytes(12).toString('base64url');
    const created = await t.api('post', '/staff/accounts', staffA).send({ email: 'leitor2@test.dev', name: 'Leitor 2', password: pwB });
    assert.equal(created.status, 201);
    const staffB = await t.login('leitor2@test.dev', pwB);

    const p = await person(t);
    const pt = await t.login(p.email, p.password);
    const { qr } = (await t.api('get', '/me/qr', pt)).body;

    const checkin = (token) => t.api('post', '/staff/checkins', token).send({ qr, clientKey: t.key() });
    for (let i = 0; i < 240; i += 1) assert.notEqual((await checkin(staffA)).status, 429, `leitura ${i + 1}`);
    assert.equal((await checkin(staffA)).status, 429);
    // Outro leitor no mesmo IP continua lendo.
    assert.notEqual((await checkin(staffB)).status, 429);
  } finally {
    await t.close();
  }
});
