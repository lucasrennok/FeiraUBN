# Deploy: GitHub + AWS

Depois de configurado, todo `git push` na `master` roda o pipeline **CI/CD** (`.github/workflows/ci.yml`):

- **CI:** formatação e lint, testes da API (SQLite e PostgreSQL) com cobertura mínima, testes do app Flutter, análise de segurança do código (Semgrep), dos workflows (zizmor, actionlint), do Dockerfile (hadolint), segredos (gitleaks) e dependências vulneráveis (osv-scanner).
- **CD:** se **tudo** passar, publica só o que mudou: a **API** (push em `api/` ou `deploy/aws/`) e/ou o **site** (o app Flutter compilado para web, push em `mobile/`). As imagens passam pelo Trivy antes de ir para a AWS.

Toda segunda-feira (ou quando você pedir) o workflow **Segurança** roda o DAST (Schemathesis e OWASP ZAP atacando a API de verdade), o Trivy na imagem e na configuração e o mutation testing (Stryker). O documento `docs/CI-CD.pdf` explica cada ferramenta.

```
GitHub (push na master)
   │  GitHub Actions ── OIDC (sem chave da AWS guardada no GitHub)
   ▼
Amazon ECR (imagens api-* e web-*) ──► EC2 (Docker: API + Caddy com o site e HTTPS) ──► RDS PostgreSQL
                                          ▲ atualizada via SSM Run Command          (ou Postgres na EC2
                                          │ (sem SSH, porta 22 fechada)              + backup diário no S3)
App (APK) e navegador ── https://seu-dominio  (site em /, API em /api/v1)
```

Os testes pesados (fuzzing, DAST, mutation testing) rodam só nas máquinas temporárias do GitHub Actions, contra uma cópia descartável da API. **A AWS só recebe imagens prontas e já verificadas**: não há processamento de CI na EC2.

**Por que EC2 + RDS?**
- É o caminho mais simples e barato para um evento com algumas centenas ou milhares de pessoas.
- Cabe no plano gratuito/créditos para contas novas.
- O App Runner, que seria o caminho "fácil", [não aceita mais clientes novos](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html). O substituto indicado pela AWS é o **ECS Express Mode** (veja o fim deste guia), que custa mais por causa do load balancer.

> **Região:** use `sa-east-1` (São Paulo) para menor latência na feira. Se trocar, troque também nos arquivos de `deploy/aws/iam/`.

---

## Parte 1 — Subir o código para o GitHub

1. Crie um repositório **privado** em <https://github.com/new>, por exemplo `ubn-app`. Não marque "Add README".
2. No PowerShell, dentro da pasta `ubn-app` (a que tem `api/`, `mobile/` e `deploy/`):

   ```powershell
   git init
   git add .
   git status        # confira: NÃO pode aparecer nenhum .env, *.sqlite ou node_modules
   git commit -m "App Feira UBN: API + app Flutter + deploy AWS"
   git branch -M master
   git remote add origin https://github.com/SEU_USUARIO/ubn-app.git
   git push -u origin master
   ```

3. Em **Actions**, o workflow **CI/CD** já roda.
   - Se ele ficar verde, o código passou em todas as verificações.
   - O APK é gerado só quando você pede: **Actions → CI/CD → Run workflow** (opção "Gerar o APK"); ele aparece em **Artifacts → ubn-app-apk**.
   - O job **Deploy da API** fica pulado até você terminar a Parte 2 e criar a variável `AWS_DEPLOY_ROLE_ARN`. Isso é esperado.

---

## Parte 2 — Preparar a AWS (uma vez só)

### 2.1 Conta e segurança básica

