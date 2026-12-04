// Prepara datos para el análisis dinámico (DAST) en el pipeline:
// crea un usuario de prueba, inicia sesión, sube un anime con portada y un
// episodio, y deja el token y los IDs en $GITHUB_ENV para los pasos de ZAP.
//
// Solo se usa contra la instancia temporal del pipeline (MongoDB desechable).

const fs = require('node:fs');
const crypto = require('node:crypto');

const BASE = process.env.DAST_URL || 'http://localhost:3000';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]);

async function pedir(ruta, opciones = {}) {
  const res = await fetch(`${BASE}${ruta}`, opciones);
  const cuerpo = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${opciones.method || 'GET'} ${ruta} -> ${res.status} ${JSON.stringify(cuerpo)}`);
  return cuerpo;
}

async function main() {
  const password = crypto.randomBytes(18).toString('base64url');
  const email = `dast-${Date.now()}@example.com`;
  const json = { 'Content-Type': 'application/json' };

  await pedir('/users', { method: 'POST', headers: json, body: JSON.stringify({ name: 'Usuario DAST', email, password }) });
  const { token, user } = await pedir('/users/login', { method: 'POST', headers: json, body: JSON.stringify({ email, password }) });
  const auth = { Authorization: `Bearer ${token}` };

  const formAnime = new FormData();
  formAnime.append('title', 'Anime DAST');
  formAnime.append('description', 'Creado por el pipeline para el análisis dinámico');
  formAnime.append('file', new Blob([PNG], { type: 'image/png' }), 'portada.png');
  const anime = await pedir('/animes', { method: 'POST', headers: auth, body: formAnime });

  const formEpisodio = new FormData();
  formEpisodio.append('title', 'Episodio DAST');
  formEpisodio.append('number', '1');
  formEpisodio.append('anime', anime._id);
  formEpisodio.append('file', new Blob([MP4], { type: 'video/mp4' }), 'episodio.mp4');
  const { episode } = await pedir('/episodes', { method: 'POST', headers: auth, body: formEpisodio });

  const salida = process.env.GITHUB_ENV;
  const lineas = [
    `DAST_TOKEN=${token}`,
    `DAST_USUARIO_ID=${user.id}`,
    `DAST_ANIME_ID=${anime._id}`,
    `DAST_EPISODIO_ID=${episode._id}`
  ];
  if (salida) fs.appendFileSync(salida, `${lineas.join('\n')}\n`);
  // El token se enmascara en los logs de GitHub Actions.
  console.log(`::add-mask::${token}`);
  console.log(`Datos de prueba listos: usuario ${user.id}, anime ${anime._id}, episodio ${episode._id}`);
}

main().catch(err => {
  console.error('No se pudieron preparar los datos de DAST:', err.message);
  process.exit(1);
});
