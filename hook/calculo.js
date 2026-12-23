'use strict';
// Lo lento de una decisión. hook.js lo llama directamente si la acción es corta y, si no, en un hilo
// aparte para poder cortarlo. No escribe nada.
const { isMainThread, parentPort, workerData } = require('node:worker_threads');
const nucleo = require('../nucleo');
const { resolver } = require('../nucleo/rutas');
const { detallar } = require('../estado/detalle');

function calculo({ ev, raiz, datos, usuario, reglas, proyectoId, copiable, sinContenido }) {
  const r = nucleo.decidir(ev, { raiz, datos, usuario, reglas });
  const h = nucleo.huella(ev, { raiz, proyectoId, usuario });

  // Archivo que habría que copiar antes de sobrescribirlo, o null.
  let destino = null;
  if (copiable) {
    const d = resolver(ev.tool_input.file_path ?? ev.tool_input.notebook_path, { cwd: ev.cwd, usuario });
    if (!d.rara) destino = d.abs;
  }
  const detalle = detallar({ herramienta: ev.tool_name, entrada: ev.tool_input, r, h, destino, sinContenido });
  return { r, h, destino, detalle };
}

if (!isMainThread) parentPort.postMessage(calculo(workerData));

module.exports = calculo;
