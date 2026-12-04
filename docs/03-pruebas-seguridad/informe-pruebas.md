# Informe de pruebas de seguridad — Línea base

| Campo | Valor |
|-------|-------|
| Sistema analizado | SakuraVoid, código del commit `c13209f` con la limpieza de la fase 1 (rama `test/pruebas-seguridad`) |
| Tipo de informe | Línea base: estado **antes** de las correcciones |
| Fecha de ejecución | 30 de noviembre de 2026 |
| Entorno | Entorno aislado de pruebas, sin acceso a la base de datos real del equipo |
| Documentos relacionados | [Requerimientos](../01-requerimientos/requerimientos.md) · [Modelo de amenazas](../02-modelado-amenazas/modelo-amenazas.md) |

## 1. Objetivo

El objetivo de estas pruebas es comprobar con herramientas, y no solo con revisión manual, qué amenazas del modelo existen realmente en el código. Los resultados sirven como **línea base**: después de la fase de correcciones se repetirán las mismas pruebas para medir la mejora.

## 2. Herramientas y metodología

Se combinaron cuatro tipos de análisis, porque cada uno detecta problemas que los otros no ven.

| Tipo | Herramienta | Versión | Qué se analizó | Configuración |
|------|-------------|---------|----------------|---------------|
| SAST (análisis estático) | Semgrep | 1.187.0 | Código de `BACKEND` y `FRONTEND` (36 archivos) | 406 reglas de la comunidad (JavaScript, HTML, secretos) + 7 reglas propias en [`.semgrep/reglas-sakuravoid.yml`](../../.semgrep/reglas-sakuravoid.yml) |
| SCA (análisis de dependencias) | `npm audit` | npm 10.9.9 | `BACKEND/package-lock.json` | Base de datos de avisos de GitHub; además se revisaron los avisos de paquetes obsoletos de npm |
| Búsqueda de secretos | Gitleaks | 8.21.2 | **Todo el historial** de Git (67 commits, todas las ramas) | Reglas por defecto + 2 reglas propias en [`.gitleaks.toml`](../../.gitleaks.toml) |
| DAST (análisis dinámico) | OWASP ZAP | 2.16.1 | Aplicación en ejecución en `localhost:3000` | *Quick scan*: araña (spider) + escaneo activo |
| Pruebas automatizadas | `node:test` + `supertest` | Node 22 | Subida de archivos, cabeceras y autenticación | 12 pruebas en [`BACKEND/tests/seguridad.test.js`](../../BACKEND/tests/seguridad.test.js) |
| Pruebas manuales | `curl` | — | Fuerza bruta, *path traversal*, inyección NoSQL, errores | Comandos de la sección 3 |

### Por qué se crearon reglas propias

Las reglas de la comunidad son genéricas. Por ejemplo, no saben que en este proyecto la función `fileFilter` de Multer es la única defensa contra archivos peligrosos, ni que el patrón `populate(..., 'name email')` expone correos. Las reglas propias convierten las amenazas del modelo (T-02, T-04, T-06, T-13, T-14, T-15) en verificaciones automáticas que se podrán correr en cada cambio desde el pipeline.

De la misma forma, Gitleaks **no tiene una regla por defecto** para cadenas de conexión de MongoDB con usuario y contraseña. Sin la regla propia, el hallazgo más grave de este informe (H-01) habría pasado desapercibido.

## 3. Cómo reproducir las pruebas

```bash
# SAST
semgrep scan --config .semgrep/reglas-sakuravoid.yml --config p/javascript --exclude node_modules BACKEND FRONTEND

# SCA
cd BACKEND && npm audit

# Secretos en todo el historial
gitleaks git --config .gitleaks.toml --log-opts="--all" .

# Pruebas automatizadas
cd BACKEND && npm test

# DAST: levantar la app sin base de datos y escanearla con ZAP
node docs/03-pruebas-seguridad/scripts/servidor-sin-bd.js
zap.sh -cmd -quickurl http://localhost:3000/ -quickout zap.json
```

