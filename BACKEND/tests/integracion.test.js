// Pruebas de integración con una base de datos MongoDB real.
//
// Verifican los controles que dependen de datos: propietario de los recursos
// (T-08), exposición de correos (T-13), cambio de contraseña e invalidación de
// tokens (T-20), borrado en cascada (T-16) e inyección NoSQL (T-07).
//
// Se ejecutan solo si existe la variable MONGO_URI_PRUEBAS. En el pipeline de
// CI se usa un contenedor de MongoDB desechable. NUNCA apuntes esta variable
// a la base de datos real: las pruebas borran todas las colecciones.

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas-'.padEnd(64, 'x');
process.env.NODE_ENV ||= 'test';
process.env.RATE_LIMIT_REGISTRO ||= '1000';
process.env.RATE_LIMIT_LOGIN ||= '1000';

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

const URI = process.env.MONGO_URI_PRUEBAS;

describe('Integración con MongoDB', { skip: URI ? false : 'MONGO_URI_PRUEBAS no está definida' }, () => {
  let mongoose;
  let app;
  const storageDir = path.resolve(__dirname, '../libs/storage');

  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]);

  const usuarios = {};

  async function crearUsuario(alias) {
    const datos = {
      name: `Usuario ${alias}`,
      email: `${alias}@example.com`,
      password: `Contrasena-${alias}-123`
    };
    const registro = await request(app).post('/users').send(datos);
    assert.equal(registro.status, 201, JSON.stringify(registro.body));

    const login = await request(app).post('/users/login').send({ email: datos.email, password: datos.password });
    assert.equal(login.status, 200);

    usuarios[alias] = { ...datos, id: login.body.user.id, token: login.body.token };
    return usuarios[alias];
  }

  const auth = alias => ({ Authorization: `Bearer ${usuarios[alias].token}` });

  async function crearAnime(alias, title = 'Anime de prueba') {
    const res = await request(app)
      .post('/animes')
      .set(auth(alias))
      .field('title', title)
      .field('description', 'Descripción')
      .attach('file', PNG, { filename: 'portada.png', contentType: 'image/png' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  }

  const rutaDe = url => path.join(storageDir, url.split('/storage/')[1]);

  before(async () => {
    mongoose = require('mongoose');
    ({ app } = require('../server'));
    await mongoose.connect(URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map(m => m.init()));

    await crearUsuario('ana');
    await crearUsuario('beto');
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  // ---------------------------------------------------------------------
  test('T-08: un usuario no puede editar ni borrar el anime de otro', async () => {
    const anime = await crearAnime('ana');

    const editar = await request(app).put(`/animes/${anime._id}`).set(auth('beto')).field('title', 'Hackeado');
    assert.equal(editar.status, 403);

    const borrar = await request(app).delete(`/animes/${anime._id}`).set(auth('beto'));
    assert.equal(borrar.status, 403);

    const sigue = await request(app).get(`/animes/${anime._id}`);
    assert.equal(sigue.body.title, 'Anime de prueba');
  });

  test('T-08 / T-17: subir un episodio a un anime ajeno responde 403 y no deja el video en disco', async () => {
    const anime = await crearAnime('ana');
    const antes = new Set(fs.readdirSync(path.join(storageDir, 'videos')));

    const res = await request(app)
      .post('/episodes')
      .set(auth('beto'))
      .field('title', 'Episodio intruso')
      .field('number', '1')
      .field('anime', anime._id)
      .attach('file', MP4, { filename: 'ep.mp4', contentType: 'video/mp4' });

    assert.equal(res.status, 403);
    await new Promise(r => setTimeout(r, 200));
    const nuevos = fs.readdirSync(path.join(storageDir, 'videos')).filter(f => !antes.has(f));
    assert.deepEqual(nuevos, [], 'Quedó un video huérfano en disco');
  });

  test('El propietario sí puede subir, editar y borrar sus episodios', async () => {
    const anime = await crearAnime('ana');

    const subir = await request(app)
      .post('/episodes')
      .set(auth('ana'))
      .field('title', 'Capítulo 1')
      .field('number', '1')
      .field('anime', anime._id)
      .attach('file', MP4, { filename: 'ep.mp4', contentType: 'video/mp4' });
    assert.equal(subir.status, 201, JSON.stringify(subir.body));
    const episodio = subir.body.episode;
    assert.match(episodio.videoUrl, /^\/storage\/videos\/[0-9a-f-]{36}\.mp4$/);
    assert.ok(fs.existsSync(rutaDe(episodio.videoUrl)));

    const editar = await request(app).put(`/episodes/${episodio._id}`).set(auth('ana')).field('number', '2');
    assert.equal(editar.status, 200);
    assert.equal(editar.body.episode.number, 2);

    const borrar = await request(app).delete(`/episodes/${episodio._id}`).set(auth('ana'));
    assert.equal(borrar.status, 200);
    assert.equal(fs.existsSync(rutaDe(episodio.videoUrl)), false, 'El video no se borró del disco');
  });

  test('T-09: un número de episodio inválido responde 400', async () => {
    const anime = await crearAnime('ana');
    const res = await request(app)
      .post('/episodes')
      .set(auth('ana'))
      .field('title', 'Capítulo')
      .field('number', '-5')
      .field('anime', anime._id)
      .attach('file', MP4, { filename: 'ep.mp4', contentType: 'video/mp4' });
    assert.equal(res.status, 400);
  });

  // ---------------------------------------------------------------------
  test('T-13: las respuestas públicas no incluyen correos', async () => {
    await crearAnime('ana', 'Anime público');

    const animes = await request(app).get('/animes');
    assert.equal(animes.status, 200);
    assert.doesNotMatch(JSON.stringify(animes.body), /@example\.com/);

    const perfilAjeno = await request(app).get(`/users/${usuarios.ana.id}`).set(auth('beto'));
    assert.equal(perfilAjeno.status, 200);
    assert.equal(perfilAjeno.body.email, undefined);
    assert.equal(perfilAjeno.body.password, undefined);

    const perfilAnonimo = await request(app).get(`/users/${usuarios.ana.id}`);
    assert.equal(perfilAnonimo.body.email, undefined);

    const perfilPropio = await request(app).get(`/users/${usuarios.ana.id}`).set(auth('ana'));
    assert.equal(perfilPropio.body.email, usuarios.ana.email);
    assert.equal(perfilPropio.body.password, undefined);

    const busqueda = await request(app).get('/users?q=Usuario').set(auth('beto'));
    assert.equal(busqueda.status, 200);
    for (const u of busqueda.body) assert.deepEqual(Object.keys(u).sort(), ['_id', 'name']);
  });

  test('T-07: la búsqueda de usuarios no acepta expresiones regulares ni operadores', async () => {
    const regex = await request(app).get('/users?q=.*').set(auth('beto'));
    assert.equal(regex.status, 200);
    assert.equal(regex.body.length, 0, 'El texto .* se interpretó como expresión regular');

    const nulo = await request(app).get('/users?q=%00').set(auth('beto'));
    assert.equal(nulo.status, 400, 'Un byte nulo en la búsqueda provocó un error del servidor');

    const operador = await request(app).post('/users/login').send({ email: usuarios.ana.email, password: { $ne: null } });
    assert.equal(operador.status, 401);
  });

  // ---------------------------------------------------------------------
  test('T-20: cambiar la contraseña exige la actual e invalida los tokens anteriores', async () => {
    const carla = await crearUsuario('carla');
    const tokenViejo = carla.token;

    const sinActual = await request(app)
      .put('/users/update')
      .set(auth('carla'))
      .send({ password: 'NuevaContrasena-123' });
    assert.equal(sinActual.status, 403);

    const conActualIncorrecta = await request(app)
      .put('/users/update')
      .set(auth('carla'))
      .send({ password: 'NuevaContrasena-123', currentPassword: 'incorrecta' });
    assert.equal(conActualIncorrecta.status, 403);

    // Esperar a que cambie el segundo para que el token nuevo tenga otra fecha de emisión.
    await new Promise(r => setTimeout(r, 1100));

    const cambio = await request(app)
      .put('/users/update')
      .set(auth('carla'))
      .send({ password: 'NuevaContrasena-123', currentPassword: carla.password });
    assert.equal(cambio.status, 200);
    assert.ok(cambio.body.token, 'No se entregó un token nuevo');

    await new Promise(r => setTimeout(r, 1100));

    const conViejo = await request(app).get('/users?q=x').set('Authorization', `Bearer ${tokenViejo}`);
    assert.equal(conViejo.status, 401, 'El token anterior sigue funcionando');

    const conNuevo = await request(app).get('/users?q=x').set('Authorization', `Bearer ${cambio.body.token}`);
    assert.equal(conNuevo.status, 200);
  });

  test('RF-14: cambiar el correo por uno existente responde 409', async () => {
    const res = await request(app)
      .put('/users/update')
      .set(auth('beto'))
      .send({ email: usuarios.ana.email, currentPassword: usuarios.beto.password });
    assert.equal(res.status, 409);
  });

  // ---------------------------------------------------------------------
  test('Favoritos: valida el ID y que el anime exista', async () => {
    const invalido = await request(app).patch('/users/favoritos').set(auth('beto')).send({ animeId: { $ne: null } });
    assert.equal(invalido.status, 400);

    const inexistente = await request(app).patch('/users/favoritos').set(auth('beto')).send({ animeId: '507f1f77bcf86cd799439011' });
    assert.equal(inexistente.status, 404);
  });

  test('T-16: eliminar la cuenta borra sus animes, archivos y referencias', async () => {
    const dani = await crearUsuario('dani');
    const anime = await crearAnime('dani', 'Anime de Dani');
    const portada = rutaDe(anime.imgUrl);
    assert.ok(fs.existsSync(portada));

    const fav = await request(app).patch('/users/favoritos').set(auth('beto')).send({ animeId: anime._id });
    assert.equal(fav.status, 200);
    const seguir = await request(app).patch('/users/follow').set(auth('beto')).send({ targetUserId: dani.id });
    assert.equal(seguir.status, 200);

    const borrar = await request(app).delete('/users/delete').set(auth('dani'));
    assert.equal(borrar.status, 200);

    assert.equal((await request(app).get(`/animes/${anime._id}`)).status, 404);
    assert.equal(fs.existsSync(portada), false, 'La portada quedó en disco');

    const beto = await request(app).get(`/users/${usuarios.beto.id}`).set(auth('beto'));
    assert.ok(!beto.body.favoritos.some(f => (f._id || f) === anime._id), 'El anime sigue en favoritos');
    assert.ok(!beto.body.siguiendo.some(s => (s._id || s) === dani.id), 'Sigue apareciendo en "siguiendo"');

    const tokenBorrado = await request(app).get('/users?q=x').set(auth('dani'));
    assert.equal(tokenBorrado.status, 401);
  });
});
