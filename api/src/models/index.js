// Modelos do ORM (Sequelize). Só tipos portáveis: o mesmo schema é criado em
// SQLite e em PostgreSQL. Datas de evento ("dia da feira") são guardadas como
// texto YYYY-MM-DD já no fuso de São Paulo, para o GROUP BY ser igual nos dois.
const { DataTypes } = require('sequelize');

const ROLES = ['staff', 'company', 'participant'];
const ACCOUNT_STATUS = ['active', 'pending', 'disabled'];
const COMPANY_STATUS = ['pending', 'approved', 'rejected'];

function defineModels(sequelize) {
  const opts = (tableName, extra = {}) => ({ tableName, underscored: true, ...extra });

  // ── Pessoas ─────────────────────────────────────────────────────────────
  const Participant = sequelize.define(
    'Participant',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      // Número do crachá do Sympla (id_inscricao_simplificado), quando a pessoa
      // veio da lista de inscritos. É a chave de integração com o fair-monitor.
      badgeId: { type: DataTypes.INTEGER, allowNull: true, unique: true },
      name: { type: DataTypes.STRING(200), allowNull: false },
      email: { type: DataTypes.STRING(254), allowNull: true },
      phone: { type: DataTypes.STRING(40), allowNull: true },
      university: { type: DataTypes.STRING(200), allowNull: true },
      course: { type: DataTypes.STRING(200), allowNull: true },
      // LinkedIn digitado pela pessoa no app. Tem prioridade sobre o do Sympla.
      linkedinUrl: { type: DataTypes.STRING(300), allowNull: true },
      // LinkedIn que veio do formulário do Sympla (reescrito a cada importação).
      rosterLinkedinUrl: { type: DataTypes.STRING(300), allowNull: true },
      // HMAC do CPF — nunca o CPF. Serve só para provar posse da inscrição.
      cpfHash: { type: DataTypes.STRING(64), allowNull: true },
      // Consentimento (opt-in, LGPD): só quem marcou recebe e-mail/telefone/LinkedIn
      // nas empresas que lerem o QR. Sem escolha da pessoa, não compartilha.
      shareContact: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'app' }, // app | roster
    },
    opts('participants', { indexes: [{ fields: ['email'] }] })
  );

  const Company = sequelize.define(
    'Company',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(200), allowNull: false },
      cnpj: { type: DataTypes.STRING(14), allowNull: true }, // só dígitos
      description: { type: DataTypes.TEXT, allowNull: true },
      website: { type: DataTypes.STRING(300), allowNull: true },
      location: { type: DataTypes.STRING(120), allowNull: true }, // ex.: "Pavilhão A, estande 12"
      logoUrl: { type: DataTypes.STRING(500), allowNull: true },
      tier: { type: DataTypes.STRING(20), allowNull: true }, // master | jornada | encontro
      status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending', validate: { isIn: [COMPANY_STATUS] } },
      contactName: { type: DataTypes.STRING(200), allowNull: true },
      contactEmail: { type: DataTypes.STRING(254), allowNull: true },
      contactPhone: { type: DataTypes.STRING(40), allowNull: true },
      reviewNote: { type: DataTypes.TEXT, allowNull: true },
      reviewedAt: { type: DataTypes.DATE, allowNull: true },
      // Integração com o fair-monitor: slug e token do estande correspondente.
      fairMonitorSlug: { type: DataTypes.STRING(80), allowNull: true, unique: true },
      fairMonitorToken: { type: DataTypes.STRING(64), allowNull: true },
    },
    opts('companies', { indexes: [{ fields: ['status'] }, { fields: ['cnpj'] }] })
  );

  const Account = sequelize.define(
    'Account',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      role: { type: DataTypes.STRING(12), allowNull: false, validate: { isIn: [ROLES] } },
      email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(200), allowNull: true },
      passwordHash: { type: DataTypes.STRING(200), allowNull: false },
      status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active', validate: { isIn: [ACCOUNT_STATUS] } },
    },
    opts('accounts')
  );

  // Sessão = token opaco no app; aqui só o SHA-256 dele (um banco vazado não
  // entrega sessões utilizáveis). Mesmo desenho do fair-monitor.
  const Session = sequelize.define(
    'Session',
    {
      id: { type: DataTypes.STRING(64), primaryKey: true },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
    },
    opts('sessions', { indexes: [{ fields: ['expires_at'] }] })
  );

  // ── QR Code ─────────────────────────────────────────────────────────────
  // O QR mostra "UBN1.<HMAC(QR_SECRET, participante|nonce)>". O banco guarda o
  // nonce aleatório e o HMAC do conteúdo (para a busca na leitura). Sem o
  // segredo do servidor, nem quem tem o banco consegue fabricar um QR válido.
  const QrCode = sequelize.define(
    'QrCode',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      nonce: { type: DataTypes.STRING(32), allowNull: false },
      tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      revokedAt: { type: DataTypes.DATE, allowNull: true },
    },
    opts('qr_codes')
  );

  // ── Evento ──────────────────────────────────────────────────────────────
  const EventDay = sequelize.define(
    'EventDay',
    {
      day: { type: DataTypes.STRING(10), primaryKey: true }, // YYYY-MM-DD local
      label: { type: DataTypes.STRING(80), allowNull: true },
    },
    opts('event_days', { timestamps: false })
  );

  // Entrada no evento: uma por participante por dia.
  const Checkin = sequelize.define(
    'Checkin',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      day: { type: DataTypes.STRING(10), allowNull: false },
      checkedInAt: { type: DataTypes.DATE, allowNull: false },
      gate: { type: DataTypes.STRING(60), allowNull: true },
      clientKey: { type: DataTypes.STRING(80), allowNull: false, unique: true },
    },
    opts('checkins', {
      indexes: [{ unique: true, fields: ['participant_id', 'day'] }, { fields: ['day'] }],
    })
  );

  // Lista de interesse: a empresa leu o QR da pessoa no estande.
  const Interest = sequelize.define(
    'Interest',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      day: { type: DataTypes.STRING(10), allowNull: false },
      capturedAt: { type: DataTypes.DATE, allowNull: false },
      note: { type: DataTypes.TEXT, allowNull: true },
      rating: { type: DataTypes.INTEGER, allowNull: true, validate: { min: 1, max: 5 } },
      clientKey: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      // Encaminhamento ao fair-monitor: pending | sent | failed | skipped
      fmStatus: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'skipped' },
      fmError: { type: DataTypes.STRING(300), allowNull: true },
    },
    opts('interests', {
      indexes: [{ unique: true, fields: ['company_id', 'participant_id'] }, { fields: ['day'] }],
    })
  );

  // ── Relações ────────────────────────────────────────────────────────────
  Account.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: true }, onDelete: 'SET NULL' });
  Participant.hasOne(Account, { foreignKey: 'participantId' });
  Account.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: true }, onDelete: 'SET NULL' });
  Company.hasMany(Account, { foreignKey: 'companyId' });
  Company.belongsTo(Account, { as: 'reviewedBy', foreignKey: { name: 'reviewedById', allowNull: true }, onDelete: 'SET NULL', constraints: false });

  Session.belongsTo(Account, { foreignKey: { name: 'accountId', allowNull: false }, onDelete: 'CASCADE' });
  QrCode.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: false }, onDelete: 'CASCADE' });
  Participant.hasMany(QrCode, { foreignKey: 'participantId' });

  Checkin.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: false }, onDelete: 'CASCADE' });
  Participant.hasMany(Checkin, { foreignKey: 'participantId' });
  Checkin.belongsTo(Account, { as: 'scannedBy', foreignKey: { name: 'scannedById', allowNull: true }, onDelete: 'SET NULL' });

  Interest.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: false }, onDelete: 'CASCADE' });
  Company.hasMany(Interest, { foreignKey: 'companyId' });
  Interest.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: false }, onDelete: 'CASCADE' });
  Participant.hasMany(Interest, { foreignKey: 'participantId' });
  Interest.belongsTo(Account, { as: 'scannedBy', foreignKey: { name: 'scannedById', allowNull: true }, onDelete: 'SET NULL' });

  return { Participant, Company, Account, Session, QrCode, EventDay, Checkin, Interest };
}

module.exports = { defineModels, ROLES, ACCOUNT_STATUS, COMPANY_STATUS };
