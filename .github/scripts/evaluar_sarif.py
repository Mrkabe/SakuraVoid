"""Compuerta de calidad para resultados SARIF de CodeQL.

Muestra todos los hallazgos y falla (código 1) si alguno tiene severidad de
seguridad alta o crítica (security-severity >= 7.0) o nivel "error".

Uso: python3 evaluar_sarif.py resultados/*.sarif
"""

import json
import sys

UMBRAL = 7.0

bloqueantes = 0
total = 0
for archivo in sys.argv[1:]:
    sarif = json.load(open(archivo, encoding="utf-8"))
    for corrida in sarif.get("runs", []):
        reglas = {}
        for comp in [corrida["tool"]["driver"], *corrida["tool"].get("extensions", [])]:
            for regla in comp.get("rules", []):
                reglas[regla["id"]] = regla

        for r in corrida.get("results", []):
            total += 1
            regla = reglas.get(r.get("ruleId"), {})
            severidad = float(regla.get("properties", {}).get("security-severity", 0) or 0)
            nivel = r.get("level") or regla.get("defaultConfiguration", {}).get("level", "warning")
            ubicacion = r["locations"][0]["physicalLocation"]
            ruta = ubicacion["artifactLocation"]["uri"]
            linea = ubicacion.get("region", {}).get("startLine", 0)
            mensaje = r["message"]["text"].replace("\n", " ")[:200]
            bloquea = severidad >= UMBRAL or nivel == "error"
            bloqueantes += bloquea
            marca = "BLOQUEA" if bloquea else "aviso"
            print(f"[{marca}] {r.get('ruleId')} (severidad {severidad}) {ruta}:{linea} - {mensaje}")
            if bloquea:
                print(f"::error file={ruta},line={linea}::{r.get('ruleId')}: {mensaje}")

print(f"\nCodeQL: {total} hallazgo(s), {bloqueantes} bloqueante(s).")
if bloqueantes:
    sys.exit(1)
print("✅ Sin hallazgos bloqueantes.")
