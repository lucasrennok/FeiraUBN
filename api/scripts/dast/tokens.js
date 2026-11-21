#!/usr/bin/env node
// SÓ PARA O DAST (CI): entra com as contas do seed de desenvolvimento, aceita
// o Termo de Aceite quando preciso e imprime os tokens no formato
// NOME=valor (o workflow joga isso em $GITHUB_ENV, que o Actions mascara).
//
//   node scripts/dast/tokens.js http://localhost:3001/api/v1
const base = process.argv[2] || 'http://localhost:3001/api/v1';
const PASSWORD = process.env.DAST_PASSWORD || 'senha12345'; // senha do seed:dev

// Contas do seed (e-mails públicos de teste); a variável de saída é
// DAST_TOKEN_<PAPEL>, ex.: DAST_TOKEN_STAFF.
const ACCOUNTS = {
  staff: 'staff@ubn.dev',
  company: 'empresa@ubn.dev',
  participant: 'ana@ubn.dev',
};

async function call(method, path, body, token) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${JSON.stringify(json)}`);
  return json;
}

(async () => {
  const { terms } = await call('GET', '/auth/terms');
  for (const [role, login] of Object.entries(ACCOUNTS)) {
    const { token, account } = await call('POST', '/auth/login', { login, password: PASSWORD });
    if (!account.termsAccepted) await call('POST', '/me/terms/accept', { version: terms.version }, token);
    console.log(`DAST_TOKEN_${role.toUpperCase()}=${token}`);
  }
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
