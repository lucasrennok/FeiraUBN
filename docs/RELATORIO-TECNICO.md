# App Feira UBN: entrada por QR Code, segurança e implantação em nuvem para feira de carreira da Unicamp Black Network

> Relatório técnico do projeto: funcionalidades, tecnologias, arquitetura, segurança, testes, esteira DevSecOps e implantação na AWS.

## Resumo

O App Feira UBN é um sistema para a feira de carreira da Unicamp Black Network (UBN), que reúne jovens e cerca de 25 empresas em estandes ao longo de uma semana. O sistema anterior registrava as visitas por um identificador digitado à mão, sem controle de entrada nem cadastro de empresas. A solução é composta por um aplicativo em Flutter, para Android e navegador, que atende participantes, empresas e a equipe da organização, e por uma API REST em Node.js com PostgreSQL, integrada ao sistema existente sem alterá-lo. A segurança foi tratada desde o projeto, com modelagem de ameaças STRIDE, DREAD e LINDDUN: o QR Code é derivado com HMAC-SHA256 e não contém dados legíveis, as senhas usam scrypt, sessões e QR Codes são armazenados como hash, o CPF é cifrado com AES-256-GCM e o compartilhamento de contatos segue um termo de aceite versionado, conforme a LGPD. Uma esteira DevSecOps no GitHub Actions executa a cada alteração 127 testes automatizados em dois bancos, com 96,5% das linhas cobertas, além de SAST, SCA, detecção de segredos e análise de imagens e de workflows; semanalmente, executa DAST e mutation testing. O teste de carga atendeu 1.000 pessoas chegando em dois minutos sem erros e revelou, antes do evento, um limite de requisições que bloquearia os participantes conectados à mesma rede Wi-Fi. O sistema foi implantado na AWS com EC2, ECR, S3 e deploy por OIDC e Systems Manager, sem chaves fixas e com custo estimado de poucos dólares por mês.

## 1 Introdução

A UBN (Unicamp Black Network) é um grupo criado há seis anos na Universidade Estadual de Campinas (Unicamp) com o propósito de conectar, capacitar e transformar a vida de pessoas negras. Segundo a própria organização, é hoje o maior grupo de conexão de talentos negros em universidades do Brasil, com mais de 1.300 talentos conectados à sua rede e mais de 25 empresas patrocinadoras (UNICAMP BLACK NETWORK, 2026). Entre as suas ações estão mentoria de carreira, preparação de currículo, formações de *soft skills*, cursos de idiomas, treinamento de finanças e o *networking* com empresas, frente na qual se insere a feira de carreira atendida por este projeto.

A feira reúne, ao longo de uma semana, jovens e empresas em cerca de 25 estandes. Até então, o controle das visitas dependia do **fair-monitor**, uma aplicação web em que a equipe digitava à mão o número de identificação de cada participante para registrar a passagem pelo estande. Não havia controle de entrada no evento, cadastro das empresas com aprovação, área própria para o participante nem uma forma segura de entregar às empresas o contato das pessoas interessadas.

Este documento descreve o **App Feira UBN**, sistema desenvolvido para suprir essas lacunas. O sistema é formado por um aplicativo em Flutter, que atende participantes, empresas e a equipe da organização, e por uma API REST em Node.js com banco PostgreSQL, implantada na nuvem da Amazon Web Services (AWS) por uma esteira automatizada de integração e entrega contínuas com controles de segurança em todas as etapas (DevSecOps). O sistema funciona ao lado do fair-monitor, sem exigir alterações nele.

### 1.1 Objetivos

O objetivo geral foi construir um sistema seguro, de baixo custo e fácil de operar no dia do evento, que ampliasse o fair-monitor sem alterá-lo e que tratasse os dados pessoais dos participantes de acordo com a Lei Geral de Proteção de Dados Pessoais (BRASIL, 2018).

Os objetivos específicos foram:

- substituir a digitação manual do identificador pelo acesso ao evento e aos estandes por QR Code sem dados legíveis, revogável e resistente a falsificação;
- implementar o cadastro e a aprovação de empresas, a vitrine de empresas e a lista de interesse dos estandes;
- oferecer à organização informações em tempo real sobre presença, faltas e movimento por dia e por hora;
- proteger os dados pessoais com base em modelagem de ameaças (STRIDE, DREAD e LINDDUN) e nos princípios da LGPD;
- automatizar os testes, as análises de segurança (SAST, SCA, DAST, segredos e imagens) e a implantação;
- implantar a solução na AWS com contêineres, HTTPS, backup e custo compatível com uma organização sem fins lucrativos.

### 1.2 Metodologia

O trabalho foi conduzido em ciclos curtos, com duas entregas de funcionalidades e validação junto à equipe da UBN ao final de cada uma. A primeira etapa foi o levantamento de requisitos em reuniões com a organização e a análise do fair-monitor e das integrações já existentes (Sympla, BigQuery). Em seguida, a equipe modelou a arquitetura, o banco de dados, os fluxos de dados e as ameaças, usando STRIDE e DREAD para segurança (SHOSTACK, 2014) e LINDDUN para privacidade (DENG et al., 2011). O desenvolvimento seguiu com testes automatizados escritos junto com o código, e a infraestrutura de implantação e a esteira de segurança foram construídas em paralelo, de modo que cada alteração passasse pelas mesmas verificações. Ao final, o sistema foi implantado em uma instância de demonstração na AWS.

### 1.3 Estrutura do trabalho

A seção 2 apresenta o contexto e os requisitos levantados com a UBN. A seção 3 descreve as funcionalidades e a seção 4, as tecnologias utilizadas. A seção 5 detalha a arquitetura do sistema e a seção 6, as decisões de segurança e privacidade. A seção 7 trata da qualidade e dos testes, a seção 8 da esteira DevSecOps e a seção 9 da implantação na nuvem. A seção 10 reúne as alterações e melhorias feitas ao longo do projeto, a seção 11 as limitações e os trabalhos futuros, e a seção 12 traz as considerações finais. O Apêndice A lista as rotas da API.

## 2 Contexto e levantamento de requisitos

### 2.1 O sistema existente

O fair-monitor é uma aplicação web desenvolvida em Node.js, Express e SQLite, sem instalação, usada pela equipe da UBN nas edições anteriores da feira. Nele, a equipe digita o identificador do participante e a visita ao estande é registrada, inclusive sem conexão com a internet. Cada empresa acessa as suas visitas por um *link* com um *token* próprio, sem *login*, e pode exportar a lista em CSV e realizar sorteios. O sistema também oferece um relatório e um panorama geral para a organização.

A principal restrição imposta pela UBN foi manter o fair-monitor funcionando exatamente como antes. Por isso, o App Feira UBN foi projetado como um módulo complementar: importa dele os estandes e os inscritos e devolve a ele as visitas registradas por leitura de QR Code, de modo que relatórios, prêmios e sorteios continuem disponíveis no sistema original.

### 2.2 Necessidades levantadas

Nas reuniões com a organização foram levantadas as seguintes necessidades:

- conferir a entrada de cada participante sem expor dados pessoais em um crachá ou em um QR Code;
- permitir que a empresa registre quem passou pelo estande e receba o contato da pessoa, com base legal para esse compartilhamento;
- dar à equipe um painel com presença, faltas e movimento por dia e por hora;
- aprovar as empresas antes de liberar o acesso aos dados dos participantes;
- oferecer ao participante uma área própria, com o ingresso, a vitrine de empresas e o mapa do evento;
- engajar os participantes com missões e sorteios;
- exportar listas para as empresas e para a organização sem que os arquivos circulem desprotegidos.

### 2.3 Requisitos não funcionais

Além das funcionalidades, o levantamento e a análise do ambiente do evento resultaram em requisitos não funcionais que orientaram as decisões técnicas descritas nas seções seguintes:

- **segurança e privacidade**: o sistema armazena dados pessoais de jovens, inclusive CPF e etnia, que é dado sensível segundo o art. 11 da LGPD (BRASIL, 2018);
- **operação com rede instável**: a leitura de QR Code precisa continuar funcionando se a internet do local cair;
- **desempenho no pico**: centenas de pessoas chegam ao mesmo tempo, todas conectadas à mesma rede Wi-Fi e, portanto, ao mesmo endereço IP público;
- **compatibilidade**: nenhuma alteração no fair-monitor e reaproveitamento das inscrições feitas no Sympla;
- **baixo custo e operação simples**: a organização é sem fins lucrativos e não tem equipe dedicada de infraestrutura.

## 3 Funcionalidades

