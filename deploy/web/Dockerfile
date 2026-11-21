# Imagem do site: o servidor Caddy (HTTPS automático + proxy para a API) com o
# app Flutter compilado para web dentro. O build é feito no CI:
#   flutter build web --release   (em mobile/)
#   docker build -f deploy/web/Dockerfile mobile/build/web
FROM caddy:2-alpine
COPY . /srv/web
# Caddy precisa abrir as portas 80 e 443; o resto do sistema de arquivos é só leitura.
EXPOSE 80 443
