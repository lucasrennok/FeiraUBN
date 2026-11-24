// Gamificação: missões cadastradas pelo staff e o progresso de cada pessoa.
//
// O progresso vem só de registros feitos por terceiros (leitura do QR pela
// empresa no estande e pela portaria na entrada). Marcar "visitei" no mapa é
// anotação pessoal e NÃO conta para missão — senão bastaria marcar tudo.
const { fn, col } = require('sequelize');
const { HttpError } = require('../middleware/http');

const TYPE_LABELS = {
  stands_visited: 'Estandes visitados',
  specific_stands: 'Estandes específicos',
  checkin_days: 'Dias de presença',
};

function parseIds(raw) {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
  } catch (_err) {
    // Lista gravada inválida: considera vazia em vez de derrubar a tela.
    return [];
  }
}

function targetOf(m) {
  return m.type === 'specific_stands' ? parseIds(m.companyIds).length : m.target;
}

function missionView(m) {
  return {
    id: m.id,
    title: m.title,
    description: m.description,
    type: m.type,
    typeLabel: TYPE_LABELS[m.type],
    target: targetOf(m),
    companyIds: m.type === 'specific_stands' ? parseIds(m.companyIds) : [],
    reward: m.reward,
    active: m.active,
    sortOrder: m.sortOrder,
  };
}

function progressOf(m, f) {
  const target = targetOf(m);
  let current;
  if (m.type === 'stands_visited') current = f.visited.size;
  else if (m.type === 'checkin_days') current = f.days.size;
  else current = parseIds(m.companyIds).filter((id) => f.visited.has(id)).length;
  const completed = target > 0 && current >= target;
  return {
    ...missionView(m),
    current: Math.min(current, target),
    completed,
    redeemedAt: f.redeemed.get(m.id) || null,
  };
}

function missionService({ models, sequelize }) {
  const { Mission, MissionRedemption, Interest, Checkin, Participant } = models;

  const ordered = {
    order: [
      ['sortOrder', 'ASC'],
      ['id', 'ASC'],
    ],
  };

  async function facts(participantId) {
    const [interests, checkins, redemptions] = await Promise.all([
      Interest.findAll({ where: { participantId }, attributes: ['companyId'], raw: true }),
      Checkin.findAll({ where: { participantId }, attributes: ['day'], raw: true }),
      MissionRedemption.findAll({ where: { participantId }, raw: true }),
    ]);
    return {
      visited: new Set(interests.map((i) => i.companyId)),
      days: new Set(checkins.map((c) => c.day)),
      redeemed: new Map(redemptions.map((r) => [r.missionId, r.redeemedAt])),
    };
  }

  /** Missões ativas com o progresso de uma pessoa. */
  async function forParticipant(participantId) {
    const [missions, f] = await Promise.all([Mission.findAll({ where: { active: true }, ...ordered }), facts(participantId)]);
    return missions.map((m) => progressOf(m, f));
  }

  async function get(id) {
    const m = await Mission.findByPk(Number(id) || 0);
    if (!m) throw new HttpError(404, 'not_found', 'Missão não encontrada');
    return m;
  }

  /** Quem já concluiu a missão (e se já retirou o prêmio). */
  async function completions(mission) {
    let ids;
    if (mission.type === 'checkin_days') {
      const rows = await Checkin.findAll({
        attributes: ['participantId', [fn('COUNT', col('id')), 'n']],
        group: ['participantId'],
        raw: true,
      });
      ids = rows.filter((r) => Number(r.n) >= mission.target).map((r) => r.participantId);
    } else {
      const companyIds = mission.type === 'specific_stands' ? parseIds(mission.companyIds) : null;
      const target = targetOf(mission);
      if (target <= 0) return [];
      const rows = await Interest.findAll({
        attributes: ['participantId', [fn('COUNT', col('id')), 'n']],
        where: companyIds ? { companyId: companyIds } : {},
        group: ['participantId'],
        raw: true,
      });
      ids = rows.filter((r) => Number(r.n) >= target).map((r) => r.participantId);
    }
    if (!ids.length) return [];
    const [people, redemptions] = await Promise.all([
      Participant.findAll({ where: { id: ids }, attributes: ['id', 'badgeId', 'name', 'university', 'course'], order: [['name', 'ASC']] }),
      MissionRedemption.findAll({ where: { missionId: mission.id, participantId: ids }, raw: true }),
    ]);
    const redeemed = new Map(redemptions.map((r) => [r.participantId, r.redeemedAt]));
    return people.map((p) => ({
      participant: { id: p.id, badgeId: p.badgeId, name: p.name, university: p.university, course: p.course },
      redeemedAt: redeemed.get(p.id) || null,
    }));
  }

  /** Entrega o prêmio: só se concluiu, e uma única vez por pessoa. */
  async function redeem(mission, participant, by) {
    if (!mission.active) throw new HttpError(409, 'mission_inactive', 'Esta missão está desativada');
    const progress = progressOf(mission, await facts(participant.id));
    if (!progress.completed) {
      throw new HttpError(409, 'mission_not_completed', `Missão ainda não concluída (${progress.current}/${progress.target})`, {
        progress,
      });
    }
    return sequelize.transaction(async (transaction) => {
      const existing = await MissionRedemption.findOne({ where: { missionId: mission.id, participantId: participant.id }, transaction });
      if (existing) return { status: 200, result: 'already_redeemed', redeemedAt: existing.redeemedAt };
      const row = await MissionRedemption.create(
        { missionId: mission.id, participantId: participant.id, redeemedAt: new Date(), redeemedById: by ? by.id : null },
        { transaction }
      );
      return { status: 201, result: 'redeemed', redeemedAt: row.redeemedAt };
    });
  }

  /** Lista do staff: cada missão com quantos concluíram e quantos retiraram. */
  async function listForStaff() {
    const missions = await Mission.findAll(ordered);
    const out = [];
    for (const m of missions) {
      const done = await completions(m);
      out.push({ ...missionView(m), completedCount: done.length, redeemedCount: done.filter((d) => d.redeemedAt).length });
    }
    return out;
  }

  return { forParticipant, completions, redeem, get, listForStaff, progressOf, facts };
}

module.exports = { missionService, missionView, parseIds, TYPE_LABELS };
