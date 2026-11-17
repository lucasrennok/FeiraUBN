// Cadastro completo do participante (CPF cifrado e etnia) e permissão de
// mailing por empresa. Idempotente, como a 002: num banco novo a 001 já cria
// as colunas pelos models e esta migração só confere.
const { DataTypes } = require('sequelize');

const NEW_COLUMNS = {
  participants: {
    cpf_enc: { type: DataTypes.TEXT, allowNull: true },
    ethnicity: { type: DataTypes.STRING(20), allowNull: true },
  },
  companies: {
    // Toda empresa começa SEM permissão; o staff libera uma a uma.
    mailing_access: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  },
};

module.exports = {
  async up({ context: { queryInterface } }) {
    for (const [table, columns] of Object.entries(NEW_COLUMNS)) {
      const existing = await queryInterface.describeTable(table);
      for (const [name, spec] of Object.entries(columns)) {
        if (!existing[name]) await queryInterface.addColumn(table, name, spec);
      }
    }
  },

  async down({ context: { queryInterface } }) {
    for (const [table, columns] of Object.entries(NEW_COLUMNS)) {
      for (const name of Object.keys(columns)) await queryInterface.removeColumn(table, name);
    }
  },
};
