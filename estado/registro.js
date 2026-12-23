'use strict';
// Registro de eventos: un archivo por evento, escrito de una vez (temporal + renombrar).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

let ultimoMs = 0;

// Lanza si no puede. `entrada` solo la ve el sellador; nunca se guarda.
function registrar(dir, datosEvento, { entrada, sellador = null } = {}) {
  ultimoMs = Math.max(Date.now(), ultimoMs + 1); // conserva el orden dentro de un mismo proceso
  let evento = {
    ...datosEvento,
    formato: 'torbyn.evento/0',
    id: crypto.randomUUID(),
    hora: new Date().toISOString(),
  };
  if (sellador) {
    evento = sellador.sellar(evento, { entrada, dirProyecto: dir });
    if (!evento || typeof evento !== 'object' || typeof evento.then === 'function') {
      throw new Error('registro: el sellador no devolvió un evento');
    }
  }
  const carpeta = path.join(dir, 'eventos');
  fs.mkdirSync(carpeta, { recursive: true });
  const base = `${ultimoMs}-${crypto.randomBytes(8).toString('hex')}`;
  const temporal = path.join(carpeta, `${base}.tmp`);
  try {
    fs.writeFileSync(temporal, JSON.stringify(evento), { flag: 'wx' });
    fs.renameSync(temporal, path.join(carpeta, `${base}.json`));
  } catch (e) {
    fs.rmSync(temporal, { force: true });
    throw e;
  }
  return evento;
}

// Más reciente primero; salta los ilegibles. `hasta(ev)` true: ese es el último que hace falta.
function leer(dir, { limite = 100, hasta = null } = {}) {
  const carpeta = path.join(dir, 'eventos');
  let nombres;
  try {
    nombres = fs.readdirSync(carpeta);
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const eventos = [];
  for (const n of nombres.filter((x) => x.endsWith('.json')).sort().reverse()) {
    if (eventos.length >= limite) break;
    try {
      const ev = JSON.parse(fs.readFileSync(path.join(carpeta, n), 'utf8'));
      if (!ev || typeof ev !== 'object') continue;
      eventos.push(ev);
      if (hasta?.(ev)) break;
    } catch { /* ilegible */ }
  }
  return eventos;
}

// null si no hay sellador.js; si existe y está roto, lanza.
function cargarSellador() {
  const f = path.join(__dirname, 'sellador.js');
  return fs.existsSync(f) ? require(f) : null;
}

module.exports = { registrar, leer, cargarSellador };
