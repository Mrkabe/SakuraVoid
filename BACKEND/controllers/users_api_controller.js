const mongoose = require('mongoose');
const User = require('../models/user');
const Anime = require('../models/anime');
const Episode = require('../models/episode');
const { hashPassword, verifyPassword } = require('../libs/password');
const { firmarToken } = require('../middlewares/auth');
const { eliminarArchivoPublico } = require('../libs/storage');
const logger = require('../libs/logger');

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const MAX_NOMBRE = 60;
const MAX_BUSQUEDA = 50;
const LIMITE_LISTADO = 20;

const isValidObjectId = id => typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);

// Solo los datos que el propio usuario puede ver de sí mismo.
const publicUser = user => ({
  id: user._id,
  name: user.name,
  email: user.email
});

const esCadena = v => typeof v === 'string';
const passwordValida = p => esCadena(p) && p.length >= MIN_PASSWORD && p.length <= MAX_PASSWORD;
const nombreValido = n => esCadena(n) && n.trim().length > 0 && n.trim().length <= MAX_NOMBRE;

function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------
exports.registerUser = async (req, res) => {
  const { name, email, password } = req.body ?? {};

  if (!nombreValido(name) || !esCadena(email) || !email.trim()) {
    return res.status(400).json({ error: 'Faltan datos obligatorios' });
  }
  if (!passwordValida(password)) {
    return res.status(400).json({ error: `La contraseña debe tener entre ${MIN_PASSWORD} y ${MAX_PASSWORD} caracteres` });
  }

  try {
    const user = await new User({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password: await hashPassword(password),
      favoritos: []
    }).save();

    logger.info('usuario_registrado', { ...logger.contexto(req), usuario: String(user._id) });
    res.status(201).json({ user: publicUser(user) });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'El correo ya está registrado' });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: 'Datos de registro inválidos' });
    }
    logger.error('error_registro', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al crear usuario' });
  }
};

// ---------------------------------------------------------------------------
// Búsqueda de usuarios (requiere sesión). Solo devuelve id y nombre (T-04, T-13).
// ---------------------------------------------------------------------------
exports.getAllUsers = async (req, res) => {
  const q = esCadena(req.query.q) ? req.query.q.trim().slice(0, MAX_BUSQUEDA) : '';
  // Caracteres de control (como el byte nulo) no son válidos en un nombre y
  // MongoDB los rechaza en expresiones regulares (hallazgo del DAST en CI).
  if (/[\u0000-\u001f\u007f]/.test(q)) {
    return res.status(400).json({ error: 'La búsqueda contiene caracteres no válidos' });
  }
  // La búsqueda se escapa y se limita a 50 caracteres, así que no admite expresiones regulares del usuario.
  // nosemgrep
  const filtro = q ? { name: new RegExp(escaparRegex(q), 'i') } : {};

  try {
    const users = await User.find(filtro)
      .select('_id name')
      .limit(LIMITE_LISTADO)
      .lean();
    res.json(users);
  } catch (err) {
    logger.error('error_listar_usuarios', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
};

// ---------------------------------------------------------------------------
// Perfil. El correo solo se devuelve al dueño de la cuenta (T-13).
// ---------------------------------------------------------------------------
exports.getUserById = async (req, res) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: 'ID de usuario inválido' });
  }

  const esPropio = req.user && String(req.user._id) === id;

  try {
    const user = await User.findById(id)
      .select(esPropio ? '-password -passwordChangedAt' : '_id name favoritos siguiendo followers joined_at')
      .populate({
        path: 'favoritos',
        select: 'title description imgUrl uploadedBy',
        populate: { path: 'uploadedBy', select: 'name' }
      })
      .populate('siguiendo', 'name')
      .populate('followers', 'name')
      .lean();

    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json(user);
  } catch (err) {
    logger.error('error_buscar_usuario', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al buscar usuario' });
  }
};

