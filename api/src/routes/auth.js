// Login, cadastro de participante, solicitação de cadastro de empresa, logout.
const express = require('express');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth } = require('../middleware/auth');
const { hashPassword, verifyPassword, DUMMY_HASH, cpfHash, safeEqualHex, encryptPii } = require('../security/crypto');
const { z, email, password, optText, cnpj, website, acceptTerms, cpf, ethnicity } = require('./validators');
const { accountView } = require('./serializers');
const { TERMS_VERSION, termsView } = require('../legal/terms');

// `login` aceita e-mail ou usuário (funcionários de empresa). `email` continua
// aceito por compatibilidade com versões anteriores do app.
const loginSchema = z
  .object({
    login: z.string().trim().toLowerCase().min(1).max(254).optional(),
    email: z.string().trim().toLowerCase().min(1).max(254).optional(),
    password: z.string().min(1).max(200),
  })
  .refine((b) => b.login || b.email, { message: 'informe e-mail ou usuário', path: ['login'] });

const participantSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email,
  password,
  // Cadastro do participante: nome, etnia, curso, e-mail, CPF e telefone são
  // obrigatórios (vão para o mailing). Universidade é opcional.
  phone: z.string().trim().min(8, 'informe o telefone com DDD').max(40),
  university: optText(200),
  course: z.string().trim().min(2, 'informe o curso').max(200),
  // CPF: guardado cifrado (mailing) e como HMAC (busca e vínculo com o Sympla).
  cpf,
  ethnicity,
  // Termo de Aceite de uso, armazenamento e compartilhamento (obrigatório).
  acceptTerms,
});

const companySchema = z.object({
  companyName: z.string().trim().min(2).max(200),
  cnpj,
  contactName: z.string().trim().min(2).max(200),
  email,
  password,
  contactPhone: optText(40),
  website,
  description: optText(2000),
  acceptTerms,
});

/** Grava o aceite do termo na conta e o registro de prova. */
async function recordTerms(models, account, context, transaction) {
  const now = new Date();
  await account.update({ termsVersion: TERMS_VERSION, termsAcceptedAt: now }, { transaction });
  await models.TermsAcceptance.create({ accountId: account.id, version: TERMS_VERSION, acceptedAt: now, context }, { transaction });
}

