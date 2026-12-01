require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });

const express = require('express');
const helmet = require('helmet');
const mongoose = require('mongoose');
const path = require('path');
const connectToMongo = require('./database/connection');
const routerApi = require('./routes/api');
const { directivasCsp, CSP_ARCHIVOS_SUBIDOS } = require('./libs/csp');
const { storageRoot, EXTENSIONES_PERMITIDAS } = require('./libs/storage');
const { limiteGeneral } = require('./middlewares/rateLimit');
const logger = require('./libs/logger');

// Defensa en profundidad contra inyección NoSQL (T-07): Mongoose elimina
// operadores como $ne o $gt que lleguen dentro de los filtros de consulta.
mongoose.set('sanitizeFilter', true);

const MIN_LONGITUD_SECRETO = 32;

const app = express();
const port = Number(process.env.PORT) || 3000;
const frontendRoot = path.resolve(__dirname, '../FRONTEND');

app.disable('x-powered-by');

// Si se despliega detrás de un proxy inverso (Nginx, etc.), indica cuántos
// saltos hay con TRUST_PROXY para que req.ip y el límite de peticiones usen la IP real.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

// Cabeceras de seguridad (T-21): CSP, anti-clickjacking, nosniff, Referrer-Policy, etc.
app.use(helmet({
  contentSecurityPolicy: { directives: directivasCsp() },
  crossOriginEmbedderPolicy: false, // las imágenes de ejemplo vienen de otros sitios
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));

// La app no usa cámara, micrófono, ubicación ni pagos: se desactivan esas APIs del navegador.
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  next();
});

app.use(limiteGeneral);
app.use(express.json({ limit: '100kb' }));

app.use(express.static(frontendRoot));

// Archivos subidos por usuarios (T-06): solo extensiones permitidas, con
// nosniff y una CSP "sandbox" para que nunca se ejecuten como página web.
function servirArchivosSubidos(dir) {
  const permitidas = EXTENSIONES_PERMITIDAS[dir];
  const estatico = express.static(path.join(storageRoot, dir), {
    dotfiles: 'deny',
    index: false,
    setHeaders: res => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', CSP_ARCHIVOS_SUBIDOS);
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }
  });

  return (req, res, next) => {
    if (!permitidas.has(path.extname(req.path).toLowerCase())) {
      return res.status(404).json({ error: 'Archivo no encontrado' });
    }
    estatico(req, res, next);
  };
}

app.use('/storage/imgs', servirArchivosSubidos('imgs'));
app.use('/storage/videos', servirArchivosSubidos('videos'));

app.use('/', routerApi);

app.use((req, res) => {
  res.status(404).json({ error: 'Recurso no encontrado' });
});

// Manejador global de errores (T-14): mensajes genéricos al cliente y
// detalle solo en el log del servidor.
app.use((err, req, res, next) => {
  const status = err.statusCode || err.status || 500;

  if (status >= 500) {
    logger.error('error_no_controlado', { ...logger.contexto(req), mensaje: err.message, pila: err.stack });
  }
  if (res.headersSent) return next(err);

  let mensaje = 'Error interno del servidor';
  if (status < 500) {
    mensaje = err.expose && err.message ? err.message : 'Solicitud inválida';
    if (err.type === 'entity.too.large') mensaje = 'La solicitud es demasiado grande';
    if (err.type === 'entity.parse.failed') mensaje = 'El cuerpo de la solicitud no es JSON válido';
  }

  res.status(status).json({ error: mensaje });
});

// Validación de configuración (T-02): el servidor no arranca con secretos débiles.
function validarConfiguracion(env = process.env) {
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET no está configurada');
  }
  if (Buffer.byteLength(env.JWT_SECRET, 'utf8') < MIN_LONGITUD_SECRETO) {
    throw new Error(`JWT_SECRET debe tener al menos ${MIN_LONGITUD_SECRETO} caracteres`);
  }
  if (!env.MONGO_URI) {
    throw new Error('MONGO_URI no está configurada');
  }
}

async function startServer() {
  validarConfiguracion();

  await connectToMongo();
  console.log('Conectado a MongoDB');

  return app.listen(port, () => {
    console.log(`SakuraVoid corriendo en el puerto ${port}`);
  });
}

if (require.main === module) {
  startServer().catch(err => {
    console.error('No se pudo iniciar SakuraVoid:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { app, startServer, validarConfiguracion };