Um único aplicativo atende os três perfis de conta: participante, empresa e equipe da UBN (*staff*). Depois do *login*, a tela inicial muda conforme o papel da conta. O Quadro 1 resume o que cada perfil pode fazer.

**Quadro 1: Funcionalidades por perfil de conta**

| Perfil | Funcionalidades |
| --- | --- |
| Participante | Cadastro e conclusão de perfil; aceite do Termo de Aceite; QR Code de acesso (exibir, salvar em imagem ou PDF e gerar um novo); vitrine de empresas aprovadas; mapa do evento com estandes visitados, lista "quero visitar" e anotações; missões com progresso; histórico de entradas e visitas. |
| Empresa | Solicitação de cadastro sujeita à aprovação; leitura do QR Code no estande pela câmera ou por digitação; lista de interessados com notas; cadastro de funcionários com login próprio; sorteios entre os interessados; exportação protegida por senha; edição do perfil exibido na vitrine. |
| Equipe da UBN (staff) | Aprovação ou recusa de empresas; leitura do QR Code na portaria; busca de participante sem celular; painel com empresas, inscritos, presença, faltas e movimento por dia e por hora; cadastro de missões e balcão de prêmios; posicionamento dos estandes no mapa; permissões de mailing por empresa; exportações; importações e integração com o fair-monitor. |

### 3.1 Participante

O participante cria a conta informando nome, etnia, curso, e-mail, CPF e telefone; universidade e LinkedIn são opcionais. O CPF é validado pelos dígitos verificadores e só pode estar associado a uma conta. Quem já se inscreveu no evento pelo Sympla e usa o mesmo e-mail tem o CPF comparado com o dado importado: se conferir, a conta herda o número da inscrição e o histórico.

A aba principal, "Meu ingresso", exibe o QR Code usado na portaria e nos estandes (Figura 1). O QR pode ser salvo em imagem ou PDF e também é enviado uma única vez por e-mail após o primeiro aceite do Termo de Aceite. Ao gerar um novo QR Code, o anterior deixa de valer na hora, o que cobre os casos de celular perdido ou de *print* compartilhado.

**Figura 1: Tela "Meu ingresso" do participante**

![Tela "Meu ingresso" do participante](img/relatorio/tela-participante.jpg)

O participante também acessa a vitrine das empresas aprovadas, o mapa do evento e as missões. No mapa, um estande aparece como visitado automaticamente quando a empresa lê o QR Code da pessoa; não há marcação manual de visita, apenas a lista "quero visitar" e anotações pessoais. As missões, como "visitar cinco estandes", têm o progresso calculado a partir das leituras registradas, e o prêmio é retirado no balcão da organização uma única vez por pessoa.

### 3.2 Empresa

A empresa solicita o cadastro, que permanece pendente até a aprovação pela equipe da UBN. O CNPJ é validado pelos dígitos verificadores. Depois de aprovada, a empresa usa o leitor de QR Code (Figura 2) para registrar os participantes que passam pelo estande; cada leitura adiciona a pessoa à lista de interessados com nome, universidade, curso, e-mail, telefone e LinkedIn. Quando a câmera não está disponível, o código pode ser digitado.

**Figura 2: Leitor de QR Code da empresa**

![Leitor de QR Code da empresa](img/relatorio/tela-empresa.jpg)

A conta principal da empresa pode cadastrar funcionários, cada um com *login* próprio, para que mais de uma pessoa leia QR Codes no estande. A empresa pode ainda escrever notas sobre cada interessado, realizar sorteios entre eles (quem já foi premiado não entra de novo) e exportar a lista em Excel ou CSV protegidos por senha. A exportação do *mailing* completo do evento só é permitida se a organização liberar essa permissão para a empresa.

### 3.3 Equipe da UBN

A equipe aprova ou recusa as solicitações de empresas (a recusa exige um motivo) e lê o QR Code dos participantes na portaria, com uma entrada por pessoa por dia. Para quem chega sem celular, há busca por nome. O painel (Figura 3) mostra empresas aprovadas e pendentes, inscritos, contas criadas no aplicativo, presentes e faltantes, além do movimento por dia e por hora (entradas, leituras nos estandes e visitantes únicos).

**Figura 3: Painel da equipe da UBN**

![Painel da equipe da UBN](img/relatorio/tela-staff.jpg)

A equipe também cadastra missões e opera o balcão de prêmios, define a imagem da planta e posiciona os estandes no mapa, escolhe quais empresas podem exportar o *mailing*, gera exportações protegidas e executa as importações e o reenvio de visitas ao fair-monitor.

### 3.4 Ordem de primeiro acesso

O acesso de um participante segue uma ordem fixa, aplicada pela API e não apenas pelo aplicativo. Se faltar algum dado obrigatório (contas antigas ou importadas do Sympla), todas as rotas respondem `403 profile_incomplete` e o aplicativo pede que a pessoa complete o cadastro. Em seguida, é exigido o aceite da versão atual do Termo de Aceite; sem ele, as rotas respondem `403 terms_required`. Quem recusa o termo recebe uma mensagem de agradecimento e volta à tela de *login*. A portaria e os estandes também recusam, com `403 terms_not_accepted`, o QR Code de quem não aceitou a versão atual do termo.

### 3.5 Operação sem internet

Como a conexão no local do evento pode ser instável, as leituras de QR Code têm uma fila local no aparelho de quem lê. Se a API não puder ser alcançada, a leitura é gravada no armazenamento do aparelho com o horário real da captura (`capturedAt`) e com uma chave única gerada no próprio aparelho (`clientKey`). A fila é reenviada automaticamente a cada 30 segundos ou por um botão, e sobrevive ao fechamento do aplicativo.

Do lado do servidor, a coluna `clientKey` tem restrição de unicidade nas tabelas de entradas e de interesses. Assim, uma leitura reenviada várias vezes por causa da rede instável é gravada uma única vez, isto é, o envio é idempotente. Respostas de recusa definitiva, como QR Code inválido ou revogado, retiram a leitura da fila e são mostradas a quem estava lendo; erros transitórios (sessão expirada, limite de requisições ou falha do servidor) mantêm a leitura na fila. Esse padrão de armazenar e reenviar no cliente foi preferido a um *broker* de mensagens no servidor, que não ajudaria justamente quando o aparelho está sem rede.

### 3.6 Entregas

As funcionalidades foram desenvolvidas em duas entregas, conforme o Quadro 2.

**Quadro 2: Funcionalidades por entrega**

| Entrega | Funcionalidades |
| --- | --- |
| Entrega 1 | Acesso ao evento por QR Code; cadastro de participantes; solicitação e aprovação de empresas; vitrine de empresas; lista de interesse por leitura de QR Code; LinkedIn opcional no perfil; painel da equipe com empresas, participantes, faltas e movimento por dia e por hora. |
| Entrega 2 | Mapa do evento; missões com balcão de prêmios; funcionários de empresa com login próprio; sorteios por empresa; exportação em Excel e CSV protegida por senha; Termo de Aceite versionado; cadastro com CPF e etnia; permissão de mailing por empresa; envio do QR Code por e-mail. |

## 4 Tecnologias utilizadas

As tecnologias foram escolhidas pela maturidade, pela documentação disponível e pela possibilidade de executar tudo localmente sem custo. O Quadro 3 resume as escolhas, detalhadas nas subseções seguintes.

**Quadro 3: Tecnologias utilizadas**

| Área | Tecnologias |
| --- | --- |
| Aplicativo | Flutter 3.47 e Dart; provider (estado), http, mobile_scanner (câmera), qr_flutter, flutter_secure_storage, shared_preferences, share_plus e url_launcher |
| API | Node.js 22, Express 4, Sequelize 6, Umzug, zod 4, helmet, cors, express-rate-limit, nodemailer, qrcode, pdf-lib, xlsx-populate e zip.js |
| Bancos de dados | PostgreSQL 16 (produção) e SQLite (desenvolvimento e testes) |
| Infraestrutura | Docker e Docker Compose, Caddy, AWS (EC2, ECR, S3, IAM com OIDC, Systems Manager e Budgets) |
| Qualidade | node:test, supertest, fast-check, Stryker, k6, flutter_test, ESLint, Prettier, Husky, lint-staged e commitlint |
| Segurança | Semgrep, eslint-plugin-security, gitleaks, osv-scanner, Trivy, hadolint, actionlint, zizmor, Schemathesis, OWASP ZAP e SonarQube Cloud |
| Integrações | Google BigQuery (inscrições do Sympla), fair-monitor e servidor SMTP |

### 4.1 Aplicativo

