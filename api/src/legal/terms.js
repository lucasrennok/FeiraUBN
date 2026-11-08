// Termo de Aceite de uso, armazenamento e compartilhamento de dados (LGPD).
//
// A versão fica gravada na conta de quem aceitou (accounts.terms_version) e em
// terms_acceptances (prova do aceite). Ao mudar o texto, troque a VERSÃO: todo
// mundo terá de aceitar de novo no próximo login.
//
// O texto é um modelo para o evento. A organização da UBN deve revisá-lo com o
// jurídico antes de publicar (controlador, contato do encarregado e prazos).
const TERMS_VERSION = '2026-11-v1';

const TERMS_TITLE = 'Termo de Aceite de Uso, Armazenamento e Compartilhamento de Dados';

const TERMS_TEXT = `Este termo explica como o aplicativo da Feira UBN usa os seus dados pessoais, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD). Leia com atenção antes de aceitar.

1. Quem trata os dados
A organização da Feira UBN é a controladora dos dados tratados neste aplicativo. Dúvidas e pedidos sobre seus dados podem ser feitos pelos canais oficiais da organização do evento.

2. Quais dados coletamos
- Participantes: nome, e-mail, telefone, universidade, curso, LinkedIn (opcional), número de inscrição, registros de entrada no evento, estandes visitados, missões concluídas, prêmios e anotações pessoais feitas no mapa.
- Empresas e funcionários de empresas: razão social, CNPJ, nome, cargo, e-mail, usuário de acesso e telefone do responsável.
- Organização: nome e e-mail dos funcionários do evento.
O CPF, quando pedido para confirmar a inscrição, não é armazenado: guardamos apenas um código irreversível (hash) para conferência. Senhas também são guardadas só em forma de hash.

3. Para que usamos
- Controlar o acesso ao evento por QR Code e evitar fraudes;
- Registrar a visita aos estandes e montar a lista de interesse de cada empresa;
- Calcular o progresso das missões (gamificação) e entregar prêmios;
- Realizar sorteios das empresas entre os visitantes do estande;
- Gerar indicadores e relatórios da organização do evento;
- Manter a segurança do sistema e cumprir obrigações legais.

4. Com quem compartilhamos
- Empresas participantes: quando uma empresa lê o seu QR Code no estande, ela recebe seu nome, universidade e curso. E-mail, telefone e LinkedIn só são enviados se você ativar a opção "Compartilhar meu contato com as empresas", que pode ser desligada a qualquer momento no perfil.
- Sistemas da própria organização (fair-monitor e base de inscrições do Sympla), para manter relatórios, prêmios e sorteios do evento.
- Exportações: empresas e organização podem exportar listas (CSV ou Excel) protegidas por senha, contendo apenas dados de identificação e contato permitidos por este termo — nunca senhas ou credenciais.
Não vendemos dados pessoais.

5. Armazenamento e segurança
Os dados ficam em servidores na nuvem com acesso restrito, comunicação criptografada (HTTPS) e registro das exportações realizadas. Os dados são mantidos pelo tempo necessário às finalidades do evento e às obrigações legais, e depois eliminados ou anonimizados.

6. Seus direitos
Você pode pedir confirmação, acesso, correção, anonimização, portabilidade ou eliminação dos seus dados, e revogar o consentimento de compartilhamento de contato a qualquer momento, nos termos do art. 18 da LGPD.

7. Aceite
Ao marcar "Li e aceito", você declara que leu este termo e concorda com o uso, armazenamento e compartilhamento dos seus dados nas condições acima. Se o termo mudar, pediremos um novo aceite no próximo acesso.`;

function termsView() {
  return { version: TERMS_VERSION, title: TERMS_TITLE, text: TERMS_TEXT };
}

module.exports = { TERMS_VERSION, TERMS_TITLE, TERMS_TEXT, termsView };
