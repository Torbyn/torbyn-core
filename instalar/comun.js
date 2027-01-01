'use strict';
// Lo que comparten el instalador, la revisión y la línea de órdenes.
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sha256 } = require('../estado/texto');
const { proyectoValido } = require('../estado/llave');

const CMD = 'C:\\Windows\\System32\\cmd.exe';
const VERSION_MINIMA = '2.1.295';
const NODE_MINIMO = 20;
const PARTES_BIN = ['nucleo', 'estado', 'hook', 'instalar', 'bin'];
// Ajustes que pone un administrador. Hay otras vías (registro, servidor) que no se miran: está en Límites.
const GESTIONADOS = 'C:\\Program Files\\ClaudeCode\\managed-settings.json';
// Errores de un archivo que otro proceso tiene ocupado un momento.
const PASAJEROS = ['EBUSY', 'EPERM', 'EACCES'];
const CANDADO_ESPERA_MS = 60 * 1000;
const CANDADO_VIEJO_MS = 5 * 60 * 1000;

const fallo = (codigo, mensaje) => Object.assign(new Error(mensaje), { codigo });
const dormir = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const realODada = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const idDe = (raizReal) => sha256(raizReal.toLowerCase()).slice(0, 16);
const dirDe = (datos, id) => path.join(datos, 'proyectos', id);
const datosDe = (dir) => path.resolve(dir, '..', '..');

// null si no existe. Si está ocupado, insiste un poco.
function leerBytes(f) {
  for (let intento = 0; ; intento++) {
    try { return fs.readFileSync(f); } catch (e) {
      if (e.code === 'ENOENT') return null;
      if (intento >= 4 || !PASAJEROS.includes(e.code)) throw e;
      dormir(20);
    }
  }
}

