'use strict';
// Se pregunta antes de vaciar un archivo, quitarle casi todo o cambiar uno del que no se guarda copia. Lo demás se edita sin preguntas.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const util = require('./util');
const { montar } = require('./nucleo-util');
const { MAX_COPIA } = require('../estado/texto');

const CODIGO = Array.from({ length: 200 }, (_, i) => `export const valor${i} = calcular(${i}, 'texto ${i}');`).join('\n') + '\n';
const OTRO = CODIGO.replace(/.+/g, (_, i) => `// nada que ver ${i}`);
const P = montar();
let n = 0;
// Decisión sobre un archivo que ya existe con ese contenido.
function cambia(antes, herramienta, entrada, nombre = `f${++n}.js`) {
  const f = P.escribir(nombre, antes);
  return P.decidir(herramienta, { [herramienta === 'NotebookEdit' ? 'notebook_path' : 'file_path']: f, ...entrada });
}
const pregunta = (r, que) => assert.deepStrictEqual([r.decision, r.regla], ['pedir', 'fijo:vaciar'], que);
const pasa = (r, que) => assert.strictEqual(r.decision, 'permitir', `${que}: ${r.motivo}`);
const ed = (old_string, new_string, mas) => ({ old_string, new_string, ...mas });

test('dejarlo vacío o sin casi nada pregunta', () => {
  for (const content of ['', ' \n\t\n', 'x\n', CODIGO.slice(0, 300), OTRO]) pregunta(cambia(CODIGO, 'Write', { content }), JSON.stringify(content.slice(0, 20)));
  pregunta(cambia('hola', 'Write', { content: '' }), 'pequeño');
  pregunta(cambia(CODIGO, 'Edit', ed(CODIGO, '')), 'Edit');
  pregunta(cambia(CODIGO.replace(/\n/g, '\r\n'), 'Edit', ed(CODIGO, OTRO)), 'con saltos de Windows');
  pregunta(cambia('todo “esto” va fuera', 'Edit', ed('todo "esto" va fuera', '')), 'con otras comillas');
  pregunta(cambia('a\n'.repeat(50), 'Edit', ed('a', '', { replace_all: true })), 'todas las veces');
  const medio = CODIGO.length / 2;
  pregunta(cambia(CODIGO, 'MultiEdit', { edits: [ed(CODIGO.slice(0, medio), ''), ed(CODIGO.slice(medio), '')] }), 'a trozos en una llamada');
  pregunta(cambia(Buffer.from(`\ufeff${CODIGO}`, 'utf16le'), 'Write', { content: '' }), 'UTF-16');
  pregunta(cambia(`var a=1;${'f(b,c);g("d e");'.repeat(300)}`, 'Write', { content: 'var a=1;' }), 'en una sola línea');
});

test('las ediciones corrientes siguen sin preguntas', () => {
  for (const [que, content] of [['igual', CODIGO], ['una línea', CODIGO.replace('calcular(7,', 'calcular(8,')], ['la mitad', CODIGO.slice(0, CODIGO.length / 2)], ['sangría', CODIGO.replace(/^/gm, '    ')], ['saltos', CODIGO.replace(/\n/g, '\r\n')], ['el doble', CODIGO + OTRO]]) pasa(cambia(CODIGO, 'Write', { content }), que);
  pasa(cambia('{"version":1}', 'Write', { content: '{"version":2}' }), 'pequeño, cambiado entero');
  pasa(cambia(`var a=1;${'f(b,c);g("d e");'.repeat(300)}`, 'Edit', ed('a=1', 'a=2')), 'una sola línea larga');
  pasa(cambia(`${'“uno” '.repeat(3)}\n`.repeat(60) + 'fin "x"', 'Edit', ed('fin “x”', 'fin')), 'otras comillas en el resto');
  pasa(cambia(CODIGO, 'Edit', ed('no está', '')), 'lo que busca no está: la herramienta falla sola');
  pasa(cambia(CODIGO, 'Edit', ed(CODIGO.slice(0, 400), '')), 'quitar unas líneas');
  for (const antes of ['', '\n\n']) { pasa(cambia(antes, 'Write', { content: '' }), 'ya vacío'); pasa(cambia(antes, 'Write', { content: CODIGO }), 'rellenar uno vacío'); }
  pasa(P.decidir('Write', { file_path: path.join(P.raiz, 'no-existe.js'), content: '' }), 'nuevo');
});

