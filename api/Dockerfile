FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# Instala as dependências e, no fim, apaga o que só serve para instalar:
# compiladores, e o npm, o yarn e o corepack da imagem do Node. Eles não rodam
# na API, mas trazem bibliotecas próprias que o Trivy aponta como vulneráveis
# (ex.: brace-expansion, picomatch, sigstore). A API roda só com "node".
# O "apt-get upgrade" aplica as correções de segurança do Debian (bookworm-security)
# que ainda não chegaram à imagem base do Node; sem ele o Trivy acusa CVEs
# já corrigidas (ex.: libpam, zlib, libzstd). A regra do Semgrep abaixo recomenda
# esperar a imagem base atualizar; aqui a correção não pode esperar.
# nosemgrep: dockerfile.best-practice.avoid-apt-get-upgrade
RUN apt-get update && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends g++ make python3 \
 && npm ci --omit=dev --ignore-scripts && npm rebuild sqlite3 && npm cache clean --force \
 && apt-get purge -y g++ make python3 && apt-get autoremove -y && apt-get clean && rm -rf /var/lib/apt/lists/* \
 && rm -rf /root/.npm /tmp/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY src ./src
COPY scripts ./scripts
# Usuário sem privilégios (o "node" da imagem oficial, uid 1000).
USER 1000:1000
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["sh", "-c", "node scripts/migrate.js && node src/server.js"]
