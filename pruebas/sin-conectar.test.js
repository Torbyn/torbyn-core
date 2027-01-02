'use strict';
// El aviso de las carpetas sin Torbyn: se pone en los ajustes de usuario sin tocar lo demás, nunca bloquea y se va del todo.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { instalar, desinstalar } = require('../instalar/instalar');
const { insertar, retirar, entradaDe, ajustesDe } = require('../instalar/sin-conectar');
const { revisar } = require('../instalar/revisar');
const { principal } = require('../bin/torbyn');
const util = require('./util');
const { preparar, correrInstalado, leerJson } = require('./instalar-util');

const DATOS = 'C:\\datos\\Torbyn';
const ENTRADA = entradaDe(DATOS, 'C:\\nodejs\\node.exe');
const AJENO = { type: 'command', command: 'echo "{ \\"hooks\\": [" ' };
const ORIGINALES = {
  vacio: '{}', 'vacío con espacios': '{\n}\n', compacto: '{"model":"opus","env":{"A":"1"}}', corriente: '{\n  "model": "opus",\n  "permissions": { "allow": ["Bash(ls)"] }\n}\n',
  tabuladores: '{\n\t"model": "opus"\n}', windows: '{\r\n  "model": "opus",\r\n  "env": {}\r\n}\r\n', marca: '\uFEFF{"a":1}', 'sin final': '{"ñ":"á 🦊"}',
  'hooks vacío': '{"hooks":{},"x":1}', 'lista vacía': '{"hooks": {"SessionStart": [ ]}}', 'otros hooks': JSON.stringify({ x: { hooks: { SessionStart: [] } }, y: ['hooks', { hooks: 1 }], hooks: { PreToolUse: [{ hooks: [AJENO] }] } }, null, 4),
  'otro aviso': JSON.stringify({ hooks: { Stop: [], SessionStart: [{ hooks: [AJENO] }] }, z: 'hooks": {' }, null, 2),
};
const sinMarca = (s) => JSON.parse(s.replace(/^\uFEFF/, ''));

test('poner el aviso no cambia ningún otro ajuste, y quitarlo devuelve los mismos bytes', () => {
  for (const [n, antes] of Object.entries(ORIGINALES)) {
    const puesto = insertar(antes, ENTRADA, 'f');
    const o = sinMarca(puesto);
    assert.deepStrictEqual(o.hooks.SessionStart.shift(), ENTRADA, n);
    const igual = sinMarca(antes);
    (igual.hooks ??= {}).SessionStart ??= [];
    assert.deepStrictEqual(o, igual, n);
    assert.strictEqual(retirar(puesto, DATOS, 'f'), antes, n);
    assert.strictEqual(retirar(antes, DATOS, 'f'), antes, n);
  }
  assert.strictEqual(retirar(insertar(null, ENTRADA, 'f'), DATOS, 'f'), null); // no había archivo
});

test('con la app y el programa de terminal a la vez, cada uno quita lo suyo, en cualquier orden', () => {
  const OTROS = 'C:\\datos\\TorbynCore';
  for (const [n, antes] of Object.entries(ORIGINALES)) {
    const dos = insertar(insertar(antes, ENTRADA, 'f'), entradaDe(OTROS, 'C:\\nodejs\\node.exe'), 'f');
    for (const [a, b] of [[DATOS, OTROS], [OTROS, DATOS]]) {
      const uno = retirar(dos, a, 'f');
      assert.strictEqual(sinMarca(uno).hooks.SessionStart.length, sinMarca(dos).hooks.SessionStart.length - 1, n);
      assert.strictEqual(retirar(uno, b, 'f'), antes, n);
    }
  }
});

test('si entretanto se cambiaron o reescribieron los ajustes, quitar el aviso conserva esos cambios', () => {
  for (const [n, antes] of Object.entries(ORIGINALES)) {
    const o = sinMarca(insertar(antes, ENTRADA, 'f'));
    Object.assign(o, { nuevo: 'sí' });
    o.hooks.Stop = [{ hooks: [AJENO] }];
    o.hooks.SessionStart[0].hooks.push(AJENO); // dentro de nuestro mismo grupo
    const queda = JSON.parse(retirar(JSON.stringify(o), DATOS, 'f'));
    assert.strictEqual(queda.nuevo, 'sí', n);
    assert.deepStrictEqual(queda.hooks.Stop, [{ hooks: [AJENO] }], n);
    assert.deepStrictEqual(queda.hooks.SessionStart[0], { matcher: 'startup|resume', hooks: [AJENO] }, n);
    assert.ok(!JSON.stringify(queda).includes('sin-conectar'), n);
  }
  const mas = insertar(ORIGINALES.corriente, ENTRADA, 'f').replace('"opus"', '"sonnet"');
  assert.strictEqual(retirar(mas, DATOS, 'f'), ORIGINALES.corriente.replace('"opus"', '"sonnet"'));
});

test('lo que no se entiende no se toca', () => {
  for (const s of ['', '[]', '{', '{"hooks":[]}', '{"hooks":{"SessionStart":{}}}', '{"hooks":{"a":1},"hooks":{"b":1}}']) assert.throws(() => insertar(s, ENTRADA, 'f'), /./, s);
});

const ajustesDeUsuario = (p, texto) => { const f = ajustesDe(p.usuario); if (texto !== null) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, texto); } return f; };
const mira = (dir) => revisar(dir, { git: () => null, gestionados: 'C:\\no-existe.json' });

