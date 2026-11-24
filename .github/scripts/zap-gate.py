"""Lê o relatório JSON do OWASP ZAP e falha (exit 1) se houver alerta de risco
ALTO. Médio, baixo e informativo aparecem no resumo e no relatório HTML.

Uso (na pasta api/, onde o ZAP grava os relatórios):
    python3 ../.github/scripts/zap-gate.py reports/zap.json

Por segurança, só lê arquivos .json dentro de ./reports (sem "..", caminho
absoluto ou link simbólico apontando para fora).
"""

import json
import os
import sys
from pathlib import Path

NAMES = {"3": "Alto", "2": "Médio", "1": "Baixo", "0": "Informativo"}
REPORTS_DIR = (Path.cwd() / "reports").resolve()
MAX_BYTES = 50 * 1024 * 1024


def report_path(arg: str) -> Path:
    """Caminho do relatório, garantido dentro de REPORTS_DIR."""
    path = (Path.cwd() / arg).resolve()  # resolve "..", absolutos e links
    if not path.is_relative_to(REPORTS_DIR):
        sys.exit(f"zap-gate: o relatório precisa estar em {REPORTS_DIR}")
    if path.suffix != ".json" or not path.is_file():
        sys.exit(f"zap-gate: relatório JSON não encontrado: {path}")
    if path.stat().st_size > MAX_BYTES:
        sys.exit("zap-gate: relatório grande demais")
    return path


def clean(value) -> str:
    """Texto vindo do relatório, sem quebrar a tabela Markdown do resumo."""
    return " ".join(str(value).split()).replace("|", "\\|")[:200]


def main() -> int:
    if len(sys.argv) != 2:
        sys.exit("uso: zap-gate.py reports/zap.json")
    with report_path(sys.argv[1]).open(encoding="utf-8") as fh:
        report = json.load(fh)

    alerts = [a for site in report.get("site", []) for a in site.get("alerts", [])]
    counts = dict.fromkeys(NAMES, 0)
    for a in alerts:
        code = str(a.get("riskcode", "0"))
        counts[code if code in NAMES else "0"] += 1

    lines = ["### OWASP ZAP", "| Risco | Alertas |", "|---|---|"]
    lines += [f"| {NAMES[k]} | {counts[k]} |" for k in ("3", "2", "1", "0")]
    high = [a for a in alerts if str(a.get("riskcode")) == "3"]
    if high:
        lines += ["", "**Alertas de risco alto:**"]
        lines += [f"- {clean(a.get('alert'))} ({clean(a.get('count', '?'))} ocorrência(s))" for a in high]
    text = "\n".join(lines)
    print(text)

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write(text + "\n")
    return 1 if high else 0


if __name__ == "__main__":
    sys.exit(main())
