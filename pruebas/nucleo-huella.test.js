'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { montar, nucleo, evento } = require('./nucleo-util');
const { carpetaTemporal } = require('./util');

const P = montar();
const ctx = { raiz: P.raiz, proyectoId: '0123456789abcdef', usuario: P.usuario };
const h = (tool, input, extra) => nucleo.huella(evento(tool, input, { cwd: P.raiz, ...extra }), ctx);
const o = (command, extra, tool = 'Bash') => h(tool, { command }, extra);
const nombres = (x) => x.archivos.map((a) => path.relative(P.raiz, a.ruta).replace(/\\/g, '/'));

test('forma del resultado', () => {
  const x = o('npm test');
  assert.match(x.id, /^[0-9a-f]{64}$/);
  assert.match(x.base, /^[0-9a-f]{64}$/);
  assert.match(x.incompleta, /ejecuta código que no se ha listado/);
  assert.strictEqual(o('cat no-existe').incompleta, null);
});

test('el subagente cambia id, no base', () => {
  const principal = o('npm test');
  const a = o('npm test', { agent_id: 'sub-a' });
  assert.strictEqual(o('npm test', { agent_id: 'sub-a' }).id, a.id);
  assert.strictEqual(new Set([principal.id, a.id, o('npm test', { agent_id: 'sub-b' }).id]).size, 3);
  assert.strictEqual(a.base, principal.base);
});

test('editar lo que la orden ejecuta cambia id, no base, y cambios lo nombra', () => {
  P.escribir('zona/t1.js', '1');
  P.escribir('zona/app/index.js', '1');
  P.escribir('zona/t4.bat', 'rem 1');
  P.escribir('zona/test.js', '1');
  P.escribir('zona/t3.js', '1');
  const casos = [
    ['Bash', 'cd zona && node t1.js', 'zona/t1.js'],
    ['Bash', 'node zona/app', 'zona/app/index.js'],
    ['PowerShell', 'cmd /c zona\\t4', 'zona/t4.bat'],
    ['Bash', 'npm --prefix zona test', 'zona/test.js'],
    ['Bash', 'node zona/t3".js"', 'zona/t3.js'],
    ['Bash', "bash -c 'node zona/t1.js'", 'zona/t1.js'],
    ['Monitor', 'node zona/t1.js', 'zona/t1.js'],
    ['PowerShell', 'Set-Location zona; node t1.js', 'zona/t1.js'],
  ];
  for (const [tool, orden, archivo] of casos) {
    const antes = o(orden, undefined, tool);
    assert.strictEqual(o(orden, undefined, tool).id, antes.id, `estable: ${orden}`);
    const original = fs.readFileSync(path.join(P.raiz, archivo), 'utf8');
    P.escribir(archivo, `${original} cambiado`);
    const despues = o(orden, undefined, tool);
    assert.notStrictEqual(despues.id, antes.id, orden);
    assert.strictEqual(despues.base, antes.base, orden);
    assert.deepStrictEqual(nucleo.cambios(antes.archivos, despues.archivos), [path.join(P.raiz, archivo)], orden);
    P.escribir(archivo, original);
    assert.strictEqual(o(orden, undefined, tool).id, antes.id, `vuelve: ${orden}`);
  }
});

test('manifiestos', () => {
  P.escribir('package.json', '{}');
  P.escribir('Makefile', 'a:\n');
  assert.ok(nombres(o('npm run build')).includes('package.json'));
  assert.ok(nombres(o('make a')).includes('Makefile'));
});

test('qué entra: description, timeout y sesión', () => {
  const a = h('mcp__x__crear', { title: 'x', description: 'uno' });
  const b = h('mcp__x__crear', { title: 'x', description: 'dos' });
  assert.notStrictEqual(a.id, b.id);
  assert.notStrictEqual(a.base, b.base);
  for (const tool of ['Bash', 'PowerShell']) {
    const c = h(tool, { command: 'npm test', description: 'uno' });
    assert.deepStrictEqual(h(tool, { command: 'npm test', description: 'dos' }), c);
  }
  const base = h('Bash', { command: 'npm test' });
  assert.notStrictEqual(h('Bash', { command: 'npm test', timeout: 5 }).base, base.base);
  assert.notStrictEqual(o('npm test', { session_id: 'otra' }).base, base.base);
  assert.notStrictEqual(nucleo.huella(evento('Bash', { command: 'npm test' }, { cwd: P.raiz }), { ...ctx, proyectoId: 'f' }).base, base.base);
  assert.strictEqual(o('npm test', { tool_use_id: 'otro' }).id, base.id);
  assert.deepStrictEqual(h('Write', { file_path: path.join(P.raiz, 'zona', 't1.js'), content: 'x' }).archivos, []);
});

test('git y listar no recorren carpetas', () => {
  P.escribir('src/a.js', '1');
  for (const orden of ['git add .', 'git -C src add .', 'ls src', 'cd src']) {
    const antes = o(orden);
    P.escribir('src/a.js', `${Math.random()}`);
    assert.strictEqual(o(orden).id, antes.id, orden);
    assert.deepStrictEqual(antes.archivos, [], orden);
  }
  assert.ok(nombres(o('node --test src/')).includes('src/a.js'));
});

test('600 archivos: mismo id en dos pasadas, 500 cubiertos en orden y incompleta', () => {
  for (let i = 0; i < 600; i += 1) P.escribir(`muchos/f${String(i).padStart(3, '0')}.txt`, `${i}`);
  P.escribir('muchos/node_modules/x.js');
  P.escribir('muchos/.git/config');
  const a = o('pytest muchos');
  const b = o('pytest muchos');
  assert.strictEqual(a.id, b.id);
  assert.strictEqual(a.archivos.length, 500);
  assert.strictEqual(nombres(a)[499], 'muchos/f499.txt');
  assert.match(a.incompleta, /cobertura incompleta/);
});

test('carpeta fuera no se recorre; variables y comodines dejan la cobertura incompleta', () => {
  const fuera = carpetaTemporal();
  fs.writeFileSync(path.join(fuera, 'x.js'), '1');
  const x = o(`node --test ${fuera.replace(/\\/g, '/')}`);
  assert.deepStrictEqual(x.archivos, []);
  assert.match(x.incompleta, /fuera del proyecto/);
  for (const orden of ['node $GUION', 'node zona/*.js', 'echo $(date)']) assert.ok(o(orden).incompleta, orden);
});

test('cambios: añadidas, quitadas y distintas', () => {
  const a = [{ ruta: 'C:\\a', sha256: '1' }, { ruta: 'C:\\b', sha256: '1' }];
  const d = [{ ruta: 'C:\\A', sha256: '1' }, { ruta: 'C:\\b', sha256: '2' }, { ruta: 'C:\\c', sha256: '1' }];
  assert.deepStrictEqual(nucleo.cambios(a, d), ['C:\\b', 'C:\\c']);
  assert.deepStrictEqual(nucleo.cambios(d, []), ['C:\\A', 'C:\\b', 'C:\\c']);
});