Los resultados completos de cada herramienta están en [`resultados/linea-base/`](resultados/linea-base/). Los reportes de Gitleaks y Semgrep se guardaron sin el valor de los secretos ni los datos de los autores.

## 4. Resultados por herramienta

### 4.1 SAST con Semgrep

**Reglas de la comunidad: 78 resultados.** Se revisaron uno por uno:

| Regla | Resultados | Interpretación |
|-------|-----------|----------------|
| `insecure-innerhtml`, `insecure-document-method`, `html-in-template-string` | 21 en **8 lugares** | ✅ **Verdadero positivo.** Datos de usuarios insertados con `innerHTML` en `anime_controller.js` (líneas 88 y 129), `anime_view_controller.js` (39), `search_controller.js` (41 y 51) y `user_controller.js` (19, 130 y 163). Confirma T-05. |
| `missing-integrity` | 7 | ✅ **Verdadero positivo.** Scripts y estilos de CDN sin Subresource Integrity (kit de Font Awesome y otros). Confirma T-10. |
| `path-join-resolve-traversal`, `detect-non-literal-fs-filename` | 8 | ❌ **Falso positivo.** Las rutas se construyen con constantes o con nombres generados por el servidor, y `removeStoredFile` ya comprueba que el archivo esté dentro de la carpeta permitida. |
| `express-check-csurf-middleware-usage` | 1 | ❌ **No aplica.** La sesión viaja en el encabezado `Authorization`, no en cookies, así que el navegador no la envía de forma automática y no hay riesgo de CSRF. |
| `javascript-alert`, `javascript-confirm` | 39 | ⚪ **Ruido.** Son avisos de calidad de la interfaz, no de seguridad. |
| `useless-assignment` | 2 | ⚪ **Calidad de código**, sin impacto de seguridad. |

**Reglas propias: 12 resultados, todos verdaderos positivos.**

| Regla | Ubicación | Amenaza |
|-------|-----------|---------|
| `multer-filtro-solo-mimetype` | `libs/storage.js` líneas 30 y 35 | T-06 |
| `multer-nombre-original` | `libs/storage.js` línea 23 | T-06 |
| `populate-expone-email` | `animes_api_controller.js` línea 99 | T-13 |
| `listado-publico-de-usuarios` | `users_api_controller.js` línea 43 | T-04 |
| `log-de-usuario-completo` | `episodes_api_controller.js` líneas 23 y 24 | T-15 |
| `error-interno-en-respuesta` | `episodes_api_controller.js` líneas 49, 58, 80 y 106 | T-14 |
| `jwt-verify-sin-algoritmo` | `middlewares/auth.js` línea 16 | T-02 |

### 4.2 SCA con npm audit

| Momento | Críticas | Altas | Moderadas | Total |
|---------|----------|-------|-----------|-------|
| Código original (`c13209f`), solo producción | 2 | 6 | 1 | **9** |
| Después de la fase 1, solo producción | 2 | 3 | 1 | **6** |
| Después de la fase 1, incluyendo desarrollo | 2 | 3 | 3 | **8** |

La fase 1 bajó tres vulnerabilidades altas porque `nodemon` pasó a ser dependencia de desarrollo y ya no se instala en producción. Las que quedan son:

| Paquete | Severidad | Tipo | Problema principal |
|---------|-----------|------|--------------------|
| `mongoose` 8.14.1 | Crítica | Directa | Varios avisos de *prototype pollution* y fallas en `sanitizeFilter` que pueden llevar a inyección NoSQL. |
| `proxy-addr` | Crítica | Transitiva (Express) | Suplantación de IP con direcciones IPv6 mapeadas. Afectaría a un futuro límite de intentos por IP. |
| `path-to-regexp` | Alta | Transitiva (Express) | Denegación de servicio por expresiones regulares (ReDoS). |
| `body-parser` | Alta | Transitiva (Express) | Denegación de servicio con cuerpos manipulados. |
| `jws` | Alta | Transitiva (jsonwebtoken) | Verificación incorrecta de firmas HMAC. |
| `qs` | Moderada | Transitiva (Express) | Denegación de servicio por consumo de memoria. |
| `nodemon` / `minimatch` | Moderada | Desarrollo | Solo afecta al entorno de desarrollo. |

