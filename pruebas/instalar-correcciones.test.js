'use strict';
// Casos difíciles que ya fallaron una vez.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const c = require('../instalar/comun');
const { instalar, desinstalar, cambiarModo, aceptarReglas } = require('../instalar/instalar');
const { revisar } = require('../instalar/revisar');
const { principal } = require('../bin/torbyn');
const util = require('./util');
const { preparar, instalado, correrInstalado, leerJson } = require('./instalar-util');

const codigo = (x) => (e) => e.codigo === x || assert.fail(`${e.codigo}: ${e.message}`);
const hooksCmd = (f) => JSON.stringify(leerJson(f)).match(/proyectos\\\\[0-9a-f]{16}\\\\hook\.cmd/g) ?? [];
const pwd = (p) => correrInstalado(p, util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz }));

// Mueve o copia un proyecto instalado y devuelve el de la carpeta nueva.
function llevar(p, como) {
  const raiz = path.join(util.carpetaTemporal(), 'nuevo');
  if (como === 'copiar') fs.cpSync(p.raiz, raiz, { recursive: true });
  else fs.renameSync(p.raiz, raiz);
  return { ...p, raiz, local: path.join(raiz, '.claude', 'settings.local.json') };
}

test('1: un proyecto renombrado se puede desinstalar desde su carpeta nueva', () => {
  const original = '{ "model":"x",  "permissions":{"allow":["Bash(ls)"]} }';
  for (const antes of [false, true]) {
    const p = instalado({ ajustes: original });
    const n = llevar(p, 'renombrar');
    if (antes) desinstalar(p.raiz, { datos: p.datos }); // así se quedaba sin salida
    desinstalar(n.raiz, { datos: p.datos });
    assert.deepStrictEqual(leerJson(n.local), JSON.parse(original));
    assert.throws(() => desinstalar(n.raiz, { datos: p.datos }), codigo('no-instalado'));
  }
});

test('1: instalar en una carpeta renombrada o copiada deja un solo hook, el suyo', () => {
  for (const como of ['renombrar', 'copiar']) {
    const original = '{ "model":"x" }';
    const p = instalado({ ajustes: original });
    const n = llevar(p, como);
    const { id, dir } = instalar(n.raiz, p.opciones);
    assert.strictEqual(new Set(hooksCmd(n.local)).size, 1, como);
    assert.ok(hooksCmd(n.local)[0].includes(id));
    assert.deepStrictEqual(revisar(dir), { ok: true, problemas: [] });
    desinstalar(n.raiz, { datos: p.datos });
    assert.deepStrictEqual(leerJson(n.local), JSON.parse(original), como);
    if (como === 'copiar') assert.strictEqual(revisar(p.dir).ok, true); // el de origen sigue entero
  }
});

test('1: la revisión dice que la carpeta ya no está, y ve un hook de otro proyecto', () => {
  const p = instalado();
  const q = instalado({ datos: p.datos });
  llevar(p, 'renombrar');
  assert.match(revisar(p.dir).problemas.join(' '), /ya no existe.*torbyn desinstalar/);
  const a = leerJson(q.local);
  a.hooks.PreToolUse.push(JSON.parse(JSON.stringify(a.hooks.PreToolUse[0]).replaceAll(q.id, p.id)));
  fs.writeFileSync(q.local, JSON.stringify(a));
  assert.match(revisar(q.dir).problemas.join(' '), /hook de otro proyecto/);
});

test('2: ni la orden ni la instalación dicen "funciona": dicen que el hook responde y si Claude Code lo ha llamado', async () => {
  const base = preparar({ ajustes: '{"cleanupPeriodDays":"x"}' }); // Claude Code descartaría el archivo entero
  const lineas = [];
  const correr = async (...argv) => { lineas.length = 0; await principal(argv, { ...base.opciones, escribir: (l) => lineas.push(l) }); return lineas.join('\n'); };
  const i = await correr('instalar', base.raiz);
  assert.match(i, /sin confirmar/i);
  assert.doesNotMatch(i, /probado/i);
  const antes = await correr('estado');
  assert.match(antes, /El hook responde/);
  assert.match(antes, /Sin confirmar/);
  assert.doesNotMatch(antes, /funciona/i);
  const p = { ...base, dir: path.join(base.datos, 'proyectos', fs.readdirSync(path.join(base.datos, 'proyectos'))[0]) };
  pwd(p);
  assert.match(await correr('estado'), /Claude Code lo llamó por última vez/);
});

