'use strict';
// Una aprobación es de quien la pidió: ni otro subagente ni el agente principal la gastan.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const decisiones = require('../bin/decisiones');
const registro = require('../estado/registro');
const util = require('./util');

const ORDEN = 'node t.js';
const A = { agent_id: 'sub-a' };
const B = { agent_id: 'sub-b' };
const PRINCIPAL = {};

function montar() {
  const p = util.proyecto();
  const escribir = (texto) => fs.writeFileSync(path.join(p.raiz, 't.js'), texto);
  escribir('1');
  const c = util.abrirCola(p.dir);
  const pedir = (quien) => util.correrHook(p.dir, util.evento('Bash', { command: ORDEN }, { cwd: p.raiz, ...quien }));
  const ultima = () => registro.leer(p.dir, { limite: 1 })[0];
  const queda = (quien, aplicada) => {
    const r = pedir(quien);
    assert.strictEqual(r.codigo, 0, r.stderr);
    const e = ultima();
    assert.strictEqual(e.decision.aplicada, aplicada, r.stdout);
    assert.strictEqual(e.agente.subagente, quien.agent_id ?? null);
    assert.strictEqual(r.decision ?? null, aplicada === 'pasada_con_aprobacion' ? null : 'deny');
    return r;
  };
  const esperando = (quien) => c.listar().find((s) => (s.subagente ?? null) === (quien.agent_id ?? null));
  return { ...p, escribir, c, queda, esperando, aprobar: (quien) => c.aprobar(esperando(quien).id, { canal: 'terminal' }) };
}

for (const [nombre, duenio, otro] of [
  ['otro subagente', A, B], ['el agente principal', A, PRINCIPAL], ['un subagente, si es del principal', PRINCIPAL, A],
]) {
  test(`la aprobación no la gasta ${nombre}, y quien la pidió la sigue teniendo`, () => {
    const p = montar();
    p.queda(duenio, 'en_cola');
    p.aprobar(duenio);
    p.queda(otro, 'en_cola');
    assert.deepStrictEqual(p.esperando(otro).cambios, []);
    assert.doesNotMatch(p.esperando(otro).motivo, /desde que aprobaste/);
    p.queda(duenio, 'pasada_con_aprobacion');
    p.queda(duenio, 'en_cola'); // y solo una vez
  });
}

test('dos subagentes piden lo mismo: dos tarjetas, y cada uno gasta la suya', () => {
  const p = montar();
  p.queda(A, 'en_cola');
  p.queda(B, 'en_cola');
  assert.strictEqual(p.c.listar().length, 2);
  assert.ok(decisiones.ficha({ nombre: 'p', s: p.esperando(A) }).includes('Subagente:  sub-a'), 'la ficha dice quién la pide');
  p.aprobar(A);
  p.aprobar(B);
  p.queda(B, 'pasada_con_aprobacion');
  p.queda(A, 'pasada_con_aprobacion');
});

test('si el archivo cambia, B no borra la aprobación de A; a A sí se le dice qué cambió', () => {
  const p = montar();
  p.queda(A, 'en_cola');
  p.aprobar(A);
  p.escribir('2');
  p.queda(B, 'en_cola');
  assert.doesNotMatch(p.esperando(B).motivo, /desde que aprobaste/);
  p.escribir('1');
  p.queda(A, 'pasada_con_aprobacion');

  p.queda(A, 'en_cola');
  p.aprobar(A);
  p.escribir('3');
  p.queda(A, 'en_cola');
  assert.match(p.esperando(A).motivo, /cambió .*t\.js desde que aprobaste/);
});

test('la línea de órdenes aprueba lo que pide un subagente, y le sirve a él', () => {
  const p = montar();
  p.queda(A, 'en_cola');
  assert.deepStrictEqual(decisiones.aprobar(p.dir, p.esperando(A).id, util.firmante), { ok: true });
  p.queda(B, 'en_cola');
  p.queda(A, 'pasada_con_aprobacion');
});

test('rechazar a A frena también a B y al principal, en toda la sesión', () => {
  const p = montar();
  p.queda(A, 'en_cola');
  p.c.rechazar(p.esperando(A).id, { canal: 'terminal' });
  for (const quien of [A, B, PRINCIPAL]) p.queda(quien, 'rechazada');
});

test('el agente principal, igual que siempre: pide, se aprueba y pasa una vez', () => {
  const p = montar();
  p.queda(PRINCIPAL, 'en_cola');
  assert.deepStrictEqual(decisiones.aprobar(p.dir, p.esperando(PRINCIPAL).id, util.firmante), { ok: true });
  p.queda(PRINCIPAL, 'pasada_con_aprobacion');
  p.queda(PRINCIPAL, 'en_cola');
});
