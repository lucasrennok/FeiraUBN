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
//   joao.acme        / senha12345   (funcionário da Acme; entra com o usuário)
//   incompleto@ubn.dev / senha12345 (participante de conta antiga: sem etnia,
//                                    CPF e telefone; o app pede antes do termo)
//   + 120 participantes fictícios COM conta e Termo de Aceite atual aceito
//     (entram no mailing das empresas), todos com nome, e-mail, CPF e telefone
//     diferentes; senha de todos: senha12345
//   + 10 inscritos do Sympla sem conta no app (não aceitaram o termo: aparecem
//     só no mailing do staff)
//   + 8 empresas posicionadas no mapa (nenhuma com permissão de mailing: o
//     staff libera em Empresas → Permissões de mailing), 3 missões, 2 dias de
//     evento, entradas e leituras nos estandes.
// As contas de teste acima vêm SEM o termo aceito: o app pede no primeiro login.
// A Ana já tem entrada e 2 estandes visitados (aparecem sozinhos no mapa).
// Ana e incompleto@ubn.dev ainda não receberam o e-mail do QR: ele sai (para
// api/mail-outbox/) quando aceitarem o termo no primeiro login.
const crypto = require('node:crypto');
const { loadConfig } = require('../src/config');
const { connect } = require('../src/db');
const { runMigrations } = require('../src/db/migrate');
const { hashPassword, cpfHash, encryptPii } = require('../src/security/crypto');
const { qrService } = require('../src/services/qr');
const { TERMS_VERSION } = require('../src/legal/terms');
const { dayOf } = require('../src/services/time');

// 32 nomes x 24 sobrenomes = 768 combinações; o seed embaralha e usa cada
// combinação uma vez só, então não há participantes com o mesmo nome.
const FIRST = [
  'Bruno',
  'Carla',
  'Diego',
  'Elisa',
  'Felipe',
  'Gabriela',
  'Hugo',
  'Isabela',
  'João',
  'Larissa',
  'Marcos',
  'Natália',
  'Otávio',
  'Paula',
  'Rafael',
  'Sofia',
  'Tiago',
  'Beatriz',
  'Caio',
  'Daniela',
  'Eduardo',
  'Fernanda',
  'Gustavo',
  'Helena',
  'Igor',
  'Juliana',
  'Kauã',
  'Letícia',
  'Matheus',
  'Nicole',
  'Pedro',
  'Vitória',
];
const LAST = [
  'Silva',
  'Souza',
  'Oliveira',
  'Santos',
  'Pereira',
  'Costa',
  'Lima',
  'Araújo',
  'Ferreira',
  'Almeida',
  'Barbosa',
  'Cardoso',
  'Dias',
  'Gomes',
  'Martins',
  'Mendes',
  'Nascimento',
  'Ribeiro',
  'Rocha',
  'Teixeira',
  'Moreira',
  'Cavalcanti',
  'Monteiro',
  'Freitas',
];
const PARTICIPANTS = 120;
const ROSTER_ONLY = 10;
const UNIS = ['Unicamp', 'USP', 'PUC-Campinas', 'Unesp', 'UFSCar', 'Mackenzie'];
const COURSES = ['Engenharia de Computação', 'Administração', 'Economia', 'Cibersegurança', 'Direito', 'Engenharia Química'];
const ETHNICITIES = ['branca', 'preta', 'parda', 'amarela', 'indigena', 'nao_informar'];