test('3: lo que otro escriba en los ajustes mientras se instala no se pierde', () => {
  for (const ajustes of ['{"model":"viejo"}', null]) {
    const p = preparar({ ajustes });
    const nuevos = { model: 'nuevo', permissions: { allow: ['Bash(ls)', 'Bash(npm test)'] } };
    const real = c.autoprueba;
    let veces = 0;
    c.autoprueba = (...a) => {
      if (++veces === 1) { fs.mkdirSync(path.dirname(p.local), { recursive: true }); fs.writeFileSync(p.local, JSON.stringify(nuevos)); }
      return real(...a);
    };
    try { instalar(p.raiz, p.opciones); } finally { c.autoprueba = real; }
    const a = leerJson(p.local);
    assert.deepStrictEqual([a.model, a.permissions.allow], ['nuevo', nuevos.permissions.allow]);
    assert.strictEqual(hooksCmd(p.local).length, 5);
    desinstalar(p.raiz, { datos: p.datos });
    assert.strictEqual(fs.readFileSync(p.local, 'utf8'), JSON.stringify(nuevos));
  }
});

test('3: si no paran de cambiar, se rinde sin tocarlos', () => {
  const p = preparar();
  const real = c.autoprueba;
  let n = 0;
  c.autoprueba = () => { fs.mkdirSync(path.dirname(p.local), { recursive: true }); fs.writeFileSync(p.local, `{"n":${++n}}`); return null; };
  try { assert.throws(() => instalar(p.raiz, p.opciones), codigo('ocupado')); } finally { c.autoprueba = real; }
  assert.deepStrictEqual(leerJson(p.local), { n });
});

test('7: aceptar reglas no da por bueno un proyecto.json cambiado; reinstalar lo rehace', () => {
  const p = instalado({ ajustes: '{"model":"x"}' });
  const f = path.join(p.dir, 'proyecto.json');
  const y = leerJson(f);
  const hookCmd = path.join(p.dir, 'hook.cmd');
  fs.writeFileSync(p.local, '{"model":"x"}');
  fs.writeFileSync(hookCmd, '@exit /b 0');
  const { [hookCmd]: _, ...huellas } = y.huellas;
  fs.writeFileSync(f, JSON.stringify({ ...y, usuario: 'C:\\otro', huellas }));
  assert.throws(() => aceptarReglas(p.dir, util.firmante), codigo('alterado'));
  assert.match(revisar(p.dir).problemas.join(' '), /proyecto\.json cambió.*torbyn instalar/);
  const r = instalar(p.raiz, p.opciones);
  assert.strictEqual(r.reglasSinComprobar, true);
  assert.strictEqual(leerJson(f).usuario, p.usuario);
  assert.deepStrictEqual(revisar(p.dir), { ok: true, problemas: [] });
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(leerJson(p.local), { model: 'x' });
});

