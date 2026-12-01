// Pruebas de seguridad de SakuraVoid (node:test + supertest).
// Cada prueba describe el comportamiento SEGURO esperado. En la línea base
// (fase 4) varias fallan a propósito: cada falla confirma una amenaza del
// modelo (docs/02-modelado-amenazas). Después de las correcciones (fase 5)
// todas deben pasar y quedan como pruebas de regresión en el pipeline.
//
// No necesitan base de datos: Mongoose se configura para fallar de inmediato
// si alguna ruta intenta consultarla.

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas-'.padEnd(64, 'x');
process.env.NODE_ENV ||= 'test';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');

mongoose.set('bufferCommands', false);

const { app, validarConfiguracion } = require('../server');
const { uploadImage, uploadVideo } = require('../libs/storage');

const storageDir = path.resolve(__dirname, '../libs/storage');
const archivosCreados = [];

after(() => {
  for (const archivo of archivosCreados) fs.rmSync(archivo, { force: true });
});

// App mínima que monta el middleware de subida real de SakuraVoid.
// En la app real, la ruta es: requireAuth -> uploadImage/uploadVideo -> controlador.
// Cualquier usuario registrado pasa requireAuth, así que esto reproduce lo que
// puede hacer cualquier cuenta.
function appDeSubida(middleware) {
  const prueba = express();
  prueba.post('/subir', middleware.single('file'), (req, res) => {
    if (req.file) archivosCreados.push(req.file.path);
    res.status(201).json({ filename: req.file?.filename });
  });
  prueba.use((err, req, res, next) => res.status(400).json({ error: err.message }));
  return prueba;
}

// ---------------------------------------------------------------------------
// T-06 · Subida de archivos peligrosos
// ---------------------------------------------------------------------------

test('T-06: rechaza un archivo HTML declarado como imagen PNG', async () => {
  const res = await request(appDeSubida(uploadImage))
    .post('/subir')
    .attach('file', Buffer.from('<html><script>alert(document.domain)</script></html>'), {
      filename: 'portada.html',
      contentType: 'image/png'
    });

  assert.equal(res.status, 400, `Se aceptó el archivo y se guardó como ${res.body.filename}`);
});

test('T-06: rechaza imágenes SVG (pueden contener JavaScript)', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  const res = await request(appDeSubida(uploadImage))
    .post('/subir')
    .attach('file', Buffer.from(svg), { filename: 'portada.svg', contentType: 'image/svg+xml' });

  assert.equal(res.status, 400, `Se aceptó el SVG y se guardó como ${res.body.filename}`);
});

test('T-06: rechaza un archivo que no es video aunque se declare video/mp4', async () => {
  const res = await request(appDeSubida(uploadVideo))
    .post('/subir')
    .attach('file', Buffer.from('<html>no soy un video</html>'), {
      filename: 'episodio.html',
      contentType: 'video/mp4'
    });

  assert.equal(res.status, 400, `Se aceptó el archivo y se guardó como ${res.body.filename}`);
});

test('T-06: un archivo HTML en /storage no se entrega como text/html', async () => {
  // Simula un archivo que ya quedó guardado por una subida maliciosa.
  const nombre = `prueba-${Date.now()}-portada.html`;
  const ruta = path.join(storageDir, 'imgs', nombre);
  fs.writeFileSync(ruta, '<script>alert(document.domain)</script>');
  archivosCreados.push(ruta);

  const res = await request(app).get(`/storage/imgs/${nombre}`);

  const tipo = res.headers['content-type'] || '';
  const csp = res.headers['content-security-policy'] || '';
  const seguro = res.status === 404 || !tipo.includes('text/html') || csp.includes('sandbox');
  assert.ok(seguro, `Se entregó como "${tipo}" sin CSP sandbox: el script corre en el origen de la app`);
});

// ---------------------------------------------------------------------------
// T-21 · Cabeceras de seguridad
// ---------------------------------------------------------------------------

test('T-21: las páginas incluyen Content-Security-Policy', async () => {
  const res = await request(app).get('/login.html');
  assert.ok(res.headers['content-security-policy'], 'Falta la cabecera Content-Security-Policy');
});

test('T-21: las páginas no se pueden incrustar en iframes (clickjacking)', async () => {
  const res = await request(app).get('/login.html');
  const xfo = res.headers['x-frame-options'];
  const csp = res.headers['content-security-policy'] || '';
  assert.ok(xfo || csp.includes('frame-ancestors'), 'Falta X-Frame-Options o frame-ancestors');
});

test('T-21: las respuestas incluyen Permissions-Policy', async () => {
  const res = await request(app).get('/login.html');
  assert.match(res.headers['permissions-policy'] || '', /camera=\(\)/);
});

