'use strict';
// Instalación completa en carpetas temporales.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { instalar } = require('../instalar/instalar');
const util = require('./util');

const CMD = 'C:\\Windows\\System32\\cmd.exe';

// ajustes: texto de settings.local.json antes de instalar, o null.
function preparar({ ajustes = null, datos = util.carpetaTemporal() } = {}) {
  const raiz = util.carpetaTemporal();
  const usuario = util.carpetaTemporal();
  const local = path.join(raiz, '.claude', 'settings.local.json');
  if (ajustes !== null) {
    fs.mkdirSync(path.dirname(local));
    fs.writeFileSync(local, ajustes);
  }
  if (!fs.existsSync(path.join(datos, 'llave.json'))) util.ponerLlave(datos);
  const opciones = { datos, usuario, node: process.execPath, claude: null, versionClaude: '2.1.295', firmante: util.firmante, pedirFrase: async () => util.FRASE };
  return { datos, raiz, usuario, local, opciones };
}

function instalado(extra) {
  const p = preparar(extra);
  return { ...p, ...instalar(p.raiz, p.opciones) };
}

// Lanza el hook con la orden exacta que quedó en los ajustes.
function correrInstalado(p, ev) {
  const h = JSON.parse(fs.readFileSync(p.local, 'utf8')).hooks[ev.hook_event_name].at(-1).hooks[0];
  const r = spawnSync(h.command, h.args, { input: JSON.stringify(ev), encoding: 'utf8', timeout: 20000 });
  let salida = null;
  try { salida = JSON.parse(r.stdout).hookSpecificOutput; } catch { /* pasó sin texto */ }
  return { codigo: r.status, stdout: r.stdout, decision: salida?.permissionDecision ?? null, motivo: salida?.permissionDecisionReason ?? null };
}

const leerJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const eventos = (dir) => fs.readdirSync(path.join(dir, 'eventos')).filter((n) => n.endsWith('.json'))
  .sort().map((n) => leerJson(path.join(dir, 'eventos', n)));

module.exports = { CMD, preparar, instalado, correrInstalado, leerJson, eventos };
