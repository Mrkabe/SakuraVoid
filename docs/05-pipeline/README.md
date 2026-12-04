# 05 · Seguridad en el pipeline de CI/CD

Criterio 6 de la rúbrica: integración efectiva de seguridad en CI/CD, y documentación y explicación del proceso.

| Elemento | Contenido |
|----------|-----------|
| [pipeline.md](pipeline.md) | Objetivo, diagrama, etapas y compuertas de calidad, DAST con base de datos, seguridad del propio pipeline, historial de ejecuciones (2 fallidas con hallazgos reales y 1 exitosa), cómo ver resultados, configuración pendiente y limitaciones. |
| [`../../.github/workflows/`](../../.github/workflows/) | `seguridad.yml` (pruebas, SAST, SCA, secretos, DAST), `codeql.yml` y `revision-dependencias.yml`. |
| [`../../.github/scripts/`](../../.github/scripts/) | Compuertas de calidad (Semgrep, ZAP, CodeQL) y preparación de datos para el DAST. |
| [`../api/openapi.yaml`](../api/openapi.yaml) | Especificación de la API, usada por ZAP para el escaneo activo. |

**Resultado:** cada push pasa por 38 pruebas automatizadas, Semgrep, CodeQL, npm audit, Gitleaks y OWASP ZAP contra la app real con MongoDB. Durante su construcción, el pipeline encontró y bloqueó problemas que las fases anteriores no habían detectado: 5 errores 500 con el DAST y 4 hallazgos de CodeQL (2 de falsificación de peticiones en el frontend y 2 de rutas de archivo).
