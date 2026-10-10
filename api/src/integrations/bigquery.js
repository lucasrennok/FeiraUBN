// Inscritos direto da tabela gold do Sympla no BigQuery — a mesma tabela e os
// mesmos nomes de coluna que o fair-monitor usa (src/data/roster-columns.js
// dele). Só as colunas que este app precisa; os dados sensíveis (gênero,
// raça, PCD...) ficam de fora de propósito.
const COLUMNS = {
  id: 'id_inscricao_simplificado',
  name: 'Nome Completo',
  email: 'Email',
  cpf: 'Digite seu CPF:',
  phone: 'Qual seu número_ _WhatsApp_',
  linkedin: 'Qual é o seu LinkedIn_',
  university: 'Em qual universidade você estuda_estudou_',
  course: 'Qual é o seu curso_',
};

function rosterQuery(table) {
  const select = Object.entries(COLUMNS)
    .map(([key, source]) => `\`${source}\` AS \`${key}\``)
    .join(', ');
  return `SELECT ${select} FROM \`${table}\` WHERE id_inscricao_simplificado IS NOT NULL`;
}

async function readBigQueryRoster({ projectId, rosterTable }) {
  let BigQuery;
  try {
    // eslint-disable-next-line global-require
    ({ BigQuery } = require('@google-cloud/bigquery'));
  } catch (_err) {
    throw new Error('pacote @google-cloud/bigquery não instalado (npm install @google-cloud/bigquery)');
  }
  const client = new BigQuery({ projectId });
  const [rows] = await client.query({ query: rosterQuery(rosterTable) });
  return rows;
}

module.exports = { readBigQueryRoster, rosterQuery, COLUMNS };
