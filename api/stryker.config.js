// Mutation testing (Stryker): altera o código de propósito (troca < por <=,
// apaga um if, inverte um booleano...) e roda os testes. Se nenhum teste
// falhar, o "mutante sobreviveu": aquele trecho não está realmente testado.
// Roda só nos módulos puros de segurança e validação (rápidos de testar);
// no CI é semanal ou manual, porque leva alguns minutos.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
module.exports = {
  testRunner: 'command',
  commandRunner: { command: 'node --test test/unit.test.js test/security.test.js test/property.test.js' },
  mutate: ['src/security/crypto.js', 'src/services/profile.js', 'src/routes/validators.js', 'src/services/exports.js:33-45'],
  // Textos de mensagens (strings) não mudam o comportamento: ficam de fora.
  mutator: { excludedMutations: ['StringLiteral', 'ObjectLiteral'] },
  reporters: ['clear-text', 'html'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  thresholds: { high: 85, low: 75, break: 70 },
  concurrency: 2,
  timeoutMS: 30000,
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
};
