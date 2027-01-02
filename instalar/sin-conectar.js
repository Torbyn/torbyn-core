'use strict';
// Pone y quita, en los ajustes de USUARIO de Claude Code, el aviso para las carpetas sin Torbyn (hook/sin-conectar.js).
// Ese archivo es de la persona: se inserta un trozo sin reescribir lo demás, y al quitarlo quedan los mismos bytes.
const fs = require('node:fs');
const path = require('node:path');
const c = require('./comun');
const { canonico, huellaAjustes } = require('../estado/texto');

const ajustesDe = (usuario) => path.join(c.realODada(usuario), '.claude', 'settings.json');
const guionDe = (datos) => path.join(datos, 'bin', 'hook', 'sin-conectar.js');
// Sin onFailure: si falta o falla, Claude Code sigue. SessionStart, además, no puede bloquear nada.
const entradaDe = (datos, node) => ({ matcher: 'startup|resume', hooks: [{ type: 'command', command: node, args: [guionDe(datos)], timeout: 5 }] });
const esNuestro = (datos) => (h) => typeof h?.args?.[0] === 'string' && h.args[0].toLowerCase() === guionDe(datos).toLowerCase();

function entender(texto, f) {
  let o = null;
  try { o = JSON.parse(texto.replace(/^\uFEFF/, '')); } catch { /* se trata abajo */ }
  const grupos = o?.hooks?.SessionStart;
  if (!c.esObjeto(o) || (o.hooks !== undefined && !c.esObjeto(o.hooks)) || (grupos !== undefined && !Array.isArray(grupos))) {
    throw c.fallo('ajustes', `Cannot understand ${f}. Torbyn has not touched it.`);
  }
  return o;
}
const nuestros = (o, datos) => (o.hooks?.SessionStart ?? []).filter((g) => Array.isArray(g?.hooks) && g.hooks.some(esNuestro(datos)));

// Los ajustes sin lo nuestro ni los huecos vacíos que pueda dejar.
function limpiar(ajustes, datos) {
  const o = structuredClone(ajustes);
  if (o.hooks?.SessionStart) {
    o.hooks.SessionStart = o.hooks.SessionStart.flatMap((g) => {
      if (!Array.isArray(g?.hooks) || !g.hooks.some(esNuestro(datos))) return [g];
      const ajenos = g.hooks.filter((h) => !esNuestro(datos)(h));
      return ajenos.length ? [{ ...g, hooks: ajenos }] : [];
    });
    if (!o.hooks.SessionStart.length) delete o.hooks.SessionStart;
  }
  if (o.hooks && !Object.keys(o.hooks).length) delete o.hooks;
  return o;
}

// Lo que se inserta según lo que ya haya: todo "hooks", solo "SessionStart" o solo la entrada.
function trozos(entrada, salto) {
  const solo = `\n      ${JSON.stringify(entrada, null, 2).replace(/\n/g, '\n      ')}`;
  const evento = `\n    "SessionStart": [${solo}\n    ]`;
  return [`\n  "hooks": {${evento}\n  }`, evento, solo].map((s) => s.replace(/\n/g, salto));
}

// Posición justo detrás de la llave o el corchete que abre lo que hay en `claves`.
function dentroDe(texto, claves) {
  const pila = [];
  let ultima = null;
  let clave = null;
  for (const m of texto.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:,]/g)) {
    const t = m[0];
    if (t[0] === '"') ultima = JSON.parse(t);
    else if (t === ':') clave = ultima;
    else if (t === ',') clave = null;
    else if (t === '}' || t === ']') pila.pop();
    else {
      pila.push(clave);
      clave = null;
      if (pila.length === claves.length + 1 && claves.every((k, i) => pila[i + 1] === k)) return m.index + 1;
    }
  }
  return -1;
}

// El archivo cuando no lo había. La línea vacía lo distingue de uno de la persona que estuviera en blanco.
const deCero = (trozo) => `{${trozo}\n\n}\n`;

