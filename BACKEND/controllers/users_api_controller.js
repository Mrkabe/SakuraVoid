const User = require('../models/user');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { hashPassword, verifyPassword } = require('../libs/password');

const SECRET = process.env.JWT_SECRET;

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email
});
//---------------------------------------
// Crear usuario
exports.registerUser = (req, res) => {
  const { name, email, password } = req.body;

  if (typeof name !== 'string' || !name.trim() ||
      typeof email !== 'string' || !email.trim() ||
      typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Faltan datos obligatorios' });
  }

  hashPassword(password)
    .then(hashedPassword => new User({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password: hashedPassword,
      favoritos: []
    }).save())
    .then(user => res.status(201).json({ user: publicUser(user) }))
    .catch(err => {
      console.error(err);
      if (err.code === 11000) {
        return res.status(409).json({ error: 'El correo ya está registrado' });
      }
      res.status(500).json({ error: 'Error al crear usuario' });
    });
};

// Obtener todos los usuarios
exports.getAllUsers = (req, res) => {
  User.find()
    .select('-password')
    .populate('favoritos', 'title')
    .then(users => res.json(users))
    .catch(err => res.status(500).json({ error: 'Error al obtener usuarios' }));
}

// Obtener un usuario por ID con favoritos
exports.getUserById = (req, res) => {
  const id = req.params.id;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ error: 'ID de usuario inválido' });
  }

  User.findById(id)
    .select('-password')
    .populate({
      path: 'favoritos',
      populate: {
        path: 'uploadedBy',
        select: 'name'
      }
    })
      .populate('siguiendo', 'name') // ✅ AÑADE ESTO
      .populate('followers', 'name')

    .then(user => {
      if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
      res.json(user);
    })
    .catch(err => res.status(500).json({ error: 'Error al buscar usuario' }));
}

// Eliminar usuario
exports.deleteUser = async (req, res) => {
  try {
    const userId = req.user._id;
    await User.findByIdAndDelete(userId);
    res.status(200).json({ message: "Cuenta eliminada correctamente" });
  } catch (err) {
    console.error("❌ Error al eliminar cuenta:", err);
    res.status(500).json({ error: "Error al eliminar cuenta" });
  }
};



exports.login = async (req, res) => {
  const { email, password } = req.body;

  try {
    if (typeof email !== 'string' || typeof password !== 'string' || !SECRET) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user || !(await verifyPassword(password, user.password))) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const token = jwt.sign({ id: user._id }, SECRET, { expiresIn: '1h' });

    res.json({ token, user: { id: user._id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: 'Error al iniciar sesión' });
  }
};

exports.toggleFavorite = async (req, res) => {
  const userId = req.user._id;
  const { animeId } = req.body;

  try {
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    const index = user.favoritos.indexOf(animeId);

    if (index > -1) {
      user.favoritos.splice(index, 1); // Quitar de favoritos
    } else {
      user.favoritos.push(animeId); // Agregar a favoritos
    }

    await user.save();
    res.status(200).json({
      message: 'Favoritos actualizados',
      favoritos: user.favoritos
    });
  } catch (err) {
    res.status(500).json({ error: 'Error al modificar favoritos' });
  }
};

exports.toggleFollow = async (req, res) => {
  const userId = req.user._id;
  const { targetUserId } = req.body;

  if (userId.equals(targetUserId)) {
    return res.status(400).json({ error: "No puedes seguirte a ti mismo" });
  }

  try {
    const user = await User.findById(userId);
    const targetUser = await User.findById(targetUserId);

    if (!targetUser) {
      return res.status(404).json({ error: "Usuario a seguir no encontrado" });
    }

    // Asegurar arrays inicializados
    user.siguiendo ||= [];
    targetUser.followers ||= [];

    let following = false;

    const indexInFollowing = user.siguiendo.indexOf(targetUserId);
    const indexInFollowers = targetUser.followers.indexOf(userId);

    if (indexInFollowing > -1) {
      user.siguiendo.splice(indexInFollowing, 1);
      if (indexInFollowers > -1) {
        targetUser.followers.splice(indexInFollowers, 1);
      }
    } else {
      user.siguiendo.push(targetUserId);
      targetUser.followers.push(userId);
      following = true;
    }

    await user.save();
    await targetUser.save();

    res.status(200).json({
      message: "Relación actualizada",
      following
    });
  } catch (err) {
    console.error("❌ toggleFollow error:", err);
    res.status(500).json({ error: 'Error al seguir/dejar de seguir usuario' });
  }
};


exports.updateProfile = async (req, res) => {
  const userId = req.user._id;
  const { name, email, password } = req.body;

  try {
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: "Usuario no encontrado" });

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'El nombre no puede estar vacío' });
      }
      user.name = name.trim();
    }

    if (email !== undefined) {
      if (typeof email !== 'string' || !email.trim()) {
        return res.status(400).json({ error: 'El correo no puede estar vacío' });
      }
      user.email = email.trim().toLowerCase();
    }

    if (password !== undefined) {
      if (typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
      }
      user.password = await hashPassword(password);
    }

    await user.save();

    res.status(200).json({ message: "Perfil actualizado", user: publicUser(user) });
  } catch (err) {
    console.error("Error al actualizar perfil:", err);
    res.status(500).json({ error: "Error al actualizar perfil" });
  }
};


