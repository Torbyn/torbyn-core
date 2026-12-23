'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { instalar, desinstalar, cambiarModo, aceptarReglas } = require('../instalar/instalar');
const { versionValida, versionDe, buscarClaude } = require('../instalar/comun');
const { sha256 } = require('../estado/texto');
const { proyectoValido } = require('../estado/llave');
const util = require('./util');
const { CMD, preparar, instalado, correrInstalado, leerJson, eventos } = require('./instalar-util');

const DENEGAR = 'Edit(/.claude/settings*.json)';
const AJENOS = '{\r\n    "permissions": { "allow": ["Bash(ls)"], "deny": ["Read(x)"] },\r\n    "hooks": {"PreToolUse": [ {"matcher":"Bash","hooks":[{"type":"command","command":"otro.exe"}]} ]},\r\n "model": "ñ"}';
const codigo = (c) => (e) => e.codigo === c || assert.fail(`${e.codigo}: ${e.message}`);

test('instala: ajustes, hooks y proyecto.json completos', () => {
  const p = instalado({ ajustes: AJENOS });
  const a = leerJson(p.local);
  const hookCmd = path.join(p.dir, 'hook.cmd');
  const P = { type: 'command', command: CMD, args: ['/d', '/c', hookCmd], timeout: 10 };
  const H = { ...P, onFailure: 'block' };
  assert.deepStrictEqual(a.hooks.PreToolUse, [JSON.parse(AJENOS).hooks.PreToolUse[0], { matcher: '*', hooks: [H] }]);
  assert.deepStrictEqual(a.hooks.PreSkillShellCommand, [{ hooks: [H] }]);
  assert.deepStrictEqual(a.hooks.ConfigChange, [{ hooks: [H] }]);
  assert.deepStrictEqual(a.hooks.PostToolUse, [{ matcher: '*', hooks: [P] }]);
  assert.deepStrictEqual(a.hooks.PostToolUseFailure, [{ matcher: '*', hooks: [P] }]);
  assert.deepStrictEqual(a.permissions, { allow: ['Bash(ls)'], deny: ['Read(x)', DENEGAR] });
  assert.strictEqual(a.model, 'ñ');

  const y = leerJson(path.join(p.dir, 'proyecto.json'));
  assert.strictEqual(p.dir, path.join(p.datos, 'proyectos', p.id));
  assert.strictEqual(y.instaladoAjustes, sha256(fs.readFileSync(p.local)));
  assert.strictEqual(Buffer.from(y.originalAjustes, 'base64').toString(), AJENOS);
  assert.strictEqual(Object.keys(y.bloqueAjustes).length, 3);
  assert.ok(y.huellas[path.join(p.datos, 'bin', 'hook', 'hook.js')]);
  assert.ok(proyectoValido(p.datos, p.id, fs.readFileSync(path.join(p.dir, 'proyecto.json')), leerJson(path.join(p.datos, 'indice.json'))[p.id]));
});

test('recién instalado observa; la autoprueba responde deny sin eventos', () => {
  const p = instalado();
  assert.strictEqual(leerJson(path.join(p.dir, 'reglas.json')).modo, 'observar');
  assert.deepStrictEqual(eventos(p.dir), []);
  const r = correrInstalado(p, util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz, session_id: 'torbyn-autoprueba' }));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.motivo, /autoprueba correcta/);
  assert.deepStrictEqual(eventos(p.dir), []);
});

test('reinstalar no duplica ni pisa reglas, eventos u original', () => {
  const p = instalado({ ajustes: AJENOS });
  cambiarModo(p.dir, 'controlar', util.firmante);
  correrInstalado(p, util.evento('Bash', { command: 'npm test' }, { cwd: p.raiz }));
  const antes = { ajustes: fs.readFileSync(p.local), reglas: fs.readFileSync(path.join(p.dir, 'reglas.json')), n: eventos(p.dir).length };
  assert.strictEqual(antes.n, 1);
  instalar(p.raiz, p.opciones);
  assert.deepStrictEqual(fs.readFileSync(p.local), antes.ajustes);
  assert.deepStrictEqual(fs.readFileSync(path.join(p.dir, 'reglas.json')), antes.reglas);
  assert.strictEqual(eventos(p.dir).length, 1);
  assert.strictEqual(Buffer.from(leerJson(path.join(p.dir, 'proyecto.json')).originalAjustes, 'base64').toString(), AJENOS);
});