// texto: string o null (no hay archivo). -> texto con el aviso puesto.
function insertar(texto, entrada, f) {
  if (texto === null) return deCero(trozos(entrada, '\n')[0]);
  const o = entender(texto, f);
  const claves = !o.hooks ? [] : !o.hooks.SessionStart ? ['hooks'] : ['hooks', 'SessionStart'];
  const i = dentroDe(texto, claves);
  const hay = claves.reduce((v, k) => v[k], o);
  const trozo = trozos(entrada, texto.includes('\r\n') ? '\r\n' : '\n')[claves.length];
  const puesto = `${texto.slice(0, i)}${trozo}${Object.keys(hay).length ? ',' : ''}${texto.slice(i)}`;
  // Se comprueba que solo cambia lo nuestro; si no (claves repetidas), no se toca.
  const debe = structuredClone(o);
  ((debe.hooks ??= {}).SessionStart ??= []).unshift(entrada);
  if (i < 0 || canonico(entender(puesto, f)) !== canonico(debe)) throw c.fallo('ajustes', `Cannot understand ${f}. Torbyn has not touched it.`);
  return puesto;
}

// -> texto sin el aviso; null si el archivo era solo nuestro. Si alguien lo reescribió con otro formato, se quita igual y se conserva lo demás.
function retirar(texto, datos, f) {
  const o = entender(texto, f);
  const [nuestra, ...mas] = nuestros(o, datos);
  if (!nuestra) return texto;
  const debe = canonico(limpiar(o, datos));
  if (!mas.length) {
    for (const salto of ['\r\n', '\n']) {
      for (const trozo of trozos(nuestra, salto)) {
        if (texto === deCero(trozo)) return null;
        for (const t of [`${trozo},`, `,${trozo}`, trozo]) {
          const i = texto.indexOf(t);
          if (i < 0) continue;
          const sin = texto.slice(0, i) + texto.slice(i + t.length);
          try {
            const x = entender(sin, f);
            if (!nuestros(x, datos).length && canonico(limpiar(x, datos)) === debe) return sin;
          } catch { /* con ese trozo no queda bien: se prueba otro */ }
        }
      }
    }
  }
  return `${JSON.stringify(limpiar(o, datos), null, 2)}\n`;
}

function leer(f) {
  if (fs.lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink()) throw c.fallo('carpeta', `${f} is a link. Torbyn does not write through links.`);
  const bytes = c.leerBytes(f);
  const texto = bytes?.toString('utf8') ?? null;
  if (bytes && !Buffer.from(texto).equals(bytes)) throw c.fallo('ajustes', `Cannot understand ${f}. Torbyn has not touched it.`);
  return texto;
}

// Las carpetas conectadas vigilan este archivo. Las que lo tenían como está pasan a esperar lo nuevo: así el aviso no parece un cambio ajeno.
function esperar(datos, f, de, a, firmante) {
  for (const dir of c.listarProyectos(datos)) {
    const { proyecto, intacto } = c.leerProyecto(dir);
    const clave = path.resolve(f).toLowerCase();
    if (intacto && proyecto.bloqueAjustes?.[clave] === de) c.guardarProyecto(dir, { ...proyecto, bloqueAjustes: { ...proyecto.bloqueAjustes, [clave]: a } }, firmante);
  }
}

// Con el candado puesto. -> null, o por qué no se pudo: eso no impide proteger la carpeta.
function ponerAviso({ datos, usuario, node, firmante }) {
  try {
    const f = ajustesDe(usuario);
    const antes = leer(f);
    const entrada = entradaDe(datos, node);
    if (antes !== null && canonico(nuestros(entender(antes, f), datos)) === canonico([entrada])) return null;
    const nuevo = insertar(antes === null ? null : retirar(antes, datos, f), entrada, f);
    const [de, a] = [huellaAjustes(antes), huellaAjustes(nuevo)];
    esperar(datos, f, de, a, firmante);
    try {
      if (leer(f) !== antes) throw c.fallo('ocupado', `${f} changed in the meantime.`);
      c.escribir(f, nuevo);
    } catch (e) {
      esperar(datos, f, a, de, firmante);
      throw e;
    }
    return null;
  } catch (e) { return e.message; }
}

// Solo cuando ya no queda ninguna carpeta conectada. -> null, o por qué no se pudo.
function quitarAviso({ datos, usuario }) {
  try {
    if (c.listarProyectos(datos).length) return null;
    const f = ajustesDe(usuario);
    const antes = leer(f);
    if (antes === null || !nuestros(entender(antes, f), datos).length) return null;
    const queda = retirar(antes, datos, f);
    if (queda !== null) c.escribir(f, queda);
    else {
      fs.rmSync(f);
      try { fs.rmdirSync(path.dirname(f)); } catch { /* tiene más cosas */ }
    }
    return null;
  } catch (e) { return e.message; }
}

module.exports = { ponerAviso, quitarAviso, insertar, retirar, entradaDe, ajustesDe };