test('un cuaderno cuenta por lo que hay en sus celdas', () => {
  const cuaderno = (...celdas) => JSON.stringify({ cells: celdas.map((source, i) => ({ id: `c${i}`, cell_type: 'code', source: [source], outputs: [{ text: 'salida '.repeat(500) }] })), nbformat: 4 });
  const con = (antes, e) => cambia(antes, 'NotebookEdit', e, `n${++n}.ipynb`);
  pregunta(con(cuaderno(CODIGO), { cell_id: 'c0', edit_mode: 'delete', new_source: '' }), 'la única celda');
  pregunta(con(cuaderno(CODIGO, 'x = 1'), { cell_id: 'c0', new_source: '' }), 'la que lo tiene casi todo');
  pasa(con(cuaderno(CODIGO, CODIGO), { cell_id: 'c1', edit_mode: 'delete', new_source: '' }), 'una de dos');
  pasa(con(cuaderno(CODIGO), { cell_id: 'c0', edit_mode: 'insert', new_source: '' }), 'añadir');
});

test('si no se puede guardar una copia antes, cualquier cambio pregunta', () => {
  const linea = `${'x'.repeat(99)}\n`;
  const justo = linea.repeat(Math.floor(MAX_COPIA / 100));
  pasa(cambia(`${justo.slice(0, -100)}fin\n`, 'Edit', ed('fin', 'final'), 'justo.txt'), 'cabe');
  pregunta(cambia(`${justo}${linea}fin\n`, 'Edit', ed('fin', 'final'), 'grande.txt'), 'no cabe');
  const f = P.escribir('cerrado.js', CODIGO);
  const real = fs.readFileSync;
  fs.readFileSync = (r, ...a) => { if (r === f) throw Object.assign(new Error('x'), { code: 'EBUSY' }); return real(r, ...a); };
  try { pregunta(P.decidir('Edit', { file_path: f, ...ed('a', 'b') }), 'no se puede leer'); } finally { fs.readFileSync = real; }
});

test('no quita lo que ya se bloqueaba o preguntaba por otra regla', () => {
  assert.strictEqual(cambia('{"a":1}', 'Write', { content: '' }, 'package.json').regla, 'ejecucion-diferida');
  assert.strictEqual(cambia('X=1', 'Write', { content: '' }, '.env').regla, 'secretos');
});

test('con el hook de verdad: espera, no se copia nada, y si se aprueba pasa una vez con su copia', () => {
  const p = util.proyecto();
  const f = path.join(p.raiz, 'a.js');
  fs.writeFileSync(f, CODIGO);
  const ev = () => util.evento('Write', { file_path: f, content: '' }, { cwd: p.raiz });
  const copias = () => (fs.existsSync(path.join(p.dir, 'copias')) ? fs.readdirSync(path.join(p.dir, 'copias')) : []);
  assert.match(util.correrHook(p.dir, ev()).motivo, /it leaves the file empty/);
  assert.deepStrictEqual(copias(), []);
  const cola = util.abrirCola(p.dir);
  cola.aprobar(cola.listar()[0].id, { canal: 'terminal' });
  const bien = util.correrHook(p.dir, ev());
  assert.deepStrictEqual([bien.codigo, bien.stdout], [0, '']);
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'copias', copias()[0]), 'utf8'), CODIGO);
  assert.match(util.correrHook(p.dir, ev()).motivo, /it leaves the file empty/);
});
