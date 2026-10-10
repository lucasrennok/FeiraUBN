// Migrações versionadas (Umzug), iguais em SQLite e PostgreSQL. A tabela
// `schema_migrations` registra quais já rodaram, então é seguro executar a
// cada deploy (`npm run db:migrate`) ou a cada boot em dev (DB_AUTO_MIGRATE).
const path = require('node:path');
const { Umzug, SequelizeStorage } = require('umzug');

function createMigrator(sequelize) {
  return new Umzug({
    migrations: { glob: ['migrations/*.js', { cwd: path.join(__dirname) }] },
    context: { sequelize, queryInterface: sequelize.getQueryInterface() },
    storage: new SequelizeStorage({ sequelize, tableName: 'schema_migrations' }),
    logger: undefined,
  });
}

async function runMigrations(sequelize) {
  return createMigrator(sequelize).up();
}

module.exports = { createMigrator, runMigrations };
