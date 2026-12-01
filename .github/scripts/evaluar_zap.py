"""Compuerta de calidad para los reportes JSON de OWASP ZAP.

Falla (código de salida 1) si hay alertas de riesgo Medio o Alto que no estén
en la lista de riesgos aceptados. Cada excepción está justificada en
docs/04-correcciones/registro-correcciones.md (sección de riesgos residuales).

Uso: python3 evaluar_zap.py reporte1.json [reporte2.json ...]
"""

import json
import sys

RIESGO_MINIMO_BLOQUEANTE = 2  # 0 informativo, 1 bajo, 2 medio, 3 alto

# (id del plugin, nombre exacto de la alerta) -> justificación
ACEPTADOS = {
    ("10055", "CSP: style-src unsafe-inline"):
        "Las vistas usan estilos en línea; el CSS no ejecuta código (riesgo residual aceptado).",
    ("10202", "Absence of Anti-CSRF Tokens"):
        "Falso positivo: la sesión va en el encabezado Authorization, no en cookies.",
}

NIVELES = {0: "Informativo", 1: "Bajo", 2: "Medio", 3: "Alto"}

bloqueantes = []
for archivo in sys.argv[1:]:
    reporte = json.load(open(archivo, encoding="utf-8"))
    print(f"\n== {archivo}")
    for sitio in reporte.get("site", []):
        for alerta in sorted(sitio.get("alerts", []), key=lambda a: -int(a["riskcode"])):
            riesgo = int(alerta["riskcode"])
            clave = (alerta["pluginid"], alerta["alert"])
            estado = "aceptado" if clave in ACEPTADOS else ("BLOQUEA" if riesgo >= RIESGO_MINIMO_BLOQUEANTE else "ok")
            print(f"  [{NIVELES[riesgo]:11}] {alerta['alert']} (plugin {alerta['pluginid']}, "
                  f"{alerta.get('count', len(alerta.get('instances', [])))} instancias) -> {estado}")
            if estado == "BLOQUEA":
                ejemplo = alerta.get("instances", [{}])[0]
                bloqueantes.append(f"{alerta['alert']} en {ejemplo.get('method', '')} {ejemplo.get('uri', '')}")

for clave, motivo in ACEPTADOS.items():
    print(f"\nExcepción aceptada: {clave[1]} -> {motivo}")

if bloqueantes:
    print("\n❌ Alertas de riesgo Medio o Alto sin aceptar:")
    for b in bloqueantes:
        print(f"::error::ZAP: {b}")
    sys.exit(1)

print("\n✅ ZAP sin alertas bloqueantes.")
