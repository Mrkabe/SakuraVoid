# Especificación de requerimientos — SakuraVoid

| Campo | Valor |
|-------|-------|
| Proyecto | SakuraVoid — plataforma de streaming de anime |
| Versión del documento | 1.0 |
| Fecha | Noviembre 2026 |
| Base del formato | ISO/IEC/IEEE 29148 (especificación de requerimientos), adaptado al alcance del curso |

## 1. Introducción

### 1.1 Propósito

En este documento definimos qué debe hacer SakuraVoid (requerimientos funcionales), con qué nivel de calidad (requerimientos no funcionales) y qué controles de seguridad debe cumplir (requerimientos de seguridad). Además, para cada requerimiento indicamos si la versión actual del sistema ya lo cumple. Esa columna de estado sirve como punto de partida para el modelado de amenazas, las pruebas de seguridad y las correcciones de las siguientes fases.

### 1.2 Alcance

SakuraVoid es una aplicación web donde los usuarios registrados pueden subir sus propios animes con episodios en video, verlos en línea, marcar favoritos y seguir a otros usuarios. El sistema incluye:

- Un **frontend** de páginas HTML con JavaScript del lado del cliente.
- Una **API REST** en Node.js con Express que también sirve el frontend y los archivos subidos.
- Una base de datos **MongoDB Atlas**.
- Un **almacenamiento local** en disco para imágenes de portada y videos.

Quedan fuera del alcance: pagos, moderación de contenido, roles de administrador, recuperación de contraseña por correo y aplicaciones móviles.

### 1.3 Actores

| Actor | Descripción |
|-------|-------------|
| Visitante | Persona sin sesión iniciada. Puede ver el catálogo, el detalle de un anime y registrarse. |
| Usuario registrado | Persona con sesión iniciada. Puede subir contenido, marcar favoritos, seguir usuarios y administrar su perfil. |
| Propietario del contenido | Usuario registrado que subió un anime. Es el único que puede editarlo, eliminarlo o agregarle episodios. |
| Sistema externo: MongoDB Atlas | Servicio en la nube donde se guardan usuarios, animes y episodios. |

### 1.4 Convenciones

- **RF** = requerimiento funcional, **RNF** = no funcional, **RS** = de seguridad.
- Prioridad: **Alta** (indispensable), **Media** (importante), **Baja** (deseable).
- Estado actual: ✅ Cumple · 🟡 Cumple parcialmente · ❌ No cumple · ➖ No aplica todavía.

## 2. Requerimientos funcionales

| ID | Requerimiento | Actor | Prioridad | Estado actual |
|----|---------------|-------|-----------|---------------|
| RF-01 | El sistema debe permitir registrarse con nombre, correo y contraseña. El correo debe ser único. | Visitante | Alta | ✅ |
| RF-02 | El sistema debe permitir iniciar sesión con correo y contraseña, y entregar un token de sesión. | Visitante | Alta | ✅ |
| RF-03 | El sistema debe permitir cerrar sesión, eliminando el token del navegador. | Usuario | Alta | ✅ |
| RF-04 | El sistema debe mostrar el catálogo de animes, con un carrusel de los más recientes. | Visitante / Usuario | Alta | ✅ |
| RF-05 | El sistema debe mostrar el detalle de un anime con su lista de episodios y reproducirlos. | Visitante / Usuario | Alta | ✅ |
| RF-06 | El sistema debe permitir buscar animes por título y usuarios por nombre. | Usuario | Media | ✅ |
| RF-07 | El sistema debe permitir crear un anime con título, descripción e imagen de portada. | Usuario | Alta | ✅ |
| RF-08 | El sistema debe permitir que el propietario edite o elimine su anime. Al eliminarlo se eliminan también sus episodios. | Propietario | Alta | 🟡 Se borran los registros, pero no los archivos de imagen y video del disco. |
| RF-09 | El sistema debe permitir que el propietario suba episodios (número, título y video) a su anime. | Propietario | Alta | ✅ |
| RF-10 | El sistema debe permitir que el propietario edite o elimine episodios de su anime. | Propietario | Alta | 🟡 Igual que RF-08: el archivo de video anterior se queda en disco. |
| RF-11 | El sistema debe permitir agregar y quitar animes de una lista de favoritos. | Usuario | Media | ✅ |
| RF-12 | El sistema debe permitir seguir y dejar de seguir a otros usuarios. | Usuario | Baja | ✅ |
| RF-13 | El sistema debe mostrar el perfil de un usuario con sus animes subidos, sus favoritos y a quién sigue. | Visitante / Usuario | Media | ✅ |
| RF-14 | El sistema debe permitir editar el nombre, correo y contraseña del perfil propio. | Usuario | Media | 🟡 Si el correo nuevo ya existe, el servidor responde con error 500 en lugar de un mensaje claro. |
| RF-15 | El sistema debe permitir eliminar la cuenta propia. | Usuario | Media | 🟡 La cuenta se elimina, pero sus animes, episodios y archivos quedan huérfanos. |

