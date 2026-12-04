# Seguridad en el pipeline de CI/CD

| Campo | Valor |
|-------|-------|
| Plataforma | GitHub Actions |
| Archivos | [`.github/workflows/seguridad.yml`](../../.github/workflows/seguridad.yml), [`codeql.yml`](../../.github/workflows/codeql.yml), [`revision-dependencias.yml`](../../.github/workflows/revision-dependencias.yml), [`.github/dependabot.yml`](../../.github/dependabot.yml) |
| Scripts de apoyo | [`.github/scripts/`](../../.github/scripts/) |
| Rama | `ci/pipeline-seguridad` |
| Fecha | 30 de noviembre de 2026 |

## 1. Objetivo

En las fases anteriores ejecutamos las pruebas de seguridad a mano. Eso sirve una vez, pero no protege el proyecto a futuro: cualquier commit nuevo podría volver a introducir una vulnerabilidad. El objetivo del pipeline es que **cada cambio pase automáticamente por las mismas pruebas** y que GitHub marque el cambio como fallido si aparece un problema, antes de que llegue a `main`.

Esto es lo que se conoce como *DevSecOps* o *shift left*: mover la seguridad al inicio del ciclo de desarrollo en lugar de revisarla al final.

## 2. Vista general

```mermaid
flowchart LR
    DEV["Desarrollador<br/>git push"] --> GH["GitHub"]
    GH --> WF1["Seguridad CI"]
    GH --> WF2["CodeQL"]
    GH -->|pull request a main| WF3["Revisión de dependencias"]

    subgraph WF1["Workflow: Seguridad CI"]
        direction TB
        P["1 · Pruebas<br/>unitarias + integración<br/>(MongoDB en contenedor)"]
        S["2 · SAST<br/>Semgrep"]
        C["3 · SCA<br/>npm audit"]
        G["4 · Secretos<br/>Gitleaks"]
        D["5 · DAST<br/>OWASP ZAP<br/>(app + MongoDB)"]
        R{"6 · Resultado<br/>de seguridad"}
        P --> R
        S --> R
        C --> R
        G --> R
        D --> R
    end

    R -->|todas pasan| OK["✅ Check verde en el PR"]
    R -->|alguna falla| NO["❌ PR bloqueado"]
    WF2 --> SEC["Pestaña Security<br/>(Code Scanning)"]
    S --> SEC
```

Las cinco etapas de "Seguridad CI" corren **en paralelo** para que el resultado llegue rápido (unos 3 minutos en total). La sexta etapa solo revisa que las otras cinco hayan pasado.

### Cuándo se ejecuta

| Evento | Workflows | Motivo |
|--------|-----------|--------|
| `push` a cualquier rama | Seguridad CI, CodeQL | Cada cambio se revisa antes de abrir el PR; el resultado aparece como *check* en el PR. |
| Pull request a `main` | Revisión de dependencias | Compara las dependencias nuevas contra la base de vulnerabilidades de GitHub. |
| Cada lunes (programado) | Seguridad CI, CodeQL | Aunque el código no cambie, pueden publicarse vulnerabilidades nuevas en dependencias existentes. |
| Manual (`workflow_dispatch`) | Seguridad CI, CodeQL | Para volver a ejecutar cuando se necesite. |
| Semanal | Dependabot | Abre PRs con versiones corregidas de npm y de las acciones de GitHub. |

## 3. Etapas y compuertas de calidad

Cada etapa tiene una **compuerta**: una regla clara que decide si el cambio pasa o se bloquea.

