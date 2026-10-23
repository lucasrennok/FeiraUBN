// Área dos funcionários do evento: aprovação de empresas, leitura de QR na
// entrada, dashboard, dias do evento, contas e integrações.
const express = require('express');
const { Op } = require('sequelize');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth } = require('../middleware/auth');
const { hashPassword } = require('../security/crypto');
const { z, email, password, optText, website, qrText, clientKey, isoDate, day, cnpj } = require('./validators');
const { companyForStaff } = require('./serializers');

function createStaffRouter({ models, sequelize, sessions, scans, dashboard, roster, scanLimiter }) {
  const router = express.Router();
  const { Company, Account, Participant, EventDay, Interest } = models;
  router.use(requireAuth(sessions, 'staff'));

  // ── Empresas e solicitações (funcionalidade 2) ───────────────────────────
  router.get(
    '/companies',
    asyncHandler(async (req, res) => {
      const status = String(req.query.status || '');
      const where = ['pending', 'approved', 'rejected'].includes(status) ? { status } : {};
      const rows = await Company.findAll({ where, order: [['createdAt', 'ASC']] });
      res.json({ companies: rows.map(companyForStaff) });
    })
  );

  async function review(req, status, note) {
    const company = await Company.findByPk(Number(req.params.id) || 0);
    if (!company) throw new HttpError(404, 'not_found', 'Empresa não encontrada');
    await sequelize.transaction(async (transaction) => {
      await company.update({ status, reviewNote: note || null, reviewedAt: new Date(), reviewedById: req.account.id }, { transaction });
      await Account.update(
        { status: status === 'rejected' ? 'disabled' : 'active' },
        { where: { companyId: company.id }, transaction }
      );
    });
    if (status === 'rejected') {
      const accounts = await Account.findAll({ where: { companyId: company.id } });
      await Promise.all(accounts.map((a) => sessions.revokeAllFor(a.id)));
    }
    return company;
  }

  router.post(
    '/companies/:id/approve',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ note: optText(1000) }), req.body);
      res.json({ company: companyForStaff(await review(req, 'approved', body.note)) });
    })
  );

  router.post(
    '/companies/:id/reject',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ note: z.string().trim().min(3, 'informe o motivo').max(1000) }), req.body);
      res.json({ company: companyForStaff(await review(req, 'rejected', body.note)) });
    })
  );

  const companyEdit = z.object({
    name: z.string().trim().min(2).max(200).optional(),
    cnpj: cnpj.optional(),
    description: optText(2000),
    website,
    location: optText(120),
    logoUrl: optText(500),
    tier: z.enum(['master', 'jornada', 'encontro']).optional().nullable(),
    // Token do estande no fair-monitor: liga as leituras desta empresa às
    // visitas de lá. Está na planilha estandes-tokens.csv do fair-monitor.
    fairMonitorToken: z.string().regex(/^[a-f0-9]{16,64}$/i).optional().nullable(),
  });

  // Staff cria uma empresa já aprovada (ex.: patrocinador confirmado).
  router.post(
    '/companies',
    asyncHandler(async (req, res) => {
      const body = parse(companyEdit.extend({ name: z.string().trim().min(2).max(200) }), req.body);
      const company = await Company.create({ ...body, status: 'approved', reviewedAt: new Date(), reviewedById: req.account.id });
      res.status(201).json({ company: companyForStaff(company) });
    })
  );

  router.patch(
    '/companies/:id',
    asyncHandler(async (req, res) => {
      const body = parse(companyEdit, req.body);
      const company = await Company.findByPk(Number(req.params.id) || 0);
      if (!company) throw new HttpError(404, 'not_found', 'Empresa não encontrada');
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
      await company.update(patch);
      res.json({ company: companyForStaff(company) });
    })
  );

  // Login para uma empresa criada pelo staff ou importada do fair-monitor.
  router.post(
    '/companies/:id/accounts',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ email, password, name: optText(200) }), req.body);
      const company = await Company.findByPk(Number(req.params.id) || 0);
      if (!company) throw new HttpError(404, 'not_found', 'Empresa não encontrada');
      if (await Account.findOne({ where: { email: body.email } })) throw new HttpError(409, 'email_in_use', 'E-mail já usado');
      const a = await Account.create({
        role: 'company', email: body.email, name: body.name, passwordHash: hashPassword(body.password), companyId: company.id,
        status: company.status === 'rejected' ? 'disabled' : 'active',
      });
      res.status(201).json({ account: { id: a.id, email: a.email, role: a.role } });
    })
  );

  // ── Contas de funcionários ──────────────────────────────────────────────
  router.post(
    '/accounts',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ email, password, name: z.string().trim().min(2).max(200) }), req.body);
      if (await Account.findOne({ where: { email: body.email } })) throw new HttpError(409, 'email_in_use', 'E-mail já usado');
      const a = await Account.create({ role: 'staff', email: body.email, name: body.name, passwordHash: hashPassword(body.password) });
      res.status(201).json({ account: { id: a.id, email: a.email, role: a.role, name: a.name } });
    })
  );

  // ── Entrada por QR Code (funcionalidade 1) ──────────────────────────────
  router.post(
    '/checkins',
    scanLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ qr: qrText, clientKey, capturedAt: isoDate, gate: optText(60) }), req.body);
      const out = await scans.checkin({ qrText: body.qr, clientKey: body.clientKey, capturedAt: body.capturedAt, gate: body.gate, scannedBy: req.account });
      res.status(out.status).json({
        result: out.body.result,
        outsideEventDays: out.body.outsideEventDays || false,
        participant: out.body.participant,
        checkin: { id: out.body.checkin.id, day: out.body.checkin.day, checkedInAt: out.body.checkin.checkedInAt, gate: out.body.checkin.gate },
      });
    })
  );

  // ── Dias do evento ──────────────────────────────────────────────────────
  router.get(
    '/event-days',
    asyncHandler(async (req, res) => {
      res.json({ days: await EventDay.findAll({ order: [['day', 'ASC']] }) });
    })
  );

  router.put(
    '/event-days',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ days: z.array(z.object({ day, label: optText(80) })).max(31) }), req.body);
      await sequelize.transaction(async (transaction) => {
        await EventDay.destroy({ where: {}, transaction });
        await EventDay.bulkCreate(body.days, { transaction });
      });
      res.json({ days: await EventDay.findAll({ order: [['day', 'ASC']] }) });
    })
  );

  // ── Dashboard (funcionalidade 6) ────────────────────────────────────────
  router.get('/dashboard', asyncHandler(async (req, res) => res.json(await dashboard.summary())));

  router.get(
    '/dashboard/hourly',
    asyncHandler(async (req, res) => {
      const q = parse(z.object({ day }), req.query);
      res.json(await dashboard.hourly(q.day));
    })
  );

  router.get(
    '/absent',
    asyncHandler(async (req, res) => {
      const q = parse(
        z.object({
          day: day.optional(),
          limit: z.coerce.number().int().min(1).max(500).default(100),
          offset: z.coerce.number().int().min(0).default(0),
        }),
        req.query
      );
      res.json(await dashboard.absent(q));
    })
  );

  // Busca de participante (ex.: alguém na portaria sem o celular).
  router.get(
    '/participants',
    asyncHandler(async (req, res) => {
      const q = String(req.query.q || '').trim();
      if (q.length < 2) return res.json({ participants: [] });
      const like = sequelize.getDialect() === 'postgres' ? Op.iLike : Op.like;
      const term = `%${q.replace(/[%_]/g, '')}%`;
      const where = { [Op.or]: [{ name: { [like]: term } }, { email: { [like]: term } }] };
      if (/^\d+$/.test(q)) where[Op.or].push({ badgeId: Number(q) });
      const rows = await Participant.findAll({
        where,
        attributes: ['id', 'badgeId', 'name', 'email', 'university', 'course'],
        limit: 30,
        order: [['name', 'ASC']],
      });
      res.json({ participants: rows });
    })
  );

  // ── Integrações ─────────────────────────────────────────────────────────
  router.post(
    '/integrations/roster/import',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ source: z.enum(['fair-monitor-sqlite', 'bigquery']).optional() }), req.body);
      const out = await roster.importRoster(body.source);
      res.status(out.ok ? 200 : 502).json(out);
    })
  );

  router.post(
    '/integrations/fair-monitor/import-stands',
    asyncHandler(async (req, res) => {
      res.json(await roster.importStands());
    })
  );

  // Reenvia ao fair-monitor as leituras que falharam (ex.: rede caiu, ou o registro
  // estava fechado) ou que ficaram 'pending' (o servidor reiniciou no meio do envio).
  // O fair-monitor ignora o clientKey repetido, então reenviar não duplica visita.
  router.post(
    '/integrations/fair-monitor/retry',
    asyncHandler(async (req, res) => {
      const failed = await Interest.findAll({ where: { fmStatus: ['failed', 'pending'] }, include: [Company, Participant], limit: 500 });
      let sent = 0;
      for (const row of failed) {
        const r = await scans.forward(row);
        if (r.status === 'sent') sent += 1;
      }
      res.json({ retried: failed.length, sent });
    })
  );

  return router;
}

module.exports = { createStaffRouter };
