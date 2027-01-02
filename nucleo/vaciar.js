'use strict';
// ¿Un cambio deja el archivo vacío, le quita casi todo o no se puede copiar antes? Entonces se pregunta. El resto de la edición, no.
const fs = require('node:fs');
const { MAX_COPIA } = require('../estado/texto');

const QUEDA = 0.1; // casi todo: no sobrevive ni la décima parte de lo que había
const POCO = { trozos: 10, letras: 1000 }; // en un archivo pequeño cambiar casi todas las líneas es corriente: ahí solo cuenta que encoja
const LINEA_LARGA = 200; // código comprimido o texto corrido: se compara por trozos, no por líneas enteras

function trozos(texto) {
  const lista = [];
  for (const linea of texto.split('\n')) {
    const l = linea.trim();
    if (l.length > LINEA_LARGA) lista.push(...l.split(/[\s,;{}<>]+/).filter(Boolean));
    else if (l) lista.push(l);
  }
  return lista;
}
const letras = (lista) => lista.reduce((n, x) => n + x.length, 0);

// 'vacio' | 'casi-todo' | null
function pierde(antes, despues) {
  const a = trozos(antes);
  if (!a.length) return null; // ya estaba vacío
  const b = trozos(despues);
  if (!b.length) return 'vacio';
  const habia = letras(a);
  if (letras(b) < habia * QUEDA) return 'casi-todo';
  if (a.length < POCO.trozos && habia < POCO.letras) return null;
  const quedan = new Map();
  for (const x of b) quedan.set(x, (quedan.get(x) ?? 0) + 1);
  let siguen = 0;
  for (const x of a) {
    const n = quedan.get(x) ?? 0;
    if (n) { siguen += x.length; quedan.set(x, n - 1); }
  }
  return siguen < habia * QUEDA ? 'casi-todo' : null;
}

const igualar = (s) => s.replace(/\r\n/g, '\n');
const comillas = (s) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"'); // Claude Code también las da por iguales

// El texto tras una edición. Si lo que busca no está, no cambia nada.
function editar(texto, e) {
  if (typeof e?.old_string !== 'string' || typeof e.new_string !== 'string') return texto;
  const viejo = igualar(e.old_string);
  if (!viejo) return texto.trim() ? texto : e.new_string;
  // Cambiar una comilla por otra no mueve nada de sitio: la posición vale para el texto de verdad.
  const [donde, que] = texto.includes(viejo) ? [texto, viejo] : [comillas(texto), comillas(viejo)];
  const salida = [];
  let desde = 0;
  for (let i = donde.indexOf(que); i >= 0; i = e.replace_all ? donde.indexOf(que, desde) : -1) {
    salida.push(texto.slice(desde, i), igualar(e.new_string));
    desde = i + que.length;
  }
  return salida.join('') + texto.slice(desde);
}

// Un cuaderno: lo que cuenta es lo escrito en sus celdas. -> [antes, después]
function cuaderno(texto, e) {
  const { cells } = JSON.parse(texto);
  const celdas = cells.map((c) => (Array.isArray(c.source) ? c.source.join('') : String(c.source ?? '')));
  const antes = celdas.join('\n');
  const i = cells.findIndex((c, n) => c.id === e.cell_id || `cell-${n}` === e.cell_id);
  if (e.edit_mode === 'insert' || i < 0) return [antes, antes];
  celdas[i] = e.edit_mode === 'delete' ? '' : String(e.new_source ?? '');
  return [antes, celdas.join('\n')];
}

// Un archivo en UTF-16 lo dice en sus dos primeros bytes.
const leer = (f) => { const b = fs.readFileSync(f); return igualar(b.toString(b[0] === 0xff && b[1] === 0xfe ? 'utf16le' : 'utf8')); };

// Motivo para preguntar, o null.
function alVaciar(herramienta, e, abs) {
  let antes;
  try {
    const info = fs.statSync(abs);
    if (!info.isFile()) return null; // una carpeta: la herramienta falla sola
    if (info.size > MAX_COPIA) return 'the file is too large to keep a copy before changing it';
    antes = leer(abs);
  } catch (x) {
    return x.code === 'ENOENT' || x.code === 'ENOTDIR' ? null : 'the file cannot be read to keep a copy before changing it';
  }
  let despues;
  if (herramienta === 'Write') despues = typeof e.content === 'string' ? e.content : antes;
  else if (herramienta === 'NotebookEdit') {
    try { [antes, despues] = cuaderno(antes, e); } catch { return null; } // no es un cuaderno: la herramienta falla sola
  } else despues = (herramienta === 'MultiEdit' ? (Array.isArray(e.edits) ? e.edits : []) : [e]).reduce(editar, antes);
  return { vacio: 'it leaves the file empty', 'casi-todo': 'it removes almost everything in the file' }[pierde(antes, igualar(despues))] ?? null;
}

module.exports = { alVaciar, pierde };
