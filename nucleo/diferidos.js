'use strict';
// Archivos del proyecto que Claude Code ejecuta por su cuenta: los que nombran los hooks, statusLine, servidores MCP...
// de los ajustes de la persona. Escribir en ellos es ejecutar código sin que ninguna orden pase por aquí.
const fs = require('node:fs');
const path = require('node:path');
const { resolver, glob } = require('./rutas');

const SIN_EJECUTAR = new Set(['type', 'matcher', 'timeout', '$schema', 'model']);
const INTERPRETE = /(^|\/)(node|deno|bun|tsx|ts-node|python[\d.]*|py|ruby|perl|php|bash|sh|zsh|pwsh|powershell)(\.exe)?$/i;
const ENTRADA = /^(index|main|__main__|__init__|package)\.[a-z0-9]+$/; // lo que arranca al nombrar una carpeta

// Textos de unos ajustes que pueden ejecutar algo. Los permisos nombran rutas, pero no ejecutan nada.
function textos(valor, salida = [], hondo = 0) {
  if (typeof valor === 'string') salida.push(valor);
  else if (Array.isArray(valor)) valor.forEach((v) => textos(v, salida, hondo + 1));
  else if (valor && typeof valor === 'object' && hondo < 12) {
    if (typeof valor.command === 'string' && Array.isArray(valor.args)) salida.push([valor.command, ...valor.args].join(' '));
    for (const [k, v] of Object.entries(valor)) if (!SIN_EJECUTAR.has(k) && (hondo || k !== 'permissions')) textos(v, salida, hondo + 1);
  }
  return salida;
}

const sinExtension = (s) => s.replace(/\.[a-z0-9]{1,5}$/, '');

// ¿Nombra `texto` el archivo? abs y rel, en minúsculas y con '/'. Se compara por el final: el ajuste puede cambiar de
// carpeta antes, o empezar por una variable.
function nombra(texto, abs, rel, ctx) {
  // Sin comillas: "$CLAUDE_PROJECT_DIR"/x y $CLAUDE_PROJECT_DIR/x son lo mismo.
  const s = texto.replace(/["'`]/g, '').replace(/[\\/]+/g, '/');
  const bajo = s.toLowerCase();
  // La ruta entera seguida, aunque lleve espacios.
  if (rel.includes(' ') && [rel, sinExtension(rel)].some((r) => bajo.includes(r))) return true;
  const carpeta = path.posix.dirname(abs);
  const deEntrada = ENTRADA.test(path.posix.basename(abs));
  let anterior = '';
  for (const crudo of s.split(/[\s;&|<>()=,]+/)) {
    // Una palabra suelta (test, tools) solo es un archivo si se la pasan a un intérprete.
    const trasInterprete = INTERPRETE.test(anterior);
    if (!crudo.startsWith('-')) anterior = crudo;
    if (/^\.{1,2}\/?$/.test(crudo)) {
      if (trasInterprete && deEntrada && !rel.includes('/')) return true; // `node .`
      continue;
    }
    if (/^[\w-]+$/.test(crudo) && !trasInterprete) continue;
    const trozo = crudo.toLowerCase().replace(/^(\$\w+|\$\{[^}]*\}|%\w+%|~|[a-z]:|\/[a-z](?=\/))(?=\/)/, '').replace(/^\/+/, '')
      .replace(/^(\.{1,2}\/)+/, '').replace(/\/\.(?=\/|$)/g, '').replace(/\/+$/, '');
    if (!trozo) continue;
    const acaba = (en) => en === trozo || en.endsWith(`/${trozo}`);
    if (acaba(abs) || acaba(sinExtension(abs)) || (deEntrada && acaba(carpeta))) return true;
    // python -m paquete.modulo
    const modulo = /^\w+(\.\w+)+$/.test(trozo) && trozo.replace(/\./g, '/');
    if (modulo && (sinExtension(abs).endsWith(`/${modulo}`) || (deEntrada && carpeta.endsWith(`/${modulo}`)))) return true;
    if (trozo.split('*').length > 6) return true; // la expresión regular podría atascarse: se da por nombrado
    if (/[*?]/.test(trozo) && /[^*?./]/.test(trozo) && glob(`**/${trozo}`).test(abs)) return true;
    // Un enlace del proyecto que lleva a este archivo, o a una carpeta que lo contiene.
    if (crudo.length < 300 && /[\\/.]/.test(crudo) && !/[*?$%]/.test(trozo)) {
      const real = resolver(trozo, { cwd: ctx.raiz, usuario: ctx.usuario, memo: ctx.memo }).abs?.toLowerCase().replace(/\\/g, '/');
      if (real === abs) return true;
    }
  }
  return false;
}

// -> el archivo de ajustes que nombra `abs`, o null.
function loEjecutaUnAjuste(abs, ctx) {
  const { raiz, usuario } = ctx;
  const normal = (p) => p.toLowerCase().replace(/\\/g, '/');
  const rel = normal(path.relative(raiz, abs));
  for (const f of [path.join(raiz, '.claude', 'settings.json'), path.join(raiz, '.claude', 'settings.local.json'),
    path.join(raiz, '.mcp.json'), path.join(usuario, '.claude', 'settings.json')]) {
    let ajustes;
    try { ajustes = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { continue; } // Claude Code tampoco lo usa
    if (textos(ajustes).some((t) => nombra(t, normal(abs), rel, ctx))) return f;
  }
  return null;
}

module.exports = { loEjecutaUnAjuste };
