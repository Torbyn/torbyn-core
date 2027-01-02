'use strict';
// Git, desinstalar siempre y escrituras grandes.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const c = require('../instalar/comun');
const { instalar, desinstalar } = require('../instalar/instalar');
const { revisar } = require('../instalar/revisar');
const { principal } = require('../bin/torbyn');
const registro = require('../estado/registro');
const util = require('./util');
const { preparar, instalado, correrInstalado, leerJson } = require('./instalar-util');

const codigo = (x) => (e) => e.codigo === x || assert.fail(`${e.codigo}: ${e.message}`);
const pwd = (p) => correrInstalado(p, util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz }));
const correr = async (p, ...argv) => {
  const lineas = [];
  const n = await principal(argv, { ...p.opciones, escribir: (l) => lineas.push(l) });
  return { codigo: n, texto: lineas.join('\n') };
};

// ---- git ----

// Git sin nada de la persona: su configuración ya ignora settings.local.json en algunos equipos.
const deGit = util.carpetaTemporal();
fs.writeFileSync(path.join(deGit, 'vacio'), '');
fs.writeFileSync(path.join(deGit, 'config'), `[core]\n\texcludesFile = ${path.join(deGit, 'vacio').replace(/\\/g, '/')}\n`);
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(deGit, 'config'), GIT_CONFIG_NOSYSTEM: '1' });
const GIT = process.env.PATH.split(';').map((d) => path.join(d, 'git.exe')).find((f) => path.isAbsolute(f) && fs.existsSync(f));
const git = (dir, ...args) => {
  const r = spawnSync(GIT, ['-C', dir, ...args], { encoding: 'utf8' });
  return { codigo: r.status, salida: r.stdout, error: r.stderr };
};
const bien = (r) => { assert.strictEqual(r.codigo, 0, r.error); return r; };
const LOCAL = '.claude/settings.local.json';
const ignorado = (raiz) => git(raiz, 'check-ignore', '-q', '--', LOCAL).codigo === 0;
function conRepo(extra) {
  const p = preparar(extra);
  bien(git(p.raiz, 'init', '-q'));
  return { ...p, exclude: path.join(p.raiz, '.git', 'info', 'exclude') };
}

test('si git no ignora settings.local.json, instalar lo añade a info/exclude y desinstalar lo quita', async () => {
  const p = conRepo();
  const antes = fs.readFileSync(p.exclude);
  assert.strictEqual(ignorado(p.raiz), false);
  assert.match((await correr(p, 'instalar', p.raiz)).texto, /info.exclude/);
  assert.strictEqual(ignorado(p.raiz), true);
  const puesto = fs.readFileSync(p.exclude);
  instalar(p.raiz, p.opciones);
  assert.deepStrictEqual(fs.readFileSync(p.exclude), puesto); // no se repite
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);
});

test('si ya lo ignora la persona fuera del proyecto, o no hay repositorio, no toca nada ni dice nada', async () => {
  const p = conRepo();
  fs.appendFileSync(p.exclude, `${LOCAL}\n`);
  const antes = fs.readFileSync(p.exclude);
  for (const q of [p, preparar()]) assert.doesNotMatch((await correr(q, 'instalar', q.raiz)).texto, /\bgit\b/i);
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);
});

test('la línea que ya puso la persona no se quita', () => {
  const p = conRepo();
  fs.appendFileSync(p.exclude, `/${LOCAL}\n`);
  const antes = fs.readFileSync(p.exclude);
  instalar(p.raiz, p.opciones);
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);
});

test('worktrees y subcarpetas: la línea va al exclude común y aguanta mientras otro la necesite', () => {
  const p = conRepo();
  const antes = fs.readFileSync(p.exclude);
  const otro = path.join(util.carpetaTemporal(), 'arbol');
  bien(git(p.raiz, 'worktree', 'add', '-q', '--orphan', '-b', 'rama', otro));
  instalar(otro, p.opciones);
  assert.strictEqual(ignorado(otro), true);
  instalar(p.raiz, p.opciones);
  desinstalar(otro, { datos: p.datos });
  assert.strictEqual(ignorado(p.raiz), true);
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);

  const sub = path.join(p.raiz, 'paquetes', 'año [1]');
  fs.mkdirSync(sub, { recursive: true });
  instalar(sub, p.opciones);
  assert.strictEqual(ignorado(sub), true);
  assert.strictEqual(ignorado(p.raiz), false); // solo el suyo
  desinstalar(sub, { datos: p.datos });
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);
});

