// Exportação de participantes e interessados em CSV ou Excel, sempre com senha.
//
//   - Excel (.xlsx): o próprio arquivo é criptografado (padrão do Office,
//     AES); abre no Excel/LibreOffice pedindo a senha.
//   - CSV: CSV não aceita senha, então vai dentro de um .zip criptografado com
//     AES-256 (abre com 7-Zip, WinRAR, PeaZip ou Keka; o descompactador
//     nativo do Windows não suporta AES).
//
// A senha é gerada aqui, aleatória, a cada download, e volta UMA vez na resposta
// para o app mostrar. Não é gravada em lugar nenhum. O que fica registrado é só
// quem exportou, o quê, quando e quantas linhas (export_logs).
//
// Colunas: só identificação e contato permitidos pelo Termo de Aceite. Nunca
// senha, hash de CPF, tokens ou dados internos.
const XlsxPopulate = require('xlsx-populate');
const { ZipWriter, Uint8ArrayWriter, TextReader, configure } = require('@zip.js/zip.js');
const { generateExportPassword, decryptPii, formatCpf } = require('../security/crypto');
const { TERMS_VERSION } = require('../legal/terms');

const ETHNICITY_LABELS = {
  branca: 'Branca',
  preta: 'Preta',
  parda: 'Parda',
  amarela: 'Amarela',
  indigena: 'Indígena',
  nao_informar: 'Prefiro não informar',
};
const { participantForCompany } = require('./scans');

configure({ useWebWorkers: false });

const FORMATS = ['xlsx', 'csv'];

function csvCell(v) {
  const s = v == null ? '' : String(v);
  // Neutraliza fórmulas (=, +, -, @) ao abrir no Excel: CSV injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c.key])).join(','));
  // BOM: faz o Excel abrir o CSV como UTF-8 (acentos corretos).
  return `\uFEFF${lines.join('\n')}\n`;
}

async function toXlsx(columns, rows, sheetName, password) {
  const wb = await XlsxPopulate.fromBlankAsync();
  const sheet = wb.sheet(0).name(sheetName.slice(0, 31));
  columns.forEach((c, i) => {
    sheet
      .cell(1, i + 1)
      .value(c.label)
      .style({ bold: true, fill: 'E3EAF6' });
    sheet.column(i + 1).width(c.width || 20);
  });
  rows.forEach((r, ri) => {
    columns.forEach((c, ci) => {
      const v = r[c.key];
      // Tudo como texto ou número: o valor nunca vira fórmula.
      let cell;
      if (typeof v === 'number') cell = v;
      else if (v != null) cell = String(v);
      sheet.cell(ri + 2, ci + 1).value(cell);
    });
  });
  sheet.freezePanes(0, 1);
  return wb.outputAsync({ password });
}

async function toEncryptedZip(fileName, text, password) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { password, encryptionStrength: 3 }); // 3 = AES-256
  await writer.add(fileName, new TextReader(text));
  return Buffer.from(await writer.close());
}

