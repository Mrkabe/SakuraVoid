// Límites de peticiones (T-01, T-17, T-18, T-19).
// Los valores se pueden ajustar con variables de entorno.

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const logger = require('../libs/logger');

const num = (nombre, defecto) => Number(process.env[nombre]) || defecto;

function crearLimite({ nombre, ventanaMin, maximo, ...opciones }) {
  return rateLimit({
    windowMs: ventanaMin * 60 * 1000,
    limit: maximo,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next, opts) => {
      logger.aviso('limite_de_peticiones', { ...logger.contexto(req), limite: nombre });
      res.status(opts.statusCode).json({ error: 'Demasiadas solicitudes. Intenta de nuevo más tarde.' });
    },
    ...opciones
  });
}

// Límite general para toda la API.
const limiteGeneral = crearLimite({
  nombre: 'general',
  ventanaMin: 15,
  maximo: num('RATE_LIMIT_GENERAL', 600)
});

// Inicio de sesión: cuenta solo los intentos fallidos, por IP y por correo,
// para frenar la fuerza bruta contra una cuenta concreta.
const limiteLogin = crearLimite({
  nombre: 'login',
  ventanaMin: 15,
  maximo: num('RATE_LIMIT_LOGIN', 10),
  skipSuccessfulRequests: true,
  keyGenerator: req => {
    const correo = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${ipKeyGenerator(req.ip)}|${correo}`;
  }
});

// Registro de cuentas nuevas por IP.
const limiteRegistro = crearLimite({
  nombre: 'registro',
  ventanaMin: 60,
  maximo: num('RATE_LIMIT_REGISTRO', 10)
});

// Subidas de imágenes y videos por usuario autenticado (o IP).
const limiteSubidas = crearLimite({
  nombre: 'subidas',
  ventanaMin: 60,
  maximo: num('RATE_LIMIT_SUBIDAS', 30),
  keyGenerator: req => (req.user?._id ? `usuario:${req.user._id}` : ipKeyGenerator(req.ip))
});

module.exports = { limiteGeneral, limiteLogin, limiteRegistro, limiteSubidas };
