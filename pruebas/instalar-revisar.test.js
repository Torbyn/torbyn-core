'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { revisar } = require('../instalar/revisar');
const util = require('./util');
const { instalado, leerJson, eventos } = require('./instalar-util');

test('recién instalado está bien; tres autopruebas no dejan eventos', () => {
  const p = instalado();
  for (let i = 0; i < 3; i++) assert.deepStrictEqual(revisar(p.dir, { versionClaude: '2.1.295' }), { ok: true, problemas: [] });
  assert.deepStrictEqual(eventos(p.dir), []);
});

test('cada cambio da su problema', () => {
  const p = instalado();
  const usuario = path.join(p.usuario, '.claude', 'settings.json');
  const editar = (f, cambio) => { const o = leerJson(f); cambio(o); fs.writeFileSync(f, JSON.stringify(o)); };
  const casos = [
    ['quitar un hook', p.local, () => editar(p.local, (o) => { delete o.hooks.PreToolUse; }), /hooks or environment changed/],
    ['disableAllHooks', p.local, () => editar(p.local, (o) => { o.disableAllHooks = true; }), /disableAllHooks/],
    ['ajustes rotos', p.local, () => fs.writeFileSync(p.local, '{'), /Cannot read/],
    ['hook.cmd', path.join(p.dir, 'hook.cmd'), () => fs.writeFileSync(path.join(p.dir, 'hook.cmd'), '@exit /b 0'), /Changed: .*hook\.cmd/],
    ['bin', path.join(p.datos, 'bin', 'hook', 'hook.js'), () => fs.appendFileSync(path.join(p.datos, 'bin', 'hook', 'hook.js'), '\n'), /Changed: .*hook\.js/],
    ['bin borrado', path.join(p.datos, 'bin', 'nucleo', 'rutas.js'), () => fs.rmSync(path.join(p.datos, 'bin', 'nucleo', 'rutas.js')), /Missing: .*rutas\.js/],
    ['reglas', path.join(p.dir, 'reglas.json'), () => fs.appendFileSync(path.join(p.dir, 'reglas.json'), '\n'), /rules were changed/],
    ['proyecto', path.join(p.dir, 'proyecto.json'), () => fs.appendFileSync(path.join(p.dir, 'proyecto.json'), '\n'), /proyecto\.json was changed/],
    ['llave', path.join(p.datos, 'llave.json'), () => fs.rmSync(path.join(p.datos, 'llave.json')), /llave\.json/, 2],
    ['índice', path.join(p.datos, 'indice.json'), () => fs.rmSync(path.join(p.datos, 'indice.json')), /proyecto\.json was changed/],
  ];
  for (const [nombre, f, romper, espero, cuantos = 1] of casos) {
    const antes = fs.readFileSync(f);
    romper();
    const r = revisar(p.dir, { versionClaude: '2.1.295' });
    assert.strictEqual(r.ok, false, nombre);
    assert.strictEqual(r.problemas.length, cuantos, `${nombre}: ${r.problemas.join(' / ')}`);
    assert.match(r.problemas[0], espero, nombre);
    fs.writeFileSync(f, antes);
  }
  const deMas = path.join(p.datos, 'bin', 'estado', 'sellador.js');
  fs.writeFileSync(deMas, '');
  assert.match(revisar(p.dir).problemas[0], /Unexpected file: .*sellador\.js/);
  fs.rmSync(deMas);
  const conAviso = leerJson(usuario); // instalar deja ahí el aviso de las carpetas sin Torbyn
  fs.writeFileSync(usuario, '{"disableAllHooks":true}');
  assert.match(revisar(p.dir).problemas[0], /disableAllHooks/);
  fs.writeFileSync(usuario, '{"model":"x"}'); // sin el aviso
  assert.match(revisar(p.dir).problemas[0], /settings\.json/);
  fs.writeFileSync(usuario, JSON.stringify({ model: 'x', ...conAviso })); // no toca hooks ni entorno
  assert.match(revisar(p.dir, { versionClaude: '2.1.294' }).problemas[0], /too old/);
  assert.match(revisar(p.dir, { versionClaude: null }).problemas[0], /version/);
  assert.strictEqual(revisar(p.dir, { versionClaude: '2.1.295' }).ok, true);
});

test('un hook que no responde se nota aunque sus archivos cuadren', () => {
  const p = util.proyecto();
  fs.writeFileSync(path.join(p.dir, 'hook.cmd'), '@exit /b 0\r\n');
  assert.match(revisar(p.dir).problemas[0], /self-test/);
});