## 3. Requerimientos no funcionales

Se organizan según las características de calidad de ISO/IEC 25010.

| ID | Característica | Requerimiento | Estado actual |
|----|----------------|---------------|---------------|
| RNF-01 | Usabilidad | La interfaz debe ser responsiva (Bootstrap 5) y mostrar mensajes claros ante errores del usuario. | 🟡 Muchos errores se muestran con `alert()` genéricos. |
| RNF-02 | Compatibilidad | Debe funcionar en las versiones actuales de Chrome, Firefox y Edge. Los videos deben ser MP4 o WebM. | ✅ |
| RNF-03 | Eficiencia | Las imágenes de portada no deben superar 5 MB y los videos 100 MB. Los cuerpos JSON no deben superar 100 KB. | ✅ |
| RNF-04 | Eficiencia | El catálogo debe cargar en menos de 3 segundos con hasta 100 animes en una red doméstica. | ➖ No medido. |
| RNF-05 | Mantenibilidad | El código debe seguir una separación por capas (rutas, controladores, modelos, middlewares) y estar documentado en el README. | ✅ |
| RNF-06 | Mantenibilidad | El proyecto debe contar con análisis estático y pruebas automatizadas que corran en cada cambio. | ❌ Se implementa en la fase de pipeline. |
| RNF-07 | Portabilidad | La configuración (puerto, base de datos, secretos) debe venir de variables de entorno, sin valores fijos en el código. | ✅ |
| RNF-08 | Fiabilidad | Si falta una variable de entorno obligatoria, el servidor no debe arrancar y debe indicar cuál falta. | ✅ |

## 4. Requerimientos de seguridad

Cada requerimiento se relaciona con un capítulo del **OWASP ASVS 5.0** (estándar de verificación de seguridad de aplicaciones) y con la categoría del **OWASP Top 10:2025** que ayuda a prevenir. La columna de estado se basa en la revisión del código de la versión actual y será la línea base para las pruebas de seguridad.

### 4.1 Autenticación y sesión

| ID | Requerimiento | ASVS 5.0 | Top 10:2025 | Estado actual |
|----|---------------|----------|-------------|---------------|
| RS-01 | Las contraseñas deben guardarse con un algoritmo de hash lento y con sal única por usuario (scrypt, bcrypt o Argon2). Nunca en texto plano. | V11 Criptografía, V6 Autenticación | A04 Cryptographic Failures | ✅ Usa scrypt con sal aleatoria y comparación en tiempo constante. |
| RS-02 | Las contraseñas deben tener al menos 8 caracteres, sin límite máximo bajo. | V6 Autenticación | A07 Authentication Failures | ✅ |
| RS-03 | El inicio de sesión debe limitar los intentos fallidos por IP o por cuenta para evitar ataques de fuerza bruta. | V6 Autenticación | A07 Authentication Failures | ❌ No hay límite de intentos. |
| RS-04 | Los errores de inicio de sesión deben ser genéricos y no revelar si el correo existe. | V6 Autenticación | A07 Authentication Failures | ✅ Responde siempre "Credenciales inválidas". |
| RS-05 | Los tokens JWT deben firmarse con un secreto robusto tomado de variables de entorno, expirar en máximo 1 hora y verificarse con un algoritmo fijo. | V9 Tokens autocontenidos | A07 Authentication Failures | 🟡 Secreto y expiración correctos, pero no se fija el algoritmo al verificar. |
| RS-06 | El token de sesión no debe quedar expuesto a scripts inyectados en la página. | V3 Seguridad del frontend, V7 Sesiones | A07 Authentication Failures | 🟡 Se guarda en `sessionStorage`, accesible para cualquier script si existe un XSS. |

