# App Feira UBN — módulo de melhorias

Sistema **separado** do `fair-monitor` (que continua intacto) com as funcionalidades novas da feira:

| # | Funcionalidade | Onde |
|---|---|---|
| 1 | Acesso ao evento por **QR Code** (com hash, sem dados visíveis) | Participante mostra → staff lê na portaria |
| 2 | Cadastro de participante; empresa **solicita** e um funcionário **aprova ou recusa** | App + API |
| 3 | Vitrine de empresas aprovadas com descrição | Participante |
| 4 | **Lista de interesse**: empresa lê o QR no estande e recebe o contato | Empresa |
| 5 | **LinkedIn** opcional no perfil do participante | Participante |
| 6 | **Dashboard**: empresas, participantes, faltas, movimento por dia e por hora | Staff |

**Entrega 2:**

| # | Funcionalidade | Onde |
|---|---|---|
| 7 | **Mapa do evento**: planta com os estandes, por onde a pessoa já passou e anotações pessoais | Participante (aba Mapa); staff posiciona os estandes |
| 8 | **Missões (gamificação)**: o staff cadastra (ex.: "visite 5 estandes"); o progresso vem dos QR lidos; prêmio entregue no balcão, uma vez por pessoa | Participante (aba Missões); staff (aba Missões e balcão de prêmios) |
| 9 | **Funcionários da empresa**: a conta principal cadastra nome, cargo, e-mail, usuário e senha; cada funcionário entra com login próprio e usa a área da empresa | Empresa → Funcionários |
| 10 | **Sorteios por empresa** entre os interessados; 1 ou mais por vez; quem foi sorteado fica "já premiado" e não entra de novo | Empresa (aba Sorteios) |
| 11 | **Exportação CSV e Excel com senha** (participantes e interessados), sem credenciais; senha aleatória de 16 caracteres mostrada só no download | Empresa e staff |
| 12 | **Termo de Aceite** de uso, armazenamento e compartilhamento: obrigatório nos cadastros e pedido no primeiro login (ou quando o texto mudar) | Todas as contas |

```
 ┌──────────── app Flutter (mobile/) ────────────┐
 │ participante · empresa · staff (um app só,    │
 │ a tela muda pelo papel da conta)              │
 └───────────────┬───────────────────────────────┘
                 │ HTTPS + Bearer token  (/api/v1)
 ┌───────────────▼───────────────────────────────┐
 │ ubn-app-api (api/) — Node 20+, Express,       │
 │ Sequelize (ORM)                               │──► SQLite (dev/testes)
 │                                               │──► PostgreSQL (produção)
 └───────┬───────────────────────┬───────────────┘
         │ lê (somente leitura)  │ POST /api/stands/:token/visits
 ┌───────▼──────────┐   ┌────────▼──────────────┐
 │ BigQuery (gold   │   │ fair-monitor (atual): │
 │ Sympla) ou banco │   │ relatório, prêmios,   │
 │ do fair-monitor  │   │ sorteio, panorama     │
 └──────────────────┘   └───────────────────────┘
```

## Qual banco usar

| Ambiente | Banco | Por quê |
|---|---|---|
| Desenvolvimento e testes | **SQLite** (`DATABASE_URL=sqlite:./dev.sqlite`) | Zero instalação, um arquivo, banco em memória nos testes. |
| Produção | **PostgreSQL** (recomendado: **Cloud SQL**, já que a UBN usa Google Cloud) | Na feira, dezenas de celulares (portarias e estandes) gravam ao mesmo tempo. O SQLite aceita um escritor por vez e fica preso a um arquivo numa VM. O Postgres tem concorrência real, backup gerenciado e réplicas. |
| Não usar como banco do app | BigQuery | É um data warehouse: latência alta por consulta, cota de DML e sem chave única. Continua servindo como **fonte** dos inscritos e para análises depois do evento. |

O ORM é o **Sequelize**: o mesmo código e as mesmas migrações rodam nos dois bancos. Trocar de banco é só trocar a `DATABASE_URL`. A suíte de testes roda em SQLite e em PostgreSQL 16 (mais de 120 testes passando em cada um).

## Rodar em localhost (Windows, PowerShell)

Pré-requisitos: Node.js 22+ e Flutter 3.47.3 (com Android Studio ou um celular Android).

```powershell
# 0) Uma vez, na raiz do repositório: instala os hooks de git (Husky)
npm install

# 1) API
cd api
npm install
copy .env.example .env
npm run seed:dev        # cria dev.sqlite com dados fictícios e logins de teste
npm run dev             # http://localhost:3001/api/v1
```

