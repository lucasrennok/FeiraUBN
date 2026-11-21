#!/bin/bash
# Backup diário do banco (RDS ou o Postgres local da EC2) para o S3.
#
# Roda sozinho todo dia (timer ubn-backup.timer, instalado pelo deploy). Para
# rodar na mão:  sudo /opt/ubn/backup.sh
#
# Precisa de, no /opt/ubn/.env:
#   BACKUP_S3_BUCKET=nome-do-bucket      (sem isso, não faz nada)
# e o papel da EC2 com a política deploy/aws/iam/ec2-backup-s3-policy.json.
# O bucket apaga sozinho os backups com mais de 30 dias
# (deploy/aws/s3-backup-lifecycle.json). Restaurar: veja DEPLOY.md.
set -euo pipefail
cd /opt/ubn

BUCKET="$(grep -E '^BACKUP_S3_BUCKET=' .env | tail -1 | cut -d= -f2- | tr -d '"' || true)"
if [[ -z "$BUCKET" ]]; then
  echo "BACKUP_S3_BUCKET vazio no .env: backup desligado."
  exit 0
fi
REGION="$(grep -E '^AWS_REGION=' .env | tail -1 | cut -d= -f2- | tr -d '"' || true)"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$(mktemp /tmp/ubn-db-XXXXXX.sql.gz)"
trap 'rm -f "$FILE"' EXIT

set -a
# shellcheck disable=SC1091
. ./images.env
set +a
docker compose --profile backup run --rm -T backup > "$FILE"

# Dump vazio ou corrompido não vai para o S3.
if ! gzip -t "$FILE" || [[ $(gzip -dc "$FILE" | head -c 2000 | grep -c 'PostgreSQL database dump') -eq 0 ]]; then
  echo "Backup inválido; nada enviado." >&2
  exit 1
fi

aws s3 cp "$FILE" "s3://$BUCKET/db/ubn-$STAMP.sql.gz" \
  ${REGION:+--region "$REGION"} --sse AES256 --only-show-errors
echo "Backup enviado: s3://$BUCKET/db/ubn-$STAMP.sql.gz ($(du -h "$FILE" | cut -f1))"