### 4.2 Control de acceso

| ID | Requerimiento | ASVS 5.0 | Top 10:2025 | Estado actual |
|----|---------------|----------|-------------|---------------|
| RS-07 | Toda operación que cree, modifique o elimine datos debe exigir un usuario autenticado. | V8 Autorización | A01 Broken Access Control | ✅ |
| RS-08 | Solo el propietario de un anime puede editarlo, eliminarlo o agregarle, editar y eliminar episodios. La verificación debe hacerse en el servidor. | V8 Autorización | A01 Broken Access Control | ✅ |
| RS-09 | Las rutas que entregan información personal (correo, listas de seguidores) solo deben responder lo mínimo necesario para cada caso. | V8 Autorización, V14 Protección de datos | A01 Broken Access Control | ❌ `GET /users` es público y devuelve el correo de todos los usuarios; `GET /animes` incluye el correo de quien subió cada anime. |

### 4.3 Validación de entrada y codificación de salida

| ID | Requerimiento | ASVS 5.0 | Top 10:2025 | Estado actual |
|----|---------------|----------|-------------|---------------|
| RS-10 | El servidor debe validar tipo, formato y longitud de todos los datos recibidos, incluidos los identificadores (ObjectId). | V2 Validación | A05 Injection | 🟡 Animes y usuarios validan; episodios, favoritos y seguir no validan tipos ni IDs. |
| RS-11 | Las consultas a la base de datos no deben aceptar objetos u operadores enviados por el cliente (inyección NoSQL). | V1 Codificación y saneamiento | A05 Injection | 🟡 Login valida que sean cadenas; otras rutas pasan valores del cliente sin verificar el tipo. |
| RS-12 | Todo dato proveniente de usuarios debe mostrarse en el navegador como texto, sin interpretarse como HTML (prevención de XSS). | V1 Codificación y saneamiento, V3 Seguridad del frontend | A05 Injection | ❌ Títulos, descripciones y nombres se insertan con `innerHTML` sin escapar. |

### 4.4 Manejo de archivos

| ID | Requerimiento | ASVS 5.0 | Top 10:2025 | Estado actual |
|----|---------------|----------|-------------|---------------|
| RS-13 | Los archivos subidos deben tener un tamaño máximo por tipo. | V5 Manejo de archivos | A06 Insecure Design | ✅ 5 MB imágenes, 100 MB videos. |
| RS-14 | El tipo de archivo debe validarse por su contenido real (firma o *magic bytes*) y por una lista blanca de extensiones, no solo por el tipo que declara el cliente. | V5 Manejo de archivos | A06 Insecure Design | ❌ Solo se revisa el `mimetype` enviado por el navegador. |
| RS-15 | El nombre con el que se guarda un archivo debe generarlo el servidor, sin usar el nombre original. | V5 Manejo de archivos | A01 Broken Access Control | 🟡 Se antepone una marca de tiempo, pero se conserva el nombre original. |
| RS-16 | Los archivos subidos deben servirse con su tipo de contenido correcto y la cabecera `X-Content-Type-Options: nosniff`, para que el navegador no los ejecute como HTML o script. | V5 Manejo de archivos, V13 Configuración | A02 Security Misconfiguration | ❌ |
| RS-17 | Al eliminar o reemplazar contenido, los archivos asociados deben borrarse del disco. | V14 Protección de datos | A06 Insecure Design | 🟡 Solo se borra la imagen anterior al editar un anime. |

### 4.5 Configuración, errores y registros

