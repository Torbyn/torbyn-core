'use strict';
// Texto y huellas que comparten el hook, la línea de órdenes y el instalador.
const crypto = require('node:crypto');

// Controles, formato (dirección, anchura cero), separadores, espacios raros,
// sustitutos sueltos, uso privado, sin asignar e ignorables. El espacio normal se queda.
const INVISIBLE = /(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;

const hex = (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

// Todo lo invisible pasa a \uXXXX (una por unidad UTF-16). No recorta.
const visible = (s) => String(s ?? '').replace(INVISIBLE, (c) => c.split('').map(hex).join(''));

const sha256 = (dato) => crypto.createHash('sha256').update(dato).digest('hex');

// JSON con las claves ordenadas; las claves con undefined se omiten.
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    const claves = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

// Texto ya visible, cortado a `max` diciendo cuánto falta: "… (+N)". `ocultos`: lo que ya se quitó antes.
function recortar(s, max, ocultos = 0) {
  if (s.length <= max && !ocultos) return s;
  let corte = Math.min(s.length, max);
  for (;;) {
    if (/[\uD800-\uDBFF]/.test(s[corte - 1] ?? '')) corte--; // no partir un par
    const marca = `… (+${s.length - corte + ocultos})`;
    if (corte + marca.length <= max) return s.slice(0, corte) + marca;
    corte = max - marca.length;
  }
}

// Resumen de una acción para tarjetas, avisos y eventos (visible, máximo `max`).
// Los espacios seguidos se juntan para que no empujen el final fuera de la vista.
function resumir(herramienta, entrada, max = 240) {
  const e = entrada ?? {};
  let s = e.command ?? e.file_path ?? e.notebook_path ?? e.url ?? e.path ?? e.pattern ?? canonico(e);
  s = (typeof s === 'string' ? s : canonico(s)).replace(/ {2,}/g, ' ');
  return recortar(visible(s.slice(0, 4000)), max, Math.max(0, s.length - 4000));
}

// Clave de las cifras "por programa": primera palabra de una orden; si no, la herramienta.
function programaDe(herramienta, resumen) {
  if (!['Bash', 'PowerShell', 'Monitor'].includes(herramienta)) return herramienta;
  return String(resumen ?? '').trim().split(' ')[0] || herramienta;
}

// Huella de lo que ConfigChange y la vigilancia protegen de un archivo de ajustes.
// contenido: string | Buffer | null (no existe). Lanza si no es un objeto JSON.
function huellaAjustes(contenido) {
  const o = contenido === null ? {} : JSON.parse(String(contenido).replace(/^\uFEFF/, ''));
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('settings: not a JSON object');
  return sha256(canonico({ hooks: o.hooks ?? null, env: o.env ?? null, disableAllHooks: o.disableAllHooks ?? null }));
}

// Hasta aquí Torbyn guarda una copia del archivo antes de dejar cambiarlo.
const MAX_COPIA = 5 * 1024 * 1024;

module.exports = { MAX_COPIA, visible, sha256, canonico, recortar, resumir, programaDe, huellaAjustes };
