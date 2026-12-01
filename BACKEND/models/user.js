const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'El nombre es obligatorio'],
    trim: true,
    maxlength: [60, 'El nombre no puede superar 60 caracteres']
  },
  email: {
    type: String,
    required: [true, 'El correo es obligatorio'],
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: [254, 'El correo es demasiado largo'],
    match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Formato de correo no válido']
  },
  password: {
    type: String,
    required: [true, 'La contraseña es obligatoria'],
    minlength: [8, 'La contraseña debe tener al menos 8 caracteres']
  },
  favoritos: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'anime'
  }],
  siguiendo: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'user'
  }],
  followers: [{
  type: mongoose.Schema.Types.ObjectId,
  ref: 'user'
}], 
  
  joined_at: {
    type: Date,
    default: Date.now
  },
  // Fecha del último cambio de contraseña: los tokens anteriores dejan de ser válidos.
  passwordChangedAt: {
    type: Date
  }
});

const User = mongoose.model('user', userSchema);
module.exports = User;
