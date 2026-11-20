// Cadastro completo do participante: nome, etnia, curso, e-mail, CPF e
// telefone são obrigatórios (vão para o mailing e para as empresas).
//
// Contas antigas (criadas antes desses campos serem obrigatórios) ou dados
// vindos incompletos de uma importação ficam com o cadastro "incompleto": no
// próximo login o app pede os dados que faltam ANTES do Termo de Aceite, e a
// API não libera nada (QR, mapa, missões) até completar.
const REQUIRED = [
  ['ethnicity', (p) => Boolean(p.ethnicity)],
  ['course', (p) => Boolean(p.course && String(p.course).trim().length >= 2)],
  ['phone', (p) => Boolean(p.phone && String(p.phone).replace(/\D/g, '').length >= 8)],
  ['cpf', (p) => Boolean(p.cpfEnc)],
];

/** Campos obrigatórios que faltam no cadastro (vazio = completo). */
function missingProfileFields(participant) {
  if (!participant) return REQUIRED.map(([k]) => k);
  return REQUIRED.filter(([, ok]) => !ok(participant)).map(([k]) => k);
}

const profileComplete = (participant) => missingProfileFields(participant).length === 0;

module.exports = { missingProfileFields, profileComplete };