Logins criados pelo seed (senha `senha12345`):

| E-mail | Papel |
|---|---|
| `staff@ubn.dev` | funcionário (portaria, aprovação, missões, painel) |
| `empresa@ubn.dev` | empresa aprovada (conta principal) |
| `joao.acme` (usuário) | funcionário da Acme, cadastrado pela empresa |
| `pendente@ubn.dev` | empresa aguardando aprovação |
| `ana@ubn.dev` | participante |
| `incompleto@ubn.dev` | participante de conta antiga, sem etnia, CPF e telefone: o app pede esses dados antes do termo |

No primeiro login de cada conta o app mostra o **Termo de Aceite**. O seed também cria:
- 120 participantes fictícios com conta e termo já aceito, todos com nome, e-mail, CPF e telefone diferentes (entram com `nome.sobrenome@example.com`, mesma senha);
- 10 inscritos do Sympla sem conta no app (aparecem só no mailing do staff);
- 3 missões e os 8 estandes posicionados no mapa (sem imagem de planta: aparece uma grade; o staff define a imagem em Painel → Mapa do evento). Nenhuma empresa começa com permissão de mailing.

A Ana já tem uma entrada e 2 estandes visitados, que aparecem sozinhos no mapa dela.

**E-mails em desenvolvimento.** Sem SMTP configurado, a API não envia nada: grava cada e-mail (por exemplo, o QR Code do cadastro) como arquivo `.eml` em `api/mail-outbox/`. Abra no Outlook ou no Thunderbird para ver o que o participante receberia. Para enviar de verdade, preencha `SMTP_URL` no `.env` (veja o `.env.example`).

Para recriar o banco do zero (por exemplo, depois de mudar o seed): apague `api/dev.sqlite` e rode `npm run seed:dev` de novo.

```powershell
# 2) App
cd ..\mobile
.\setup_platforms.ps1 -AllowCleartext   # gera android/ e ios/, com câmera, rede e http (só dev local)
flutter run --dart-define=API_URL=http://10.0.2.2:3001/api/v1
```

- **Emulador Android:** `10.0.2.2` é o localhost do seu PC.
- **Celular físico:** use o IP do PC na rede Wi-Fi, por exemplo `http://192.168.0.15:3001/api/v1`. Libere a porta 3001 no firewall do Windows.
- **No emulador sem câmera:** use o botão **"Digitar código"** no leitor e cole o conteúdo do QR (`UBN1.…`). Para obter um QR válido, faça login como `ana@ubn.dev` e chame `GET /me/qr`, ou copie o código da tela do participante.

### Ambiente igual ao de produção (PostgreSQL)

```powershell
copy .env.example .env        # preencha QR_SECRET e BOOTSTRAP_STAFF_PASSWORD
docker compose up --build     # na raiz: Postgres 16 + API na porta 3001
```

## Segurança do QR Code

O QR contém só `UBN1.` seguido de 43 caracteres, por exemplo `UBN1.H5m5bWsdQsbdTXQGJZpsIEdWn8ITw-HXdjaTOF38fpw`.