O aplicativo foi escrito em Flutter, que gera, a partir do mesmo código em Dart, o aplicativo Android e uma versão para navegador. Essa escolha permitiu atender os três perfis com um único código e publicar o mesmo sistema como site, útil para quem não instala o aplicativo e para o uso em computadores pela equipe. O estado da aplicação é gerenciado com o pacote provider; a câmera é acessada pelo mobile_scanner; o *token* de sessão é guardado com o flutter_secure_storage, que usa o Keystore do Android e o Keychain do iOS; e a fila de leituras sem internet usa o shared_preferences. O código do aplicativo tem cerca de 6.000 linhas.

### 4.2 API

A API foi desenvolvida em Node.js 22 com o *framework* Express. O acesso ao banco é feito pelo ORM Sequelize, que permite executar o mesmo código e as mesmas migrações em SQLite e em PostgreSQL; as migrações são versionadas com o Umzug e executadas automaticamente na inicialização. A validação das entradas usa o zod, e a segurança da camada HTTP conta com o helmet (cabeçalhos), o cors (origens permitidas) e o express-rate-limit (limites de requisição). A geração de arquivos usa o qrcode (imagem do QR), o pdf-lib (PDF), o xlsx-populate (Excel com senha) e o zip.js (CSV em arquivo compactado cifrado). O código-fonte da API tem cerca de 4.300 linhas.

### 4.3 Banco de dados

Em produção, o banco é o PostgreSQL 16. Em desenvolvimento e nos testes, o SQLite dispensa instalação e permite criar um banco em memória a cada execução. A troca entre os dois exige apenas mudar a variável `DATABASE_URL`. A justificativa da escolha está na subseção 5.4.

### 4.4 Infraestrutura

A API e o site são empacotados em imagens Docker e executados com Docker Compose. O Caddy atua como servidor web e *proxy* reverso, obtém e renova automaticamente o certificado HTTPS pelo protocolo ACME (BARNES et al., 2019) e entrega o site compilado. Na AWS foram usados o Amazon EC2 (servidor), o Amazon ECR (registro das imagens), o Amazon S3 (backup), o IAM com provedor OIDC (credenciais temporárias para o deploy), o AWS Systems Manager (execução de comandos na instância sem SSH) e o AWS Budgets (alerta de gastos).

### 4.5 Qualidade e segurança

Os testes da API usam o executor nativo do Node.js (node:test) com o supertest para requisições HTTP e o fast-check para testes por propriedades. O Stryker faz *mutation testing* e o k6 executa o teste de carga. O aplicativo é verificado com flutter analyze e flutter test. As ferramentas de segurança são descritas na seção 8, junto com a etapa da esteira em que cada uma é executada.

## 5 Arquitetura

### 5.1 Visão geral

O sistema segue uma arquitetura cliente-servidor em camadas, com uma API no estilo REST (FIELDING, 2000) consumida pelo aplicativo (Figura 4). O aplicativo se comunica somente com a API, por HTTPS, enviando o *token* de sessão no cabeçalho `Authorization`. O Caddy recebe todas as conexões, encerra o TLS e encaminha as rotas `/api` e `/health` para a API; as demais rotas entregam o site. A API concentra as regras de negócio e é o único componente que acessa o banco de dados e as integrações externas.

**Figura 4: Arquitetura lógica do sistema**

![Arquitetura lógica do sistema](img/relatorio/arq.png)

**Quadro 4: Camadas e componentes**

| Camada | Componente | Responsabilidade |
| --- | --- | --- |
| Cliente | Aplicativo Flutter (Android e navegador) | Interface dos três perfis; fila local de leituras; armazenamento seguro do token. |
| Borda | Caddy | HTTPS automático, cabeçalhos de segurança, compressão, entrega do site e proxy reverso para a API. |
| Aplicação | API Node.js e Express | Autenticação, autorização por papel, validação, regras de negócio, geração de arquivos e integrações. |
| Dados | PostgreSQL 16 ou SQLite | Persistência; mesmos modelos e migrações nos dois bancos. |
| Integrações | fair-monitor, BigQuery e SMTP | Importação de inscritos e estandes, envio das visitas e envio do QR Code por e-mail. |

### 5.2 Organização da API

O código da API é dividido por responsabilidade. As rotas (`routes/`) recebem as requisições, validam as entradas e delegam aos serviços (`services/`), que contêm as regras de negócio, como leitura de QR Code, painel, missões, sorteios, exportações e entrega do QR por e-mail. Os *middlewares* (`middleware/`) tratam autenticação, exigência do termo e do perfil completo, e o formato padronizado dos erros. As funções criptográficas ficam isoladas em `security/crypto.js`, as integrações externas em `integrations/`, os modelos e as migrações em `models/` e `db/`, e o texto do Termo de Aceite com a sua versão em `legal/`. Os serializadores definem explicitamente quais campos de cada entidade saem em cada resposta, o que evita a exposição acidental de dados internos.

Todas as rotas ficam sob o prefixo versionado `/api/v1` e estão descritas em uma especificação OpenAPI (`api/openapi.yaml`). Um teste automatizado falha se alguma rota existente na API não estiver documentada na especificação ou não constar da matriz de permissões, o que mantém o inventário da API sempre atualizado. As rotas estão listadas no Apêndice A.

### 5.3 Site e API no mesmo domínio

O aplicativo compilado para navegador é publicado no mesmo domínio da API. Como o site e a API compartilham a mesma origem, o navegador não precisa de CORS, e a lista de origens permitidas na API fica restrita a ambientes de desenvolvimento. No navegador, quando nenhum endereço de API é informado na compilação, o aplicativo usa o próprio domínio de onde foi aberto.

### 5.4 Banco de dados

A escolha do PostgreSQL para produção decorre do padrão de acesso no dia da feira: dezenas de celulares (portarias e estandes) gravam ao mesmo tempo, e o SQLite aceita apenas uma escrita por vez, além de ficar preso a um arquivo em um único servidor. O BigQuery, que a UBN já utiliza, foi avaliado e descartado como banco transacional: por ser um *data warehouse*, tem latência alta por consulta, cotas de alteração e não oferece restrição de chave única, essencial para a idempotência das leituras. Ele foi mantido apenas como fonte das inscrições e para análises posteriores.

O banco tem 16 tabelas, agrupadas no Quadro 5. As migrações são versionadas: a primeira cria o esquema e cada mudança posterior é um novo arquivo, aplicado automaticamente sobre o banco existente.

**Quadro 5: Tabelas do banco de dados**

| Grupo | Tabelas | Conteúdo |
| --- | --- | --- |
| Pessoas e contas | participants, companies, accounts | Participantes, empresas e logins; uma conta pode ser de participante, de empresa (principal ou funcionário) ou da equipe. |
| Credenciais | qr_codes, sessions | QR Codes e sessões, armazenados apenas como hash. |
| Leituras | checkins, interests | Entradas na portaria e leituras nos estandes, com clientKey único. |
| Consentimento | terms_acceptances | Histórico de aceites do termo, com versão e data. |
| Engajamento | missions, mission_redemptions, raffles, raffle_winners | Missões, prêmios retirados, sorteios e premiados. |
| Evento e operação | stand_notes, event_days, settings, export_logs | Anotações do mapa, dias da feira, configurações e registro das exportações. |

### 5.5 Integrações

A importação dos inscritos pode ler a tabela do Sympla no BigQuery ou o banco do fair-monitor, sempre em modo somente leitura. A operação é um *upsert* pelo número da inscrição, de modo que uma nova importação não apaga o que o participante editou no aplicativo. Os 25 estandes do fair-monitor são importados como empresas aprovadas, com o *token* de cada estande.

Cada leitura de QR Code em um estande é enviada ao fair-monitor como visita, em segundo plano, sem atrasar a resposta ao estande. Se o envio falhar, a leitura continua registrada no App Feira UBN com o estado pendente e pode ser reenviada depois pela equipe. Um teste ponta a ponta com o fair-monitor real confirmou o fluxo completo: importação dos estandes e inscritos, vínculo da conta de um participante pelo CPF, leitura do QR Code por uma empresa e a visita aparecendo no relatório da empresa no fair-monitor.

O e-mail com o QR Code é enviado pelo nodemailer a um servidor SMTP configurado pela organização. Em desenvolvimento, sem servidor configurado, as mensagens são gravadas como arquivos .eml para inspeção.

## 6 Segurança e privacidade

A segurança foi tratada como requisito desde o início, porque o sistema concentra dados pessoais de jovens, inclusive CPF e etnia, e controla o acesso a um evento presencial. As decisões desta seção partiram da modelagem de ameaças e foram verificadas pelos testes e pela esteira automatizada descritos nas seções 7 e 8.

### 6.1 Modelagem de ameaças

