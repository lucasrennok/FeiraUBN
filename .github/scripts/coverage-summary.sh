#!/usr/bin/env bash
# Mostra a cobertura de testes (arquivo lcov.info) na página da execução do
# GitHub Actions: o total e uma tabela por arquivo, do menos coberto ao mais.
#   bash .github/scripts/coverage-summary.sh <arquivo lcov> "<título>"
set -euo pipefail
file="$1"
title="$2"

table=$(awk -F: '
  /^SF:/ { f = $2; sub(/^.*\/(api|mobile)\//, "", f); files[f] = 1 }
  /^LF:/ { lf[f] += $2; tlf += $2 }
  /^LH:/ { lh[f] += $2; tlh += $2 }
  /^BRF:/ { bf[f] += $2; tbf += $2 }
  /^BRH:/ { bh[f] += $2; tbh += $2 }
  END {
    printf "TOTAL|%.1f|%d|%d|%s\n", (tlf ? 100 * tlh / tlf : 0), tlh, tlf, (tbf ? sprintf("%.1f%%", 100 * tbh / tbf) : "-")
    for (k in files) {
      printf "%s|%.1f|%d|%d|%s\n", k, (lf[k] ? 100 * lh[k] / lf[k] : 100), lh[k], lf[k], (bf[k] ? sprintf("%.1f%%", 100 * bh[k] / bf[k]) : "-")
    }
  }' "$file")

total=$(echo "$table" | head -1)
pct=$(echo "$total" | cut -d'|' -f2)
echo "Cobertura de linhas ($title): $pct%"
echo "$table" | tail -n +2 | sort -t'|' -k2 -n | awk -F'|' '{ printf "  %6s%%  %s\n", $2, $1 }'

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "### Cobertura de testes: $title"
    echo
    echo "**$pct% das linhas** ($(echo "$total" | cut -d'|' -f3) de $(echo "$total" | cut -d'|' -f4)) · ramos: $(echo "$total" | cut -d'|' -f5)"
    echo
    echo "<details><summary>Por arquivo (do menos coberto ao mais)</summary>"
    echo
    echo "| Arquivo | Linhas | Cobertas | Ramos |"
    echo "|---|---:|---:|---:|"
    echo "$table" | tail -n +2 | sort -t'|' -k2 -n | awk -F'|' '{ printf "| `%s` | %s%% | %s/%s | %s |\n", $1, $2, $3, $4, $5 }'
    echo
    echo "</details>"
  } >> "$GITHUB_STEP_SUMMARY"
fi
