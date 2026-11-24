// Envio de e-mail (QR Code de entrada para os participantes).
//
// Modos (MAIL_MODE, ou automático):
//   - smtp:    SMTP_URL ou SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS. Em produção
//              na AWS, use o Amazon SES (credenciais SMTP do SES).
//   - outbox:  padrão em desenvolvimento sem SMTP. Grava cada e-mail como .eml
//              em MAIL_OUTBOX_DIR (./mail-outbox): abra no Outlook/Thunderbird
//              para ver exatamente o que o participante receberia.
//   - memory:  testes automatizados (guarda em `mailer.sent`).
//   - disabled: não envia (padrão em produção sem SMTP; a API avisa no log).
//
// O envio nunca derruba a requisição: falhas vão para o log.
const fs = require('node:fs/promises');
const path = require('node:path');
const nodemailer = require('nodemailer');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Opções do SMTP a partir de SMTP_URL (smtp:// ou smtps://) ou dos campos
 * soltos. Na porta 587 exige o STARTTLS: sem isso, se alguém no meio do caminho
 * bloqueasse o TLS, a senha do SMTP e o e-mail iriam em texto puro. Só um
 * servidor de testes na própria máquina pode ficar sem TLS.
 */
function smtpTransportOptions(c) {
  let o = { host: c.host, port: c.port || 587, secure: c.secure === true, user: c.user, pass: c.pass };
  if (c.url) {
    const u = new URL(c.url);
    const secure = u.protocol === 'smtps:';
    o = {
      host: u.hostname,
      port: Number(u.port) || (secure ? 465 : 587),
      secure,
      user: decodeURIComponent(u.username),
      pass: decodeURIComponent(u.password),
    };
  }
  return {
    host: o.host,
    port: o.port,
    secure: o.secure,
    requireTLS: !o.secure && !LOCAL_HOSTS.has(o.host),
    auth: o.user ? { user: o.user, pass: o.pass } : undefined,
  };
}

function createMailer(mailConfig = {}) {
  const mode = mailConfig.mode || 'disabled';
  const from = mailConfig.from || 'Feira UBN <nao-responda@feiraubn.local>';
  const sent = [];
  const pending = new Set();

  let transport = null;
  if (mode === 'smtp') {
    // TLS garantido em smtpTransportOptions: secure (smtps/465) ou requireTLS
    // (STARTTLS obrigatório na 587); só localhost fica sem. Testado em unit.test.js.
    transport = nodemailer.createTransport(smtpTransportOptions(mailConfig)); // NOSONAR
  } else if (mode === 'outbox' || mode === 'memory') {
    // Não usa a rede: o e-mail é montado em memória (arquivo .eml ou testes).
    transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' }); // NOSONAR
  }

  async function send(message) {
    if (!transport) return { skipped: true };
    const info = await transport.sendMail({ from, ...message });
    if (mode === 'memory') {
      sent.push({ ...message, raw: info.message });
    } else if (mode === 'outbox') {
      const dir = mailConfig.outboxDir || './mail-outbox';
      // Pasta vem da configuração (MAIL_OUTBOX_DIR), não de entrada do usuário.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await fs.mkdir(dir, { recursive: true });
      const safeTo = String(message.to).replace(/[^a-z0-9@._-]/gi, '_');
      const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${safeTo}.eml`);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- nome saneado acima
      await fs.writeFile(file, info.message);
      console.log(`e-mail (dev): ${message.subject} → ${message.to} salvo em ${file}`);
    }
    return { messageId: info.messageId };
  }

  /** Envia em segundo plano: a resposta HTTP não espera o servidor de e-mail. */
  function background(task, label = 'e-mail') {
    const p = Promise.resolve()
      .then(task)
      .catch((err) => console.error('%s: falha no envio:', label, err.message))
      .finally(() => pending.delete(p));
    pending.add(p);
    return p;
  }

  /** Espera os envios em segundo plano terminarem (testes e desligamento). */
  async function idle() {
    while (pending.size) await Promise.all(pending);
  }

  return { mode, enabled: Boolean(transport), send, background, idle, sent };
}

module.exports = { createMailer, smtpTransportOptions };
