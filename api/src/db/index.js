// Conexão do ORM. O mesmo código roda em SQLite (dev/testes) e PostgreSQL
// (produção): o dialeto vem só da DATABASE_URL.
const path = require('node:path');
const { Sequelize } = require('sequelize');
const { defineModels } = require('../models');

function createSequelize(databaseUrl, { logging = false } = {}) {
  const log = logging ? console.log : false; // eslint-disable-line no-console
  if (databaseUrl.startsWith('sqlite:')) {
    const file = databaseUrl.slice('sqlite:'.length) || ':memory:';
    return new Sequelize({
      dialect: 'sqlite',
      storage: file === ':memory:' ? ':memory:' : path.resolve(file),
      logging: log,
      // SQLite tem um escritor por vez; uma conexão evita SQLITE_BUSY nos testes.
      pool: { max: 1, min: 1, idle: 60_000 },
    });
  }
  if (/^postgres(ql)?:/.test(databaseUrl)) {
    return new Sequelize(databaseUrl, {
      dialect: 'postgres',
      logging: log,
      pool: { max: 10, min: 0, idle: 10_000 },
      dialectOptions: process.env.DATABASE_SSL === '1' ? { ssl: { require: true, rejectUnauthorized: false } } : {},
    });
  }
  throw new Error(`DATABASE_URL não suportada: ${databaseUrl} (use sqlite:... ou postgres://...)`);
}

async function connect(config) {
  const sequelize = createSequelize(config.databaseUrl, { logging: config.dbLogging });
  if (sequelize.getDialect() === 'sqlite') {
    await sequelize.query('PRAGMA foreign_keys = ON');
    await sequelize.query('PRAGMA journal_mode = WAL').catch(() => {});
  }
  const models = defineModels(sequelize);
  return { sequelize, models };
}

module.exports = { createSequelize, connect };
