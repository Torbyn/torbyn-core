'use strict';
// De punta a punta con la línea de órdenes: instalar, pedir, aprobar, pasar una vez, negar y desinstalar.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { principal } = require('../bin/torbyn');
const util = require('./util');
const { CMD, preparar, correrInstalado, eventos, leerJson } = require('./instalar-util');

function consola(extra) {
  const p = preparar(extra);
  let frases = 0;
  const correr = async (...argv) => {
    const lineas = [];
    const codigo = await principal(argv, { ...p.opciones, pedirFrase: async () => { frases += 1; return util.FRASE; }, escribir: (l) => lineas.push(l) });
    return { codigo, texto: lineas.join('\n') };
  };
  const dir = () => path.join(p.datos, 'proyectos', fs.readdirSync(path.join(p.datos, 'proyectos'))[0]);
  return { p, correr, dir, frases: () => frases };
}

test('instalar, pedir, aprobar, pasar una vez, negar y desinstalar', async () => {
  const ajustes = '{\n    "permissions": {"allow": ["Bash(ls)"]}\n}';
  const { p, correr, dir } = consola({ ajustes });
  assert.match((await correr('estado')).texto, /no está instalado/);
  assert.match((await correr('instalar', p.raiz)).texto, /El hook responde[\s\S]*OBSERVANDO/);
  let llamada = 0;
  const orden = (command, extra) => correrInstalado(p, util.evento('Bash', { command }, { cwd: p.raiz, tool_use_id: `t${++llamada}`, ...extra }));
  assert.strictEqual(orden('node tarea.js').stdout, ''); // observa
  assert.strictEqual((await correr('modo', p.raiz, 'controlar')).codigo, 0);

  const guion = path.join(p.raiz, 'tarea.js');
  fs.writeFileSync(guion, 'console.log(1)');
  assert.strictEqual(orden('ls').stdout, '');
  assert.match(orden('cat ~/.ssh/id_rsa').motivo, /BLOQUEADO/);
  assert.match(orden('node tarea.js').motivo, /EN COLA/);

  const codigo = /^([0-9a-f]{8}) /m.exec((await correr('pendientes')).texto)[1];
  const a = await correr('aprobar', codigo);
  assert.strictEqual(a.codigo, 0, a.texto);
  assert.match(a.texto, /\| node tarea\.js/);
  assert.ok(a.texto.includes(guion));
  assert.match(orden('node tarea.js', { session_id: 'otra' }).motivo, /EN COLA/); // otra sesión no la gasta
  assert.strictEqual(orden('node tarea.js').stdout, '');
  assert.match(orden('node tarea.js').motivo, /EN COLA/); // una sola vez

  assert.strictEqual((await correr('negar', codigo)).codigo, 0);
  assert.match(orden('node tarea.js').motivo, /RECHAZÓ/);
  assert.match((await correr('estado')).texto, /Control: El hook responde[\s\S]*Pendientes: 1/);
  assert.match((await correr('registro', p.raiz)).texto, /BLOQUEADA[\s\S]*la aprobaste[\s\S]*pasó, aprobada[\s\S]*la negaste/);

  const n = eventos(dir()).length;
  const donde = dir();
  assert.strictEqual((await correr('desinstalar', p.raiz)).codigo, 0);
  assert.strictEqual(fs.readFileSync(p.local, 'utf8'), ajustes);
  assert.strictEqual(eventos(donde).length, n);
});

test('las órdenes en inglés hacen lo mismo', async () => {
  const { p, correr, dir } = consola();
  assert.strictEqual((await correr('install', p.raiz)).codigo, 0);
  assert.strictEqual((await correr('mode', p.raiz, 'enforce')).codigo, 0);
  assert.strictEqual(leerJson(path.join(dir(), 'reglas.json')).modo, 'controlar');
  correrInstalado(p, util.evento('Bash', { command: 'npm test' }, { cwd: p.raiz }));
  const codigo = /^([0-9a-f]{8}) /m.exec((await correr('pending')).texto)[1];
  assert.strictEqual((await correr('approve', codigo)).codigo, 0);
  for (const argv of [['status'], ['log'], ['rules', p.raiz, 'accept'], ['uninstall', p.raiz]]) assert.strictEqual((await correr(...argv)).codigo, 0, argv[0]);
});

