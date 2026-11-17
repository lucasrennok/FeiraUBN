// Termo de Aceite de uso, armazenamento e compartilhamento de dados (LGPD).
//
// A versão fica gravada na conta de quem aceitou (accounts.terms_version) e em
// terms_acceptances (prova do aceite). Ao mudar o texto, troque a VERSÃO: todo
// mundo terá de aceitar de novo no próximo login.
//
// O texto é um modelo para o evento. A organização da UBN deve revisá-lo com o
// jurídico antes de publicar (controlador, contato do encarregado e prazos).
const TERMS_VERSION = '2026-11-v2';

const TERMS_TITLE = 'Termo de Aceite de Uso, Armazenamento e Compartilhamento de Dados';

const TERMS_TEXT = `Este termo explica como o aplicativo da Feira UBN usa os seus dados pessoais, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD). Leia com atenção antes de aceitar.

1. Quem trata os dados
A organização da Feira UBN é a controladora dos dados tratados neste aplicativo. Dúvidas e pedidos sobre seus dados podem ser feitos pelos canais oficiais da organização do evento.

2. Quais dados coletamos
- Participantes: nome, etnia (autodeclaração), curso, e-mail, CPF e telefone, que são obrigatórios no cadastro; universidade e LinkedIn, opcionais; e ainda número de inscrição, registros de entrada no evento, estandes visitados, missões concluídas, prêmios e anotações pessoais feitas no mapa.
- Empresas e funcionários de empresas: razão social, CNPJ, nome, cargo, e-mail, usuário de acesso e telefone do responsável.
- Organização: nome e e-mail dos funcionários do evento.
O CPF é guardado criptografado e serve para identificar a inscrição e compor o mailing do evento. As senhas são guardadas apenas em forma de hash, sem possibilidade de leitura.

3. Dado sensível: etnia
A etnia (raça/cor, nas categorias do IBGE) é um dado pessoal sensível (art. 11 da LGPD). Ela é coletada por autodeclaração, com o seu consentimento específico dado por este termo, para gerar indicadores de diversidade e inclusão do evento e apoiar ações de inclusão da organização e das empresas parceiras. Você pode escolher "Prefiro não informar" e pode mudar a resposta a qualquer momento no seu perfil.

4. Para que usamos
- Controlar o acesso ao evento por QR Code e evitar fraudes;
- Registrar a visita aos estandes e montar a lista de interesse de cada empresa;
- Calcular o progresso das missões (gamificação), entregar prêmios e realizar sorteios das empresas entre os visitantes do estande;
- Compor o mailing do evento e gerar indicadores e relatórios da organização;
- Manter a segurança do sistema e cumprir obrigações legais.

5. Com quem compartilhamos
- Empresas, ao ler o seu QR Code no estande: recebem seu nome, universidade e curso. E-mail, telefone e LinkedIn só são enviados se você ativar a opção de compartilhar seus dados com as empresas.
- Empresas autorizadas pela organização a exportar o mailing do evento: recebem, apenas de quem ativou a opção de compartilhar dados com as empresas, nome, etnia, curso, e-mail, CPF, telefone, universidade e LinkedIn. A organização escolhe quais empresas têm essa permissão e pode retirá-la a qualquer momento.
- Sistemas da própria organização (fair-monitor e base de inscrições do Sympla), para manter relatórios, prêmios e sorteios do evento.
Todas as exportações são arquivos CSV ou Excel protegidos por senha, sem senhas ou credenciais, e ficam registradas (quem exportou, o quê e quando). Você pode desligar o compartilhamento com as empresas a qualquer momento no perfil. Não vendemos dados pessoais.

6. Armazenamento e segurança
Os dados ficam em servidores na nuvem com acesso restrito, comunicação criptografada (HTTPS), CPF criptografado e registro das exportações realizadas. Os dados são mantidos pelo tempo necessário às finalidades do evento e às obrigações legais, e depois eliminados ou anonimizados.

7. Seus direitos
Você pode pedir confirmação, acesso, correção, anonimização, portabilidade ou eliminação dos seus dados, e revogar o consentimento (inclusive o da etnia e o de compartilhamento com as empresas) a qualquer momento, nos termos do art. 18 da LGPD. A revogação não afeta o que já foi feito com base no consentimento anterior.

8. Aceite
Ao marcar "Li e aceito", você declara que leu este termo e concorda com o uso, armazenamento e compartilhamento dos seus dados nas condições acima, incluindo o tratamento do dado sensível de etnia descrito no item 3. Se o termo mudar, pediremos um novo aceite no próximo acesso.`;

function termsView() {
  return { version: TERMS_VERSION, title: TERMS_TITLE, text: TERMS_TEXT };
}

module.exports = { TERMS_VERSION, TERMS_TITLE, TERMS_TEXT, termsView };
