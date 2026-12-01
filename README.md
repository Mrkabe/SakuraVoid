# SakuraVoid

[![Seguridad CI](https://github.com/Mrkabe/SakuraVoid/actions/workflows/seguridad.yml/badge.svg)](https://github.com/Mrkabe/SakuraVoid/actions/workflows/seguridad.yml)
[![CodeQL](https://github.com/Mrkabe/SakuraVoid/actions/workflows/codeql.yml/badge.svg)](https://github.com/Mrkabe/SakuraVoid/actions/workflows/codeql.yml)

Plataforma web de streaming de anime donde cada usuario puede registrarse, subir sus propios animes y episodios, guardar favoritos y seguir a otros usuarios.

Proyecto final del curso, enfocado en desarrollo seguro: requerimientos, modelado de amenazas, pruebas de seguridad (SAST/DAST/SCA), corrección de vulnerabilidades y seguridad en el pipeline de CI/CD.

## Equipo

- Robert Patrick Wall García
- Lilia A. Padilla Hernández
- Alejandro Ruiz Aceves

## Tecnologías

| Capa | Tecnología |
|------|------------|
| Frontend | HTML, CSS, Bootstrap 5, JavaScript (vanilla) |
| Backend | Node.js, Express 5 |
| Base de datos | MongoDB (Atlas) con Mongoose |
| Autenticación | JWT (`jsonwebtoken`, HS256) y contraseñas con hash scrypt |
| Seguridad | helmet (CSP y cabeceras), express-rate-limit, validación de archivos por contenido |
| Archivos | Multer (imágenes y videos en disco) |

## Estructura del repositorio

```
SakuraVoid/
├── BACKEND/                 API REST y servidor de archivos estáticos
│   ├── controllers/         Lógica de cada recurso (usuarios, animes, episodios)
│   ├── database/            Conexión a MongoDB
│   ├── libs/                Utilidades (hash de contraseñas, almacenamiento de archivos)
│   │   └── storage/         Imágenes y videos subidos (ignorados por git)
│   ├── middlewares/         Autenticación con JWT
│   ├── models/              Esquemas de Mongoose
│   ├── routes/              Definición de rutas de la API y de las vistas
│   ├── server.js            Punto de entrada
│   ├── test.http            Peticiones de ejemplo para probar la API
│   └── .env.example         Plantilla de variables de entorno
├── FRONTEND/
│   ├── views/               Páginas HTML
│   ├── controllers/         JavaScript del cliente
│   └── assets/              Imágenes y animaciones
└── docs/                    Documentación del proyecto (ver docs/README.md)
```

## Requisitos

- Node.js 20 o superior
- Una base de datos MongoDB (MongoDB Atlas o local)

## Instalación y ejecución

```bash
git clone https://github.com/Mrkabe/SakuraVoid.git
cd SakuraVoid/BACKEND
npm install
cp .env.example .env      # en Windows: copy .env.example .env
```

Edita `BACKEND/.env` y llena las variables:

| Variable | Descripción |
|----------|-------------|
| `PORT` | Puerto del servidor (por defecto `3000`) |
| `MONGO_URI` | Cadena de conexión de MongoDB |
| `JWT_SECRET` | Secreto aleatorio de **al menos 32 caracteres** para firmar los tokens. El servidor no arranca con uno más corto. |
| `TRUST_PROXY` | (Opcional) Número de proxies inversos delante del servidor, para que el límite de peticiones use la IP real |
| `RATE_LIMIT_LOGIN`, `RATE_LIMIT_REGISTRO`, `RATE_LIMIT_SUBIDAS`, `RATE_LIMIT_GENERAL` | (Opcionales) Ajustan los límites de peticiones |

Después inicia el servidor:

```bash
npm start        # modo normal
npm run dev      # modo desarrollo, se reinicia al guardar cambios
npm test         # pruebas automatizadas de seguridad
```

Abre http://localhost:3000 en el navegador.

> El archivo `.env` contiene secretos y **nunca** debe subirse al repositorio (ya está en `.gitignore`).

## API

Las rutas están montadas en la raíz del servidor. Las marcadas con 🔒 requieren el encabezado `Authorization: Bearer <token>`.

| Método | Ruta | Descripción |
|--------|------|-------------|
| POST | `/users` | Registrar usuario |
| POST | `/users/login` | Iniciar sesión (devuelve un JWT) |
| GET | `/users?q=nombre` 🔒 | Buscar usuarios por nombre (solo id y nombre) |
| GET | `/users/:id` | Ver perfil de un usuario (el correo solo lo ve el dueño) |
| PUT | `/users/update` 🔒 | Actualizar el perfil propio (cambiar correo o contraseña pide `currentPassword`) |
| DELETE | `/users/delete` 🔒 | Eliminar la cuenta propia |
| PATCH | `/users/favoritos` 🔒 | Agregar o quitar un anime de favoritos |
| PATCH | `/users/follow` 🔒 | Seguir o dejar de seguir a un usuario |
| GET | `/animes` | Listar animes |
| GET | `/animes/:id` | Ver un anime con sus episodios |
| POST | `/animes` 🔒 | Crear anime (multipart, campo `file` con la imagen) |
| PUT | `/animes/:id` 🔒 | Actualizar anime propio |
| DELETE | `/animes/:id` 🔒 | Eliminar anime propio y sus episodios |
| GET | `/episodes/anime/:animeId` | Listar episodios de un anime |
| POST | `/episodes` 🔒 | Subir episodio (multipart, campo `file` con el video) |
| PUT | `/episodes/:id` 🔒 | Actualizar episodio propio |
| DELETE | `/episodes/:id` 🔒 | Eliminar episodio propio |

En `BACKEND/test.http` hay peticiones de ejemplo listas para usar con la extensión REST Client de VS Code.

## Seguridad en el pipeline

Cada push ejecuta en GitHub Actions: pruebas unitarias y de integración con MongoDB, SAST (Semgrep y CodeQL), SCA (`npm audit` y Dependency Review), búsqueda de secretos (Gitleaks) y DAST (OWASP ZAP contra la aplicación en ejecución). Detalle en [`docs/05-pipeline/`](docs/05-pipeline/pipeline.md).

## Documentación

Los entregables del proyecto (requerimientos, arquitectura, modelado de amenazas, pruebas de seguridad, correcciones, pipeline y pentest) están en [`docs/`](docs/README.md).
