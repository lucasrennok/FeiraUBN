#!/usr/bin/env node
// SÓ PARA O DAST (CI): entra com as contas do seed de desenvolvimento, aceita
// o Termo de Aceite quando preciso e imprime os tokens no formato
// NOME=valor (o workflow joga isso em $GITHUB_ENV, que o Actions mascara).
//
//   DAST_PASSWORD=... node scripts/dast/tokens.js
//
// Só fala com a API na própria máquina (127.0.0.1, porta PORT ou 3001): o
// endereço não vem de argumento, então não dá para apontar para outro servidor.
// A senha vem de DAST_PASSWORD (o workflow sorteia uma por execução e passa a
// mesma para o seed em SEED_PASSWORD).
const port = Number.parseInt(process.env.PORT || '3001', 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT inválida');
  process.exit(1);
}
const base = `http://127.0.0.1:${port}/api/v1`;
const secret = process.env.DAST_PASSWORD;
if (!secret) {
  console.error('Defina DAST_PASSWORD (a mesma SEED_PASSWORD usada no seed).');
  process.exit(1);
}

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
    const { token, account } = await call('POST', '/auth/login', { login, password: secret });
    if (!account.termsAccepted) await call('POST', '/me/terms/accept', { version: terms.version }, token);
    console.log(`DAST_TOKEN_${role.toUpperCase()}=${token}`);
  }
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
