'use strict';
// Lo que se anota de una acción para enseñárselo a la persona: archivos, líneas y si se puede deshacer.
// Regla única: lo que no se sabe se dice. Nada se estima. No decide nada: si falla, el evento dice «no se anotó».
const fs = require('node:fs');
const { visible } = require('./texto');

const MAX_RUTAS = 20;
const MAX_BYTES = 1024 * 1024;
const MAX_DIFERENCIAS = 3000;
const MAX_COPIA = 5 * 1024 * 1024; // la misma del hook
const ORDENES = ['Bash', 'PowerShell', 'Monitor'];
const ESCRIBEN = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const LEEN = ['Read', 'Glob', 'Grep', 'LS'];
const SIN_ARCHIVOS = ['TodoWrite', 'ToolSearch', 'TaskOutput', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode'];
const SOLO_LEE = /^\s*(?:(?:pwd|ls|cat|head|tail|wc|Get-ChildItem|Get-Content)(?:\s|$)|git (?:status|log|diff|branch)\b|(?:git|node|npm|python3?|pip) (?:--version|-v|-V)\s*$)/;

// ---- Líneas ----
function enLineas(texto) {
  const l = texto.replace(/\r\n/g, '\n').split('\n');
  if (l.at(-1) === '') l.pop();
  return l;
}

// Líneas añadidas y quitadas (diferencia mínima, Myers), o null si son demasiadas para contarlas.
function contar(antes, despues) {
  const a = enLineas(antes);
  const b = enLineas(despues);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let n = a.length;
  let m = b.length;
  while (n > i && m > i && a[n - 1] === b[m - 1]) { n--; m--; }
  const A = a.slice(i, n);
  const B = b.slice(i, m);
  if (!A.length || !B.length) return { anade: B.length, quita: A.length };
  const tope = Math.min(A.length + B.length, MAX_DIFERENCIAS);
  const v = new Int32Array(2 * tope + 3);
  const c = tope + 1;
  for (let d = 0; d <= tope; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[c + k - 1] < v[c + k + 1]) ? v[c + k + 1] : v[c + k - 1] + 1;
      while (x < A.length && x - k < B.length && A[x] === B[x - k]) x++;
      v[c + k] = x;
      if (x >= A.length && x - k >= B.length) return { anade: (d + B.length - A.length) / 2, quita: (d + A.length - B.length) / 2 };
    }
  }
  return null;
}

// El texto tras una edición, o null si el texto que busca no está tal cual (Claude Code podría aún así encontrarlo).
function editar(texto, { old_string: viejo, new_string: nuevo, replace_all: todas }) {
  if (typeof viejo !== 'string' || typeof nuevo !== 'string') return null;
  if (viejo === '') return texto === '' ? nuevo : null;
  const partes = texto.split(viejo.replace(/\r\n/g, '\n'));
  if (partes.length < 2 || (partes.length > 2 && !todas)) return null;
  return partes.join(nuevo.replace(/\r\n/g, '\n'));
}

function lineasDe(herramienta, e, info, destino) {
  if (herramienta === 'NotebookEdit') return { porque: 'en un cuaderno no se cuentan líneas' };
  if (!destino) return { porque: 'no se pudo saber qué archivo es' };
  if (info && (!info.isFile() || info.size > MAX_BYTES)) return { porque: 'el archivo es demasiado grande para contarlas' };
  let antes = '';
  if (info) {
    antes = fs.readFileSync(destino, 'utf8');
    if (antes.includes('\0')) return { porque: 'no es un archivo de texto' };
    antes = antes.replace(/\r\n/g, '\n');
  }
  let despues = null;
  if (herramienta === 'Write') {
    if (typeof e.content !== 'string') return { porque: 'no se revisó el contenido' };
    if (e.content.length > MAX_BYTES) return { porque: 'el contenido es demasiado grande para contarlas' };
    despues = e.content;
  } else {
    const ediciones = herramienta === 'MultiEdit' ? e.edits : [e];
    if (Array.isArray(ediciones)) {
      despues = antes;
      for (const x of ediciones) despues = despues === null ? null : editar(despues, x ?? {});
    }
    if (despues === null) return { porque: 'el texto que cambia no está tal cual en el archivo' };
  }
  return contar(antes, despues) ?? { porque: 'hay demasiados cambios para contarlos' };
}

