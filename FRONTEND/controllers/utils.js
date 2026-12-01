// Utilidades de seguridad para el frontend de SakuraVoid.
//
// escapeHtml convierte los caracteres especiales de HTML en entidades, para que
// los datos que escriben los usuarios (títulos, descripciones, nombres) se
// muestren como texto y nunca se interpreten como HTML o JavaScript (T-05).
// Úsala SIEMPRE que un dato externo se inserte en una plantilla de innerHTML.
// Cuando sea posible, prefiere asignar el dato con textContent.

const ENTIDADES_HTML = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;'
};

function escapeHtml(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/[&<>"'`]/g, c => ENTIDADES_HTML[c]);
}

// Devuelve la URL solo si apunta al mismo origen (rutas /storage/...) o a
// http(s). Bloquea esquemas como javascript: o data: en atributos src/href.
function urlSegura(valor, respaldo = '') {
  if (typeof valor !== 'string' || !valor) return respaldo;
  try {
    const url = new URL(valor, window.location.origin);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch {
    // URL inválida
  }
  return respaldo;
}

// Identificadores de MongoDB: 24 caracteres hexadecimales.
function esObjectId(valor) {
  return typeof valor === 'string' && /^[a-f0-9]{24}$/i.test(valor);
}