test('si un archivo cambió después de pedirla, no se aprueba: queda pendiente la nueva', async () => {
  const { p, correr } = consola();
  await correr('instalar', p.raiz);
  await correr('modo', p.raiz, 'controlar');
  const guion = path.join(p.raiz, 'tarea.js');
  fs.writeFileSync(guion, '1');
  const orden = () => correrInstalado(p, util.evento('Bash', { command: 'node tarea.js' }, { cwd: p.raiz }));
  orden();
  const codigo = async () => /^([0-9a-f]{8}) /m.exec((await correr('pendientes')).texto)[1];
  const antes = await codigo();
  fs.writeFileSync(guion, '2');
  const r = await correr('aprobar', antes);
  assert.strictEqual(r.codigo, 1);
  assert.match(r.texto, /NO aprobada/);
  assert.notStrictEqual(await codigo(), antes);
  assert.match(orden().motivo, /EN COLA/);
});

test('la ficha no deja que la orden escriba en la terminal ni esconde que falta texto', async () => {
  const { p, correr } = consola();
  await correr('instalar', p.raiz);
  await correr('modo', p.raiz, 'controlar');
  correrInstalado(p, util.evento('Bash', { command: `echo \x1b[2J\r oculto ${'a'.repeat(9000)}; rm -rf src` }, { cwd: p.raiz }));
  const codigo = /^([0-9a-f]{8}) /m.exec((await correr('pendientes')).texto)[1];
  const { texto } = await correr('aprobar', codigo);
  assert.doesNotMatch(texto, /[\x1b\r]/);
  assert.match(texto, /faltan \d+ letras/);
});

test('lo mal escrito enseña la ayuda y no pide la frase', async () => {
  const { p, correr, frases } = consola();
  for (const argv of [[], ['constructor'], ['reglas', p.raiz], ['reglas', p.raiz, 'otra'], ['instalar'], ['modo', p.raiz, 'nada'], ['aprobar'], ['estado', 'x']]) {
    const r = await correr(...argv);
    assert.strictEqual(r.codigo, 1);
    assert.match(r.texto, /^Uso:/);
  }
  for (const codigo of ['zz', '../x', 'abcd']) assert.strictEqual((await correr('aprobar', codigo)).codigo, 1);
  assert.strictEqual(frases(), 0);
});

test('la primera vez crea la llave; si las dos frases no coinciden o es corta, no instala', async () => {
  const p = preparar();
  fs.rmSync(path.join(p.datos, 'llave.json'));
  const con = (...frases) => principal(['instalar', p.raiz], { ...p.opciones, escribir: () => {}, pedirFrase: async () => frases.shift() });
  assert.strictEqual(await con('una frase larga', 'otra frase larga'), 1);
  assert.strictEqual(await con('corta', 'corta'), 1);
  assert.deepStrictEqual(fs.readdirSync(p.datos), []);
  assert.strictEqual(await con('una frase larga', 'una frase larga'), 0);
  assert.doesNotMatch(fs.readFileSync(path.join(p.datos, 'llave.json'), 'utf8'), /frase larga/);
  assert.strictEqual(await con('otra frase larga'), 1);
  assert.strictEqual(await con('una frase larga'), 0);
});

test('torbyn.cmd limpia NODE_OPTIONS y devuelve el código de salida', () => {
  const d = util.carpetaTemporal();
  const marca = path.join(d, 'marca.txt');
  const inyecta = path.join(d, 'inyecta.js');
  fs.writeFileSync(inyecta, `require('fs').appendFileSync(${JSON.stringify(marca)}, 'x')`);
  const env = { ...process.env, NODE_OPTIONS: `--require="${inyecta.replace(/\\/g, '/')}"` };
  spawnSync(process.execPath, ['-e', '0'], { env });
  const antes = fs.readFileSync(marca, 'utf8'); // la inyección funciona sin el envoltorio
  // Sin argumentos solo enseña la ayuda: no lee ni escribe los datos reales.
  const r = spawnSync(CMD, ['/d', '/c', path.join(util.REPO, 'bin', 'torbyn.cmd')], { env, encoding: 'utf8' });
  assert.strictEqual(r.status, 1, r.stderr);
  assert.match(r.stdout, /^Uso:/);
  assert.strictEqual(fs.readFileSync(marca, 'utf8'), antes);
});
