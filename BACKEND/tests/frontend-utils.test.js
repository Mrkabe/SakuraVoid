// Pruebas de las funciones de escape del frontend (T-05).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const codigo = fs.readFileSync(path.resolve(__dirname, '../../FRONTEND/controllers/utils.js'), 'utf8');
const contexto = { window: { location: { origin: 'http://localhost:3000' } }, URL };
vm.createContext(contexto);
vm.runInContext(`${codigo}; this.escapeHtml = escapeHtml; this.urlSegura = urlSegura; this.esObjectId = esObjectId;`, contexto);
const { escapeHtml, urlSegura, esObjectId } = contexto;

test('escapeHtml neutraliza etiquetas y atributos', () => {
  const ataque = `<img src=x onerror="alert('xss')">`;
  const escapado = escapeHtml(ataque);
  assert.equal(escapado, '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;');
  assert.doesNotMatch(escapado, /[<>"']/);
});

test('escapeHtml maneja valores vacíos y no textuales', () => {
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(42), '42');
});

test('urlSegura bloquea javascript: y data:', () => {
  assert.equal(urlSegura('javascript:alert(1)', 'respaldo'), 'respaldo');
  assert.equal(urlSegura('data:text/html,<script>', 'respaldo'), 'respaldo');
  assert.equal(urlSegura('/storage/imgs/a.png'), 'http://localhost:3000/storage/imgs/a.png');
});

test('esObjectId solo acepta 24 caracteres hexadecimales', () => {
  assert.equal(esObjectId('507f1f77bcf86cd799439011'), true);
  assert.equal(esObjectId('507f1f77bcf86cd79943901z'), false);
  assert.equal(esObjectId({ $ne: null }), false);
});
