'use strict';
// Lectura aproximada de órdenes de shell. No es un intérprete: sirve para reconocer
// rutas y programas. Lo que no entiende no se permite (eso lo decide decidir.js).
const fs = require('node:fs');

const ORDENES = ['Bash', 'PowerShell', 'Monitor'];
const dialectoDe = (herramienta) => (herramienta === 'PowerShell' ? 'powershell' : 'bash');

const NULO = /^(\/dev\/null|nul|\$null)$/i;

// -> {segmentos: [[{v, cruda, red}]], tuberia, sustitucion}
// v: la palabra sin comillas ni escapes; cruda: igual pero conservando las '\' (rutas de Windows en Bash).
// red: '>' si es el destino de una redirección, '<' si es su origen. Las que van a NUL se descartan.
// dialecto: 'bash', 'powershell' o 'cmd' (como bash, pero '#' no abre un comentario).
function partir(orden, dialecto) {
  const segmentos = [];
  let palabras = [];
  let v = '';
  let cruda = '';
  let hay = false;
  let citada = false;
  let red = null;
  let comilla = null;
  let ansi = false; // dentro de $'...'
  let tuberia = false;
  let sustitucion = false; // $(...), (...) o acentos graves: el resultado de una orden entra en otra
  const bash = dialecto !== 'powershell';
  const tildes = bash && orden.includes('`');
  const escape = bash ? '\\' : '`';
  const sumar = (a, b = a) => { v += a; cruda += b; hay = true; };
  const vaciar = () => { v = ''; cruda = ''; hay = false; citada = false; };
  const cerrarPalabra = () => {
    if (!hay) return;
    if (!(red === '>' && NULO.test(v))) palabras.push({ v, cruda, red });
    red = null;
    vaciar();
  };
  const cerrarSegmento = () => {
    cerrarPalabra();
    red = null;
    if (palabras.length) segmentos.push(palabras);
    palabras = [];
  };
  for (let i = 0; i < orden.length; i += 1) {
    const c = orden[i];
    const sig = orden[i + 1];
    if (comilla) {
      if (c === comilla) { comilla = null; ansi = false; }
      else if (ansi && c === '\\' && sig !== undefined) { sumar(sig, c + sig); i += 1; } // $'it\'s'
      else if (c === escape && comilla === '"' && sig !== undefined && (dialecto === 'powershell' || '"\\$`'.includes(sig))) {
        sumar(sig, c + sig); i += 1;
      } else {
        if (comilla === '"' && ((c === '$' && sig === '(') || (c === '`' && bash))) sustitucion = true;
        sumar(c);
      }
    } else if (c === '#' && !hay && dialecto !== 'cmd') {
      // Un comentario: su apóstrofo no abre comillas. En PowerShell, '<# ... #>' puede ocupar varias líneas.
      const bloque = !bash && orden[i - 1] === '<';
      let fin = orden.indexOf(bloque ? '#>' : '\n', i);
      if (tildes) { const f = orden.indexOf('`', i); if (f >= 0 && (fin < 0 || f < fin)) fin = f; } // `orden # nota`
      if (bloque) red = null;
      i = fin < 0 ? orden.length : fin + (bloque ? 1 : -1);
    } else if (!bash && c === '@' && !hay && (sig === "'" || sig === '"') && /^[ \t]*\r?\n/.test(orden.slice(i + 2, i + 40))) {
      // Texto de varias líneas de PowerShell: @' ... '@
      const fin = orden.indexOf(`\n${sig}@`, i + 2);
      const hasta = fin < 0 ? orden.length : fin;
      const cuerpo = orden.slice(orden.indexOf('\n', i) + 1, hasta).replace(/\r$/, '');
      if (sig === '"' && cuerpo.includes('$(')) sustitucion = true;
      hay = true; citada = true;
      sumar(cuerpo);
      i = fin < 0 ? orden.length : fin + 2;
    } else if (bash && c === '$' && sig === "'") { comilla = "'"; ansi = true; hay = true; citada = true; i += 1; }
    else if (c === '"' || c === "'") { comilla = c; hay = true; citada = true; }
    else if (c === escape && sig !== undefined) {
      if (sig !== '\n' && sig !== '\r') sumar(sig, c === '\\' ? c + sig : sig);
      i += 1;
    } else if (c === ' ' || c === '\t' || c === '\r') cerrarPalabra();
    else if (c === '<' || c === '>') {
      // El número de descriptor ('2>') no es un argumento.
      if (hay && !citada && /^(\d+|\*)$/.test(v)) vaciar(); else cerrarPalabra();
      red = c;
      if (c === '>' && sig === '|') i += 1;
      else if (sig === '&') {
        i += 1;
        const fd = /^[\d-]+/.exec(orden.slice(i + 1, i + 12)); // '2>&1' no escribe ningún archivo
        if (fd) { i += fd[0].length; red = null; }
      }
    } else if (c === '&' && sig === '>') cerrarPalabra(); // '&>archivo'
    else if (';&|\n()`'.includes(c)) {
      if (c === '(' || (c === '`' && bash)) sustitucion = true;
      if (c === '|') { if (sig === '|') i += 1; else tuberia = true; }
      cerrarSegmento();
    } else sumar(c);
  }
  cerrarSegmento();
  return { segmentos, tuberia, sustitucion };
}

