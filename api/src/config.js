// Toda a configuração vem do ambiente (.env em dev, variáveis reais em prod).
// Lida uma vez aqui para o resto do código nunca tocar em process.env direto.

function bool(v, def = false) {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'sim'].includes(String(v).trim().toLowerCase());
}

// Sem regex (/\/+$/ tem custo super-linear por backtracking em entradas longas).
function stripTrailingSlashes(s) {
  let end = s.length;
  while (end > 0 && s[end - 1] === '/') end -= 1;
  return s.slice(0, end);
}

function list(v) {
  return String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function mailConfig(env, isProd) {
  const hasSmtp = Boolean(env.SMTP_URL || env.SMTP_HOST);
  // Sem SMTP: em produção não envia; em desenvolvimento grava .eml na pasta.
  let fallback = isProd ? 'disabled' : 'outbox';
  if (hasSmtp) fallback = 'smtp';
  const mode = env.MAIL_MODE || fallback;
  return {
    mode,
    url: env.SMTP_URL || '',
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 587,
    // 465 = TLS direto; 587 = STARTTLS (padrão)
    secure: bool(env.SMTP_SECURE, Number(env.SMTP_PORT) === 465),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Feira UBN <nao-responda@feiraubn.local>',
    outboxDir: env.MAIL_OUTBOX_DIR || './mail-outbox',
  };
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  const qrSecret = env.QR_SECRET || '';
  const piiSecret = env.PII_SECRET || qrSecret;
  if (isProd && qrSecret.length < 32) {
    throw new Error('QR_SECRET precisa ter pelo menos 32 caracteres em produção (gere com: openssl rand -hex 32)');
  }

  return {
    nodeEnv,
    isProd,
    port: Number(env.PORT) || 3001,
    // sqlite:./dev.sqlite | sqlite::memory: | postgres://user:pass@host:5432/db
    databaseUrl: env.DATABASE_URL || 'sqlite:./dev.sqlite',
    dbLogging: bool(env.DB_LOGGING),
    // Em dev o schema é criado/atualizado no boot. Em prod use `npm run db:migrate`.
    dbAutoMigrate: bool(env.DB_AUTO_MIGRATE, !isProd),

    // Segredo do HMAC do QR Code. O QR carrega um token aleatório; o banco guarda
    // só HMAC(QR_SECRET, token). Trocar este valor invalida todos os QR emitidos.
    qrSecret: qrSecret || 'dev-only-qr-secret-troque-em-producao-0000',
    // Segredo do HMAC do CPF (usado só para o participante "reivindicar" a
    // inscrição importada do Sympla). O CPF em si nunca é gravado.
    piiSecret: piiSecret || 'dev-only-pii-secret-troque-em-producao-000',

    sessionTtlHours: Number(env.SESSION_TTL_HOURS) || 72,
    corsOrigins: list(env.CORS_ORIGINS),
    trustProxy: env.TRUST_PROXY || '',
    // Teto de logins/cadastros por IP a cada 15 min (o limite por conta é fixo: 20).
    authIpLimit: Number(env.AUTH_IP_LIMIT) || 1000,
    timeZone: env.EVENT_TIME_ZONE || 'America/Sao_Paulo',

    // Primeiro funcionário, criado no boot se ainda não existir nenhum staff.
    bootstrapStaff: {
      email: env.BOOTSTRAP_STAFF_EMAIL || '',
      password: env.BOOTSTRAP_STAFF_PASSWORD || '',
      name: env.BOOTSTRAP_STAFF_NAME || 'Organização UBN',
    },

    // ── E-mail (QR Code de entrada) ───────────────────────────────────────
    // Sem SMTP: em dev grava os e-mails em ./mail-outbox (.eml); em produção
    // não envia (avisa no log). Veja src/services/mailer.js.
    mail: mailConfig(env, isProd),

    // ── Integrações ───────────────────────────────────────────────────────
    roster: {
      // none | fair-monitor-sqlite | bigquery
      source: env.ROSTER_SOURCE || 'none',
      importOnBoot: bool(env.ROSTER_IMPORT_ON_BOOT),
    },
    fairMonitor: {
      // Banco SQLite do fair-monitor (para importar inscritos e estandes).
      dbPath: env.FAIR_MONITOR_DB_PATH || '',
      // URL do fair-monitor (para encaminhar as leituras das empresas como visitas
      // e montar a URL das logos). Vazio = não encaminha.
      baseUrl: stripTrailingSlashes(env.FAIR_MONITOR_URL || ''),
      timeoutMs: Number(env.FAIR_MONITOR_TIMEOUT_MS) || 4000,
    },
    bigquery: {
      projectId: env.BQ_PROJECT || 'ubn-data',
      rosterTable: env.BQ_ROSTER_TABLE || 'ubn-data.gold.gd_sympla_inscricoes_encontro_com_ubn_2026',
    },
  };
}

module.exports = { loadConfig };
