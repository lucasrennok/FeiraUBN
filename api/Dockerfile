FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
 && npm ci --omit=dev --ignore-scripts && npm rebuild sqlite3 && npm cache clean --force \
 && apt-get purge -y python3 make g++ && apt-get autoremove -y && apt-get clean && rm -rf /var/lib/apt/lists/* \
 && rm -rf /root/.npm /tmp/*
COPY src ./src
COPY scripts ./scripts
# Usuário sem privilégios (o "node" da imagem oficial, uid 1000).
USER 1000:1000
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["sh", "-c", "node scripts/migrate.js && node src/server.js"]
