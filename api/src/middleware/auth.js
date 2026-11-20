// Autenticação por Bearer token (próprio para app mobile; sem cookies, então
// funciona igual em Android, iOS e Flutter Web).
const { Op } = require('sequelize');
const { randomToken, sha256 } = require('../security/crypto');
const { HttpError } = require('./http');
const { TERMS_VERSION } = require('../legal/terms');
const { profileComplete } = require('../services/profile');

function sessionService({ models, config }) {
  const { Session, Account, Participant, Company } = models;

  async function create(account) {
    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600_000);
    await Session.create({ id: sha256(token), accountId: account.id, expiresAt });
    return { token, expiresAt };
  }

  async function resolve(token) {
    if (!token) return null;
    const session = await Session.findOne({
      where: { id: sha256(token), expiresAt: { [Op.gt]: new Date() } },
      include: [{ model: Account, include: [Participant, Company] }],
    });
    return session ? session.Account : null;
  }

  async function revoke(token) {
    if (token) await Session.destroy({ where: { id: sha256(token) } });
  }

  async function revokeAllFor(accountId) {
    await Session.destroy({ where: { accountId } });
  }

  async function purgeExpired() {
    await Session.destroy({ where: { expiresAt: { [Op.lte]: new Date() } } });
  }

  return { create, resolve, revoke, revokeAllFor, purgeExpired };
}

function bearer(req) {
  const h = req.get('authorization') || '';
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(h);
  return m ? m[1] : null;
}

function termsAccepted(account) {
  return account.termsVersion === TERMS_VERSION;
}

/**
 * Exige sessão válida e conta ativa. Opcionalmente restringe papéis.
 * Também exige o Termo de Aceite na versão atual: sem ele, só GET /me, o aceite
 * do termo, a troca de senha e o logout funcionam (rotas com requireSession).
 */
function requireAuth(sessions, ...roles) {
  return authMiddleware(sessions, roles, true);
}

/** Igual a requireAuth, mas não exige o termo (rotas usadas para aceitá-lo). */
function requireSession(sessions, ...roles) {
  return authMiddleware(sessions, roles, false);
}

function authMiddleware(sessions, roles, needTerms) {
  return async (req, res, next) => {
    try {
      const token = bearer(req);
      const account = await sessions.resolve(token);
      if (!account) throw new HttpError(401, 'unauthorized', 'Sessão inválida ou expirada');
      if (account.status !== 'active') throw new HttpError(403, `account_${account.status}`, 'Conta não está ativa');
      if (roles.length && !roles.includes(account.role)) throw new HttpError(403, 'forbidden', 'Sem permissão para esta ação');
      // Empresa só usa as rotas de empresa depois de aprovada. Ela ainda pode
      // logar e chamar GET /me para ver que está aguardando.
      if (roles.includes('company') && account.role === 'company' && (!account.Company || account.Company.status !== 'approved')) {
        throw new HttpError(403, 'company_not_approved', 'A empresa ainda não foi aprovada pela organização');
      }
      // Ordem do primeiro acesso: 1) completar o cadastro, 2) aceitar o termo.
      if (needTerms && account.role === 'participant' && !profileComplete(account.Participant)) {
        throw new HttpError(403, 'profile_incomplete', 'Complete o seu cadastro para continuar');
      }
      if (needTerms && !termsAccepted(account)) {
        throw new HttpError(403, 'terms_required', 'Aceite o Termo de uso e compartilhamento de dados para continuar');
      }
      req.account = account;
      req.sessionToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Só a conta principal da empresa (não os funcionários cadastrados por ela). */
function requireCompanyOwner(req, res, next) {
  if (req.account.role !== 'company' || req.account.companyRole === 'member') {
    return next(new HttpError(403, 'owner_only', 'Só a conta principal da empresa pode fazer isso'));
  }
  return next();
}

module.exports = { sessionService, requireAuth, requireSession, requireCompanyOwner, termsAccepted, bearer };
