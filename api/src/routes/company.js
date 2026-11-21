// Vitrine pública de empresas (funcionalidade 3) e área da empresa
// (leitura de QR → lista de interesse, funcionalidade 4).
const express = require('express');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth, requireCompanyOwner } = require('../middleware/auth');
const { z, optText, website, qrText, clientKey, isoDate, email, username, password, acceptTerms } = require('./validators');
const { publicCompany, companyForOwner, memberView } = require('./serializers');
const { participantForCompany } = require('../services/scans');
const { hashPassword } = require('../security/crypto');
const { FORMATS } = require('../services/exports');
const { MAX_PER_DRAW } = require('../services/raffles');

const scanSchema = z.object({
  qr: qrText,
  clientKey,
  capturedAt: isoDate,
  note: optText(1000),
  rating: z.number().int().min(1).max(5).optional().nullable(),
});

const profileSchema = z.object({
  description: optText(2000),
  website,
  contactPhone: optText(40),
});

const noteSchema = z.object({
  note: optText(1000),
  rating: z.number().int().min(1).max(5).optional().nullable(),
});

// Funcionário da empresa (cadastrado pela conta principal).
const memberSchema = z.object({
  name: z.string().trim().min(2).max(200),
  jobTitle: z.string().trim().min(2).max(120),
  email,
  username,
  password,
  // A conta principal declara que o funcionário conhece o Termo de Aceite.
  // O próprio funcionário também aceita no primeiro login.
  acceptTerms,
});

const memberEdit = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  jobTitle: z.string().trim().min(2).max(120).optional(),
  username: username.optional(),
  status: z.enum(['active', 'disabled']).optional(),
});

const raffleSchema = z.object({
  title: z.string().trim().min(2).max(120),
  prize: optText(200),
  count: z.number().int().min(1).max(MAX_PER_DRAW),
});

// interests: a lista de interesse da própria empresa (sempre permitido).
// participants: mailing completo do evento, só com permissão dada pelo staff.
const exportSchema = z.object({ format: z.enum(FORMATS), dataset: z.enum(['interests', 'participants']).default('interests') });

function createCompaniesRouter({ models }) {
  const router = express.Router();
  const { Company } = models;

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      // Filtro em memória: são dezenas de empresas, e assim a busca ignora
      // acento e maiúsculas igual em SQLite e PostgreSQL.
      const norm = (s) =>
        String(s || '')
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .toLowerCase();
      const q = norm(String(req.query.q || '').trim());
      const rows = await Company.findAll({ where: { status: 'approved' }, order: [['name', 'ASC']] });
      const filtered = q ? rows.filter((c) => norm(`${c.name} ${c.description}`).includes(q)) : rows;
      res.json({ companies: filtered.map(publicCompany) });
    })
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const c = await Company.findOne({ where: { id: Number(req.params.id) || 0, status: 'approved' } });
      if (!c) throw new HttpError(404, 'not_found', 'Empresa não encontrada');
      res.json({ company: publicCompany(c) });
    })
  );

  return router;
}

