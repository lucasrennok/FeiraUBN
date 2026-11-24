// Testes de unidade das regras de validação e do cadastro completo. São
// rápidos (sem banco) e servem também ao mutation testing (Stryker): cada
// limite (mínimo, máximo, formato) tem um caso dentro e um caso fora.
const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../src/routes/validators');
const { missingProfileFields, profileComplete } = require('../src/services/profile');
const { csvCell, toCsv } = require('../src/services/exports');

const ok = (schema, value) => schema.safeParse(value).success;
const out = (schema, value) => schema.parse(value);

test('e-mail: limpa espaços, minúsculas, formato e tamanho', () => {
  assert.equal(out(v.email, '  Ana@UBN.Dev '), 'ana@ubn.dev');
  assert.equal(ok(v.email, 'sem-arroba'), false);
  assert.equal(ok(v.email, `${'a'.repeat(64)}@${'b'.repeat(180)}.dev`), true);
  assert.equal(ok(v.email, `${'a'.repeat(64)}@${'b'.repeat(190)}.dev`), false); // > 254
});

test('senha: 8 a 200 caracteres', () => {
  assert.equal(ok(v.password, '1234567'), false);
  assert.equal(ok(v.password, '12345678'), true);
  assert.equal(ok(v.password, 'x'.repeat(200)), true);
  assert.equal(ok(v.password, 'x'.repeat(201)), false);
});

test('texto opcional: vazio vira null; PATCH distingue ausente de apagar', () => {
  const t = v.optText(5);
  assert.equal(out(t, '  oi  '), 'oi');
  assert.equal(out(t, ''), null);
  assert.equal(out(t, null), null);
  assert.equal(out(t, undefined), null);
  assert.equal(ok(t, '123456'), false);
  assert.equal(ok(t, '12345'), true);

  const p = v.patchText(5);
  assert.equal(out(p, undefined), undefined); // ausente: não mexe no valor salvo
  assert.equal(out(p, ''), null); // vazio: apaga
  assert.equal(out(p, null), null);
  assert.equal(out(p, ' abc '), 'abc');
  assert.equal(ok(p, '123456'), false);
});

test('LinkedIn: só perfil do linkedin.com com https', () => {
  for (const good of [
    'https://www.linkedin.com/in/ana-silva',
    'https://linkedin.com/in/ana_silva/',
    'https://br.linkedin.com/in/ana.silva',
    'https://www.linkedin.com/pub/ana%20silva',
    'HTTPS://WWW.LINKEDIN.COM/IN/ANA',
  ]) {
    assert.equal(ok(v.linkedinUrl, good), true, good);
  }
  for (const bad of [
    'http://www.linkedin.com/in/ana',
    'https://linkedin.com.evil.com/in/ana',
    'https://evil.com/linkedin.com/in/ana',
    'https://www.linkedin.com/company/ubn',
    'https://www.linkedin.com/in/',
    'https://www.linkedin.com/in/ana?x=1',
    'javascript:alert(1)',
    'https://abcd.linkedin.com/in/ana',
    `https://www.linkedin.com/in/${'a'.repeat(300)}`,
  ]) {
    assert.equal(ok(v.linkedinUrl, bad), false, bad);
  }
  assert.equal(out(v.linkedinUrl, ''), null);
  assert.equal(out(v.linkedinUrl, ' https://www.linkedin.com/in/ana '), 'https://www.linkedin.com/in/ana');
});

test('site: http(s) sem espaços; vazio vira null', () => {
  assert.equal(out(v.website, 'https://ubn.org'), 'https://ubn.org');
  assert.equal(out(v.website, 'http://ubn.org/x'), 'http://ubn.org/x');
  assert.equal(out(v.website, ''), null);
  assert.equal(out(v.website, undefined), null);
  assert.equal(ok(v.website, 'ftp://ubn.org'), false);
  assert.equal(ok(v.website, 'https://ubn .org'), false);
  assert.equal(ok(v.website, `https://${'a'.repeat(300)}`), false);
});

