# Arquitectura del sistema — SakuraVoid

Este documento describe cómo está construido SakuraVoid: sus componentes, cómo se comunican, cómo se guardan los datos y dónde están las fronteras de confianza. Es la base para el [modelado de amenazas](../02-modelado-amenazas/).

Los diagramas están escritos en Mermaid y GitHub los muestra directamente.

## 1. Vista general

SakuraVoid es una aplicación web de **tres capas** que corre en un solo proceso de Node.js:

1. **Presentación (frontend):** páginas HTML con Bootstrap y JavaScript del cliente. No usa ningún framework. Cada página llama a la API con `fetch`.
2. **Lógica (backend):** servidor Express que expone una API REST, sirve las páginas del frontend y entrega los archivos subidos.
3. **Datos:** MongoDB Atlas para la información estructurada, y el disco del servidor para imágenes y videos.

```mermaid
flowchart LR
    subgraph Cliente["Navegador del usuario"]
        UI["Páginas HTML + JS<br/>(FRONTEND/views, controllers)"]
        SS[("sessionStorage<br/>token JWT + usuario")]
        UI <--> SS
    end

    subgraph Servidor["Servidor Node.js / Express (BACKEND)"]
        ST["Archivos estáticos<br/>express.static"]
        RT["Rutas<br/>/users /animes /episodes"]
        MW["Middleware requireAuth<br/>(verifica JWT)"]
        CT["Controladores"]
        MD["Modelos Mongoose"]
        UP["Multer<br/>(subida de archivos)"]
        FS[("Disco<br/>libs/storage/imgs<br/>libs/storage/videos")]
        RT --> MW --> CT
        RT --> UP --> FS
        CT --> MD
        ST --> FS
    end

    subgraph Nube["MongoDB Atlas"]
        DB[("Base de datos<br/>users · animes · episodes")]
    end

    UI -- "HTTP: páginas, JSON, multipart" --> ST
    UI -- "HTTP + Authorization: Bearer" --> RT
    MD -- "TLS (mongodb+srv)" --> DB
```

## 2. Componentes

| Componente | Ubicación | Responsabilidad |
|------------|-----------|-----------------|
| Vistas | `FRONTEND/views/*.html` | Páginas: `login`, `home`, `anime`, `upload`, `perfil`, `favoritos`, `error`. |
| Controladores del cliente | `FRONTEND/controllers/*.js` | Llaman a la API, guardan la sesión en `sessionStorage` y construyen el HTML dinámico. `env.js` define la URL base y redirige si no hay sesión. |
| Servidor | `BACKEND/server.js` | Carga variables de entorno, valida que existan `JWT_SECRET` y `MONGO_URI`, conecta a MongoDB, monta las rutas y el manejador global de errores. |
| Rutas | `BACKEND/routes/` | `api.js` agrupa `/users`, `/animes` y `/episodes`, y además sirve las páginas HTML. |
| Middleware de autenticación | `BACKEND/middlewares/auth.js` | `requireAuth`: lee el encabezado `Authorization: Bearer`, verifica el JWT y carga el usuario en `req.user`. |
| Controladores de la API | `BACKEND/controllers/` | Lógica de negocio y validaciones de usuarios, animes y episodios, incluida la verificación de propietario. |
| Modelos | `BACKEND/models/` | Esquemas de Mongoose: `user`, `anime`, `Episode`. |
| Contraseñas | `BACKEND/libs/password.js` | Hash con scrypt y sal aleatoria, y verificación en tiempo constante. |
| Almacenamiento | `BACKEND/libs/storage.js` | Configuración de Multer: carpetas de destino, nombres de archivo, filtros de tipo y límites de tamaño. |
| Base de datos | MongoDB Atlas | Persistencia de usuarios, animes y episodios. |

## 3. Tecnologías

| Capa | Tecnología | Versión |
|------|------------|---------|
| Entorno de ejecución | Node.js | 20 o superior |
| Framework web | Express | 5.x |
| Base de datos / ODM | MongoDB Atlas / Mongoose | 8.x |
| Autenticación | jsonwebtoken (HS256) | 9.x |
| Subida de archivos | Multer | 1.4.x |
| Configuración | dotenv | 16.x |
| Frontend | HTML5, Bootstrap 5, Font Awesome, dotLottie (por CDN) | — |

## 4. Modelo de datos

```mermaid
erDiagram
    USER ||--o{ ANIME : "sube (uploadedBy)"
    ANIME ||--o{ EPISODE : "contiene"
    USER }o--o{ ANIME : "favoritos"
    USER }o--o{ USER : "siguiendo / followers"

    USER {
        ObjectId _id
        string name
        string email "único, minúsculas"
        string password "hash scrypt$sal$hash"
        ObjectId[] favoritos
        ObjectId[] siguiendo
        ObjectId[] followers
        date joined_at
    }
    ANIME {
        ObjectId _id
        string title "máx. 150"
        string description "máx. 5000"
        string imgUrl "/storage/imgs/..."
        ObjectId[] episodes
        ObjectId uploadedBy
        date createdAt
    }
    EPISODE {
        ObjectId _id
        string title
        number number
        string videoUrl "/storage/videos/..."
        ObjectId anime
    }
```

Los archivos binarios no se guardan en la base de datos. Solo se guarda su URL, y el archivo vive en `BACKEND/libs/storage/`.

## 5. API

