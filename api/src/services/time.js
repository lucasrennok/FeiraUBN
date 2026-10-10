// "Que dia da feira foi isso?" no fuso do evento, não em UTC: uma leitura às
// 22h de São Paulo já é o dia seguinte em UTC e cairia no dia errado.
const formatters = new Map();

function dayOf(date, timeZone = 'America/Sao_Paulo') {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    );
  }
  return formatters.get(timeZone).format(date instanceof Date ? date : new Date(date));
}

function hourOf(date, timeZone = 'America/Sao_Paulo') {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(new Date(date));
  return Number(h) % 24;
}

/**
 * Horário vindo do aparelho (fila offline). Aceita se for uma data válida e não
 * estiver no futuro além de 5 min nem mais de 7 dias no passado; senão usa agora.
 */
function clientTime(raw, now = new Date()) {
  if (!raw) return now;
  const t = new Date(raw);
  if (Number.isNaN(t.getTime())) return now;
  const diff = t.getTime() - now.getTime();
  if (diff > 5 * 60_000 || diff < -7 * 24 * 3600_000) return now;
  return t;
}

module.exports = { dayOf, hourOf, clientTime };
