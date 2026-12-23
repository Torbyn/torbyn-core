'use strict';
// ¿El programa, o su configuración, pueden venir del proyecto? Ante la duda, sí.
const fs = require('node:fs');
const path = require('node:path');
const { resolver, dentro } = require('./rutas');

// Variables que dicen de dónde saca código o configuración cada programa.
const PYTHON = ['PYTHONPATH', 'PYTHONHOME', 'PYTHONUSERBASE', 'PIP_CONFIG_FILE', 'VIRTUAL_ENV'];
const NODE = ['NODE_PATH', 'NPM_CONFIG_PREFIX', 'NPM_CONFIG_USERCONFIG', 'NPM_CONFIG_GLOBALCONFIG'];
const PROPIAS = { python: PYTHON, python3: PYTHON, pip: PYTHON, node: NODE, npm: NODE };
const NODE_LAS_LEE = new Set(['node', 'npm']);
const EXTENSIONES = ['', '.exe', '.cmd', '.bat', '.com', '.ps1'];

// En un hilo, process.env distingue mayúsculas también en Windows: se pasa todo a mayúsculas.
const normalizar = (env) => Object.fromEntries(Object.entries(env).map(([k, v]) => [k.toUpperCase(), String(v)]));

// Las entradas vacías no cuentan: ni Git Bash (probado) ni PowerShell buscan en ellas.
const trozos = (v) => String(v ?? '').split(';').map((s) => s.replace(/"/g, '').trim()).filter(Boolean);

const esArchivo = (f) => { try { return fs.statSync(f, { throwIfNoEntry: false })?.isFile() === true; } catch { return true; } };

// ¿Ruta relativa o dentro del proyecto?
function delProyecto(ruta, ctx) {
  if (!path.win32.isAbsolute(ruta)) return true;
  const r = resolver(ruta, { cwd: ctx.raiz, usuario: ctx.usuario, memo: ctx.memo });
  return !r.abs || dentro(r.abs, ctx.raiz) || dentro(r.lex, ctx.raiz);
}

// ¿`programa`, lanzado desde `cwd`, es el del equipo y no lee nada del proyecto por el entorno?
function programaLimpio(programa, dialecto, cwd, ctx) {
  const env = ctx.entorno;
  const nombre = programa.toLowerCase();
  const ruta = trozos(env.PATH);
  if (!ruta.length) return false;
  // hook.cmd borra NODE_OPTIONS y NODE_PATH antes de arrancar node, y deja esta marca si las había.
  if (env.TORBYN_NODE && NODE_LAS_LEE.has(nombre)) return false;
  // Git Bash antepone HOME\bin al PATH y ejecuta BASH_ENV; PowerShell carga módulos de PSModulePath.
  const variables = [...(dialecto === 'powershell' ? ['PSMODULEPATH'] : ['BASH_ENV', 'HOME']), ...(PROPIAS[nombre] ?? [])];
  if ([...ruta, ...variables.flatMap((v) => trozos(env[v]))].some((r) => delProyecto(r, ctx))) return false;
  if (EXTENSIONES.some((x) => esArchivo(path.join(cwd, nombre + x)))) return false;
  if (nombre !== 'npm') return true;
  // npm lee el .npmrc del proyecto.
  for (let d = cwd; ; d = path.dirname(d)) {
    if (esArchivo(path.join(d, '.npmrc'))) return false;
    if (d.toLowerCase() === ctx.raiz.toLowerCase() || path.dirname(d) === d) return true;
  }
}

module.exports = { normalizar, trozos, esArchivo, delProyecto, programaLimpio };
