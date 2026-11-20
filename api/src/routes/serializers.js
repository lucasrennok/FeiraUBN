// O que cada rota devolve. Centralizado para nenhum campo sensível (hash de
// senha, hash de CPF, token do fair-monitor) vazar por acidente.
const { TERMS_VERSION } = require('../legal/terms');
const { missingProfileFields, profileComplete } = require('../services/profile');

function publicCompany(c) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    website: c.website,
    location: c.location,
    logoUrl: c.logoUrl,
    tier: c.tier,
    mapX: c.mapX ?? null,
    mapY: c.mapY ?? null,
  };
}

function companyForOwner(c) {
  return {
    ...publicCompany(c),
    status: c.status,
    cnpj: c.cnpj,
    contactName: c.contactName,
    contactEmail: c.contactEmail,
    contactPhone: c.contactPhone,
    mailingAccess: Boolean(c.mailingAccess),
    reviewNote: c.status === 'rejected' ? c.reviewNote : null,
  };
}

function companyForStaff(c) {
  return {
    ...companyForOwner(c),
    reviewNote: c.reviewNote,
    reviewedAt: c.reviewedAt,
    reviewedById: c.reviewedById,
    createdAt: c.createdAt,
    fairMonitorSlug: c.fairMonitorSlug,
    fairMonitorLinked: Boolean(c.fairMonitorToken),
  };
}

function participantForSelf(p) {
  return {
    id: p.id,
    badgeId: p.badgeId,
    name: p.name,
    email: p.email,
    phone: p.phone,
    university: p.university,
    course: p.course,
    linkedinUrl: p.linkedinUrl || p.rosterLinkedinUrl || null,
    ethnicity: p.ethnicity || null,
    // O CPF nunca volta para o app: só se ele já foi informado (com cópia
    // cifrada, a que entra no mailing).
    hasCpf: Boolean(p.cpfEnc),
    source: p.source,
    // Obrigatórios que faltam (conta antiga ou importação incompleta).
    missingFields: missingProfileFields(p),
  };
}

function accountView(a) {
  return {
    id: a.id,
    role: a.role,
    email: a.email,
    name: a.name,
    status: a.status,
    username: a.username || null,
    jobTitle: a.jobTitle || null,
    companyRole: a.role === 'company' ? a.companyRole || 'owner' : null,
    termsVersion: a.termsVersion || null,
    termsAccepted: a.termsVersion === TERMS_VERSION,
    // Participante com cadastro incompleto: o app pede os dados antes do termo.
    profileComplete: a.role !== 'participant' || profileComplete(a.Participant),
    participant: a.role === 'participant' && a.Participant ? participantForSelf(a.Participant) : null,
    company: a.role === 'company' && a.Company ? companyForOwner(a.Company) : null,
  };
}

/** Funcionário da empresa, visto pela conta principal. */
function memberView(a) {
  return {
    id: a.id,
    name: a.name,
    email: a.email,
    username: a.username || null,
    jobTitle: a.jobTitle || null,
    companyRole: a.companyRole || 'owner',
    status: a.status,
    termsAccepted: a.termsVersion === TERMS_VERSION,
    createdAt: a.createdAt,
  };
}

module.exports = { memberView, publicCompany, companyForOwner, companyForStaff, participantForSelf, accountView };
