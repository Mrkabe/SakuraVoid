# Registro de correcciones de seguridad

| Campo | Valor |
|-------|-------|
| Rama | `fix/vulnerabilidades` |
| Línea base | [Informe de pruebas de seguridad](../03-pruebas-seguridad/informe-pruebas.md) (14 hallazgos) |
| Plan seguido | Plan de mitigación M-01 a M-14 del [modelo de amenazas](../02-modelado-amenazas/modelo-amenazas.md#8-plan-de-mitigación) |
| Fecha | 30 de noviembre de 2026 |

## 1. Proceso seguido

Para cada hallazgo seguimos el mismo ciclo, de modo que cada corrección quede respaldada por evidencia:

1. **Reproducir:** confirmar el problema con una herramienta o una prueba automatizada (fase 4).
2. **Corregir:** cambiar el código en un commit propio, cuyo mensaje explica qué se cambió y qué amenaza mitiga.
3. **Verificar:** volver a correr la misma herramienta o prueba y comprobar que el problema desapareció.
4. **Proteger contra regresiones:** dejar una prueba automatizada que falle si alguien vuelve a introducir el problema.

Las pruebas automatizadas se escribieron **antes** de corregir y describen el comportamiento seguro. En la línea base 7 de 12 fallaban; después de las correcciones pasan las 26 pruebas (12 originales y 14 nuevas).

## 2. Resumen de resultados: antes y después

| Indicador | Antes | Después |
|-----------|-------|---------|
| Pruebas automatizadas de seguridad | 5 de 12 pasan | **26 de 26 pasan** |
| Semgrep, reglas propias | 12 hallazgos | **0** |
| Semgrep, reglas de la comunidad: verdaderos positivos (XSS y SRI) | 28 | **0** |
| `npm audit`, solo producción | 6 (2 críticas, 3 altas, 1 moderada) | **0** |
| `npm audit`, incluyendo desarrollo | 8 | **0** |
| Gitleaks sobre el código actual | 0 | 0 (el historial sigue igual; ver sección 5) |
| OWASP ZAP, alertas reales | 5 (sin CSP, sin anti-clickjacking, sin `nosniff`, scripts de otros dominios sin control, credenciales en la URL) | **0** (quedan 1 riesgo residual aceptado, `style-src 'unsafe-inline'`, y 1 falso positivo de CSRF) |
| Navegador real: scripts maliciosos ejecutados con datos de prueba | **27** | **0** |
| Navegador real: ¿la CSP bloquea un script inyectado directamente? | No | **Sí** |

Los 58 resultados que siguen apareciendo en Semgrep con reglas de la comunidad son los mismos falsos positivos y avisos de calidad de la línea base (`alert`, `confirm`, rutas construidas con constantes, asignaciones). Su análisis está en el [informe de pruebas](../03-pruebas-seguridad/informe-pruebas.md#41-sast-con-semgrep).

Los resultados completos están en [`../03-pruebas-seguridad/resultados/despues-correcciones/`](../03-pruebas-seguridad/resultados/despues-correcciones/) y en [`resultados/`](resultados/).

## 3. Correcciones por hallazgo

### H-02 · Subida de archivos peligrosos (Crítica) → ✅ Corregido

**Commit:** `711db89` · **Amenazas:** T-06, T-17 · **Mitigación:** M-02, M-08

**Antes:** `libs/storage.js` aceptaba cualquier archivo cuyo `mimetype` declarado empezara con `image/` o `video/`, y guardaba el nombre original del cliente con su extensión.

```js
// Antes
filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname),
const imageFilter = (req, file, cb) => {
  if (file.mimetype.startsWith("image/")) cb(null, true);
```

**Después:** cuatro capas de defensa.

| Capa | Implementación |
|------|----------------|
| Lista blanca de tipos | Solo `image/jpeg`, `image/png`, `image/webp`, `video/mp4` y `video/webm`. SVG queda fuera porque puede contener JavaScript. |
| Nombre generado por el servidor | `crypto.randomUUID()` + la extensión del tipo permitido. El nombre del cliente se ignora. |
| Contenido real | Se leen los primeros 16 bytes del archivo guardado y se comparan con la firma del formato (PNG `89 50 4E 47`, JPEG `FF D8 FF`, MP4 `ftyp`, etc.). Si no coinciden, el archivo se borra y se responde 400. |
| Limpieza | Si la respuesta final es un error (400, 403, 404, 500), el archivo subido se borra. Así un atacante ya no puede llenar el disco subiendo videos a animes ajenos. |

Además, `server.js` (commit `567bb33`) sirve `/storage` solo con extensiones permitidas, con `X-Content-Type-Options: nosniff` y `Content-Security-Policy: ... sandbox`. Aunque un archivo malicioso llegara al disco, el navegador lo abriría en un entorno sin permisos.

**Verificación:** pruebas 5 a 8 y 17 a 20 de `npm test`. El HTML disfrazado de PNG y el SVG con `<script>` ahora responden 400.

### H-03 · XSS almacenado (Crítica) → ✅ Corregido

**Commits:** `4c249c5` (escape) y `567bb33` (CSP) · **Amenazas:** T-05, T-03 · **Mitigación:** M-01, M-03

**Antes:** ocho plantillas insertaban datos de usuarios directamente en `innerHTML`.

```js
// Antes (anime_controller.js)
<h4 class="card-title">${anime.title}</h4>
<p class="card-text">${anime.description || ''}</p>
```

**Después:** dos defensas independientes.

1. **Escape de salida.** El nuevo archivo `FRONTEND/controllers/utils.js` define `escapeHtml`, que convierte `& < > " ' \`` en entidades HTML, y `urlSegura`, que bloquea esquemas como `javascript:` en atributos `src`. Todas las plantillas usan estas funciones:

   ```js
   // Después
   <h4 class="card-title">${escapeHtml(anime.title)}</h4>
   <img src="${escapeHtml(urlSegura(anime.imgUrl, '../assets/img/logo_b.png'))}">
   ```

2. **Content-Security-Policy sin `'unsafe-inline'`.** Las páginas tienen scripts y `onclick` en línea legítimos. En lugar de permitir cualquier script en línea, `BACKEND/libs/csp.js` calcula al iniciar el servidor el hash SHA-256 de cada uno, y la CSP solo autoriza esos hashes. Un `<img onerror="...">` inyectado por un atacante tiene un hash distinto y el navegador lo bloquea. Los `onclick` que se generaban desde JavaScript con datos variables se cambiaron por `addEventListener`.

**Verificación en un navegador real** ([`scripts/verificar_navegador.py`](scripts/verificar_navegador.py)): se abrió cada página en Chrome con la API devolviendo un anime cuyo título, descripción, autor e imagen contenían código malicioso.

| | Antes | Después |
|--|-------|---------|
| Scripts maliciosos ejecutados | 27 (en `home.html`, `login.html` y `anime.html`) | 0 |
| Scripts legítimos bloqueados por la CSP | — | 0 (todas las páginas funcionan) |
| Script inyectado directamente en la página | Se ejecuta | La CSP lo bloquea |

Evidencia: [`resultados/navegador-antes.txt`](resultados/navegador-antes.txt) y [`resultados/navegador-despues.txt`](resultados/navegador-despues.txt).

### H-05 · Dependencias vulnerables (Alta) → ✅ Corregido

**Commit:** `9448a7c` · **Amenazas:** T-11, T-18 · **Mitigación:** M-04

| Paquete | Antes | Después |
|---------|-------|---------|
| `mongoose` | 8.14.1 (crítica) | 8.24.11 |
| `express` | 5.1.0 (arrastraba `path-to-regexp`, `body-parser`, `qs`, `proxy-addr` vulnerables) | 5.3.0 |
| `jsonwebtoken` | 9.0.2 (`jws` vulnerable) | 9.0.3 |
| `multer` | 1.4.5-lts.2 (obsoleto, con vulnerabilidades corregidas en 2.x) | 2.5.0 |
| `nodemon` | 3.1.14 (`minimatch` vulnerable) | Eliminado; se usa `node --watch`, incluido en Node |
| `cors` | Instalado sin usarse | Eliminado |

Se activó Dependabot (`.github/dependabot.yml`) para que GitHub abra un *pull request* cada vez que haya una versión corregida.

**Verificación:** `npm audit` → `found 0 vulnerabilities`.

### H-06 · Sin límite de intentos de inicio de sesión (Alta) → ✅ Corregido

**Commits:** `0bd565a` y `461c4fc` · **Amenazas:** T-01, T-18, T-19 · **Mitigación:** M-05

Con `express-rate-limit`:

| Límite | Valor | Clave |
|--------|-------|-------|
| Inicio de sesión | 10 intentos **fallidos** cada 15 minutos | IP + correo |
| Registro | 10 cuentas por hora | IP |
| Subidas | 30 por hora | Usuario |
| General | 600 peticiones cada 15 minutos | IP |

Al superar el límite se responde `429` y se registra el evento. Los valores se pueden ajustar con variables de entorno.

**Verificación:** prueba 22. El intento 11 responde `429`.

### H-07 · Exposición de correos (Alta) → ✅ Corregido

**Commits:** `711db89` y `461c4fc` · **Amenazas:** T-04, T-13 · **Mitigación:** M-06

- `GET /animes` y `GET /animes/:id` ahora hacen `populate('uploadedBy', 'name')`, sin correo.
- `GET /users` requiere sesión, acepta un parámetro de búsqueda `?q=` y devuelve como máximo 20 usuarios con solo `_id` y `name`. El buscador del frontend se adaptó.
- `GET /users/:id` solo devuelve el correo si quien consulta es el dueño de la cuenta.

**Verificación:** Semgrep (regla `populate-expone-email` sin resultados) y prueba 24.

### H-08 · Cabeceras de seguridad (Media) → ✅ Corregido

**Commit:** `567bb33` · **Amenaza:** T-21 · **Mitigación:** M-03

`helmet` agrega `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security` y otras. La CSP incluye `frame-ancestors 'none'` y `object-src 'none'`. `img-src` lista explícitamente los sitios de las imágenes de ejemplo, sin comodines.

**Verificación:** pruebas 9 a 11 y 21; ZAP ya no reporta "CSP Header Not Set", "Missing Anti-clickjacking Header" ni "X-Content-Type-Options Header Missing".

### H-09 · Logs con datos sensibles (Media) → ✅ Corregido

**Commits:** `711db89` y `0bd565a` · **Amenazas:** T-12, T-15 · **Mitigación:** M-11

Se eliminaron los `console.log` que imprimían `req.user`. El nuevo `libs/logger.js` escribe eventos en JSON y elimina los campos `password`, `token` y similares. Ahora se registran: inicios de sesión exitosos y fallidos, registros, cambios de perfil, cambios rechazados, borrado de cuentas, animes y episodios, y bloqueos por límite de peticiones.

### H-10 · Recursos de CDN sin integridad (Media) → ✅ Corregido

**Commit:** `4c249c5` · **Amenaza:** T-10 · **Mitigación:** M-12

- El kit de Font Awesome se reemplazó por `@fortawesome/fontawesome-free@6.7.2` con `integrity`.
- Bootstrap ahora tiene `integrity` en todas las páginas (en `favoritos.html` faltaba y en `login.html` estaba mal escrito).
- dotLottie se sirve desde `FRONTEND/assets/vendor/` con versión fija, en lugar de cargarse **sin versión** desde el CDN.

Los hashes SRI se calcularon a partir de los paquetes oficiales de npm, que son idénticos a los que entrega jsDelivr.

**Verificación:** Semgrep `missing-integrity` pasó de 7 resultados a 0.

### H-11 · Credenciales en la URL (Baja) → ✅ Corregido

**Commit:** `4c249c5` · **Amenaza:** T-24

Los formularios de login y registro ahora tienen `method="post"`. ZAP ya no reporta "Sensitive Information in URL".

### H-12 · Errores internos en respuestas (Baja) → ✅ Corregido

**Commits:** `711db89` y `567bb33` · **Amenaza:** T-14

Los controladores responden con mensajes genéricos. El manejador global distingue errores del cliente (400, 413) de errores del servidor (500) y solo escribe el detalle en el log.

**Verificación:** regla `error-interno-en-respuesta` sin resultados; prueba 25.

### H-13 · `jwt.verify` sin algoritmo fijo (Baja) → ✅ Corregido

**Commits:** `567bb33` y `461c4fc` · **Amenaza:** T-02 · **Mitigación:** M-09

- `jwt.verify(token, secreto, { algorithms: ['HS256'] })`.
- El servidor no arranca si `JWT_SECRET` tiene menos de 32 caracteres.

**Verificación:** regla `jwt-verify-sin-algoritmo` sin resultados; pruebas 14, 15 y 23.

### Correcciones adicionales del modelo de amenazas

| Amenaza | Corrección | Commit |
|---------|-----------|--------|
| T-20 · Toma de control permanente de cuenta | Cambiar correo o contraseña exige la contraseña actual. Al cambiar la contraseña se guarda `passwordChangedAt` y `requireAuth` rechaza los tokens emitidos antes. La interfaz de perfil tiene un campo nuevo para la contraseña actual. | `461c4fc`, `4c249c5` |
| T-07 · Inyección NoSQL | `mongoose.set('sanitizeFilter', true)`; validación de IDs en todas las rutas. | `567bb33`, `461c4fc` |
| T-09 · Datos inválidos | Validación de título, número e IDs en episodios, favoritos y seguidores; límites en los modelos. | `711db89`, `461c4fc` |
| T-16 · Archivos huérfanos | Al borrar un anime, un episodio o una cuenta se borran sus archivos y referencias. | `711db89`, `461c4fc` |
| RF-14 · Correo duplicado | Responde `409` con un mensaje claro en lugar de `500`. | `461c4fc` |

## 4. Estado de los requerimientos de seguridad

| Requerimiento | Antes | Después |
|---------------|-------|---------|
| RS-03 Límite de intentos de login | ❌ | ✅ |
| RS-05 JWT con algoritmo fijo | 🟡 | ✅ |
| RS-06 Token protegido de scripts | 🟡 | 🟡 Mitigado por la corrección del XSS y la CSP; ver riesgos residuales |
| RS-09 Mínimo de datos personales | ❌ | ✅ |
| RS-10 Validación de entrada | 🟡 | ✅ |
| RS-11 Inyección NoSQL | 🟡 | ✅ |
| RS-12 Prevención de XSS | ❌ | ✅ |
| RS-14 Tipo de archivo por contenido | ❌ | ✅ |
| RS-15 Nombre generado por el servidor | 🟡 | ✅ |
| RS-16 Archivos servidos con nosniff | ❌ | ✅ |
| RS-17 Borrado de archivos | 🟡 | ✅ |
| RS-19 Cabeceras de seguridad | ❌ | ✅ |
| RS-20 Errores sin detalles internos | 🟡 | ✅ |
| RS-21 Registro de eventos sin datos sensibles | ❌ | ✅ |
| RS-23 Dependencias sin vulnerabilidades | ❌ | ✅ |
| RS-25 Seguridad en el pipeline | ❌ | ❌ Fase 6 |

**Total de requerimientos de seguridad:** de 8 ✅ / 7 🟡 / 9 ❌ a **22 ✅ / 1 🟡 / 1 ❌** (más RS-22, que no aplica todavía).

## 5. Pendientes y riesgos residuales

### Acciones que debe hacer el equipo (fuera del código)

| Pendiente | Hallazgo | Por qué no se resuelve con código |
|-----------|----------|-----------------------------------|
| **Cambiar la contraseña del usuario de MongoDB Atlas y generar un `JWT_SECRET` nuevo** | H-01 | Las credenciales siguen en el historial público de Git. Solo dejan de ser útiles si se cambian. |
| Restringir el acceso de red de Atlas y revisar sus registros | H-01, T-22 | Es configuración de Atlas. |
| Revisar usuarios con contraseña en texto plano (que no empiece con `scrypt$`) | H-04 | Requiere acceso a la base de datos real. |

### Riesgos residuales aceptados

| Riesgo | Nivel | Justificación |
|--------|-------|---------------|
| `style-src 'unsafe-inline'` en la CSP (ZAP lo reporta como riesgo medio) | Bajo | Las vistas usan cientos de estilos en línea. El CSS en línea no ejecuta código; el riesgo principal sería alterar la apariencia. Quitarlo requiere mover todos los estilos a archivos `.css`. |
| `'unsafe-hashes'` en `script-src-attr` | Bajo | Solo permite los `onclick` exactos que existen en el HTML, identificados por su hash. Cualquier otro manejador se bloquea, como mostró la prueba en navegador. |
| Token en `sessionStorage` | Bajo | Sin XSS no hay forma de leerlo, y ahora hay dos defensas contra XSS. Moverlo a una cookie `HttpOnly` requeriría agregar protección CSRF y cambiar todo el frontend. |
| El registro responde 409 si el correo ya existe | Bajo | Mostrar un mensaje genérico confundiría a los usuarios legítimos. El límite de registros por IP frena la enumeración masiva. |
| ZAP: "Absence of Anti-CSRF Tokens" | Falso positivo | La sesión viaja en el encabezado `Authorization`, no en una cookie, así que el navegador no la envía de forma automática y no hay CSRF. |

### Verificaciones que requieren base de datos

El control de propietario en animes y episodios (T-08), la ausencia del correo en respuestas reales (T-13), el borrado en cascada (T-16) y la invalidación de tokens (T-20) se verifican en las **pruebas de integración** que corren en el pipeline con un contenedor de MongoDB. Las 10 pasaron en la primera ejecución.

### Correcciones adicionales encontradas por el pipeline

Al construir el pipeline (fase 6), el DAST y CodeQL encontraron problemas que ninguna prueba anterior había detectado. Se corrigieron en la rama `ci/pipeline-seguridad`:

| Hallazgo | Herramienta | Corrección | Commit |
|----------|-------------|-----------|--------|
| Multipart malformado provocaba error 500 en 4 rutas de subida | ZAP (escaneo activo) | Responde 400 | `964657e` |
| `GET /users?q=%00` provocaba error 500 | ZAP (escaneo activo) | Rechaza caracteres de control con 400 | `964657e` |
| Falta la cabecera `Permissions-Policy` | ZAP | Se agrega | `964657e` |
| `js/path-injection` en `libs/storage.js` | CodeQL | Ruta reconstruida desde la carpeta fija y verificada | `4bc48ad` |
| `js/client-side-request-forgery` en el frontend: `?id=../ruta` enviaba el token a otra ruta de la API | CodeQL | Solo se aceptan ObjectId válidos | `4bc48ad` |

Detalle en [Seguridad en el pipeline](../05-pipeline/pipeline.md#5-ejecuciones-y-resultados).

## 6. Archivos modificados

| Área | Archivos |
|------|----------|
| Nuevos (backend) | `libs/csp.js`, `libs/logger.js`, `middlewares/rateLimit.js` |
| Modificados (backend) | `server.js`, `libs/storage.js`, `middlewares/auth.js`, los tres controladores, las tres rutas, `models/user.js`, `models/episode.js`, `database/connection.js`, `package.json` |
| Nuevos (frontend) | `controllers/utils.js`, `assets/vendor/dotlottie-web-0.44.0/` |
| Modificados (frontend) | 7 controladores y 6 vistas |
| Pruebas | `tests/seguridad.test.js` (12 → 22 pruebas), `tests/frontend-utils.test.js` (4 pruebas) |
| Configuración | `.github/dependabot.yml` |