function estaVivo(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Una sola orden de Torbyn escribe en `datos` a la vez. El candado de un proceso muerto se retira.
function conCandado(datos, hacer) {
  const f = path.join(datos, 'candado');
  const limite = Date.now() + CANDADO_ESPERA_MS;
  for (;;) {
    try { fs.writeFileSync(f, JSON.stringify({ pid: process.pid, hora: Date.now() }), { flag: 'wx' }); break; } catch (e) {
      if (e.code !== 'EEXIST' && !PASAJEROS.includes(e.code)) throw e;
    }
    let dueno = null;
    try { dueno = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* a medio escribir o recién quitado */ }
    if (dueno && (!estaVivo(dueno.pid) || Date.now() - dueno.hora > CANDADO_VIEJO_MS)) fs.rmSync(f, { force: true });
    else if (Date.now() > limite) throw fallo('ocupado', `Another Torbyn command is running. If not, delete ${f} and try again.`);
    else dormir(50);
  }
  try { return hacer(); } finally { fs.rmSync(f, { force: true }); }
}

// Escribe entero o nada. Windows niega el renombrado mientras otro proceso lee el archivo: se insiste.
function escribir(f, contenido) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const t = `${f}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(t, contenido, { flag: 'wx' });
    for (let intento = 0; ; intento++) {
      try { fs.renameSync(t, f); return; } catch (e) {
        if (intento >= 100 || !PASAJEROS.includes(e.code)) throw e;
        dormir(10);
      }
    }
  } catch (e) {
    fs.rmSync(t, { force: true });
    throw e;
  }
}

const archivoIndice = (datos) => path.join(datos, 'indice.json');
function leerIndice(datos) {
  const bytes = leerBytes(archivoIndice(datos));
  if (!bytes) return {};
  let indice = null;
  try { indice = JSON.parse(bytes.toString('utf8')); } catch { /* se trata abajo */ }
  if (!esObjeto(indice)) {
    throw fallo('alterado', `${archivoIndice(datos)} is damaged. Delete it and install again in each project.`);
  }
  return indice;
}
const guardarIndice = (datos, indice) => escribir(archivoIndice(datos), JSON.stringify(indice, null, 2));

// El índice guarda la firma de la persona sobre cada proyecto.json, y este la huella de sus reglas.
function guardarProyecto(dir, proyecto, firmante) {
  const bytes = JSON.stringify(proyecto, null, 2);
  const indice = leerIndice(datosDe(dir));
  escribir(path.join(dir, 'proyecto.json'), bytes);
  indice[proyecto.id] = firmante.firmarProyecto(proyecto.id, bytes);
  guardarIndice(datosDe(dir), indice);
}

// {proyecto, intacto}; proyecto null si falta o no se entiende.
function leerProyecto(dir) {
  const bytes = leerBytes(path.join(dir, 'proyecto.json'));
  let proyecto = null;
  let intacto = false;
  if (bytes) {
    try { proyecto = JSON.parse(bytes.toString('utf8')); } catch { /* null */ }
    if (!esObjeto(proyecto)) proyecto = null;
    try { intacto = proyectoValido(datosDe(dir), path.basename(dir), bytes, leerIndice(datosDe(dir))[path.basename(dir)]); } catch (e) {
      if (e.codigo !== 'alterado') throw e; // ocupado: no es lo mismo que cambiado
    }
  }
  return { proyecto, intacto };
}

// Los del índice y también los que tengan proyecto.json: si alguien borra el índice, se siguen viendo.
function listarProyectos(datosPedidos) {
  const datos = realODada(datosPedidos);
  const ids = new Set();
  try { Object.keys(leerIndice(datos)).forEach((id) => ids.add(id)); } catch { /* dañado */ }
  let nombres = [];
  try { nombres = fs.readdirSync(path.join(datos, 'proyectos')); } catch { /* aún no hay */ }
  for (const n of nombres) if (fs.existsSync(path.join(dirDe(datos, n), 'proyecto.json'))) ids.add(n);
  return [...ids].filter((id) => /^[0-9a-f]{16}$/.test(id)).sort().map((id) => dirDe(datos, id));
}

function archivosBajo(carpeta) {
  let entradas;
  try { entradas = fs.readdirSync(carpeta, { withFileTypes: true }); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return entradas.flatMap((e) => {
    const ruta = path.join(carpeta, e.name);
    return e.isDirectory() ? archivosBajo(ruta) : [ruta];
  });
}

// Lanza el hook instalado como lo haría Claude Code. null si niega como debe; si no, el motivo.
function autoprueba(dir, raiz) {
  const r = cp.spawnSync(CMD, ['/d', '/c', path.join(dir, 'hook.cmd')], {
    input: JSON.stringify({
      hook_event_name: 'PreToolUse', session_id: 'torbyn-autoprueba', tool_use_id: 'torbyn-autoprueba', cwd: raiz,
      tool_name: 'Bash', tool_input: { command: 'pwd' },
    }),
    encoding: 'utf8', timeout: 15000, windowsHide: true,
  });
  let salida = null;
  try { salida = JSON.parse(r.stdout).hookSpecificOutput; } catch { /* sin respuesta */ }
  const motivo = String(salida?.permissionDecisionReason ?? '');
  if (r.status === 0 && salida?.permissionDecision === 'deny' && /self-test passed|autoprueba correcta/.test(motivo)) return null;
  return motivo || String(r.stderr || '').trim() || r.error?.message || `exit ${r.status} with no answer`;
}

const partes = (v) => /(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? ''))?.slice(1).map(Number) ?? null;
function versionValida(version) {
  const v = partes(version);
  if (!v) return false;
  const m = partes(VERSION_MINIMA);
  const i = v.findIndex((n, k) => n !== m[k]);
  return i < 0 || v[i] > m[i];
}

// Motivo por el que unos ajustes gestionados apagan los hooks del proyecto, o null.
function apagadoPorGestionados(f = GESTIONADOS) {
  let o = null;
  try { o = JSON.parse(leerBytes(f)?.toString('utf8').replace(/^\uFEFF/, '') ?? 'null'); } catch { /* ilegible: no se sabe */ }
  if (!esObjeto(o)) return null;
  const soloPlugins = o.strictPluginOnlyCustomization;
  const clave = (o.disableAllHooks && 'disableAllHooks') || (o.allowManagedHooksOnly && 'allowManagedHooksOnly')
    || ((soloPlugins === true || (Array.isArray(soloPlugins) && soloPlugins.includes('hooks'))) && 'strictPluginOnlyCustomization');
  return clave ? `${f} has "${clave}": Claude Code will not use Torbyn's hooks.` : null;
}

// Ruta completa del primero de `nombres` que haya en el PATH de quien instala, o null.
function buscarEnPath(nombres, rutaPath = process.env.PATH) {
  for (const d of String(rutaPath ?? '').split(';').map((s) => s.replace(/"/g, '').trim())) {
    if (!path.isAbsolute(d)) continue;
    for (const n of nombres) {
      const f = path.join(d, n);
      if (fs.existsSync(f)) return f;
    }
  }
  return null;
}

const buscarClaude = (rutaPath) => buscarEnPath(['claude.exe', 'claude.cmd'], rutaPath);

// Texto de `claude --version`, o null si no se pudo saber.
function versionDe(claude) {
  if (!claude) return null;
  const opciones = { encoding: 'utf8', timeout: 20000, windowsHide: true };
  const r = /\.cmd$/i.test(claude)
    ? cp.spawnSync(CMD, ['/d', '/s', '/c', `""${claude}" --version"`], { ...opciones, windowsVerbatimArguments: true })
    : cp.spawnSync(claude, ['--version'], opciones);
  return r.status === 0 ? partes(r.stdout)?.join('.') ?? null : null;
}

module.exports = {
  CMD, GESTIONADOS, PASAJEROS, conCandado, apagadoPorGestionados, VERSION_MINIMA, NODE_MINIMO, PARTES_BIN, fallo, esObjeto, realODada, idDe, dirDe, datosDe, leerBytes, escribir, leerIndice,
  guardarIndice, guardarProyecto, leerProyecto, listarProyectos, archivosBajo, autoprueba, versionValida, buscarEnPath, buscarClaude, versionDe,
};
