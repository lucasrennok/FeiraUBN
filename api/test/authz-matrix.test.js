// Matriz de autorização: cada rota da API contra cada tipo de usuário.
//
// Para cada combinação, confere:
//   - quem NÃO pode chamar recebe 401 (sem login) ou 403 (logado, sem permissão);
//   - quem pode chamar nunca recebe 401/403 e nunca derruba o servidor (5xx),
//     mesmo mandando corpo vazio ou um id que não existe.
//
// É a proteção contra o ataque mais comum em apps assim: acessar dado ou ação
// de outro papel (OWASP API Security Top 10: BOLA/BFLA). Rota nova sem entrar
// aqui faz o teste "toda rota está na matriz" falhar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { makeApp } = require('./helpers');

let t;
const tokens = {};

const PARTICIPANT = ['participant'];
const COMPANY = ['owner', 'member'];
const OWNER = ['owner'];
const STAFF = ['staff'];
const LOGGED = ['participant', 'owner', 'member', 'pending', 'staff'];
const PUBLIC = ['anon', ...LOGGED];
const PERSONAS = ['anon', ...LOGGED];

// [método, rota, quem pode]
const MATRIX = [
  // Público
  ['get', '/auth/terms', PUBLIC],
  ['get', '/companies', PUBLIC],
  ['get', '/companies/999999', PUBLIC],
  // Qualquer conta logada
  ['get', '/me', LOGGED],
  ['get', '/me/terms', LOGGED],
  ['post', '/me/terms/accept', LOGGED],
  ['post', '/me/password', LOGGED],
  ['get', '/event/map', LOGGED],
  // Participante
  ['post', '/me/complete-profile', PARTICIPANT],
  ['patch', '/me/profile', PARTICIPANT],
  ['get', '/me/qr', PARTICIPANT],
  ['get', '/me/qr/file', PARTICIPANT],
  ['post', '/me/qr/rotate', PARTICIPANT],
  ['get', '/me/activity', PARTICIPANT],
  ['get', '/me/stands', PARTICIPANT],
  ['put', '/me/stands/999999', PARTICIPANT],
  ['get', '/me/missions', PARTICIPANT],
  // Empresa aprovada (conta principal e funcionários)
  ['get', '/company/profile', COMPANY],
  ['patch', '/company/profile', COMPANY],
  ['post', '/company/scans', COMPANY],
  ['get', '/company/interests', COMPANY],
  ['patch', '/company/interests/999999', COMPANY],
  ['delete', '/company/interests/999999', COMPANY],
  ['get', '/company/raffles', COMPANY],
  ['post', '/company/raffles', COMPANY],
  ['post', '/company/exports', COMPANY],
  // Só a conta principal da empresa
  ['get', '/company/members', OWNER],
  ['post', '/company/members', OWNER],
  ['patch', '/company/members/999999', OWNER],
  ['post', '/company/members/999999/password', OWNER],
  // Organização
  ['get', '/staff/companies', STAFF],
  ['post', '/staff/companies', STAFF],
  ['post', '/staff/companies/999999/approve', STAFF],
  ['post', '/staff/companies/999999/reject', STAFF],
  ['patch', '/staff/companies/999999', STAFF],
  ['put', '/staff/companies/mailing-access', STAFF],
  ['post', '/staff/companies/999999/accounts', STAFF],
  ['post', '/staff/accounts', STAFF],
  ['post', '/staff/checkins', STAFF],
  ['get', '/staff/event-days', STAFF],
  ['put', '/staff/event-days', STAFF],
  ['get', '/staff/dashboard', STAFF],
  ['get', '/staff/dashboard/hourly', STAFF],
  ['get', '/staff/absent', STAFF],
  ['get', '/staff/participants', STAFF],
  ['put', '/staff/event-map', STAFF],
  ['get', '/staff/missions', STAFF],
  ['post', '/staff/missions', STAFF],
  ['patch', '/staff/missions/999999', STAFF],
  ['delete', '/staff/missions/999999', STAFF],
  ['get', '/staff/missions/999999/completions', STAFF],
  ['post', '/staff/rewards/lookup', STAFF],
  ['post', '/staff/missions/999999/redeem', STAFF],
  ['post', '/staff/exports', STAFF],
  ['post', '/staff/integrations/roster/import', STAFF],
  ['post', '/staff/integrations/fair-monitor/import-stands', STAFF],
  ['post', '/staff/integrations/fair-monitor/retry', STAFF],
];