A partir do diagrama de fluxo de dados do sistema, as ameaças foram levantadas com o STRIDE, que classifica as ameaças em falsificação de identidade, adulteração, repúdio, divulgação de informação, negação de serviço e elevação de privilégio (SHOSTACK, 2014), e priorizadas com o DREAD. Os riscos à privacidade foram analisados com o LINDDUN (DENG et al., 2011). O Quadro 6 apresenta uma síntese das principais ameaças e dos controles implementados.

**Quadro 6: Síntese da modelagem de ameaças (STRIDE)**

| Categoria | Ameaça no sistema | Controles implementados |
| --- | --- | --- |
| Falsificação (Spoofing) | Forjar o QR Code de outra pessoa; adivinhar senhas | QR derivado com HMAC e segredo só no servidor; senhas com scrypt; limite de tentativas por conta |
| Adulteração (Tampering) | Alterar dados em trânsito ou no banco; injeção de fórmulas em CSV | HTTPS em todo o tráfego; validação com zod; ORM com consultas parametrizadas; neutralização de fórmulas nas exportações |
| Repúdio (Repudiation) | Negar ter lido um QR ou exportado dados | Registro de quem leu cada QR; registro das exportações; histórico de aceites do termo |
| Divulgação (Information disclosure) | Vazamento do banco ou de arquivos exportados; enumeração de contas | QR e sessões guardados como hash; CPF cifrado; exportações com senha; login e leitura de QR com respostas que não revelam existência |
| Negação de serviço (Denial of service) | Excesso de requisições no pico ou por abuso | Limites por conta e por IP; teste de carga; limites de memória dos contêineres |
| Elevação de privilégio (Elevation of privilege) | Empresa ou participante acessando rotas da equipe ou dados de outra empresa | Autorização por papel em cada rota; verificação de propriedade dos registros; matriz de permissões testada automaticamente |

### 6.2 QR Code de acesso

O conteúdo do QR Code é composto pelo prefixo `UBN1.` seguido de 43 caracteres, que correspondem a um HMAC-SHA256 (KRAWCZYK; BELLARE; CANETTI, 1997) calculado com um segredo que existe apenas no servidor (`QR_SECRET`) sobre o identificador interno do participante e um número aleatório (*nonce*) de 128 bits. Esse desenho produz as seguintes propriedades:

- quem lê o QR com uma câmera comum vê apenas esse texto, sem nome, e-mail, CPF ou número de inscrição;
- sem o segredo do servidor não é possível montar o QR de outra pessoa nem adivinhar um código válido;
- o banco não armazena o QR, apenas o *nonce* e um HMAC do conteúdo; um vazamento do banco não permite gerar QR Codes válidos;
- o participante pode gerar um novo QR a qualquer momento, e o anterior deixa de valer imediatamente;
- somente a equipe e empresas aprovadas conseguem resolver um QR na API, e qualquer falha devolve a mesma resposta (`404 qr_invalid`), para não revelar se o código existiu;
- a entrada é única por pessoa por dia, então um *print* repassado não multiplica entradas, e a equipe vê nome e curso para conferir a identidade.

As comparações de valores secretos, como hashes de QR, de sessão e de senha, são feitas em tempo constante, para impedir ataques de temporização.

### 6.3 Autenticação, sessões e autorização

As senhas são armazenadas com o scrypt (PERCIVAL; JOSEFSSON, 2016), com sal aleatório por senha e parâmetros N = 16384, r = 8 e p = 1, gravados junto do hash para permitir a atualização futura dos parâmetros. A sessão usa um *token* opaco e aleatório; o banco guarda somente o seu SHA-256, de modo que o vazamento da tabela de sessões não permite assumir contas. No aparelho, o *token* fica no armazenamento seguro do sistema operacional. O *login* aceita e-mail ou nome de usuário e responde da mesma forma para conta inexistente e para senha errada, evitando a enumeração de contas.

A autorização é feita por papel (participante, empresa, funcionário de empresa e equipe) em cada rota, com verificação adicional de propriedade: uma empresa só acessa os próprios interessados, sorteios e funcionários, e somente empresas aprovadas leem QR Codes. A matriz de permissões é verificada por um teste que chama todas as rotas com todos os papéis e compara o resultado com o esperado.

### 6.4 Proteção contra abuso

Os limites de requisição foram desenhados para a realidade do evento, em que todos os participantes saem pelo mesmo endereço IP da rede Wi-Fi. Por isso, os limites principais são contados por conta, e o limite por IP é apenas um teto alto contra abuso em massa (Tabela 1). Essa decisão resultou do teste de carga, descrito na subseção 7.6.

**Tabela 1: Limites de requisição da API**

| Operação | Chave do limite | Limite |
| --- | --- | --- |
| Login e cadastro | Conta (e-mail ou usuário informado) | 20 tentativas a cada 15 min |
| Login e cadastro | Endereço IP | 1.000 a cada 15 min (configurável) |
| Leitura de QR Code | Conta de quem lê | 240 por minuto |
| Exportações | Conta | 20 a cada 10 min |

### 6.5 Validação de entradas

Todas as entradas são validadas com esquemas do zod antes de chegar aos serviços, com tipos, tamanhos e formatos definidos. O CPF e o CNPJ são validados pelos dígitos verificadores, o LinkedIn só é aceito com domínio linkedin.com e a etnia segue as categorias do IBGE. O acesso ao banco é feito pelo ORM com consultas parametrizadas, o que elimina a injeção de SQL pelos dados de entrada.

### 6.6 Dados pessoais e LGPD

O CPF é armazenado de duas formas. A primeira é um HMAC, usado para localizar e vincular a inscrição do Sympla sem guardar o número em claro. A segunda é uma cópia cifrada com AES-256-GCM (DWORKIN, 2007), com chave derivada do segredo `PII_SECRET` pelo HKDF (KRAWCZYK; ERONEN, 2010), decifrada apenas no momento de gerar o *mailing* do evento. A API nunca devolve o CPF ao aplicativo.

A etnia é dado pessoal sensível (art. 11 da LGPD): é autodeclarada, oferece a opção "Prefiro não informar" e é coberta por consentimento específico no termo. O Termo de Aceite é versionado e informa em destaque, conforme o art. 9º, § 3º, da LGPD (BRASIL, 2018), que participar do evento implica compartilhar o contato com as empresas cujo estande ler o QR Code. Quando o texto muda, a versão é incrementada e o aceite é pedido novamente no próximo acesso; cada aceite fica registrado com versão e data.

O *mailing* completo do evento só pode ser exportado por empresas que a organização liberar, uma a uma, e contém apenas os participantes que aceitaram a versão atual do termo. O e-mail com o QR Code é enviado uma única vez e somente por conexão cifrada: a API exige TLS do servidor SMTP, exceto em servidores locais de desenvolvimento.

### 6.7 Exportações

As listas exportadas saem protegidas. O Excel é cifrado com uma senha aleatória de 16 caracteres, exibida apenas na resposta do *download*; o CSV é entregue dentro de um arquivo ZIP com criptografia AES-256 e a mesma política de senha. Os valores que começam com caracteres interpretados como fórmula pelas planilhas são neutralizados, o que impede a injeção de fórmulas (*CSV injection*). Cada exportação é registrada com a conta e a empresa que a geraram, a data, o conjunto de dados, o formato e o número de linhas.

### 6.8 Transporte e borda

Todo o tráfego externo usa HTTPS, com certificado emitido e renovado automaticamente pelo Caddy. O Caddy adiciona os cabeçalhos Strict-Transport-Security, X-Content-Type-Options, Referrer-Policy e Permissions-Policy (que libera a câmera apenas para o próprio site) e remove o cabeçalho que identifica o servidor. Na API, o helmet aplica cabeçalhos de segurança adicionais e o CORS aceita apenas as origens configuradas.

### 6.9 Infraestrutura e contêineres

Os contêineres foram endurecidos. A API e o site rodam com usuários sem privilégio de *root*; o contêiner do site tem sistema de arquivos somente leitura, remove todas as *capabilities* do Linux e impede a obtenção de novos privilégios. Cada contêiner tem limite de memória. A imagem final da API não contém ferramentas usadas apenas na construção, como compiladores e o próprio npm, e aplica as correções de segurança do sistema base durante o *build*.

Na AWS, apenas as portas 80 e 443 ficam abertas. O banco de dados só é acessível pela rede interna dos contêineres, e não há porta SSH aberta: a administração da instância usa o AWS Systems Manager. O deploy não usa chaves de acesso fixas: o GitHub Actions obtém credenciais temporárias por OIDC, e cada função do IAM tem apenas as permissões necessárias (detalhes na seção 9).

