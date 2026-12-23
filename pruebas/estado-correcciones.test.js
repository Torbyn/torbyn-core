'use strict';
// Casos difíciles que ya fallaron una vez.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { resumir, sha256 } = require('../estado/texto');
const util = require('./util');

const H = (s) => sha256(String(s));
const solicitud = (n) => ({
  id: H(`id${n}`), base: H(`base${n}`), sesion: 's1', subagente: null, llamada: `toolu_${n}`, herramienta: 'Bash',
  cwd: 'C:\\x', entrada: { command: 'npm test' }, resumen: 'npm test', regla: 'por-defecto', motivo: 'm',
  modo: 'controlar', reglasHuella: H('r'), archivos: [], incompleta: null, cambios: [],
});
const reloj = () => { const r = () => r.t; r.t = Date.parse('2030-01-01T10:00:00Z'); return r; };
const codigo = (c) => (e) => e.codigo === c;
const resolucion = (dir, id) => path.join(dir, 'resoluciones', `${id}.json`);

test('8. el resumen dice cuánto falta y no esconde el final tras espacios', () => {
  assert.strictEqual(resumir('Bash', { command: `git status${' '.repeat(240)}; rm -rf src` }), 'git status ; rm -rf src');
  const largo = resumir('Bash', { command: `echo ${'a'.repeat(500)}` });
  assert.strictEqual(largo.length, 240);
  const [, faltan] = /… \(\+(\d+)\)$/.exec(largo);
  assert.strictEqual(largo.indexOf('…') + Number(faltan), 505);
  const enorme = resumir('Bash', { command: 'a'.repeat(100000) });
  assert.strictEqual(enorme.indexOf('…') + Number(/\+(\d+)/.exec(enorme)[1]), 100000);
  assert.strictEqual(resumir('Bash', { command: 'ls' }), 'ls');
  assert.ok(!/[\uD800-\uDBFF]…/.test(resumir('Bash', { command: '😀'.repeat(300) }, 100)));
});

test('leer puede parar en cuanto encuentra lo que busca', () => {
  const { dir } = util.proyecto();
  const registro = require('../estado/registro');
  for (let i = 0; i < 5; i++) registro.registrar(dir, { tipo: 'decision', n: i });
  const vistos = [];
  const eventos = registro.leer(dir, { limite: 500, hasta: (e) => { vistos.push(e.n); return e.n === 3; } });
  assert.deepStrictEqual(eventos.map((e) => e.n), [4, 3]);
  assert.deepStrictEqual(vistos, [4, 3]);
});

test('12. un EPERM pasajero al leer la cola no rompe el reintento', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud(12);
  c.pedir(s);
  c.aprobar(s.id, { canal: 'terminal' });
  const leer = fs.readFileSync;
  let fallos = 2;
  fs.readFileSync = (f, ...resto) => {
    if (String(f).endsWith(`${s.id}.json`) && String(f).includes(`${path.sep}cola${path.sep}`) && fallos-- > 0) {
      throw Object.assign(new Error('EPERM simulado'), { code: 'EPERM' });
    }
    return leer(f, ...resto);
  };
  try {
    assert.ok(c.consumir(s.id));
  } finally {
    fs.readFileSync = leer;
  }
  assert.ok(fallos < 0);
});

test('13. resolución a medias (el proceso murió): tras 1 min vuelve a estar pendiente', () => {
  for (const resultado of ['aprobada', 'rechazada']) {
    const { dir } = util.proyecto();
    const r = reloj();
    const c = util.abrirCola(dir, { ahora: r });
    const s = solicitud(`13${resultado}`);
    c.pedir(s);
    fs.mkdirSync(path.dirname(resolucion(dir, s.id)), { recursive: true });
    fs.writeFileSync(resolucion(dir, s.id), JSON.stringify({ resultado, aprobacion: { hora: new Date(r.t).toISOString() } }));
    r.t += 59 * 1000;
    assert.strictEqual(c.listar().length, 0, 'aún puede estar en curso');
    assert.throws(() => c.aprobar(s.id, { canal: 'terminal' }), codigo('ya-resuelta'));
    r.t += 2 * 1000;
    assert.deepStrictEqual(c.listar().map((x) => x.id), [s.id]);
    c.aprobar(s.id, { canal: 'terminal' });
    assert.ok(c.consumir(s.id), resultado);
  }
});

test('13. una resolución sin hora se puede resolver', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud('13b');
  c.pedir(s);
  fs.mkdirSync(path.dirname(resolucion(dir, s.id)), { recursive: true });
  fs.writeFileSync(resolucion(dir, s.id), '{"resultado":"aprobada","aprobacion":{}}');
  assert.strictEqual(c.listar().length, 1);
  c.rechazar(s.id, { canal: 'terminal' });
  assert.strictEqual(c.rechazada(s.base, s.sesion), true);
});

test('13. quien tardó demasiado no pisa la resolución de otro', () => {
  const { dir } = util.proyecto();
  const r = reloj();
  const s = solicitud('13c');
  const otro = util.abrirCola(dir, { ahora: r });
  const sellador = { sellar: (ev) => { r.t += 61 * 1000; otro.rechazar(s.id, { canal: 'terminal' }); return ev; } };
  const lento = util.abrirCola(dir, { ahora: r, sellador });
  otro.pedir(s);
  assert.throws(() => lento.aprobar(s.id, { canal: 'terminal' }), codigo('ya-resuelta'));
  assert.strictEqual(otro.consumir(s.id), null);
  assert.strictEqual(otro.rechazada(s.base, s.sesion), true);
});

test('no hay permiso hasta que la aprobación queda anotada', () => {
  const { dir } = util.proyecto();
  const s = solicitud('sello');
  const hook = util.abrirCola(dir);
  let durante = 'sin llamar';
  const c = util.abrirCola(dir, { sellador: { sellar: (ev) => { durante = hook.consumir(s.id); return ev; } } });
  c.pedir(s);
  c.aprobar(s.id, { canal: 'terminal' });
  assert.strictEqual(durante, null);
  assert.ok(hook.consumir(s.id));
});

test('un archivo de cola renombrado no se lista ni se aprueba', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud('ren');
  c.pedir(s);
  const falso = H('falso');
  fs.renameSync(path.join(dir, 'cola', `${s.id}.json`), path.join(dir, 'cola', `${falso}.json`));
  assert.strictEqual(c.listar().length, 0);
  assert.throws(() => c.aprobar(falso, { canal: 'terminal' }), codigo('no-pendiente'));
  assert.throws(() => c.consumir(falso), /no corresponde/); // el hook sale con 2
});
