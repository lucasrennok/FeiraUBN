// Marca quando o QR Code foi enviado por e-mail: o envio acontece UMA vez só,
// logo depois do primeiro aceite do Termo de Aceite. Idempotente, como as
// anteriores: num banco novo a 001 já cria a coluna pelos models.
const { DataTypes } = require('sequelize');

module.exports = {
  async up({ context: { queryInterface } }) {
    const existing = await queryInterface.describeTable('participants');
    if (!existing.qr_emailed_at) {
      await queryInterface.addColumn('participants', 'qr_emailed_at', { type: DataTypes.DATE, allowNull: true });
    }
  },

  async down({ context: { queryInterface } }) {
    await queryInterface.removeColumn('participants', 'qr_emailed_at');
  },
};