1. Crie a conta em <https://aws.amazon.com/free>. Contas novas recebem créditos e um plano gratuito por tempo limitado ([detalhes do plano](https://dev.classmethod.jp/en/articles/try-new-aws-free-tier-2025/)).
2. Ative **MFA no usuário root** e passe a usar um usuário administrador do IAM (ou o IAM Identity Center) no dia a dia.
3. **Alerta de gastos (faça antes de criar qualquer recurso).** Veja primeiro qual é o seu plano em **Billing and Cost Management → Home** (ou **Free Tier**):
   - **Plano gratuito (Free plan):** a AWS não cobra nada, mas a conta **é fechada** quando os créditos acabam ou quando passam 6 meses, e os recursos são apagados depois de 90 dias. Anote a **data de fim do plano**: se a feira for depois dela, você vai precisar mudar para o plano pago antes. O alerta abaixo serve para ver os créditos sendo gastos.
   - **Plano pago:** o alerta avisa antes de a fatura crescer.

   Para criar o alerta:
   1. **Billing and Cost Management → Budgets → Create budget**.
   2. Plano pago: escolha o modelo **Zero spend budget** (avisa no primeiro centavo cobrado), coloque seu e-mail e crie.
   3. Os dois planos: crie outro, **Customize (advanced) → Cost budget**, período **Monthly**, valor **US$ 5** (ou o que quiser gastar por mês).
      - Em **Advanced options**, **desmarque "Credits"** (e "Refunds"). Sem isso, o crédito "paga" tudo e o orçamento mostra US$ 0 mesmo com recursos ligados.
   4. Alertas: **50%** e **80% do valor real (Actual)** e **100% do previsto (Forecasted)**, todos para o seu e-mail.
   5. Em **Billing preferences**, deixe ligado **Receive AWS Free Tier alerts**: avisa quando um serviço chega perto do limite gratuito.

   O alerta só avisa, não desliga nada. Ao receber um e-mail, confira em **Cost Explorer → Service** o que está gastando.
4. Selecione a região **América do Sul (São Paulo) — sa-east-1** no canto superior direito.

### 2.2 Repositório de imagens (ECR)

**ECR → Create repository** → nome `ubn-app-api`, privado → Create.

O mesmo repositório guarda as imagens da API (`api-<commit>`) e do site (`web-<commit>`). O deploy aplica sozinho a regra de ciclo de vida `deploy/aws/ecr-lifecycle-policy.json`: **mantém só as 5 imagens mais recentes de cada** (o suficiente para voltar versões) e apaga o resto, para não acumular armazenamento pago. Para conferir: **ECR → ubn-app-api → Lifecycle policy**.

### 2.3 Banco PostgreSQL: RDS ou na própria EC2

Escolha um:

- **RDS (recomendado para o dia do evento):** backups automáticos, mais robusto. Depois que os créditos/plano gratuito acabam, é o item mais caro da conta.
- **Postgres na própria EC2 (mais barato):** custo zero de banco; pule este passo e, no `.env` (passo 2.7), use a opção (b) com `COMPOSE_PROFILES=localdb`. Sem os backups automáticos do RDS, **configure o backup no S3 (passo 2.9)**. Dá para começar assim nos testes e migrar para o RDS antes da feira (com um backup e um restore, veja "Backup no S3").

**RDS → Create database:**

| Campo | Valor |
|---|---|
| Engine | PostgreSQL 16 |
| Template | Free tier (ou Dev/Test) |
| DB instance identifier | `ubn-db` |
| Master username | `ubn_admin` |
| Senha | forte; guarde num gerenciador de senhas |
| Instance class | `db.t4g.micro` |
| Storage | 20 GB gp3 |
| Public access | **No** (o banco fica acessível só dentro da AWS) |
| VPC security group | criar novo: `ubn-db-sg` |
| Additional configuration → Initial database name | `ubn_app` |
| Automated backups | ligado (7 dias) |

Quando ficar "Available", copie o **Endpoint**, algo como `ubn-db.xxxx.sa-east-1.rds.amazonaws.com`.

### 2.4 Papel IAM da EC2

**IAM → Roles → Create role → AWS service → EC2.**
- Políticas: `AmazonSSMManagedInstanceCore` (para o deploy e o terminal pelo navegador) e `AmazonEC2ContainerRegistryReadOnly` (para baixar a imagem).
- Nome: `ubn-ec2-role`.
- Para o backup no S3 (passo 2.9), este papel ganha mais uma política depois.

### 2.5 Servidor (EC2)

**EC2 → Launch instance:**

