// QR Code por e-mail e em arquivo (PNG/PDF) e bloqueio de quem não aceitou o
// Termo de Aceite atual (portaria e estandes).
const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const { makeApp } = require('./helpers');
const { TERMS_VERSION } = require('../src/legal/terms');
const { pdfSafe } = require('../src/services/qrDelivery');

let t;
let staff;

test.before(async () => {
  t = await makeApp();
  staff = await t.login('staff@test.dev', 'staffpass123');
});
test.after(async () => t.close());

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const sentTo = (email) => t.mailer.sent.filter((m) => m.to === email);

test('cadastro manda o QR Code por e-mail, com PNG e PDF anexos', async () => {
  const p = await t.registerParticipant({ name: 'Júlia Conceição <b>' });
  await t.mailer.idle();
  assert.equal(sentTo(p.email).length, 1);
  const mail = sentTo(p.email)[0];
  assert.match(mail.subject, /QR Code/);
  assert.match(mail.text, /Júlia/);
  // Nome vai escapado no HTML (sem injeção de marcação).
  assert.ok(!mail.html.includes('<b>'));
  assert.match(mail.html, /cid:qr-entrada/);

  const [png, pdf] = mail.attachments;
  assert.equal(png.contentType, 'image/png');
  assert.ok(png.content.subarray(0, 8).equals(PNG_SIGNATURE));
  assert.equal(pdf.contentType, 'application/pdf');
  assert.equal(pdf.content.subarray(0, 5).toString(), '%PDF-');
  const doc = await PDFDocument.load(pdf.content);
  assert.equal(doc.getPageCount(), 1);
  // Nunca vai senha, CPF ou token de sessão no e-mail.
  assert.doesNotMatch(String(mail.raw), new RegExp(p.token));
  const row = await t.ctx.models.Participant.findByPk(p.account.participant.id);
  assert.ok(row.qrEmailedAt);

  // Termo novo aceito depois (ou qualquer outro login): NÃO manda de novo.
  await t.ctx.models.Account.update({ termsVersion: '2026-11-v2' }, { where: { participantId: row.id } });
  assert.equal((await t.api('post', '/me/terms/accept', p.token).send({ version: TERMS_VERSION })).status, 200);
  await t.api('post', '/me/terms/accept', p.token).send({ version: TERMS_VERSION });
  await t.mailer.idle();
  assert.equal(sentTo(p.email).length, 1);
});

test('e-mail sai uma vez só mesmo com aceites simultâneos', async () => {
  const pp = await t.ctx.models.Participant.create({
    name: 'Corrida',
    email: 'corrida@test.dev',
    ethnicity: 'branca',
    course: 'X',
    phone: '(19) 90000-1111',
    cpfEnc: 'v1.x',
    source: 'app',
  });
  await Promise.all([1, 2, 3, 4].map(() => t.ctx.qrDelivery.sendOnce(pp.id)));
  await t.mailer.idle();
  assert.equal(sentTo('corrida@test.dev').length, 1);
});

