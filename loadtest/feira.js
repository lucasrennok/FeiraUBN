// Teste de carga da feira (k6): simula o pico do evento.
//
//   participantes  abrem o app (login uma vez) e ficam olhando QR, mapa e
//                  estandes de tempos em tempos
//   portaria       equipe lendo QR Codes na entrada
//   estandes       empresas lendo o QR de quem passa no estande
//
// Rode SÓ contra o ambiente local (ou um de teste) com o seed de
// desenvolvimento: usa as contas fictícias e grava entradas e leituras.
// NUNCA contra produção: mexeria nos dados reais da feira e o tráfego conta
// no uso da AWS.
//
//   cd api && npm run seed:dev && npm start        (outro terminal)
//   k6 run loadtest/feira.js
//   k6 run -e PARTICIPANTES=400 -e DURACAO=5m loadtest/feira.js
//
// Variáveis (-e NOME=valor):
//   BASE_URL           padrão http://localhost:3001
//   PARTICIPANTES      pessoas com o app aberto ao mesmo tempo (padrão 200)
//   DURACAO            tempo no pico (padrão 3m)
//   ENTRADAS_POR_MIN   leituras na portaria por minuto (padrão 120)
//   LEITURAS_POR_MIN   leituras nos estandes por minuto (padrão 120)
//   SUBIDA             tempo até todos chegarem (padrão 30s)
//   SENHA              senha das contas do seed (padrão senha12345)
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';

function semBarraFinal(url) {
  let s = url;
  while (s.endsWith('/')) s = s.slice(0, -1);
  return s;
}

const BASE = semBarraFinal(__ENV.BASE_URL || 'http://localhost:3001');
const API = `${BASE}/api/v1`;
const SENHA = __ENV.SENHA || 'senha12345';
const PARTICIPANTES = Number(__ENV.PARTICIPANTES || 200);
const DURACAO = __ENV.DURACAO || '3m';
const SUBIDA = __ENV.SUBIDA || '30s';

if (/amazonaws\.com|feira\./i.test(BASE) && __ENV.SEI_QUE_E_PRODUCAO !== '1') {
  throw new Error('BASE_URL parece produção. Rode contra o ambiente local.');
}

