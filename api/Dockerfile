FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
 && npm ci --omit=dev --ignore-scripts && npm rebuild sqlite3 && apt-get purge -y python3 make g++ && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
COPY src ./src
COPY scripts ./scripts
USER node
EXPOSE 3001
CMD ["sh", "-c", "node scripts/migrate.js && node src/server.js"]
