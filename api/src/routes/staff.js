// Área dos funcionários do evento: aprovação de empresas, leitura de QR na
// entrada, dashboard, dias do evento, contas e integrações.
const express = require('express');
const { Op } = require('sequelize');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth } = require('../middleware/auth');
const { hashPassword } = require('../security/crypto');
const { z, email, password, optText, website, qrText, clientKey, isoDate, day, cnpj } = require('./validators');
const { companyForStaff } = require('./serializers');
const { MISSION_TYPES } = require('../models');
const { FORMATS } = require('../services/exports');

const missionBase = {
  title: z.string().trim().min(2).max(120),
  description: optText(1000),
  type: z.enum(MISSION_TYPES),
  target: z.number().int().min(1).max(500).optional(),
  companyIds: z.array(z.number().int().positive()).max(200).optional(),
  reward: optText(200),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
};

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https:\/\/[^\s]+$/i.test(v), { message: 'use um link https://' })
  .nullable()
  .transform((v) => (v ? v : null));

function createStaffRouter({
  models,
  config,
  sequelize,
  sessions,
  scans,
  dashboard,
  roster,
  scanLimiter,
  qr,
  missions,
  missionView,
  eventMap,
  exportsSvc,
  exportLimiter,
}) {
  const router = express.Router();
  const { Company, Account, Participant, EventDay, Interest, Mission } = models;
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
      await company.update(
        {
          status,
          reviewNote: note || null,
          reviewedAt: new Date(),
          reviewedById: req.account.id,
          // Empresa recusada perde a permissão de mailing.
          ...(status === 'rejected' ? { mailingAccess: false } : {}),
        },
        { transaction }
      );
      if (status === 'rejected') {
        await Account.update({ status: 'disabled' }, { where: { companyId: company.id }, transaction });
      } else {
        // Reativa só a conta principal. Funcionários desativados pela empresa
        // continuam como estão (a conta principal decide quem volta).
        await Account.update(
          { status: 'active' },
          { where: { companyId: company.id, [Op.or]: [{ companyRole: 'owner' }, { companyRole: null }] }, transaction }
        );
      }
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
    fairMonitorToken: z
      .string()
      .regex(/^[a-f0-9]{16,64}$/i)
      .optional()
      .nullable(),
    // Posição do estande no mapa (fração da imagem, de 0 a 1).
    mapX: z.number().min(0).max(1).optional().nullable(),
    mapY: z.number().min(0).max(1).optional().nullable(),
  });

  // Staff cadastra uma empresa já APROVADA (não passa pela fila de pendentes,
  // porque quem cadastrou foi a própria organização). Opcionalmente cria, na
  // mesma operação, o login da conta principal da empresa; essa pessoa aceita
  // o Termo de Aceite no primeiro acesso.
  const staffCompanySchema = companyEdit.extend({
    name: z.string().trim().min(2).max(200),
    contactName: optText(200),
    contactEmail: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
    contactPhone: optText(40),
    account: z.object({ email, password, name: optText(200) }).optional(),
  });

  router.post(
    '/companies',
    asyncHandler(async (req, res) => {
      const { account, ...data } = parse(staffCompanySchema, req.body);
      if (account && (await Account.findOne({ where: { email: account.email } }))) {
        throw new HttpError(409, 'email_in_use', 'Já existe uma conta com o e-mail de login informado');
      }
      if (data.cnpj && (await Company.findOne({ where: { cnpj: data.cnpj, status: { [Op.ne]: 'rejected' } } }))) {
        throw new HttpError(409, 'cnpj_in_use', 'Já existe uma empresa ativa ou pendente com este CNPJ');
      }
      const out = await sequelize.transaction(async (transaction) => {
        const company = await Company.create(
          {
            ...data,
            contactEmail: data.contactEmail || (account ? account.email : null),
            status: 'approved',
            reviewedAt: new Date(),
            reviewedById: req.account.id,
            reviewNote: 'Cadastrada pela organização',
          },
          { transaction }
        );
        let login = null;
        if (account) {
          const a = await Account.create(
            {
              role: 'company',
              companyRole: 'owner',
              email: account.email,
              name: account.name || data.contactName || null,
              passwordHash: hashPassword(account.password),
              companyId: company.id,
              status: 'active',
            },
            { transaction }
          );
          login = { id: a.id, email: a.email, role: a.role };
        }
        return { company, login };
      });
      res.status(201).json({ company: companyForStaff(out.company), account: out.login });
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

  // Permissão de mailing: o staff marca quais empresas aprovadas podem exportar
  // o mailing completo do evento. A lista enviada é a lista final: quem não
  // está nela perde a permissão. Toda empresa começa sem permissão.
  router.put(
    '/companies/mailing-access',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ companyIds: z.array(z.number().int().positive()).max(1000) }), req.body);
      const ids = [...new Set(body.companyIds)];
      if (ids.length && (await Company.count({ where: { id: ids, status: 'approved' } })) !== ids.length) {
        throw new HttpError(400, 'validation_error', 'Só empresas aprovadas podem receber a permissão de mailing');
      }
      await sequelize.transaction(async (transaction) => {
        await Company.update({ mailingAccess: false }, { where: ids.length ? { id: { [Op.notIn]: ids } } : {}, transaction });
        if (ids.length) await Company.update({ mailingAccess: true }, { where: { id: ids }, transaction });
      });
      const companies = await Company.findAll({ where: { status: 'approved' }, order: [['name', 'ASC']] });
      res.json({ companies: companies.map(companyForStaff) });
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
        role: 'company',
        companyRole: 'owner',
        email: body.email,
        name: body.name,
        passwordHash: hashPassword(body.password),
        companyId: company.id,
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
      const out = await scans.checkin({
        qrText: body.qr,
        clientKey: body.clientKey,
        capturedAt: body.capturedAt,
        gate: body.gate,
        scannedBy: req.account,
      });
      res.status(out.status).json({
        result: out.body.result,
        outsideEventDays: out.body.outsideEventDays || false,
        participant: out.body.participant,
        checkin: {
          id: out.body.checkin.id,
          day: out.body.checkin.day,
          checkedInAt: out.body.checkin.checkedInAt,
          gate: out.body.checkin.gate,
        },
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
  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => res.json(await dashboard.summary()))
  );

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

  // ── Mapa do evento ──────────────────────────────────────────────────────
  // Imagem da planta (link https). A posição de cada estande vai em
  // PATCH /staff/companies/:id { mapX, mapY }.
  router.put(
    '/event-map',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ imageUrl: httpsUrl }), req.body);
      res.json(await eventMap.setImage(body.imageUrl));
    })
  );

  // ── Missões (gamificação) ───────────────────────────────────────────────
  function missionData(body, current) {
    const type = body.type || (current && current.type);
    const data = { ...body };
    if (type === 'specific_stands') {
      const ids = body.companyIds !== undefined ? body.companyIds : current ? JSON.parse(current.companyIds || '[]') : [];
      if (!ids.length)
        throw new HttpError(400, 'validation_error', 'Escolha pelo menos um estande', {
          fields: [{ path: 'companyIds', message: 'obrigatório' }],
        });
      data.companyIds = JSON.stringify([...new Set(ids)]);
      data.target = new Set(ids).size;
    } else {
      if (body.companyIds !== undefined || (body.type && body.type !== 'specific_stands')) data.companyIds = null;
      if (!current && !body.target)
        throw new HttpError(400, 'validation_error', 'Informe a meta', { fields: [{ path: 'target', message: 'obrigatório' }] });
    }
    return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
  }

  async function checkCompanies(ids) {
    if (!ids || !ids.length) return;
    const n = await Company.count({ where: { id: ids, status: 'approved' } });
    if (n !== new Set(ids).size) throw new HttpError(400, 'validation_error', 'Algum estande escolhido não existe ou não está aprovado');
  }

  router.get(
    '/missions',
    asyncHandler(async (req, res) => res.json({ missions: await missions.listForStaff() }))
  );

  router.post(
    '/missions',
    asyncHandler(async (req, res) => {
      const body = parse(z.object(missionBase), req.body);
      await checkCompanies(body.companyIds);
      const m = await Mission.create(missionData(body, null));
      res.status(201).json({ mission: missionView(m) });
    })
  );

  router.patch(
    '/missions/:id',
    asyncHandler(async (req, res) => {
      const body = parse(z.object(missionBase).partial(), req.body);
      const m = await missions.get(req.params.id);
      await checkCompanies(body.companyIds);
      await m.update(missionData(body, m));
      res.json({ mission: missionView(m) });
    })
  );

  // Missão com prêmios já entregues é só desativada (preserva o histórico).
  router.delete(
    '/missions/:id',
    asyncHandler(async (req, res) => {
      const m = await missions.get(req.params.id);
      const redeemed = await models.MissionRedemption.count({ where: { missionId: m.id } });
      if (redeemed) {
        await m.update({ active: false });
        return res.json({ mission: missionView(m), deactivated: true });
      }
      await m.destroy();
      return res.status(204).end();
    })
  );

  router.get(
    '/missions/:id/completions',
    asyncHandler(async (req, res) => {
      const m = await missions.get(req.params.id);
      res.json({ mission: missionView(m), completions: await missions.completions(m) });
    })
  );

  // Balcão de prêmios: lê o QR da pessoa e mostra as missões dela.
  router.post(
    '/rewards/lookup',
    scanLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ qr: qrText }), req.body);
      const p = await qr.resolve(body.qr);
      res.json({
        participant: { id: p.id, badgeId: p.badgeId, name: p.name, university: p.university, course: p.course },
        missions: await missions.forParticipant(p.id),
      });
    })
  );

  // Entrega o prêmio da missão (exige o QR da pessoa no balcão).
  router.post(
    '/missions/:id/redeem',
    scanLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ qr: qrText }), req.body);
      const m = await missions.get(req.params.id);
      const p = await qr.resolve(body.qr);
      const out = await missions.redeem(m, p, req.account);
      res.status(out.status).json({ result: out.result, redeemedAt: out.redeemedAt, participant: { id: p.id, name: p.name } });
    })
  );

  // ── Exportação protegida por senha ──────────────────────────────────────
  router.post(
    '/exports',
    exportLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ dataset: z.enum(['participants', 'interests']), format: z.enum(FORMATS) }), req.body);
      const out = await exportsSvc.run({ kind: body.dataset, format: body.format, account: req.account });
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

  // ── Integrações ─────────────────────────────────────────────────────────
  router.post(
    '/integrations/roster/import',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ source: z.enum(['fair-monitor-sqlite', 'bigquery']).optional() }), req.body);
      const source = body.source || config.roster.source;
      // Integração não configurada é erro de configuração (409), não falha do
      // servidor nem do sistema externo (5xx).
      if (source !== 'fair-monitor-sqlite' && source !== 'bigquery') {
        throw new HttpError(409, 'integration_not_configured', 'Importação de inscritos não configurada (ROSTER_SOURCE)');
      }
      if (source === 'fair-monitor-sqlite' && !config.fairMonitor.dbPath) {
        throw new HttpError(409, 'integration_not_configured', 'FAIR_MONITOR_DB_PATH não configurado');
      }
      const out = await roster.importRoster(source);
      res.status(out.ok ? 200 : 502).json(out);
    })
  );

  router.post(
    '/integrations/fair-monitor/import-stands',
    asyncHandler(async (req, res) => {
      if (!config.fairMonitor.dbPath) {
        throw new HttpError(409, 'integration_not_configured', 'FAIR_MONITOR_DB_PATH não configurado');
      }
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
