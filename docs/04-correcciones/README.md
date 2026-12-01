# 04 · Corrección de vulnerabilidades

Criterio 5 de la rúbrica: implementación efectiva de soluciones y documentación del proceso de corrección.

| Elemento | Contenido |
|----------|-----------|
| [registro-correcciones.md](registro-correcciones.md) | Proceso seguido, resumen antes/después, corrección de cada hallazgo con código antes y después, commit y verificación, estado de los requerimientos, pendientes y riesgos residuales. |
| [scripts/verificar_navegador.py](scripts/verificar_navegador.py) | Prueba en Chrome real: XSS con datos maliciosos y funcionamiento de la CSP. |
| [resultados/](resultados/) | Salida de la prueba en navegador antes y después de corregir. |
| [`../03-pruebas-seguridad/resultados/despues-correcciones/`](../03-pruebas-seguridad/resultados/despues-correcciones/) | Semgrep, npm audit, Gitleaks, ZAP y pruebas automatizadas después de corregir. |

**Resultado:** 11 de los 14 hallazgos se corrigieron en el código. Los 3 restantes (H-01, H-04 y H-14) dependen de acciones del equipo en MongoDB Atlas o ya quedaron cubiertos por las reglas de Gitleaks. Las 26 pruebas automatizadas pasan y el navegador pasó de ejecutar 27 scripts maliciosos a 0.
