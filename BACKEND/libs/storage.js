// Subida y almacenamiento de archivos (imágenes de portada y videos).
//
// Defensas contra T-06 (archivos peligrosos) y T-17 (agotamiento de disco):
//  1. Lista blanca de tipos: solo JPEG, PNG y WebP para imágenes, y MP4 y WebM
//     para videos. SVG no se acepta porque puede contener JavaScript.
//  2. El nombre del archivo lo genera el servidor (UUID + extensión del tipo
//     permitido). No se usa el nombre que envía el cliente.
//  3. Después de guardar el archivo se revisan sus primeros bytes ("magic bytes")
//     para confirmar que el contenido real coincide con el tipo declarado.
//  4. Si la petición termina con error (400, 403, 404, 500...), el archivo
//     subido se borra para que no se acumulen archivos huérfanos.

const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const storageRoot = path.resolve(__dirname, 'storage');

const TIPOS = {
  imgs: {
    'image/jpeg': { ext: '.jpg', firma: esJpeg },
    'image/png': { ext: '.png', firma: esPng },
    'image/webp': { ext: '.webp', firma: esWebp }
  },
  videos: {
    'video/mp4': { ext: '.mp4', firma: esMp4 },
    'video/webm': { ext: '.webm', firma: esWebm }
  }
};

const LIMITES = {
  imgs: 5 * 1024 * 1024, // 5 MB
  videos: 100 * 1024 * 1024 // 100 MB
};

// Extensiones que se pueden servir desde /storage (usado por server.js).
const EXTENSIONES_PERMITIDAS = {
  imgs: new Set(Object.values(TIPOS.imgs).map(t => t.ext)),
  videos: new Set(Object.values(TIPOS.videos).map(t => t.ext))
};

for (const dir of Object.keys(TIPOS)) {
  fs.mkdirSync(path.join(storageRoot, dir), { recursive: true });
}

// --- Firmas de archivo (magic bytes) -------------------------------------

function esJpeg(b) {
  return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

function esPng(b) {
  const firma = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return b.length >= 8 && firma.every((byte, i) => b[i] === byte);
}

function esWebp(b) {
  return b.length >= 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP';
}

function esMp4(b) {
  // ISO Base Media: [tamaño de 4 bytes]["ftyp"]
  return b.length >= 8 && b.toString('ascii', 4, 8) === 'ftyp';
}

function esWebm(b) {
  // EBML (Matroska / WebM)
  return b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
}

// --- Errores ---------------------------------------------------------------

function errorDeArchivo(mensaje) {
  const err = new Error(mensaje);
  err.statusCode = 400;
  err.expose = true;
  return err;
}

// --- Configuración de Multer ------------------------------------------------

function crearMulter(dir) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(storageRoot, dir)),
    filename: (req, file, cb) => {
      const tipo = TIPOS[dir][file.mimetype];
      cb(null, `${crypto.randomUUID()}${tipo.ext}`);
    }
  });

  const fileFilter = (req, file, cb) => {
    if (!Object.hasOwn(TIPOS[dir], file.mimetype)) {
      const permitidos = Object.keys(TIPOS[dir]).join(', ');
      return cb(errorDeArchivo(`Tipo de archivo no permitido. Usa: ${permitidos}`));
    }
    cb(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: LIMITES[dir], files: 1, fields: 10, fieldSize: 10 * 1024 }
  });
}

// Ruta segura de un archivo recién subido: se reconstruye a partir de la
// carpeta fija y del nombre generado por el servidor (solo el nombre base),
// y se confirma que queda dentro de la carpeta de almacenamiento.
function rutaSubida(file) {
  if (!file?.destination || !file?.filename) return null;
  const carpeta = path.resolve(file.destination);
  if (path.dirname(carpeta) !== storageRoot) return null;
  const ruta = path.join(carpeta, path.basename(file.filename));
  return ruta.startsWith(carpeta + path.sep) ? ruta : null;
}

function borrarArchivo(ruta) {
  if (!ruta || !ruta.startsWith(storageRoot + path.sep)) return;
  fs.unlink(ruta, err => {
    if (err && err.code !== 'ENOENT') console.error('No se pudo borrar el archivo subido:', err.code);
  });
}

// Revisa el contenido real del archivo recién guardado.
function verificarContenido(dir) {
  return async (req, res, next) => {
    if (!req.file) return next();

    try {
      const ruta = rutaSubida(req.file);
      if (!ruta) throw new Error('Ruta de archivo subido inválida');
      const handle = await fs.promises.open(ruta, 'r');
      const cabecera = Buffer.alloc(16);
      try {
        await handle.read(cabecera, 0, cabecera.length, 0);
      } finally {
        await handle.close();
      }

      const tipo = TIPOS[dir][req.file.mimetype];
      if (!tipo || !tipo.firma(cabecera)) {
        borrarArchivo(ruta);
        req.file = undefined;
        return next(errorDeArchivo('El contenido del archivo no corresponde a un tipo permitido'));
      }
      next();
    } catch (err) {
      borrarArchivo(rutaSubida(req.file));
      next(err);
    }
  };
}

// Si la respuesta final es un error, borra el archivo que se haya subido.
function limpiarSiFalla(req, res, next) {
  res.on('finish', () => {
    if (res.statusCode >= 400 && req.file) borrarArchivo(rutaSubida(req.file));
  });
  next();
}

// Convierte los errores de Multer en respuestas 400/413 claras.
function manejarErrorMulter(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const mensaje = err.code === 'LIMIT_FILE_SIZE'
      ? 'El archivo supera el tamaño máximo permitido'
      : 'La subida del archivo no es válida';
    const e = new Error(mensaje);
    e.statusCode = status;
    e.expose = true;
    return next(e);
  }

  // Errores al interpretar el cuerpo multipart (por ejemplo "Unexpected end of
  // form") son culpa de la petición, no del servidor: se responde 400.
  // Los errores del sistema de archivos (ENOSPC, EACCES...) siguen siendo 500.
  const esErrorDelSistema = typeof err.code === 'string' && /^E[A-Z]+$/.test(err.code);
  if (!err.statusCode && !esErrorDelSistema) {
    const e = new Error('El formulario enviado no es válido');
    e.statusCode = 400;
    e.expose = true;
    return next(e);
  }
  next(err);
}

// Mantiene la misma forma de uso que Multer: uploadImage.single('file').
function crearSubida(dir) {
  const instancia = crearMulter(dir);
  return {
    single: campo => [limpiarSiFalla, instancia.single(campo), manejarErrorMulter, verificarContenido(dir)]
  };
}

const uploadImage = crearSubida('imgs');
const uploadVideo = crearSubida('videos');

// Borra un archivo a partir de su URL pública (/storage/<dir>/<nombre>),
// verificando que quede dentro de la carpeta permitida.
async function eliminarArchivoPublico(url, dir) {
  if (!url || !TIPOS[dir]) return;

  let nombre;
  try {
    nombre = path.basename(new URL(url, 'http://localhost').pathname);
  } catch {
    return;
  }

  const carpeta = path.join(storageRoot, dir);
  const ruta = path.resolve(carpeta, decodeURIComponent(nombre));
  if (path.dirname(ruta) !== carpeta) return;

  try {
    await fs.promises.unlink(ruta);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

module.exports = {
  uploadImage,
  uploadVideo,
  eliminarArchivoPublico,
  storageRoot,
  EXTENSIONES_PERMITIDAS
};