function createCompanyAreaRouter({ models, sessions, scans, scanLimiter, raffles, exportsSvc, exportLimiter }) {
  const router = express.Router();
  const { Interest, Participant, Account } = models;
  router.use(requireAuth(sessions, 'company'));

  router.get('/profile', (req, res) => res.json({ company: companyForOwner(req.account.Company) }));

  router.patch(
    '/profile',
    asyncHandler(async (req, res) => {
      const body = parse(profileSchema, req.body);
      await req.account.Company.update(body);
      res.json({ company: companyForOwner(req.account.Company) });
    })
  );

  // Leitura do QR de um participante no estande.
  router.post(
    '/scans',
    scanLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(scanSchema, req.body);
      const out = await scans.interest({
        company: req.account.Company,
        qrText: body.qr,
        clientKey: body.clientKey,
        capturedAt: body.capturedAt,
        note: body.note,
        rating: body.rating,
        scannedBy: req.account,
      });
      res.status(out.status).json({
        result: out.body.result,
        participant: out.body.participant,
        interest: {
          id: out.body.interest.id,
          capturedAt: out.body.interest.capturedAt,
          note: out.body.interest.note,
          rating: out.body.interest.rating,
        },
      });
    })
  );

  async function listInterests(companyId) {
    const [rows, awarded] = await Promise.all([
      Interest.findAll({
        where: { companyId },
        include: [Participant, { model: Account, as: 'scannedBy', attributes: ['name', 'email'] }],
        order: [['capturedAt', 'DESC']],
      }),
      raffles.awardedIds(companyId),
    ]);
    return rows.map((i) => ({
      id: i.id,
      day: i.day,
      capturedAt: i.capturedAt,
      note: i.note,
      rating: i.rating,
      // "Já premiado": sorteado em algum sorteio desta empresa.
      awarded: awarded.has(i.participantId),
      scannedBy: i.scannedBy ? i.scannedBy.name || i.scannedBy.email : null,
      participant: participantForCompany(i.Participant),
    }));
  }

  router.get(
    '/interests',
    asyncHandler(async (req, res) => {
      const interests = await listInterests(req.account.companyId);
      res.json({ count: interests.length, interests });
    })
  );

  router.patch(
    '/interests/:id',
    asyncHandler(async (req, res) => {
      const body = parse(noteSchema, req.body);
      const row = await Interest.findOne({ where: { id: Number(req.params.id) || 0, companyId: req.account.companyId } });
      if (!row) throw new HttpError(404, 'not_found', 'Registro não encontrado');
      await row.update(body);
      res.json({ id: row.id, note: row.note, rating: row.rating });
    })
  );

  router.delete(
    '/interests/:id',
    asyncHandler(async (req, res) => {
      const n = await Interest.destroy({ where: { id: Number(req.params.id) || 0, companyId: req.account.companyId } });
      if (!n) throw new HttpError(404, 'not_found', 'Registro não encontrado');
      res.status(204).end();
    })
  );

  // ── Funcionários da empresa (só a conta principal gerencia) ─────────────
  const findMember = async (req) => {
    const m = await Account.findOne({ where: { id: Number(req.params.id) || 0, companyId: req.account.companyId, role: 'company' } });
    if (!m) throw new HttpError(404, 'not_found', 'Funcionário não encontrado');
    if (m.companyRole !== 'member') throw new HttpError(403, 'owner_only', 'A conta principal não pode ser alterada por aqui');
    return m;
  };

  router.get(
    '/members',
    requireCompanyOwner,
    asyncHandler(async (req, res) => {
      const rows = await Account.findAll({ where: { companyId: req.account.companyId, role: 'company' }, order: [['createdAt', 'ASC']] });
      res.json({ members: rows.map(memberView) });
    })
  );

  router.post(
    '/members',
    requireCompanyOwner,
    asyncHandler(async (req, res) => {
      const body = parse(memberSchema, req.body);
      if (await Account.findOne({ where: { email: body.email } }))
        throw new HttpError(409, 'email_in_use', 'Já existe uma conta com este e-mail');
      if (await Account.findOne({ where: { username: body.username } }))
        throw new HttpError(409, 'username_in_use', 'Este usuário já está em uso');
      const m = await Account.create({
        role: 'company',
        companyRole: 'member',
        companyId: req.account.companyId,
        name: body.name,
        jobTitle: body.jobTitle,
        email: body.email,
        username: body.username,
        passwordHash: hashPassword(body.password),
        status: 'active',
      });
      res.status(201).json({ member: memberView(m) });
    })
  );

  router.patch(
    '/members/:id',
    requireCompanyOwner,
    asyncHandler(async (req, res) => {
      const body = parse(memberEdit, req.body);
      const m = await findMember(req);
      if (body.username && body.username !== m.username && (await Account.findOne({ where: { username: body.username } }))) {
        throw new HttpError(409, 'username_in_use', 'Este usuário já está em uso');
      }
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
      await m.update(patch);
      if (patch.status === 'disabled') await sessions.revokeAllFor(m.id);
      res.json({ member: memberView(m) });
    })
  );

  // Nova senha definida pela conta principal (ex.: funcionário esqueceu).
  router.post(
    '/members/:id/password',
    requireCompanyOwner,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ password }), req.body);
      const m = await findMember(req);
      await m.update({ passwordHash: hashPassword(body.password) });
      await sessions.revokeAllFor(m.id);
      res.status(204).end();
    })
  );

  // ── Sorteios entre os interessados ──────────────────────────────────────
  router.get(
    '/raffles',
    asyncHandler(async (req, res) => {
      const [summary, history] = await Promise.all([raffles.summary(req.account.companyId), raffles.history(req.account.companyId)]);
      res.json({ ...summary, maxPerDraw: MAX_PER_DRAW, raffles: history });
    })
  );

  router.post(
    '/raffles',
    asyncHandler(async (req, res) => {
      const body = parse(raffleSchema, req.body);
      const raffle = await raffles.draw({
        company: req.account.Company,
        title: body.title,
        prize: body.prize,
        count: body.count,
        by: req.account,
      });
      res.status(201).json({ raffle, ...(await raffles.summary(req.account.companyId)) });
    })
  );

  // ── Exportação protegida por senha (CSV em .zip AES-256 ou Excel) ────────
  router.post(
    '/exports',
    exportLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(exportSchema, req.body);
      if (body.dataset === 'participants' && !req.account.Company.mailingAccess) {
        throw new HttpError(
          403,
          'mailing_not_allowed',
          'Sua empresa não tem permissão para exportar o mailing do evento. Fale com a organização.'
        );
      }
      const kind = body.dataset === 'participants' ? 'company-mailing' : 'company-interests';
      const out = await exportsSvc.run({ kind, format: body.format, account: req.account, companyId: req.account.companyId });
      res.set('Cache-Control', 'no-store');
      res.json({
        fileName: out.fileName,
        mimeType: out.mimeType,
        rows: out.rows,
        password: out.password,
        data: out.buffer.toString('base64'),
      });
    })
  );

  return router;
}

module.exports = { createCompaniesRouter, createCompanyAreaRouter };