| Campo | Valor |
|---|---|
| Name | `ubn-api` |
| AMI | Amazon Linux 2023 (**64-bit x86**) |
| Instance type | `t3.micro` (plano gratuito; veja "Tamanho da EC2" abaixo) |
| Key pair | **Proceed without a key pair**: o acesso é pelo Session Manager, sem SSH |
| Network → Security group | criar `ubn-api-sg` com entrada **HTTP 80** e **HTTPS 443** de `0.0.0.0/0`. **Não** abra a porta 22. |
| Advanced details → IAM instance profile | `ubn-ec2-role` |
| Advanced details → User data | cole o conteúdo de `deploy/aws/ec2-user-data.sh` |

**Tamanho da EC2.** É escolhido aqui, no console da AWS (não no deploy):

| Tipo | Memória | Quando usar | No `/opt/ubn/.env` |
|---|---|---|---|
| `t3.micro` | 1 GB | testes e evento pequeno; entra no plano gratuito | padrão (nada a mudar) |
| `t3.small` | 2 GB | evento com mais acessos simultâneos, ou banco na própria EC2 | `API_MEM_LIMIT=1g` `NODE_MAX_HEAP_MB=768` |
| `t3.medium` | 4 GB | evento grande | `API_MEM_LIMIT=2g` `NODE_MAX_HEAP_MB=1536` |

O script de criação (`ec2-user-data.sh`) já cria 1 GB de swap de reserva, e o `docker-compose.prod.yml` limita a memória de cada container para a `t3.micro` não travar. **Para trocar depois:** **EC2 → Instances → ubn-api → Instance state → Stop**, depois **Actions → Instance settings → Change instance type**, escolha o novo tipo e **Start**. O Elastic IP continua o mesmo; ajuste os valores de memória no `.env` e rode `sudo docker compose up -d` na pasta `/opt/ubn`. Os tipos `t4g` (processador Graviton/ARM) são ~20% mais baratos, mas exigem imagens ARM: hoje o deploy gera imagens x86, então fique nos `t3`.

Depois de criar:

1. **IP fixo:** em **EC2 → Elastic IPs → Allocate**, depois **Associate** à instância `ubn-api`. Anote o IP.
   > 💡 **Custo do IP público:** desde 2024 a AWS cobra todo endereço IPv4 público, cerca de US$ 0,005 por hora (≈ US$ 3,60/mês), **ligado ou não** a uma instância. Com a EC2 desligada o Elastic IP continua cobrando. Se for deixar tudo parado por semanas, faça **Release** do IP; ao voltar, aloque outro (**Allocate** → **Associate**) e atualize o DNS (ou o endereço `sslip.io`).
2. **Liberar o banco para a EC2:** em **EC2 → Security Groups → `ubn-db-sg` → Edit inbound rules**, adicione PostgreSQL 5432 com **Source = `ubn-api-sg`** (o security group, não um IP).

### 2.6 Domínio (HTTPS)

O site e a API ficam **no mesmo endereço**: `https://SEU_DOMINIO` abre o site e `https://SEU_DOMINIO/api/v1` é a API (o Caddy separa as rotas; por isso o navegador não precisa de CORS). O app Android de produção só fala com HTTPS. O Caddy emite o certificado sozinho, mas precisa de um nome de domínio:

- **Com domínio próprio** (ex.: `feiraubn.org`): crie um registro **A** (ex.: `feira`) apontando para o Elastic IP. Funciona no Registro.br, no Route 53 ou no Cloudflare (no Cloudflare, use "DNS only", sem a nuvem laranja).
- **Sem domínio, para testar:** use `54-232-10-20.sslip.io`, trocando pelos números do seu Elastic IP com hífens. Ele já resolve para o seu IP.

### 2.7 Segredos na EC2 (`/opt/ubn/.env`)

1. Em **EC2 → selecione `ubn-api` → Connect → Session Manager → Connect**, um terminal abre no navegador.
2. Gere os dois segredos:

   ```bash
   openssl rand -hex 32     # copie: será o QR_SECRET
   openssl rand -hex 32     # copie: será o PII_SECRET
   ```

3. Crie o arquivo de configuração:

   ```bash
   sudo nano /opt/ubn/.env
   ```