test('CNPJ: dígitos verificadores e normalização', () => {
  assert.equal(v.cnpjValid('11.222.333/0001-81'), true);
  assert.equal(v.cnpjValid('11222333000181'), true);
  assert.equal(v.cnpjValid('11.222.333/0001-82'), false);
  assert.equal(v.cnpjValid('11.222.333/0001-71'), false);
  assert.equal(v.cnpjValid('00000000000000'), false);
  assert.equal(v.cnpjValid('1122233300018'), false);
  assert.equal(v.cnpjValid(''), false);
  assert.equal(v.cnpjValid(null), false);
  assert.equal(out(v.cnpj, ' 11.222.333/0001-81 '), '11222333000181');
  // Outro CNPJ válido (dígitos 0 no cálculo).
  assert.equal(v.cnpjValid('45.997.418/0001-53'), true);
});

test('usuário de login: 3 a 40, começa com letra ou número', () => {
  assert.equal(out(v.username, ' Joao.RH '), 'joao.rh');
  assert.equal(ok(v.username, 'ab'), false);
  assert.equal(ok(v.username, 'abc'), true);
  assert.equal(ok(v.username, `a${'b'.repeat(39)}`), true);
  assert.equal(ok(v.username, `a${'b'.repeat(40)}`), false);
  assert.equal(ok(v.username, '.joao'), false);
  assert.equal(ok(v.username, 'jo ao'), false);
  assert.equal(ok(v.username, 'joão'), false);
});

test('CPF, etnia e aceite do termo', () => {
  assert.equal(ok(v.cpf, '529.982.247-25'), true);
  assert.equal(ok(v.cpf, '529.982.247-24'), false);
  assert.equal(ok(v.cpf, `529.982.247-25${' '.repeat(10)}x`), false);
  for (const e of ['branca', 'preta', 'parda', 'amarela', 'indigena', 'nao_informar']) assert.equal(ok(v.ethnicity, e), true, e);
  assert.equal(ok(v.ethnicity, 'outra'), false);
  assert.equal(ok(v.acceptTerms, true), true);
  assert.equal(ok(v.acceptTerms, false), false);
  assert.equal(ok(v.acceptTerms, 'true'), false);
});

test('QR, clientKey, data e dia', () => {
  assert.equal(ok(v.qrText, ''), false);
  assert.equal(ok(v.qrText, 'x'), true);
  assert.equal(ok(v.qrText, 'x'.repeat(200)), true);
  assert.equal(ok(v.qrText, 'x'.repeat(201)), false);
  assert.equal(ok(v.clientKey, 'app-1234'), true);
  assert.equal(ok(v.clientKey, 'app-123'), false);
  assert.equal(ok(v.clientKey, 'k'.repeat(80)), true);
  assert.equal(ok(v.clientKey, 'k'.repeat(81)), false);
  assert.equal(ok(v.clientKey, 'app 12345'), false);
  assert.equal(ok(v.clientKey, 'a:b.c_d-e1'), true);
  assert.equal(ok(v.isoDate, '2026-11-20T15:00:00.000Z'), true);
  assert.equal(ok(v.isoDate, '2026-11-20T15:00:00-03:00'), true);
  assert.equal(ok(v.isoDate, '20/11/2026'), false);
  assert.equal(ok(v.isoDate, null), true);
  assert.equal(ok(v.day, '2026-11-20'), true);
  assert.equal(ok(v.day, '2026-1-20'), false);
  assert.equal(ok(v.day, '2026-11-20x'), false);
});

