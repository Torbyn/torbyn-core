'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const cola = require('../estado/cola');
const registro = require('../estado/registro');
const { sha256 } = require('../estado/texto');
const util = require('./util');

const UTIL = path.join(__dirname, 'util.js');
const H = (s) => sha256(String(s));
const solicitud = (n, extra = {}) => ({
  id: H(`id${n}`), base: H(`base${n}`), sesion: 's1', subagente: null, llamada: `toolu_${n}`, herramienta: 'Bash',
  cwd: 'C:\\x', entrada: { command: `npm test ${n}` }, resumen: `npm test ${n}`, regla: 'por-defecto', motivo: 'm',
  modo: 'controlar', reglasHuella: H('r'), archivos: [], incompleta: null, cambios: [], ...extra,
});
const reloj = () => { const r = () => r.t; r.t = Date.parse('2030-01-01T10:00:00Z'); return r; };
const codigo = (c) => (e) => e.codigo === c;

// Lanza n procesos que esperan a una señal común para actuar a la vez; devuelve lo que imprime cada uno.
async function carrera(dir, acciones) {
  const señal = path.join(dir, 'ya');
  const fuente = `
    const fs = require('fs');
    const c = require(${JSON.stringify(UTIL)}).abrirCola(process.argv[1]);
    process.stdout.write('listo\\n');
    while (!fs.existsSync(${JSON.stringify(señal)})) {}
    try { process.stdout.write(JSON.stringify(eval(process.argv[2]) ?? null)); }
    catch (e) { process.stdout.write(JSON.stringify({ error: e.codigo || e.message })); }`;
  const hijos = acciones.map((a) => spawn(process.execPath, ['-e', fuente, dir, a]));
  const salidas = hijos.map(() => '');
  const listos = hijos.map((h, i) => new Promise((ok) => h.stdout.on('data', (d) => { salidas[i] += d; ok(); })));
  const fines = hijos.map((h) => new Promise((ok) => h.on('close', ok)));
  await Promise.all(listos);
  fs.writeFileSync(señal, '');
  await Promise.all(fines);
  fs.rmSync(señal);
  return salidas.map((s) => JSON.parse(s.slice(s.indexOf('\n') + 1)));
}

test('pedir, repetida, listar y aprobar anota el evento', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud(1);
  assert.strictEqual(c.pedir(s), 'nueva');
  assert.strictEqual(c.pedir(s), 'repetida');
  assert.strictEqual(c.listar().length, 1);
  assert.strictEqual(c.consumir(s.id), null);
  const { aprobacion } = c.aprobar(s.id, { canal: 'terminal' });
  assert.strictEqual(aprobacion.canal, 'terminal');
  assert.strictEqual(c.listar().length, 0);
  assert.strictEqual(c.aprobadaPorBase(s.base).id, s.id);
  const [ev] = registro.leer(dir);
  assert.strictEqual(ev.tipo, 'aprobacion');
  assert.strictEqual(ev.decision.aplicada, 'en_cola');
  assert.strictEqual(ev.accion.huella, s.id);
  assert.deepStrictEqual(ev.aprobacion, aprobacion);
  assert.ok(ev.proyecto.id && ev.proyecto.raiz);
  assert.deepStrictEqual(c.consumir(s.id), { aprobacion });
  assert.strictEqual(c.consumir(s.id), null);
  assert.strictEqual(c.aprobadaPorBase(s.base), null);
  assert.throws(() => c.aprobar(s.id, { canal: 'terminal' }), codigo('ya-resuelta'));
  // usado: vuelve a ser nueva y se puede aprobar otra vez
  assert.strictEqual(c.pedir(s), 'nueva');
  c.aprobar(s.id, { canal: 'terminal' });
  assert.ok(c.consumir(s.id));
});

test('10 reintentos a la vez: un solo uso', async () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud(2);
  c.pedir(s);
  c.aprobar(s.id, { canal: 'terminal' });
  const r = await carrera(dir, Array(10).fill(`c.consumir('${s.id}')`));
  assert.strictEqual(r.filter((x) => x && x.aprobacion).length, 1);
  assert.strictEqual(r.filter((x) => x === null).length, 9);
});

test('aprobar y rechazar a la vez en 2 procesos: un solo ganador', async () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  for (let i = 0; i < 8; i++) {
    const s = solicitud(`carrera${i}`);
    c.pedir(s);
    const r = await carrera(dir, [`c.aprobar('${s.id}', {canal:'terminal'})`, `c.rechazar('${s.id}', {canal:'terminal'})`]);
    assert.strictEqual(r.filter((x) => x.aprobacion).length, 1, JSON.stringify(r));
    assert.strictEqual(r.filter((x) => x.error === 'ya-resuelta').length, 1, JSON.stringify(r));
    const eventos = registro.leer(dir, { limite: 100 }).filter((e) => e.accion.huella === s.id);
    assert.strictEqual(eventos.length, 1);
    const gano = r[0].aprobacion ? 'aprobacion' : 'rechazo';
    assert.strictEqual(eventos[0].tipo, gano);
    assert.strictEqual(c.rechazada(s.base, s.sesion), gano === 'rechazo');
    assert.strictEqual(!!c.consumir(s.id), gano === 'aprobacion');
  }
});

