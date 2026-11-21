// Entrega 2: mapa do evento, missões, funcionários de empresa, sorteios,
// exportação protegida e termo de aceite.
//
// Idempotente: num banco novo a 001 (sync dos models) já cria tudo e esta
// migração só confere; num banco que já estava em produção ela adiciona as
// colunas e cria as tabelas que faltam. Funciona igual em SQLite e PostgreSQL.
const { DataTypes } = require('sequelize');

const NEW_COLUMNS = {
  companies: {
    map_x: { type: DataTypes.FLOAT, allowNull: true },
    map_y: { type: DataTypes.FLOAT, allowNull: true },
  },
  accounts: {
    username: { type: DataTypes.STRING(40), allowNull: true },
    job_title: { type: DataTypes.STRING(120), allowNull: true },
    company_role: { type: DataTypes.STRING(10), allowNull: true },
    terms_version: { type: DataTypes.STRING(20), allowNull: true },
    terms_accepted_at: { type: DataTypes.DATE, allowNull: true },
  },
};

// Na ordem das dependências (chaves estrangeiras).
const NEW_MODELS = ['Setting', 'TermsAcceptance', 'StandNote', 'Mission', 'MissionRedemption', 'Raffle', 'RaffleWinner', 'ExportLog'];

module.exports = {
  async up({ context: { sequelize, queryInterface } }) {
    for (const [table, columns] of Object.entries(NEW_COLUMNS)) {
      const existing = await queryInterface.describeTable(table);
      for (const [name, spec] of Object.entries(columns)) {
        if (!existing[name]) await queryInterface.addColumn(table, name, spec);
      }
    }

    const indexes = await queryInterface.showIndex('accounts');
    if (!indexes.some((i) => i.name === 'accounts_username_unique')) {
      await queryInterface.addIndex('accounts', ['username'], { name: 'accounts_username_unique', unique: true });
    }

    // Contas de empresa que já existiam passam a ser a conta principal.
    await queryInterface.bulkUpdate('accounts', { company_role: 'owner' }, { role: 'company', company_role: null });

    // sync() sem force = CREATE TABLE IF NOT EXISTS (com índices e FKs do model).
    for (const name of NEW_MODELS) {
      await sequelize.models[name].sync();
    }
  },

  async down({ context: { queryInterface } }) {
    for (const t of [
      'export_logs',
      'raffle_winners',
      'raffles',
      'mission_redemptions',
      'missions',
      'stand_notes',
      'terms_acceptances',
      'settings',
    ]) {
      await queryInterface.dropTable(t);
    }
    await queryInterface.removeIndex('accounts', 'accounts_username_unique');
    for (const [table, columns] of Object.entries(NEW_COLUMNS)) {
      for (const name of Object.keys(columns)) await queryInterface.removeColumn(table, name);
    }
  },
};
