'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const registro = require('../estado/registro');
const util = require('./util');

const ESTADO = path.join(util.REPO, 'estado');
const foto = () => fs.readdirSync(ESTADO).sort().join();

test('50 procesos a la vez dejan 50 eventos', async () => {
  const { dir } = util.proyecto();
  const antes = foto();
  const codigo = `require(${JSON.stringify(path.join(ESTADO, 'registro.js'))}).registrar(process.argv[1], {tipo:'decision', n: process.argv[2]})`;
  const codigos = await Promise.all(Array.from({ length: 50 }, (_, i) => new Promise((ok) => {
    spawn(process.execPath, ['-e', codigo, dir, String(i)], { stdio: 'ignore' }).on('exit', ok);
  })));
  assert.deepStrictEqual(codigos, Array(50).fill(0));
  const eventos = registro.leer(dir, { limite: 1000 });
  assert.strictEqual(eventos.length, 50);
  assert.strictEqual(new Set(eventos.map((e) => e.n)).size, 50);
  assert.strictEqual(new Set(eventos.map((e) => e.id)).size, 50);
  assert.strictEqual(fs.readdirSync(path.join(dir, 'eventos')).length, 50);
  assert.strictEqual(foto(), antes);
});

test('formato, orden, límite e ilegibles', () => {
  const { dir } = util.proyecto();
  for (let i = 0; i < 5; i++) registro.registrar(dir, { tipo: 'decision', n: i }, { entrada: { secreto: 'no-guardar' } });
  fs.writeFileSync(path.join(dir, 'eventos', '9999999999999-roto.json'), '{');
  const eventos = registro.leer(dir, { limite: 3 });
  assert.deepStrictEqual(eventos.map((e) => e.n), [4, 3, 2]);
  assert.strictEqual(eventos[0].formato, 'torbyn.evento/0');
  assert.match(eventos[0].id, /^[0-9a-f-]{36}$/);
  assert.ok(!Number.isNaN(Date.parse(eventos[0].hora)));
  assert.ok(!JSON.stringify(eventos).includes('no-guardar'));
});

test('el sellador decide lo guardado; si lanza, registrar lanza', () => {
  const { dir } = util.proyecto();
  const antes = foto();
  let visto;
  const sellador = { sellar: (ev, extra) => { visto = extra; return { sellado: true, tipo: ev.tipo }; } };
  const guardado = registro.registrar(dir, { tipo: 'decision' }, { entrada: { a: 1 }, sellador });
  assert.deepStrictEqual(guardado, { sellado: true, tipo: 'decision' });
  assert.deepStrictEqual(visto, { entrada: { a: 1 }, dirProyecto: dir });
  assert.deepStrictEqual(registro.leer(dir), [guardado]);
  assert.throws(() => registro.registrar(dir, {}, { sellador: { sellar: () => { throw new Error('roto'); } } }), /roto/);
  assert.throws(() => registro.registrar(dir, {}, { sellador: { sellar: () => undefined } }));
  assert.strictEqual(registro.leer(dir).length, 1);
  assert.strictEqual(foto(), antes);
});

test('lanza si no puede escribir; sin sellador.js, cargarSellador da null', () => {
  const { dir } = util.proyecto();
  fs.rmSync(path.join(dir, 'eventos'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'eventos'), 'no soy una carpeta');
  assert.throws(() => registro.registrar(dir, { tipo: 'decision' }));
  if (!fs.existsSync(path.join(ESTADO, 'sellador.js'))) assert.strictEqual(registro.cargarSellador(), null);
});
