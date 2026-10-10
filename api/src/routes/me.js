// Área do participante (e GET /me para qualquer papel).
const express = require('express');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth } = require('../middleware/auth');
const { z, optText, linkedinUrl, password } = require('./validators');
const { verifyPassword, hashPassword } = require('../security/crypto');
const { accountView, publicCompany } = require('./serializers');

const profileSchema = z.object({
  phone: optText(40),
  university: optText(200),
  course: optText(200),
  linkedinUrl: linkedinUrl.optional().nullable(),
  shareContact: z.boolean().optional(),
});

function createMeRouter({ models, sessions, qr }) {
  const router = express.Router();
  const { Account, Participant, Company, Checkin, Interest } = models;

  // Qualquer conta: quem sou eu (e, para empresa, se já foi aprovada).
  router.get(
    '/',
    requireAuth(sessions),
    asyncHandler(async (req, res) => {
      const account = await Account.findByPk(req.account.id, { include: [Participant, Company] });
      res.json({ account: accountView(account) });
    })
  );

  router.post(
    '/password',
    requireAuth(sessions),
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body);
      if (!verifyPassword(body.currentPassword, req.account.passwordHash)) {
        throw new HttpError(403, 'invalid_credentials', 'Senha atual incorreta');
      }
      await req.account.update({ passwordHash: hashPassword(body.newPassword) });
      await sessions.revokeAllFor(req.account.id); // derruba outros aparelhos
      const session = await sessions.create(req.account);
      res.json({ token: session.token, expiresAt: session.expiresAt });
    })
  );

  const onlyParticipant = requireAuth(sessions, 'participant');

  // Perfil: LinkedIn opcional (funcionalidade 5) e consentimento de contato.
  router.patch(
    '/profile',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      const body = parse(profileSchema, req.body);
      const p = req.account.Participant;
      const patch = {};
      for (const k of ['phone', 'university', 'course', 'linkedinUrl', 'shareContact']) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      await p.update(patch);
      const account = await Account.findByPk(req.account.id, { include: [Participant, Company] });
      res.json({ account: accountView(account) });
    })
  );

  // O QR de entrada. O app pode guardar o conteúdo para mostrar offline.
  router.get(
    '/qr',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.json({ qr: await qr.current(req.account.participantId) });
    })
  );

  router.post(
    '/qr/rotate',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.json({ qr: await qr.rotate(req.account.participantId) });
    })
  );

  // Histórico da própria pessoa: dias em que entrou e estandes que a leram.
  router.get(
    '/activity',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      const participantId = req.account.participantId;
      const [checkins, interests] = await Promise.all([
        Checkin.findAll({ where: { participantId }, order: [['checkedInAt', 'ASC']] }),
        Interest.findAll({ where: { participantId }, include: [Company], order: [['capturedAt', 'DESC']] }),
      ]);
      res.json({
        checkins: checkins.map((c) => ({ day: c.day, checkedInAt: c.checkedInAt })),
        companies: interests.map((i) => ({ capturedAt: i.capturedAt, company: i.Company ? publicCompany(i.Company) : null })),
      });
    })
  );

  return router;
}

module.exports = { createMeRouter };