| # | Etapa | Herramienta | Qué revisa | Bloquea si… | Amenazas que vigila |
|---|-------|-------------|-----------|-------------|---------------------|
| 1 | Pruebas | `node:test` + `supertest` + MongoDB 7 | 28 pruebas de seguridad sin base de datos y 10 de integración con una base real desechable | Falla cualquier prueba | T-01, T-02, T-05, T-06, T-07, T-08, T-13, T-16, T-17, T-20, T-21 |
| 2 | SAST | Semgrep 1.187.0 | Código del backend y frontend con los paquetes `p/javascript`, `p/nodejs`, `p/owasp-top-ten`, `p/secrets` y las 7 [reglas propias](../../.semgrep/reglas-sakuravoid.yml) | Cualquier hallazgo de las reglas propias o de severidad ERROR ([`evaluar_semgrep.py`](../../.github/scripts/evaluar_semgrep.py)) | T-02, T-04, T-05, T-06, T-13, T-14, T-15 |
| 2b | SAST | CodeQL (`security-extended`) | Flujo de datos desde las entradas del usuario hasta operaciones peligrosas | Hallazgos con severidad de seguridad ≥ 7.0 o nivel error ([`evaluar_sarif.py`](../../.github/scripts/evaluar_sarif.py)) | T-05, T-06, T-07 |
| 3 | SCA | `npm audit` | Dependencias de `BACKEND/package-lock.json` | Vulnerabilidad alta o crítica en producción, o paquete obsoleto por seguridad | T-11, T-18 |
| 3b | SCA | Dependency Review | Dependencias que agrega un PR | Vulnerabilidad alta o crítica nueva | T-11 |
| 4 | Secretos | Gitleaks 8.21.2 | Commits nuevos del push y todo el código actual, con la [configuración propia](../../.gitleaks.toml) | Cualquier secreto | T-22 |
| 5 | DAST | OWASP ZAP 2.16.1 | La aplicación **en ejecución** con MongoDB: escaneo pasivo de las páginas y escaneo **activo** de la API autenticada a partir de la [especificación OpenAPI](../api/openapi.yaml) | Alerta de riesgo Medio o Alto que no esté en la lista de riesgos aceptados ([`evaluar_zap.py`](../../.github/scripts/evaluar_zap.py)) | T-05, T-06, T-14, T-21 y errores no controlados |
| 6 | Resultado | — | Estado de las 5 etapas anteriores | Alguna etapa no terminó con éxito | — |

### Cómo funciona el DAST con base de datos