**Hallazgo que `npm audit` no reportó:** `multer` 1.4.5-lts.2 está marcado en npm como obsoleto con el mensaje *"Multer 1.x is impacted by a number of vulnerabilities, which have been patched in 2.x"*. `npm audit` no lo incluye en su conteo, pero el aviso es oficial del propio paquete. Esto muestra que no basta con una sola herramienta de SCA.

Todos los paquetes tienen una versión corregida disponible.

### 4.3 Búsqueda de secretos con Gitleaks

Se analizaron **67 commits** de todas las ramas. Resultados:

| Regla | Cantidad | Archivo | Commits | Interpretación |
|-------|----------|---------|---------|----------------|
| `mongodb-uri-con-credenciales` (propia) | 6 | `BACKEND/database/conection.js`, `BACKEND/routes/api.js` | `5223aea`, `120ca40`, `77f74af`, `d2a4110`, `4bc0a9a` (mayo de 2025) | 🔴 **Verdadero positivo crítico.** Cadenas de conexión de MongoDB Atlas con usuario y contraseña escritas en el código. Al menos **dos clústeres reales** distintos; las demás coincidencias parecen ejemplos con nombres genéricos. |
| `jwt-secret-en-codigo` (propia) | 2 | `users_api_controller.js`, `middlewares/auth.js` | `77f74af` | 🔴 **Verdadero positivo.** El secreto para firmar JWT estaba escrito en el código. |
| `jwt` | 5 | `test.http` (versión antigua) | `cf933e9`, `616ba52` | 🟡 **Verdadero positivo de bajo impacto.** Tokens reales de mayo de 2025, ya expirados, pero revelan IDs de usuarios. |
| `generic-api-key` | 2 | `BACKEND/test.http` | — | ❌ **Falso positivo.** Son las contraseñas de ejemplo de la fase 1; se agregaron a la lista de excepciones. |

Aunque el código actual ya toma estos valores de variables de entorno, **el historial de Git conserva las versiones anteriores**, y el repositorio es público. Cualquiera puede verlos con `git log -p`.

### 4.4 DAST con OWASP ZAP

ZAP recorrió las páginas con su araña y luego lanzó el escaneo activo. Encontró 10 tipos de alerta:

| Alerta | Riesgo ZAP | Instancias | Interpretación |
|--------|-----------|-----------|----------------|
| Content Security Policy (CSP) Header Not Set | Medio | 10 | ✅ Confirma T-21. Ninguna página define CSP. |
| Missing Anti-clickjacking Header | Medio | 10 | ✅ Confirma T-21. Las páginas se pueden cargar dentro de un `iframe`. |
| X-Content-Type-Options Header Missing | Bajo | 19 | ✅ Confirma T-21 y agrava T-06: incluye imágenes y scripts. |
| Cross-Domain JavaScript Source File Inclusion | Bajo | 8 | ✅ Confirma T-10. Scripts cargados desde CDNs externos. |
| Information Disclosure - Sensitive Information in URL | Informativo | 5 | ✅ **Hallazgo nuevo.** Los formularios de inicio de sesión y registro no tienen `method="post"`. Si el JavaScript falla o tarda en cargar, el navegador envía correo y contraseña **en la URL**, que queda en el historial y en los logs. |
| CSP: Failure to Define Directive with No Fallback | Medio | 2 | ⚪ Mismo problema de CSP en las respuestas 404 de `robots.txt` y `sitemap.xml`. |
| Timestamp Disclosure - Unix | Bajo | 2 | ⚪ Sin impacto: es un valor fijo de abril de 2025 escrito en el HTML de inicio; no revela información del servidor. |
| Suspicious Comments | Informativo | 10 | ⚪ Palabras como `todo` en el código del cliente; sin datos sensibles. |
| Modern Web Application, Authentication Request Identified | Informativo | — | ⚪ Solo describen la aplicación. |