test('si no se puede ignorar, avisa y no deja nada puesto', async () => {
  const seguido = conRepo({ ajustes: '{}' });
  bien(git(seguido.raiz, 'add', '-f', LOCAL));
  const negado = conRepo();
  fs.writeFileSync(path.join(negado.raiz, '.gitignore'), `!${LOCAL}\n`);
  for (const p of [seguido, negado]) {
    const antes = fs.readFileSync(p.exclude);
    const r = (await correr(p, 'instalar', p.raiz));
    assert.strictEqual(r.codigo, 0);
    assert.match(r.texto, /Warning: .*git/);
    assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);
  }
  const roto = preparar();
  fs.writeFileSync(path.join(roto.raiz, '.git'), 'gitdir: C:/no/existe\n');
  assert.match((await correr(roto, 'instalar', roto.raiz)).texto, /Warning: .*git/);
  const sinGit = conRepo();
  const { PATH } = process.env;
  process.env.PATH = 'C:\\no-existe';
  try { assert.match((await correr(sinGit, 'instalar', sinGit.raiz)).texto, /Warning: .*git/); } finally { process.env.PATH = PATH; }
});


test('que lo ignore un .gitignore no basta, y se vigila después de instalar', async () => {
  const p = conRepo();
  const antes = fs.readFileSync(p.exclude);
  const gitignore = path.join(p.raiz, '.gitignore');
  fs.writeFileSync(gitignore, `${LOCAL}\n`);
  assert.match((await correr(p, 'instalar', p.raiz)).texto, /info.exclude/);
  const puesto = fs.readFileSync(p.exclude);
  assert.doesNotMatch((await correr(p, 'instalar', p.raiz)).texto, /info.exclude/); // no se repite
  assert.deepStrictEqual(fs.readFileSync(p.exclude), puesto);
  fs.rmSync(gitignore);
  assert.strictEqual(ignorado(p.raiz), true);
  desinstalar(p.raiz, p.opciones);
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);

  const q = preparar(); // sin repositorio al instalar
  const { dir } = instalar(q.raiz, q.opciones);
  assert.deepStrictEqual(revisar(dir).problemas, []);
  bien(git(q.raiz, 'init', '-q'));
  assert.match(revisar(dir).problemas.join(), /git does not ignore/);
  instalar(q.raiz, q.opciones);
  assert.deepStrictEqual(revisar(dir).problemas, []);
});