function createAuthRouter({ models, sequelize, config, sessions, qr, limiter, qrDelivery }) {
  const router = express.Router();
  const { Account, Participant, Company } = models;

  const loadAccount = (id) => Account.findByPk(id, { include: [Participant, Company] });

  // Texto do termo, para ler antes de se cadastrar (público).
  router.get('/terms', (req, res) => res.json({ terms: termsView() }));

  router.post(
    '/login',
    limiter,
    asyncHandler(async (req, res) => {
      const body = parse(loginSchema, req.body);
      const id = body.login || body.email;
      const where = id.includes('@') ? { email: id } : { username: id };
      const account = await Account.findOne({ where });
      // Mesmo custo com ou sem conta, e mesma resposta: não revela e-mails.
      const ok = verifyPassword(body.password, account ? account.passwordHash : DUMMY_HASH);
      if (!account || !ok) throw new HttpError(401, 'invalid_credentials', 'E-mail ou senha incorretos');
      if (account.status === 'disabled') throw new HttpError(403, 'account_disabled', 'Conta desativada');
      // A conta pode precisar aceitar o termo (account.termsAccepted = false):
      // o app mostra o termo antes de qualquer outra tela.
      const session = await sessions.create(account);
      res.json({ token: session.token, expiresAt: session.expiresAt, account: accountView(await loadAccount(account.id)) });
    })
  );

  router.post(
    '/register/participant',
    limiter,
    asyncHandler(async (req, res) => {
      const body = parse(participantSchema, req.body);
      if (await Account.findOne({ where: { email: body.email } })) {
        throw new HttpError(409, 'email_in_use', 'Já existe uma conta com este e-mail');
      }

      const account = await sequelize.transaction(async (transaction) => {
        const hash = cpfHash(config.piiSecret, body.cpf);
        const personal = {
          phone: body.phone,
          course: body.course,
          ethnicity: body.ethnicity,
          cpfHash: hash,
          cpfEnc: encryptPii(config.piiSecret, body.cpf.replace(/\D/g, '')),
          // Compartilhar com as empresas é condição do evento (Termo de Aceite).
          shareContact: true,
        };
        // Inscrito do Sympla ainda sem conta: vincula, desde que o CPF confira.
        // Assim a pessoa mantém o número do crachá e o que já foi registrado no
        // fair-monitor. A inscrição é achada pelo e-mail ou, se o e-mail mudou,
        // pelo próprio CPF.
        const rosterMatch = await Participant.findOne({
          where: { email: body.email, source: 'roster' },
          include: [{ model: Account, required: false }],
          transaction,
        });
        if (rosterMatch && !rosterMatch.Account && rosterMatch.cpfHash && !safeEqualHex(rosterMatch.cpfHash, hash)) {
          throw new HttpError(403, 'roster_claim_mismatch', 'O CPF não confere com a inscrição deste e-mail');
        }
        const sameCpf = await Participant.findAll({
          where: { cpfHash: hash },
          include: [{ model: Account, required: false }],
          transaction,
        });
        // Um CPF, uma conta.
        if (sameCpf.some((p) => p.Account)) {
          throw new HttpError(409, 'cpf_in_use', 'Já existe uma conta com este CPF');
        }
        let participant =
          (rosterMatch && !rosterMatch.Account && (rosterMatch.cpfHash || !sameCpf.length) ? rosterMatch : null) ||
          sameCpf.find((p) => p.source === 'roster') ||
          null;
        if (participant) {
          await participant.update(
            { ...personal, email: body.email, university: participant.university || body.university },
            { transaction }
          );
        } else {
          participant = await Participant.create(
            { ...personal, name: body.name, email: body.email, university: body.university, source: 'app' },
            { transaction }
          );
        }
        const created = await Account.create(
          {
            role: 'participant',
            email: body.email,
            name: participant.name,
            passwordHash: hashPassword(body.password),
            participantId: participant.id,
          },
          { transaction }
        );
        await recordTerms(models, created, 'register', transaction);
        await qr.issue(participant.id, { transaction });
        return created;
      });

      // O cadastro já inclui o aceite do termo: manda o QR por e-mail (PNG +
      // PDF), sem atrasar a resposta. É o único envio; depois, o app salva o QR.
      await qrDelivery.sendOnce(account.participantId);

      const session = await sessions.create(account);
      res.status(201).json({ token: session.token, expiresAt: session.expiresAt, account: accountView(await loadAccount(account.id)) });
    })
  );

  // A empresa NÃO entra no evento sozinha: isto cria uma solicitação
  // (status "pending") que um funcionário precisa aprovar.
  router.post(
    '/register/company',
    limiter,
    asyncHandler(async (req, res) => {
      const body = parse(companySchema, req.body);
      if (await Account.findOne({ where: { email: body.email } })) {
        throw new HttpError(409, 'email_in_use', 'Já existe uma conta com este e-mail');
      }
      const pendingSameCnpj = await Company.findOne({ where: { cnpj: body.cnpj, status: 'pending' } });
      if (pendingSameCnpj) throw new HttpError(409, 'request_already_pending', 'Já existe uma solicitação pendente para este CNPJ');

      const account = await sequelize.transaction(async (transaction) => {
        const company = await Company.create(
          {
            name: body.companyName,
            cnpj: body.cnpj,
            contactName: body.contactName,
            contactEmail: body.email,
            contactPhone: body.contactPhone,
            website: body.website,
            description: body.description,
            status: 'pending',
          },
          { transaction }
        );
        const owner = await Account.create(
          {
            role: 'company',
            companyRole: 'owner',
            email: body.email,
            name: body.contactName,
            passwordHash: hashPassword(body.password),
            companyId: company.id,
          },
          { transaction }
        );
        await recordTerms(models, owner, 'register', transaction);
        return owner;
      });
      const session = await sessions.create(account);
      res.status(201).json({ token: session.token, expiresAt: session.expiresAt, account: accountView(await loadAccount(account.id)) });
    })
  );

  router.post(
    '/logout',
    requireAuth(sessions),
    asyncHandler(async (req, res) => {
      await sessions.revoke(req.sessionToken);
      res.status(204).end();
    })
  );

  return router;
}

module.exports = { createAuthRouter, recordTerms };
