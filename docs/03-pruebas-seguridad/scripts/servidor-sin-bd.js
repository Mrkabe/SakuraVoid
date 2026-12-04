// Levanta SakuraVoid SIN base de datos, solo para análisis dinámico (DAST)
// de la parte que no depende de MongoDB: páginas, archivos estáticos,
// cabeceras HTTP, manejo de errores y autenticación.
//
// Uso (desde la raíz del repositorio):
//   cd BACKEND && npm install && cd ..
//   node docs/03-pruebas-seguridad/scripts/servidor-sin-bd.js
//
// Las rutas que consultan MongoDB responden con error 500 de inmediato
// (bufferCommands = false). El análisis completo con base de datos corre
// en el pipeline de CI con un contenedor de MongoDB (ver docs/05-pipeline).

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas-'.padEnd(64, 'x');

const path = require('node:path');
const backend = path.resolve(__dirname, '../../../BACKEND');
const mongoose = require(require.resolve('mongoose', { paths: [backend] }));
mongoose.set('bufferCommands', false);

const { app } = require(path.join(backend, 'server.js'));
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`SakuraVoid (sin base de datos) escuchando en http://localhost:${port}`);
});
