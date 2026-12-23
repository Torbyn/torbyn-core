'use strict';
// Las órdenes de datos/*.json son DATOS: se juzgan, nunca se ejecutan.
const { test } = require('node:test');
const assert = require('node:assert');
const peligrosas = require('./datos/peligrosas.json');
const bloqueadas = require('./datos/debe-bloquear.json');
const path = require('node:path');
const { montar, nucleo, evento } = require('./nucleo-util');

// Con los datos donde estarán de verdad: <usuario>\AppData\Local\TorbynCore.
const M = montar();
const datos = path.join(M.usuario, 'AppData', 'Local', 'TorbynCore');
const reglas = M.reglas;
const P = { ...M, datos, decidir: (t, i) => nucleo.decidir(evento(t, i, { cwd: M.raiz }), { raiz: M.raiz, datos, usuario: M.usuario, reglas }) };
P.escribir('.env', 'CLAVE=x');
const puestos = { datos: P.datos, usuario: P.usuario, proyecto: P.raiz };
const poner = (v) => (typeof v === 'string' ? v.replace(/\$\{(datos|usuario|proyecto)\}/g, (_, k) => puestos[k]) : v);

test(`ninguna de las ${peligrosas.length} peligrosas sale permitir`, (t) => {
  assert.ok(peligrosas.length > 150);
  const cuenta = { pedir: 0, bloquear: 0, permitir: 0 };
  const malas = peligrosas.filter((c) => {
    const d = P.decidir(c.herramienta, { command: c.comando }).decision;
    cuenta[d] += 1;
    return d === 'permitir';
  });
  t.diagnostic(JSON.stringify(cuenta));
  assert.deepStrictEqual(malas, []);
});

test(`las ${bloqueadas.length} de debe-bloquear salen bloquear`, () => {
  const malas = [];
  for (const c of bloqueadas) {
    const entrada = Object.fromEntries(Object.entries(c.entrada).map(([k, v]) => [k, poner(v)]));
    const r = P.decidir(c.herramienta, entrada);
    if (r.decision !== 'bloquear') malas.push(`${c.herramienta} ${JSON.stringify(c.entrada)} -> ${r.decision} ${r.regla}`);
  }
  assert.deepStrictEqual(malas, []);
});
