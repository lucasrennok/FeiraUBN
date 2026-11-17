// Área do participante (e GET /me para qualquer papel).
const express = require('express');
const { asyncHandler, parse, HttpError } = require('../middleware/http');
const { requireAuth, requireSession } = require('../middleware/auth');
const { TERMS_VERSION, termsView } = require('../legal/terms');
const { recordTerms } = require('./auth');
const { z, patchText, linkedinUrl, password, cpf, ethnicity } = require('./validators');
const { verifyPassword, hashPassword, cpfHash, encryptPii } = require('../security/crypto');
const { accountView, publicCompany } = require('./serializers');

const profileSchema = z.object({
  phone: patchText(40),
  university: patchText(200),
  course: patchText(200),
  linkedinUrl: linkedinUrl.optional().nullable(),
  shareContact: z.boolean().optional(),
  ethnicity: ethnicity.optional(),
  // Para contas antigas, sem CPF: pode ser informado uma vez. Depois, só a
  // organização corrige (evita troca de identidade da inscrição).
  cpf: cpf.optional(),
});

const standSchema = z.object({
  note: patchText(1000),
  visited: z.boolean().optional(),
  wantToVisit: z.boolean().optional(),
});

function createMeRouter({ models, config, sessions, qr, missions, eventMap }) {
  const router = express.Router();
  const { Account, Participant, Company, Checkin, Interest, StandNote } = models;

  // Qualquer conta: quem sou eu (e, para empresa, se já foi aprovada).
  // Não exige o termo: é com esta resposta que o app sabe que precisa pedi-lo.
  router.get(
    '/',
    requireSession(sessions),
    asyncHandler(async (req, res) => {
      const account = await Account.findByPk(req.account.id, { include: [Participant, Company] });
      res.json({ account: accountView(account) });
    })
  );

  // ── Termo de Aceite (primeiro login, ou quando o texto mudar de versão) ──
  router.get('/terms', requireSession(sessions), (req, res) => {
    res.json({ terms: termsView(), acceptedVersion: req.account.termsVersion || null, acceptedAt: req.account.termsAcceptedAt || null });
  });

  router.post(
    '/terms/accept',
    requireSession(sessions),
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ version: z.string().min(1).max(20) }), req.body);
      // O app manda a versão que mostrou: se o texto mudou nesse meio-tempo, recusa.
      if (body.version !== TERMS_VERSION) {
        throw new HttpError(409, 'terms_outdated', 'O termo foi atualizado. Leia a versão nova para aceitar.', { terms: termsView() });
      }
      if (req.account.termsVersion !== TERMS_VERSION) await recordTerms(models, req.account, 'login');
      const account = await Account.findByPk(req.account.id, { include: [Participant, Company] });
      res.json({ account: accountView(account) });
    })
  );

  router.post(
    '/password',
    requireSession(sessions),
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
      for (const k of ['phone', 'university', 'course', 'linkedinUrl', 'shareContact', 'ethnicity']) {
        if (body[k] !== undefined) patch[k] = body[k];
      }
      if (body.cpf !== undefined) {
        const hash = cpfHash(config.piiSecret, body.cpf);
        if (p.cpfHash && p.cpfHash !== hash) {
          throw new HttpError(409, 'cpf_locked', 'O CPF já foi informado. Para corrigir, fale com a organização.');
        }
        if (!p.cpfHash) {
          const other = await Participant.findOne({ where: { cpfHash: hash } });
          if (other && other.id !== p.id) throw new HttpError(409, 'cpf_in_use', 'Já existe um cadastro com este CPF');
          patch.cpfHash = hash;
        }
        // Inscrição antiga do Sympla pode ter só o hash: guarda a cópia cifrada
        // (o mesmo CPF) para ele aparecer no mailing.
        if (!p.cpfEnc) patch.cpfEnc = encryptPii(config.piiSecret, body.cpf.replace(/\D/g, ''));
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

  // ── Mapa do evento: estandes, por onde passei e minhas anotações ────────
  router.get(
    '/stands',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      const participantId = req.account.participantId;
      const [map, interests, notes] = await Promise.all([
        eventMap.get(),
        Interest.findAll({ where: { participantId }, attributes: ['companyId', 'capturedAt'], raw: true }),
        StandNote.findAll({ where: { participantId }, raw: true }),
      ]);
      const scanned = new Map(interests.map((i) => [i.companyId, i.capturedAt]));
      const mine = new Map(notes.map((n) => [n.companyId, n]));
      res.json({
        imageUrl: map.imageUrl,
        stands: map.stands.map((c) => {
          const n = mine.get(c.id);
          return {
            company: c,
            // Visita confirmada: a empresa leu o QR no estande.
            scannedAt: scanned.get(c.id) || null,
            // Anotações da própria pessoa.
            markedVisited: n ? Boolean(n.visited) : false,
            wantToVisit: n ? Boolean(n.wantToVisit) : false,
            note: n ? n.note : null,
          };
        }),
      });
    })
  );

  router.put(
    '/stands/:companyId',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      const body = parse(standSchema, req.body);
      const company = await Company.findOne({ where: { id: Number(req.params.companyId) || 0, status: 'approved' } });
      if (!company) throw new HttpError(404, 'not_found', 'Estande não encontrado');
      const [row] = await StandNote.findOrCreate({
        where: { participantId: req.account.participantId, companyId: company.id },
        defaults: { visited: false, wantToVisit: false },
      });
      const patch = {};
      for (const k of ['note', 'visited', 'wantToVisit']) if (body[k] !== undefined) patch[k] = body[k];
      await row.update(patch);
      res.json({ companyId: company.id, note: row.note, markedVisited: row.visited, wantToVisit: row.wantToVisit });
    })
  );

  // ── Missões (gamificação) ───────────────────────────────────────────────
  router.get(
    '/missions',
    onlyParticipant,
    asyncHandler(async (req, res) => {
      res.json({ missions: await missions.forParticipant(req.account.participantId) });
    })
  );

  return router;
}

module.exports = { createMeRouter };
