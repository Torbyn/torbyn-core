'use strict';
// Carga y valida reglas.json. Cualquier duda lanza: quien llama bloquea.
const fs = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const { sha256 } = require('../estado/texto');
const { secretos: DE_FABRICA } = require('./defecto.json');

const ARRIBA = ['version', 'porDefecto', 'secretos', 'reglas'];
const DE_REGLA = ['id', 'decision', 'operacion', 'rutas', 'programas', 'regex', 'comandos', 'herramientas'];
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
  exigir(['pedir', 'bloquear'].includes(r.porDefecto), 'porDefecto debe ser pedir o bloquear');
  exigir(sonTextos(r.secretos), 'secretos debe ser una lista de globs');
  exigir(Array.isArray(r.reglas), 'reglas debe ser una lista');
  for (const g of r.reglas) {
    exigir(esObjeto(g), 'una regla no es un objeto');
    claves(g, DE_REGLA, `la regla ${g.id}`);
    exigir(typeof g.id === 'string' && g.id !== '', 'regla sin id');
    const d = `la regla ${g.id}`;
    exigir(['permitir', 'pedir', 'bloquear'].includes(g.decision), `decision no válida en ${d}`);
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

// Claves de versiones anteriores. Un archivo que aún las lleve sigue valiendo, pero ya no significan nada: Torbyn siempre protege.
function sinAntiguas(r) {
  if (!esObjeto(r)) return r;
  const { modo, ...resto } = r;
  if (Array.isArray(r.reglas)) {
    resto.reglas = r.reglas.map((g) => {
      if (!esObjeto(g)) return g;
      const { tambienObservando, ...regla } = g;
      return regla;
    });
  }
  return resto;
}

const entender = (bytes) => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));

// El archivo sin esas claves y con el resto tal como lo escribió la persona. Si no sale limpio, se devuelve igual: no estorban.
function limpiar(bytes) {
  const texto = bytes.toString('utf8').replace(/"modo"\s*:\s*"[^"\\]*"\s*,\s*/, '').replace(/,\s*"tambienObservando"\s*:\s*(?:true|false)/g, '');
  try {
    if (isDeepStrictEqual(entender(Buffer.from(texto)), sinAntiguas(entender(bytes)))) return Buffer.from(texto);
  } catch { /* se queda como está */ }
  return bytes;
}

function cargarReglas(rutaJson) {
  const bytes = fs.readFileSync(rutaJson);
  const r = sinAntiguas(entender(bytes));
  validar(r);
  // Los secretos de fábrica valen siempre, también si el archivo es de una versión anterior. Quien no quiera uno lo excluye con '!'.
  const secretos = [...r.secretos, ...DE_FABRICA.filter((p) => !p.startsWith('!') && !r.secretos.includes(p))];
  return { ...r, secretos, huella: sha256(bytes) };
}

module.exports = { cargarReglas, validar, limpiar };
