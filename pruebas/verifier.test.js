'use strict';
// El verificador de recibos: más de 400 archivos con su respuesta conocida, la página tal como sale de sus piezas y los ejemplos.
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const zlib = require('node:zlib');

const V = path.join(__dirname, '..', 'verifier');
const { verificar } = new Function(`${fs.readFileSync(path.join(V, 'nucleo.js'), 'utf8')};return { verificar };`)();
const { conocidas, casos } = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'datos', 'recibos.json.gz'))));

test('cada archivo conocido recibe su respuesta', async () => {
  assert.ok(casos.length > 400);
  for (const c of casos) assert.strictEqual((await verificar(new Uint8Array(Buffer.from(c.archivo, 'base64')), { conocidas })).veredicto, c.veredicto, c.nombre);
});

test('verificar.html es la que sale de sus piezas, y la de docs es la misma', () => {
  const hecha = require('../verifier/hacer').pagina();
  assert.strictEqual(fs.readFileSync(path.join(V, 'verificar.html'), 'utf8'), hecha);
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8'), hecha);
  assert.match(hecha, /default-src 'none'/);
  assert.doesNotMatch(hecha, /(?:src|href)="https?:/);
});

test('los ejemplos', () => {
  const E = path.join(V, 'examples');
  const clave = fs.readFileSync(path.join(E, 'key.txt'), 'utf8').trim();
  const salida = (f, ...k) => spawnSync(process.execPath, [path.join(V, 'verificar.mjs'), path.join(E, f), ...k]).status;
  assert.deepStrictEqual([salida('receipt-valid.json', clave), salida('receipt-valid.pdf', clave), salida('receipt-altered.json', clave), salida('receipt-valid.json')], [0, 0, 1, 2]);
});
