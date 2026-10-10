const { createApp } = require('./app');

async function main() {
  const app = await createApp();
  const { config, roster, sessions } = app.locals.ctx;

  if (config.roster.importOnBoot && config.roster.source !== 'none') {
    roster.importRoster().then((r) => {
      // eslint-disable-next-line no-console
      console[r.ok ? 'log' : 'warn'](r.ok ? `inscritos importados (${r.source}): ${r.imported}` : `importação de inscritos falhou: ${r.error}`);
    });
  }
  setInterval(() => sessions.purgeExpired().catch(() => {}), 3600_000).unref();

  app.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`ubn-app-api ouvindo em http://localhost:${config.port}/api/v1  (banco: ${config.databaseUrl.split(':')[0]})`);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
