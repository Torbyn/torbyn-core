'use strict';
// Rutas de Windows y globs. Solo lee el disco.
const fs = require('node:fs');
const path = require('node:path');

// Variables que se reconocen al principio de una ruta: nombre -> trozos bajo el usuario.
const VARIABLES = { home: [], userprofile: [], localappdata: ['AppData', 'Local'], appdata: ['AppData', 'Roaming'] };
const VAR = /^(?:~(?=$|[\\/])|\$\{(?:env:)?(\w+)\}|\$(?:env:)?(\w+)|%(\w+)%)/i;
const DISPOSITIVO = /^(con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])(\..*)?$/i;
const MAX_RUTA = 4096; // más larga: no se pregunta al disco

// Sin puntos ni espacios al final (con una regex sería cuadrático).
function sinCola(s) {
  let f = s.length;
  while (f && (s[f - 1] === '.' || s[f - 1] === ' ')) f -= 1;
  return s.slice(0, f);
}

function expandir(p, usuario) {
  const m = VAR.exec(p);
  if (!m) return p;
  const nombre = (m[1] || m[2] || m[3] || 'home').toLowerCase();
  if (!usuario || !Object.hasOwn(VARIABLES, nombre)) return p;
  return path.join(usuario, ...VARIABLES[nombre]) + p.slice(m[0].length);
}

// Qué hay en esa ruta: {real} si existe, {} si no, y {rara} si no se puede saber.
function mirar(ruta) {
  try {
    if (!fs.lstatSync(ruta, { throwIfNoEntry: false })) return {};
  } catch { return { rara: 'ruta que no se puede comprobar' }; }
  try { return { real: fs.realpathSync.native(ruta) }; } catch { return { rara: 'enlace que no se puede seguir' }; }
}