test('avisa si otra rama trae ese archivo', async () => {
  const p = conRepo({ ajustes: '{}' });
  bien(git(p.raiz, 'add', '-f', LOCAL));
  const arbol = bien(git(p.raiz, 'write-tree')).salida.trim();
  const quien = { GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x' };
  Object.assign(process.env, quien);
  try {
    const commit = bien(git(p.raiz, 'commit-tree', arbol, '-m', 'x')).salida.trim();
    bien(git(p.raiz, 'update-ref', 'refs/heads/otra', commit));
  } finally { for (const k of Object.keys(quien)) delete process.env[k]; }
  fs.rmSync(path.join(p.raiz, '.git', 'index'));
  const r = (await correr(p, 'instalar', p.raiz));
  assert.match(r.texto, /Warning: some branch/);
  assert.match(r.texto, /info.exclude/);
});

test('no usa un git que venga del proyecto', async () => {
  const p = conRepo();
  fs.writeFileSync(path.join(p.raiz, 'git.exe'), '');
  const { PATH } = process.env;
  process.env.PATH = `${p.raiz};${PATH}`;
  try { assert.doesNotMatch((await correr(p, 'instalar', p.raiz)).texto, /Warning/); } finally { process.env.PATH = PATH; }
  assert.strictEqual(ignorado(p.raiz), true);
});

// ---- siempre se puede desinstalar ----


test('desinstalar dice qué ajustes siguen llamando a Torbyn y no toca los de usuario', async () => {
  const p = instalado();
  const local = path.join(p.raiz, '.claude', 'settings.local.json');
  const deUsuario = path.join(p.usuario, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(deUsuario), { recursive: true });
  fs.copyFileSync(local, deUsuario);
  const compartido = path.join(p.raiz, '.claude', 'settings.json');
  fs.writeFileSync(compartido, `// nota\n${fs.readFileSync(local, 'utf8')}`);
  const antes = [deUsuario, compartido].map((f) => fs.readFileSync(f, 'utf8'));
  for (const [codigoDe, texto] of [[0, /Only partly removed/], [1, /still call Torbyn/]]) {
    const r = (await correr(p, 'desinstalar', p.raiz));
    assert.strictEqual(r.codigo, codigoDe, r.texto);
    assert.match(r.texto, texto);
    for (const f of [deUsuario, compartido]) assert.ok(r.texto.includes(f), r.texto);
  }
  assert.deepStrictEqual([deUsuario, compartido].map((f) => fs.readFileSync(f, 'utf8')), antes);
});


const AJENO = { matcher: 'Bash', hooks: [{ type: 'command', command: 'otro.exe', args: ['proyectos\\0123456789abcdef\\hook.cmd'] }] };

test('sin %LOCALAPPDATA%\\TorbynCore, desinstalar quita los hooks de Torbyn y solo esos', async () => {
  const original = { model: 'x', hooks: { PreToolUse: [AJENO] }, permissions: { deny: ['Read(x)'] } };
  const p = instalado({ ajustes: JSON.stringify(original) });
  fs.rmSync(p.datos, { recursive: true });
  assert.strictEqual((await correr(p, 'desinstalar', p.raiz)).codigo, 0);
  assert.deepStrictEqual(leerJson(p.local), original);
  assert.ok(!fs.existsSync(p.datos)); // no los vuelve a crear
  assert.throws(() => desinstalar(p.raiz, { datos: p.datos }), codigo('no-instalado'));
});

// Mueve o copia settings.local.json a settings.json, con un hook ajeno dentro.
function aCompartido(p, como) {
  const compartido = path.join(path.dirname(p.local), 'settings.json');
  const a = leerJson(p.local);
  a.model = 'compartido';
  a.hooks.PreToolUse.unshift(AJENO);
  fs.writeFileSync(compartido, JSON.stringify(a));
  if (como === 'mover') fs.rmSync(p.local);
  return compartido;
}
const LIMPIO = { hooks: { PreToolUse: [AJENO] }, model: 'compartido' };

test('hooks de Torbyn en settings.json: se avisa, y desinstalar los quita aunque falten los datos', async () => {
  for (const como of ['mover', 'copiar']) {
    for (const sinDatos of [false, true]) {
      const p = instalado();
      const compartido = aCompartido(p, como);
      assert.match(revisar(p.dir).problemas.join(' '), /settings\.json has Torbyn hooks/);
      if (sinDatos) fs.rmSync(p.datos, { recursive: true });
      assert.match((await correr(p, 'desinstalar', p.raiz)).texto, /settings\.json/);
      assert.deepStrictEqual(leerJson(compartido), LIMPIO, como);
      assert.ok(!fs.existsSync(p.local));
    }
  }
});

test('volver a instalar los quita de settings.json, no los da por buenos', () => {
  for (const como of ['mover', 'copiar']) {
    const p = instalado();
    const compartido = aCompartido(p, como);
    instalar(p.raiz, p.opciones);
    assert.deepStrictEqual(leerJson(compartido), LIMPIO, como);
    assert.deepStrictEqual(revisar(p.dir), { ok: true, problemas: [] });
  }
});

test('un settings.json sin hooks de Torbyn, o que no se entiende, no se toca', () => {
  for (const texto of ['{ "hooks": {"PreToolUse":[]},  "permissions":{"deny":["Edit(/.claude/settings*.json)"]} }', '{ roto']) {
    const p = instalado();
    const compartido = path.join(path.dirname(p.local), 'settings.json');
    fs.writeFileSync(compartido, texto);
    desinstalar(p.raiz, { datos: p.datos });
    assert.strictEqual(fs.readFileSync(compartido, 'utf8'), texto);
  }
});

test('un package.json con "type":"module" por encima de los datos no para el hook', () => {
  const encima = util.carpetaTemporal();
  const p = preparar({ datos: path.join(encima, 'TorbynCore') });
  fs.writeFileSync(path.join(encima, 'package.json'), '{"type":"module"}');
  const q = { ...p, ...instalar(p.raiz, p.opciones) };
  assert.strictEqual(pwd(q).codigo, 0);
  assert.deepStrictEqual(revisar(q.dir), { ok: true, problemas: [] });
});

// ---- N5, en el hook ----

test('lo de más de 2 MB se niega y queda anotado, también un Write', () => {
  const p = util.proyecto();
  const content = 'x'.repeat(2.1 * 1024 * 1024);
  for (const [tool, input] of [['Write', { file_path: path.join(p.raiz, 'a.txt'), content }], ['Bash', { command: `echo ${content}` }]]) {
    const r = util.correrHook(p.dir, util.evento(tool, input, { cwd: p.raiz }));
    assert.strictEqual(r.codigo, 2, tool);
    assert.match(r.stderr, /Split it into parts/);
    const [e] = registro.leer(p.dir);
    assert.strictEqual(e.decision.aplicada, 'bloqueada');
    assert.ok(JSON.stringify(e).length < 2000);
  }
});

// ---- Versión ----

test('al instalar se comprueba la versión de Node', () => {
  const p = preparar();
  assert.throws(() => instalar(p.raiz, { ...p.opciones, versionNode: '18.20.4' }), (e) => codigo('version')(e) && /Node 18\.20\.4.*20 or later/.test(e.message));
  assert.ok(!fs.existsSync(p.local));
  instalar(p.raiz, { ...p.opciones, versionNode: '20.0.0' });
});

test('la línea que dejaron las versiones anteriores en info/exclude se reconoce y se quita', () => {
  const p = conRepo();
  const antes = fs.readFileSync(p.exclude);
  instalar(p.raiz, p.opciones);
  const nuevo = fs.readFileSync(p.exclude, 'utf8');
  assert.match(nuevo, /# Torbyn: hooks for this computer only/);
  const viejo = nuevo.replace(/# Torbyn: [^\n]*/, '# Torbyn: hooks de este equipo. La siguiente línea se quita al desinstalar.');
  fs.writeFileSync(p.exclude, viejo);
  instalar(p.raiz, p.opciones);
  assert.strictEqual(fs.readFileSync(p.exclude, 'utf8'), viejo); // no se repite
  desinstalar(p.raiz, { datos: p.datos });
  assert.deepStrictEqual(fs.readFileSync(p.exclude), antes);
});
