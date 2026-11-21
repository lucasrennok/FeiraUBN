// Padrão Conventional Commits: tipo(escopo opcional): descrição
// Tipos: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert
module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 120],
    // Descrições em português começam com minúscula, mas nomes próprios
    // (QR Code, Flutter, AWS) aparecem no meio: não força caixa.
    'subject-case': [0],
    'scope-enum': [1, 'always', ['api', 'mobile', 'ci', 'deploy', 'deps', 'docs', 'seed', 'security']],
  },
};