export const options = {
  scenarios: {
    participantes: {
      executor: 'ramping-vus',
      exec: 'participante',
      startVUs: 0,
      stages: [
        { duration: SUBIDA, target: PARTICIPANTES },
        { duration: DURACAO, target: PARTICIPANTES },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
    portaria: {
      executor: 'constant-arrival-rate',
      exec: 'portaria',
      startTime: SUBIDA,
      duration: DURACAO,
      rate: Number(__ENV.ENTRADAS_POR_MIN || 120),
      timeUnit: '1m',
      preAllocatedVUs: 5,
      maxVUs: 20,
    },
    estandes: {
      executor: 'constant-arrival-rate',
      exec: 'estande',
      startTime: SUBIDA,
      duration: DURACAO,
      rate: Number(__ENV.LEITURAS_POR_MIN || 120),
      timeUnit: '1m',
      preAllocatedVUs: 5,
      maxVUs: 20,
    },
  },
  // Critérios de aprovação: se algum falhar, o k6 termina com erro.
  thresholds: {
    http_req_failed: ['rate<0.01'], // menos de 1% de erro
    checks: ['rate>0.99'],
    'http_req_duration{tipo:login}': ['p(95)<1500'], // 95% dos logins em até 1,5 s
    'http_req_duration{tipo:app}': ['p(95)<500'], // telas do app em até 0,5 s
    'http_req_duration{tipo:leitura}': ['p(95)<500'], // leitura de QR em até 0,5 s
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const json = (token) => ({
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
});

function login(email, tag = 'login') {
  const r = http.post(`${API}/auth/login`, JSON.stringify({ login: email, password: SENHA }), {
    ...json(),
    tags: { tipo: tag, name: 'POST /auth/login' },
  });
  if (!check(r, { 'login 200': (x) => x.status === 200 })) return null;
  return r.json('token');
}

// Contas da equipe e da empresa. As do seed vêm sem o termo aceito (o app pede
// no 1º login), então aceita aqui.
function prepararContas() {
  const staff = login('staff@ubn.dev', 'preparo');
  const empresa = login('empresa@ubn.dev', 'preparo');
  if (!staff || !empresa) fail('Login da equipe/empresa falhou: rodou o npm run seed:dev?');
  const termo = http.get(`${API}/auth/terms`, { tags: { tipo: 'preparo' } }).json('terms.version');
  for (const t of [staff, empresa]) {
    http.post(`${API}/me/terms/accept`, JSON.stringify({ version: termo }), { ...json(t), tags: { tipo: 'preparo' } });
  }
  return { staff, empresa };
}

// A busca da equipe devolve até 30 por vez: junta várias buscas.
function buscarParticipantes(staff) {
  const emails = new Set();
  for (const q of ['an', 'ar', 'el', 'er', 'ia', 'in', 'ri', 'ra', 'li', 'ma', 'na', 'ro', 'os', 'es', 'ta', 'al', 'ca', 'go']) {
    const r = http.get(`${API}/staff/participants?q=${q}`, { ...json(staff), tags: { tipo: 'preparo' } });
    for (const p of r.json('participants') || []) if (p.email?.endsWith('@example.com')) emails.add(p.email);
  }
  const lista = [...emails];
  if (lista.length < 10) fail(`Poucos participantes do seed encontrados (${lista.length})`);
  return lista;
}

// Alguns QR Codes de participantes, para as leituras na portaria e nos estandes.
function lerQrs(emails) {
  const qrs = [];
  for (const email of emails.slice(0, 40)) {
    const t = login(email, 'preparo');
    if (!t) continue;
    const qr = http.get(`${API}/me/qr`, { ...json(t), tags: { tipo: 'preparo' } }).json('qr');
    if (typeof qr === 'string' && qr) qrs.push(qr);
  }
  if (qrs.length === 0) fail('Não consegui ler nenhum QR Code de participante');
  return qrs;
}

export function setup() {
  const health = http.get(`${BASE}/health`);
  if (health.status !== 200) fail(`API fora do ar em ${BASE} (status ${health.status})`);
  const { staff, empresa } = prepararContas();
  const emails = buscarParticipantes(staff);
  const qrs = lerQrs(emails);
  console.log(`preparo: ${emails.length} participantes, ${qrs.length} QR Codes`);
  return { staff, empresa, emails, qrs };
}

// Escolhas "variadas" sem sorteio: cada usuário virtual e cada repetição caem
// num item diferente. (Não é segurança; só espalha a carga.)
const giro = (n) => (exec.vu.idInTest * 7919 + exec.vu.iterationInScenario) % n;

// Cada usuário virtual é uma pessoa com o app aberto. Faz login uma vez e
// depois, a cada 5 a 15 s, abre uma tela.
let token = null;
export function participante(data) {
  if (!token) {
    const email = data.emails[(exec.vu.idInTest - 1) % data.emails.length];
    token = login(email);
    if (!token) {
      sleep(5);
      return;
    }
  }
  const telas = ['/me', '/me/qr', '/event/map', '/me/stands', '/me/missions', '/me/activity'];
  const tela = telas[giro(telas.length)];
  const r = http.get(`${API}${tela}`, { ...json(token), tags: { tipo: 'app', name: `GET ${tela}` } });
  check(r, { 'tela 200': (x) => x.status === 200 });
  if (r.status === 401) token = null; // sessão caiu: entra de novo
  sleep(5 + giro(11)); // 5 a 15 s
}

const chave = () => `lt-${exec.vu.idInTest}-${exec.scenario.iterationInTest}-${Date.now()}`;
const qrAleatorio = (data) => data.qrs[giro(data.qrs.length)];

export function portaria(data) {
  const r = http.post(`${API}/staff/checkins`, JSON.stringify({ qr: qrAleatorio(data), clientKey: chave(), gate: 'teste-carga' }), {
    ...json(data.staff),
    tags: { tipo: 'leitura', name: 'POST /staff/checkins' },
  });
  check(r, { 'entrada ok': (x) => x.status === 200 || x.status === 201 });
}

export function estande(data) {
  const r = http.post(`${API}/company/scans`, JSON.stringify({ qr: qrAleatorio(data), clientKey: chave() }), {
    ...json(data.empresa),
    tags: { tipo: 'leitura', name: 'POST /company/scans' },
  });
  check(r, { 'leitura ok': (x) => x.status === 200 || x.status === 201 });
}
