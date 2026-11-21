const { z } = require('zod');

// Mensagens padrão de validação em português (as que não têm texto próprio).
z.config(z.locales.pt());
const { cpfValid } = require('../security/crypto');
const { ETHNICITIES } = require('../models');

const email = z.string().trim().toLowerCase().email('e-mail inválido').max(254);
// Senha: mínimo 8 caracteres. Sem regras de composição (NIST 800-63B).
const password = z.string().min(8, 'senha precisa de pelo menos 8 caracteres').max(200);
const optText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
// Para PATCH: campo ausente continua ausente (não apaga o valor salvo);
// string vazia ou null apagam.
const patchText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v || null));

// Só aceita perfis do linkedin.com (evita links maliciosos exibidos às empresas).
const linkedinUrl = z
  .string()
  .trim()
  .max(300)
  // Linear (âncoras + classes sem aninhamento); o detector heurístico acusa
  // por causa dos grupos opcionais. Coberto pelo teste de propriedade (ReDoS).
  // eslint-disable-next-line security/detect-unsafe-regex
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

// Usuário de login (funcionários de empresa): minúsculas, números, ponto, - e _.
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,39}$/, 'usuário: 3 a 40 caracteres (letras, números, ponto, - ou _)');

// CPF com dígitos verificadores; aceita com ou sem pontuação.
const cpf = z
  .string()
  .trim()
  .max(20)
  .refine((v) => cpfValid(v), { message: 'CPF inválido' });

// Etnia/raça por autodeclaração (IBGE), com opção de não informar.
const ethnicity = z.enum(ETHNICITIES, { message: 'escolha uma opção de etnia' });

// Aceite do termo nos cadastros: precisa ser true, explicitamente.
const acceptTerms = z.literal(true, { message: 'é preciso aceitar o Termo de Aceite' });

// Conteúdo lido da câmera. O formato fino é checado no serviço de QR.
const qrText = z.string().trim().min(1).max(200);
const clientKey = z
  .string()
  .trim()
  .min(8)
  .max(80)
  .regex(/^[A-Za-z0-9_\-:.]+$/);
const isoDate = z.string().datetime({ offset: true }).optional().nullable();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use AAAA-MM-DD');

module.exports = {
  z,
  cpf,
  ethnicity,
  patchText,
  username,
  acceptTerms,
  email,
  password,
  optText,
  linkedinUrl,
  website,
  cnpj,
  cnpjValid,
  qrText,
  clientKey,
  isoDate,
  day,
};
