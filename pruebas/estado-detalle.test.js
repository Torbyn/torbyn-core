'use strict';
// Lo que se anota de cada acción. Regla: lo que no se sabe se dice, nunca se estima.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { contar, detallar } = require('../estado/detalle');
const registro = require('../estado/registro');
const util = require('./util');

test('contar: lo mismo que git, comprobado a fuerza bruta', () => {
  assert.deepStrictEqual(contar('', 'a\nb\n'), { anade: 2, quita: 0 });
  assert.deepStrictEqual(contar('a\r\nb\r\n', 'a\nb\n'), { anade: 0, quita: 0 });
  assert.deepStrictEqual(contar('a\nb\nc\n', 'a\nX\nc\nd\n'), { anade: 2, quita: 1 });
  const comun = (a, b) => { // subsecuencia común más larga, de libro
    const t = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
    return t[a.length][b.length];
  };
  let semilla = 1;
  const azar = (n) => { semilla = (semilla * 48271) % 2147483647; return semilla % n; };
  for (let i = 0; i < 400; i++) {
    const [a, b] = [0, 1].map(() => Array.from({ length: azar(12) }, () => 'abc'[azar(3)]));
    const c = comun(a, b);
    assert.deepStrictEqual(contar(a.join('\n') + (a.length ? '\n' : ''), b.join('\n') + (b.length ? '\n' : '')), { anade: b.length - c, quita: a.length - c }, `${a}|${b}`);
  }
  const muchas = (x) => Array.from({ length: 4000 }, (_, i) => `${x}${i}`).join('\n');
  assert.strictEqual(contar(muchas('a'), muchas('b')), null);
});

function montar() {
  const raiz = util.carpetaTemporal();
  const f = path.join(raiz, 'a.txt');
  const ver = (herramienta, entrada, r = { decision: 'permitir', regla: 'editar-proyecto' }, extra = {}) => detallar({
    herramienta, entrada, r, h: { archivos: [], incompleta: null }, destino: entrada.file_path ?? null, ...extra,
  });
  return { raiz, f, ver };
}

test('escribir y editar: crea o cambia, líneas y copia', () => {
  const { f, ver } = montar();
  const nuevo = ver('Write', { file_path: f, content: '1\n2\n3\n' });
  assert.deepStrictEqual([nuevo.archivos.lista[0].hace, nuevo.lineas, nuevo.deshacer.estado], ['crea', { anade: 3, quita: 0 }, 'si']);
  assert.match(nuevo.deshacer.porque, /no existe todavía/);
  fs.writeFileSync(f, '1\r\n2\r\n3\r\n');
  const cambia = ver('Edit', { file_path: f, old_string: '2\n', new_string: 'dos\ndos y medio\n' });
  assert.deepStrictEqual([cambia.archivos.lista[0].hace, cambia.lineas], ['cambia', { anade: 2, quita: 1 }]);
  assert.match(cambia.deshacer.porque, /guarda una copia/);
  assert.deepStrictEqual(ver('MultiEdit', { file_path: f, edits: [{ old_string: '1', new_string: 'uno' }, { old_string: 'uno', new_string: 'UNO' }] }).lineas, { anade: 1, quita: 1 });
});

test('lo que no es fiable no se cuenta, y dice por qué', () => {
  const { f, ver } = montar();
  fs.writeFileSync(f, 'x\nx\n');
  const porque = (...a) => ver(...a).lineas.porque;
  assert.match(porque('Edit', { file_path: f, old_string: 'no está', new_string: 'y' }), /no está tal cual/);
  assert.match(porque('Edit', { file_path: f, old_string: 'x', new_string: 'y' }), /no está tal cual/); // dos veces: Claude Code lo rechaza
  assert.deepStrictEqual(ver('Edit', { file_path: f, old_string: 'x', new_string: 'y', replace_all: true }).lineas, { anade: 2, quita: 2 });
  assert.match(porque('NotebookEdit', { file_path: f, new_source: 'y' }), /cuaderno/);
  assert.match(porque('Write', { file_path: f, content: 'a' }, undefined, { sinContenido: true }), /no se revisó/);
  assert.match(porque('Bash', { command: 'node x.js' }), /no ve qué líneas/);
  assert.match(porque('mcp__a__b', {}), /no ve qué líneas/);
  fs.writeFileSync(f, Buffer.from([1, 0, 2]));
  assert.match(porque('Write', { file_path: f, content: 'a' }), /no es un archivo de texto/);
  fs.writeFileSync(f, 'a'.repeat(1024 * 1024 + 1));
  assert.match(porque('Write', { file_path: f, content: 'a' }), /demasiado grande/);
});

test('deshacer: solo dice sí cuando es verdad', () => {
  const { f, ver } = montar();
  const estado = (h, e, decision, regla) => ver(h, e, { decision, regla }).deshacer.estado;
  assert.strictEqual(estado('Read', { file_path: f }, 'permitir', 'leer-proyecto'), 'no-cambia');
  assert.strictEqual(estado('Bash', { command: 'git status' }, 'permitir', 'ordenes-de-lectura'), 'no-cambia');
  assert.strictEqual(estado('Bash', { command: 'mkdir -p a' }, 'permitir', 'ordenes-de-lectura'), 'no-se-sabe');
  assert.strictEqual(estado('Bash', { command: 'git status' }, 'permitir', 'mi-regla'), 'no-se-sabe');
  assert.strictEqual(estado('Bash', { command: 'rm a.txt' }, 'pedir', 'borrar-o-reescribir'), 'no');
  assert.strictEqual(estado('Bash', { command: 'git push' }, 'pedir', 'enviar-o-desplegar'), 'no');
  for (const o of ['node x.js', 'npm test', './guion.sh', 'python b.py']) assert.strictEqual(estado('Bash', { command: o }, 'pedir', 'por-defecto'), 'no-se-sabe', o);
  assert.strictEqual(estado('mcp__a__b', {}, 'pedir', 'por-defecto'), 'no-se-sabe');
  assert.strictEqual(ver('mcp__a__b', {}).archivos.total, null);
  fs.writeFileSync(f, Buffer.alloc(5 * 1024 * 1024 + 1));
  assert.strictEqual(estado('Write', { file_path: f, content: '' }, 'permitir', 'editar-proyecto'), 'no');
});

test('el hook lo anota en el evento y en la cola, con la copia, y sin guardar el contenido', () => {
  const p = util.proyecto();
  const correr = (tool, input) => util.correrHook(p.dir, util.evento(tool, input, { cwd: p.raiz }));
  const f = path.join(p.raiz, 'a.txt');
  fs.writeFileSync(f, 'antes\n');
  correr('Write', { file_path: f, content: 'SECRETO\ndos\n' });
  const [e] = registro.leer(p.dir);
  assert.deepStrictEqual(e.accion.detalle.lineas, { anade: 2, quita: 1 });
  assert.strictEqual(fs.readFileSync(e.accion.detalle.copia, 'utf8'), 'antes\n');
  assert.doesNotMatch(JSON.stringify(e), /SECRETO/);
  fs.writeFileSync(path.join(p.raiz, 't.js'), '1');
  correr('Bash', { command: 'node t.js' });
  const [s] = util.abrirCola(p.dir).listar();
  assert.deepStrictEqual(s.detalle.archivos.lista.map((a) => a.ruta), [path.join(p.raiz, 't.js')]);
  assert.strictEqual(s.detalle.deshacer.estado, 'no-se-sabe');
  assert.match(s.detalle.incompleta, /no se ha listado/);
});