- **Nada legível.** O conteúdo é `HMAC-SHA256(QR_SECRET, "qr|<id interno>|<nonce aleatório de 128 bits>")`. Quem escanear com a câmera do celular vê só esse texto: nenhum nome, e-mail, CPF ou número de inscrição.
- **Não dá para forjar.** Sem o `QR_SECRET`, que existe só no servidor, é impossível montar o QR de outra pessoa ou "chutar" um válido.
- **O banco não guarda o QR.** Ele guarda o nonce e `HMAC(QR_SECRET, conteúdo)`. Quem vazar o banco continua sem conseguir gerar QRs.
- **Revogável.** Em "Gerar novo QR Code", o anterior para de funcionar na hora (celular perdido, print compartilhado).
- **Só quem deve consegue ler.** Só funcionários (portaria) e empresas **aprovadas** (estandes) resolvem um QR na API. Qualquer falha responde o mesmo `404 qr_invalid`, para não revelar se o código existiu.
- **Compartilhamento é condição do evento (Termo de Aceite v3).** A empresa que lê o QR recebe nome, universidade, curso, e-mail, telefone e LinkedIn. Não existe mais a opção "compartilhar meu contato": o termo avisa em destaque (LGPD art. 9º, § 3º) que participar implica compartilhar, e quem não aceita não participa.
- **Sem termo atual, sem evento.** A portaria (`/staff/checkins`) e os estandes (`/company/scans`) recusam com `403 terms_not_accepted` o QR de quem não aceitou a versão atual do termo; a mensagem pede para a pessoa abrir o app e aceitar.
- **QR por e-mail uma vez só.** A API manda **um** e-mail com o QR (no corpo, mais PNG e PDF anexos) logo depois do **primeiro aceite do Termo de Aceite**: no cadastro (que já inclui o aceite) ou, para contas antigas e cadastros completados depois, no primeiro login em que a pessoa aceita o termo. A coluna `participants.qr_emailed_at` garante que não sai de novo (nem com termo novo, novo login ou QR novo). Sem SMTP configurado nada é marcado, e o envio acontece no próximo primeiro aceite. No app, a aba QR Code salva o QR em imagem ou PDF a qualquer momento.
- **Primeiro acesso em ordem.** Participante com dado obrigatório faltando (conta antiga ou importação incompleta) recebe `403 profile_incomplete` em tudo e o app mostra "Complete seu cadastro" (`POST /me/complete-profile`); depois vem o Termo de Aceite. Quem toca em "Não aceito" recebe um agradecimento e volta ao login; o QR só existe para quem tem cadastro completo e termo aceito.
- **Print repassado não multiplica entradas.** A entrada é única por pessoa por dia, e o staff vê nome e curso para conferir.

Outros cuidados:
- Senhas com scrypt.
- Sessão por token opaco, guardado só como SHA-256.
- Login que não revela se o e-mail existe.
- Rate limit em login e cadastro: 20 tentativas a cada 15 min **por conta** (contra força bruta) e um teto por IP (`AUTH_IP_LIMIT`, padrão 1000). Contar por conta, e não por IP, é o que deixa a feira inteira entrar pelo mesmo Wi-Fi. As leituras de QR e as exportações também contam por conta (cada leitor tem o seu limite).
- CPF guardado de duas formas: um HMAC (para achar e vincular a inscrição do Sympla) e uma cópia cifrada com AES-256-GCM (chave derivada de `PII_SECRET` por HKDF), que só é decifrada na hora de gerar o mailing. A API nunca devolve o CPF ao app. **Não troque `PII_SECRET` depois de ir para produção**: os CPFs já cifrados deixariam de abrir.
- Etnia (raça/cor, categorias do IBGE) é dado sensível (LGPD art. 11): autodeclarada, com opção "Prefiro não informar", e coberta por consentimento específico no Termo de Aceite.
- CNPJ validado pelos dígitos verificadores.
- LinkedIn aceito só com domínio `linkedin.com`.
- Exportação CSV protegida contra injeção de fórmulas.
- Token no app guardado no Keystore/Keychain.

## Integração com o sistema atual

Nada no `fair-monitor` precisa ser alterado.

| Integração | Configuração | O que faz |
|---|---|---|
| Inscritos do **BigQuery** | `ROSTER_SOURCE=bigquery` + credencial | Lê a mesma tabela gold do Sympla. É **upsert** pelo número da inscrição: o que a pessoa editou no app (LinkedIn, consentimento) nunca é apagado. |
| Inscritos do **banco do fair-monitor** | `ROSTER_SOURCE=fair-monitor-sqlite` + `FAIR_MONITOR_DB_PATH` | Mesma coisa, lendo o SQLite dele em modo somente leitura. Útil para testes sem acesso ao BigQuery. |
| **Estandes** do fair-monitor | `POST /staff/integrations/fair-monitor/import-stands` | As 25 empresas viram empresas aprovadas, com o token do estande. |
| **Visitas** no fair-monitor | `FAIR_MONITOR_URL` | Cada leitura de QR de uma empresa vira visita no fair-monitor, então relatório, CSV, prêmios, sorteio e panorama continuam funcionando lá. O envio roda em segundo plano (a resposta ao estande não espera). Se falhar, a leitura não se perde: dá para reenviar com `POST /staff/integrations/fair-monitor/retry`. **O fair-monitor precisa estar com `VISITS_OPEN=1`**; com a captura fechada ele recusa (HTTP 410) e as leituras ficam `failed` até você reabrir e rodar o reenvio. |

**Cadastro do participante.** Campos obrigatórios: nome, etnia, curso, e-mail, CPF (com dígitos verificadores) e telefone; universidade e LinkedIn são opcionais. Um CPF só pode ter uma conta. No perfil, os obrigatórios podem ser trocados, mas não apagados.