### 6.10 Relação com o OWASP API Security Top 10

O Quadro 7 relaciona os riscos do OWASP API Security Top 10 (OWASP, 2023) aplicáveis ao sistema com os controles adotados.

**Quadro 7: Riscos do OWASP API Security Top 10 e controles**

| Risco | Controle no App Feira UBN |
| --- | --- |
| API1 – Autorização em nível de objeto | Verificação de propriedade em cada consulta (a empresa só vê os próprios registros); matriz de permissões testada |
| API2 – Autenticação quebrada | scrypt, token opaco guardado como hash, limite de tentativas por conta, login sem enumeração |
| API3 – Autorização em nível de propriedade | Serializadores com lista explícita de campos; o CPF nunca sai na resposta |
| API4 – Consumo irrestrito de recursos | Limites de requisição, corpo das requisições limitado a 100 KB e limites de memória dos contêineres |
| API5 – Autorização em nível de função | Middleware de papel em todas as rotas da empresa e da equipe |
| API8 – Configuração insegura | helmet e cabeçalhos no Caddy, contêineres endurecidos, Trivy na configuração |
| API9 – Inventário inadequado | Especificação OpenAPI obrigatória para toda rota, verificada por teste |
| API10 – Consumo inseguro de APIs | Integrações somente leitura, dados importados validados e upsert que não sobrescreve edições |

## 7 Qualidade e testes

A estratégia de testes combinou testes automatizados da API em vários níveis, medição de cobertura, testes por propriedades, *mutation testing*, testes do aplicativo e teste de carga. Os testes da API rodam a cada alteração e também antes de cada *push*, na máquina do desenvolvedor.

### 7.1 Testes automatizados da API

A API tem 127 testes automatizados, escritos com o node:test e o supertest, que sobem a aplicação com um banco novo a cada execução. Eles estão organizados em arquivos por finalidade: testes unitários das funções de criptografia, validação e formatação; testes de funcionalidades e de fluxos completos (cadastro, termo, QR, portaria, estande, missões, sorteios e exportações); testes das integrações com o fair-monitor e da entrega do QR por e-mail; testes de segurança; testes dos limites de requisição; e a matriz de autorização. Toda a suíte é executada no CI em SQLite e em PostgreSQL 16, o que garante que o comportamento é o mesmo nos dois bancos.

### 7.2 Cobertura de código

A cobertura é medida pelo próprio Node.js e publicada no resumo de cada execução do CI, com a lista de arquivos do menos ao mais coberto. O CI falha se a cobertura ficar abaixo dos limites definidos (Tabela 2).

**Tabela 2: Cobertura de testes da API**

| Métrica | Limite mínimo no CI | Resultado |
| --- | --- | --- |
| Linhas | 90% | 96,5% |
| Ramos | 80% | 83,7% |
| Funções | 85% | 94,8% |

### 7.3 Testes por propriedades

Os testes por propriedades geram automaticamente milhares de entradas aleatórias, inclusive malformadas, e verificam se uma propriedade do código vale para todas elas (CLAESSEN; HUGHES, 2000). Com o fast-check, foram verificadas propriedades como a validação de CPF e CNPJ, a cifragem de dados pessoais (o dado volta igual e qualquer alteração é detectada), o formato do QR Code, a neutralização de fórmulas no CSV, o escape de HTML no e-mail e a ausência de lentidão exponencial nas expressões regulares de validação (ReDoS). Esse tipo de teste encontrou um erro real: a comparação de hashes em tempo constante lançava uma exceção quando recebia uma entrada de tamanho inválido, em vez de simplesmente rejeitá-la. O erro foi corrigido antes da entrega.

### 7.4 Mutation testing

A cobertura indica quais linhas foram executadas, mas não se os testes perceberiam um erro nelas. O *mutation testing* responde a essa pergunta: a ferramenta altera o código de propósito (troca operadores, inverte condições, remove instruções) e verifica se algum teste falha com cada alteração (JIA; HARMAN, 2011). Com o Stryker, a execução falha se a nota ficar abaixo de 70%, e notas acima de 85% são consideradas altas. Por ser demorado, ele roda semanalmente no fluxo de segurança e sob demanda.

### 7.5 Testes do aplicativo

O aplicativo é verificado com o flutter analyze, que aplica as regras de *lint* recomendadas pelo Flutter sem nenhum aviso pendente, e com testes de *widget* executados pelo flutter test. A formatação do código Dart é conferida no CI e antes de cada *commit*.

### 7.6 Teste de carga

O teste de carga, escrito com o k6, simula o pico do evento com três grupos simultâneos: participantes abrindo o aplicativo e consultando as telas, a portaria lendo QR Codes e as empresas lendo QR Codes nos estandes. O teste falha se mais de 1% das requisições der erro, se 95% dos *logins* demorarem mais de 1,5 s ou se 95% das demais requisições demorarem mais de 0,5 s. Para evitar uso indevido, o *script* se recusa a rodar contra endereços de produção. A execução foi feita com a API limitada a um núcleo de processador, condição próxima da instância usada na AWS (Tabela 3).

**Tabela 3: Resultados do teste de carga**

| Indicador | Resultado |
| --- | --- |
| Participantes chegando | 1.000 em 2 minutos |
| Leituras de QR Code | 240 por minuto |
| Requisições com erro | 0% |
| 95% dos logins | abaixo de 60 ms |
| 95% das leituras de QR Code | abaixo de 25 ms |
| Capacidade de login por núcleo | cerca de 20 por segundo |

O gargalo identificado é o *login*, porque o cálculo do scrypt consome cerca de 40 ms de processamento por tentativa, o que é intencional para dificultar ataques de força bruta. A capacidade observada fica bem acima do volume esperado na feira.

O resultado mais importante do teste de carga, porém, foi um defeito real. Na primeira execução, o limite de tentativas de *login* era contado por endereço IP, e a partir do 21º participante as requisições passaram a ser bloqueadas: como todos os participantes estavam simulados atrás do mesmo IP, como ocorre na rede Wi-Fi do evento, o limite tratava o público inteiro como um único atacante. A correção passou a contar os limites por conta, mantendo um teto alto por IP (Tabela 1), e ganhou testes automatizados específicos que confirmam que 25 contas entram pelo mesmo IP e que a força bruta em uma conta é bloqueada sem afetar as demais.

## 8 Esteira DevSecOps

### 8.1 Visão geral

A esteira aplica verificações de qualidade e de segurança em todas as etapas, desde a máquina do desenvolvedor até a produção, seguindo a ideia de incorporar práticas de segurança ao ciclo de desenvolvimento em vez de deixá-las para o final (SOUPPAYA; SCARFONE; DODSON, 2022). Ela é composta por *hooks* locais do git e por três fluxos no GitHub Actions: CI, deploy e segurança (Figura 5).

**Figura 5: Esteira DevSecOps do projeto**

![Esteira DevSecOps do projeto](img/relatorio/pipe.png)

O Quadro 8 resume os tipos de análise de segurança, as ferramentas e o critério que faz a esteira falhar.

**Quadro 8: Análises de segurança automatizadas**

| Tipo | Ferramenta | Quando | Critério de falha |
| --- | --- | --- | --- |
| SAST | Semgrep e eslint-plugin-security | Todo push e PR | Qualquer achado não justificado |
| SCA | osv-scanner | Todo push e PR | Dependência com vulnerabilidade conhecida |
| Segredos | gitleaks | Todo push e PR | Credencial no código ou no histórico |
| Dockerfiles | hadolint | Todo push e PR | Violação de boas práticas |
| Workflows | actionlint e zizmor | Todo push e PR | Erro ou padrão inseguro nos workflows |
| Imagem | Trivy | Deploy | Vulnerabilidade crítica com correção disponível |
| Imagem e configuração | Trivy | Semanal | Vulnerabilidade alta ou crítica |
| DAST | Schemathesis e OWASP ZAP | Semanal | Erro 5xx, resposta fora do contrato ou risco alto |
| Qualidade dos testes | Stryker | Semanal | Nota de mutação abaixo de 70% |
| Análise contínua | SonarQube Cloud | A cada análise | Quality gate |

### 8.2 Verificações locais

Ao instalar as dependências na raiz do repositório, o Husky configura três *hooks* do git. No *pre-commit*, o lint-staged executa o ESLint com correção automática e o Prettier nos arquivos da API, e o `dart format` nos arquivos do aplicativo, apenas nos arquivos do *commit*; um erro de *lint* bloqueia o *commit*. No *commit-msg*, o commitlint exige o padrão Conventional Commits (CONVENTIONAL COMMITS, 2026), como `feat(api): descrição` ou `fix: descrição`. No *pre-push*, rodam o *lint* completo e os testes da API.

