// As duas leituras de QR do evento:
//   - entrada (staff na portaria)  → checkins
//   - interesse (empresa no estande) → interests (+ encaminha ao fair-monitor)
//
// Ambas são idempotentes pelo `clientKey` gerado no aparelho: o app pode
// guardar a leitura offline e reenviar quantas vezes precisar sem duplicar.
const { dayOf, clientTime } = require('./time');
const { HttpError } = require('../middleware/http');
const { TERMS_VERSION } = require('../legal/terms');
const { profileComplete } = require('./profile');

function participantForStaff(p) {
  // O staff vê o suficiente para conferir a identidade na portaria.
  return { id: p.id, name: p.name, badgeId: p.badgeId, university: p.university, course: p.course };
}

// O compartilhamento com as empresas é condição para participar do evento e
// está no Termo de Aceite: quem tem QR válido aceitou, então a empresa recebe
// o contato completo.
function participantForCompany(p) {
  return {
    id: p.id,
    name: p.name,
    university: p.university,
    course: p.course,
    email: p.email,
    phone: p.phone,
    linkedinUrl: p.linkedinUrl || p.rosterLinkedinUrl || null,
  };
}

function scanService({ models, config, qr, fairMonitor }) {
  const { Checkin, Interest, EventDay, Account } = models;
  const tz = config.timeZone;

  // Sem cadastro completo e sem o Termo de Aceite (versão atual), a pessoa não
  // participa do evento: nem entra, nem tem o QR lido nos estandes. (O app já
  // não mostra o QR nesses casos; isto cobre QR antigo salvo ou impresso.)
  async function assertTermsAccepted(participant) {
    const account = await Account.findOne({ where: { participantId: participant.id, role: 'participant' } });
    if (account && !profileComplete(participant)) {
      throw new HttpError(
        403,
        'profile_incomplete',
        `${participant.name} está com o cadastro incompleto. Peça para abrir o app, completar os dados e aceitar o termo.`
      );
    }
    if (!account || account.termsVersion !== TERMS_VERSION) {
      throw new HttpError(
        403,
        'terms_not_accepted',
        `${participant.name} ainda não aceitou o Termo de Aceite atual. Peça para abrir o app e aceitar; sem o aceite não é possível participar do evento.`
      );
    }
  }

  async function isEventDay(day) {
    const count = await EventDay.count();
    if (count === 0) return true; // sem dias configurados, qualquer dia vale
    return Boolean(await EventDay.findByPk(day));
  }

  async function checkin({ qrText, clientKey, capturedAt, gate, scannedBy }) {
    const resent = await Checkin.findOne({ where: { clientKey } });
    const participant = await qr.resolve(qrText);
    if (resent) {
      return { status: 200, body: { result: 'resync', participant: participantForStaff(participant), checkin: resent } };
    }
    await assertTermsAccepted(participant);
    const at = clientTime(capturedAt);
    const day = dayOf(at, tz);
    const existing = await Checkin.findOne({ where: { participantId: participant.id, day } });
    if (existing) {
      return {
        status: 200,
        body: { result: 'already_checked_in', participant: participantForStaff(participant), checkin: existing },
      };
    }
    const row = await Checkin.create({
      participantId: participant.id,
      day,
      checkedInAt: at,
      gate: gate || null,
      clientKey,
      scannedById: scannedBy ? scannedBy.id : null,
    });
    return {
      status: 201,
      body: {
        result: 'checked_in',
        outsideEventDays: !(await isEventDay(day)),
        participant: participantForStaff(participant),
        checkin: row,
      },
    };
  }

  async function interest({ company, qrText, clientKey, capturedAt, note, rating, scannedBy }) {
    const resent = await Interest.findOne({ where: { clientKey } });
    const participant = await qr.resolve(qrText);
    if (resent) {
      return { status: 200, body: { result: 'resync', participant: participantForCompany(participant), interest: resent } };
    }
    await assertTermsAccepted(participant);
    const existing = await Interest.findOne({ where: { companyId: company.id, participantId: participant.id } });
    if (existing) {
      return {
        status: 200,
        body: { result: 'already_registered', participant: participantForCompany(participant), interest: existing },
      };
    }
    const at = clientTime(capturedAt);
    const row = await Interest.create({
      companyId: company.id,
      participantId: participant.id,
      day: dayOf(at, tz),
      capturedAt: at,
      note: note || null,
      rating: rating || null,
      clientKey,
      scannedById: scannedBy ? scannedBy.id : null,
      fmStatus: fairMonitor.enabled ? 'pending' : 'skipped',
    });
    // Integração: registra a mesma visita no fair-monitor (relatório, prêmios,
    // panorama e sorteio continuam funcionando lá). Roda em segundo plano para
    // a resposta ao estande não esperar o fair-monitor (timeout de vários
    // segundos se ele estiver fora do ar). Se o processo cair no meio, a linha
    // fica 'pending' e o reenvio (POST /staff/integrations/fair-monitor/retry)
    // a pega; o fair-monitor ignora o clientKey repetido.
    if (fairMonitor.enabled) {
      row.Company = company;
      row.Participant = participant;
      forward(row).catch((err) => console.error('fair-monitor: falha ao atualizar o status da leitura', err.message));
    }
    return { status: 201, body: { result: 'registered', participant: participantForCompany(participant), interest: row } };
  }

  /** Reenvia uma leitura (já carregada com Company e Participant) ao fair-monitor. */
  async function forward(row) {
    const fm = await fairMonitor.forwardVisit({ company: row.Company, participant: row.Participant, interest: row });
    await row.update({ fmStatus: fm.status, fmError: fm.error || null });
    return fm;
  }

  return { checkin, interest, forward };
}

module.exports = { scanService, participantForCompany, participantForStaff };
