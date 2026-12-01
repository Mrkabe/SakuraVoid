// Content-Security-Policy (CSP) de SakuraVoid (T-03, T-05, T-21).
//
// Las páginas tienen bloques <script> en línea y algunos atributos onclick.
// En lugar de permitir cualquier script en línea ('unsafe-inline'), al iniciar
// el servidor se calcula el hash SHA-256 de cada script y manejador que existe
// en los archivos HTML. El navegador solo ejecuta los que coinciden con esos
// hashes, así que un script inyectado por un atacante (por ejemplo,
// <img onerror="...">) queda bloqueado.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const viewsDir = path.resolve(__dirname, '../../FRONTEND/views');

const sha256 = texto => `'sha256-${crypto.createHash('sha256').update(texto, 'utf8').digest('base64')}'`;

function decodificarEntidades(texto) {
  return texto
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function calcularHashesEnLinea(dir = viewsDir) {
  const scripts = new Set();
  const manejadores = new Set();

  for (const archivo of fs.readdirSync(dir).filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(dir, archivo), 'utf8');

    // <script> sin atributo src
    for (const m of html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      scripts.add(sha256(m[1]));
    }

    // Atributos de evento: onclick="...", onchange='...'
    for (const m of html.matchAll(/\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      manejadores.add(sha256(decodificarEntidades(m[1] ?? m[2])));
    }
  }

  return { scripts: [...scripts], manejadores: [...manejadores] };
}

function directivasCsp() {
  const { scripts, manejadores } = calcularHashesEnLinea();

  return {
    defaultSrc: ["'self'"],
    scriptSrc: [
      "'self'",
      'https://cdn.jsdelivr.net',
      "'wasm-unsafe-eval'", // la animación dotLottie usa WebAssembly
      ...scripts
    ],
    // 'unsafe-hashes' permite SOLO los manejadores onclick cuyos hashes están listados.
    scriptSrcAttr: manejadores.length ? ["'unsafe-hashes'", ...manejadores] : ["'none'"],
    // Las vistas usan muchos estilos en línea; el riesgo de CSS en línea es mucho menor.
    styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
    fontSrc: ["'self'", 'https://cdn.jsdelivr.net', 'data:'],
    // Imágenes de ejemplo de la página de inicio que se cargan desde otros sitios.
    imgSrc: [
      "'self'", 'data:', 'blob:',
      'https://blob.diariodelistmo.com',
      'https://ramenparados.com',
      'https://alfabetajuega.com',
      'https://media.gq.com.mx'
    ],
    mediaSrc: ["'self'", 'blob:'],
    connectSrc: ["'self'"],
    workerSrc: ["'self'", 'blob:'],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    upgradeInsecureRequests: null
  };
}

// CSP para los archivos subidos por usuarios: aunque alguien lograra guardar
// un HTML, el navegador lo abriría en un "sandbox" sin permisos ni scripts.
const CSP_ARCHIVOS_SUBIDOS = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'none'; sandbox";

module.exports = { directivasCsp, calcularHashesEnLinea, CSP_ARCHIVOS_SUBIDOS };
