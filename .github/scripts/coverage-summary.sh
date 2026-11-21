#!/usr/bin/env bash
# Resume um lcov.info (linhas cobertas / total) no resumo da execução do Actions.
#   bash .github/scripts/coverage-summary.sh <arquivo lcov> "<título>"
set -euo pipefail
file="$1"
title="$2"
read -r hit total < <(awk -F: '/^LH:/{h+=$2} /^LF:/{t+=$2} END{print h+0, t+0}' "$file")
pct=$(awk -v h="$hit" -v t="$total" 'BEGIN{ if (t==0) print "0.0"; else printf "%.1f", 100*h/t }')
echo "Cobertura de linhas ($title): $pct% ($hit de $total)"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "### Cobertura: $title" >> "$GITHUB_STEP_SUMMARY"
  echo "**$pct%** das linhas ($hit de $total)" >> "$GITHUB_STEP_SUMMARY"
fi
