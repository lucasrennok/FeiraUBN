// Emite, devolve, revoga e resolve QR Codes de participantes.
const { newQrNonce, deriveQrPayload, parseQrPayload, qrLookupHash } = require('../security/crypto');
const { HttpError } = require('../middleware/http');

function qrService({ models, config }) {
  const { QrCode, Participant } = models;
  const secret = config.qrSecret;

  async function issue(participantId, { transaction } = {}) {
    const nonce = newQrNonce();
    const payload = deriveQrPayload(secret, participantId, nonce);
    await QrCode.create({ participantId, nonce, tokenHash: qrLookupHash(secret, payload) }, { transaction });
    return payload;
  }

  /** O QR ativo da pessoa (cria um na primeira vez). */
  async function current(participantId) {
    const row = await QrCode.findOne({
      where: { participantId, revokedAt: null },
      order: [['id', 'DESC']],
    });
    if (!row) return issue(participantId);
    return deriveQrPayload(secret, participantId, row.nonce);
  }

  /** Invalida os QR anteriores e emite um novo (celular perdido, print vazado). */
  async function rotate(participantId) {
    await QrCode.update({ revokedAt: new Date() }, { where: { participantId, revokedAt: null } });
    return issue(participantId);
  }

  /**
   * Conteúdo lido pela câmera → participante. Qualquer falha (formato errado,
   * QR revogado, inexistente) responde igual, para não servir de oráculo.
   */
  async function resolve(raw) {
    const payload = parseQrPayload(raw);
    if (!payload) throw new HttpError(404, 'qr_invalid', 'QR Code inválido ou não pertence ao evento');
    const row = await QrCode.findOne({
      where: { tokenHash: qrLookupHash(secret, payload), revokedAt: null },
      include: [Participant],
    });
    if (!row || !row.Participant) throw new HttpError(404, 'qr_invalid', 'QR Code inválido ou não pertence ao evento');
    return row.Participant;
  }

  return { issue, current, rotate, resolve };
}

module.exports = { qrService };