### 8.3 Integração contínua

O fluxo de CI roda em todo *push* e *pull request*. Primeiro, ele detecta quais partes do repositório mudaram, para executar os testes da API e do aplicativo apenas quando necessário; as análises de segurança rodam sempre. As etapas são: formatação e *lint*; validação das mensagens de *commit*; testes e cobertura da API em SQLite e em PostgreSQL; análise, formatação e testes do aplicativo; e as análises de segurança descritas a seguir. Quando tudo é aprovado no *branch* principal, o CI aciona o fluxo de deploy.

### 8.4 Análise estática de segurança (SAST)

O SAST analisa o código-fonte sem executá-lo. O Semgrep é executado com 345 regras oficiais para JavaScript, Express, Sequelize, detecção de segredos e Docker, obtidas de uma versão fixa do repositório de regras, e não apresentou achados. As exceções existentes são marcadas no próprio código com a justificativa ao lado, como no caso da atualização de pacotes do sistema na imagem Docker, explicada na seção 10. O ESLint complementa a análise com o plugin de segurança, que aponta padrões como expressões regulares vulneráveis a ReDoS e uso de funções perigosas.

### 8.5 Análise de composição de software (SCA)

A SCA verifica as dependências de terceiros, isto é, o código que o projeto importa. O osv-scanner lê os arquivos de *lock* da API e do aplicativo, que registram a versão exata de cada pacote, inclusive das dependências indiretas, e os compara com a base de vulnerabilidades OSV. Durante o projeto, ele apontou vulnerabilidades nos pacotes tar e cross-spawn, dependências indiretas da compilação do driver do SQLite, que foram corrigidas forçando versões seguras com o recurso *overrides* do npm (seção 10).

### 8.6 Segredos, contêineres e workflows

O gitleaks procura *tokens*, chaves e senhas no código e em todo o histórico do git. O hadolint verifica boas práticas nos Dockerfiles, e o Trivy analisa as imagens e os arquivos de infraestrutura. Os próprios *workflows* também são verificados: o actionlint encontra erros de sintaxe e de *script*, e o zizmor aponta padrões inseguros, como injeção de expressões e permissões excessivas. Todas as ações de terceiros são fixadas pelo hash do *commit*, e não por versão, para impedir que uma ação comprometida entre na esteira por uma atualização silenciosa; ferramentas baixadas durante a execução têm o *checksum* conferido e só são obtidas por HTTPS.

### 8.7 Análise dinâmica (DAST)

O DAST ataca a API em execução, de fora, como um usuário faria. O fluxo de segurança roda toda segunda-feira de madrugada e sob demanda: sobe a API com PostgreSQL e dados fictícios, gera senhas aleatórias a cada execução e obtém *tokens* de cada papel. Em seguida, o Schemathesis gera requisições a partir da especificação OpenAPI, inclusive com dados inválidos e inesperados, e falha se alguma resposta for um erro 5xx ou não seguir o contrato; e o OWASP ZAP faz a varredura da API e falha se encontrar risco alto. Os relatórios ficam disponíveis como artefatos da execução. Os testes dinâmicos nunca rodam contra a produção.

### 8.8 SonarQube

O projeto também é analisado pelo SonarQube Cloud, que avalia confiabilidade, segurança, manutenibilidade e duplicação. Os achados de segurança apontados ao longo do projeto, como um *path traversal* em um *script* da esteira, a cópia recursiva no Dockerfile do site e o envio de e-mail sem TLS obrigatório, foram corrigidos (seção 10). Na análise final, o projeto obteve nota A em segurança, confiabilidade e manutenibilidade, sem problemas abertos de segurança ou de confiabilidade, sem *security hotspots* pendentes e com 0% de duplicação (Figura 6).

**Figura 6: Resultado da análise no SonarQube Cloud**

![Resultado da análise no SonarQube Cloud](img/relatorio/sonar.png)

### 8.9 Entrega contínua

O fluxo de deploy é acionado pelo CI quando todas as verificações passam no *branch* principal, ou manualmente. Ele constrói apenas as imagens que mudaram (API e/ou site), usando *cache*; analisa cada imagem com o Trivy, interrompendo o deploy se houver vulnerabilidade crítica com correção disponível; autentica-se na AWS por OIDC; envia as imagens ao ECR; e atualiza a instância pelo Systems Manager. Ao final, confere se a rota `/health` da API e o site respondem. O *branch* principal é protegido: mudanças só entram por *pull request* com o CI aprovado.

## 9 Implantação em nuvem

### 9.1 Arquitetura na AWS

A arquitetura de produção foi desenhada para o menor custo possível, em uma única instância (Figura 7). O GitHub Actions publica as imagens no ECR e envia o comando de atualização pelo Systems Manager; a instância baixa as imagens e reinicia os contêineres com Docker Compose; o banco é copiado diariamente para o S3.

**Figura 7: Arquitetura de implantação na AWS**

![Arquitetura de implantação na AWS](img/relatorio/aws.png)

Os componentes utilizados foram:

- **Amazon EC2**: instância t3.micro com Amazon Linux 2023 e 1 GB de memória, executando os contêineres do site (Caddy), da API e do PostgreSQL, com limites de memória de 128 MB, 512 MB e 256 MB, respectivamente, ajustáveis em uma instância maior sem alterar o código;
- **IP elástico**: endereço público fixo; o nome de domínio foi obtido por um serviço de DNS curinga, que resolve um nome no formato do IP para o próprio IP, permitindo emitir o certificado HTTPS sem registrar um domínio;
- **Amazon ECR**: registro privado das imagens da API e do site, com regra que mantém apenas as cinco últimas versões de cada imagem;
- **Amazon S3**: *bucket* do backup diário, com criptografia no servidor e exclusão automática dos arquivos com mais de 30 dias;
- **IAM**: uma função para a instância, com acesso ao Systems Manager, leitura do ECR e gravação no *bucket* de backup, e uma função para o deploy, assumida pelo GitHub por OIDC;
- **AWS Systems Manager**: execução de comandos na instância sem SSH e sem porta 22 aberta;
- **AWS Budgets**: alerta por e-mail para qualquer gasto acima do esperado.

O banco pode, alternativamente, ser um Amazon RDS; a escolha é feita por configuração. Na própria instância o custo é menor, e o backup no S3 substitui o backup automático do RDS.

### 9.2 Deploy sem chaves fixas

O deploy usa o OpenID Connect (SAKIMURA et al., 2014) para que o GitHub Actions obtenha credenciais temporárias da AWS sem que nenhuma chave de acesso fique armazenada no GitHub. A cada execução, o GitHub emite um *token* assinado que identifica o repositório, o *branch* e o ambiente. A AWS confia no provedor OIDC do GitHub e só permite assumir a função de deploy se o *token* vier deste repositório e do ambiente de produção; a função, por sua vez, só tem permissão para enviar imagens ao ECR e executar o comando de deploy na instância. As credenciais expiram ao final da execução.

Durante a implantação, a política de confiança precisou ser ajustada, porque o GitHub passou a incluir no *token* os identificadores imutáveis do proprietário e do repositório, além dos nomes. O diagnóstico foi feito pelo histórico de eventos do AWS CloudTrail, que mostrou o valor exato recebido.

### 9.3 Backup e recuperação

Um *timer* do systemd executa diariamente o *script* de backup, que gera um *dump* do PostgreSQL, confere se o arquivo é um *dump* válido antes de enviá-lo (um arquivo vazio ou corrompido não é enviado) e o grava no S3 com criptografia. O procedimento de restauração está documentado no guia de implantação do repositório.

### 9.4 Custos

A Tabela 4 apresenta a estimativa de custo mensal da implantação. Os testes pesados (DAST, carga e *mutation testing*) rodam no GitHub Actions ou na máquina do desenvolvedor, nunca contra a produção, para não consumir recursos da AWS.

**Tabela 4: Estimativa de custo mensal na AWS**

| Recurso | Custo estimado |
| --- | --- |
| EC2 t3.micro e disco EBS | dentro do nível gratuito, para contas elegíveis |
| IPv4 público (IP elástico) | cerca de US$ 3,60 (US$ 0,005 por hora) |
| ECR (cinco imagens de cada tipo) | centavos, cobrados por GB armazenado |
| S3 (backups de 30 dias) | centavos, cobrados por GB armazenado |
| IAM, OIDC, Systems Manager e Budgets | sem custo no uso do projeto |

### 9.5 Demonstração