4. Cole o conteúdo de `deploy/aws/env.production.example` e preencha `DOMAIN`, o banco (opção (a) RDS ou (b) na EC2), `QR_SECRET`, `PII_SECRET`, `BOOTSTRAP_STAFF_EMAIL` e `BOOTSTRAP_STAFF_PASSWORD`. Se a EC2 não for `t3.micro`, ajuste os valores de memória. Salve com Ctrl+O, Enter e Ctrl+X.
5. Proteja o arquivo:

   ```bash
   sudo chmod 600 /opt/ubn/.env
   ```

> ⚠️ **Guarde o `QR_SECRET` e o `PII_SECRET` num lugar seguro.** Se o `QR_SECRET` mudar, todos os QR Codes já emitidos deixam de valer. Se o `PII_SECRET` mudar, os CPFs já cifrados não abrem mais no mailing.

### 2.7.1 E-mail do QR Code (Amazon SES) — opcional, mas recomendado

No cadastro, a API manda o QR Code de entrada para o e-mail do participante (imagem + PNG + PDF). Sem isso, o app continua funcionando e o participante salva o QR pelo próprio app.

1. **Amazon SES → Configuration → Identities → Create identity**: verifique o **domínio** (registros DNS que o SES mostra) ou, para testar, um **endereço de e-mail**.
2. **SMTP settings → Create SMTP credentials**: o SES gera um usuário e uma senha SMTP (guarde; a senha só aparece uma vez).
3. No `/opt/ubn/.env` da EC2:

   ```
   SMTP_URL=smtp://USUARIO_SMTP:SENHA_SMTP@email-smtp.sa-east-1.amazonaws.com:587
   MAIL_FROM=Feira UBN <nao-responda@seu-dominio.org>
   ```

   O endereço do `MAIL_FROM` precisa ser do domínio (ou o e-mail) verificado. Se a senha tiver `/`, `+` ou `=`, troque por `%2F`, `%2B` e `%3D` na URL.
4. `sudo docker compose restart api`.
5. Conta nova do SES começa no **sandbox**: só envia para e-mails verificados. Para mandar para os participantes, peça **Request production access** no console do SES (a AWS responde em cerca de 1 dia).


### 2.8 Deixar o GitHub entrar na AWS sem senha (OIDC)

1. **IAM → Identity providers → Add provider → OpenID Connect:**
   - Provider URL: `https://token.actions.githubusercontent.com`
   - Audience: `sts.amazonaws.com`
2. **IAM → Policies → Create policy → JSON:** cole `deploy/aws/iam/github-deploy-policy.json` trocando:
   - `SEU_ACCOUNT_ID`: os 12 dígitos no canto superior direito do console;
   - `SEU_INSTANCE_ID`: o ID da EC2, `i-...`.

   Nome: `ubn-github-deploy-policy`.
3. **IAM → Roles → Create role → Custom trust policy:** cole `deploy/aws/iam/github-oidc-trust-policy.json` trocando `SEU_ACCOUNT_ID` e `SEU_USUARIO/ubn-app` (seu usuário e repositório no GitHub).
   - Anexe a `ubn-github-deploy-policy`.
   - Nome: `ubn-github-deploy`.
   - Copie o **ARN** do papel.

O papel só pode ser assumido por **esse** repositório, no ambiente `production`. Ele só consegue enviar a imagem para **esse** ECR e mandar comandos para **essa** EC2.

---

### 2.9 Backup do banco no S3 (recomendado; obrigatório com o banco na EC2)

Um backup completo do banco por dia, compactado, num bucket privado. Os de mais de 30 dias são apagados sozinhos. Um banco do tamanho da feira gera poucos MB por dia: o custo é de centavos.

