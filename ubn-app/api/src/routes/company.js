// Vitrine pública de empresas (funcionalidade 3) e área da empresa
// (leitura de QR → lista de interesse, funcionalidade 4).
const express = require('express');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth } = require('../middleware/auth');
const { z, optText, website, qrText, clientKey, isoDate } = require('./validators');
const { publicCompany, companyForOwner } = require('./serializers');
const { participantForCompany } = require('../services/scans');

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

function csvCell(v) {
  const s = v == null ? '' : String(v);
  // Neutraliza fórmulas (=, +, -, @) ao abrir no Excel: CSV injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function createCompaniesRouter({ models }) {
  const router = express.Router();
  const { Company } = models;

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      // Filtro em memória: são dezenas de empresas, e assim a busca ignora
      // acento e maiúsculas igual em SQLite e PostgreSQL.
      const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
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

function createCompanyAreaRouter({ models, sessions, scans, scanLimiter }) {
  const router = express.Router();
  const { Interest, Participant } = models;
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
        interest: { id: out.body.interest.id, capturedAt: out.body.interest.capturedAt, note: out.body.interest.note, rating: out.body.interest.rating },
      });
    })
  );

  async function listInterests(companyId) {
    const rows = await Interest.findAll({
      where: { companyId },
      include: [Participant],
      order: [['capturedAt', 'DESC']],
    });
    return rows.map((i) => ({
      id: i.id,
      day: i.day,
      capturedAt: i.capturedAt,
      note: i.note,
      rating: i.rating,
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

  router.get(
    '/interests.csv',
    asyncHandler(async (req, res) => {
      const interests = await listInterests(req.account.companyId);
      const header = ['data_hora', 'nome', 'email', 'telefone', 'linkedin', 'universidade', 'curso', 'nota', 'anotacao'];
      const lines = interests.map((i) =>
        [i.capturedAt.toISOString(), i.participant.name, i.participant.email, i.participant.phone, i.participant.linkedinUrl,
          i.participant.university, i.participant.course, i.rating, i.note].map(csvCell).join(',')
      );
      res
        .type('text/csv; charset=utf-8')
        .set('Content-Disposition', 'attachment; filename="lista-de-interesse.csv"')
        .send(`﻿${[header.join(','), ...lines].join('\n')}\n`);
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

  return router;
}

module.exports = { createCompaniesRouter, createCompanyAreaRouter, csvCell };