**Vínculo da inscrição.** Quem já se inscreveu pelo Sympla e cria a conta no app com o mesmo e-mail tem o CPF comparado ao HMAC importado. Se conferir, a conta herda o número da inscrição e o histórico; se não conferir, o cadastro é recusado.

**Mailing do evento.** O staff exporta todos os participantes (nome, etnia, curso, e-mail, CPF, telefone e mais), com a coluna "Aceitou o termo atual". Empresas só exportam o mailing se a organização liberar em *Empresas → Permissões de mailing* (checkbox por empresa; toda empresa começa sem permissão), e recebem todos os participantes que aceitaram o termo atual (inscritos do Sympla que nunca entraram no app ficam de fora).

**Mapa do participante.** Um estande aparece como visitado sozinho quando a empresa lê o QR da pessoa (é a mesma informação da lista de interesse). Não há marcação manual de "visitado"; a pessoa só pode marcar "quero visitar" e escrever anotações.

**Teste ponta a ponta feito com o fair-monitor real:**
1. A API importou os 25 estandes e os inscritos.
2. Um participante vinculou a conta pelo CPF.
3. A DHL leu o QR e recebeu nome, e-mail e LinkedIn.
4. A visita apareceu no relatório da DHL no fair-monitor.

## API (`/api/v1`)

| Método e rota | Quem | Função |
|---|---|---|
| `POST /auth/login` | todos | `{login, password}` (e-mail ou usuário) → `{token, account}`; `account.termsAccepted` diz se falta aceitar o termo |
| `GET /auth/terms` | público | texto e versão do Termo de Aceite |
| `GET /me/terms` · `POST /me/terms/accept` | logado | ver/aceitar o termo (sem aceite, as demais rotas respondem `403 terms_required`) |
| `POST /auth/register/participant` | público | cadastro: `name, ethnicity, course, email, cpf, phone` obrigatórios; `university` opcional |
| `POST /auth/register/company` | público | solicitação de empresa (fica `pending`) |
| `POST /auth/logout` · `GET /me` · `POST /me/password` | logado | sessão e conta |
| `GET /me/qr` · `POST /me/qr/rotate` | participante | QR de entrada / gerar novo (o anterior, inclusive o do e-mail do cadastro, para de valer) |
| `GET /me/qr/file?format=png\|pdf` | participante | QR em arquivo (base64), para salvar ou imprimir |
| `POST /me/complete-profile` | participante (antes do termo) | completa os obrigatórios que faltam: `ethnicity, course, phone` e `cpf` se ainda não houver |
| `PATCH /me/profile` | participante | LinkedIn, telefone, curso, etnia; `cpf` uma única vez (contas antigas) |
| `GET /me/activity` | participante | entradas e estandes que leram o QR |
| `GET /me/stands` · `PUT /me/stands/:companyId` | participante | mapa: estandes, `visited` automático (QR lido no estande), "quero visitar" e anotações |
| `GET /me/missions` | participante | missões com progresso e prêmio retirado |
| `GET /event/map` | logado | planta do evento e posição dos estandes |
| `GET /companies` · `GET /companies/:id` | público | vitrine (só aprovadas) |
| `POST /company/scans` | empresa aprovada | lê o QR e adiciona à lista de interesse |
| `GET /company/interests` · `PATCH`/`DELETE /company/interests/:id` | empresa | lista de interesse (com "já premiado" e quem leu), notas |
| `GET`/`POST /company/members` · `PATCH /company/members/:id` · `POST /company/members/:id/password` | conta principal da empresa | funcionários: cadastrar, desativar/reativar, nova senha |
| `GET`/`POST /company/raffles` | empresa | sorteios (`{title, prize, count}`) e histórico |
| `POST /company/exports` | empresa | `{format: xlsx\|csv, dataset: interests\|participants}` → arquivo em base64 + senha (só nesta resposta). `participants` = mailing do evento, só com permissão (403 `mailing_not_allowed`) |
| `GET`/`PATCH /company/profile` | empresa | descrição, site, telefone |
| `GET /staff/companies?status=` | staff | solicitações e empresas |
| `POST /staff/companies/:id/approve` · `/reject` | staff | aprovar ou recusar (recusa exige motivo) |
| `PUT /staff/companies/mailing-access` | staff | `{companyIds: [...]}`: lista final de empresas aprovadas que podem exportar o mailing (as demais perdem a permissão) |
| `POST /staff/companies` · `PATCH /staff/companies/:id` · `POST /staff/companies/:id/accounts` | staff | cadastrar empresa **já aprovada** (com `account: {email, password}` opcional para criar o login da conta principal na mesma hora), editar (inclusive o token do fair-monitor) e dar login a empresas |
| `POST /staff/checkins` | staff | QR na portaria (uma entrada por pessoa por dia) |
| `GET`/`PUT /staff/event-days` | staff | dias da feira |
| `GET /staff/dashboard` · `/dashboard/hourly?day=` · `/absent?day=` | staff | painel, movimento por hora, quem faltou |
| `GET /staff/participants?q=` | staff | busca (pessoa sem celular na portaria) |
| `POST /staff/accounts` | staff | novo funcionário |
| `GET`/`POST /staff/missions` · `PATCH`/`DELETE /staff/missions/:id` · `GET /staff/missions/:id/completions` | staff | missões e quem concluiu |
| `POST /staff/rewards/lookup` · `POST /staff/missions/:id/redeem` | staff | balcão de prêmios (pelo QR do participante) |
| `PUT /staff/event-map` · `PATCH /staff/companies/:id {mapX, mapY}` | staff | imagem da planta e posição dos estandes |
| `POST /staff/exports` | staff | `{dataset: participants\|interests, format}` → arquivo protegido + senha |
| `POST /staff/integrations/...` | staff | importações e reenvio ao fair-monitor |

