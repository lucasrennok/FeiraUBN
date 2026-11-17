// Importação de inscritos e estandes a partir das fontes externas.
//
// Diferente do fair-monitor (que apaga e reescreve a tabela inteira), aqui é
// UPSERT pelo número do crachá: o que a pessoa editou no app (LinkedIn,
// consentimento, conta, QR) nunca é apagado por uma nova importação.
const { readFairMonitorRoster, readFairMonitorStands } = require('../integrations/fairMonitor');
const { readBigQueryRoster } = require('../integrations/bigquery');
const { cpfHash, cpfDigits, encryptPii } = require('../security/crypto');

function clean(v, max = 300) {
  const s = String(v == null ? '' : v).trim();
  return s ? s.slice(0, max) : null;
}

function rosterService({ models, config, sequelize, fairMonitor }) {
  const { Participant, Company } = models;
  let last = { source: config.roster.source, at: null, ok: null, imported: 0, error: null };

  async function fetchRows(source) {
    if (source === 'fair-monitor-sqlite') {
      if (!config.fairMonitor.dbPath) throw new Error('FAIR_MONITOR_DB_PATH não configurado');
      return readFairMonitorRoster(config.fairMonitor.dbPath);
    }
    if (source === 'bigquery') return readBigQueryRoster(config.bigquery);
    throw new Error(`ROSTER_SOURCE "${source}" não importa inscritos (use fair-monitor-sqlite ou bigquery)`);
  }

  async function importRoster(source = config.roster.source) {
    try {
      const rows = await fetchRows(source);
      let created = 0;
      let updated = 0;
      await sequelize.transaction(async (transaction) => {
        for (const raw of rows) {
          const badgeId = Number(raw.id);
          if (!Number.isInteger(badgeId) || badgeId <= 0) continue;
          const name = clean(raw.name, 200);
          if (!name) continue;
          const data = {
            name,
            email: clean(raw.email, 254) && clean(raw.email, 254).toLowerCase(),
            phone: clean(raw.phone, 40),
            university: clean(raw.university, 200),
            course: clean(raw.course, 200),
            rosterLinkedinUrl: clean(raw.linkedin, 300),
            cpfHash: cpfHash(config.piiSecret, raw.cpf),
            cpfEnc: encryptPii(config.piiSecret, cpfDigits(raw.cpf)),
          };
          const existing = await Participant.findOne({ where: { badgeId }, transaction });
          if (existing) {
            await existing.update(data, { transaction });
            updated += 1;
          } else {
            await Participant.create({ ...data, badgeId, source: 'roster' }, { transaction });
            created += 1;
          }
        }
      });
      last = { source, at: new Date().toISOString(), ok: true, imported: created + updated, created, updated, error: null };
    } catch (err) {
      last = { source, at: new Date().toISOString(), ok: false, imported: 0, error: err.message };
    }
    return last;
  }

  /** Estandes do fair-monitor viram empresas aprovadas, com o token para integração. */
  async function importStands() {
    if (!config.fairMonitor.dbPath) throw new Error('FAIR_MONITOR_DB_PATH não configurado');
    const stands = await readFairMonitorStands(config.fairMonitor.dbPath);
    let created = 0;
    let updated = 0;
    for (const s of stands) {
      const slug = s.slug || `stand-${s.id}`;
      const data = {
        name: s.name,
        tier: s.tier || null,
        logoUrl: fairMonitor.logoUrl(s.logo),
        fairMonitorToken: s.token,
      };
      const existing = await Company.findOne({ where: { fairMonitorSlug: slug } });
      if (existing) {
        await existing.update(data);
        updated += 1;
      } else {
        await Company.create({ ...data, fairMonitorSlug: slug, status: 'approved', reviewedAt: new Date() });
        created += 1;
      }
    }
    return { created, updated, total: stands.length };
  }

  return { importRoster, importStands, status: () => last };
}

module.exports = { rosterService };