test('desinstalar devuelve los bytes originales y conserva eventos', () => {
  for (const ajustes of [AJENOS, '\uFEFF{}', '{"hooks":{},"permissions":{"deny":[]}}', `{"permissions":{"deny":["${DENEGAR}"]}}`, null]) {
    const p = instalado({ ajustes });
    correrInstalado(p, util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz }));
    instalar(p.raiz, p.opciones);
    desinstalar(p.raiz, { datos: p.datos });
    if (ajustes === null) assert.ok(!fs.existsSync(p.local));
    else assert.deepStrictEqual(fs.readFileSync(p.local), Buffer.from(ajustes));
    assert.strictEqual(eventos(p.dir).length, 1);
    assert.ok(!fs.existsSync(path.join(p.dir, 'hook.cmd')));
    assert.deepStrictEqual(leerJson(path.join(p.datos, 'indice.json')), {});
    assert.throws(() => desinstalar(p.raiz, { datos: p.datos }), codigo('no-instalado'));
  }
});

test('desinstalar conserva lo que se añadió después, también tras reinstalar', () => {
  for (const reinstala of [false, true]) {
    const p = instalado({ ajustes: '{"model":"x"}' });
    const a = leerJson(p.local);
    a.permissions.allow = ['Bash(ls)'];
    a.hooks.Stop = [{ hooks: [{ type: 'command', command: 'mio.exe' }] }];
    fs.writeFileSync(p.local, JSON.stringify(a));
    if (reinstala) instalar(p.raiz, p.opciones);
    desinstalar(p.raiz, { datos: p.datos });
    assert.deepStrictEqual(leerJson(p.local), { model: 'x', permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: a.hooks.Stop } });
  }
});

test('desinstalar funciona con proyecto.json dañado', () => {
  const p = instalado({ ajustes: '{"model":"x"}' });
  fs.writeFileSync(path.join(p.dir, 'proyecto.json'), '{');
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(leerJson(p.local), { model: 'x' });
});

test('rechaza sin dejar nada puesto', () => {
  const casos = [
    ['version', { versionClaude: '2.1.294' }],
    ['version', { versionClaude: null }],
    ['ruta', { node: 'C:\\a;b\\node.exe' }],
    ['ruta', { datos: 'C:\\a&b' }],
    ['ruta', { node: 'C:\\no\\existe\\node.exe' }],
  ];
  for (const [c, cambio] of casos) {
    const p = preparar();
    assert.throws(() => instalar(p.raiz, { ...p.opciones, ...cambio }), codigo(c));
    assert.ok(!fs.existsSync(path.join(p.raiz, '.claude')));
    assert.deepStrictEqual(fs.readdirSync(p.datos), ['llave.json']);
  }
  const p = preparar({ ajustes: '{"disableAllHooks":true}' });
  assert.throws(() => instalar(p.raiz, p.opciones), codigo('hooks-desactivados'));
  const q = preparar();
  fs.mkdirSync(path.join(q.usuario, '.claude'));
  fs.writeFileSync(path.join(q.usuario, '.claude', 'settings.json'), '{"disableAllHooks":true}');
  assert.throws(() => instalar(q.raiz, q.opciones), codigo('hooks-desactivados'));
  assert.throws(() => instalar(preparar({ ajustes: '[1]' }).raiz, p.opciones), codigo('ajustes'));
});

test('no instala en la carpeta del usuario ni a través de un enlace', () => {
  const p = preparar();
  assert.throws(() => instalar(p.usuario, p.opciones), codigo('carpeta'));
  const fuera = util.carpetaTemporal();
  fs.symlinkSync(fuera, path.join(p.raiz, '.claude'), 'junction');
  assert.throws(() => instalar(p.raiz, p.opciones), codigo('carpeta'));
  assert.deepStrictEqual(fs.readdirSync(fuera), []);
});

