// Testes de propriedade (fuzzing): em vez de poucos exemplos escritos à mão,
// o fast-check gera milhares de entradas aleatórias (inclusive as "maldosas":
// textos enormes, unicode, caracteres de controle) e confere regras que
// precisam valer para QUALQUER entrada. Se achar um contraexemplo, ele reduz
// ao menor caso que quebra e mostra no erro.
const test = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const {
  cpfValid,
  formatCpf,
  cpfDigits,
  encryptPii,
  decryptPii,
  parseQrPayload,
  deriveQrPayload,
  newQrNonce,
  safeEqualHex,
} = require('../src/security/crypto');
const { cnpjValid, linkedinUrl, email } = require('../src/routes/validators');
const { csvCell, toCsv } = require('../src/services/exports');
const { pdfSafe, escapeHtml } = require('../src/services/qrDelivery');

const RUNS = Number(process.env.FC_RUNS) || 500;
const SECRET = 'prop-test-secret-0123456789abcdef0123456789';

/** CPF com dígitos verificadores corretos a partir de 9 dígitos. */
function buildCpf(nine) {
  const d = [...nine];
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((acc, x, i) => acc + x * (len + 1 - i), 0);
    d.push(((sum * 10) % 11) % 10);
  }
  return d.join('');
}
const nineDigits = fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 9, maxLength: 9 }).filter((d) => !d.every((x) => x === d[0]));

test('CPF: todo CPF montado com os dígitos certos é aceito, com ou sem máscara', () => {
  fc.assert(
    fc.property(nineDigits, (nine) => {
      const cpf = buildCpf(nine);
      return cpfValid(cpf) && cpfValid(formatCpf(cpf)) && cpfDigits(formatCpf(cpf)) === cpf;
    }),
    { numRuns: RUNS }
  );
});

test('CPF: trocar qualquer dígito verificador invalida', () => {
  fc.assert(
    fc.property(nineDigits, fc.integer({ min: 9, max: 10 }), fc.integer({ min: 1, max: 9 }), (nine, pos, delta) => {
      const d = buildCpf(nine).split('').map(Number);
      d[pos] = (d[pos] + delta) % 10;
      return !cpfValid(d.join(''));
    }),
    { numRuns: RUNS }
  );
});

test('CPF e CNPJ: entrada qualquer nunca derruba o validador', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 200 }), (s) => {
      assert.equal(typeof cpfValid(s), 'boolean');
      assert.equal(typeof cnpjValid(s), 'boolean');
    }),
    { numRuns: RUNS }
  );
});

test('dado pessoal cifrado: volta igual e qualquer alteração é detectada', () => {
  fc.assert(
    // Texto vazio vira null de propósito (nada a guardar); o resto tem que voltar igual.
    fc.property(fc.string({ minLength: 1, maxLength: 300 }), fc.nat(), (plain, flip) => {
      const token = encryptPii(SECRET, plain);
      assert.equal(decryptPii(SECRET, token), plain);
      assert.equal(decryptPii('outro-segredo-0123456789abcdef0123456789', token), null);
      // Inverte um bit de um byte qualquer (IV, tag ou conteúdo): o GCM tem que recusar.
      const raw = Buffer.from(token.slice(3), 'base64url');
      raw[flip % raw.length] ^= 1 << (flip % 8);
      assert.equal(decryptPii(SECRET, `v1.${raw.toString('base64url')}`), null);
    }),
    { numRuns: Math.min(RUNS, 300) }
  );
});

test('QR: só o formato UBN1.<43> passa, e lixo nunca derruba o parser', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 500 }), (s) => {
      const r = parseQrPayload(s);
      return r === null || /^UBN1\.[A-Za-z0-9_-]{43}$/.test(r);
    }),
    { numRuns: RUNS }
  );
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 1e9 }), (id) => parseQrPayload(deriveQrPayload(SECRET, id, newQrNonce())) !== null),
    { numRuns: 200 }
  );
});

test('comparação de hashes: aceita qualquer entrada sem lançar erro', () => {
  fc.assert(
    fc.property(fc.string(), fc.string(), (a, b) => {
      assert.equal(typeof safeEqualHex(a, b), 'boolean');
    }),
    { numRuns: RUNS }
  );
  // E continua correta para hashes de verdade.
  fc.assert(
    fc.property(fc.uint8Array({ minLength: 1, maxLength: 64 }), (bytes) => {
      const hex = Buffer.from(bytes).toString('hex');
      return safeEqualHex(hex, hex) && safeEqualHex(hex, hex.toUpperCase());
    }),
    { numRuns: RUNS }
  );
});

test('CSV: nenhuma célula vira fórmula no Excel (CSV injection)', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 200 }), (s) => {
      let cell = csvCell(s);
      if (cell.startsWith('"')) cell = cell.slice(1);
      return !/^[=+\-@\t\r]/.test(cell);
    }),
    { numRuns: RUNS }
  );
});

test('CSV: cada linha tem o mesmo número de colunas, com vírgula, aspas e quebra de linha no meio', () => {
  const cols = [
    { key: 'a', label: 'A' },
    { key: 'b', label: 'B' },
  ];
  fc.assert(
    fc.property(fc.array(fc.record({ a: fc.string(), b: fc.string() }), { maxLength: 20 }), (rows) => {
      const out = toCsv(cols, rows);
      // Parser CSV mínimo (RFC 4180): conta campos por registro.
      const records = [];
      let fields = 1;
      let quoted = false;
      for (let i = 1; i < out.length; i += 1) {
        const ch = out[i];
        if (quoted) {
          if (ch === '"' && out[i + 1] === '"') i += 1;
          else if (ch === '"') quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') fields += 1;
        else if (ch === '\n') {
          records.push(fields);
          fields = 1;
        }
      }
      return records.length === rows.length + 1 && records.every((n) => n === 2);
    }),
    { numRuns: Math.min(RUNS, 300) }
  );
});

test('HTML do e-mail: nada que o usuário digita vira tag', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 200 }), (s) => !/[<>"']/.test(escapeHtml(s))),
    { numRuns: RUNS }
  );
});

test('PDF: texto sempre cabe no alfabeto da fonte e a função é estável', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'binary', maxLength: 200 }), (s) => {
      const out = pdfSafe(s);
      return /^[\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]*$/u.test(out) && pdfSafe(out) === out;
    }),
    { numRuns: RUNS }
  );
});

test('validação de LinkedIn e e-mail: rápida mesmo com entrada enorme (sem ReDoS)', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 50 }), fc.integer({ min: 1000, max: 20000 }), (seed, n) => {
      const evil = `https://www.linkedin.com/in/${seed}${'a-'.repeat(n)}!`;
      const t0 = process.hrtime.bigint();
      linkedinUrl.safeParse(evil);
      email.safeParse(`${'a'.repeat(n)}@${'b.'.repeat(n)}`);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      assert.ok(ms < 50, `validação levou ${ms} ms`);
    }),
    { numRuns: 50 }
  );
});
