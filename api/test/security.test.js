const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../src/security/crypto');
const { cnpjValid } = require('../src/routes/validators');
const { dayOf, clientTime } = require('../src/services/time');

test('QR: formato fixo, sem dado legível, determinístico e dependente do segredo', () => {
  const nonce = c.newQrNonce();
  const a = c.deriveQrPayload('secret-A-xxxxxxxxxxxxxxxxxxxxxxxxxxxx', 4242, nonce);
  assert.match(a, /^UBN1\.[A-Za-z0-9_-]{43}$/);
  assert.equal(c.deriveQrPayload('secret-A-xxxxxxxxxxxxxxxxxxxxxxxxxxxx', 4242, nonce), a);
  assert.notEqual(c.deriveQrPayload('secret-B-xxxxxxxxxxxxxxxxxxxxxxxxxxxx', 4242, nonce), a);
  assert.notEqual(c.deriveQrPayload('secret-A-xxxxxxxxxxxxxxxxxxxxxxxxxxxx', 4242, c.newQrNonce()), a);
  // Nada do participante aparece no conteúdo, nem decodificado.
  const decoded = Buffer.from(a.slice(5), 'base64url').toString('latin1');
  assert.ok(!a.includes('4242') && !decoded.includes('4242'));
  assert.equal(c.parseQrPayload(` ${a} `), a);
  assert.equal(c.parseQrPayload('https://evil.example/x'), null);
  assert.equal(c.parseQrPayload('UBN1.curto'), null);
});

test('senha: scrypt verifica a certa e recusa a errada', () => {
  const h = c.hashPassword('correta-123');
  assert.ok(h.startsWith('scrypt$'));
  assert.ok(c.verifyPassword('correta-123', h));
  assert.ok(!c.verifyPassword('errada-123', h));
  assert.ok(!c.verifyPassword('x', 'lixo'));
  assert.notEqual(c.hashPassword('correta-123'), h, 'sal aleatório');
});

test('CPF: só HMAC, aceita pontuação, recusa tamanho errado', () => {
  const s = 'pii-secret';
  assert.equal(c.cpfHash(s, '123.456.789-09'), c.cpfHash(s, '12345678909'));
  assert.equal(c.cpfHash(s, '123'), null);
  assert.ok(!c.cpfHash(s, '12345678909').includes('12345678909'));
});

test('CNPJ: dígitos verificadores', () => {
  assert.ok(cnpjValid('11.222.333/0001-81'));
  assert.ok(!cnpjValid('11.222.333/0001-82'));
  assert.ok(!cnpjValid('00000000000000'));
});

test('dia da feira no fuso de São Paulo, não em UTC', () => {
  assert.equal(dayOf('2026-10-21T01:30:00Z'), '2026-10-20'); // 22h30 local
  assert.equal(dayOf('2026-10-21T03:30:00Z'), '2026-10-21');
});

test('horário do aparelho absurdo é trocado por agora', () => {
  const now = new Date('2026-10-20T15:00:00Z');
  assert.equal(clientTime('2030-01-01T00:00:00Z', now), now);
  assert.equal(clientTime('não é data', now), now);
  assert.equal(clientTime('2026-10-20T14:00:00Z', now).toISOString(), '2026-10-20T14:00:00.000Z');
});

test('CPF: dígitos verificadores e cifra AES-GCM reversível só com a chave certa', () => {

  assert.equal(c.cpfValid('123.456.789-09'), true);
  assert.equal(c.cpfValid('123.456.789-00'), false);
  assert.equal(c.cpfValid('111.111.111-11'), false);
  const enc = c.encryptPii('segredo-de-teste-com-32-caracteres!!', '12345678909');
  assert.ok(enc.startsWith('v1.') && !enc.includes('12345678909'));
  assert.notEqual(enc, c.encryptPii('segredo-de-teste-com-32-caracteres!!', '12345678909')); // IV aleatório
  assert.equal(c.decryptPii('segredo-de-teste-com-32-caracteres!!', enc), '12345678909');
  assert.equal(c.decryptPii('outra-chave-qualquer-com-32-chars!!!', enc), null);
  assert.equal(c.formatCpf('12345678909'), '123.456.789-09');
});