// Sin llaves alrededor (con una regex sería cuadrático).
function sinLlaves(s) {
  let i = 0;
  let f = s.length;
  while (i < f && (s[i] === '{' || s[i] === '}')) i += 1;
  while (f > i && (s[f - 1] === '{' || s[f - 1] === '}')) f -= 1;
  return s.slice(i, f);
}

const baseDe = (p) => sinLlaves(p).split(/[\\/]/).pop().toLowerCase();

const PALABRAS_CLAVE = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!']);
const ENVOLTORIOS = new Set(['sudo', 'env', 'nohup', 'time', 'timeout', 'command', 'exec', 'call', 'start', 'xargs', 'npx', 'eval', '.',
  'start-process', 'nice', 'busybox', ...PALABRAS_CLAVE]);
const INTERPRETES = new Set(['bash', 'sh', 'zsh', 'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe']);
const BANDERA_GUION = /^(-c|-command|\/c|\/\/c|\/k|-lc)$/i;

// Programas que de verdad arrancan en un segmento, mirando a través de envoltorios.
// -> {nombres: string[], guiones: string[] (texto que ejecutará otro intérprete)}
function ejecutados(palabras) {
  const t = palabras.map((p) => p.cruda);
  const nombres = [];
  const guiones = [];
  let i = 0;
  while (i < t.length) {
    const w = t[i];
    if (/^(\$?[A-Za-z_][\w:]*=|-|\d+[smhd]?$|[{}]+$)/.test(w)) { i += 1; continue; }
    const n = baseDe(w);
    nombres.push(n);
    if (ENVOLTORIOS.has(n)) {
      if (n === 'eval') guiones.push(t.slice(i + 1).join(' '));
      i += 1;
      continue;
    }
    if (INTERPRETES.has(n)) {
      const j = t.findIndex((a, k) => k > i && BANDERA_GUION.test(a));
      if (j >= 0) guiones.push(t.slice(j + 1).join(' '));
      else {
        const guion = t.slice(i + 1).find((a) => !/^[-/]/.test(a));
        if (guion) nombres.push(baseDe(guion));
      }
    } else if (n === 'node' || n === 'node.exe') {
      const guion = t.slice(i + 1).find((a) => !a.startsWith('-'));
      if (guion) nombres.push(baseDe(guion));
    }
    break;
  }
  return { nombres, guiones };
}

// Orden completa más los guiones que pasa a otros intérpretes (bash -c '...', cmd /c ...).
function analizar(orden, dialecto) {
  const r = partir(orden, dialecto);
  const programas = [];
  const segmentos = [];
  const ver = (lista, hondo) => {
    for (const seg of lista) {
      segmentos.push(seg);
      const e = ejecutados(seg);
      programas.push(...e.nombres);
      if (hondo < 3) for (const g of e.guiones) ver(partir(g, dialecto === 'bash' ? 'cmd' : dialecto).segmentos, hondo + 1);
    }
  };
  ver(r.segmentos, 0);
  return { ...r, segmentos, programas };
}

