const express = require('express');
const routerUsers = express.Router();
const usersController = require('../controllers/users_api_controller');
const { requireAuth, optionalAuth } = require('../middlewares/auth');
const { limiteLogin, limiteRegistro } = require('../middlewares/rateLimit');

// Públicas, con límite de peticiones (T-01, T-19)
routerUsers.post('/', limiteRegistro, usersController.registerUser);
routerUsers.post('/login', limiteLogin, usersController.login);

// Búsqueda de usuarios: requiere sesión y solo devuelve id y nombre (T-04, T-13)
routerUsers.get('/', requireAuth, usersController.getAllUsers);

// Perfil público; el dueño de la cuenta además ve su correo
routerUsers.get('/:id', optionalAuth, usersController.getUserById);

// Requieren sesión
routerUsers.delete('/delete', requireAuth, usersController.deleteUser);
routerUsers.patch('/favoritos', requireAuth, usersController.toggleFavorite);
routerUsers.patch('/follow', requireAuth, usersController.toggleFollow);
routerUsers.put('/update', requireAuth, usersController.updateProfile);

module.exports = routerUsers;