test('si la autoprueba falla no toca los ajustes', () => {
  const p = preparar({ ajustes: AJENOS });
  const falso = path.join(util.carpetaTemporal(), 'node.exe'); // existe, pero no es un programa
  fs.writeFileSync(falso, '');
  assert.throws(() => instalar(p.raiz, { ...p.opciones, node: falso }), codigo('autoprueba'));
  assert.strictEqual(fs.readFileSync(p.local, 'utf8'), AJENOS);
  assert.deepStrictEqual(leerJson(path.join(p.datos, 'indice.json')), {});
});

test('reglas cambiadas por fuera: modo y reinstalar no las dan por buenas; aceptar sí', () => {
  const p = instalado();
  const f = path.join(p.dir, 'reglas.json');
  const r = leerJson(f);
  fs.writeFileSync(f, JSON.stringify(r));
  const ev = () => util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz });
  assert.match(correrInstalado(p, ev()).motivo, /aceptar/);
  assert.throws(() => cambiarModo(p.dir, 'controlar', util.firmante), codigo('alterado'));
  assert.throws(() => instalar(p.raiz, p.opciones), codigo('alterado'));
  const vista = sha256(fs.readFileSync(f));
  assert.throws(() => aceptarReglas(p.dir, util.firmante, sha256('otra')), codigo('alterado')); // no son las que vio
  aceptarReglas(p.dir, util.firmante, vista);
  assert.deepStrictEqual([correrInstalado(p, ev()).codigo, correrInstalado(p, ev()).stdout], [0, '']);
  fs.writeFileSync(f, '{}');
  assert.throws(() => aceptarReglas(p.dir, util.firmante, sha256('{}')));
});

test('dos proyectos comparten bin; actualizarlo no estropea al otro ni perdona uno alterado', () => {
  const a = instalado();
  const b = instalado({ datos: a.datos });
  const d = instalado({ datos: a.datos });
  // Simula una versión anterior del código, registrada correctamente en a y b.
  const viejo = path.join(a.datos, 'bin', 'estado', 'texto.js');
  const texto = `${fs.readFileSync(viejo, 'utf8')}\n// vieja\n`;
  fs.writeFileSync(viejo, texto);
  for (const p of [a, b]) util.guardarProyecto(p, { huellas: { ...leerJson(path.join(p.dir, 'proyecto.json')).huellas, [viejo]: sha256(texto) } });
  const fd = path.join(d.dir, 'proyecto.json');
  fs.appendFileSync(fd, '\n');
  const alterado = fs.readFileSync(fd);
  fs.writeFileSync(path.join(a.datos, 'bin', 'estado', 'sellador.js'), 'module.exports = {}');

  instalar(a.raiz, a.opciones);
  assert.strictEqual(leerJson(path.join(b.dir, 'proyecto.json')).huellas[viejo], sha256(fs.readFileSync(viejo)));
  assert.ok(!fs.existsSync(path.join(a.datos, 'bin', 'estado', 'sellador.js')));
  assert.strictEqual(correrInstalado(b, util.evento('Bash', { command: 'pwd' }, { cwd: b.raiz })).codigo, 0);
  assert.deepStrictEqual(fs.readFileSync(fd), alterado);
  assert.match(correrInstalado(d, util.evento('Bash', { command: 'pwd' }, { cwd: d.raiz })).motivo, /torbyn instalar/);
});

test('versión de Claude Code: comparar, buscar y preguntar (con uno de mentira)', () => {
  for (const [v, bien] of [['2.1.295', true], ['2.1.294', false], ['2.2.0', true], ['3.0.0 (Claude Code)', true], ['1.9.999', false], ['', false], [null, false]]) {
    assert.strictEqual(versionValida(v), bien, String(v));
  }
  const d = path.join(util.carpetaTemporal(), 'con espacio');
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'claude.cmd'), '@echo 2.1.300 (Claude Code)\r\n');
  assert.strictEqual(buscarClaude(`relativa;C:\\no-existe;"${d}"`), path.join(d, 'claude.cmd'));
  assert.strictEqual(versionDe(path.join(d, 'claude.cmd')), '2.1.300');
  assert.strictEqual(versionDe(path.join(d, 'no-existe', 'nada.exe')), null);
  assert.strictEqual(buscarClaude('relativa'), null);
});