1. **S3 → Create bucket:** nome único (ex.: `ubn-backups-SEU_ACCOUNT_ID`), região `sa-east-1`, deixe **Block all public access** ligado e **Bucket Versioning** desligado → Create.
2. **Apagar backups antigos:** no bucket, **Management → Create lifecycle rule** → nome `apagar-30-dias`, prefixo `db/`, marque **Expire current versions of objects** = 30 dias → Create. (É a regra de `deploy/aws/s3-backup-lifecycle.json`.)
3. **Permissão da EC2:** **IAM → Policies → Create policy → JSON**, cole `deploy/aws/iam/ec2-backup-s3-policy.json` trocando `SEU_BUCKET_DE_BACKUP`, nome `ubn-ec2-backup-s3`. Depois **IAM → Roles → ubn-ec2-role → Add permissions → Attach policies** → `ubn-ec2-backup-s3`. A EC2 só consegue **enviar** arquivos para `db/` desse bucket (não lê nem apaga).
4. No `/opt/ubn/.env`, preencha `BACKUP_S3_BUCKET=nome-do-bucket`.

O deploy instala o agendamento (`ubn-backup.timer`, todo dia às 03:30 de Brasília). Para testar na hora, pelo Session Manager:

```bash
sudo /opt/ubn/backup.sh              # deve terminar com "Backup enviado: s3://..."
systemctl list-timers ubn-backup.timer
```

**Restaurar um backup** (ex.: migrar do banco na EC2 para o RDS, ou voltar no tempo):

1. Dê à EC2 permissão de **leitura** temporária: na política `ubn-ec2-backup-s3`, troque `"s3:PutObject"` por `["s3:PutObject", "s3:GetObject"]`.
2. Na EC2 (Session Manager), com o `DATABASE_URL` do `.env` apontando para o banco de destino (vazio):

   ```bash
   cd /opt/ubn
   sudo aws s3 cp s3://SEU_BUCKET/db/ubn-AAAAMMDDTHHMMSSZ.sql.gz /tmp/restore.sql.gz
   sudo bash -c 'set -a; . ./images.env; set +a; gunzip -c /tmp/restore.sql.gz | docker compose --profile backup run --rm -T --entrypoint sh backup -c "psql \"\$DATABASE_URL\""'
   sudo rm /tmp/restore.sql.gz
   ```

3. Volte a política para só `s3:PutObject`.

---

## Parte 3 — Ligar o deploy no GitHub

No repositório, em **Settings**:

1. **Environments → New environment →** `production`.
   - Opcional: em "Required reviewers", coloque você mesmo. Assim cada deploy espera sua aprovação.
   - Em **Deployment branches and tags**, escolha **Selected branches and tags** e adicione `master`: só a `master` pode publicar em produção.
2. **Secrets and variables → Actions → Variables → New repository variable:**

| Nome | Exemplo |
|---|---|
| `AWS_REGION` | `sa-east-1` |
| `AWS_DEPLOY_ROLE_ARN` | `arn:aws:iam::123456789012:role/ubn-github-deploy` |
| `EC2_INSTANCE_ID` | `i-0abc123def456` |
| `API_DOMAIN` | `feira.feiraubn.org` (o mesmo `DOMAIN` do `.env`: site e API) |
| `API_URL` | `https://feira.feiraubn.org/api/v1` (usado no build do APK) |

Nenhum desses valores é segredo: a segurança vem do OIDC e das políticas do IAM. Os segredos de verdade ficam só no `/opt/ubn/.env` da EC2.

3. **Primeiro deploy (manual):** **Actions → Deploy → Run workflow**, com **API** e **site** marcados. Depois disso, cada push publica sozinho só o que mudou (API e/ou site), depois de todas as verificações do CI/CD.
4. O último passo confere `https://SEU_DOMINIO/health` e `https://SEU_DOMINIO/`. No navegador: o site abre na raiz, e `/health` mostra `{"ok":true,"db":"postgres",...}`.
5. Entre no app com o `BOOTSTRAP_STAFF_EMAIL`. Pelo app ou pela API você cria outros funcionários e aprova empresas.

### 3.1 Proteger a `master`

Sem proteção, um push direto na `master` publica em produção mesmo que o CI falhe depois, e um `push --force` apaga histórico. A proteção obriga a passar por um pull request com o CI verde.

