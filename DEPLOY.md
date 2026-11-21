# Deploy: GitHub + AWS

Depois de configurado, todo `git push` na `master` roda o pipeline **CI/CD** (`.github/workflows/ci.yml`):

- **CI:** formatação e lint, testes da API (SQLite e PostgreSQL) com cobertura mínima, testes do app Flutter, análise de segurança do código (Semgrep), dos workflows (zizmor, actionlint), do Dockerfile (hadolint), segredos (gitleaks) e dependências vulneráveis (osv-scanner).
- **CD:** se **tudo** passar e o push mexer em `api/` ou `deploy/aws/`, gera a imagem Docker, procura vulnerabilidades nela (Trivy) e coloca no ar na AWS.

Toda segunda-feira (ou quando você pedir) o workflow **Segurança** roda o DAST (Schemathesis e OWASP ZAP atacando a API de verdade), o Trivy na imagem e na configuração e o mutation testing (Stryker). O documento `docs/CI-CD.pdf` explica cada ferramenta.

```
GitHub (push na master)
   │  GitHub Actions ── OIDC (sem chave da AWS guardada no GitHub)
   ▼
Amazon ECR (imagem da API) ──► EC2 (Docker: API + Caddy com HTTPS automático) ──► RDS PostgreSQL
                                  ▲ atualizada via SSM Run Command (sem SSH, porta 22 fechada)
App Flutter (APK) ── https://api.seu-dominio ──┘
```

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
3. Em **Billing → Budgets**, crie um orçamento mensal (ex.: US$ 10) com alerta por e-mail.
4. Selecione a região **América do Sul (São Paulo) — sa-east-1** no canto superior direito.

### 2.2 Repositório de imagens (ECR)

**ECR → Create repository** → nome `ubn-app-api`, privado → Create.

### 2.3 Banco PostgreSQL (RDS)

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

### 2.5 Servidor (EC2)

**EC2 → Launch instance:**

| Campo | Valor |
|---|---|
| Name | `ubn-api` |
| AMI | Amazon Linux 2023 (**64-bit x86**) |
| Instance type | `t3.small` (ou `t3.micro` para economizar) |
| Key pair | **Proceed without a key pair**: o acesso é pelo Session Manager, sem SSH |
| Network → Security group | criar `ubn-api-sg` com entrada **HTTP 80** e **HTTPS 443** de `0.0.0.0/0`. **Não** abra a porta 22. |
| Advanced details → IAM instance profile | `ubn-ec2-role` |
| Advanced details → User data | cole o conteúdo de `deploy/aws/ec2-user-data.sh` |

Depois de criar:

1. **IP fixo:** em **EC2 → Elastic IPs → Allocate**, depois **Associate** à instância `ubn-api`. Anote o IP.
2. **Liberar o banco para a EC2:** em **EC2 → Security Groups → `ubn-db-sg` → Edit inbound rules**, adicione PostgreSQL 5432 com **Source = `ubn-api-sg`** (o security group, não um IP).

### 2.6 Domínio (HTTPS)

O app Android de produção só fala com HTTPS. O Caddy emite o certificado sozinho, mas precisa de um nome de domínio:

- **Com domínio próprio** (ex.: `feiraubn.org`): crie um registro **A** `api` apontando para o Elastic IP. Funciona no Registro.br, no Route 53 ou no Cloudflare (no Cloudflare, use "DNS only", sem a nuvem laranja).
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

4. Cole o conteúdo de `deploy/aws/env.production.example` e preencha `DOMAIN`, `DATABASE_URL` (com o endpoint e a senha do RDS), `QR_SECRET`, `PII_SECRET`, `BOOTSTRAP_STAFF_EMAIL` e `BOOTSTRAP_STAFF_PASSWORD`. Salve com Ctrl+O, Enter e Ctrl+X.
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

## Parte 3 — Ligar o deploy no GitHub

No repositório, em **Settings**:

1. **Environments → New environment →** `production`.
   - Opcional: em "Required reviewers", coloque você mesmo. Assim cada deploy espera sua aprovação.
2. **Secrets and variables → Actions → Variables → New repository variable:**

| Nome | Exemplo |
|---|---|
| `AWS_REGION` | `sa-east-1` |
| `AWS_DEPLOY_ROLE_ARN` | `arn:aws:iam::123456789012:role/ubn-github-deploy` |
| `EC2_INSTANCE_ID` | `i-0abc123def456` |
| `API_DOMAIN` | `api.feiraubn.org` |
| `API_URL` | `https://api.feiraubn.org/api/v1` (usado no build do APK) |

Nenhum desses valores é segredo: a segurança vem do OIDC e das políticas do IAM. Os segredos de verdade ficam só no `/opt/ubn/.env` da EC2.

3. Para disparar o deploy, vá em **Actions → Deploy API → Run workflow** (testa e publica), ou faça qualquer push que mexa em `api/` (o CI/CD publica depois de todas as verificações).
4. O último passo do workflow confere `https://SEU_DOMINIO/health`. Teste também no navegador; deve aparecer `{"ok":true,"db":"postgres",...}`.
5. Entre no app com o `BOOTSTRAP_STAFF_EMAIL`. Pelo app ou pela API você cria outros funcionários e aprova empresas.

---

## Parte 4 — Distribuir o app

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
- **Backups:** o RDS faz backup automático diário. Antes do evento, faça também um snapshot manual.
- **Atualizar:** basta `git push` na `master`.
- **Voltar uma versão:** em **Actions → CI/CD**, abra a execução da versão boa e use "Re-run jobs" no job **Deploy da API** (ou rode **Deploy API → Run workflow** escolhendo o commit).

## Depois da feira (para não pagar à toa)

1. Exporte o que precisar: CSVs das empresas e o painel.
2. **RDS:** faça um snapshot final e apague a instância. O snapshot custa pouco.
3. **EC2:** use *Stop* para pausar ou *Terminate* para apagar.
4. **Elastic IP:** use **Release**. IP parado também é cobrado.
5. **ECR:** apague as imagens antigas.

## Alternativa mais "gerenciada": ECS Express Mode

Se o evento crescer, o **ECS Express Mode** é o substituto do App Runner indicado pela AWS.
- Ele cria Fargate, load balancer com HTTPS e autoescala a partir da imagem do ECR.
- Custa mais, porque o load balancer é cobrado por hora.
- A mesma imagem e as mesmas variáveis de ambiente funcionam lá; só o passo "Atualizar a EC2" do workflow seria trocado por um update do serviço ECS.
