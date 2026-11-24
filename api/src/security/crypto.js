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
      N: Number(N),
      r: Number(r),
      p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch (_err) {
    // Hash corrompido ou em formato desconhecido: trata como senha errada
    // (sem detalhar o motivo, para não ajudar quem tenta adivinhar).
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

// ── CPF ─────────────────────────────────────────────────────────────────────
// Guardado de duas formas:
//   - cpf_hash: HMAC, para busca e para conferir a posse da inscrição;
//   - cpf_enc: cifrado com AES-256-GCM, para aparecer no mailing (CSV/Excel).
// A chave de cifra é derivada do PII_SECRET (HKDF). Trocar o PII_SECRET torna
// os CPFs já gravados ilegíveis: gere uma vez e guarde.
function cpfDigits(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  return d.length === 11 ? d : null;
}

/** Dígitos verificadores do CPF (rejeita também 000.000.000-00 etc.). */
function cpfValid(raw) {
  const d = cpfDigits(raw);
  if (!d || /^(\d)\1{10}$/.test(d)) return false;
  const check = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return (r === 10 ? 0 : r) === Number(d[len]);
  };
  return check(9) && check(10);
}

function formatCpf(raw) {
  const d = cpfDigits(raw);
  return d ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : null;
}

/** ***.456.789-** : o suficiente para a pessoa reconhecer o próprio CPF. */
function maskCpf(raw) {
  const d = cpfDigits(raw);
  return d ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : null;
}

function piiKey(secret) {
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(String(secret)), Buffer.from('ubn-app'), Buffer.from('pii-encryption-v1'), 32));
}

/** Cifra um dado pessoal (AES-256-GCM, IV aleatório). Formato: v1.<base64url>. */
function encryptPii(secret, plain) {
  if (plain == null || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', piiKey(secret), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url')}`;
}

/** Decifra; devolve null se o dado foi adulterado ou a chave mudou. */
function decryptPii(secret, token) {
  if (!token || !String(token).startsWith('v1.')) return null;
  try {
    const raw = Buffer.from(String(token).slice(3), 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', piiKey(secret), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch (_err) {
    // Chave trocada ou dado adulterado (a tag do GCM não confere): sem valor.
    return null;
  }
}

function cpfHash(secret, raw) {
  const d = cpfDigits(raw);
  return d ? hmac(secret, `cpf:${d}`) : null;
}

const HEX = /^[0-9a-f]+$/i;

/**
 * Compara dois hashes em hexadecimal em tempo constante. Qualquer entrada que
 * não seja hex válido (ou de tamanhos diferentes) é simplesmente "diferente":
 * nunca lança erro (achado pelo teste de propriedade em test/property.test.js).
 */
function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length % 2 !== 0 || !HEX.test(a) || !HEX.test(b))
    return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

// ── Senha dos arquivos exportados ────────────────────────────────────────
// Aleatória (gerador criptográfico), 16 caracteres, com pelo menos uma
// maiúscula, uma minúscula, um dígito e um símbolo. Sem caracteres ambíguos
// (0/O, 1/l/I) para ser digitada sem erro. ~100 bits de entropia.
const PW_SETS = {
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  lower: 'abcdefghijkmnopqrstuvwxyz',
  digit: '23456789',
  symbol: '!@#$%&*?-_+=',
};

function generateExportPassword(length = 16) {
  const n = Math.max(12, length);
  const all = Object.values(PW_SETS).join('');
  const chars = Object.values(PW_SETS).map((set) => set[crypto.randomInt(set.length)]);
  while (chars.length < n) chars.push(all[crypto.randomInt(all.length)]);
  // Embaralha (Fisher–Yates) para as classes obrigatórias não ficarem no início.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

module.exports = {
  generateExportPassword,
  PW_SETS,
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
  cpfValid,
  formatCpf,
  maskCpf,
  encryptPii,
  decryptPii,
  safeEqualHex,
};
