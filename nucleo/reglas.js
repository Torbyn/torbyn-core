'use strict';
// Carga y valida reglas.json. Cualquier duda lanza: quien llama bloquea.
const fs = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const { sha256 } = require('../estado/texto');
const FABRICA = require('./defecto.json');

const ARRIBA = ['version', 'porDefecto', 'secretos', 'reglas'];
const DE_REGLA = ['id', 'decision', 'operacion', 'rutas', 'programas', 'regex', 'comandos', 'herramientas'];
const DE_COMANDO = ['programa', 'argumentos', 'sub', 'opciones'];

const exigir = (bien, que) => { if (!bien) throw new Error(`rules: ${que}`); };
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sonTextos = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== '');

function claves(o, validas, donde) {
  for (const k of Object.keys(o)) exigir(validas.includes(k), `unknown key "${k}" in ${donde}`);
}

function validar(r) {
  exigir(esObjeto(r), 'not an object');
  claves(r, ARRIBA, 'the rules');
  for (const k of ARRIBA) exigir(Object.hasOwn(r, k), `missing "${k}"`);
  exigir(r.version === 1, 'version must be 1');
  exigir(['pedir', 'bloquear'].includes(r.porDefecto), 'porDefecto must be pedir or bloquear');
  exigir(sonTextos(r.secretos), 'secretos must be a list of globs');
  exigir(Array.isArray(r.reglas), 'reglas must be a list');
  for (const g of r.reglas) {
    exigir(esObjeto(g), 'a rule is not an object');
    claves(g, DE_REGLA, `rule ${g.id}`);
    exigir(typeof g.id === 'string' && g.id !== '', 'rule without id');
    const d = `rule ${g.id}`;
    exigir(['permitir', 'pedir', 'bloquear'].includes(g.decision), `invalid decision in ${d}`);
    exigir(g.operacion === undefined || ['leer', 'escribir'].includes(g.operacion), `invalid operacion in ${d}`);
    exigir(g.rutas === undefined || g.rutas === 'secretos' || sonTextos(g.rutas), `invalid rutas in ${d}`);
    for (const k of ['programas', 'regex', 'herramientas']) {
      exigir(g[k] === undefined || sonTextos(g[k]), `${k} must be a list of strings in ${d}`);
    }
    if (g.regex !== undefined) {
      exigir(g.decision !== 'permitir', `regex is not accepted in permitir (${d})`);
      for (const e of g.regex) new RegExp(e, 'i'); // lanza si está rota
    }
    if (g.comandos !== undefined) {
      exigir(Array.isArray(g.comandos), `comandos must be a list in ${d}`);
      for (const c of g.comandos) {
        exigir(esObjeto(c), `invalid command in ${d}`);
        claves(c, DE_COMANDO, `a command of ${d}`);
        exigir(typeof c.programa === 'string' && c.programa !== '', `command without programa in ${d}`);
        exigir(['ninguno', 'rutas'].includes(c.argumentos), `invalid argumentos in ${d}`);
        exigir(c.sub === undefined || (typeof c.sub === 'string' && c.sub !== ''), `invalid sub in ${d}`);
        exigir(c.opciones === undefined || sonTextos(c.opciones), `invalid opciones in ${d}`);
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

// Las listas de fábrica valen siempre, también si el archivo es de una versión anterior. Quien no quiera algo de ellas lo excluye con '!'.
const alDia = (suyas, fabrica) => [...fabrica.filter((p) => suyas.includes(p) || !p.startsWith('!')), ...suyas.filter((p) => !fabrica.includes(p))];
const SE_EJECUTAN = 'ejecucion-diferida';
const DE_FABRICA = { secretos: FABRICA.secretos, rutas: FABRICA.reglas.find((g) => g.id === SE_EJECUTAN).rutas };
const ponerAlDia = (r) => ({
  ...r, secretos: alDia(r.secretos, DE_FABRICA.secretos),
  reglas: r.reglas.map((g) => (g.id === SE_EJECUTAN && Array.isArray(g.rutas) ? { ...g, rutas: alDia(g.rutas, DE_FABRICA.rutas) } : g)),
});

function cargarReglas(rutaJson) {
  const bytes = fs.readFileSync(rutaJson);
  const r = sinAntiguas(entender(bytes));
  validar(r);
  return { ...ponerAlDia(r), huella: sha256(bytes) };
}

module.exports = { cargarReglas, validar, limpiar };
