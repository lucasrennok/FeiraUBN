#!/usr/bin/env bash
# DAST por fuzzing: o Schemathesis lê o openapi.yaml e manda centenas de
# requisições geradas (válidas, inválidas e extremas) para cada rota, logado
# como cada tipo de usuário. Falha se alguma resposta for erro 5xx (o servidor
# não pode quebrar com entrada nenhuma).
#
#   DAST_TOKEN_* vêm de scripts/dast/tokens.js
#   bash scripts/dast/schemathesis.sh http://localhost:3001/api/v1
set -euo pipefail
URL="${1:-http://localhost:3001/api/v1}"
N="${ST_MAX_EXAMPLES:-25}"
mkdir -p reports
status=0

run() {
  local name="$1" token="$2"
  shift 2
  local auth=()
  [[ -n "$token" ]] && auth=(-H "Authorization: Bearer $token")
  echo "::group::Schemathesis ($name)"
  st run openapi.yaml --url "$URL" "${auth[@]}" \
    --checks not_a_server_error \
    --max-examples "$N" --seed 20261120 --workers 1 \
    --report junit --report-junit-path "reports/schemathesis-$name.xml" \
    "$@" || status=1
  echo "::endgroup::"
}

# Ordem importa: a organização por último (ela pode recusar a empresa de teste).
run publico "" --include-path-regex '^/(auth/terms|auth/login|auth/register/.*|companies.*)$'
# Troca de senha derruba as sessões abertas (inclusive a do próprio DAST).
run participante "${DAST_TOKEN_PARTICIPANT:?}" --include-path-regex '^/(me.*|event/map)$' --exclude-path /me/password
run empresa "${DAST_TOKEN_COMPANY:?}" --include-path-regex '^/company/.*'
# Integrações chamam sistemas externos (BigQuery, fair-monitor): fora do DAST.
run organizacao "${DAST_TOKEN_STAFF:?}" --include-path-regex '^/staff/.*' --exclude-path-regex '^/staff/integrations/'
exit $status