test('caducidades: pendiente 24 h, aprobación 30 min', () => {
  const { dir } = util.proyecto();
  const r = reloj();
  const c = util.abrirCola(dir, { ahora: r });
  const a = solicitud(3);
  c.pedir(a);
  r.t += cola.CADUCA_PENDIENTE_MS - 1;
  assert.strictEqual(c.listar().length, 1);
  r.t += 1;
  assert.strictEqual(c.listar().length, 0);
  assert.throws(() => c.aprobar(a.id, { canal: 'terminal' }), codigo('caducada'));
  assert.strictEqual(c.pedir(a), 'nueva');
  c.aprobar(a.id, { canal: 'terminal' });
  r.t += cola.CADUCA_APROBACION_MS;
  assert.strictEqual(c.aprobadaPorBase(a.base), null);
  assert.strictEqual(c.consumir(a.id), null);
  assert.strictEqual(c.pedir(a), 'nueva');
  c.aprobar(a.id, { canal: 'terminal' });
  r.t += cola.CADUCA_APROBACION_MS - 1;
  assert.ok(c.consumir(a.id));
});

test('el rechazo sigue aunque cambie el id; vale solo en su sesión', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud(4);
  c.pedir(s);
  assert.strictEqual(c.rechazar(s.id, { canal: 'terminal' }).aprobacion.caduca, null);
  assert.strictEqual(c.sustituir(s.id, { ...s, id: H('otro') }), 'nueva');
  assert.strictEqual(c.rechazada(s.base, 's1'), true);
  assert.strictEqual(c.rechazada(s.base, 's2'), false);
  assert.strictEqual(registro.leer(dir)[0].decision.aplicada, 'rechazada');
});

test('sustituir quita la aprobación vieja y pide la nueva', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  const s = solicitud(5);
  c.pedir(s);
  c.aprobar(s.id, { canal: 'terminal' });
  const n = { ...s, id: H('nuevo5'), cambios: ['C:\\x\\a.js'] };
  assert.strictEqual(c.sustituir(s.id, n), 'nueva');
  assert.strictEqual(c.consumir(s.id), null);
  assert.strictEqual(c.aprobadaPorBase(s.base), null);
  assert.deepStrictEqual(c.listar().map((x) => x.id), [n.id]);
  assert.deepStrictEqual(c.listar()[0].cambios, n.cambios);
});

test('llena a las 50; una ya pendiente sigue siendo repetida', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  for (let i = 0; i < cola.MAX_PENDIENTES; i++) assert.strictEqual(c.pedir(solicitud(`l${i}`)), 'nueva');
  assert.strictEqual(c.pedir(solicitud('de-mas')), 'llena');
  assert.strictEqual(c.pedir(solicitud('l0')), 'repetida');
  c.rechazar(solicitud('l0').id, { canal: 'terminal' });
  assert.strictEqual(c.pedir(solicitud('de-mas')), 'nueva');
});

test('si no se puede anotar, no queda resolución', () => {
  const { dir } = util.proyecto();
  const sellador = { sellar: () => { throw new Error('sin sello'); } };
  const c = util.abrirCola(dir, { sellador });
  const s = solicitud(6);
  c.pedir(s);
  assert.throws(() => c.aprobar(s.id, { canal: 'terminal' }), /sin sello/);
  assert.throws(() => c.rechazar(s.id, { canal: 'terminal' }), /sin sello/);
  assert.strictEqual(c.consumir(s.id), null);
  assert.strictEqual(c.rechazada(s.base, s.sesion), false);
  assert.strictEqual(c.listar().length, 1);
  util.abrirCola(dir).aprobar(s.id, { canal: 'terminal' });
  assert.ok(c.consumir(s.id));
});

test('ids con ../ u otra forma lanzan; errores en orden', () => {
  const { dir } = util.proyecto();
  const c = util.abrirCola(dir);
  for (const id of ['../x', `..\\${H(1).slice(3)}`, H(1).toUpperCase(), '', undefined]) {
    for (const f of [() => c.pedir({ ...solicitud(7), id }), () => c.consumir(id), () => c.aprobar(id, { canal: 'terminal' }),
      () => c.rechazar(id, { canal: 'terminal' }), () => c.sustituir(id, solicitud(7)), () => c.sustituir(H(1), { ...solicitud(7), id })]) {
      assert.throws(f, codigo('id-invalido'), String(id));
    }
  }
  assert.throws(() => c.aprobar(H('nada'), { canal: 'terminal' }), codigo('no-pendiente'));
});
