// Primitivas de segurança, todas em node:crypto (sem dependência extra).
const crypto = require('node:crypto');

// ── Senhas: scrypt com sal aleatório, comparação em tempo constante ──────────
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

function verifyPassword(password, stored) {
  try {
    const [algo, N, r, p, saltB64, keyB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(keyB64, 'base64url');
    const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64url'), expected.length, {
      N: Number(N), r: Number(r), p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch (_err) {
    return false;
  }
}

// Hash "falso" para comparar quando o e-mail não existe: o login leva o mesmo
// tempo com e-mail certo ou errado, e não revela quais contas existem.
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

// ── Tokens opacos (sessão) ────────────────────────────────────────────────
function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('hex');
}

// ── QR Code ───────────────────────────────────────────────────────────────
// Conteúdo do QR:  UBN1.<43 caracteres base64url>
//   = "UBN1." + base64url( HMAC-SHA256(QR_SECRET, "qr|<participantId>|<nonce>") )
//
// - Não carrega nome, e-mail, número do crachá nem ID em claro: quem escanear
//   com a câmera do celular vê só 256 bits que parecem aleatórios.
// - Não dá para "adivinhar" ou montar o QR de outra pessoa sem o QR_SECRET,
//   que só existe no servidor (nonce aleatório de 128 bits por QR).
// - O servidor resolve o QR procurando HMAC(QR_SECRET, conteúdo) na tabela
//   qr_codes. O conteúdo em si não é gravado: banco vazado não gera QR válido.
// - Revogável: gerar um novo QR (novo nonce) invalida o anterior.
const QR_PREFIX = 'UBN1.';
const QR_PATTERN = /^UBN1\.[A-Za-z0-9_-]{43}$/;

function newQrNonce() {
  return randomToken(16); // 128 bits, 22 caracteres
}

function deriveQrPayload(secret, participantId, nonce) {
  const mac = crypto.createHmac('sha256', secret).update(`qr|${participantId}|${nonce}`).digest();
  return QR_PREFIX + mac.toString('base64url');
}

function parseQrPayload(raw) {
  const text = String(raw || '').trim();
  if (!QR_PATTERN.test(text)) return null;
  return text;
}

function qrLookupHash(secret, payload) {
  return hmac(secret, payload);
}

// ── CPF: só HMAC, para provar posse da inscrição importada ──────────────────
function cpfDigits(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  return d.length === 11 ? d : null;
}

function cpfHash(secret, raw) {
  const d = cpfDigits(raw);
  return d ? hmac(secret, `cpf:${d}`) : null;
}

function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

module.exports = {
  hashPassword,
  verifyPassword,
  DUMMY_HASH,
  randomToken,
  sha256,
  hmac,
  QR_PREFIX,
  newQrNonce,
  deriveQrPayload,
  parseQrPayload,
  qrLookupHash,
  cpfDigits,
  cpfHash,
  safeEqualHex,
};
