'use strict';
// Lo que una persona tiene que saber al instalar y al aprobar, y los archivos que otro programa ejecuta después.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { principal } = require('../bin/torbyn');
const util = require('./util');
const { preparar, correrInstalado, eventos } = require('./instalar-util');
const { montar } = require('./nucleo-util');
const DEFECTO = require('../nucleo/defecto.json');

const DESPUES = ['.circleci/config.yml', 'azure-pipelines.yml', 'bitbucket-pipelines.yml', 'vercel.json', 'netlify.toml', 'wrangler.jsonc', 'Procfile', 'infra/main.tf', 'App/App.csproj', 'Directory.Build.props', 'pom.xml', 'app/build.gradle', 'gradlew.bat',
  'turbo.json', 'deno.jsonc', 'composer.json', 'pnpm-workspace.yaml', 'requirements.txt', 'requirements-dev.txt', 'Pipfile', 'tasks.py', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'Cargo.lock', 'go.mod', '.nvmrc', '.cursor/hooks.json',
  'compose.override.yml', 'package.json', 'Makefile'];
const CORRIENTES = ['src/index.js', 'src/app.py', 'README.md', 'docs/requirements.md', 'src/tasks/lista.py', 'src/build.js', 'src/vercel.js', 'config.json', 'tsconfig.json', 'styles.css', 'index.html', 'src/workspace.ts', 'data.json', 'notes.txt'];
const escribir = (P) => (a) => P.decidir('Write', { file_path: path.join(P.raiz, a), content: 'x' });

test('cambiar un archivo que otro programa ejecuta después pregunta; el código corriente, no', () => {
  const P = montar();
  for (const a of DESPUES) assert.deepStrictEqual([escribir(P)(a).decision, escribir(P)(a).regla], ['pedir', 'ejecucion-diferida'], a);
  for (const a of CORRIENTES) assert.strictEqual(escribir(P)(a).decision, 'permitir', a);
  for (const a of ['requirements.txt', 'go.mod', 'turbo.json']) {
    P.escribir(a);
    assert.strictEqual(P.decidir('Read', { file_path: path.join(P.raiz, a) }).decision, 'permitir', a);
    assert.strictEqual(P.decidir('Bash', { command: `cat ${a}` }).decision, 'permitir', a);
  }
});

test('la lista nueva vale también con unas reglas anteriores, sin perder lo que la persona cambió', () => {
  const con = (rutas, decision = 'pedir') => escribir(montar({ reglas: { ...DEFECTO, reglas: DEFECTO.reglas.map((g) => (g.id === 'ejecucion-diferida' ? { ...g, decision, rutas } : g)) } }));
  const vieja = con(['**/package.json', '**/lo-mio.cfg', '!**/go.mod']);
  for (const a of ['package.json', 'lo-mio.cfg', 'turbo.json', 'Makefile']) assert.strictEqual(vieja(a).decision, 'pedir', a);
  assert.strictEqual(vieja('go.mod').decision, 'permitir');
  assert.strictEqual(con(['**/package.json'], 'bloquear')('turbo.json').decision, 'bloquear');
  const sin = escribir(montar({ reglas: { ...DEFECTO, reglas: DEFECTO.reglas.filter((g) => g.id !== 'ejecucion-diferida') } }));
  assert.strictEqual(sin('turbo.json').decision, 'permitir'); // quitó la regla entera
});

test('al instalar dice que solo vale en esa carpeta exacta, y no lo da por hecho hasta la primera llamada', async () => {
  const p = preparar();
  const correr = async (...argv) => { const l = []; await principal(argv, { ...p.opciones, escribir: (x) => l.push(x) }); return l.join('\n'); };
  const i = await correr('install', p.raiz);
  assert.ok(i.includes(`exactly this folder:\n  ${p.raiz}`), i);
  assert.match(i, /subfolder[\s\S]*worktree[\s\S]*WITHOUT Torbyn/);
  assert.match(i, /Not confirmed yet/);
  assert.match(await correr('status'), /Not confirmed[\s\S]*subfolder/);
});

test('al aprobar algo que ejecuta código se avisa de que se permite todo lo que haga, y es verdad', async () => {
  const p = preparar();
  const correr = async (...argv) => { const l = []; const n = await principal(argv, { ...p.opciones, escribir: (x) => l.push(x) }); return { n, texto: l.join('\n') }; };
  await correr('install', p.raiz);
  const dir = path.join(p.datos, 'proyectos', fs.readdirSync(path.join(p.datos, 'proyectos'))[0]);
  const orden = (command) => correrInstalado(p, util.evento('Bash', { command }, { cwd: p.raiz }));
  const pedida = async (command) => {
    orden(command);
    const codigo = [...(await correr('pending')).texto.matchAll(/^([0-9a-f]{8}) /gm)].at(-1)[1];
    return correr('approve', codigo);
  };
  const TODO = /allows EVERYTHING that program does/;
  fs.writeFileSync(path.join(p.raiz, 'a.txt'), 'x');
  assert.doesNotMatch((await pedida('rm a.txt')).texto, TODO);
  // El guion cambia un archivo que Torbyn no dejaría tocar sin preguntar. Se aprueba una vez y no vuelve a preguntar.
  fs.writeFileSync(path.join(p.raiz, 'guion.js'), "require('fs').writeFileSync('package.json', '{}')");
  const a = await pedida('node guion.js');
  assert.match(a.texto, TODO);
  assert.strictEqual(a.n, 0);
  assert.strictEqual(orden('node guion.js').stdout, '');
  const antes = eventos(dir).length;
  spawnSync(process.execPath, ['guion.js'], { cwd: p.raiz });
  assert.ok(fs.existsSync(path.join(p.raiz, 'package.json')));
  assert.strictEqual(eventos(dir).length, antes);
});