Para demonstração, o sistema foi implantado na AWS, na região de São Paulo, com banco populado apenas com dados fictícios. A partir dessa implantação, cada alteração aprovada no *branch* principal passou a ser publicada automaticamente pela esteira. Encerrada a demonstração, a instância foi encerrada e o IP elástico liberado, para não gerar custos, e a variável que habilita o deploy foi removida, de modo que o CI continua executando todas as verificações e apenas deixa de publicar.

## 10 Alterações e melhorias ao longo do projeto

Várias decisões mudaram durante o projeto em resposta a problemas encontrados pelos testes e pelas análises automatizadas. O Quadro 9 registra as principais alterações, como foram detectadas e qual foi a correção. Em quase todos os casos, o problema só foi encontrado por causa de uma verificação automatizada, o que reforça o valor da esteira.

**Quadro 9: Principais alterações e melhorias**

| Problema | Como foi detectado | Alteração |
| --- | --- | --- |
| Limite de login por IP bloquearia o 21º participante na rede Wi-Fi do evento | Teste de carga (k6) | Limites por conta, teto alto por IP e testes específicos |
| Comparação de hashes lançava exceção com entrada de tamanho inválido | Testes por propriedades (fast-check) | Rejeição explícita da entrada antes da comparação |
| Dez vulnerabilidades em bibliotecas do npm embutido na imagem da API | Trivy | Remoção do npm, yarn e corepack da imagem final |
| Vulnerabilidades já corrigidas no Debian, mas ainda presentes na imagem base do Node | Trivy | Atualização dos pacotes do sistema no build, com exceção justificada na regra do Semgrep |
| Vulnerabilidades em tar e cross-spawn, dependências indiretas da compilação do SQLite | osv-scanner | Versões seguras forçadas com overrides do npm, verificadas com a compilação do driver |
| Caminho de arquivo recebido por argumento sem validação em script da esteira (path traversal) | SonarQube | Caminho resolvido e restrito à pasta de relatórios, com extensão e tamanho máximo |
| Cópia recursiva de arquivos e execução como root no contêiner do site | SonarQube e hadolint | Cópia só da pasta do site, usuário sem privilégio, sistema de arquivos somente leitura e sem capabilities |
| Envio de e-mail podia ocorrer sem TLS | SonarQube | TLS obrigatório no SMTP, exceto em servidor local, com testes |
| Uso de Math.random em valores sensíveis | SonarQube | Troca por crypto.randomInt |
| Ações de terceiros referenciadas por versão e download de ferramenta sem verificação | SonarQube | Ações fixadas por hash; download só por HTTPS e com checksum |
| Senhas fixas nos testes e no ambiente de DAST | SonarQube | Senhas aleatórias geradas a cada execução |
| Deploy recusado pela AWS ao assumir a função por OIDC | Falha no deploy e AWS CloudTrail | Política de confiança ajustada ao novo formato do token do GitHub |

Também houve mudanças de escopo e de projeto. O compartilhamento do contato com as empresas, inicialmente opcional, passou a ser condição de participação, coberta pelo Termo de Aceite e informada em destaque, por decisão alinhada com a organização. O cadastro passou a exigir CPF e etnia na segunda entrega, o que motivou a cifragem do CPF e o consentimento específico para a etnia. E o envio do QR Code por e-mail foi limitado a uma única vez por participante, para reduzir a circulação do código.

## 11 Limitações e trabalhos futuros

### 11.1 Limitações conhecidas

- o sistema ainda não foi usado em uma edição real da feira; a operação no evento é a principal validação pendente;
- o teste de carga foi executado em ambiente local; vale repeti-lo contra um ambiente de testes na AWS antes do evento;
- não há confirmação de e-mail nem recuperação de senha pelo próprio usuário; hoje, a equipe precisa recriar o acesso;
- no navegador, o aplicativo é uma página única, e a navegação entre telas não altera o endereço, o que impede *links* diretos para uma tela;
- sem internet, o leitor registra o QR Code, mas só descobre se ele é válido quando a fila é enviada, porque o segredo de verificação existe apenas no servidor;
- a fila de leituras pendentes fica no armazenamento comum do aparelho, sem criptografia;
- o texto do Termo de Aceite é um modelo e deve ser revisado pela assessoria jurídica da organização;
- o CSV protegido vem em um ZIP com AES-256, que o descompactador nativo do Windows não abre, exigindo ferramentas como o 7-Zip.

### 11.2 Trabalhos futuros

Em ordem de prioridade, os próximos passos de segurança e de operação são:

- ativar o Dependabot para receber automaticamente *pull requests* com atualizações de dependências, imagens base e ações;
- realizar testes periódicos de restauração do backup;
- exigir o IMDSv2 na instância EC2 e mover os segredos para o AWS Systems Manager Parameter Store;
- gerar e publicar o SBOM (lista de componentes) de cada imagem enviada ao ECR;
- analisar o APK Android com o MobSF, cobrindo permissões, segredos embutidos e configurações de rede;
- configurar um monitor externo de disponibilidade durante a feira;
- cifrar a fila local de leituras com o armazenamento seguro do aparelho;
- elaborar o inventário dos dados pessoais tratados, com prazos de retenção, para a documentação da LGPD.

## 12 Considerações finais

O App Feira UBN atende às necessidades levantadas com a UBN: o acesso ao evento e aos estandes por QR Code substitui a digitação manual, as empresas passam a ser aprovadas antes de acessar dados e recebem a lista de interessados com base legal, a organização ganha um painel de presença e movimento, e os participantes contam com ingresso, vitrine, mapa e missões. Tudo isso funciona ao lado do fair-monitor, que continua recebendo as visitas e mantendo relatórios, prêmios e sorteios como antes.

As decisões de segurança e de privacidade estão no próprio desenho do sistema, e não em camadas adicionadas depois. O QR Code não expõe dados e não pode ser forjado, o CPF é cifrado, as sessões e os QR Codes são guardados como hash, o compartilhamento de contatos tem base no termo e as exportações saem protegidas. A esteira DevSecOps torna essas garantias verificáveis a cada alteração, com testes em dois bancos, cobertura acima de 96% das linhas, SAST, SCA, detecção de segredos, análise de imagens e *workflows*, DAST semanal e análise contínua no SonarQube.

O projeto também mostrou, na prática, o valor de testar em condições próximas das reais. O defeito mais grave encontrado, um limite de requisições que bloquearia a entrada da maior parte do público, não seria percebido em testes funcionais e só apareceu no teste de carga, a tempo de ser corrigido antes do evento. Da mesma forma, as análises automatizadas encontraram vulnerabilidades em dependências e configurações que passariam despercebidas em uma revisão manual.

Por fim, a implantação na AWS demonstrou que é possível operar o sistema com HTTPS, deploy contínuo sem chaves fixas, backup diário e custo de poucos dólares por mês, compatível com uma organização sem fins lucrativos. Os próximos passos são a operação em uma edição real da feira e as melhorias de segurança listadas na seção 11.

## Referências

AMAZON WEB SERVICES. **AWS documentation**. [*S. l.*], 2026. Disponível em: <https://docs.aws.amazon.com>. Acesso em: 4 dez. 2026.

AQUA SECURITY. **Trivy documentation**. [*S. l.*], 2026. Disponível em: <https://trivy.dev>. Acesso em: 4 dez. 2026.

BARNES, R. *et al*. **Automatic Certificate Management Environment (ACME)**. RFC 8555. [*S. l.*]: IETF, 2019. Disponível em: <https://www.rfc-editor.org/rfc/rfc8555>. Acesso em: 4 dez. 2026.

BRASIL. Lei nº 13.709, de 14 de agosto de 2018. Lei Geral de Proteção de Dados Pessoais (LGPD). **Diário Oficial da União**: seção 1, Brasília, DF, 15 ago. 2018. Disponível em: <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>. Acesso em: 4 dez. 2026.

CADDY. **Caddy documentation**. [*S. l.*], 2026. Disponível em: <https://caddyserver.com/docs/>. Acesso em: 4 dez. 2026.

CLAESSEN, K.; HUGHES, J. QuickCheck: a lightweight tool for random testing of Haskell programs. *In*: ACM SIGPLAN INTERNATIONAL CONFERENCE ON FUNCTIONAL PROGRAMMING, 5., 2000, Montreal. **Proceedings** [...]. New York: ACM, 2000. p. 268-279.

CONVENTIONAL COMMITS. **Conventional Commits 1.0.0**. [*S. l.*], 2026. Disponível em: <https://www.conventionalcommits.org>. Acesso em: 4 dez. 2026.

