// QR Code de entrada em arquivo (PNG e PDF) e por e-mail (uma vez só).
//
// O conteúdo é o mesmo QR que o app mostra (qr.current). Se a pessoa gerar um
// QR novo no app, o arquivo/e-mail antigo para de valer na portaria.
const QRCode = require('qrcode');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const EVENT_NAME = 'Feira UBN';

const INSTRUCTIONS = [
  'Apresente este QR Code na entrada do evento e nos estandes das empresas.',
  'Ele é pessoal: não compartilhe nem publique em redes sociais.',
  'Se ele vazar ou você perder o celular, gere um novo no app (aba QR Code > Gerar novo QR Code).',
  'O QR anterior deixa de valer na hora.',
];

// As fontes padrão do PDF só têm o alfabeto latino (WinAnsi). Qualquer outro
// caractere (emoji, outros alfabetos) vira "?" em vez de quebrar a geração.
function pdfSafe(s) {
  return String(s || '')
    .normalize('NFC')
    .replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/gu, '?');
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function slug(s) {
  return (
    String(s || 'participante')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'participante'
  );
}

function qrDeliveryService({ models, qr, mailer }) {
  const { Participant, Account } = models;

  async function png(payload) {
    return QRCode.toBuffer(payload, { type: 'png', errorCorrectionLevel: 'M', margin: 2, width: 720 });
  }

  async function pdf(payload, participant) {
    const doc = await PDFDocument.create();
    doc.setTitle(`QR Code de entrada - ${EVENT_NAME}`);
    doc.setAuthor(EVENT_NAME);
    const page = doc.addPage([595.28, 841.89]); // A4
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const { width, height } = page.getSize();
    const center = (text, font, size, y, color = rgb(0.1, 0.1, 0.1)) => {
      const t = pdfSafe(text);
      page.drawText(t, { x: (width - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
    };

    center(EVENT_NAME, bold, 26, height - 90, rgb(0.08, 0.27, 0.55));
    center('QR Code de entrada', regular, 16, height - 118);
    center(participant.name, bold, 20, height - 170);
    if (participant.badgeId) center(`Inscrição nº ${participant.badgeId}`, regular, 13, height - 192);

    const image = await doc.embedPng(await png(payload));
    const size = 340;
    page.drawImage(image, { x: (width - size) / 2, y: height - 220 - size, width: size, height: size });

    let y = height - 220 - size - 40;
    for (const line of INSTRUCTIONS) {
      center(line, regular, 11, y, rgb(0.25, 0.25, 0.25));
      y -= 18;
    }
    return Buffer.from(await doc.save());
  }

  /** Arquivo do QR atual da pessoa. `format`: png | pdf. */
  async function file(participantId, format) {
    const participant = await Participant.findByPk(participantId);
    const payload = await qr.current(participantId);
    const base = `qr-ubn-${slug(participant.name)}`;
    if (format === 'pdf') {
      return { fileName: `${base}.pdf`, mimeType: 'application/pdf', buffer: await pdf(payload, participant) };
    }
    return { fileName: `${base}.png`, mimeType: 'image/png', buffer: await png(payload) };
  }

  /** Manda o QR atual para o e-mail da conta: imagem no corpo + PNG e PDF anexos. */
  async function email(participantId) {
    const participant = await Participant.findByPk(participantId, { include: [Account] });
    const to = (participant.Account && participant.Account.email) || participant.email;
    if (!to) return { skipped: true };
    const payload = await qr.current(participantId);
    const [image, document] = await Promise.all([png(payload), pdf(payload, participant)]);
    const base = `qr-ubn-${slug(participant.name)}`;
    const first = String(participant.name || '').split(/\s+/)[0];
    const badge = participant.badgeId ? `Inscrição nº ${participant.badgeId}` : '';

    const badgeHtml = badge ? '<br>' + escapeHtml(badge) : '';
    const itemsHtml = INSTRUCTIONS.map((l) => '<li>' + escapeHtml(l) + '</li>').join('');

    await mailer.send({
      to,
      subject: `Seu QR Code de entrada - ${EVENT_NAME}`,
      text: [
        `Olá, ${first}!`,
        '',
        `Este é o seu QR Code de entrada da ${EVENT_NAME}. Ele está anexado como imagem (PNG) e em PDF.`,
        badge,
        '',
        ...INSTRUCTIONS,
        '',
        'Você também encontra o QR no app, na aba "QR Code".',
      ]
        .filter((l, i, a) => l !== '' || a[i - 1] !== '')
        .join('\n'),
      // Todo valor vindo do usuário passa por escapeHtml (nome, inscrição); o
      // resto são constantes do código.
      // nosemgrep: javascript.lang.security.html-in-template-string
      html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;max-width:520px;margin:auto">
  <h2 style="color:#14458c;margin-bottom:4px">${EVENT_NAME}</h2>
  <p>Olá, <strong>${escapeHtml(first)}</strong>!</p>
  <p>Este é o seu QR Code de entrada. Ele também vai anexado como imagem (PNG) e em PDF.</p>
  <p style="text-align:center"><img src="cid:qr-entrada" alt="QR Code de entrada" width="280" height="280" style="width:280px;height:280px"></p>
  <p style="text-align:center;margin-top:0"><strong>${escapeHtml(participant.name)}</strong>${badgeHtml}</p>
  <ul style="color:#444;font-size:14px">${itemsHtml}</ul>
  <p style="color:#666;font-size:13px">Você também encontra o QR no app, na aba "QR Code".</p>
</div>`,
      attachments: [
        { filename: `${base}.png`, content: image, contentType: 'image/png', cid: 'qr-entrada' },
        { filename: `${base}.pdf`, content: document, contentType: 'application/pdf' },
      ],
    });
    return { to };
  }

  /**
   * O ÚNICO envio automático: depois do primeiro aceite do Termo de Aceite (no
   * cadastro ou no primeiro login). Marca `qrEmailedAt` antes de enviar, num
   * UPDATE condicional, então duas chamadas ao mesmo tempo não mandam dois
   * e-mails. Se o envio falhar, desmarca para tentar no próximo aceite.
   * Devolve true se o envio foi disparado.
   */
  async function sendOnce(participantId) {
    if (!mailer.enabled) return false;
    const [claimed] = await Participant.update({ qrEmailedAt: new Date() }, { where: { id: participantId, qrEmailedAt: null } });
    if (claimed !== 1) return false;
    mailer.background(async () => {
      try {
        await email(participantId);
      } catch (err) {
        await Participant.update({ qrEmailedAt: null }, { where: { id: participantId } });
        throw err;
      }
    }, 'QR por e-mail');
    return true;
  }

  return { file, email, sendOnce, png, pdf };
}

module.exports = { qrDeliveryService, pdfSafe, escapeHtml, EVENT_NAME };
