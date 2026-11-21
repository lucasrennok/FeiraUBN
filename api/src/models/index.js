// Modelos do ORM (Sequelize). Só tipos portáveis: o mesmo schema é criado em
// SQLite e em PostgreSQL. Datas de evento ("dia da feira") são guardadas como
// texto YYYY-MM-DD já no fuso de São Paulo, para o GROUP BY ser igual nos dois.
const { DataTypes } = require('sequelize');

const ROLES = ['staff', 'company', 'participant'];
// Contas de empresa: a conta principal (owner) cadastra os funcionários (member).
const COMPANY_ROLES = ['owner', 'member'];
const ACCOUNT_STATUS = ['active', 'pending', 'disabled'];
const COMPANY_STATUS = ['pending', 'approved', 'rejected'];
const MISSION_TYPES = ['stands_visited', 'specific_stands', 'checkin_days'];
// Autodeclaração no padrão do IBGE, com a opção de não informar.
const ETHNICITIES = ['branca', 'preta', 'parda', 'amarela', 'indigena', 'nao_informar'];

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
      // HMAC do CPF: busca e conferência da posse da inscrição.
      cpfHash: { type: DataTypes.STRING(64), allowNull: true },
      // CPF cifrado (AES-256-GCM), para o mailing. Nunca sai sem decifrar no servidor.
      cpfEnc: { type: DataTypes.TEXT, allowNull: true },
      // Quando o QR Code foi enviado por e-mail (uma vez só, após o 1º aceite do termo).
      qrEmailedAt: { type: DataTypes.DATE, allowNull: true },
      // Etnia/raça (autodeclaração, categorias do IBGE). Dado pessoal sensível
      // (LGPD, art. 11): coletado com consentimento específico do termo.
      ethnicity: { type: DataTypes.STRING(20), allowNull: true, validate: { isIn: [ETHNICITIES] } },
      // Legado (termo v1/v2, quando o compartilhamento era opcional). Desde o
      // termo v3 o compartilhamento com as empresas é condição do evento e este
      // campo não é mais usado para decidir nada.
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
      // Posição do estande no mapa do evento, em fração da imagem (0 a 1).
      mapX: { type: DataTypes.FLOAT, allowNull: true, validate: { min: 0, max: 1 } },
      mapY: { type: DataTypes.FLOAT, allowNull: true, validate: { min: 0, max: 1 } },
      // Permissão dada pelo staff para exportar o mailing completo do evento
      // (todos os participantes que autorizaram o compartilhamento). Começa sem.
      mailingAccess: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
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
      // Login alternativo ao e-mail (funcionários de empresa). Único quando existe.
      username: { type: DataTypes.STRING(40), allowNull: true },
      jobTitle: { type: DataTypes.STRING(120), allowNull: true }, // cargo
      companyRole: { type: DataTypes.STRING(10), allowNull: true, validate: { isIn: [COMPANY_ROLES] } },
      // Termo de aceite: versão aceita e quando. Versão diferente da atual = pede de novo.
      termsVersion: { type: DataTypes.STRING(20), allowNull: true },
      termsAcceptedAt: { type: DataTypes.DATE, allowNull: true },
    },
    opts('accounts', { indexes: [{ name: 'accounts_username_unique', unique: true, fields: ['username'] }] })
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

  // ── Configurações do evento (chave/valor), ex.: imagem do mapa ──────────
  const Setting = sequelize.define(
    'Setting',
    {
      key: { type: DataTypes.STRING(60), primaryKey: true },
      value: { type: DataTypes.TEXT, allowNull: true },
    },
    opts('settings')
  );

  // ── Termo de aceite: prova de cada aceite (LGPD, art. 8º §2º) ───────────
  const TermsAcceptance = sequelize.define(
    'TermsAcceptance',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      version: { type: DataTypes.STRING(20), allowNull: false },
      acceptedAt: { type: DataTypes.DATE, allowNull: false },
      context: { type: DataTypes.STRING(20), allowNull: false }, // register | login | member
    },
    opts('terms_acceptances', { indexes: [{ fields: ['account_id'] }] })
  );

  // ── Mapa: anotações do participante sobre cada estande ──────────────────
  const StandNote = sequelize.define(
    'StandNote',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      note: { type: DataTypes.TEXT, allowNull: true },
      visited: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // legado: a visita agora vem só da leitura do QR
      wantToVisit: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    opts('stand_notes', { indexes: [{ unique: true, fields: ['participant_id', 'company_id'] }] })
  );

  // ── Gamificação: missões cadastradas pelo staff ─────────────────────────
  // stands_visited  → ler o QR em `target` estandes diferentes
  // specific_stands → passar em todos os estandes de `companyIds`
  // checkin_days    → entrar no evento em `target` dias diferentes
  const Mission = sequelize.define(
    'Mission',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      title: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      type: { type: DataTypes.STRING(20), allowNull: false, validate: { isIn: [MISSION_TYPES] } },
      target: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      // Lista de ids (JSON em texto, portável entre SQLite e PostgreSQL).
      companyIds: { type: DataTypes.TEXT, allowNull: true },
      reward: { type: DataTypes.STRING(200), allowNull: true }, // prêmio
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    opts('missions')
  );

  // Entrega do prêmio de uma missão (uma por pessoa por missão).
  const MissionRedemption = sequelize.define(
    'MissionRedemption',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      redeemedAt: { type: DataTypes.DATE, allowNull: false },
    },
    opts('mission_redemptions', { indexes: [{ unique: true, fields: ['mission_id', 'participant_id'] }] })
  );

  // ── Sorteios das empresas entre os visitantes do estande ────────────────
  const Raffle = sequelize.define(
    'Raffle',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      title: { type: DataTypes.STRING(120), allowNull: false },
      prize: { type: DataTypes.STRING(200), allowNull: true },
      requested: { type: DataTypes.INTEGER, allowNull: false },
      eligibleCount: { type: DataTypes.INTEGER, allowNull: false },
      drawnAt: { type: DataTypes.DATE, allowNull: false },
    },
    opts('raffles', { indexes: [{ fields: ['company_id'] }] })
  );

  // Ganhador: único por empresa — quem já foi premiado não entra de novo.
  const RaffleWinner = sequelize.define(
    'RaffleWinner',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    },
    opts('raffle_winners', { indexes: [{ unique: true, fields: ['company_id', 'participant_id'] }, { fields: ['raffle_id'] }] })
  );

  // ── Registro das exportações (quem exportou o quê e quando; nunca a senha) ─
  const ExportLog = sequelize.define(
    'ExportLog',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      dataset: { type: DataTypes.STRING(20), allowNull: false },
      format: { type: DataTypes.STRING(6), allowNull: false },
      rows: { type: DataTypes.INTEGER, allowNull: false },
    },
    opts('export_logs')
  );

  // ── Relações ────────────────────────────────────────────────────────────
  Account.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: true }, onDelete: 'SET NULL' });
  Participant.hasOne(Account, { foreignKey: 'participantId' });
  Account.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: true }, onDelete: 'SET NULL' });
  Company.hasMany(Account, { foreignKey: 'companyId' });
  Company.belongsTo(Account, {
    as: 'reviewedBy',
    foreignKey: { name: 'reviewedById', allowNull: true },
    onDelete: 'SET NULL',
    constraints: false,
  });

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

  TermsAcceptance.belongsTo(Account, { foreignKey: { name: 'accountId', allowNull: false }, onDelete: 'CASCADE' });

  StandNote.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: false }, onDelete: 'CASCADE' });
  StandNote.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: false }, onDelete: 'CASCADE' });

  MissionRedemption.belongsTo(Mission, { foreignKey: { name: 'missionId', allowNull: false }, onDelete: 'CASCADE' });
  Mission.hasMany(MissionRedemption, { foreignKey: 'missionId' });
  MissionRedemption.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: false }, onDelete: 'CASCADE' });
  MissionRedemption.belongsTo(Account, { as: 'redeemedBy', foreignKey: { name: 'redeemedById', allowNull: true }, onDelete: 'SET NULL' });

  Raffle.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: false }, onDelete: 'CASCADE' });
  Raffle.belongsTo(Account, { as: 'drawnBy', foreignKey: { name: 'drawnById', allowNull: true }, onDelete: 'SET NULL' });
  Raffle.hasMany(RaffleWinner, { foreignKey: 'raffleId' });
  RaffleWinner.belongsTo(Raffle, { foreignKey: { name: 'raffleId', allowNull: false }, onDelete: 'CASCADE' });
  RaffleWinner.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: false }, onDelete: 'CASCADE' });
  RaffleWinner.belongsTo(Participant, { foreignKey: { name: 'participantId', allowNull: false }, onDelete: 'CASCADE' });

  ExportLog.belongsTo(Account, { foreignKey: { name: 'accountId', allowNull: true }, onDelete: 'SET NULL' });
  ExportLog.belongsTo(Company, { foreignKey: { name: 'companyId', allowNull: true }, onDelete: 'SET NULL' });

  return {
    Participant,
    Company,
    Account,
    Session,
    QrCode,
    EventDay,
    Checkin,
    Interest,
    Setting,
    TermsAcceptance,
    StandNote,
    Mission,
    MissionRedemption,
    Raffle,
    RaffleWinner,
    ExportLog,
  };
}

module.exports = { defineModels, ROLES, ACCOUNT_STATUS, COMPANY_STATUS, COMPANY_ROLES, MISSION_TYPES, ETHNICITIES };
