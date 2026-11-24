#!/usr/bin/env bash
# SAST com Semgrep usando as regras oficiais (github.com/semgrep/semgrep-rules)
# fixadas num commit: o resultado é o mesmo na sua máquina e no CI, e só muda
# quando alguém atualiza o commit abaixo de propósito.
#
#   bash .github/scripts/semgrep.sh            (precisa de: pip install semgrep)
set -euo pipefail
RULES_COMMIT="a5ad1714f00c9f7fde980cab0ea1d6dc6d414fd2" # semgrep-rules, 2026-11-10
RULES_DIR="${SEMGREP_RULES_DIR:-${RUNNER_TEMP:-/tmp}/semgrep-rules}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ ! -d "$RULES_DIR/.git" ]]; then
  git init -q "$RULES_DIR"
  git -C "$RULES_DIR" remote add origin https://github.com/semgrep/semgrep-rules
fi
git -C "$RULES_DIR" fetch -q --depth 1 origin "$RULES_COMMIT"
git -C "$RULES_DIR" checkout -q FETCH_HEAD

# Conjuntos de regras: Express/Node, segredos no código, Dockerfile e compose.
SETS=(
  javascript/express
  javascript/lang/security
  javascript/sequelize
  javascript/jsonwebtoken
  generic/secrets
  dockerfile/security
  dockerfile/correctness
  dockerfile/best-practice
  yaml/docker-compose/security
)
configs=()
cd "$RULES_DIR"
for set in "${SETS[@]}"; do
  while IFS= read -r f; do configs+=(--config "$f"); done < <(find "$set" -name '*.yaml' ! -name '*.test.yaml' | sort)
done

mkdir -p "$REPO/reports"
# Workflows do GitHub ficam com o zizmor e o actionlint; o app Flutter com o dart analyze.
semgrep scan "${configs[@]}" --metrics=off --error \
  --exclude node_modules --exclude mobile --exclude .github --exclude 'api/test' \
  --sarif-output "$REPO/reports/semgrep.sarif" --text "$REPO"