test('un aviso para todas las carpetas, sin falsas alarmas en las conectadas, y fuera con la última', () => {
  for (const antes of [null, ORIGINALES.corriente, ORIGINALES['otro aviso']]) {
    const p = preparar();
    const q = preparar({ datos: p.datos });
    const f = ajustesDeUsuario(p, antes);
    const a = instalar(p.raiz, p.opciones);
    const puesto = fs.readFileSync(f, 'utf8');
    const b = instalar(q.raiz, { ...q.opciones, usuario: p.usuario });
    instalar(p.raiz, p.opciones);
    assert.deepStrictEqual([a.aviso, b.aviso], [null, null]);
    assert.strictEqual(fs.readFileSync(f, 'utf8'), puesto);
    for (const x of [a, b]) assert.deepStrictEqual(mira(x.dir), { ok: true, problemas: [] });
    const r = correrInstalado(p, { hook_event_name: 'ConfigChange', session_id: 's', source: 'user_settings', file_path: f, cwd: p.raiz });
    assert.strictEqual(r.codigo, 0);
    desinstalar(p.raiz, { datos: p.datos, usuario: p.usuario });
    assert.strictEqual(fs.readFileSync(f, 'utf8'), puesto); // aún queda una
    assert.strictEqual(desinstalar(q.raiz, { datos: p.datos, usuario: p.usuario }).aviso, null);
    assert.strictEqual(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null, antes);
  }
});

test('un cambio ajeno en los ajustes de usuario no se da por bueno al poner el aviso', () => {
  const p = preparar();
  const q = preparar({ datos: p.datos });
  const a = instalar(p.raiz, p.opciones);
  const f = ajustesDe(p.usuario);
  const o = leerJson(f);
  o.hooks = { PreToolUse: [{ hooks: [AJENO] }] }; // alguien quita el aviso y mete otra cosa
  fs.writeFileSync(f, JSON.stringify(o));
  instalar(q.raiz, { ...q.opciones, usuario: p.usuario });
  assert.match(mira(a.dir).problemas.join(), /settings\.json/);
  assert.deepStrictEqual(leerJson(f).hooks.PreToolUse, o.hooks.PreToolUse);
});

test('si no se puede poner, la carpeta queda protegida igual, se dice por qué y el archivo no cambia', () => {
  const p = preparar();
  const raro = '{"hooks":{"SessionStart":{"x":1}}}';
  const f = ajustesDeUsuario(p, raro);
  const r = instalar(p.raiz, p.opciones);
  assert.ok(r.aviso.includes(f));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), raro);
  assert.strictEqual(mira(r.dir).ok, true);
});

test('borrados los datos a mano, desinstalar quita también el aviso', () => {
  const p = preparar();
  const f = ajustesDeUsuario(p, ORIGINALES.corriente);
  instalar(p.raiz, p.opciones);
  fs.rmSync(p.datos, { recursive: true });
  desinstalar(p.raiz, { datos: p.datos, usuario: p.usuario });
  assert.strictEqual(fs.readFileSync(f, 'utf8'), ORIGINALES.corriente);
});

test('avisa en las carpetas sin conectar, calla en las conectadas y siempre sale con 0', () => {
  const p = preparar();
  instalar(p.raiz, p.opciones);
  const [{ hooks: [h] }] = leerJson(ajustesDe(p.usuario)).hooks.SessionStart;
  assert.ok(!('onFailure' in h));
  const abrir = (carpeta, cwd = carpeta) => {
    const r = spawnSync(h.command, h.args, { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: carpeta }, input: '{}', encoding: 'utf8', timeout: 20000 });
    assert.deepStrictEqual([r.status, r.stderr], [0, ''], carpeta);
    return r.stdout && JSON.parse(r.stdout);
  };
  assert.strictEqual(abrir(p.raiz), '');
  const otra = util.carpetaTemporal();
  const r = abrir(otra);
  assert.deepStrictEqual(Object.keys(r), ['systemMessage']); // ni decide nada ni le dice nada al agente
  assert.ok(r.systemMessage.includes(`NOT protecting this folder: ${otra}`));
  const sub = path.join(p.raiz, 'web', 'src');
  fs.mkdirSync(sub, { recursive: true });
  assert.ok(abrir(sub).systemMessage.includes(`The protected folder is ${p.raiz}:`));
  assert.ok(abrir(path.join(otra, 'no-existe'), otra).systemMessage);
  // Un archivo que solo dice tener Torbyn no lo calla.
  fs.mkdirSync(path.join(otra, '.claude'));
  for (const falso of ['{', 'null', '{"hooks":{"PreToolUse":7}}', JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ args: ['C:\\x\\proyectos\\0123456789abcdef\\hook.cmd'] }] }] } })]) {
    fs.writeFileSync(path.join(otra, '.claude', 'settings.local.json'), falso);
    assert.ok(abrir(otra).systemMessage, falso);
  }
  // Quitada la carpeta, vuelve a avisar en ella.
  const script = fs.readFileSync(h.args[0]);
  desinstalar(p.raiz, { datos: p.datos, usuario: p.usuario });
  fs.writeFileSync(h.args[0], script);
  assert.ok(abrir(p.raiz).systemMessage);
});

test('la terminal dice dónde lo puso, y avisa si no pudo ponerlo o quitarlo', async () => {
  const p = preparar();
  const correr = async (...argv) => { const l = []; await principal(argv, { ...p.opciones, escribir: (x) => l.push(x) }); return l.join('\n'); };
  const f = ajustesDe(p.usuario);
  assert.ok((await correr('install', p.raiz)).includes(`will not block anything there. Added to ${f};`));
  assert.doesNotMatch(await correr('uninstall', p.raiz), /notice/);
  ajustesDeUsuario(p, '{"hooks":{"SessionStart":7}}');
  assert.match(await correr('install', p.raiz), /Warning: nothing will tell you[^\n]*settings\.json/);
  assert.match(await correr('uninstall', p.raiz), /Warning: the notice[^\n]*blocks nothing/);
});