// Rotas fora da matriz de propósito (testadas em outros arquivos).
const OUTSIDE = new Set(['POST /auth/login', 'POST /auth/register/participant', 'POST /auth/register/company', 'POST /auth/logout']);

test.before(async () => {
  t = await makeApp();
  tokens.staff = await t.login('staff@test.dev', 'staffpass123');

  const p = await t.registerParticipant({ name: 'Matriz Participante' });
  tokens.participant = p.token;

  const reg = await t.api('post', '/auth/register/company').send({
    companyName: 'Matriz SA',
    cnpj: '11.222.333/0001-81',
    contactName: 'Dona',
    email: 'dona@matriz.dev',
    password: 'matriz12345',
    acceptTerms: true,
  });
  await t.api('post', `/staff/companies/${reg.body.account.company.id}/approve`, tokens.staff).send({});
  tokens.owner = reg.body.token;
  await t.api('post', '/company/members', tokens.owner).send({
    name: 'Membro Matriz',
    jobTitle: 'RH',
    email: 'membro@matriz.dev',
    username: 'membro.matriz',
    password: 'membro12345',
    acceptTerms: true,
  });
  tokens.member = await t.login('membro.matriz', 'membro12345');

  const pend = await t.api('post', '/auth/register/company').send({
    companyName: 'Pendente SA',
    cnpj: '11.222.333/0001-81',
    contactName: 'Pê',
    email: 'pe@pendente.dev',
    password: 'pendente123',
    acceptTerms: true,
  });
  tokens.pending = pend.body.token;
});
test.after(async () => t.close());

/** Todas as rotas registradas no Express, no formato "MÉTODO /caminho/:id". */
function expressRoutes() {
  const routes = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const m of Object.keys(layer.route.methods))
          routes.push(`${m.toUpperCase()} ${prefix}${layer.route.path === '/' ? '' : layer.route.path}`);
      } else if (layer.name === 'router' && layer.handle.stack) {
        // Express 4 guarda o prefixo como regexp: ^\/api\/v1\/?(?=\/|$)
        const mount = layer.regexp.source.replace(/^\^/, '').split('\\/?(?=')[0].replace(/\\\//g, '/');
        walk(layer.handle.stack, prefix + (mount === '/' ? '' : mount));
      }
    }
  };
  walk(t.app._router.stack, '');
  const apiRoutes = routes.filter((r) => r.includes('/api/v1')).map((r) => r.replace('/api/v1', ''));
  return apiRoutes.map((r) => r.replace(/:[a-zA-Z]+/g, ':id'));
}

test('toda rota da API está na matriz de permissões', () => {
  const listed = new Set(MATRIX.map(([m, p]) => `${m.toUpperCase()} ${p.replace(/999999/g, ':id')}`));
  const normalized = expressRoutes();
  assert.ok(normalized.length > 50, `rotas encontradas: ${normalized.length}`);
  const missing = normalized.filter((r) => !listed.has(r) && !OUTSIDE.has(r));
  assert.deepEqual(missing, [], 'rota sem regra de permissão na matriz');
});

test('toda rota da API está documentada no openapi.yaml (usado pelo DAST)', () => {
  const spec = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'openapi.yaml'), 'utf8'));
  const documented = new Set();
  for (const [p, ops] of Object.entries(spec.paths)) {
    for (const m of Object.keys(ops)) if (m !== 'parameters') documented.add(`${m.toUpperCase()} ${p.replace(/\{[a-zA-Z]+\}/g, ':id')}`);
  }
  const routes = expressRoutes();
  const missing = routes.filter((r) => !documented.has(r));
  const extra = [...documented].filter((r) => !routes.includes(r));
  assert.deepEqual(missing, [], 'rota sem documentação no openapi.yaml');
  assert.deepEqual(extra, [], 'openapi.yaml descreve rota que não existe');
});

for (const [method, path, allowed] of MATRIX) {
  test(`${method.toUpperCase()} ${path}`, async () => {
    for (const who of PERSONAS) {
      const req = t.api(method, path, tokens[who]);
      const res = await (method === 'get' || method === 'delete' ? req : req.send({}));
      if (allowed.includes(who)) {
        assert.ok(![401, 403].includes(res.status), `${who} deveria poder: recebeu ${res.status} ${JSON.stringify(res.body)}`);
        assert.ok(res.status < 500, `${who} derrubou o servidor: ${res.status} ${JSON.stringify(res.body)}`);
      } else {
        assert.equal(res.status, who === 'anon' ? 401 : 403, `${who} não deveria poder: recebeu ${res.status}`);
      }
    }
  });
}
