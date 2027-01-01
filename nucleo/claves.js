'use strict';
// Configuración de agentes (Claude Code, MCP): a veces lleva claves y casi siempre no. Leerla entera siempre pregunta;
// una búsqueda por toda la carpeta solo si dentro hay algo que pueda ser una clave. Ante la duda, lo es.
const fs = require('node:fs');
const path = require('node:path');

const MAX = 256 * 1024;
const PALABRA = /pass(?:word|wd|phrase)?\b|pwd|secret|token|api[-_ ]?key|apikey|bearer|authorization|credential|private[-_ ]?key/i;
const FORMA = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|:\/\/[^/\s:@]{1,200}:[^/\s@]{1,200}@/i; // un UUID, o usuario:clave@ en una dirección
// Letras y cifras mezcladas, 20 o más seguidas.
const larga = (s) => FORMA.test(s) || (s.match(/\w{20,}/g) ?? []).some((x) => /\d/.test(x) && /[a-z]/i.test(x));
const REFERENCIA = /\$\{[^}]*\}|\$\w+|%\w+%/g;
const SUELTO = /^(?:true|false|\d{1,8})?$/i;

const deAgente = (f) => /[\\/]\.claude[\\/]settings[^\\/]*\.json$|[\\/]\.?mcp\.json$/i.test(f);

// valor: cualquier parte del JSON. clave: el nombre que lo lleva. enEntorno: está dentro de env o headers.
function sospecha(valor, clave, enEntorno, datos) {
  if (Array.isArray(valor)) return valor.some((v) => sospecha(v, clave, enEntorno, datos));
  if (valor !== null && typeof valor === 'object') {
    return Object.entries(valor).some(([k, v]) => larga(k) || sospecha(v, k, enEntorno || /^(?:env|headers)$/i.test(k), datos));
  }
  const s = String(valor ?? '');
  if (datos && s.toLowerCase().startsWith(`${datos.toLowerCase()}${path.sep}`)) return false; // los hooks de Torbyn
  const resto = s.replace(REFERENCIA, '').replace(/^\s*(?:bearer|basic|token)\s*$/i, '').trim();
  if (SUELTO.test(resto)) return false;
  return enEntorno || PALABRA.test(clave) || PALABRA.test(resto) || larga(resto);
}

// false solo si se entiende el archivo entero y nada en él parece una clave.
function puedeTenerClaves(f, datos) {
  try {
    if (fs.statSync(f).size > MAX) return true;
    return sospecha(JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), '', false, datos);
  } catch { return true; }
}

module.exports = { deAgente, puedeTenerClaves };