test('T-21: las respuestas incluyen X-Content-Type-Options: nosniff', async () => {
  const res = await request(app).get('/login.html');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('Control existente: no se revela la tecnología del servidor (X-Powered-By)', async () => {
  const res = await request(app).get('/login.html');
  assert.equal(res.headers['x-powered-by'], undefined);
});

// ---------------------------------------------------------------------------
// T-02 / T-08 · Autenticación (controles que ya existen)
// ---------------------------------------------------------------------------

test('Control existente: las rutas de escritura exigen token', async () => {
  const rutas = [
    ['post', '/animes'],
    ['put', '/animes/000000000000000000000000'],
    ['delete', '/animes/000000000000000000000000'],
    ['post', '/episodes'],
    ['delete', '/episodes/000000000000000000000000'],
    ['patch', '/users/favoritos'],
    ['put', '/users/update'],
    ['delete', '/users/delete']
  ];
  for (const [metodo, ruta] of rutas) {
    const res = await request(app)[metodo](ruta);
    assert.equal(res.status, 401, `${metodo.toUpperCase()} ${ruta} respondió ${res.status}`);
  }
});

test('Control existente: rechaza un JWT sin firma (alg: none)', async () => {
  const token = jwt.sign({ id: '000000000000000000000000' }, null, { algorithm: 'none' });
  const res = await request(app).post('/animes').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 401);
});

test('Control existente: rechaza un JWT firmado con otro secreto', async () => {
  const token = jwt.sign({ id: '000000000000000000000000' }, 'secreto-del-atacante');
  const res = await request(app).post('/animes').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 401);
});

test('Control existente: los cuerpos JSON mayores a 100 KB se rechazan', async () => {
  const res = await request(app)
    .post('/users/login')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ email: 'a@a.com', password: 'x'.repeat(200 * 1024) }));
  assert.equal(res.status, 413);
});

// ---------------------------------------------------------------------------
// Pruebas agregadas en la fase de correcciones (regresión)
// ---------------------------------------------------------------------------

const PNG_VALIDO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test('Subida: acepta un PNG real y lo guarda con un nombre generado por el servidor', async () => {
  const res = await request(appDeSubida(uploadImage))
    .post('/subir')
    .attach('file', PNG_VALIDO, { filename: '../../mi portada<script>.png', contentType: 'image/png' });

  assert.equal(res.status, 201);
  assert.match(res.body.filename, /^[0-9a-f-]{36}\.png$/, 'El nombre debe ser un UUID con extensión .png');
});

test('Subida: rechaza tipos fuera de la lista blanca (GIF)', async () => {
  const gif = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64');
  const res = await request(appDeSubida(uploadImage))
    .post('/subir')
    .attach('file', gif, { filename: 'animado.gif', contentType: 'image/gif' });

  assert.equal(res.status, 400);
});

test('T-17: si la petición falla, el archivo subido se borra del disco', async () => {
  const prueba = express();
  let rutaSubida;
  prueba.post('/subir', uploadImage.single('file'), (req, res) => {
    rutaSubida = req.file.path;
    res.status(403).json({ error: 'No es tu anime' });
  });

  const res = await request(prueba)
    .post('/subir')
    .attach('file', PNG_VALIDO, { filename: 'portada.png', contentType: 'image/png' });

  assert.equal(res.status, 403);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(fs.existsSync(rutaSubida), false, 'El archivo quedó huérfano en disco');
});

test('T-06: /storage sirve imágenes válidas con nosniff y CSP sandbox', async () => {
  const nombre = `prueba-${Date.now()}.png`;
  const ruta = path.join(storageDir, 'imgs', nombre);
  fs.writeFileSync(ruta, PNG_VALIDO);
  archivosCreados.push(ruta);

  const res = await request(app).get(`/storage/imgs/${nombre}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['content-security-policy'], /sandbox/);
});

test('T-21: la CSP no permite scripts en línea arbitrarios', async () => {
  const res = await request(app).get('/home.html');
  const csp = res.headers['content-security-policy'];
  const scriptSrc = csp.split(';').find(d => d.trim().startsWith('script-src '));
  assert.ok(scriptSrc, 'Falta script-src');
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'script-src incluye unsafe-inline');
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
});

test('T-01: el inicio de sesión se bloquea tras 10 intentos fallidos', async () => {
  const intento = () => request(app)
    .post('/users/login')
    .send({ email: 'victima-fuerza-bruta@example.com', password: 'incorrecta' });

  for (let i = 0; i < 10; i++) {
    const res = await intento();
    assert.notEqual(res.status, 429, `Se bloqueó demasiado pronto (intento ${i + 1})`);
  }
  const res = await intento();
  assert.equal(res.status, 429);
});

test('T-02: el servidor no arranca con un JWT_SECRET corto', () => {
  assert.throws(
    () => validarConfiguracion({ JWT_SECRET: 'secreto123', MONGO_URI: 'mongodb://localhost/x' }),
    /al menos 32/
  );
  assert.doesNotThrow(() => validarConfiguracion({ JWT_SECRET: 'x'.repeat(32), MONGO_URI: 'mongodb://localhost/x' }));
});

test('T-04/T-13: la lista de usuarios requiere sesión', async () => {
  const res = await request(app).get('/users');
  assert.equal(res.status, 401);
});

test('T-14: los errores de entrada responden con mensajes genéricos', async () => {
  const res = await request(app)
    .post('/users/login')
    .set('Content-Type', 'application/json')
    .send('{"email":');
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.doesNotMatch(JSON.stringify(res.body), /at |SyntaxError|stack/);
});

test('T-09: IDs inválidos se rechazan con 400 antes de consultar la base', async () => {
  const res = await request(app).get('/episodes/anime/no-es-un-id');
  assert.equal(res.status, 400);
});

test('DAST: un formulario multipart malformado responde 400, no 500', async () => {
  const limite = 'LimiteDePrueba';
  const res = await request(appDeSubida(uploadImage))
    .post('/subir')
    .set('Content-Type', `multipart/form-data; boundary=${limite}`)
    .send(`--${limite}\r\nContent-Disposition: form-data; name="title"\r\n\r\nincompleto`);
  assert.equal(res.status, 400);
});
