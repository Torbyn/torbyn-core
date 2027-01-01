'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { carpetaTemporal } = require('./util');
const { sha256 } = require('../estado/texto');
const { cargarReglas } = require('../nucleo');
const { limpiar } = require('../nucleo/reglas');

const DEFECTO = path.join(__dirname, '..', 'nucleo', 'defecto.json');
const dir = carpetaTemporal();
const cargar = (cambiar) => {
  const r = JSON.parse(fs.readFileSync(DEFECTO, 'utf8'));
  cambiar(r);
  const f = path.join(dir, 'reglas.json');
  fs.writeFileSync(f, JSON.stringify(r));
  return cargarReglas(f);
};

test('carga el defecto, con la huella de sus bytes', () => {
  const r = cargarReglas(DEFECTO);
  assert.strictEqual(r.porDefecto, 'pedir');
  assert.strictEqual(r.huella, sha256(fs.readFileSync(DEFECTO)));
});

test('rechaza lo que no vale', () => {
  const malas = {
    'porDefecto permitir': (r) => { r.porDefecto = 'permitir'; },
    'clave extra arriba': (r) => { r.otra = 1; },
    'clave extra en regla': (r) => { r.reglas[0].otra = 1; },
    'clave extra en comando': (r) => { r.reglas.find((x) => x.comandos).comandos[0].otra = 1; },
    'regex rota': (r) => { r.reglas[2].regex = ['(']; },
    'regex en permitir': (r) => { r.reglas.find((x) => x.id === 'sin-efectos').regex = ['a']; },
    'falta clave': (r) => { delete r.secretos; },
    'version 2': (r) => { r.version = 2; },
    'clave que ya no existe': (r) => { r.avisosPorHora = 4; },
    'decision rara': (r) => { r.reglas[0].decision = 'allow'; },
    'rutas rara': (r) => { r.reglas[0].rutas = 'todas'; },
  };
  for (const [nombre, f] of Object.entries(malas)) assert.throws(() => cargar(f), undefined, nombre);
  assert.ok(cargar(() => {}));
  assert.throws(() => cargarReglas(path.join(dir, 'no-existe.json')));
  fs.writeFileSync(path.join(dir, 'rota.json'), '{ roto');
  assert.throws(() => cargarReglas(path.join(dir, 'rota.json')));
});

test('las claves de versiones anteriores se admiten, no llegan al núcleo y se quitan sin tocar lo demás', () => {
  const nuevo = fs.readFileSync(DEFECTO, 'utf8');
  const viejo = nuevo.replace('"version": 1,\n', '"version": 1,\n  "modo": "observar",\n').replaceAll('"decision": "bloquear",', '"decision": "bloquear", "tambienObservando": true,');
  assert.notStrictEqual(viejo, nuevo);
  const f = path.join(dir, 'vieja.json');
  fs.writeFileSync(f, viejo);
  const { huella, ...leidas } = cargarReglas(f);
  assert.deepStrictEqual(leidas, JSON.parse(nuevo));
  assert.strictEqual(limpiar(Buffer.from(viejo)).toString(), nuevo);
  for (const igual of [nuevo, '\uFEFF{"version":1}', '{ roto', '{"version":1,"modo":"x"}', '{"nota":"\\"modo\\": \\"observar\\", x"}']) assert.strictEqual(limpiar(Buffer.from(igual)).toString(), igual);
});