As leituras (`/staff/checkins` e `/company/scans`) são **idempotentes** pelo `clientKey` gerado no celular. O app guarda leituras feitas sem internet e reenvia depois, sem duplicar.

## Qualidade e segurança (DevSecOps)

Tudo roda sozinho no GitHub Actions; o passo a passo de cada ferramenta está em [docs/CI-CD.pdf](docs/CI-CD.pdf).

**Na sua máquina (hooks de git, depois do `npm install` na raiz):**
- `pre-commit`: ESLint (com correção automática) e Prettier na API, `dart format` no app, só nos arquivos do commit. Erro de lint bloqueia o commit.
- `commit-msg`: a mensagem precisa seguir o Conventional Commits (`feat(api): ...`, `fix: ...`).
- `pre-push`: lint completo e testes da API. Em emergência, `git push --no-verify` (o CI roda tudo de novo).

**Comandos úteis (em `api/`):**

| Comando | O que faz |
|---|---|
| `npm run lint` · `npm run lint:fix` | ESLint (lógica, boas práticas de Node e regras de segurança) |
| `npm test` | todos os testes (unidade, propriedade/fuzzing, permissões, fluxos) |
| `npm run test:coverage` | testes + cobertura; falha abaixo de 90% das linhas, 80% dos ramos ou 85% das funções |
| `npm run test:mutation` | mutation testing (Stryker); falha abaixo de 70% |
| `npx prettier --write .` (na raiz) | formata JS, JSON e YAML |

**No CI (`.github/workflows/`):**

| Workflow | Quando | O que roda |
|---|---|---|
| `ci.yml` (CI/CD) | todo push e pull request | Prettier, ESLint, commitlint, testes + cobertura (SQLite e PostgreSQL), `dart format`/`flutter analyze`/`flutter test`, Semgrep, hadolint, actionlint, zizmor, gitleaks, osv-scanner; depois, o deploy. Os testes da API e do app só rodam quando a parte deles muda |
| `deploy-api.yml` (Deploy) | chamado pelo CI/CD ou à mão | só o que mudou: imagem da API (com cache) e/ou do site (Flutter web + Caddy), Trivy, ECR (mantém 5 imagens de cada), EC2 (SSM), backup diário no S3, confere `/health` e o site |
| `security.yml` | segunda-feira de madrugada ou à mão | DAST (Schemathesis + OWASP ZAP), Trivy (imagem e configuração), Stryker |

**Teste de carga (k6):** simula o pico da feira (participantes com o app aberto, portaria e estandes lendo QR) e falha se mais de 1% das requisições der erro ou se as respostas ficarem lentas. Só contra o ambiente local, com o seed:

```powershell
# instale o k6 uma vez: winget install k6 --source winget
cd api; npm run seed:dev; npm start          # terminal 1
k6 run loadtest/feira.js                      # terminal 2, na raiz do repositório
k6 run -e PARTICIPANTES=1000 -e SUBIDA=2m loadtest/feira.js   # mais gente
```

