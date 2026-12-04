const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/user');

const ALGORITMO = 'HS256';
const DURACION_TOKEN = '1h';

function firmarToken(user) {
  return jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET, {
    algorithm: ALGORITMO,
    expiresIn: DURACION_TOKEN
  });
}

// Devuelve el usuario dueño de un token válido, o null.
async function usuarioDelToken(authHeader) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;

  let decoded;
  try {
    // Se fija el algoritmo permitido (T-02).
    decoded = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET, { algorithms: [ALGORITMO] });
  } catch {
    return null;
  }

  if (!mongoose.Types.ObjectId.isValid(decoded.id)) return null;

  const user = await User.findById(decoded.id);
  if (!user) return null;

  // Los tokens emitidos antes del último cambio de contraseña dejan de ser válidos (T-20).
  if (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
    return null;
  }

  return user;
}

async function requireAuth(req, res, next) {
  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ error: 'La autenticación no está configurada' });
  }

  try {
    const user = await usuarioDelToken(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'No autorizado' });

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// Igual que requireAuth, pero si no hay un token válido la petición sigue sin usuario.
// Se usa en rutas públicas que muestran más datos al dueño de la cuenta.
async function optionalAuth(req, res, next) {
  try {
    const user = await usuarioDelToken(req.headers.authorization);
    if (user) req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAuth, optionalAuth, firmarToken };