// Trozos de una palabra que pueden ser una ruta: entera, tras '=', 'rev:ruta', '@archivo', 'a,b'.
const MAX_TROZO = 4096;
function posibles(palabra) {
  const salida = new Set();
  const meter = (s) => {
    if (s.length > MAX_TROZO) return;
    let limpio = s.replace(/^@+/, '');
    let i = 0;
    while (limpio[i] === '{') i += 1;
    let f = limpio.length;
    while (f > i && limpio[f - 1] === '}') f -= 1;
    if (f < limpio.length && /\$\{[\w:]+$/.test(limpio.slice(Math.max(i, f - 64), f))) f += 1; // ${HOME}
    limpio = limpio.slice(i, f);
    if (limpio) salida.add(limpio);
  };
  for (const w of new Set([palabra.v, palabra.cruda])) {
    if (w.includes(',')) w.split(',').forEach(meter);
    if (w.length > MAX_TROZO) continue;
    meter(w);
    const igual = w.indexOf('=');
    if (igual >= 0) meter(w.slice(igual + 1));
    const dos = /^(?!\$\{?env:)(?:-[^:=]+|[^\\/:=]{2,}):(.+)$/i.exec(w);
    if (dos) meter(dos[1]);
  }
  return [...salida];
}

const CAMBIA_CARPETA = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl', 'push-location']);
const MAX_BASES = 16;

// Carpetas desde las que resolver: cwd, las que van dejando los cd encadenados y las de --prefix y -C.
// Si no caben todas, la lista lleva recortada = true.
function bases(analisis, cwd, resolverRuta) {
  const lista = [cwd];
  lista.recortada = false;
  const sumar = (d) => {
    if (!d || lista.includes(d)) return;
    if (lista.length >= MAX_BASES) lista.recortada = true;
    else lista.push(d);
  };
  const carpeta = (w, base) => {
    const r = resolverRuta(w, base);
    return r.abs && !r.abs.startsWith('\\\\') ? r.abs : null;
  };
  // Además de encadenada, la carpeta vista desde cwd si existe (por si un cd anterior falla).
  const tambienDesdeCwd = (w) => {
    const d = carpeta(w, cwd);
    if (!d || lista.includes(d)) return;
    try { if (fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()) sumar(d); } catch { /* no se puede mirar */ }
  };
  let actual = cwd;
  for (const seg of analisis.segmentos) {
    const t = seg.map((p) => p.cruda);
    const i = t.findIndex((w) => !PALABRAS_CLAVE.has(w.toLowerCase()) && w !== '{');
    if (i >= 0 && CAMBIA_CARPETA.has(t[i].toLowerCase())) {
      const destino = t.slice(i + 1).find((a) => !/^-|^\/d$/i.test(a));
      const nueva = destino && carpeta(destino, actual);
      if (nueva) {
        sumar(nueva);
        tambienDesdeCwd(destino);
        actual = nueva;
      }
    }
    t.forEach((a, k) => {
      const w = (a === '--prefix' || a === '-C') ? t[k + 1] : a.startsWith('--prefix=') ? a.slice(9) : null;
      if (!w) return;
      sumar(carpeta(w, actual));
      tambienDesdeCwd(w);
    });
  }
  return lista;
}

// Primera palabra de un segmento, saltando las palabras clave del shell.
function primeraDe(seg) {
  const i = seg.findIndex((p) => !PALABRAS_CLAVE.has(p.v.toLowerCase()) && p.v !== '{' && p.v !== '}');
  if (i < 0) return { primera: '', resto: [], tal: [] };
  const despues = seg.slice(i + 1);
  const tal = despues.map((p) => p.v); // con mayúsculas: 'git -C' no es 'git -c'
  return { primera: seg[i].v.toLowerCase(), resto: tal.map((w) => w.toLowerCase()), tal, despues };
}

// Dónde está el subcomando de git, saltando las opciones globales que no cambian lo que hace.
function subcomandoGit(tal) {
  let i = 0;
  for (;;) {
    if (tal[i] === '-C') i += 2;
    else if (/^(--no-pager|--no-optional-locks|-P)$/.test(tal[i])) i += 1;
    else return i;
  }
}

// El mensaje de commit que escribe Claude Code: "$(cat <<'EOF' ... EOF )". Es texto, no una orden.
const TEXTO_HEREDOC = /^\$\(cat <<'(\w+)'\n(?:(?!\1\n)[^\n]*\n)*\1\n[ \t]*\)$/;

// Palabras que son el mensaje de 'git commit -m' o 'git tag -m': no nombran archivos.
function mensajes(seg) {
  const { primera, tal, despues } = primeraDe(seg);
  const salida = new Set();
  if (primera !== 'git') return salida;
  const s = subcomandoGit(tal);
  if (tal[s] !== 'commit' && tal[s] !== 'tag') return salida;
  for (let k = s + 1; k < despues.length && despues[k].v !== '--'; k += 1) {
    const w = despues[k];
    let m = null;
    if (/^(-[a-zA-Z]*m|--message)$/.test(w.v)) { k += 1; m = despues[k]; }
    else if (/^(--message=|-m.)/.test(w.v)) m = w;
    // Con sustituciones puede ejecutar algo: entonces se mira como lo demás.
    if (m && !m.red && (!/[$`]/.test(m.v) || TEXTO_HEREDOC.test(m.v))) salida.add(m);
  }
  return salida;
}

// En 'cat > x <<EOF' el cuerpo es texto que se escribe. Solo esa forma exacta: cualquier otra cosa se mira entera.
function sinCuerpo(orden) {
  const salto = orden.indexOf('\n');
  if (salto < 0 || orden.includes('\r')) return orden;
  const linea = orden.slice(0, salto);
  const m = /(?<!\\)<<-?[ \t]*(?:'(\w+)'|"(\w+)"|(\w+))(?=[ \t>]|$)/.exec(linea);
  if (!m) return orden;
  const sola = `${linea.slice(0, m.index)} ${linea.slice(m.index + m[0].length)}`.trimEnd();
  if (sola.endsWith('\\') || !/^[ \t]*(?:cat|tee)(?:(?:[ \t]*>>?[ \t]*|[ \t]+)[\p{L}\p{N}_./\\:-]+)*$/u.test(sola)) return orden;
  const marca = m[1] ?? m[2] ?? m[3];
  const cuerpo = orden.slice(salto + 1).split('\n');
  const fin = cuerpo.findIndex((l) => (m[0].startsWith('<<-') ? l.replace(/^\t+/, '') : l) === marca);
  if (fin < 0 || cuerpo.slice(fin + 1).some((l) => l.trim())) return orden;
  // Sin comillas en la marca, el shell expande el cuerpo.
  if (m[3] && cuerpo.slice(0, fin).some((l) => /[$`\\]/.test(l))) return orden;
  return sola;
}

// 'cp origen destino' solo escribe en el destino. null si no es esa forma.
function soloDestino(seg) {
  const { primera, despues } = primeraDe(seg);
  if (primera !== 'cp') return null;
  const args = despues.filter((p) => !p.red);
  const sueltos = args.filter((p) => !p.v.startsWith('-'));
  if (sueltos.length !== 2 || sueltos.some((p) => p.v.includes('{'))) return null;
  return args.every((p) => !p.v.startsWith('-') || /^-[rRfpavnui]+$/.test(p.v)) ? sueltos[1] : null;
}

// Guion de sed que solo imprime líneas.
const SED_IMPRIME = /^(\d+|\$)(,(\d+|\$))?p(;(\d+|\$)(,(\d+|\$))?p)*$/;

// ---- Solo leer ----

const LEEN = new Set(['ls', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'jq', 'diff', 'test', '[', 'stat', 'file',
  'get-content', 'get-childitem', 'select-string', 'test-path', 'get-item', 'resolve-path', 'get-filehash']);
const GIT_LEE = new Set(['add', 'diff', 'show', 'log', 'status', 'blame', 'ls-files', 'check-ignore', 'rev-parse']);

// ¿Este segmento solo lee lo que nombra? Sus destinos de redirección se miran aparte.
function soloLee(seg) {
  let { primera, resto, tal, despues = [] } = primeraDe(seg);
  const opciones = tal.filter((w) => w.startsWith('-'));
  if (primera === 'less') return tal.every((w) => !/^[-+]/.test(w) || /^-[NSRXFMminsqJgeW]+$/.test(w));
  if (primera === 'sed') {
    return opciones.includes('-n') && opciones.every((w) => /^-[nEr]$/.test(w))
      && SED_IMPRIME.test(tal.find((w) => !w.startsWith('-')) ?? '');
  }
  if (primera === 'sort') return opciones.every((w) => /^(-[bdfghiMnRrVsuz]+|-k[\d.,bdfghiMnRrV]*|-t.)$/.test(w));
  if (primera === 'python' || primera === 'python3') {
    const args = despues.filter((p) => !p.red).map((p) => p.v);
    const tras = args.slice(2);
    // Con un segundo nombre, json.tool escribe en él.
    return args[0] === '-m' && args[1] === 'json.tool' && tras.filter((w) => !w.startsWith('-')).length === 1
      && tras.every((w) => !w.startsWith('-') || /^--(sort-keys|compact|no-ensure-ascii|json-lines|tab|no-indent)$/.test(w));
  }
  if (primera === 'npx') { primera = resto[0] ?? ''; resto = resto.slice(1); }
  if (primera === 'prettier') {
    return resto.some((w) => w === '--check' || w === '-c') && !resto.some((w) => w === '--write' || w === '-w');
  }
  if (primera === 'git') {
    const sub = tal[0] === '-C' ? resto[2] : resto[0];
    return GIT_LEE.has(sub) && !resto.some((w) => /^--(output|ext-diff|exec)/.test(w));
  }
  if (primera === 'rg') return !resto.some((w) => w === '--pre' || w.startsWith('--pre='));
  return primera === '' || LEEN.has(primera) || CAMBIA_CARPETA.has(primera);
}

// Programas que, al final de una tubería, actúan sobre los nombres que les llegan.
const CONSUMEN = new Set(['xargs', 'parallel', 'foreach-object', '%', 'foreach', 'read', 'iex', 'invoke-expression',
  'bash', 'sh', 'zsh', 'pwsh', 'powershell', 'cmd']);
// En PowerShell, además, los de mover y borrar toman la ruta de la tubería.
const DE_TUBERIA = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir', 'move-item', 'mi', 'mv', 'move',
  'rename-item', 'rni', 'ren', 'clear-content']);
const consumeNombres = (seg, dialecto) => {
  const { primera } = primeraDe(seg);
  return CONSUMEN.has(primera) || (dialecto === 'powershell' && DE_TUBERIA.has(primera));
};

// ---- ¿Ejecuta código? ----

// Programas que no ejecutan código del proyecto. Lo que no esté aquí se supone que sí.
const NO_EJECUTAN = new Set([...LEEN, ...CAMBIA_CARPETA, 'git', 'pwd', 'get-location', 'echo', 'write-output', 'printf',
  'mkdir', 'rmdir', 'rm', 'mv', 'cp', 'touch', 'del', 'erase', 'rd', 'ri', 'ren', 'copy', 'move', 'dir', 'gci', 'gc', 'type',
  'new-item', 'remove-item', 'move-item', 'copy-item', 'rename-item', 'which', 'du', 'df', 'sort', 'uniq', 'cut', 'tr', 'tee', 'ln',
  'truncate', 'date', 'whoami', 'true', 'false', 'find', 'popd', 'fi', 'done']);
// Subcomandos de git que no ejecutan ganchos ni guiones (con la configuración ya mirada en gitconfig.js).
const GIT_NO_EJECUTA = new Set(['status', 'log', 'diff', 'show', 'blame', 'ls-files', 'rev-parse', 'check-ignore', 'branch',
  '--version', 'version']);

function gitEjecuta(seg) {
  const { tal, despues } = primeraDe(seg);
  const s = subcomandoGit(tal);
  if (!GIT_NO_EJECUTA.has(tal[s])) return true;
  const args = despues.slice(s + 1).filter((p) => !p.red).map((p) => p.v);
  if (args.some((w) => /^--(ext-diff|textconv|show-signature|exec|edit-description)|%G/.test(w))) return true;
  // Crear o mover una rama corre ganchos; solo listar, no.
  return tal[s] === 'branch' && args.some((w) => !/^(-a|-r|-v|-vv|--list|--show-current)$/.test(w));
}

const CON_GUION = /^(-exec|-execdir|-ok|-okdir|--pre(=.*)?|--compress-program(=.*)?)$/;

function ejecutaCodigo(seg) {
  if (/^\$?[A-Za-z_][\w:]*=/.test(seg[0].v)) return true; // VARIABLE=... cambia lo que hace lo siguiente
  const { primera, resto, tal } = primeraDe(seg);
  if (primera === '') return false;
  if (primera === 'git') return gitEjecuta(seg);
  return !NO_EJECUTAN.has(primera) || resto.some((w) => CON_GUION.test(w));
}

module.exports = {
  ORDENES, CAMBIA_CARPETA, dialectoDe, partir, analizar, ejecutados, posibles, bases, baseDe,
  soloLee, consumeNombres, ejecutaCodigo, primeraDe, subcomandoGit, mensajes, sinCuerpo, soloDestino,
};
