// Sorteios de cada empresa entre os participantes que passaram no estande
// (lista de interesse). Regras:
//   - dá para sortear 1 ou mais pessoas por vez;
//   - quem já foi sorteado pela empresa fica "já premiado" e não entra mais
//     em nenhum sorteio dela (um prêmio por pessoa, por empresa);
//   - o sorteio usa o gerador criptográfico do Node (crypto.randomInt), que é
//     uniforme e imprevisível, e fica registrado com data, quem sorteou e
//     quantas pessoas concorriam.
const crypto = require('node:crypto');
const { HttpError } = require('../middleware/http');
const { participantForCompany } = require('./scans');

const MAX_PER_DRAW = 50;

/** Escolhe `n` itens distintos de forma uniforme (Fisher–Yates parcial). */
function pickRandom(items, n) {
  const pool = [...items];
  const k = Math.min(n, pool.length);
  for (let i = 0; i < k; i += 1) {
    const j = i + crypto.randomInt(pool.length - i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, k);
}

function raffleService({ models, sequelize }) {
  const { Raffle, RaffleWinner, Interest, Participant, Account } = models;

  async function eligibleIds(companyId, transaction) {
    const [interested, winners] = await Promise.all([
      Interest.findAll({ where: { companyId }, attributes: ['participantId'], raw: true, transaction }),
      RaffleWinner.findAll({ where: { companyId }, attributes: ['participantId'], raw: true, transaction }),
    ]);
    const awarded = new Set(winners.map((w) => w.participantId));
    return [...new Set(interested.map((i) => i.participantId))].filter((id) => !awarded.has(id));
  }

  async function summary(companyId) {
    const [eligible, awarded, interested] = await Promise.all([
      eligibleIds(companyId),
      RaffleWinner.count({ where: { companyId } }),
      Interest.count({ where: { companyId } }),
    ]);
    return { interested, awarded, eligible: eligible.length };
  }

  function raffleView(r, winners) {
    return {
      id: r.id,
      title: r.title,
      prize: r.prize,
      requested: r.requested,
      eligibleCount: r.eligibleCount,
      drawnAt: r.drawnAt,
      drawnBy: r.drawnBy ? r.drawnBy.name || r.drawnBy.email : null,
      winners: winners.map((p) => participantForCompany(p)),
    };
  }

  async function draw({ company, title, prize, count, by }) {
    const requested = Math.max(1, Math.min(Number(count) || 1, MAX_PER_DRAW));
    const { raffle, winnerIds } = await sequelize.transaction(async (transaction) => {
      const eligible = await eligibleIds(company.id, transaction);
      if (!eligible.length) {
        throw new HttpError(409, 'no_eligible_participants', 'Não há participantes para sortear: todos os interessados já foram premiados');
      }
      const chosen = pickRandom(eligible, requested);
      const row = await Raffle.create(
        {
          companyId: company.id,
          title,
          prize: prize || null,
          requested,
          eligibleCount: eligible.length,
          drawnAt: new Date(),
          drawnById: by ? by.id : null,
        },
        { transaction }
      );
      // O índice único (company_id, participant_id) garante, no próprio banco,
      // que ninguém é premiado duas vezes pela mesma empresa.
      await RaffleWinner.bulkCreate(
        chosen.map((participantId) => ({ raffleId: row.id, companyId: company.id, participantId })),
        { transaction }
      );
      return { raffle: row, winnerIds: chosen };
    });
    const people = await Participant.findAll({ where: { id: winnerIds } });
    const byId = new Map(people.map((p) => [p.id, p]));
    raffle.drawnBy = by || null;
    return raffleView(raffle, winnerIds.map((id) => byId.get(id)).filter(Boolean));
  }

  async function history(companyId) {
    const raffles = await Raffle.findAll({
      where: { companyId },
      include: [
        { model: RaffleWinner, include: [Participant] },
        { model: Account, as: 'drawnBy', attributes: ['name', 'email'] },
      ],
      order: [
        ['drawnAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });
    return raffles.map((r) => raffleView(r, r.RaffleWinners.map((w) => w.Participant).filter(Boolean)));
  }

  /** Ids dos participantes já premiados por esta empresa. */
  async function awardedIds(companyId) {
    const rows = await RaffleWinner.findAll({ where: { companyId }, attributes: ['participantId'], raw: true });
    return new Set(rows.map((r) => r.participantId));
  }

  return { draw, history, summary, awardedIds };
}

module.exports = { raffleService, pickRandom, MAX_PER_DRAW };
