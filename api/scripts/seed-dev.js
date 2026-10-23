#!/usr/bin/env node
// SÓ PARA DESENVOLVIMENTO: popula o banco com dados fictícios para testar o
// app sem BigQuery e sem fair-monitor.
//
//   npm run seed:dev
//
// Cria:
//   staff@ubn.dev    / senha12345   (funcionário)
//   empresa@ubn.dev  / senha12345   (empresa aprovada "Acme Tecnologia")
//   pendente@ubn.dev / senha12345   (empresa aguardando aprovação)
//   ana@ubn.dev      / senha12345   (participante)
//   + 120 participantes fictícios, 8 empresas, 2 dias de evento, entradas e leituras.
const crypto = require('node:crypto');
const { loadConfig } = require('../src/config');
const { connect } = require('../src/db');
const { runMigrations } = require('../src/db/migrate');
const { hashPassword } = require('../src/security/crypto');
const { qrService } = require('../src/services/qr');
const { dayOf } = require('../src/services/time');

const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Felipe', 'Gabriela', 'Hugo', 'Isabela', 'João', 'Larissa', 'Marcos', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sofia', 'Tiago'];
const LAST = ['Silva', 'Souza', 'Oliveira', 'Santos', 'Pereira', 'Costa', 'Lima', 'Araújo', 'Ferreira'];
const UNIS = ['Unicamp', 'USP', 'PUC-Campinas', 'Unesp', 'UFSCar', 'Mackenzie'];
const COURSES = ['Engenharia de Computação', 'Administração', 'Economia', 'Cibersegurança', 'Direito', 'Engenharia Química'];
const COMPANIES = [
  ['Acme Tecnologia', 'master', 'Software e cloud. Vagas de estágio em desenvolvimento e dados.', 'Pavilhão A — estande 1'],
  ['Banco Horizonte', 'master', 'Banco digital. Programa de trainee em tecnologia e negócios.', 'Pavilhão A — estande 2'],
  ['Consultoria Prisma', 'jornada', 'Consultoria estratégica com atuação na América Latina.', 'Pavilhão A — estande 3'],
  ['AgroVerde', 'jornada', 'Agronegócio sustentável, vagas em engenharia e supply chain.', 'Pavilhão B — estande 4'],
  ['Farma Vita', 'jornada', 'Indústria farmacêutica, P&D e qualidade.', 'Pavilhão B — estande 5'],
  ['Logística Rápida', 'encontro', 'Operações logísticas e transporte.', 'Pavilhão B — estande 6'],
  ['Studio Pixel', 'encontro', 'Estúdio de jogos mobile.', 'Pavilhão C — estande 7'],
  ['Energia Sol', 'encontro', 'Energia renovável e eficiência energética.', 'Pavilhão C — estande 8'],
];
// Número em [0, 1) do gerador criptográfico (dados fictícios; evita Math.random).
const random = () => crypto.randomInt(0, 2 ** 32) / 2 ** 32;
const pick = (a) => a[Math.floor(random() * a.length)];

(async () => {
  const config = loadConfig();
  const { sequelize, models } = await connect(config);
  await runMigrations(sequelize);
  const { Account, Participant, Company, EventDay, Checkin, Interest } = models;
  if (await Account.findOne({ where: { email: 'staff@ubn.dev' } })) {
    console.log('seed:dev já foi aplicado neste banco (staff@ubn.dev existe).');
    return sequelize.close();
  }
  const qr = qrService({ models, config });
  const pw = hashPassword('senha12345');

  const staff = await Account.create({ role: 'staff', email: 'staff@ubn.dev', name: 'Equipe UBN', passwordHash: pw });

  const companies = [];
  for (const [name, tier, description, location] of COMPANIES) {
    companies.push(await Company.create({ name, tier, description, location, website: 'https://example.com', status: 'approved', reviewedAt: new Date(), reviewedById: staff.id }));
  }
  await Account.create({ role: 'company', email: 'empresa@ubn.dev', name: 'Recrutadora Acme', passwordHash: pw, companyId: companies[0].id });
  const pending = await Company.create({ name: 'Startup Nova', cnpj: '11222333000181', contactName: 'Paulo Nova', contactEmail: 'pendente@ubn.dev', description: 'Startup de IA.', status: 'pending' });
  await Account.create({ role: 'company', email: 'pendente@ubn.dev', name: 'Paulo Nova', passwordHash: pw, companyId: pending.id });

  const ana = await Participant.create({ name: 'Ana Teste', email: 'ana@ubn.dev', university: 'PUC-Campinas', course: 'Cibersegurança', linkedinUrl: 'https://www.linkedin.com/in/ana-teste', source: 'app' });
  await Account.create({ role: 'participant', email: 'ana@ubn.dev', name: ana.name, passwordHash: pw, participantId: ana.id });
  await qr.issue(ana.id);

  const people = [ana];
  for (let i = 0; i < 120; i += 1) {
    const f = pick(FIRST); const l = pick(LAST);
    const p = await Participant.create({
      name: `${f} ${l}`, email: `${f}.${l}.${i}@example.com`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''),
      phone: `(19) 9${String(Math.floor(random() * 1e8)).padStart(8, '0')}`,
      university: pick(UNIS), course: pick(COURSES), source: 'app',
      linkedinUrl: random() < 0.6 ? `https://www.linkedin.com/in/${f}-${l}-${i}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') : null,
    });
    await qr.issue(p.id);
    people.push(p);
  }

  // Dois dias de feira: hoje e amanhã (fuso do evento).
  const today = new Date();
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  await EventDay.bulkCreate([{ day: dayOf(today, config.timeZone), label: 'Dia 1' }, { day: dayOf(tomorrow, config.timeZone), label: 'Dia 2' }]);

  let checkins = 0; let interests = 0;
  for (const p of people.slice(1)) {
    for (const base of [today, tomorrow]) {
      if (random() < 0.3) continue; // ~30% falta em cada dia
      const at = new Date(base); at.setUTCHours(13 + Math.floor(random() * 7), Math.floor(random() * 60), 0, 0);
      await Checkin.create({ participantId: p.id, day: dayOf(at, config.timeZone), checkedInAt: at, gate: pick(['Portão 1', 'Portão 2']), clientKey: crypto.randomUUID(), scannedById: staff.id });
      checkins += 1;
      for (const c of companies) {
        if (random() < 0.18) {
          const t = new Date(at.getTime() + random() * 3 * 3600_000);
          const [, created] = await Interest.findOrCreate({
            where: { companyId: c.id, participantId: p.id },
            defaults: { day: dayOf(t, config.timeZone), capturedAt: t, clientKey: crypto.randomUUID(), rating: 1 + Math.floor(random() * 5) },
          });
          if (created) interests += 1;
        }
      }
    }
  }
  console.log(`seed:dev ok — ${people.length} participantes, ${companies.length + 1} empresas, ${checkins} entradas, ${interests} leituras de interesse`);
  console.log('logins (senha: senha12345): staff@ubn.dev | empresa@ubn.dev | pendente@ubn.dev | ana@ubn.dev');
  await sequelize.close();
})().catch((err) => { console.error(err); process.exit(1); });
