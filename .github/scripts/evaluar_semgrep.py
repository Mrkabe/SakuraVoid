"""Compuerta de calidad para Semgrep.

Falla (código de salida 1) si:
  - Alguna regla propia de SakuraVoid (.semgrep/) encuentra algo, o
  - Alguna regla de la comunidad reporta un hallazgo de severidad ERROR.

Los avisos WARNING/INFO de la comunidad se muestran pero no bloquean, porque
en la línea base se revisaron y son falsos positivos o avisos de calidad
(ver docs/03-pruebas-seguridad/informe-pruebas.md).

Uso: python3 evaluar_semgrep.py semgrep.json
"""

import collections
import json
import sys

datos = json.load(open(sys.argv[1], encoding="utf-8"))
hallazgos = datos.get("results", [])

# Las reglas propias se reconocen por su metadato "amenaza" (T-xx del modelo).
propios = [h for h in hallazgos if "amenaza" in h["extra"].get("metadata", {})]
errores = [h for h in hallazgos if h not in propios and h["extra"]["severity"] == "ERROR"]

print(f"Semgrep: {len(hallazgos)} resultados en total")
conteo = collections.Counter((h["extra"]["severity"], h["check_id"].split(".")[-1]) for h in hallazgos)
for (severidad, regla), n in sorted(conteo.items()):
    print(f"  {severidad:8} {n:3}  {regla}")

bloqueantes = propios + errores
for h in bloqueantes:
    print(f"::error file={h['path']},line={h['start']['line']}::"
          f"[{h['check_id'].split('.')[-1]}] {h['extra']['message'].strip()[:300]}")

if bloqueantes:
    print(f"\n❌ {len(bloqueantes)} hallazgo(s) bloqueante(s): {len(propios)} de reglas propias, "
          f"{len(errores)} de severidad ERROR.")
    sys.exit(1)

print("\n✅ Sin hallazgos bloqueantes.")