DENG, M. *et al*. A privacy threat analysis framework: supporting the elicitation and fulfillment of privacy requirements. **Requirements Engineering**, London, v. 16, n. 1, p. 3-32, 2011.

DOCKER. **Docker documentation**. [*S. l.*], 2026. Disponível em: <https://docs.docker.com>. Acesso em: 4 dez. 2026.

DWORKIN, M. **Recommendation for block cipher modes of operation**: Galois/Counter Mode (GCM) and GMAC. NIST Special Publication 800-38D. Gaithersburg: National Institute of Standards and Technology, 2007.

FIELDING, R. T. **Architectural styles and the design of network-based software architectures**. 2000. Tese (Doutorado em Information and Computer Science) – University of California, Irvine, 2000.

FLUTTER. **Flutter documentation**. [*S. l.*], 2026. Disponível em: <https://docs.flutter.dev>. Acesso em: 4 dez. 2026.

GITHUB. **GitHub Actions documentation**. [*S. l.*], 2026. Disponível em: <https://docs.github.com/actions>. Acesso em: 4 dez. 2026.

GITLEAKS. **Gitleaks**. [*S. l.*], 2026. Disponível em: <https://github.com/gitleaks/gitleaks>. Acesso em: 4 dez. 2026.

GOOGLE. **OSV-Scanner**. [*S. l.*], 2026. Disponível em: <https://google.github.io/osv-scanner/>. Acesso em: 4 dez. 2026.

GRAFANA LABS. **Grafana k6 documentation**. [*S. l.*], 2026. Disponível em: <https://grafana.com/docs/k6/latest/>. Acesso em: 4 dez. 2026.

JIA, Y.; HARMAN, M. An analysis and survey of the development of mutation testing. **IEEE Transactions on Software Engineering**, [*s. l.*], v. 37, n. 5, p. 649-678, 2011.

KRAWCZYK, H.; BELLARE, M.; CANETTI, R. **HMAC**: keyed-hashing for message authentication. RFC 2104. [*S. l.*]: IETF, 1997. Disponível em: <https://www.rfc-editor.org/rfc/rfc2104>. Acesso em: 4 dez. 2026.

KRAWCZYK, H.; ERONEN, P. **HMAC-based Extract-and-Expand Key Derivation Function (HKDF)**. RFC 5869. [*S. l.*]: IETF, 2010. Disponível em: <https://www.rfc-editor.org/rfc/rfc5869>. Acesso em: 4 dez. 2026.

OPENJS FOUNDATION. **Node.js documentation**. [*S. l.*], 2026. Disponível em: <https://nodejs.org/docs/latest-v22.x/api/>. Acesso em: 4 dez. 2026.

OWASP FOUNDATION. **OWASP API Security Top 10 2023**. [*S. l.*], 2023. Disponível em: <https://owasp.org/API-Security/>. Acesso em: 4 dez. 2026.

PERCIVAL, C.; JOSEFSSON, S. **The scrypt password-based key derivation function**. RFC 7914. [*S. l.*]: IETF, 2016. Disponível em: <https://www.rfc-editor.org/rfc/rfc7914>. Acesso em: 4 dez. 2026.

POSTGRESQL GLOBAL DEVELOPMENT GROUP. **PostgreSQL 16 documentation**. [*S. l.*], 2026. Disponível em: <https://www.postgresql.org/docs/16/>. Acesso em: 4 dez. 2026.

SAKIMURA, N. *et al*. **OpenID Connect Core 1.0**. [*S. l.*]: OpenID Foundation, 2014. Disponível em: <https://openid.net/specs/openid-connect-core-1_0.html>. Acesso em: 4 dez. 2026.

SCHEMATHESIS. **Schemathesis documentation**. [*S. l.*], 2026. Disponível em: <https://schemathesis.readthedocs.io>. Acesso em: 4 dez. 2026.

SEMGREP. **Semgrep documentation**. [*S. l.*], 2026. Disponível em: <https://semgrep.dev/docs/>. Acesso em: 4 dez. 2026.

SEQUELIZE. **Sequelize v6 documentation**. [*S. l.*], 2026. Disponível em: <https://sequelize.org/docs/v6/>. Acesso em: 4 dez. 2026.

SHOSTACK, A. **Threat modeling**: designing for security. Indianapolis: Wiley, 2014.

SONARSOURCE. **SonarQube Cloud documentation**. [*S. l.*], 2026. Disponível em: <https://docs.sonarsource.com/sonarqube-cloud/>. Acesso em: 4 dez. 2026.

SOUPPAYA, M.; SCARFONE, K.; DODSON, D. **Secure Software Development Framework (SSDF) version 1.1**: recommendations for mitigating the risk of software vulnerabilities. NIST Special Publication 800-218. Gaithersburg: National Institute of Standards and Technology, 2022.

STRYKER MUTATOR. **StrykerJS documentation**. [*S. l.*], 2026. Disponível em: <https://stryker-mutator.io/docs/>. Acesso em: 4 dez. 2026.

UNICAMP BLACK NETWORK. **Quem somos**. Campinas, 2026. Disponível em: <https://www.redeubn.com.br>. Acesso em: 4 dez. 2026.

ZAP. **ZAP documentation**. [*S. l.*], 2026. Disponível em: <https://www.zaproxy.org/docs/>. Acesso em: 4 dez. 2026.

## Apêndice A: rotas da API

O Quadro 10 lista as rotas da API, agrupadas por perfil. Todas ficam sob o prefixo `/api/v1`, estão descritas na especificação OpenAPI (`api/openapi.yaml`) e exigem o token de sessão, exceto as indicadas como públicas.

**Quadro 10: Rotas da API (`/api/v1`)**

| Método e rota | Quem acessa | Função |
| --- | --- | --- |
| `POST /auth/login` | Todos | Login por e-mail ou usuário; devolve o token e indica se falta aceitar o termo |
| `GET /auth/terms` | Público | Texto e versão do Termo de Aceite |
| `POST /auth/register/participant` | Público | Cadastro de participante |
| `POST /auth/register/company` | Público | Solicitação de cadastro de empresa (fica pendente) |
| `POST /auth/logout · GET /me · POST /me/password` | Logado | Sessão e conta |
| `GET /me/terms · POST /me/terms/accept` | Logado | Consultar e aceitar o termo |
| `GET /me/qr · POST /me/qr/rotate` | Participante | QR de acesso e geração de um novo (revoga o anterior) |
| `GET /me/qr/file` | Participante | QR em PNG ou PDF |
| `POST /me/complete-profile · PATCH /me/profile` | Participante | Completar e editar o cadastro |
| `GET /me/activity` | Participante | Entradas e estandes que leram o QR |
| `GET /me/stands · PUT /me/stands/:companyId` | Participante | Mapa: visitados, "quero visitar" e anotações |
| `GET /me/missions` | Participante | Missões e progresso |
| `GET /event/map` | Logado | Planta do evento e posição dos estandes |
| `GET /companies · GET /companies/:id` | Público | Vitrine de empresas aprovadas |
| `POST /company/scans` | Empresa aprovada | Leitura de QR no estande (idempotente) |
| `GET, PATCH e DELETE /company/interests` | Empresa | Lista de interessados e notas |
| `/company/members` | Conta principal | Funcionários: cadastrar, desativar, reativar e redefinir senha |
| `GET e POST /company/raffles` | Empresa | Sorteios e histórico |
| `POST /company/exports` | Empresa | Exportação protegida (mailing só com permissão) |
| `GET e PATCH /company/profile` | Empresa | Dados exibidos na vitrine |
| `GET /staff/companies · POST .../approve e .../reject` | Equipe | Solicitações, aprovação e recusa com motivo |
| `PUT /staff/companies/mailing-access` | Equipe | Empresas autorizadas a exportar o mailing |
| `POST e PATCH /staff/companies` | Equipe | Cadastro e edição de empresas já aprovadas |
| `POST /staff/checkins` | Equipe | Leitura de QR na portaria (idempotente, uma entrada por dia) |
| `GET e PUT /staff/event-days` | Equipe | Dias da feira |
| `GET /staff/dashboard, /hourly e /absent` | Equipe | Painel, movimento por hora e faltantes |
| `GET /staff/participants` | Equipe | Busca de participante |
| `POST /staff/accounts` | Equipe | Nova conta da equipe |
| `/staff/missions e /staff/rewards` | Equipe | Missões, concluintes e balcão de prêmios |
| `PUT /staff/event-map` | Equipe | Imagem da planta e posição dos estandes |
| `POST /staff/exports` | Equipe | Exportação protegida de participantes ou interessados |
| `POST /staff/integrations/...` | Equipe | Importações e reenvio de visitas ao fair-monitor |
