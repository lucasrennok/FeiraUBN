// Números do painel da organização. Tudo via ORM (count/group), então a mesma
// consulta roda em SQLite e PostgreSQL.
const { Op, fn, col } = require('sequelize');
const { hourOf } = require('./time');

function dashboardService({ models, config, roster }) {
  const { Participant, Company, Account, Checkin, Interest, EventDay } = models;

  async function countBy(model, field, where = {}) {
    const rows = await model.findAll({
      attributes: [field, [fn('COUNT', col('id')), 'n']],
      where,
      group: [field],
      raw: true,
    });
    return Object.fromEntries(rows.map((r) => [r[field], Number(r.n)]));
  }

  async function summary() {
    const [companiesByStatus, totalParticipants, withAccount, checkinDays, interestDays, eventDays] = await Promise.all([
      countBy(Company, 'status'),
      Participant.count(),
      Account.count({ where: { role: 'participant' } }),
      countBy(Checkin, 'day'),
      countBy(Interest, 'day'),
      EventDay.findAll({ order: [['day', 'ASC']], raw: true }),
    ]);

    const attendedAnyDay = await Checkin.count({ distinct: true, col: 'participant_id' });

    const labels = Object.fromEntries(eventDays.map((d) => [d.day, d.label]));
    const allDays = [...new Set([...eventDays.map((d) => d.day), ...Object.keys(checkinDays), ...Object.keys(interestDays)])].sort((a, b) =>
      a.localeCompare(b)
    );

    const days = [];
    for (const day of allDays) {
      const visitors = await Interest.count({ where: { day }, distinct: true, col: 'participant_id' });
      const checkins = checkinDays[day] || 0;
      days.push({
        day,
        label: labels[day] || null,
        isEventDay: day in labels,
        checkins,
        absent: Math.max(totalParticipants - checkins, 0),
        interests: interestDays[day] || 0,
        uniqueVisitorsAtStands: visitors,
      });
    }

    const top = await Interest.findAll({
      attributes: ['companyId', [fn('COUNT', col('Interest.id')), 'n']],
      include: [{ model: Company, attributes: ['name', 'tier'] }],
      group: ['companyId', 'Company.id', 'Company.name', 'Company.tier'],
      order: [[fn('COUNT', col('Interest.id')), 'DESC']],
      limit: 10,
    });

    return {
      companies: {
        approved: companiesByStatus.approved || 0,
        pending: companiesByStatus.pending || 0,
        rejected: companiesByStatus.rejected || 0,
      },
      participants: {
        registered: totalParticipants,
        withAppAccount: withAccount,
        attendedAnyDay,
        // "faltaram": inscritos sem nenhuma leitura de QR na entrada.
        absentAllDays: Math.max(totalParticipants - attendedAnyDay, 0),
      },
      days,
      topCompanies: top.map((r) => ({
        companyId: r.companyId,
        name: r.Company ? r.Company.name : null,
        tier: r.Company ? r.Company.tier : null,
        interests: Number(r.get('n')),
      })),
      integrations: {
        fairMonitorForwarding: await countBy(Interest, 'fmStatus'),
        roster: roster.status(),
      },
      timeZone: config.timeZone,
      generatedAt: new Date().toISOString(),
    };
  }

  /** Movimento hora a hora de um dia: entradas e leituras nos estandes. */
  async function hourly(day) {
    const [checkins, interests] = await Promise.all([
      Checkin.findAll({ where: { day }, attributes: ['checkedInAt'], raw: true }),
      Interest.findAll({ where: { day }, attributes: ['capturedAt'], raw: true }),
    ]);
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, checkins: 0, interests: 0 }));
    checkins.forEach((r) => {
      hours[hourOf(r.checkedInAt, config.timeZone)].checkins += 1;
    });
    interests.forEach((r) => {
      hours[hourOf(r.capturedAt, config.timeZone)].interests += 1;
    });
    return { day, hours };
  }

  /** Quem faltou: num dia específico, ou em todos (sem `day`). */
  async function absent({ day, limit = 100, offset = 0 }) {
    const where = day ? { day } : {};
    const present = (await Checkin.findAll({ where, attributes: ['participantId'], raw: true })).map((r) => r.participantId);
    const filter = present.length ? { id: { [Op.notIn]: [...new Set(present)] } } : {};
    const { rows, count } = await Participant.findAndCountAll({
      where: filter,
      attributes: ['id', 'badgeId', 'name', 'email', 'phone', 'university', 'course'],
      order: [['name', 'ASC']],
      limit,
      offset,
    });
    return { day: day || null, total: count, participants: rows };
  }

  return { summary, hourly, absent };
}

module.exports = { dashboardService };
