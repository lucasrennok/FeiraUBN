#!/usr/bin/env node
// Aplica as migrações pendentes no banco da DATABASE_URL (SQLite ou PostgreSQL).
const { loadConfig } = require('../src/config');
const { connect } = require('../src/db');
const { runMigrations } = require('../src/db/migrate');

(async () => {
  const config = loadConfig();
  const { sequelize } = await connect(config);
  const done = await runMigrations(sequelize);
  console.log(done.length ? `migrações aplicadas: ${done.map((m) => m.name).join(', ')}` : 'banco já está atualizado');
  await sequelize.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
