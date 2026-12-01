// Registro estructurado de eventos de seguridad (T-12, T-15).
//
// Cada evento se escribe como una línea JSON con fecha, tipo de evento,
// usuario e IP, para poder buscar e investigar incidentes. Nunca se registran
// contraseñas, hashes ni tokens: los campos sensibles se eliminan antes de escribir.

const CAMPOS_PROHIBIDOS = new Set([
  'password', 'currentPassword', 'token', 'authorization', 'jwt', 'secret', 'hash'
]);

function limpiar(datos = {}) {
  const limpio = {};
  for (const [clave, valor] of Object.entries(datos)) {
    if (CAMPOS_PROHIBIDOS.has(clave)) continue;
    if (valor === undefined) continue;
    limpio[clave] = typeof valor === 'object' && valor !== null && !Array.isArray(valor)
      ? String(valor._id ?? valor.id ?? '[objeto]')
      : valor;
  }
  return limpio;
}

function escribir(nivel, evento, datos) {
  if (process.env.NODE_ENV === 'test' && !process.env.LOG_EN_PRUEBAS) return;
  const linea = JSON.stringify({ fecha: new Date().toISOString(), nivel, evento, ...limpiar(datos) });
  (nivel === 'error' ? console.error : console.log)(linea);
}

// Datos de contexto comunes a partir de la petición.
function contexto(req) {
  return {
    ip: req.ip,
    usuario: req.user?._id ? String(req.user._id) : undefined,
    metodo: req.method,
    ruta: req.originalUrl
  };
}

module.exports = {
  info: (evento, datos) => escribir('info', evento, datos),
  aviso: (evento, datos) => escribir('aviso', evento, datos),
  error: (evento, datos) => escribir('error', evento, datos),
  contexto,
  limpiar
};