| ID | Requerimiento | ASVS 5.0 | Top 10:2025 | Estado actual |
|----|---------------|----------|-------------|---------------|
| RS-18 | Los secretos (cadena de conexión, secreto JWT) deben venir de variables de entorno y nunca subirse al repositorio. | V13 Configuración | A02 Security Misconfiguration | ✅ Desde la fase 1 existe `.env.example` y `.env` está en `.gitignore`. |
| RS-19 | El servidor debe enviar cabeceras de seguridad HTTP: Content-Security-Policy, X-Content-Type-Options, X-Frame-Options (o `frame-ancestors`) y Referrer-Policy. | V3 Seguridad del frontend, V13 Configuración | A02 Security Misconfiguration | ❌ Solo se desactiva `X-Powered-By`. |
| RS-20 | Las respuestas de error no deben incluir trazas, objetos de error internos ni detalles de la base de datos. | V16 Registro y manejo de errores | A10 Mishandling of Exceptional Conditions | 🟡 El controlador de episodios devuelve el objeto `error` completo. |
| RS-21 | Los registros (logs) deben anotar eventos de seguridad, como inicios de sesión fallidos, sin incluir contraseñas, hashes ni tokens. | V16 Registro y manejo de errores | A09 Logging & Alerting Failures | ❌ Se imprime `req.user` completo, con el hash de la contraseña, y no se registran intentos fallidos. |
| RS-22 | En un despliegue público, toda la comunicación debe ir por HTTPS. | V12 Comunicación segura | A04 Cryptographic Failures | ➖ Hoy solo corre en local. La conexión a MongoDB Atlas sí usa TLS. |

### 4.6 Cadena de suministro y proceso de desarrollo

| ID | Requerimiento | ASVS 5.0 | Top 10:2025 | Estado actual |
|----|---------------|----------|-------------|---------------|
| RS-23 | Las dependencias no deben tener vulnerabilidades conocidas de severidad alta o crítica. | V15 Código y arquitectura seguros | A03 Software Supply Chain Failures | ❌ `npm audit` reporta 9 vulnerabilidades (2 críticas, 6 altas, 1 moderada). |
| RS-24 | El archivo `package-lock.json` debe versionarse para que las instalaciones sean reproducibles. | V15 Código y arquitectura seguros | A08 Software or Data Integrity Failures | ✅ |
| RS-25 | Cada cambio al repositorio debe pasar automáticamente por análisis estático (SAST), análisis de dependencias (SCA), búsqueda de secretos y análisis dinámico (DAST) antes de integrarse a `main`. | V15 Código y arquitectura seguros | A03 Software Supply Chain Failures | ❌ Se implementa en la fase de pipeline. |

## 5. Resumen del estado actual

| Tipo | Total | ✅ Cumple | 🟡 Parcial | ❌ No cumple | ➖ No aplica |
|------|-------|-----------|-----------|--------------|--------------|
| Funcionales | 15 | 11 | 4 | 0 | 0 |
| No funcionales | 8 | 5 | 1 | 1 | 1 |
| Seguridad | 25 | 8 | 7 | 9 | 1 |

Las funciones principales de la aplicación ya están completas. Los huecos más importantes están en seguridad: XSS en el frontend (RS-12), validación de archivos (RS-14 y RS-16), exposición de correos (RS-09), fuerza bruta en el login (RS-03), cabeceras de seguridad (RS-19) y dependencias vulnerables (RS-23). Estos puntos se analizan en el modelado de amenazas, se confirman con las pruebas de seguridad y se corrigen en la fase de correcciones.

## 6. Referencias

1. ISO/IEC/IEEE 29148:2018. *Systems and software engineering — Life cycle processes — Requirements engineering.*
2. ISO/IEC 25010:2023. *Systems and software engineering — Systems and software Quality Requirements and Evaluation (SQuaRE) — Product quality model.*
3. OWASP Foundation. *Application Security Verification Standard (ASVS) 5.0.0*, 2025. https://owasp.org/www-project-application-security-verification-standard/
4. OWASP Foundation. *OWASP Top 10:2025*. https://owasp.org/Top10/2025/
5. OWASP Cheat Sheet Series: *Password Storage*, *Authentication*, *JSON Web Token*, *Cross Site Scripting Prevention*, *File Upload*, *Logging*. https://cheatsheetseries.owasp.org/
6. NIST SP 800-63B. *Digital Identity Guidelines: Authentication and Lifecycle Management.*
7. Express. *Production Best Practices: Security*. https://expressjs.com/en/advanced/best-practice-security.html