Pare e suba a API de novo entre uma rodada e outra: os limites de requisição ficam na memória e acumulam. Resultado de referência (1 núcleo de CPU, SQLite): 1000 pessoas chegando em 2 minutos e 240 leituras de QR por minuto, sem erros; 95% dos logins em menos de 60 ms e das telas em menos de 40 ms. O gargalo é o login (o hash da senha usa cerca de 40 ms de CPU): cerca de 20 logins por segundo por núcleo.

Toda rota da API precisa estar em `api/openapi.yaml` e na matriz de permissões (`api/test/authz-matrix.test.js`): o teste falha se faltar.

**Onde ver a cobertura de testes:**
- **No GitHub:** **Actions → CI/CD →** abra a execução → role a página **Summary** até "Cobertura de testes": o total e, em "Por arquivo", uma tabela do arquivo menos coberto ao mais coberto (API e app). O arquivo `lcov.info` fica em **Artifacts** (`cobertura-api`, `cobertura-app`) para abrir em ferramentas como a extensão Coverage Gutters do VS Code.
- **Na sua máquina:** `npm run test:coverage` (em `api/`) imprime a tabela por arquivo no final; no app, `flutter test --coverage` gera `mobile/coverage/lcov.info`.

## Produção (resumo)

> Passo a passo completo de GitHub + AWS (EC2 + RDS ou banco na EC2, backup no S3, deploy automático da API e do site): **[DEPLOY.md](DEPLOY.md)**.

O app Flutter também roda no navegador: o deploy publica o site em `https://SEU_DOMINIO` e a API em `https://SEU_DOMINIO/api/v1`, no mesmo servidor (sem CORS). No navegador, sem `API_URL`, o app usa o próprio domínio de onde foi aberto.


1. Crie um PostgreSQL (Cloud SQL) e defina `DATABASE_URL`, `DATABASE_SSL=1`, `NODE_ENV=production` e `QR_SECRET` (gere com `openssl rand -hex 32`).
2. Rode `npm run db:migrate` e `npm run create-staff -- email@ubn.org "Nome"`. Ou suba pelo `Dockerfile`, que já migra no início.
3. Coloque a API atrás de HTTPS (Cloud Run, ou nginx/Caddy com `TRUST_PROXY=1`).
4. Gere o app com `flutter build apk --dart-define=API_URL=https://SEU-DOMINIO/api/v1` e gere `android/` com `.\setup_platforms.ps1` **sem** `-AllowCleartext` (o padrão não libera http).

## Limitações conhecidas e próximos passos

- **O app Flutter não foi compilado no ambiente em que foi escrito** (sem acesso ao pub.dev). Na entrega 2 o código foi verificado com o analisador do Dart contra o código-fonte real do Flutter, com as regras do `flutter_lints` (zero avisos); os pacotes de terceiros foram simulados. Rode `flutter pub get`, `flutter analyze` e `flutter test` na primeira execução. A API foi testada de verdade (SQLite e PostgreSQL).
- **CSV com senha** vai dentro de um `.zip` AES-256: o descompactador nativo do Windows não abre; use 7-Zip, WinRAR, PeaZip ou Keka. O Excel abre direto, pedindo a senha.
- **Sorteios:** "já premiado" vale por empresa (cada empresa premia a mesma pessoa no máximo uma vez). Se a regra for "um prêmio por pessoa no evento inteiro", mude o índice único de `raffle_winners` para só `participant_id`.
- **Termo de Aceite:** o texto em `api/src/legal/terms.js` é um modelo; a organização deve revisá-lo com o jurídico. Ao mudar o texto, troque `TERMS_VERSION` e todos aceitam de novo no próximo acesso.
- **Sem confirmação de e-mail nem "esqueci a senha".** Recomendado antes da produção. Um staff pode criar a conta de novo, se preciso.
- **Imagem Docker não foi construída** neste ambiente (sem acesso ao registry). O Dockerfile é padrão Node 22.
- **Vulnerabilidades do `npm audit`** (`tar`, `@tootallnate/once`): vêm da cadeia de *build* do `sqlite3` e só rodam na instalação. Em produção com Postgres, dá para remover o `sqlite3` das dependências.
- **Migrações:** a `001` cria o schema a partir dos models; a `002-melhorias-entrega-2.js` adiciona as colunas e tabelas da entrega 2, a `003-cadastro-e-mailing.js` o CPF cifrado, a etnia e a permissão de mailing, e a `004-qr-email-unico.js` a marcação do e-mail do QR, sempre num banco que já existe (rodam sozinhas no boot do Docker ou com `npm run db:migrate`). Cada mudança futura vira um arquivo novo em `api/src/db/migrations/`.
