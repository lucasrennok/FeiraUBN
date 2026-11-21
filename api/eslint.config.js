// ESLint (flat config): erros de lógica, boas práticas de Node e regras de
// segurança. A formatação (indentação, aspas, quebras de linha) fica com o
// Prettier; o eslint-config-prettier desliga as regras que brigariam com ele.
const js = require('@eslint/js');
const globals = require('globals');
const n = require('eslint-plugin-n');
const security = require('eslint-plugin-security');
const prettier = require('eslint-config-prettier');

module.exports = [
  { ignores: ['node_modules/', 'coverage/', 'reports/', 'mail-outbox/', '.stryker-tmp/'] },
  js.configs.recommended,
  n.configs['flat/recommended-script'],
  security.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      // Lógica e boas práticas
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-return-await': 'off',
      'no-throw-literal': 'error',
      'no-implicit-coercion': ['error', { allow: ['!!'] }],
      'no-console': 'off', // a API loga no stdout do container

      // Segurança (além do plugin)
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',

      // O plugin de segurança acusa todo `obj[chave]` como possível injeção de
      // objeto, o que gera muito falso positivo em código que só indexa por
      // chaves conhecidas. As entradas externas já passam pelo zod.
      'security/detect-object-injection': 'off',

      // process.exit é usado só nos scripts de linha de comando.
      'n/no-process-exit': 'off',
    },
  },
  {
    files: ['test/**/*.js'],
    rules: {
      // Testes usam caminhos e arquivos temporários montados na hora e montam
      // RegExp a partir de valores gerados no próprio teste.
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'n/no-unpublished-require': 'off',
    },
  },
  {
    // Scripts de linha de comando (npm run ...) e o próprio arquivo de config.
    files: ['scripts/**/*.js', 'eslint.config.js', 'stryker.config.js'],
    rules: { 'n/no-unpublished-require': 'off', 'n/hashbang': 'off' },
  },
  prettier,
];