El análisis dinámico era la limitación principal de la [fase de pruebas](../03-pruebas-seguridad/informe-pruebas.md#7-limitaciones), porque no había base de datos disponible. En el pipeline se resuelve así:

1. GitHub Actions levanta un **contenedor de MongoDB 7** desechable junto al job.
2. Se inicia SakuraVoid con un `JWT_SECRET` aleatorio generado en esa ejecución (nunca se guarda) y con los límites de peticiones altos, para que el escáner no reciba `429` en cada intento.
3. [`preparar_dast.js`](../../.github/scripts/preparar_dast.js) crea un usuario, inicia sesión y sube un anime con portada y un episodio con video, usando la propia API.
4. [`preparar_openapi_dast.py`](../../.github/scripts/preparar_openapi_dast.py) genera la especificación para ZAP con los IDs reales y **sin las operaciones destructivas** (borrar cuenta, anime o episodio, y cambiar contraseña), para que el escaneo no elimine al usuario de prueba a mitad del análisis. Esas rutas se verifican en las pruebas de integración.
5. ZAP ejecuta `zap-baseline.py` sobre las páginas y `zap-api-scan.py` sobre la API, enviando el token en el encabezado `Authorization`.
6. La compuerta revisa los dos reportes, y el log muestra los errores que registró el servidor durante el ataque.

### Riesgos aceptados en la compuerta de ZAP

| Alerta | Motivo |
|--------|--------|
| CSP: style-src unsafe-inline | Riesgo residual aceptado: las vistas usan estilos en línea y el CSS no ejecuta código. |
| Absence of Anti-CSRF Tokens | Falso positivo: la sesión va en el encabezado `Authorization`, no en cookies. |

Ambas están justificadas en el [registro de correcciones](../04-correcciones/registro-correcciones.md#5-pendientes-y-riesgos-residuales). Cualquier otra alerta de riesgo Medio o Alto bloquea el pipeline.

## 4. Seguridad del propio pipeline

Un pipeline también puede ser atacado: si alguien compromete una acción de terceros o roba un token, puede modificar el código o los resultados. Por eso se aplicaron estas medidas:

| Medida | Implementación | Riesgo que evita |
|--------|----------------|------------------|
| Acciones fijadas por SHA | `actions/checkout@3d3c42e…  # v7.0.1` en lugar de `@v7` | Que una etiqueta se mueva a código malicioso (ataque a la cadena de suministro). |
| Versiones fijas de herramientas | Semgrep `1.187.0`, ZAP `2.16.1`, Gitleaks `8.21.2`, MongoDB `7.0` | Cambios inesperados entre ejecuciones. |
| Verificación de integridad | El binario de Gitleaks se valida con su SHA-256 antes de ejecutarlo | Descargas alteradas. |
| Permisos mínimos | `permissions: contents: read` por defecto; solo SAST y CodeQL piden `security-events: write` | Que un paso comprometido pueda escribir en el repositorio. |
| Sin credenciales persistentes | `persist-credentials: false` en todos los `checkout` | Que un paso posterior reutilice el token de Git. |
| Sin secretos | El pipeline no usa secretos del repositorio; `JWT_SECRET` se genera en cada ejecución y se enmascara en el log | Filtración de secretos en los logs. |
| Contextos como variables de entorno | Valores como `github.event.before` se pasan con `env:` y no se insertan directamente en el script | Inyección de comandos en el workflow. |
| Sin `pull_request_target` | Los PRs se ejecutan con permisos de solo lectura | Que un PR de un fork ejecute código con permisos de escritura. |
| Dependabot para acciones | Revisa semanalmente las acciones de GitHub | Usar acciones con vulnerabilidades conocidas. |
| `bash -eo pipefail` | Configurado en `defaults.run.shell` | Que un error dentro de una tubería (`comando \| tee`) pase desapercibido. |

## 5. Ejecuciones y resultados

El pipeline se ejecutó tres veces durante su construcción. Las dos primeras **fallaron y encontraron problemas reales**, que es justo lo que se espera de él.

### Ejecución 1 · ❌ Falló

[Seguridad CI #46567541565](https://github.com/Mrkabe/SakuraVoid/actions/runs/46567541565) · [CodeQL #46567541561](https://github.com/Mrkabe/SakuraVoid/actions/runs/46567541561)

| Etapa | Resultado | Qué encontró |
|-------|-----------|--------------|
| Pruebas | ✅ | 36 de 36, incluidas las 10 de integración con MongoDB (era la primera vez que corrían). |
| SAST | ✅ | 0 hallazgos. |
| SCA | ✅ | 0 vulnerabilidades. |
| Secretos | ❌ | 4 coincidencias: contraseñas ficticias de las pruebas de integración y el comando `JWT_SECRET="$(openssl rand -hex 32)"` del workflow. Eran **falsos positivos**, pero demuestran que la etapa bloquea. Se agregaron excepciones puntuales en `.gitleaks.toml` y se comprobó que el historial sigue mostrando las 13 filtraciones reales. |
| DAST | ❌ | ZAP encontró **5 respuestas 500** con su escaneo activo: un cuerpo multipart malformado tumbaba `POST/PUT /animes` y `POST/PUT /episodes`, y `GET /users?q=%00` (byte nulo) provocaba un error de MongoDB. **Eran fallos reales** que ninguna prueba anterior había detectado. |
| Resultado | ⚠️ | Marcó "success" a pesar de las fallas. Se descubrió que los pasos no usaban `pipefail`, así que el error del script se perdía en la tubería con `tee`. |

**Correcciones (commits `964657e` y `6d97335`):** respuestas 400 para multipart malformado y caracteres de control en la búsqueda, cabecera `Permissions-Policy`, `bash -eo pipefail` en todo el workflow, y pruebas nuevas para cada caso.

### Ejecución 2 · ❌ Falló (CodeQL)

[Seguridad CI #46568062998](https://github.com/Mrkabe/SakuraVoid/actions/runs/46568062998) ✅ · [CodeQL #46568062991](https://github.com/Mrkabe/SakuraVoid/actions/runs/46568062991) ❌

Seguridad CI pasó completo: el DAST ya no registró errores 500. CodeQL, con su nueva compuerta, encontró 4 hallazgos:

| Regla | Severidad | Ubicación | Interpretación |
|-------|-----------|-----------|----------------|
| `js/path-injection` | 7.5 | `libs/storage.js` (2) | El archivo se abría con `req.file.path`. En la práctica el nombre ya lo generaba el servidor, pero el código no lo demostraba. Se reconstruye la ruta con la carpeta fija y el nombre base, y se verifica que quede dentro de `storage/`. |
| `js/client-side-request-forgery` | 5.0 | `anime_view_controller.js`, `user_controller.js` | **Hallazgo real.** El `id` de la URL se usaba directamente en `fetch`. Un enlace como `perfil.html?id=../animes` hacía que la página enviara una petición **con el token del usuario** a otra ruta de la API. Ahora solo se aceptan ObjectId válidos y se codifican. |

**Corrección:** commit `4bc48ad`.

### Ejecución 3 · ✅ Todo pasó

[Seguridad CI #46568475321](https://github.com/Mrkabe/SakuraVoid/actions/runs/46568475321) · [CodeQL #46568475312](https://github.com/Mrkabe/SakuraVoid/actions/runs/46568475312)

| Etapa | Resultado |
|-------|-----------|
| Pruebas | ✅ 38 de 38 (28 sin base de datos y 10 de integración) |
| SAST Semgrep | ✅ 118 reglas, 0 hallazgos |
| SAST CodeQL | ✅ 0 hallazgos |
| SCA | ✅ 0 vulnerabilidades |
| Secretos | ✅ Sin secretos en los commits nuevos ni en el código actual |
| DAST | ✅ 58 reglas pasivas y 114 reglas activas sin alertas bloqueantes; **0 errores del servidor** durante el ataque (antes 5) |
| Resultado de seguridad | ✅ |

## 6. Cómo ver los resultados

- **Checks del PR:** cada PR muestra el estado de "Seguridad CI" y "CodeQL".
- **Resumen de la ejecución:** en la pestaña **Actions**, cada ejecución tiene un resumen con los números de cada etapa.
- **Reportes completos:** en la misma página, la sección *Artifacts* tiene los reportes de ZAP (HTML), Semgrep, CodeQL (SARIF), npm audit, Gitleaks y las pruebas. Se conservan 30 días.
- **Pestaña Security → Code scanning:** muestra los hallazgos de Semgrep y CodeQL en el código.

## 7. Configuración pendiente del dueño del repositorio

Para que el pipeline **impida** de verdad que un cambio inseguro llegue a `main`, quien administra el repositorio (la cuenta `Mrkabe`) debe activar una regla de protección. Nosotros no tenemos permisos de administrador para hacerlo.

1. En GitHub, ir a **Settings → Branches → Add branch ruleset** (o *Add rule* en la versión clásica).
2. Aplicarla a la rama `main`.
3. Activar:
   - **Require a pull request before merging**, con al menos 1 aprobación.
   - **Require status checks to pass**, y agregar `Resultado de seguridad` y `CodeQL (JavaScript)`.
   - **Block force pushes**.
4. En **Settings → Code security**, activar **Dependabot alerts**, **Dependabot security updates** y **Secret scanning** (gratuitos en repositorios públicos).

## 8. Ejecución local

Las mismas verificaciones se pueden correr antes de hacer push:

```bash
cd BACKEND && npm ci && npm test        # pruebas (las de integración necesitan MONGO_URI_PRUEBAS)
npm audit --omit=dev --audit-level=high # SCA
cd ..
semgrep scan --config p/javascript --config .semgrep/reglas-sakuravoid.yml BACKEND FRONTEND
gitleaks git --config .gitleaks.toml --log-opts="origin/main..HEAD" .
```

> Nunca apuntes `MONGO_URI_PRUEBAS` a la base de datos real: las pruebas de integración borran todas sus colecciones.

## 9. Limitaciones

- **Gitleaks analiza solo los commits nuevos.** El historial antiguo tiene credenciales ya reportadas (H-01). Si se analizara completo, el pipeline fallaría siempre. Estas credenciales se tienen que cambiar en MongoDB Atlas, no en el código.
- **El escaneo activo de ZAP excluye las operaciones destructivas.** Borrar cuenta, anime o episodio y cambiar contraseña se prueban en las pruebas de integración en lugar de ZAP.
- **ZAP envía archivos de prueba genéricos.** Las subidas con contenido malicioso real se prueban en las pruebas automatizadas (T-06).
- **Las reglas de los paquetes de Semgrep pueden cambiar** porque se descargan del registro en cada ejecución. Las reglas propias sí son fijas.
- **Las imágenes de contenedor usan etiquetas de versión, no *digest*.** Fijarlas por *digest* sería más estricto, pero dificulta las actualizaciones; Dependabot no actualiza imágenes de servicios.