function stamp(date = new Date(), timeZone = 'America/Sao_Paulo') {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

function exportService({ models, config }) {
  const { Interest, Participant, Company, Account, Checkin, RaffleWinner, ExportLog } = models;
  const tz = config.timeZone;
  const fmt = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' });
  const when = (d) => (d ? fmt.format(new Date(d)) : '');
  const yesNo = (b) => (b ? 'sim' : 'não');

  // ── Conjuntos de dados ────────────────────────────────────────────────────

  /** Interessados de uma empresa (contato completo: condição do Termo de Aceite). */
  async function companyInterests(companyId) {
    const [rows, winners] = await Promise.all([
      Interest.findAll({
        where: { companyId },
        include: [Participant, { model: Account, as: 'scannedBy', attributes: ['name', 'email'] }],
        order: [['capturedAt', 'ASC']],
      }),
      RaffleWinner.findAll({ where: { companyId }, attributes: ['participantId'], raw: true }),
    ]);
    const awarded = new Set(winners.map((w) => w.participantId));
    const columns = [
      { key: 'participantId', label: 'ID do participante', width: 12 },
      { key: 'name', label: 'Nome', width: 30 },
      { key: 'email', label: 'E-mail', width: 30 },
      { key: 'capturedAt', label: 'Horário de registro no estande', width: 20 },
      { key: 'university', label: 'Universidade', width: 24 },
      { key: 'course', label: 'Curso', width: 26 },
      { key: 'phone', label: 'Telefone', width: 18 },
      { key: 'linkedin', label: 'LinkedIn', width: 36 },
      { key: 'rating', label: 'Nota (1-5)', width: 10 },
      { key: 'note', label: 'Anotação', width: 40 },
      { key: 'awarded', label: 'Premiado em sorteio', width: 12 },
      { key: 'scannedBy', label: 'Lido por', width: 22 },
    ];
    const data = rows.map((i) => {
      const p = participantForCompany(i.Participant);
      return {
        participantId: p.id,
        capturedAt: when(i.capturedAt),
        name: p.name,
        university: p.university,
        course: p.course,
        email: p.email,
        phone: p.phone,
        linkedin: p.linkedinUrl,
        rating: i.rating,
        note: i.note,
        awarded: yesNo(awarded.has(p.id)),
        scannedBy: i.scannedBy ? i.scannedBy.name || i.scannedBy.email : '',
      };
    });
    return { columns, rows: data, base: 'interessados', sheet: 'Interessados' };
  }

  /**
   * Mailing completo do evento: nome, etnia, curso, e-mail, CPF e telefone,
   * mais universidade, LinkedIn e participação. Nunca credenciais.
   * `onlyAccepted`: só quem aceitou o Termo de Aceite atual (que prevê o
   * compartilhamento com as empresas). Usado quando quem exporta é uma empresa
   * com permissão de mailing; inscritos do Sympla que nunca entraram no app
   * não aceitaram o termo e ficam de fora.
   */
  async function allParticipants({ onlyAccepted = false } = {}) {
    const [allPeople, accounts, checkins, interests] = await Promise.all([
      Participant.findAll({ order: [['name', 'ASC']] }),
      Account.findAll({ where: { role: 'participant' }, attributes: ['participantId', 'termsVersion'], raw: true }),
      Checkin.findAll({ attributes: ['participantId', 'day'], raw: true }),
      Interest.findAll({ attributes: ['participantId'], raw: true }),
    ]);
    const hasApp = new Set(accounts.map((a) => a.participantId));
    const accepted = new Set(accounts.filter((a) => a.termsVersion === TERMS_VERSION).map((a) => a.participantId));
    const people = onlyAccepted ? allPeople.filter((p) => accepted.has(p.id)) : allPeople;
    const days = new Map();
    checkins.forEach((c) => days.set(c.participantId, (days.get(c.participantId) || 0) + 1));
    const stands = new Map();
    interests.forEach((i) => stands.set(i.participantId, (stands.get(i.participantId) || 0) + 1));
    const columns = [
      { key: 'id', label: 'ID do participante', width: 12 },
      { key: 'badgeId', label: 'Inscrição', width: 10 },
      { key: 'name', label: 'Nome', width: 30 },
      { key: 'ethnicity', label: 'Etnia', width: 16 },
      { key: 'course', label: 'Curso', width: 26 },
      { key: 'email', label: 'E-mail', width: 30 },
      { key: 'cpf', label: 'CPF', width: 16 },
      { key: 'phone', label: 'Telefone', width: 18 },
      { key: 'university', label: 'Universidade', width: 24 },
      { key: 'linkedin', label: 'LinkedIn', width: 36 },
      { key: 'hasApp', label: 'Conta no app', width: 10 },
      { key: 'terms', label: 'Aceitou o termo atual', width: 12 },
      { key: 'registeredAt', label: 'Cadastro em', width: 18 },
      { key: 'daysPresent', label: 'Dias presentes', width: 10 },
      { key: 'standsVisited', label: 'Estandes visitados', width: 10 },
    ];
    const data = people.map((p) => ({
      id: p.id,
      badgeId: p.badgeId,
      name: p.name,
      ethnicity: p.ethnicity ? ETHNICITY_LABELS[p.ethnicity] : '',
      course: p.course,
      email: p.email,
      cpf: formatCpf(decryptPii(config.piiSecret, p.cpfEnc)) || '',
      phone: p.phone,
      university: p.university,
      registeredAt: when(p.createdAt),
      linkedin: p.linkedinUrl || p.rosterLinkedinUrl,
      hasApp: yesNo(hasApp.has(p.id)),
      terms: yesNo(accepted.has(p.id)),
      daysPresent: days.get(p.id) || 0,
      standsVisited: stands.get(p.id) || 0,
    }));
    return { columns, rows: data, base: 'participantes', sheet: 'Participantes' };
  }

  /** Todas as leituras nos estandes, com a empresa (organização do evento). */
  async function allInterests() {
    const rows = await Interest.findAll({
      include: [Participant, { model: Company, attributes: ['name'] }],
      order: [['capturedAt', 'ASC']],
    });
    const columns = [
      { key: 'capturedAt', label: 'Data e hora', width: 18 },
      { key: 'company', label: 'Empresa', width: 26 },
      { key: 'badgeId', label: 'Inscrição', width: 10 },
      { key: 'name', label: 'Nome', width: 30 },
      { key: 'email', label: 'E-mail', width: 30 },
      { key: 'phone', label: 'Telefone', width: 18 },
      { key: 'university', label: 'Universidade', width: 24 },
      { key: 'course', label: 'Curso', width: 26 },
    ];
    const data = rows.map((i) => ({
      capturedAt: when(i.capturedAt),
      company: i.Company ? i.Company.name : '',
      badgeId: i.Participant.badgeId,
      name: i.Participant.name,
      email: i.Participant.email,
      phone: i.Participant.phone,
      university: i.Participant.university,
      course: i.Participant.course,
    }));
    return { columns, rows: data, base: 'interesses-por-empresa', sheet: 'Interesses' };
  }

  // ── Arquivo protegido ─────────────────────────────────────────────────────

  async function build(dataset, format) {
    const password = generateExportPassword(16);
    const name = `${dataset.base}-${stamp(new Date(), tz)}`;
    let buffer;
    let fileName;
    let mimeType;
    if (format === 'xlsx') {
      buffer = await toXlsx(dataset.columns, dataset.rows, dataset.sheet, password);
      fileName = `${name}.xlsx`;
      mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    } else {
      buffer = await toEncryptedZip(`${name}.csv`, toCsv(dataset.columns, dataset.rows), password);
      fileName = `${name}.csv.zip`;
      mimeType = 'application/zip';
    }
    return { buffer, fileName, mimeType, password, rows: dataset.rows.length };
  }

  /**
   * Gera o arquivo e registra a exportação (sem a senha).
   * @param {'company-interests'|'participants'|'interests'} kind
   */
  async function run({ kind, format, account, companyId }) {
    let dataset;
    if (kind === 'company-interests') dataset = await companyInterests(companyId);
    else if (kind === 'participants') dataset = await allParticipants();
    // Empresa com permissão de mailing: quem aceitou o termo atual.
    else if (kind === 'company-mailing') dataset = await allParticipants({ onlyAccepted: true });
    else dataset = await allInterests();
    const out = await build(dataset, format);
    await ExportLog.create({ dataset: kind, format, rows: out.rows, accountId: account.id, companyId: companyId || null });
    return out;
  }

  return { run, companyInterests, allParticipants, allInterests, build };
}

module.exports = { exportService, csvCell, toCsv, FORMATS, ETHNICITY_LABELS };
