const { z } = require('zod');

const email = z.string().trim().toLowerCase().email('e-mail inválido').max(254);
// Senha: mínimo 8 caracteres. Sem regras de composição (NIST 800-63B).
const password = z.string().min(8, 'senha precisa de pelo menos 8 caracteres').max(200);
const optText = (max) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

// Só aceita perfis do linkedin.com (evita links maliciosos exibidos às empresas).
const linkedinUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\/(in|pub)\/[A-Za-z0-9_\-%.]+\/?$/i.test(v), {
    message: 'use o link do perfil, ex.: https://www.linkedin.com/in/seu-nome',
  })
  .transform((v) => (v === '' ? null : v));

const website = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), { message: 'URL deve começar com http:// ou https://' })
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

function cnpjValid(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (len) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

const cnpj = z
  .string()
  .trim()
  .refine(cnpjValid, { message: 'CNPJ inválido' })
  .transform((v) => v.replace(/\D/g, ''));

// Conteúdo lido da câmera. O formato fino é checado no serviço de QR.
const qrText = z.string().trim().min(1).max(200);
const clientKey = z.string().trim().min(8).max(80).regex(/^[A-Za-z0-9_\-:.]+$/);
const isoDate = z.string().datetime({ offset: true }).optional().nullable();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use AAAA-MM-DD');

module.exports = { z, email, password, optText, linkedinUrl, website, cnpj, cnpjValid, qrText, clientKey, isoDate, day };