// resolver(p, {cwd, usuario, msys, memo}) -> {abs, lex, rara}
//   lex: ruta absoluta tal como se pidió, ya limpia; abs: la real (junctions, nombres cortos).
//   rara: motivo por el que no se puede dar por buena (no impide que un bloqueo la reconozca), o null.
//   msys: acepta /c/... como C:\... (órdenes de Git Bash).
//   memo: Map para no preguntar dos veces por lo mismo dentro de una decisión.
function resolver(p, { cwd, usuario, msys = false, memo = null } = {}) {
  if (typeof p !== 'string' || !p) return { abs: null, lex: null, rara: 'ruta vacía' };
  let rara = null;
  const marcar = (m) => { rara = rara || m; };
  // Quien la use puede recortarla: se juzga recortada y no se da por buena.
  let s = p.trim();
  if (s !== p) marcar('espacios al principio o al final');
  if (s.includes('\0')) { marcar('carácter nulo'); s = s.replace(/\0/g, ''); }
  s = expandir(s, usuario).replace(/\//g, '\\');

  if (/^\\\\[?.]\\/.test(s)) {
    marcar('prefijo \\\\?\\ o dispositivo');
    s = s.slice(4).replace(/^UNC\\/i, '\\\\');
  }
  if (s.startsWith('\\\\')) {
    marcar('ruta de red (UNC)');
    // El recurso administrativo del propio equipo es un disco local.
    const local = /^\\\\(?:localhost|127\.0\.0\.1)\\([A-Za-z])\$(?=\\|$)/i.exec(s);
    // Cualquier otra ruta de red no se toca: preguntar por ella ya saldría a la red.
    if (!local) return { abs: s, lex: s, rara };
    s = `${local[1]}:${s.slice(local[0].length) || '\\'}`;
  }
  const unidadMsys = /^\\([A-Za-z])(?=\\|$)/.exec(s);
  if (unidadMsys) {
    if (msys) s = `${unidadMsys[1]}:${s.slice(2) || '\\'}`;
    else marcar('ruta al estilo /c/');
  }
  if (/^[A-Za-z]:(?!\\)/.test(s)) marcar('ruta relativa a una unidad');

  const unidad = /^[A-Za-z]:/.exec(s);
  const limpio = s.slice(unidad ? 2 : 0).split('\\').map((seg) => {
    if (seg === '' || seg === '.' || seg === '..') return seg;
    let v = seg;
    if (v.includes(':')) { marcar('flujo alternativo'); v = v.slice(0, v.indexOf(':')); }
    if (/[. ]$/.test(v)) { marcar('punto o espacio final'); v = sinCola(v); }
    if (DISPOSITIVO.test(v)) marcar('nombre de dispositivo');
    return v;
  }).join('\\');
  const lex = path.resolve(cwd || process.cwd(), (unidad ? unidad[0] : '') + limpio);

  if (lex.length > MAX_RUTA) {
    marcar('ruta demasiado larga');
    return { abs: lex, lex, rara };
  }

  let actual = lex;
  const resto = [];
  for (;;) {
    const clave = actual.toLowerCase();
    let hay = memo?.get(clave);
    if (!hay) { hay = mirar(actual); memo?.set(clave, hay); }
    if (hay.rara) marcar(hay.rara);
    if (hay.real) return { abs: path.join(hay.real, ...resto), lex, rara };
    const padre = path.dirname(actual);
    if (padre === actual) return { abs: lex, lex, rara };
    resto.unshift(path.basename(actual));
    actual = padre;
  }
}

// Lo que puede tocar `p`, para reconocer un bloqueo. `/c/x` se mira de las dos formas: no se sabe quién la convierte.
function lecturas(p, opciones) {
  const r = resolver(p, opciones);
  const otra = /^\s*[\\/][A-Za-z]([\\/]|\s*$)/.test(p) ? resolver(p, { ...opciones, msys: true }) : null;
  return [r.abs, r.lex, ...(otra ? [otra.abs, otra.lex] : [])];
}

function dentro(hijo, padre) {
  const a = hijo.toLowerCase();
  const b = padre.toLowerCase().replace(/\\+$/, '');
  return a === b || a.startsWith(`${b}\\`);
}

const compilados = new Map();

// '*' y '?' dentro de un tramo; '**' cualquier número de tramos. 'X/**' incluye a X.
function glob(patron, banderas = 'i') {
  const clave = `${banderas}\n${patron}`;
  let re = compilados.get(clave);
  if (!re) {
    if (compilados.size > 2000) compilados.clear();
    re = compilar(patron, banderas);
    compilados.set(clave, re);
  }
  return re;
}

function compilar(patron, banderas) {
  const tramos = patron.replace(/\\/g, '/').split('/');
  let re = '';
  let barra = false;
  tramos.forEach((t, i) => {
    if (t === '**') {
      if (i === tramos.length - 1) re += barra ? '(?:/.*)?' : '.*';
      else { re += `${barra ? '/' : ''}(?:[^/]*/)*`; barra = false; }
      return;
    }
    re += (barra ? '/' : '') + t.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
    barra = true;
  });
  return new RegExp(`^${re}$`, banderas);
}

// ¿Casa la ruta absoluta con alguno de los globs? Sustituye ${datos}, ${proyecto} y ${usuario}.
// Los que empiezan por '**/' se miran respecto al proyecto cuando la ruta está dentro.
// Un glob que empieza por '!' excluye.
function casa(patrones, abs, { raiz, datos, usuario }) {
  if (!abs) return false;
  const valores = { datos, proyecto: raiz, usuario };
  const entera = abs.replace(/\\/g, '/');
  const relativa = raiz && dentro(abs, raiz) ? path.relative(raiz, abs).replace(/\\/g, '/') : null;
  const uno = (p) => {
    const puesto = p.replace(/\$\{(datos|proyecto|usuario)\}/g, (_, k) => String(valores[k]).replace(/\\/g, '/').replace(/\/+$/, ''));
    return glob(puesto).test(p.startsWith('**/') && relativa !== null ? relativa : entera);
  };
  return patrones.some((p) => !p.startsWith('!') && uno(p)) && !patrones.some((p) => p.startsWith('!') && uno(p.slice(1)));
}

module.exports = { expandir, resolver, lecturas, dentro, glob, casa };