test('app baixa o QR em PNG ou PDF, e pode reenviar por e-mail', async () => {
  const p = await t.registerParticipant({ name: 'Arquivo Qr' });
  const png = await t.api('get', '/me/qr/file?format=png', p.token);
  assert.equal(png.status, 200);
  assert.equal(png.headers['cache-control'], 'no-store');
  assert.equal(png.body.mimeType, 'image/png');
  assert.match(png.body.fileName, /^qr-ubn-arquivo-qr\.png$/);
  assert.ok(Buffer.from(png.body.data, 'base64').subarray(0, 8).equals(PNG_SIGNATURE));

  const pdf = await t.api('get', '/me/qr/file?format=pdf', p.token);
  assert.equal(pdf.body.mimeType, 'application/pdf');
  assert.equal(Buffer.from(pdf.body.data, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.equal((await t.api('get', '/me/qr/file?format=gif', p.token)).status, 400);

  // O e-mail sai só no cadastro: gerar QR novo ou baixar não manda outro.
  await t.mailer.idle();
  const before = t.mailer.sent.length;
  const rot = await t.api('post', '/me/qr/rotate', p.token).send({});
  assert.equal(rot.status, 200);
  assert.equal(rot.body.emailed, undefined);
  await t.mailer.idle();
  assert.equal(t.mailer.sent.length, before);
  // Não existe rota de reenvio.
  assert.equal((await t.api('post', '/me/qr/email', p.token).send({})).status, 404);

  // Só o participante tem QR; empresa/staff não usam estas rotas.
  assert.equal((await t.api('get', '/me/qr/file', staff)).status, 403);
});

test('sem servidor de e-mail, o cadastro segue normal e o QR sai pelo app', async () => {
  // Mesmo app com o e-mail desligado (um segundo app apagaria o banco de
  // testes compartilhado no PostgreSQL).
  await t.mailer.idle();
  t.mailer.enabled = false;
  try {
    const before = t.mailer.sent.length;
    const p = await t.registerParticipant();
    assert.equal((await t.api('get', '/me/qr/file?format=pdf', p.token)).status, 200);
    await t.mailer.idle();
    assert.equal(t.mailer.sent.length, before);
    // Não marca como enviado: se o SMTP for configurado, o próximo 1º aceite envia.
    assert.equal((await t.ctx.models.Participant.findByPk(p.account.participant.id)).qrEmailedAt, null);
  } finally {
    t.mailer.enabled = true;
  }
});

test('conta com cadastro incompleto: completa os dados, depois aceita o termo', async () => {
  // Conta antiga (de antes dos campos obrigatórios): sem etnia, telefone e CPF.
  const p = await t.ctx.models.Participant.create({ name: 'Conta Antiga', email: 'antiga@test.dev', course: 'Direito', source: 'app' });
  await t.ctx.models.Account.create({
    role: 'participant',
    email: 'antiga@test.dev',
    name: 'Conta Antiga',
    participantId: p.id,
    passwordHash: require('../src/security/crypto').hashPassword('antiga12345'),
  });
  const raw = await t.loginRaw('antiga@test.dev', 'antiga12345');
  assert.equal(raw.account.profileComplete, false);
  assert.deepEqual(raw.account.participant.missingFields, ['ethnicity', 'phone', 'cpf']);
  assert.equal(raw.account.termsAccepted, false);
  const tok = raw.token;

  // Nada funciona antes: nem QR, nem aceitar o termo (a ordem é dados → termo).
  const qr = await t.api('get', '/me/qr', tok);
  assert.equal(qr.status, 403);
  assert.equal(qr.body.error, 'profile_incomplete');
  assert.equal((await t.api('post', '/me/terms/accept', tok).send({ version: TERMS_VERSION })).body.error, 'profile_incomplete');
  // Os obrigatórios valem aqui também.
  assert.equal(
    (await t.api('post', '/me/complete-profile', tok).send({ ethnicity: 'branca', course: 'Direito', phone: '(19) 95555-0000' })).status,
    400
  );
  assert.equal(
    (
      await t
        .api('post', '/me/complete-profile', tok)
        .send({ ethnicity: 'x', course: 'Direito', phone: '(19) 95555-0000', cpf: t.randomCpf() })
    ).status,
    400
  );

  const done = await t
    .api('post', '/me/complete-profile', tok)
    .send({ ethnicity: 'amarela', course: 'Direito', phone: '(19) 95555-0000', cpf: t.randomCpf() });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.account.profileComplete, true);
  assert.deepEqual(done.body.account.participant.missingFields, []);

  // Completar os dados ainda não manda e-mail: falta o termo.
  await t.mailer.idle();
  assert.equal(sentTo('antiga@test.dev').length, 0);
  assert.equal((await t.api('get', '/me/qr', tok)).body.error, 'terms_required');

  // Aceitou o termo pela primeira vez: o QR vai por e-mail, uma vez só.
  await t.api('post', '/me/terms/accept', tok).send({ version: TERMS_VERSION });
  assert.equal((await t.api('get', '/me/qr', tok)).status, 200);
  await t.mailer.idle();
  assert.equal(sentTo('antiga@test.dev').length, 1);
  await t.api('post', '/me/terms/accept', tok).send({ version: TERMS_VERSION });
  await t.loginRaw('antiga@test.dev', 'antiga12345');
  await t.mailer.idle();
  assert.equal(sentTo('antiga@test.dev').length, 1);

  // Obrigatórios podem ser trocados no perfil, não apagados.
  assert.equal((await t.api('patch', '/me/profile', tok).send({ phone: '' })).status, 400);
  // Só participante usa esta rota.
  assert.equal((await t.api('post', '/me/complete-profile', staff).send({})).status, 403);
});

test('quem não aceitou o termo atual não entra nem tem o QR lido nos estandes', async () => {
  const reg = await t.api('post', '/auth/register/company').send({
    companyName: 'Termo SA',
    cnpj: '11.222.333/0001-81',
    contactName: 'Dona',
    email: 'termo@empresa.dev',
    password: 'empresa123',
    acceptTerms: true,
  });
  await t.api('post', `/staff/companies/${reg.body.account.company.id}/approve`, staff).send({});
  const co = reg.body.token;

  const p = await t.registerParticipant({ name: 'Termo Antigo' });
  const qr = (await t.api('get', '/me/qr', p.token)).body.qr;
  // Simula alguém que aceitou uma versão anterior e ainda não abriu o app.
  await t.ctx.models.Account.update({ termsVersion: '2026-11-v2' }, { where: { participantId: p.account.participant.id } });

  const gate = await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: t.key() });
  assert.equal(gate.status, 403);
  assert.equal(gate.body.error, 'terms_not_accepted');
  assert.match(gate.body.message, /Termo Antigo/);
  const stand = await t.api('post', '/company/scans', co).send({ qr, clientKey: t.key() });
  assert.equal(stand.status, 403);
  assert.equal(stand.body.error, 'terms_not_accepted');

  // Depois de aceitar no app, passa normalmente.
  const ok = await t.api('post', '/me/terms/accept', p.token).send({ version: TERMS_VERSION });
  assert.equal(ok.status, 200);
  assert.equal((await t.api('post', '/staff/checkins', staff).send({ qr, clientKey: t.key() })).status, 201);
  assert.equal((await t.api('post', '/company/scans', co).send({ qr, clientKey: t.key() })).status, 201);
});

test('PDF aceita nomes com acentos e troca caracteres fora do alfabeto latino', () => {
  assert.equal(pdfSafe('João Ávila — Conceição'), 'João Ávila — Conceição');
  assert.equal(pdfSafe('Ana 🎉 李'), 'Ana ? ?');
});
