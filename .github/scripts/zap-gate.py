"""Lê o relatório JSON do OWASP ZAP e falha (exit 1) se houver alerta de risco
ALTO. Médio, baixo e informativo aparecem no resumo e no relatório HTML."""
import json
import os
import sys

NAMES = {"3": "Alto", "2": "Médio", "1": "Baixo", "0": "Informativo"}
report = json.load(open(sys.argv[1], encoding="utf-8"))
alerts = [a for site in report.get("site", []) for a in site.get("alerts", [])]
counts = {k: 0 for k in NAMES}
for a in alerts:
    counts[str(a.get("riskcode", "0"))] = counts.get(str(a.get("riskcode", "0")), 0) + 1

lines = ["### OWASP ZAP", "| Risco | Alertas |", "|---|---|"]
lines += [f"| {NAMES[k]} | {counts[k]} |" for k in ("3", "2", "1", "0")]
high = [a for a in alerts if str(a.get("riskcode")) == "3"]
if high:
    lines += ["", "**Alertas de risco alto:**"] + [f"- {a.get('alert')} ({a.get('count', '?')} ocorrência(s))" for a in high]
text = "\n".join(lines)
print(text)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as fh:
        fh.write(text + "\n")
sys.exit(1 if high else 0)