**Plano necessário:** num repositório **privado**, a proteção de branch (e as regras do environment do passo 1) só funciona com o **GitHub Pro**. Como estudante, você consegue o Pro de graça pelo [GitHub Student Developer Pack](https://education.github.com/pack): entre com o e-mail da PUC e mande a comprovação de matrícula. A aprovação costuma levar alguns dias.

Com o Pro ativo, em **Settings → Rules → Rulesets → New ruleset → New branch ruleset**:

1. **Nome:** `proteger-master`. **Enforcement status:** `Active`.
2. **Target branches → Add target → Include default branch** (a `master`).
3. Marque:
   - **Restrict deletions** e **Block force pushes**.
   - **Require a pull request before merging.** Trabalhando sozinho, deixe "Required approvals" em **0**; com o grupo, coloque **1** para alguém revisar.
   - **Require status checks to pass**, com **Add checks**:
     - `O que mudou?`
     - `Qualidade (Prettier, ESLint, commitlint)`
     - `API (testes + cobertura)`
     - `App Flutter (format, analyze, test)`
     - `SAST (Semgrep, hadolint, actionlint, zizmor)`
     - `Segredos (gitleaks)`
     - `Dependências (osv-scanner)`

     Os nomes só aparecem na busca depois de o CI rodar pelo menos uma vez. Quando um job é pulado porque a parte dele não mudou, o GitHub conta como aprovado.
4. **Bypass list:** deixe vazia. Se quiser uma saída de emergência, adicione **Repository admin** com a opção **For pull requests only**.
5. **Create.**

**Como fica o dia a dia:**

```bash
git switch -c feat/minha-mudanca
# ... commits ...
git push -u origin feat/minha-mudanca
```

No GitHub, abra o pull request. O CI roda e, verde, aparece o botão **Merge**. Depois do merge, o CI roda na `master` e faz o deploy.

---

## Parte 4 — Distribuir o app

- **Navegador (site):** já está no ar em `https://SEU_DOMINIO`, atualizado a cada deploy. Bom para a organização e as empresas usarem no notebook; para os participantes, prefira o app (o login fica guardado com mais segurança no celular).
- **Android:**
  1. Depois de definir `API_URL`, rode **Actions → CI/CD → Run workflow** e baixe o `ubn-app-apk`.
  2. Instale nos celulares da equipe e das empresas (ative "instalar apps desconhecidos").
  3. Para os participantes, prefira a **Play Store**: é preciso uma conta de desenvolvedor Google e assinar o app com uma keystore própria, seguindo a [doc do Flutter](https://docs.flutter.dev/deployment/android).
- **iOS:** precisa de um Mac com Xcode e de uma conta Apple Developer. Gere com `flutter build ipa --dart-define=API_URL=...` e distribua pelo TestFlight.

---

## Operação no dia a dia

Pelo **Session Manager** na EC2:

```bash
cd /opt/ubn
sudo docker compose ps                    # estado dos containers
sudo docker compose logs -f --tail 100 api    # logs da API em tempo real
sudo docker compose restart api           # reinicia a API (ex.: depois de editar o .env)
```

- **Criar outro funcionário:** pelo app (staff) ou com:

  ```bash
  sudo docker compose exec api node scripts/create-staff.js email@ubn.org "Nome"
  ```

- **Importar inscritos do BigQuery:**
  1. Copie a chave **somente leitura** para `/opt/ubn/secrets/bq.json` (`sudo mkdir -p /opt/ubn/secrets`).
  2. No `.env`, coloque `ROSTER_SOURCE=bigquery` e `GOOGLE_APPLICATION_CREDENTIALS=/run/secrets/bq.json`.
  3. Rode `docker compose up -d api` e chame `POST /staff/integrations/roster/import`.
- **Integração com o fair-monitor:**
  - O encaminhamento de visitas precisa que o fair-monitor esteja num endereço público (`FAIR_MONITOR_URL=https://...`).
  - A importação pelo arquivo SQLite (`FAIR_MONITOR_DB_PATH`) só funciona com os dois na mesma máquina. Na nuvem, use a opção do BigQuery.
- **Backups:** com `BACKUP_S3_BUCKET` preenchido, um backup por dia vai para o S3 (passo 2.9). Com RDS, ele também faz o backup automático dele; antes do evento, faça ainda um snapshot manual.
- **Atualizar:** basta `git push` na `master`.
- **Voltar uma versão:** em **Actions → CI/CD**, abra a execução da versão boa e use "Re-run jobs" no job **Deploy na AWS** (ou rode **Deploy → Run workflow** escolhendo o commit). O ECR guarda as 5 últimas versões de cada imagem.

## Antes da feira

1. **Teste de carga** na sua máquina, com o seed (veja "Teste de carga" no README). Não rode contra produção.
2. **Teste de restauração do backup** pelo menos uma vez (passo 2.9).
3. Confira a **data de fim do plano gratuito** da AWS (passo 2.1) e os alertas de orçamento.
4. Na véspera: snapshot do banco e um deploy manual para garantir que está tudo na última versão.
5. **Wi-Fi do local:** todos saem pelo mesmo IP. A API limita os logins por conta (20 a cada 15 min) e só tem um teto alto por IP (`AUTH_IP_LIMIT`, padrão 1000 a cada 15 min). Se esperar mais gente entrando ao mesmo tempo, aumente no `.env`.

## Próximos passos de segurança

Já feitos: alerta de gastos, proteção da `master` e teste de carga. Faltam, em ordem de prioridade:

- [ ] **Dependabot:** PRs automáticos com atualizações de segurança do npm, do pub, das imagens Docker e das Actions (fixadas por SHA, sem ele nunca recebem correção).
- [ ] **Testar a restauração do backup** (passo 2.9).
- [ ] **EC2:** exigir IMDSv2 (**Actions → Instance settings → Modify instance metadata options → IMDSv2: Required**) e manter a porta 22 fechada (o deploy usa SSM).
- [ ] **Segredos no SSM Parameter Store** (nível padrão gratuito) em vez do `.env` solto na EC2.
- [ ] **Cadeia de suprimentos:** SBOM da imagem e attestation do GitHub no deploy (prova que a imagem em produção saiu do CI).
- [ ] **MobSF no APK:** permissões, segredos embutidos e configuração de rede do app Android.
- [ ] **Monitor de disponibilidade** (ex.: UptimeRobot, gratuito) chamando `/health` a cada 5 minutos durante a feira.
- [ ] **LGPD:** documentar quais dados pessoais ficam guardados, por quanto tempo e quem acessa (dá para usar o LINDDUN).

## Depois da feira (para não pagar à toa)

1. Exporte o que precisar: CSVs das empresas e o painel.
2. **RDS:** faça um snapshot final e apague a instância. O snapshot custa pouco.
3. **EC2:** use *Stop* para pausar ou *Terminate* para apagar.
4. **Elastic IP:** use **Release**. IP parado também é cobrado.
5. **ECR:** a regra já deixa só 5 imagens de cada; se não for mais usar, apague o repositório.
6. **S3:** os backups somem sozinhos em 30 dias; guarde o último que quiser manter e apague o bucket quando não precisar mais.

## Custos: onde economizar

- **EC2 `t3.micro`** (plano gratuito) com os limites de memória e o swap já configurados. Aumente o tipo só se precisar (veja "Tamanho da EC2").
- **Banco:** Postgres na EC2 + backup no S3 em vez do RDS durante os testes.
- **IP público:** cobrado mesmo parado; libere (Release) se for ficar semanas sem usar.
- **ECR:** a regra de ciclo de vida mantém só 5 imagens de cada.
- **CI/CD:** roda no GitHub, não na AWS; o deploy só publica o que mudou e as imagens reaproveitam camadas em cache.
- **Ligar só quando usar:** pare EC2 e RDS fora dos testes e do evento (o RDS parado religa sozinho depois de 7 dias).
- **Alerta de orçamento** (passo 2.1): avisa por e-mail se algo escapar.

## Alternativa mais "gerenciada": ECS Express Mode

Se o evento crescer, o **ECS Express Mode** é o substituto do App Runner indicado pela AWS.
- Ele cria Fargate, load balancer com HTTPS e autoescala a partir da imagem do ECR.
- Custa mais, porque o load balancer é cobrado por hora.
- A mesma imagem e as mesmas variáveis de ambiente funcionam lá; só o passo "Atualizar a EC2" do workflow seria trocado por um update do serviço ECS.