### 4.5 Pruebas automatizadas

Cada prueba describe el comportamiento **seguro esperado**, así que una prueba que falla confirma una vulnerabilidad. Resultado: **5 pasan y 7 fallan**.

| # | Prueba | Resultado | Significado |
|---|--------|-----------|-------------|
| 1 | Rechaza un HTML declarado como `image/png` | ❌ Falla | **T-06 confirmada:** se guardó como `<marca>-portada.html`. |
| 2 | Rechaza imágenes SVG | ❌ Falla | **T-06 confirmada:** el SVG con `<script>` se aceptó. |
| 3 | Rechaza un HTML declarado como `video/mp4` | ❌ Falla | **T-06 confirmada** también en videos. |
| 4 | Un HTML en `/storage` no se entrega como `text/html` | ❌ Falla | **T-06 confirmada:** el archivo se entrega como `text/html` desde el mismo origen de la app, así que su script corre con los permisos de SakuraVoid. |
| 5 | Las páginas incluyen CSP | ❌ Falla | T-21 |
| 6 | Protección contra *clickjacking* | ❌ Falla | T-21 |
| 7 | `X-Content-Type-Options: nosniff` | ❌ Falla | T-21 |
| 8 | No se envía `X-Powered-By` | ✅ Pasa | Control existente. |
| 9 | 8 rutas de escritura responden 401 sin token | ✅ Pasa | Control existente (RS-07). |
| 10 | Rechaza un JWT con `alg: none` | ✅ Pasa | Control existente: `jsonwebtoken` 9 no acepta tokens sin firma. |
| 11 | Rechaza un JWT firmado con otro secreto | ✅ Pasa | Control existente. |
| 12 | Rechaza cuerpos JSON de más de 100 KB | ✅ Pasa | Control existente (RNF-03). |

### 4.6 Pruebas manuales

| Prueba | Resultado | Interpretación |
|--------|-----------|----------------|
| 30 intentos de inicio de sesión seguidos | Los 30 se procesaron; ninguno recibió `429 Too Many Requests` | ✅ **T-01 confirmada:** no hay límite de intentos. |
| `GET /storage/imgs/../../../server.js` (con y sin codificar) | `404` | ✅ Control existente: `express.static` y Busboy bloquean el *path traversal*. |
| Login con `{"email": {"$ne": null}, "password": {"$ne": null}}` | `401 Credenciales inválidas` | ✅ Control existente: el login exige cadenas, así que la inyección NoSQL no funciona. |
| JSON malformado | `{"error": "Error interno del servidor"}` | ✅ El manejador global no revela detalles, aunque el código HTTP correcto sería 400. |

## 5. Hallazgos consolidados

