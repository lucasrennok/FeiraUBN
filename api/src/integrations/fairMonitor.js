// Integração com o sistema existente (fair-monitor), sem alterar nada nele.
//
//  1. Leitura do banco SQLite dele (somente leitura): inscritos e estandes.
//  2. Chamada à API pública dele: cada leitura de QR feita por uma empresa
//     vira uma visita em POST /api/stands/:token/visits — o relatório, o CSV,
//     os prêmios, o sorteio e o panorama do fair-monitor continuam valendo.
const { Sequelize, QueryTypes } = require('sequelize');

function openFairMonitorDb(dbPath) {
  return new Sequelize({
    dialect: 'sqlite',
    storage: dbPath,
    logging: false,
    // OPEN_READONLY: nunca escreve no banco do outro sistema.
    dialectOptions: { mode: 1 },
    pool: { max: 1, min: 0 },
  });
}

async function columnsOf(db, table) {
  const rows = await db.query(`PRAGMA table_info(${table})`, { type: QueryTypes.SELECT });
  return new Set(rows.map((r) => r.name));
}

// Monta o SELECT. Coluna obrigatória ausente = o fair-monitor mudou o schema:
// falha com mensagem clara em vez de importar NULL em silêncio. Coluna opcional
// ausente vira NULL, com aviso no log.
function selectList(table, cols, required, optional) {
  const missing = required.filter((c) => !cols.has(c));
  if (missing.length) {
    throw new Error(`fair-monitor: a tabela ${table} não tem a(s) coluna(s) ${missing.join(', ')}. O schema dele mudou?`);
  }
  const absent = optional.filter((c) => !cols.has(c));
  if (absent.length) console.warn(`fair-monitor: tabela ${table} sem as colunas opcionais ${absent.join(', ')} (vão como NULL)`);
  return [...required, ...optional].map((c) => (cols.has(c) ? `"${c}"` : `NULL AS "${c}"`)).join(', ');
}

/** Inscritos do fair-monitor (tabela `participants`, a cópia local do Sympla). */
async function readFairMonitorRoster(dbPath) {
  const db = openFairMonitorDb(dbPath);
  try {
    const cols = await columnsOf(db, 'participants');
    const select = selectList('participants', cols, ['id', 'name', 'email'], ['phone', 'cpf', 'linkedin', 'university', 'course']);
    return await db.query(`SELECT ${select} FROM participants`, { type: QueryTypes.SELECT });
  } finally {
    await db.close();
  }
}

/** Estandes do fair-monitor (já aprovados por definição: o organizador os criou). */
async function readFairMonitorStands(dbPath) {
  const db = openFairMonitorDb(dbPath);
  try {
    const cols = await columnsOf(db, 'stands');
    const select = selectList('stands', cols, ['id', 'name', 'token'], ['slug', 'tier', 'logo']);
    return await db.query(`SELECT ${select} FROM stands ORDER BY id`, { type: QueryTypes.SELECT });
  } finally {
    await db.close();
  }
}

function fairMonitorClient(config) {
  const { baseUrl, timeoutMs } = config.fairMonitor;

  /**
   * Registra a leitura como visita no fair-monitor. Só acontece quando há URL
   * configurada, a empresa tem token de estande e a pessoa tem número de crachá.
   * @returns {{ status: 'sent'|'failed'|'skipped', error?: string }}
   */
  async function forwardVisit({ company, participant, interest }) {
    if (!baseUrl) return { status: 'skipped', error: 'FAIR_MONITOR_URL não configurada' };
    if (!company.fairMonitorToken) return { status: 'skipped', error: 'empresa sem estande no fair-monitor' };
    if (!participant.badgeId) return { status: 'skipped', error: 'participante sem número de crachá' };
    try {
      const res = await fetch(`${baseUrl}/api/stands/${encodeURIComponent(company.fairMonitorToken)}/visits`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          participantId: String(participant.badgeId),
          // Prefixo próprio: o clientKey do fair-monitor é único global.
          clientKey: `ubn-app:${interest.clientKey}`,
          capturedAt: new Date(interest.capturedAt).toISOString(),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 200 || res.status === 201) return { status: 'sent' };
      if (res.status === 410) return { status: 'failed', error: 'fair-monitor com registro fechado (VISITS_OPEN)' };
      return { status: 'failed', error: `fair-monitor respondeu HTTP ${res.status}` };
    } catch (err) {
      return { status: 'failed', error: `fair-monitor indisponível: ${err.message}`.slice(0, 300) };
    }
  }

  function logoUrl(path) {
    if (!path) return null;
    if (/^https?:\/\//.test(path)) return path;
    return baseUrl ? `${baseUrl}${path}` : path;
  }

  return { forwardVisit, logoUrl, enabled: Boolean(baseUrl) };
}

module.exports = { readFairMonitorRoster, readFairMonitorStands, fairMonitorClient };