// ---------------------------------------------------------------------------
// Inicio de sesión
// ---------------------------------------------------------------------------
exports.login = async (req, res) => {
  const { email, password } = req.body ?? {};

  if (!esCadena(email) || !esCadena(password) || password.length > MAX_PASSWORD) {
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }

  const correo = email.trim().toLowerCase();

  try {
    const user = await User.findOne({ email: correo });
    if (!user || !(await verifyPassword(password, user.password))) {
      // Registro del intento fallido, sin la contraseña (T-12).
      logger.aviso('login_fallido', { ...logger.contexto(req), correo });
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    logger.info('login_exitoso', { ...logger.contexto(req), usuario: String(user._id) });
    res.json({ token: firmarToken(user), user: publicUser(user) });
  } catch (err) {
    logger.error('error_login', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al iniciar sesión' });
  }
};

// ---------------------------------------------------------------------------
// Favoritos
// ---------------------------------------------------------------------------
exports.toggleFavorite = async (req, res) => {
  const { animeId } = req.body ?? {};
  if (!isValidObjectId(animeId)) {
    return res.status(400).json({ error: 'ID de anime inválido' });
  }

  try {
    if (!(await Anime.exists({ _id: animeId }))) {
      return res.status(404).json({ error: 'Anime no encontrado' });
    }

    const user = req.user;
    const index = user.favoritos.findIndex(f => f.equals(animeId));
    if (index > -1) user.favoritos.splice(index, 1);
    else user.favoritos.push(animeId);

    await user.save();
    res.status(200).json({ message: 'Favoritos actualizados', favoritos: user.favoritos });
  } catch (err) {
    logger.error('error_favoritos', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al modificar favoritos' });
  }
};

// ---------------------------------------------------------------------------
// Seguir / dejar de seguir
// ---------------------------------------------------------------------------
exports.toggleFollow = async (req, res) => {
  const { targetUserId } = req.body ?? {};
  if (!isValidObjectId(targetUserId)) {
    return res.status(400).json({ error: 'ID de usuario inválido' });
  }

  const user = req.user;
  if (user._id.equals(targetUserId)) {
    return res.status(400).json({ error: 'No puedes seguirte a ti mismo' });
  }

  try {
    const targetUser = await User.findById(targetUserId);
    if (!targetUser) return res.status(404).json({ error: 'Usuario a seguir no encontrado' });

    const yaLoSigue = user.siguiendo.some(id => id.equals(targetUserId));

    if (yaLoSigue) {
      await User.updateOne({ _id: user._id }, { $pull: { siguiendo: targetUser._id } });
      await User.updateOne({ _id: targetUser._id }, { $pull: { followers: user._id } });
    } else {
      await User.updateOne({ _id: user._id }, { $addToSet: { siguiendo: targetUser._id } });
      await User.updateOne({ _id: targetUser._id }, { $addToSet: { followers: user._id } });
    }

    res.status(200).json({ message: 'Relación actualizada', following: !yaLoSigue });
  } catch (err) {
    logger.error('error_seguir', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al seguir/dejar de seguir usuario' });
  }
};

// ---------------------------------------------------------------------------
// Actualizar perfil. Cambiar correo o contraseña exige la contraseña actual (T-20).
// ---------------------------------------------------------------------------
exports.updateProfile = async (req, res) => {
  const { name, email, password, currentPassword } = req.body ?? {};
  const user = req.user;

  if (name !== undefined && !nombreValido(name)) {
    return res.status(400).json({ error: `El nombre debe tener entre 1 y ${MAX_NOMBRE} caracteres` });
  }
  if (email !== undefined && (!esCadena(email) || !email.trim())) {
    return res.status(400).json({ error: 'El correo no puede estar vacío' });
  }
  if (password !== undefined && !passwordValida(password)) {
    return res.status(400).json({ error: `La contraseña debe tener entre ${MIN_PASSWORD} y ${MAX_PASSWORD} caracteres` });
  }

  const nuevoCorreo = email !== undefined ? email.trim().toLowerCase() : undefined;
  const cambiaCorreo = nuevoCorreo !== undefined && nuevoCorreo !== user.email;
  const cambiaPassword = password !== undefined;

  try {
    if (cambiaCorreo || cambiaPassword) {
      if (!esCadena(currentPassword) || !(await verifyPassword(currentPassword, user.password))) {
        logger.aviso('cambio_perfil_rechazado', { ...logger.contexto(req), motivo: 'contraseña actual incorrecta' });
        return res.status(403).json({ error: 'La contraseña actual es incorrecta' });
      }
    }

    if (name !== undefined) user.name = name.trim();
    if (cambiaCorreo) user.email = nuevoCorreo;
    if (cambiaPassword) {
      user.password = await hashPassword(password);
      user.passwordChangedAt = new Date();
    }

    await user.save();

    logger.info('perfil_actualizado', {
      ...logger.contexto(req),
      cambioCorreo: cambiaCorreo,
      cambioPassword: cambiaPassword
    });

    const respuesta = { message: 'Perfil actualizado', user: publicUser(user) };
    // Los tokens anteriores quedan invalidados; se entrega uno nuevo para esta sesión.
    if (cambiaPassword) respuesta.token = firmarToken(user);

    res.status(200).json(respuesta);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'El correo ya está registrado' });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: 'Datos del perfil inválidos' });
    }
    logger.error('error_actualizar_perfil', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al actualizar perfil' });
  }
};

// ---------------------------------------------------------------------------
// Eliminar cuenta, con borrado en cascada de su contenido (RF-15, T-16).
// ---------------------------------------------------------------------------
exports.deleteUser = async (req, res) => {
  const userId = req.user._id;

  try {
    const animes = await Anime.find({ uploadedBy: userId }).select('_id imgUrl').lean();
    const animeIds = animes.map(a => a._id);
    const episodios = await Episode.find({ anime: mongoose.trusted({ $in: animeIds }) }).select('videoUrl').lean();

    await Episode.deleteMany({ anime: mongoose.trusted({ $in: animeIds }) });
    await Anime.deleteMany({ _id: mongoose.trusted({ $in: animeIds }) });
    await User.updateMany({}, {
      $pull: { favoritos: { $in: animeIds }, siguiendo: userId, followers: userId }
    });
    await User.deleteOne({ _id: userId });

    await Promise.allSettled([
      ...animes.map(a => eliminarArchivoPublico(a.imgUrl, 'imgs')),
      ...episodios.map(e => eliminarArchivoPublico(e.videoUrl, 'videos'))
    ]);

    logger.info('cuenta_eliminada', { ...logger.contexto(req), animes: animeIds.length, episodios: episodios.length });
    res.status(200).json({ message: 'Cuenta eliminada correctamente' });
  } catch (err) {
    logger.error('error_eliminar_cuenta', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al eliminar cuenta' });
  }
};
