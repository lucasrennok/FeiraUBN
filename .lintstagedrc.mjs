// O que roda no pre-commit, só nos arquivos que estão indo no commit.
// Os caminhos chegam absolutos; cada ferramenta acha a sua configuração
// subindo a partir do arquivo (api/eslint.config.js, mobile/analysis_options.yaml).
const quote = (files) => files.map((f) => `"${f}"`).join(' ');
const eslint = 'node api/node_modules/eslint/bin/eslint.js --flag v10_config_lookup_from_file';

export default {
  // API: ESLint (corrige o que der; erro ou aviso bloqueia o commit) e Prettier.
  'api/**/*.js': (files) => [`${eslint} --fix --max-warnings=0 ${quote(files)}`, `prettier --write ${quote(files)}`],
  // Teste de carga (k6): só formatação; o ESLint da API não conhece o k6.
  'loadtest/**/*.js': (files) => `prettier --write ${quote(files)}`,
  // JSON e YAML (workflows, compose): só formatação.
  '*.{json,yml,yaml}': (files) => {
    const list = files.filter((f) => !f.endsWith('package-lock.json'));
    return list.length ? [`prettier --write ${quote(list)}`] : [];
  },
  // App Flutter: formatação oficial do Dart (largura 120, em analysis_options.yaml).
  'mobile/**/*.dart': (files) => `dart format ${quote(files)}`,
};