| ID | Hallazgo | Severidad | Detectado por | Amenaza | Estado |
|----|----------|-----------|---------------|---------|--------|
| H-01 | Usuario y contraseña de MongoDB Atlas, y secreto JWT, en el historial público de Git | 🔴 Crítica | Gitleaks (reglas propias) | T-22, T-02 | Confirmado |
| H-02 | Subida de HTML/SVG disfrazados de imagen o video, entregados desde el mismo origen | 🔴 Crítica | Semgrep (propias), pruebas automatizadas | T-06 | Confirmado |
| H-03 | XSS almacenado por `innerHTML` en 8 lugares del frontend | 🔴 Crítica | Semgrep (comunidad) | T-05, T-03 | Confirmado en código; la ejecución con datos reales se verificará en el DAST con base de datos |
| H-04 | Contraseñas guardadas en texto plano en versiones anteriores del código | 🟠 Alta | Revisión del historial a partir de H-01 | Nueva | Confirmado en código; el estado de la base de datos real debe revisarlo el equipo |
| H-05 | 6 dependencias de producción vulnerables (2 críticas, 3 altas) y `multer` 1.x obsoleto | 🟠 Alta | `npm audit`, aviso de npm | T-11, T-18 | Confirmado |
| H-06 | Sin límite de intentos de inicio de sesión | 🟠 Alta | Prueba manual | T-01 | Confirmado |
| H-07 | Correos expuestos en `GET /animes` y lista pública de usuarios en `GET /users` | 🟠 Alta | Semgrep (propias) | T-13, T-04 | Confirmado en código |
| H-08 | Faltan CSP, protección anti-clickjacking y `nosniff` | 🟡 Media | ZAP, pruebas automatizadas | T-21 | Confirmado |
| H-09 | Se registra el objeto de usuario completo, con hash de contraseña | 🟡 Media | Semgrep (propias) | T-15 | Confirmado |
| H-10 | Scripts de CDN sin Subresource Integrity | 🟡 Media | Semgrep, ZAP | T-10 | Confirmado |
| H-11 | Formularios de login y registro sin `method="post"`: credenciales en la URL si falla el JavaScript | 🟢 Baja | ZAP | Nueva | Confirmado |
| H-12 | Objeto de error interno en 4 respuestas de episodios | 🟢 Baja | Semgrep (propias) | T-14 | Confirmado |
| H-13 | `jwt.verify` sin lista de algoritmos permitidos | 🟢 Baja | Semgrep (propias) | T-02 | Confirmado; mitigado en parte por la librería (pruebas 10 y 11) |
| H-14 | Tokens JWT antiguos en el historial de `test.http` | 🟢 Baja | Gitleaks | — | Confirmado; los tokens ya expiraron |

### Sobre H-04: contraseñas en texto plano

Al revisar el historial que señaló Gitleaks se encontró que, antes del commit `c13209f`, el registro guardaba la contraseña **tal como la escribía el usuario** y el inicio de sesión hacía `User.findOne({ email, password })`. Esa consulta, además, era vulnerable a inyección NoSQL. El código actual ya usa scrypt, pero **los usuarios creados antes de ese cambio probablemente siguen con su contraseña en texto plano en la base de datos**. Ahora tampoco pueden iniciar sesión, porque `verifyPassword` rechaza cualquier valor que no empiece con `scrypt$`.

## 6. Controles que funcionan correctamente

Las pruebas también confirmaron que varios controles ya están bien implementados. Esto es importante para no "corregir" algo que no está roto:

- Hash de contraseñas con scrypt, sal aleatoria y comparación en tiempo constante (revisión de código).
- Autenticación obligatoria en las 8 rutas de escritura.
- Rechazo de JWT sin firma y de JWT firmados con otro secreto.
- Verificación de propietario en animes y episodios (revisión de código; se agregarán pruebas con base de datos en el pipeline).
- Protección contra *path traversal* en `/storage`.
- Login resistente a inyección NoSQL con operadores.
- Límite de 100 KB en cuerpos JSON y límites de tamaño en archivos.
- Mensajes de error genéricos en el manejador global y en el login.

## 7. Limitaciones

- **Sin base de datos en el entorno de pruebas.** El entorno aislado no permite conexiones a MongoDB Atlas y no tiene un servidor de MongoDB disponible. Por eso el DAST cubrió la parte que no depende de la base de datos: páginas, archivos estáticos, cabeceras, autenticación y manejo de errores. Las rutas de la API que consultan la base respondieron con error 500.
- **La araña de ZAP no descubre la API.** Las rutas de la API se llaman desde JavaScript con `fetch`, así que ZAP no las encuentra solo navegando.
- **H-03 y H-07** están confirmados en el código, pero falta verlos ocurrir con datos reales.