/** CPF fictício com dígitos verificadores válidos, a partir de um número base. */
function fakeCpf(n) {
  const d = String(100000000 + n * 7919)
    .slice(-9)
    .split('')
    .map(Number);
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((acc, x, i) => acc + x * (len + 1 - i), 0);
    const r = (sum * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join('');
}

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
/** Fisher-Yates com o gerador criptográfico. */
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const ascii = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
/** Nomes completos únicos (sem repetição de nome + sobrenome). */
function uniqueNames(n) {
  const all = FIRST.flatMap((f) => LAST.map((l) => [f, l]));
  if (n > all.length) throw new Error(`só há ${all.length} combinações de nome`);
  return shuffle(all).slice(0, n);
}

(async () => {
  const config = loadConfig();
  const { sequelize, models } = await connect(config);
  await runMigrations(sequelize);
  const { Account, Participant, Company, EventDay, Checkin, Interest, Mission, TermsAcceptance, StandNote } = models;
  if (await Account.findOne({ where: { email: 'staff@ubn.dev' } })) {
    console.log('seed:dev já foi aplicado neste banco (staff@ubn.dev existe).');
    return sequelize.close();
  }
  const qr = qrService({ models, config });
  // SEED_PASSWORD: o DAST do CI troca a senha padrão por uma aleatória.
  const pw = hashPassword(process.env.SEED_PASSWORD || 'senha12345');

  const staff = await Account.create({ role: 'staff', email: 'staff@ubn.dev', name: 'Equipe UBN', passwordHash: pw });

  const companies = [];
  for (const [i, [name, tier, description, location]] of COMPANIES.entries()) {
    // Posição no mapa: 3 pavilhões (colunas) com os estandes empilhados.
    const col = Math.floor(i / 3);
    const row = i % 3;
    companies.push(
      await Company.create({
        name,
        tier,
        description,
        location,
        website: 'https://example.com',
        status: 'approved',
        reviewedAt: new Date(),
        reviewedById: staff.id,
        mapX: 0.2 + col * 0.3,
        mapY: 0.25 + row * 0.25,
      })
    );
  }
  await Account.create({
    role: 'company',
    companyRole: 'owner',
    email: 'empresa@ubn.dev',
    name: 'Recrutadora Acme',
    passwordHash: pw,
    companyId: companies[0].id,
  });
  await Account.create({
    role: 'company',
    companyRole: 'member',
    email: 'joao@acme.dev',
    username: 'joao.acme',
    name: 'João Acme',
    jobTitle: 'Analista de RH',
    passwordHash: pw,
    companyId: companies[0].id,
  });
  await Mission.bulkCreate([
    {
      title: 'Explorador da feira',
      description: 'Passe em 5 estandes diferentes e peça para lerem seu QR Code.',
      type: 'stands_visited',
      target: 5,
      reward: 'Caneca UBN',
      sortOrder: 1,
    },
    {
      title: 'Rota Master',
      description: 'Visite os estandes das empresas Master.',
      type: 'specific_stands',
      target: 2,
      companyIds: JSON.stringify([companies[0].id, companies[1].id]),
      reward: 'Camiseta UBN',
      sortOrder: 2,
    },
    {
      title: 'Presença total',
      description: 'Entre no evento nos dois dias.',
      type: 'checkin_days',
      target: 2,
      reward: 'Certificado de participação',
      sortOrder: 3,
    },
  ]);
  const pending = await Company.create({
    name: 'Startup Nova',
    cnpj: '11222333000181',
    contactName: 'Paulo Nova',
    contactEmail: 'pendente@ubn.dev',
    description: 'Startup de IA.',
    status: 'pending',
  });
  await Account.create({
    role: 'company',
    companyRole: 'owner',
    email: 'pendente@ubn.dev',
    name: 'Paulo Nova',
    passwordHash: pw,
    companyId: pending.id,
  });

  const cpfFields = (n) => {
    const cpf = fakeCpf(n);
    return { cpfHash: cpfHash(config.piiSecret, cpf), cpfEnc: encryptPii(config.piiSecret, cpf) };
  };
  const ana = await Participant.create({
    name: 'Ana Teste',
    email: 'ana@ubn.dev',
    phone: '(19) 99999-0000',
    university: 'PUC-Campinas',
    course: 'Cibersegurança',
    ethnicity: 'parda',
    ...cpfFields(0),
    shareContact: true,
    linkedinUrl: 'https://www.linkedin.com/in/ana-teste',
    source: 'app',
  });
  await Account.create({ role: 'participant', email: 'ana@ubn.dev', name: ana.name, passwordHash: pw, participantId: ana.id });
  await qr.issue(ana.id);

  // Conta antiga, de antes dos campos obrigatórios: no login o app pede etnia,
  // CPF e telefone (tela "Complete seu cadastro") e só depois o termo.
  const old = await Participant.create({
    name: 'Rodrigo Incompleto',
    email: 'incompleto@ubn.dev',
    university: 'Unicamp',
    course: 'Física',
    source: 'app',
  });
  await Account.create({
    role: 'participant',
    email: 'incompleto@ubn.dev',
    name: old.name,
    passwordHash: pw,
    participantId: old.id,
    termsVersion: '2026-11-v2',
    termsAcceptedAt: new Date(),
  });

  // Participantes fictícios: conta no app + Termo de Aceite atual aceito (o
  // compartilhamento com as empresas é condição do evento). Nome, e-mail, CPF e
  // telefone são únicos para cada um.
  const people = [ana];
  const names = uniqueNames(PARTICIPANTS + ROSTER_ONLY);
  const acceptedAt = new Date();
  for (let i = 0; i < PARTICIPANTS; i += 1) {
    const [f, l] = names[i];
    const email = `${ascii(f)}.${ascii(l)}@example.com`;
    const p = await Participant.create({
      name: `${f} ${l}`,
      email,
      phone: `(19) 9${String(80000000 + i * 137).padStart(8, '0')}`,
      university: pick(UNIS),
      course: pick(COURSES),
      source: 'app',
      ethnicity: pick(ETHNICITIES),
      ...cpfFields(i + 1),
      shareContact: true,
      qrEmailedAt: acceptedAt, // já aceitaram o termo, então já "receberam" o QR
      linkedinUrl: random() < 0.6 ? `https://www.linkedin.com/in/${ascii(f)}-${ascii(l)}` : null,
    });
    const acc = await Account.create({
      role: 'participant',
      email,
      name: p.name,
      passwordHash: pw,
      participantId: p.id,
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: acceptedAt,
    });
    await TermsAcceptance.create({ accountId: acc.id, version: TERMS_VERSION, acceptedAt, context: 'register' });
    await qr.issue(p.id);
    people.push(p);
  }

  // Inscritos do Sympla que ainda não criaram conta no app (sem termo aceito).
  for (let i = 0; i < ROSTER_ONLY; i += 1) {
    const [f, l] = names[PARTICIPANTS + i];
    await Participant.create({
      name: `${f} ${l}`,
      email: `${ascii(f)}.${ascii(l)}@sympla.example.com`,
      badgeId: 5001 + i,
      source: 'roster',
      university: pick(UNIS),
      ...cpfFields(PARTICIPANTS + 1 + i),
    });
  }

  // Dois dias de feira: hoje e amanhã (fuso do evento).
  const today = new Date();
  const tomorrow = new Date(Date.now() + 24 * 3_600_000);
  await EventDay.bulkCreate([
    { day: dayOf(today, config.timeZone), label: 'Dia 1' },
    { day: dayOf(tomorrow, config.timeZone), label: 'Dia 2' },
  ]);

  // A Ana já entrou no evento e passou em 2 estandes: no mapa eles aparecem
  // como visitados sozinhos. Ela marcou "quero visitar" em um terceiro.
  const anaAt = new Date(today);
  anaAt.setUTCHours(13, 10, 0, 0);
  await Checkin.create({
    participantId: ana.id,
    day: dayOf(anaAt, config.timeZone),
    checkedInAt: anaAt,
    gate: 'Portão 1',
    clientKey: crypto.randomUUID(),
    scannedById: staff.id,
  });
  for (const [k, c] of [companies[0], companies[3]].entries()) {
    const t = new Date(anaAt.getTime() + (k + 1) * 40 * 60_000);
    await Interest.create({
      companyId: c.id,
      participantId: ana.id,
      day: dayOf(t, config.timeZone),
      capturedAt: t,
      clientKey: crypto.randomUUID(),
      rating: 5,
    });
  }
  await StandNote.create({
    participantId: ana.id,
    companyId: companies[1].id,
    wantToVisit: true,
    note: 'Perguntar sobre o programa de trainee',
  });

  let checkins = 1;
  let interests = 2;
  for (const p of people.slice(1)) {
    for (const base of [today, tomorrow]) {
      if (random() < 0.3) continue; // ~30% falta em cada dia
      const at = new Date(base);
      at.setUTCHours(13 + Math.floor(random() * 7), Math.floor(random() * 60), 0, 0);
      await Checkin.create({
        participantId: p.id,
        day: dayOf(at, config.timeZone),
        checkedInAt: at,
        gate: pick(['Portão 1', 'Portão 2']),
        clientKey: crypto.randomUUID(),
        scannedById: staff.id,
      });
      checkins += 1;
      for (const c of companies) {
        if (random() < 0.18) {
          const t = new Date(at.getTime() + random() * 3 * 3_600_000);
          const [, created] = await Interest.findOrCreate({
            where: { companyId: c.id, participantId: p.id },
            defaults: {
              day: dayOf(t, config.timeZone),
              capturedAt: t,
              clientKey: crypto.randomUUID(),
              rating: 1 + Math.floor(random() * 5),
            },
          });
          if (created) interests += 1;
        }
      }
    }
  }
  console.log(
    `seed:dev ok — ${people.length} participantes com conta (+${ROSTER_ONLY} inscritos sem app), ${companies.length + 1} empresas, ${checkins} entradas, ${interests} leituras de interesse`
  );
  console.log(
    'logins (senha: senha12345): staff@ubn.dev | empresa@ubn.dev | joao.acme | pendente@ubn.dev | ana@ubn.dev | incompleto@ubn.dev'
  );
  console.log(`participantes fictícios também entram com nome.sobrenome@example.com (ex.: ${people[1].email})`);
  await sequelize.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
