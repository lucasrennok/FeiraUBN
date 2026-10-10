# ubn-app-api

API do app UBN. Documentação completa, endpoints e decisões no [README da raiz](../README.md).

```bash
npm install
cp .env.example .env
npm run seed:dev     # dados fictícios (SQLite)
npm run dev          # http://localhost:3001/api/v1
npm test             # SQLite em memória
TEST_DATABASE_URL=postgres://user@localhost:5432/ubn_test npm test   # mesma suíte em PostgreSQL
```