test('cadastro completo: cada obrigatório faltando aparece, na ordem', () => {
  const full = { ethnicity: 'parda', course: 'Direito', phone: '(19) 99999-0000', cpfEnc: 'v1.x' };
  assert.deepEqual(missingProfileFields(full), []);
  assert.equal(profileComplete(full), true);
  assert.deepEqual(missingProfileFields(null), ['ethnicity', 'course', 'phone', 'cpf']);
  assert.equal(profileComplete(null), false);
  assert.deepEqual(missingProfileFields({ ...full, ethnicity: null }), ['ethnicity']);
  assert.deepEqual(missingProfileFields({ ...full, course: ' D ' }), ['course']); // 1 letra depois do trim
  assert.deepEqual(missingProfileFields({ ...full, course: 'Di' }), []);
  assert.deepEqual(missingProfileFields({ ...full, course: null }), ['course']);
  assert.deepEqual(missingProfileFields({ ...full, phone: '(19) 9999' }), ['phone']); // 7 dígitos
  assert.deepEqual(missingProfileFields({ ...full, phone: '1999999999' }), []);
  assert.deepEqual(missingProfileFields({ ...full, phone: '12345678' }), []); // 8 dígitos: o mínimo
  assert.deepEqual(missingProfileFields({ ...full, phone: null }), ['phone']);
  assert.deepEqual(missingProfileFields({ ...full, cpfEnc: null }), ['cpf']);
  assert.equal(profileComplete({ ...full, cpfEnc: null }), false);
  assert.deepEqual(missingProfileFields({}), ['ethnicity', 'course', 'phone', 'cpf']);
});

test('CSV: células com fórmula, aspas, vírgula, ponto e vírgula e quebra de linha', () => {
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(0), '0');
  assert.equal(csvCell('Ana'), 'Ana');
  assert.equal(csvCell('=SOMA(A1)'), "'=SOMA(A1)");
  assert.equal(csvCell('+55 19'), "'+55 19");
  assert.equal(csvCell('-1'), "'-1");
  assert.equal(csvCell('@x'), "'@x");
  assert.equal(csvCell('\tx'), "'\tx");
  assert.equal(csvCell('a=b'), 'a=b');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('a\nb'), '"a\nb"');
  assert.equal(csvCell('diz "oi"'), '"diz ""oi"""');
  assert.equal(csvCell('=a,b'), `"'=a,b"`);
  const csv = toCsv([{ key: 'n', label: 'Nome' }], [{ n: 'Ana' }]);
  assert.ok(csv.startsWith('\uFEFFNome\n'));
  assert.ok(csv.endsWith('Ana\n'));
});

// ── SMTP: TLS obrigatório fora da máquina local ─────────────────────────────
const { smtpTransportOptions } = require('../src/services/mailer');

test('SMTP exige STARTTLS na 587 e TLS direto com smtps://', () => {
  // Credencial aleatória (com / e @, que precisam de escape na URL).
  const user = `u${require('node:crypto').randomBytes(4).toString('hex')}`;
  const pass = `${require('node:crypto').randomBytes(6).toString('hex')}/@`;
  const ses = smtpTransportOptions({
    url: `smtp://${user}:${encodeURIComponent(pass)}@email-smtp.sa-east-1.amazonaws.com:587`,
  });
  assert.equal(ses.host, 'email-smtp.sa-east-1.amazonaws.com');
  assert.equal(ses.port, 587);
  assert.equal(ses.secure, false);
  assert.equal(ses.requireTLS, true);
  assert.deepEqual(ses.auth, { user, pass });

  const tls = smtpTransportOptions({ url: 'smtps://mail.example.com' });
  assert.equal(tls.port, 465);
  assert.equal(tls.secure, true);
  assert.equal(tls.requireTLS, false); // já é TLS desde o início

  const campos = smtpTransportOptions({ host: 'mail.example.com', user: '', pass: '' });
  assert.equal(campos.port, 587);
  assert.equal(campos.requireTLS, true);
  assert.equal(campos.auth, undefined);
});

test('SMTP sem TLS só para servidor de testes na própria máquina', () => {
  for (const url of ['smtp://localhost:1025', 'smtp://127.0.0.1:1025', 'smtp://[::1]:1025']) {
    assert.equal(smtpTransportOptions({ url }).requireTLS, false, url);
  }
  assert.equal(smtpTransportOptions({ url: 'smtp://mailpit.example.com:1025' }).requireTLS, true);
});
