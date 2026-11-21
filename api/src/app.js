// Monta a aplicação: banco (ORM), serviços, integrações e rotas.
// Separado do server.js para os testes criarem apps com banco em memória.
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { connect } = require('./db');
const { runMigrations } = require('./db/migrate');
const { loadConfig } = require('./config');
const { sessionService } = require('./middleware/auth');
const { errorHandler, HttpError } = require('./middleware/http');
const { qrService } = require('./services/qr');
const { scanService } = require('./services/scans');
const { dashboardService } = require('./services/dashboard');
const { rosterService } = require('./services/roster');
const { missionService, missionView } = require('./services/missions');
const { raffleService } = require('./services/raffles');
const { exportService } = require('./services/exports');
const { createMailer } = require('./services/mailer');
const { qrDeliveryService } = require('./services/qrDelivery');
const { eventMapService } = require('./services/eventMap');
const { fairMonitorClient } = require('./integrations/fairMonitor');
const { hashPassword } = require('./security/crypto');
const { createAuthRouter } = require('./routes/auth');
const { createMeRouter } = require('./routes/me');
const { createCompaniesRouter, createCompanyAreaRouter } = require('./routes/company');
const { createStaffRouter } = require('./routes/staff');
const { createEventRouter } = require('./routes/event');

async function bootstrapStaff({ models, config }) {
  const { email, password, name } = config.bootstrapStaff;
  if (!email || !password) return null;
  const hasStaff = await models.Account.count({ where: { role: 'staff' } });
  if (hasStaff) return null;
  // O primeiro staff também aceita o termo no primeiro login, como todo mundo.
  return models.Account.create({ role: 'staff', email: email.toLowerCase(), name, passwordHash: hashPassword(password) });
}

/**
 * @param {object} [overrides] valores que substituem o ambiente (usado nos testes)
 * @param {object} [deps] dependências injetáveis (ex.: fairMonitor falso)
 */
async function createApp(overrides = {}, deps = {}) {
  const config = { ...loadConfig(), ...overrides };
  const { sequelize, models } = await connect(config);
  if (config.dbAutoMigrate) await runMigrations(sequelize);

  const sessions = sessionService({ models, config });
  const qr = qrService({ models, config });
  const fairMonitor = deps.fairMonitor || fairMonitorClient(config);
  const scans = scanService({ models, config, qr, fairMonitor });
  const roster = rosterService({ models, config, sequelize, fairMonitor });
  const dashboard = dashboardService({ models, config, roster });
  const missions = missionService({ models, sequelize });
  const raffles = raffleService({ models, sequelize });
  const exportsSvc = exportService({ models, config });
  const eventMap = eventMapService({ models });
  const mailer = deps.mailer || createMailer(config.mail);
  if (config.isProd && !mailer.enabled)
    console.warn('e-mail: SMTP não configurado; o QR Code não será enviado por e-mail (veja SMTP_URL no DEPLOY.md)');
  const qrDelivery = qrDeliveryService({ models, qr, mailer });

  // Sem CSRF token de propósito: a API não usa cookies, só o cabeçalho
  // Authorization: Bearer (que o navegador não envia sozinho para outro site).
  // nosemgrep: javascript.express.security.audit.express-check-csurf-middleware-usage
  const app = express();
  if (config.trustProxy) app.set('trust proxy', Number(config.trustProxy) || config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      // Apps nativos (Android/iOS) não mandam Origin e não passam por CORS.
      // A lista vale para o Flutter Web e painéis no navegador.
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (!config.isProd && config.corsOrigins.length === 0) return cb(null, true);
        return cb(null, config.corsOrigins.includes(origin));
      },
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    })
  );
  app.use(express.json({ limit: '100kb' }));

  const limiterOpts = { standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.disableRateLimit === true };
  // Na feira, quase todo mundo usa o Wi-Fi do local e sai pelo MESMO IP público.
  // Por isso os limites contam por conta, e o limite por IP é só um teto alto.
  const tooManyAuth = { error: 'too_many_requests', message: 'Muitas tentativas. Aguarde alguns minutos.' };
  const loginId = (req) => {
    const id = req.body && (req.body.login || req.body.email);
    return typeof id === 'string' ? id.trim().toLowerCase().slice(0, 254) : '';
  };
  // Contra força bruta numa conta: 20 tentativas a cada 15 min por e-mail/usuário,
  // venham de onde vierem. Sem e-mail no corpo, conta pelo IP.
  const authPerAccount = rateLimit({
    ...limiterOpts,
    windowMs: 15 * 60_000,
    limit: 20,
    keyGenerator: (req) => (loginId(req) ? `id:${loginId(req)}` : `ip:${req.ip}`),
    message: tooManyAuth,
  });
  // Contra quem testa muitas contas do mesmo lugar. Alto o bastante para a
  // feira inteira entrar pelo mesmo Wi-Fi (AUTH_IP_LIMIT no .env).
  const authPerIp = rateLimit({
    ...limiterOpts,
    windowMs: 15 * 60_000,
    limit: config.authIpLimit || 1000,
    message: tooManyAuth,
  });
  const authLimiter = [authPerIp, authPerAccount];

  // As rotas abaixo exigem login, então o limite é por conta: cada leitor de
  // QR (celular da equipe ou da empresa) tem o seu, mesmo no mesmo Wi-Fi.
  const perAccount = (req) => (req.account ? `acc:${req.account.id}` : `ip:${req.ip}`);
  // Leitores de QR na portaria fazem muitas leituras seguidas: limite alto.
  const scanLimiter = rateLimit({
    ...limiterOpts,
    windowMs: 60_000,
    limit: 240,
    keyGenerator: perAccount,
    message: { error: 'too_many_requests' },
  });

  // Exportações geram arquivos inteiros com dados pessoais: limite baixo.
  const exportLimiter = rateLimit({
    ...limiterOpts,
    windowMs: 10 * 60_000,
    limit: 20,
    keyGenerator: perAccount,
    message: { error: 'too_many_requests', message: 'Muitas exportações seguidas. Aguarde alguns minutos.' },
  });

  const ctx = {
    models,
    sequelize,
    config,
    sessions,
    qr,
    scans,
    dashboard,
    roster,
    missions,
    missionView,
    raffles,
    exportsSvc,
    eventMap,
    mailer,
    qrDelivery,
    limiter: authLimiter,
    scanLimiter,
    exportLimiter,
  };

  app.get('/health', async (req, res) => {
    await sequelize.authenticate();
    res.json({ ok: true, db: sequelize.getDialect(), fairMonitor: fairMonitor.enabled, roster: config.roster.source });
  });

  const api = express.Router();
  api.use('/auth', createAuthRouter(ctx));
  api.use('/me', createMeRouter(ctx));
  api.use('/companies', createCompaniesRouter(ctx));
  api.use('/company', createCompanyAreaRouter(ctx));
  api.use('/staff', createStaffRouter(ctx));
  api.use('/event', createEventRouter(ctx));
  api.use((req, res, next) => next(new HttpError(404, 'not_found', 'Rota não encontrada')));
  app.use('/api/v1', api);
  app.use(errorHandler);

  await bootstrapStaff({ models, config });

  app.locals.ctx = ctx;
  app.locals.close = async () => {
    await mailer.idle();
    await sequelize.close();
  };
  return app;
}

module.exports = { createApp };
