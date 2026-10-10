// O que cada rota devolve. Centralizado para nenhum campo sensível (hash de
// senha, hash de CPF, token do fair-monitor) vazar por acidente.

function publicCompany(c) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    website: c.website,
    location: c.location,
    logoUrl: c.logoUrl,
    tier: c.tier,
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
    shareContact: p.shareContact,
    source: p.source,
  };
}

function accountView(a) {
  return {
    id: a.id,
    role: a.role,
    email: a.email,
    name: a.name,
    status: a.status,
    participant: a.role === 'participant' && a.Participant ? participantForSelf(a.Participant) : null,
    company: a.role === 'company' && a.Company ? companyForOwner(a.Company) : null,
  };
}

module.exports = { publicCompany, companyForOwner, companyForStaff, participantForSelf, accountView };