Para cubrir estos huecos, el pipeline de la fase 6 levanta la aplicación con un **contenedor de MongoDB** y ejecuta un DAST completo con un usuario autenticado y las rutas de la API.

> **Actualización (fase 6):** el DAST con base de datos ya corre en cada push. En su primera ejecución encontró 5 errores 500 que se corrigieron; las pruebas de integración confirmaron los controles de T-08, T-13, T-16 y T-20. Ver [Seguridad en el pipeline](../05-pipeline/pipeline.md#5-ejecuciones-y-resultados).

## 8. Recomendaciones

### Acciones urgentes fuera del código

Estas no se resuelven con un commit; las tiene que hacer quien administra la cuenta de MongoDB Atlas:

1. **Cambiar ya la contraseña del usuario de base de datos** de los dos clústeres que aparecen en el historial, o eliminar ese usuario y crear uno nuevo. Borrar el historial de Git **no** sirve como única medida: el repositorio es público y pudo haberse copiado.
2. **Generar un `JWT_SECRET` nuevo** y aleatorio (el comando está en `.env.example`). Así cualquier token firmado con el secreto anterior deja de ser válido.
3. **Restringir el acceso de red** de Atlas a las IPs que realmente lo necesitan, y revisar el registro de accesos del clúster.
4. **Revisar la colección `users`**: eliminar o forzar el cambio de contraseña de las cuentas cuya contraseña no empiece con `scrypt$` (H-04).

### Correcciones en el código (fase 5)

Ordenadas por prioridad y relacionadas con el plan de mitigación del modelo de amenazas:

| Prioridad | Hallazgos | Mitigación |
|-----------|-----------|------------|
| 1 | H-02 | M-02: validar archivos por contenido real, lista blanca sin SVG, nombre con UUID. |
| 1 | H-03 | M-01: reemplazar `innerHTML` por `textContent` o una función de escape. |
| 1 | H-08 | M-03: `helmet` con CSP, `frame-ancestors`, `nosniff` y CSP `sandbox` para `/storage`. |
| 2 | H-05 | M-04: actualizar `mongoose`, `express`, `jsonwebtoken` y `multer` a 2.x; activar Dependabot. |
| 2 | H-06 | M-05: límite de intentos en login, registro y subidas. |
| 2 | H-07 | M-06: quitar el correo de las respuestas públicas y restringir `GET /users`. |
| 3 | H-09, H-12 | M-11: eliminar logs de depuración y errores internos en respuestas. |
| 3 | H-10 | M-12: SRI y versiones fijas en scripts de CDN. |
| 3 | H-11 | Agregar `method="post"` a los formularios. |
| 3 | H-13 | M-09: fijar `algorithms: ['HS256']` y exigir un secreto de al menos 32 bytes. |
| 4 | H-01, H-14 | Ya cubiertos por `.gitignore` y la regla de Gitleaks; el pipeline bloqueará secretos nuevos. |

### Para el proceso de desarrollo (fase 6)

- Ejecutar Semgrep con las reglas propias, `npm audit`, Gitleaks y las pruebas automatizadas en cada *pull request*.
- Bloquear la integración si aparecen hallazgos críticos o altos.
- Agregar el DAST con base de datos en el pipeline.

## 9. Relación con el modelo de amenazas

| Resultado | Amenazas |
|-----------|----------|
| Confirmadas por las pruebas | T-01, T-02 (parcial), T-04, T-05, T-06, T-10, T-11, T-13, T-14, T-15, T-21, T-22 |
| Pendientes de confirmar con base de datos | T-03, T-07, T-08, T-09, T-12, T-16, T-17, T-19, T-20 |
| Nuevas, no estaban en el modelo | H-04 (contraseñas en texto plano heredadas), H-11 (credenciales en la URL) |
| Riesgo que aumenta | T-22 sube de **Medio (1×3)** a **Crítico (3×3)**: el escenario "la cadena de conexión se filtra en un commit" ya ocurrió. |
