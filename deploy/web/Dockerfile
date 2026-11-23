# Imagem do site: o servidor Caddy (HTTPS automático + proxy para a API) com o
# app Flutter compilado para web dentro. O build é feito no CI:
#   flutter build web --release        (em mobile/)
#   mkdir -p site && cp -r mobile/build/web site/web
#   docker build -f deploy/web/Dockerfile site
FROM caddy:2-alpine

# Usuário sem privilégios. O Docker já deixa abrir as portas 80/443 sem root;
# os certificados (/data) e a configuração automática (/config) são dele.
RUN addgroup -S -g 10001 web \
 && adduser -S -D -H -u 10001 -G web -s /sbin/nologin web \
 && chown -R web:web /data /config

# Só a pasta do site (não o contexto inteiro). Fica do root: o Caddy lê, não altera.
COPY web/ /srv/web/

USER 10001:10001
EXPOSE 80 443
