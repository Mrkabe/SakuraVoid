# 03 · Pruebas de seguridad

Criterio 4 de la rúbrica: ejecución y documentación clara de pruebas, resultados e interpretación adecuada, y recomendaciones basadas en los resultados.

| Elemento | Contenido |
|----------|-----------|
| [informe-pruebas.md](informe-pruebas.md) | Informe de la línea base: herramientas, metodología, resultados de cada herramienta con su interpretación (verdaderos y falsos positivos), 14 hallazgos consolidados, controles que funcionan, limitaciones y recomendaciones. |
| [resultados/linea-base/](resultados/linea-base/) | Salidas de Semgrep, npm audit, Gitleaks (sin el valor de los secretos), OWASP ZAP y las pruebas automatizadas. |
| [scripts/servidor-sin-bd.js](scripts/servidor-sin-bd.js) | Levanta la app sin base de datos para el análisis dinámico. |
| [`../../.semgrep/reglas-sakuravoid.yml`](../../.semgrep/reglas-sakuravoid.yml) | 7 reglas SAST propias derivadas del modelo de amenazas. |
| [`../../.gitleaks.toml`](../../.gitleaks.toml) | Configuración de Gitleaks con reglas para cadenas de MongoDB y secretos JWT. |
| [`../../BACKEND/tests/seguridad.test.js`](../../BACKEND/tests/seguridad.test.js) | 12 pruebas automatizadas de seguridad (`npm test`). |

**Resultado de la línea base:** 3 hallazgos críticos, 4 altos, 3 medios y 4 bajos. Las pruebas automatizadas quedan en 5 que pasan y 7 que fallan; las 7 fallas confirman vulnerabilidades y deben pasar después de la fase de correcciones.
