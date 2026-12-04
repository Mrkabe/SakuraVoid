require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });

const express = require('express');
const path = require('path');
const connectToMongo = require('./database/connection');
const routerApi = require('./routes/api');

const app = express();
const port = Number(process.env.PORT) || 3000;
const frontendRoot = path.resolve(__dirname, '../FRONTEND');
const storageRoot = path.resolve(__dirname, 'libs/storage');

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

app.use(express.static(frontendRoot));
app.use('/storage/imgs', express.static(path.join(storageRoot, 'imgs')));
app.use('/storage/videos', express.static(path.join(storageRoot, 'videos')));

app.use('/', routerApi);

app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);

  res.status(err.statusCode || 500).json({
    error: 'Error interno del servidor'
  });
});

async function startServer() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET no está configurada');
  }

  await connectToMongo();
  console.log('Conectado a MongoDB Atlas');

  return app.listen(port, () => {
    console.log(`SakuraVoid corriendo en el puerto ${port}`);
  });
}

if (require.main === module) {
  startServer().catch(err => {
    console.error('No se pudo iniciar SakuraVoid:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { app, startServer };