La tabla completa de rutas está en el [README principal](../../README.md#api). En resumen:

| Recurso | Lectura (pública) | Escritura (requiere JWT) |
|---------|-------------------|--------------------------|
| Usuarios | Listar, ver perfil | Registrar*, iniciar sesión*, actualizar, eliminar cuenta, favoritos, seguir |
| Animes | Listar, ver detalle | Crear, actualizar, eliminar (solo propietario) |
| Episodios | Listar por anime | Crear, actualizar, eliminar (solo propietario del anime) |

\* Registro e inicio de sesión son públicos por naturaleza.

## 6. Flujos principales

### 6.1 Inicio de sesión

```mermaid
sequenceDiagram
    actor U as Usuario
    participant F as Frontend (login.html)
    participant A as API /users/login
    participant DB as MongoDB

    U->>F: Correo y contraseña
    F->>A: POST /users/login (JSON)
    A->>A: Valida que sean cadenas
    A->>DB: Busca usuario por correo
    DB-->>A: Usuario con hash
    A->>A: verifyPassword (scrypt, tiempo constante)
    alt Credenciales válidas
        A->>A: Firma JWT { id } con JWT_SECRET, expira en 1 h
        A-->>F: 200 { token, user }
        F->>F: Guarda token y usuario en sessionStorage
        F-->>U: Redirige a home.html
    else Credenciales inválidas
        A-->>F: 401 "Credenciales inválidas"
    end
```

### 6.2 Subida de un episodio

```mermaid
sequenceDiagram
    actor U as Propietario
    participant F as Frontend (upload.html)
    participant R as Ruta POST /episodes
    participant M as requireAuth
    participant X as Multer
    participant C as Controlador de episodios
    participant DB as MongoDB
    participant D as Disco

    U->>F: Número, título, video y anime
    F->>R: multipart/form-data + Bearer token
    R->>M: Verifica JWT y carga req.user
    M->>X: Filtra tipo (mimetype) y tamaño (100 MB)
    X->>D: Guarda archivo en storage/videos
    X->>C: req.file + req.body
    C->>DB: Busca el anime
    C->>C: ¿req.user es el propietario?
    alt Es propietario
        C->>DB: Crea Episode y lo agrega al anime
        C-->>F: 201 Episodio creado
    else No es propietario
        C-->>F: 403 (el archivo ya quedó guardado en disco)
    end
```

Este flujo muestra un detalle importante para el análisis de seguridad: **Multer guarda el archivo antes de que el controlador verifique al propietario**. Si la verificación falla, el archivo se queda en el disco.

## 7. Fronteras de confianza

Una frontera de confianza es un punto donde los datos pasan de una zona controlada por un actor a otra. En cada cruce hay que validar los datos.

| # | Frontera | Qué la cruza | Controles actuales |
|---|----------|--------------|--------------------|
| FC-1 | Navegador → Servidor | Peticiones HTTP: JSON, formularios multipart, encabezado `Authorization` | JWT en rutas de escritura, límite de 100 KB en JSON, límites de tamaño en archivos |
| FC-2 | Servidor → MongoDB Atlas | Consultas de Mongoose | Credenciales en variable de entorno, TLS |
| FC-3 | Servidor → Disco | Archivos subidos por usuarios | Filtro por `mimetype` declarado, carpetas fijas |
| FC-4 | Disco → Navegador | Imágenes y videos servidos como estáticos | Ninguno específico |
| FC-5 | Contenido de un usuario → Navegador de otro usuario | Títulos, descripciones y nombres mostrados en la página | Ninguno (se insertan con `innerHTML`) |
| FC-6 | CDNs de terceros → Navegador | Bootstrap, Popper, Font Awesome, dotLottie | Parcial: Bootstrap y Popper usan Subresource Integrity; el kit de Font Awesome y dotLottie (sin versión fija) no |

```mermaid
flowchart TB
    subgraph Z1["Zona no confiable: Internet"]
        B["Navegador / atacante"]
        CDN["CDNs de terceros"]
    end
    subgraph Z2["Zona de aplicación: servidor Node.js"]
        API["API Express"]
        DISK[("Almacenamiento local")]
    end
    subgraph Z3["Zona de datos: MongoDB Atlas"]
        DB[("Base de datos")]
    end
    B -- "FC-1" --> API
    API -- "FC-2" --> DB
    API -- "FC-3" --> DISK
    DISK -- "FC-4" --> B
    CDN -- "FC-6" --> B
```

## 8. Despliegue

**Actual (desarrollo):** un solo proceso de Node.js en `localhost:3000`, conectado a MongoDB Atlas. Los archivos subidos se guardan en el disco local.

**Recomendado (producción):**

- Un proxy inverso (por ejemplo Nginx) con HTTPS delante de Node.js.
- Los secretos se cargan desde el gestor de secretos del proveedor, no desde un archivo `.env`.
- Los archivos subidos van a un almacenamiento de objetos (por ejemplo S3) o se sirven desde un dominio separado.
- El acceso de red a MongoDB Atlas se restringe a las IPs del servidor.

## 9. Decisiones de diseño

| Decisión | Motivo | Implicación de seguridad |
|----------|--------|--------------------------|
| Frontend y API en el mismo servidor y origen | Simplicidad de despliegue; no se necesita CORS | Reduce la superficie de CORS, pero un XSS afecta a la API directamente. |
| JWT en lugar de sesiones en servidor | API sin estado y fácil de consumir desde `fetch` | No se puede revocar un token antes de que expire; por eso la expiración es corta (1 h). |
| Token en `sessionStorage` | Se borra al cerrar la pestaña y no se envía automáticamente (evita CSRF) | Queda expuesto si hay XSS (RS-06, RS-12). |
| Archivos en disco local | Simplicidad para el proyecto | Hay que validar tipo y nombre, y servirlos con cabeceras seguras (RS-14 a RS-16). |
| scrypt nativo de Node.js | No agrega dependencias externas | Cumple las recomendaciones de OWASP para almacenar contraseñas. |