test('8: varias órdenes a la vez no se pisan', async () => {
  const datos = util.carpetaTemporal();
  const ps = [1, 2, 3, 4].map(() => preparar({ datos }));
  const modulo = JSON.stringify(path.join(util.REPO, 'instalar', 'instalar.js'));
  const fuente = `const [, raiz, o] = process.argv; const i = require(${modulo}); const { firmante } = require(${JSON.stringify(path.join(__dirname, 'util.js'))}); const { dir } = i.instalar(raiz, { ...JSON.parse(o), firmante }); i.cambiarModo(dir, 'controlar', firmante);`;
  const codigos = await Promise.all(ps.map((p) => new Promise((r) => {
    let error = '';
    const h = spawn(process.execPath, ['-e', fuente, p.raiz, JSON.stringify(p.opciones)]);
    h.stderr.on('data', (d) => { error += d; });
    h.on('close', (n) => r(n === 0 ? 'bien' : error));
  })));
  assert.deepStrictEqual(codigos, ['bien', 'bien', 'bien', 'bien']);
  for (const dir of c.listarProyectos(datos)) assert.deepStrictEqual(revisar(dir), { ok: true, problemas: [] });
  assert.deepStrictEqual(fs.readdirSync(datos).sort(), ['bin', 'indice.json', 'llave.json', 'proyectos']); // sin candado olvidado
});

test('8: el candado de un proceso muerto no bloquea para siempre', () => {
  const p = instalado();
  fs.writeFileSync(path.join(p.datos, 'candado'), JSON.stringify({ pid: 999999, hora: Date.now() }));
  cambiarModo(p.dir, 'controlar', util.firmante);
  assert.ok(!fs.existsSync(path.join(p.datos, 'candado')));
});

test('9: ajustes gestionados que apagan los hooks del proyecto', () => {
  const g = path.join(util.carpetaTemporal(), 'managed-settings.json');
  const p = instalado();
  for (const [o, mal] of [[{ disableAllHooks: true }, true], [{ allowManagedHooksOnly: true }, true], [{ strictPluginOnlyCustomization: ['hooks'] }, true],
    [{ strictPluginOnlyCustomization: true }, true], [{ strictPluginOnlyCustomization: ['skills'] }, false], [{ model: 'x' }, false]]) {
    fs.writeFileSync(g, JSON.stringify(o));
    assert.strictEqual(revisar(p.dir, { gestionados: g }).ok, !mal, JSON.stringify(o));
    const q = preparar();
    if (mal) assert.throws(() => instalar(q.raiz, { ...q.opciones, gestionados: g }), codigo('hooks-desactivados'));
  }
});

test('10: la barra final que deja el tabulador de PowerShell', async () => {
  const p = preparar();
  const correr = (...argv) => principal(argv, { ...p.opciones, escribir: () => {} });
  assert.strictEqual(await correr('instalar', `${p.raiz}"`), 0);
  assert.strictEqual(await correr('modo', `${p.raiz}" controlar`), 0);
  assert.strictEqual(await correr('reglas', `${p.raiz}" aceptar`), 0);
  assert.strictEqual(await correr('desinstalar', `${p.raiz}"`), 0);
});

test('13: con el índice dañado, desinstalar termina', () => {
  const p = instalado({ ajustes: '{"model":"x"}' });
  fs.writeFileSync(path.join(p.datos, 'indice.json'), '{');
  desinstalar(p.raiz, { datos: p.datos });
  assert.strictEqual(fs.readFileSync(p.local, 'utf8'), '{"model":"x"}');
  assert.ok(!fs.existsSync(path.join(p.dir, 'hook.cmd')));
});

test('14: se nota que falta la denegación o node.exe, sin esperar a la autoprueba', () => {
  const p = instalado();
  const a = leerJson(p.local);
  a.permissions.deny = [];
  fs.writeFileSync(p.local, JSON.stringify(a));
  assert.match(revisar(p.dir).problemas.join(' '), /permissions\.deny/);
  const q = instalado();
  util.guardarProyecto(q, { node: 'C:\\no\\existe\\node.exe' });
  assert.match(revisar(q.dir, { probar: () => null }).problemas.join(' '), /node\.exe/);
});

test('17: null vuelve como null', () => {
  for (const ajustes of ['{"hooks":null}', '{"permissions":{"deny":null}}', '{"permissions":null, "hooks":{"PreToolUse":null}}']) {
    const p = instalado({ ajustes });
    desinstalar(p.raiz, { datos: p.datos });
    assert.strictEqual(fs.readFileSync(p.local, 'utf8'), ajustes);
  }
});
