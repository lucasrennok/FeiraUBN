#!/usr/bin/env node
// Cria uma conta de funcionário (administrador do evento).
//   npm run create-staff -- email@ubn.org "Nome Completo"
// A senha é pedida no terminal (não fica no histórico do shell).
const readline = require('node:readline');
const { loadConfig } = require('../src/config');
const { connect } = require('../src/db');
const { runMigrations } = require('../src/db/migrate');
const { hashPassword } = require('../src/security/crypto');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (a) => {
      rl.close();
      resolve(a);
    })
  );
}

(async () => {
  const [email, name] = process.argv.slice(2);
  if (!email) {
    console.error('uso: npm run create-staff -- email@exemplo.com "Nome"');
    process.exit(1);
  }
  const password = process.env.STAFF_PASSWORD || (await ask('Senha (mín. 8 caracteres): '));
  if (password.length < 8) {
    console.error('senha curta demais');
    process.exit(1);
  }
  const config = loadConfig();
  const { sequelize, models } = await connect(config);
  await runMigrations(sequelize);
  const exists = await models.Account.findOne({ where: { email: email.toLowerCase() } });
  if (exists) {
    console.error('já existe conta com este e-mail');
    process.exit(1);
  }
  await models.Account.create({ role: 'staff', email: email.toLowerCase(), name: name || null, passwordHash: hashPassword(password) });
  console.log(`funcionário criado: ${email}`);
  await sequelize.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