// ---- ¿Se puede deshacer? si | no | no-se-sabe | no-cambia ----
function deshacerDe(herramienta, e, r, info, destino) {
  const es = (estado, porque) => ({ estado, porque });
  if (ESCRIBEN.includes(herramienta)) {
    if (!destino) return es('no-se-sabe', 'No se pudo saber qué archivo es.');
    if (!info) return es('si', 'El archivo no existe todavía: se deshace borrándolo.');
    if (!info.isFile()) return es('no-se-sabe', 'El destino no es un archivo corriente.');
    if (info.size > MAX_COPIA) return es('no', 'El archivo es demasiado grande y Torbyn no guarda copia.');
    return es('si', 'Torbyn guarda una copia del archivo justo antes de dejar pasar el cambio.');
  }
  if (LEEN.includes(herramienta)) return es('no-cambia', 'Solo lee.');
  if (SIN_ARCHIVOS.includes(herramienta)) return es('no-cambia', 'No toca archivos.');
  if (herramienta === 'WebFetch' || herramienta === 'WebSearch') return es('no', 'No cambia archivos, pero lo que envía a internet ya no se puede retirar.');
  if (ORDENES.includes(herramienta)) {
    if (r.decision === 'permitir' && r.regla === 'ordenes-de-lectura' && SOLO_LEE.test(String(e.command ?? ''))) return es('no-cambia', 'Es una orden de solo lectura.');
    if (r.regla === 'borrar-o-reescribir') return es('no', 'Torbyn no guarda copia de lo que una orden borra o reescribe. Solo lo recuperarías si lo tienes en otro sitio, por ejemplo en git.');
    if (r.regla === 'enviar-o-desplegar') return es('no', 'Lo que sale de este equipo ya no se puede retirar desde aquí.');
    return es('no-se-sabe', 'Torbyn ve la orden, no lo que el programa o el script hace por dentro.');
  }
  if (herramienta === 'Agent' || herramienta === 'Task' || herramienta === 'Skill') return es('no-se-sabe', 'Lo que haga después llega a Torbyn como acciones aparte.');
  return es('no-se-sabe', 'Torbyn no sabe qué hace esta herramienta por dentro.');
}

function archivosDe(herramienta, e, h, info, destino) {
  if (ORDENES.includes(herramienta)) {
    const rutas = h.archivos ?? [];
    return {
      lista: rutas.slice(0, MAX_RUTAS).map((a) => ({ ruta: visible(a.ruta), hace: 'nombra' })), total: rutas.length,
      nota: 'Son los que la orden nombra. Si el programa toca otros, Torbyn no lo sabe.',
    };
  }
  if (ESCRIBEN.includes(herramienta)) {
    const ruta = destino ?? e.file_path ?? e.notebook_path;
    return { lista: [{ ruta: visible(ruta), hace: destino ? (info ? 'cambia' : 'crea') : 'escribe' }], total: 1, nota: null };
  }
  if (LEEN.includes(herramienta)) {
    const ruta = e.file_path ?? e.path;
    return typeof ruta === 'string' ? { lista: [{ ruta: visible(ruta), hace: 'lee' }], total: 1, nota: null }
      : { lista: [], total: 0, nota: 'Busca en la carpeta del proyecto.' };
  }
  if (SIN_ARCHIVOS.includes(herramienta) || herramienta === 'WebFetch' || herramienta === 'WebSearch') return { lista: [], total: 0, nota: 'No toca archivos.' };
  return { lista: [], total: null, nota: 'Torbyn no sabe qué archivos toca.' };
}

// r: lo que devuelve decidir; h: huella; destino: ruta completa si la herramienta escribe un archivo, o null.
// -> {archivos, incompleta, lineas: {anade, quita} | {nada: true} | {porque}, deshacer: {estado, porque}} o null.
function detallar({ herramienta, entrada, r, h, destino, sinContenido = false }) {
  try {
    const e = sinContenido ? { ...entrada, content: undefined } : entrada ?? {};
    let info = null;
    if (destino) try { info = fs.statSync(destino); } catch (x) { if (x.code !== 'ENOENT') throw x; }
    const deshacer = deshacerDe(herramienta, e, r, info, destino);
    let lineas = { porque: 'Torbyn no ve qué líneas cambia' };
    if (ESCRIBEN.includes(herramienta)) lineas = lineasDe(herramienta, e, info, destino);
    else if (deshacer.estado === 'no-cambia' || herramienta === 'WebFetch' || herramienta === 'WebSearch') lineas = { nada: true };
    return { archivos: archivosDe(herramienta, e, h, info, destino), incompleta: h.incompleta ?? null, lineas, deshacer };
  } catch { return null; }
}

module.exports = { detallar, contar };
