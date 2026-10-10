// Schema inicial: criado a partir dos models (src/models), o que garante que
// SQLite e PostgreSQL recebem exatamente as mesmas tabelas, índices e FKs.
//
// Depois que esta versão estiver em produção, NÃO altere os models esperando
// que esta migração mude: crie 002-xxx.js usando queryInterface.addColumn /
// createTable / addIndex — veja o exemplo em 002-example.js.txt.
module.exports = {
  async up({ context: { sequelize } }) {
    await sequelize.sync();
  },
  async down({ context: { queryInterface } }) {
    for (const t of ['interests', 'checkins', 'event_days', 'qr_codes', 'sessions', 'accounts', 'companies', 'participants']) {
      await queryInterface.dropTable(t);
    }
  },
};
