'use strict';
// Carga y valida reglas.json. Cualquier duda lanza: quien llama bloquea.
const fs = require('node:fs');
const { sha256 } = require('../estado/texto');

const ARRIBA = ['version', 'modo', 'porDefecto', 'secretos', 'reglas'];
const DE_REGLA = ['id', 'decision', 'tambienObservando', 'operacion', 'rutas', 'programas', 'regex', 'comandos', 'herramientas'];
const DE_COMANDO = ['programa', 'argumentos', 'sub', 'opciones'];

const exigir = (bien, que) => { if (!bien) throw new Error(`reglas: ${que}`); };
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sonTextos = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== '');

function claves(o, validas, donde) {
  for (const k of Object.keys(o)) exigir(validas.includes(k), `clave desconocida "${k}" en ${donde}`);
}

function validar(r) {
  exigir(esObjeto(r), 'no es un objeto');
  claves(r, ARRIBA, 'las reglas');
  for (const k of ARRIBA) exigir(Object.hasOwn(r, k), `falta "${k}"`);
  exigir(r.version === 1, 'version debe ser 1');
  exigir(['observar', 'controlar'].includes(r.modo), 'modo debe ser observar o controlar');
  exigir(['pedir', 'bloquear'].includes(r.porDefecto), 'porDefecto debe ser pedir o bloquear');
  exigir(sonTextos(r.secretos), 'secretos debe ser una lista de globs');
  exigir(Array.isArray(r.reglas), 'reglas debe ser una lista');
  for (const g of r.reglas) {
    exigir(esObjeto(g), 'una regla no es un objeto');
    claves(g, DE_REGLA, `la regla ${g.id}`);
    exigir(typeof g.id === 'string' && g.id !== '', 'regla sin id');
    const d = `la regla ${g.id}`;
    exigir(['permitir', 'pedir', 'bloquear'].includes(g.decision), `decision no válida en ${d}`);
    exigir(g.tambienObservando === undefined || typeof g.tambienObservando === 'boolean', `tambienObservando en ${d}`);
    exigir(g.operacion === undefined || ['leer', 'escribir'].includes(g.operacion), `operacion no válida en ${d}`);
    exigir(g.rutas === undefined || g.rutas === 'secretos' || sonTextos(g.rutas), `rutas no válidas en ${d}`);
    for (const k of ['programas', 'regex', 'herramientas']) {
      exigir(g[k] === undefined || sonTextos(g[k]), `${k} debe ser una lista de textos en ${d}`);
    }
    if (g.regex !== undefined) {
      exigir(g.decision !== 'permitir', `regex no se admite en permitir (${d})`);
      for (const e of g.regex) new RegExp(e, 'i'); // lanza si está rota
    }
    if (g.comandos !== undefined) {
      exigir(Array.isArray(g.comandos), `comandos debe ser una lista en ${d}`);
      for (const c of g.comandos) {
        exigir(esObjeto(c), `comando no válido en ${d}`);
        claves(c, DE_COMANDO, `un comando de ${d}`);
        exigir(typeof c.programa === 'string' && c.programa !== '', `comando sin programa en ${d}`);
        exigir(['ninguno', 'rutas'].includes(c.argumentos), `argumentos no válidos en ${d}`);
        exigir(c.sub === undefined || (typeof c.sub === 'string' && c.sub !== ''), `sub no válido en ${d}`);
        exigir(c.opciones === undefined || sonTextos(c.opciones), `opciones no válidas en ${d}`);
      }
    }
  }
}

function cargarReglas(rutaJson) {
  const bytes = fs.readFileSync(rutaJson);
  const r = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  validar(r);
  return { ...r, huella: sha256(bytes) };
}

module.exports = { cargarReglas, validar };
