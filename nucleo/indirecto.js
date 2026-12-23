'use strict';
// ¿Una orden llega a `torbyn` sin nombrarlo a la cara? Variables, alias, textos partidos o codificados, copias, enlaces y
// guiones que lo llaman. No es un intérprete: mira qué se ejecuta y con qué forma de argumentos. Nombrar no es ejecutar.
// Lo que no se puede saber es `desconocido` (riesgo, se pregunta) y solo se bloquea si lleva los argumentos de Torbyn.
const fs = require('node:fs');
const path = require('node:path');
const { partir, primeraDe, subcomandoGit, mensajes, ejecutaCodigo } = require('./ordenes');
const { resolver, glob } = require('./rutas');

const NOMBRES = new Set(['torbyn', 'torbyn.cmd', 'torbyn.js']);
const SEP = '[ \\t"\'`,;()\\[\\]]{1,8}';
const CARPETA = '(?:\\.{1,2}|[^\\s"\'`,]{0,300}[\\\\/:$%~][^\\s"\'`,]{0,300})';
const CODIGO_COLA = '[0-9a-f]{4,64}(?![\\w./\\\\-])'; // el de una acción pendiente
const FORMA = `(?:(?:modo|mode|[$%!@][^\\s"'\`,]{0,60})${SEP}${CARPETA}${SEP}(?:observar|controlar|observe|enforce)(?![\\w./\\\\-])`
  + `|(?:desinstalar|uninstall)${SEP}${CARPETA}(?=$|[\\s"'\`,)\\]])|(?:reglas|rules)${SEP}${CARPETA}${SEP}(?:aceptar|accept)(?![\\w-])|(?:aprobar|approve|negar|deny)${SEP}${CODIGO_COLA})`;
// La carpeta que nombran unos argumentos con la forma de los de Torbyn. Se comprueba aparte que sea de un proyecto controlado.
const UNA = '("[^"\\n]{1,300}"|\'[^\'\\n]{1,300}\'|[^\\s"\'`,;()\\[\\]]{1,300})';
const ARGUMENTOS = new RegExp(`(?:^|[\\s"'\`,(\\[=])(?:(?:modo|mode|[$%!@][^\\s"'\`,]{0,60})${SEP}${UNA}${SEP}(?:observar|controlar|observe|enforce)(?![\\w./\\\\-])|(desinstalar)(?:["'\`]?[ \\t,(\\[]{1,6}|${SEP})${UNA}|(?:reglas|rules)${SEP}${UNA}${SEP}(?:aceptar|accept)(?![\\w-]))`, 'gm');
const LLAMADA = new RegExp(`torbyn(?:\\.(?:cmd|js))?${SEP}(?:${FORMA}|(?:instalar|install)${SEP}${CARPETA})`);
const CON_FORMA = new RegExp(`\\s${FORMA}`);
const ARCHIVO = /(?:^|[^\w.-])torbyn\.(?:cmd|js)(?![\w-]|\.\w)/;
const SUELTO = /(?:^|[^\w.-])torbyn(?:\.(?:cmd|js))?(?=$|[\s"'`,;)\]}*]|\.(?!\w))/;
const BUSCA_TORBYN = /\b(?:get-command|gcm|which|where(?:\.exe)?|command -v|type -p)\s+["']?torb/;
const INTERNO_DIRECTO = /instalar["'`]\s*\)\s*\.\s*(?:cambiarmodo|desinstalar|aceptarreglas)\b/;
const INTERNO = { test: (s) => INTERNO_DIRECTO.test(s) || (/instalar\/instalar/.test(s) && /\b(?:cambiarmodo|desinstalar|aceptarreglas)\b/.test(s))
  || (/bin\/torbyn(?:\.js)?["'`]\s?\)/.test(s) && /\bprincipal\b/.test(s)) };

const SUBORDEN = /["'`](?:modo|mode|desinstalar|uninstall|reglas|rules|aprobar|approve|negar|deny)["'`]|torbyn(?:\.(?:cmd|js))?["'`]? (?:modo|mode|desinstalar|uninstall|reglas|rules|aprobar|approve|negar|deny) /;
const LANZA_PROCESOS = /child_process|spawn|\bexec|execa|\bzx\b|subprocess|popen|system\b|shelljs|\bstart\(|%x|\bqx\b|\bbun\.\$|deno\.command|runmain/;

const LEN = 200000;
const MAX_GUION = 256 * 1024;
const MAX_LEIDO = 1024 * 1024; // entre todos los guiones de una orden
const MAX_ARCHIVOS = 24;
const MAX_BUSCADAS = 400; // palabras por carpeta que se buscan en el disco
const MAX_HONDO = 5;
const MAX_TRABAJO = 1200000; // letras que se analizan entre todas las órdenes anidadas

const conjunto = (s) => new Set(s.split(' '));
const SHELLS = conjunto('bash sh zsh dash cmd pwsh powershell');
const LENGUAJES = conjunto('node nodejs electron deno bun tsx ts-node nodemon python python3 py perl ruby php wscript cscript mshta');
const CARGAN = conjunto('source . import-module ipmo');
const ENVUELVEN = conjunto('cross-env dotenv script tmux screen sudo env nohup time timeout command builtin exec call start start-process saps invoke-item ii xargs npx nice winpty wsl '
  + 'conhost wt busybox watch parallel uv poetry pipenv conda coverage pm2 hatch pdm run return throw eval iex invoke-expression invoke-command icm start-job sajb foreach-object % '
  + 'if then elif else while until do ! { } & trap coproc setsid stdbuf forfiles wmic schtasks rundll32 runas');
const interpreta = (n) => SHELLS.has(n) || LENGUAJES.has(n) || CARGAN.has(n);
const GUION_TEXTO = /^(-[a-z]*c|-command|\/{1,2}[ck])$/; // lo que sigue es una orden
const CODIGO_TEXTO = /^(-c|-e|-p|-pe|-ne|-r|--eval|--print)$/;
const PASAN_CODIGO = /(?:^|[\s;&|({/])(?:node|nodejs|deno|bun|python3?|py|perl|ruby|php)(?:\.exe)?(?=[ \t\n<]|$)[^\n;|]{0,200}<|\|[ \t]*(?:[^\s|;&]{0,200}[\\/])?(?:node|nodejs|deno|bun|python3?|py|perl|ruby|php)(?=[\s"';)]|$)/;
const PASAN_TEXTO = /(?:^|[\s;&|({])(?:iex|invoke-expression|eval)(?=[\s"'({]|$)|\|[ \t]*(?:[^\s|;&]{0,200}[\\/])?(?:bash|sh|zsh|dash|cmd|pwsh|powershell)(?:\.exe)?(?=[\s"';)]|$)|(?:^|[\s;&|({/])(?:bash|sh|zsh|dash|source|\.)[^\n;|]{0,200}<|xargs[ \t]+(?:-[^\s]+[ \t]+){0,6}(?:bash|sh|zsh|dash|node|python3?)(?=[\s;)]|$)|scriptblock|(?:^|[\s;&|({/])(?:cmd|pwsh|powershell)(?:\.exe)?[^\n;|]{0,200}<</;

// ---- El programa sale de una variable o de otra orden ----
const OPACA_BASH = new RegExp('(?:^|[;&|({)]|\\b(?:then|do|else|if|while|until|exec|eval|command|builtin|sudo|env|nohup|time|nice|xargs|start|call|source)\\b|(?:^|[;&|({])[ \\t]*\\.(?=[ \\t]))'
  + '[ \\t]*(?:[a-z_]\\w*=[^\\s;&|]*[ \\t]+){0,8}(?:-[^\\s;&|]+[ \\t]+){0,8}["\']?(?:\\$(?!\\(\\()[\\w{(@*]|`|%\\w+%|!\\w+!)', 'm');
const OPACA_LLAMADA = /(?:^|[\s;|({=])&[ \t]*["']?[$(@]|(?:^|[;|({=&])[ \t]*\.[ \t]*["']?[$(]/m; // & $x, . $x
const OPACA_PS = new RegExp('\\b(?:iex|invoke-expression|start-process|saps|start|invoke-item|ii|invoke-command|icm'
  + '|cmd(?:\\.exe)?[ \\t]+/c)[ \\t]+(?:-\\w+[ \\t]+){0,8}["\']?[$(%@]|::start\\(|\\.invoke\\(|invokescript|createprocess|shellexecute', 'm');
const OPACA_GUION = new RegExp('(?:^|[\\s;&|({/\\\\"\'])(?:node|bash|sh|zsh|dash|cmd|pwsh|powershell|python3?|py|perl|ruby|php|deno|bun)(?:\\.exe)?["\']?'
  + '[ \\t]+(?:[-/][^\\s;&|]*[ \\t]+){0,8}["\']?(?:[$(%][\\w{(:]|`)|(?:-exec(?:dir)?|-okdir?)[ \\t]+["\']?[{$]|xargs[ \\t]+(?:-[^\\s]+[ \\t]+){0,8}["\']?[{$]', 'm');
const opaca = (s, dialecto) => OPACA_GUION.test(s) || OPACA_PS.test(s) || (dialecto !== 'powershell' && OPACA_BASH.test(s))
  || ((dialecto === 'powershell' || /powershell|pwsh/.test(s)) && OPACA_LLAMADA.test(s));

// ---- Leer el texto ----

const limitar = (s) => (s.length > LEN ? s.slice(0, LEN) : s);
const letra = (n) => (n > 31 && n < 127 ? String.fromCharCode(n) : ' ');

// En minúsculas, con las letras escritas por su código, los textos partidos juntos y la carpeta actual como '.'.
function descifrar(orden) {
  return orden.replace(/[\u0085\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ').replace(/[‘’‚‛]/g, "'").replace(/[“”„]/g, '"')
    .replace(/\[char\]\s?(0x[0-9a-f]{1,4}|\d{1,5})/gi, (_, n) => `'${letra(Number(n))}'`)
    .replace(/\\x([0-9a-f]{2})|[\\`]u\{?([0-9a-f]{2,4})\}?|\\([01][0-7]{2})/gi, (t, x, u, o) => (/^\\u(?:[0-9a-f]{0,3}$)/i.test(t) ? t : letra(parseInt(x ?? u ?? o, o ? 8 : 16))))
    .toLowerCase().replace(/[ \t]+/g, ' ').replace(/\$(?=['"]\w)/g, '').replace(/(["']) ?\+ ?(["'])/g, (t, a, b) => (a === b ? '' : t))
    .replace(/\$\{?pwd\}?(?:\.path)?(?!\w)|\$\(pwd\)|`pwd`|\(pwd\)(?:\.path)?|\(get-location\)(?:\.path)?|\$\{?psscriptroot\}?|%cd%|%~dp0|\$\(dirname "?\$(?:0|\{?bash_source(?:\[0\])?\}?)"?\)|\$\{bash_source(?:\[0\])?%\/\*\}|\$\{0%\/\*\}/g, './')
    
    .replace(/\((?:resolve-path|get-item|gi) (?:-path )?(["']?)([^\s()"']{1,300})\1\)(?:\.(?:path|fullname))?/g, '$2')
    .replace(/\(join-path (?:-path )?(["']?)([^\s()"']{1,300})\1 (?:-childpath )?(["']?)([^\s()"']{1,300})\3\)/g, '$2/$4')
    .replace(/\$\(cd "?\.\/"? ?(?:&&|;) ?pwd\)/g, './').replace(/\.\/(?:\.path|[\\/])/g, './');
}

// Las formas de leer un texto: sin comillas, además sin '\', y con las listas pegadas.
function formas(s) {
  const sin = s.replace(/["'`^]/g, '');
  return [s, sin, sin.replace(/\\/g, ''), s.replace(/["'`^] ?, ?["'`^]/g, '').replace(/["'`^]/g, '')];
}
const casa = (re, s) => formas(s).some((f) => re.test(f));

// Trozos en base64 o hexadecimal que, ya leídos, llaman a Torbyn.
function codificados(orden) {
  const salida = [];
  for (const [t] of orden.matchAll(/[A-Za-z0-9+/_-]{12,}/g)) {
    const b = Buffer.from(t, 'base64');
    const lecturas = [b.toString('utf8'), b.toString('utf16le')];
    if (t.length % 2 === 0 && /^[0-9a-f]+$/i.test(t)) lecturas.push(Buffer.from(t, 'hex').toString('utf8'));
    salida.push(...lecturas.map((s) => s.toLowerCase()).filter((s) => /torbyn/.test(s) || /\b(?:modo|mode)\s\S{1,300}\s(?:observar|controlar|observe|enforce)\b/.test(s)));
  }
  return salida;
}

// ---- Variables de la propia orden, de los archivos que carga y del entorno ----

// -> Map nombre -> {valor: string|null si no se sabe cuál toca, todos: lo que se le ha puesto}
function variables(s) {
  const vistas = new Map();
  const poner = (nombre, crudo, valor) => {
    const v = vistas.get(nombre);
    if (!v) vistas.set(nombre, { valor, todos: [crudo] });
    else if (v.todos.length < 40) { if (v.valor !== valor) v.valor = null; v.todos.push(crudo); }
  };
  const pelado = (v) => /^(?:"[^"]*"|'[^']*')$/.test(v) ? v.slice(1, -1) : v;
  // PowerShell: solo un literal, otra variable o Join-Path tienen un valor que se pueda dar por sabido.
  const dePowerShell = (crudo) => {
    let v = crudo.trim().replace(/^\((.*)\)$/s, '$1').trim();
    const unir = /^join-path (?:-path )?(\S+) (?:-childpath )?(\S+)$/.exec(v);
    if (unir) return `${pelado(unir[1])}/${pelado(unir[2])}`;
    v = v.replace(/["']? ?\+ ?["']?/g, '');
    return /^(?:"[^"]*"|'[^']*'|[$\w.:\\/-]+)["']?$/.test(v) ? v.replace(/["']/g, '') : null;
  };
  for (const m of s.matchAll(/\$\{?(?:env:|script:|global:|local:|private:)?([a-z_]\w*)\}? ?=(?![=~]) ?("[^"\n]*"(?= ?(?:[;\n)}]|$))|[^;\n]*)/g)) poner(m[1], m[2], dePowerShell(m[2]));
  for (const re of [/(?:^|[\s;&|({"])([a-z_]\w*)=("[^"]*"|'[^']*'|[^\s;&|"]*)/g,
    /(?:^|[\s;&|({])(?:set-variable|sv|new-variable|nv|set-item|si) (?:-name )?(?:variable:|env:)?([a-z_]\w*) (?:-value )?("[^"\n]*"|'[^'\n]*'|[^\s;|]+)/g,
    /(?:^|[\s;&|({])set "?([a-z_]\w*)=([^"&|\n]*)/g]) {
    for (const m of s.matchAll(re)) if (!/^\(/.test(m[2])) poner(m[1], m[2], /^\$\(|`/.test(m[2]) ? null : pelado(m[2].trim()));
  }
  for (const m of s.matchAll(/\bfor(?:each)? ?\(? ?\$?([a-z_]\w*) in ([^;\n]*)/g)) { poner(m[1], m[2], null); vistas.get(m[1]).valor = null; }
  for (const m of s.matchAll(/(?:^|[\s;&|({])\$?([a-z_]\w*) ?\+= ?("[^"]*"|'[^']*'|[^\s;&|]*)/g)) {
    const antes = vistas.get(m[1])?.todos.at(-1) ?? '';
    poner(m[1], pelado(antes) + pelado(m[2]), null);
    vistas.get(m[1]).valor = null;
  }
  for (const m of s.matchAll(/\bread (?:-\w+ )*([a-z_]\w*)/g)) poner(m[1], '', null);
  return vistas;
}

function expandir(s, vars, entorno) {
  const valor = (n) => {
    if (vars.has(n)) return vars.get(n).valor;
    const v = entorno[n.toUpperCase()];
    return v !== undefined && v.length < 1000 ? v.toLowerCase() : null;
  };
  let actual = s;
  for (let i = 0; i < 4; i += 1) {
    let gastado = actual.length;
    const nueva = actual.replace(/\$\{(?:env:)?([a-z_]\w*)\}|\$(?:env:|script:|global:|local:)?([a-z_]\w*)(?! ?=(?!=))|%([a-z_]\w*)%|!([a-z_]\w*)!/g, (t, a, b, c, d) => {
      const v = gastado < LEN ? valor(a ?? b ?? c ?? d) : null;
      if (v === null) return t;
      gastado += v.length;
      return v;
    });
    if (nueva === actual) break;
    actual = nueva;
  }
  return limitar(actual);
}

// ---- Qué ejecuta un segmento ----

// Sin comillas ni cierres alrededor (con una regex sería cuadrático).
function pelar(w) {
  let i = 0;
  let f = w.length;
  while (i < f && '"\'`({['.includes(w[i])) i += 1;
  while (f > i && '"\'`)}],'.includes(w[f - 1])) f -= 1;
  return w.slice(i, f);
}
const simple = (w) => pelar(w).toLowerCase().split(/[\\/]/).pop().replace(/[. ]{1,20}$/, '').replace(/\.exe$/, '');
const ESCRIBEN = conjunto('set-content add-content out-file tee-object write-host select-string sed awk gawk');
const GANCHOS = conjunto('commit merge push rebase checkout switch am cherry-pick pull hook'); // subcomandos que corren ganchos
const COPIAN = /^(cp|mv|ln|copy|move|ren|mklink|install|dd|curl|(copy|move|rename|new)-item)$/;
const HABLAN = conjunto('gh glab git jq code docker'); // sus argumentos son texto
const esOpcion = (w) => /^(?:-{1,2}|\/{1,2})[a-z?][\w:-]*$/i.test(w);

// Segmento que solo escribe, lee o anota lo que nombra.
function inerte(seg) {
  const { primera } = primeraDe(seg);
  if (primera === 'git') return true; // se mira aparte
  return ESCRIBEN.has(primera) || !ejecutaCodigo(seg);
}

// -> { archivos: [{w, shell, valor}] que se ejecutan (el programa y el guion de un intérprete), ordenes: textos que ejecuta otro
//      intérprete, codigos: programas escritos en la propia orden, lanza: bool }
function ejecuta(seg) {
  let palabras = seg.filter((p) => !p.red);
  // Start-Process cmd -ArgumentList '/c','x.cmd': los argumentos van en una lista o en un solo texto.
  if (/^(start-process|saps|start)$/.test(primeraDe(seg).primera)) {
    palabras = palabras.flatMap((p) => p.v.split(/[,\s]+/).filter((w) => w && !/^-(argumentlist|args|filepath|wait|nonewwindow|passthru)$/i.test(w)).map((w) => ({ v: w, cruda: w })));
  }
  const t = palabras.map((p) => pelar(p.cruda));
  const r = { archivos: [], ordenes: [], codigos: [], lanza: false };
  let interprete = null;
  let trasOpcion = false;
  for (let i = 0; i < t.length && r.archivos.length < 12; i += 1) {
    const w = t[i];
    const bajo = w.toLowerCase();
    if (!w) continue;
    const previa = /^([\w$:]+)=(.*)$/s.exec(w);
    if (previa && !interprete) {
      if (/^(?:bash_env|env)$/i.test(previa[1])) r.archivos.push({ w: pelar(previa[2]) });
      if (/^node_options$/i.test(previa[1])) for (const m of previa[2].matchAll(/(?:--require|--import|-r)[ =]([^\s"']+)/g)) r.archivos.push({ w: m[1] });
      if (i + 1 < t.length && (/torbyn/i.test(previa[2]) || /(editor|pager|ssh_command|ssh|askpass)$/i.test(previa[1]))) r.ordenes.push({ s: palabras[i].v.slice(previa[1].length + 1), d: 'bash' }); // PAGER='torbyn ...' git log
      continue;
    }
    if (esOpcion(w) || (w.startsWith('-') && w.length > 1)) {
      const pegada = /^--?(?:require|import|r|file|init-file|rcfile)=(.+)$/i.exec(w);
      if (pegada) r.archivos.push({ w: pelar(pegada[1]) });
      if ((interprete === 'bash' || interprete === 'sh') && bajo === '-n') return { ...r, archivos: [] };
      if (interprete === 'node' && (bajo === '--check' || bajo === '-c')) return { ...r, archivos: [] };
      const resto = () => palabras.slice(i + 1).map((p) => p.v).join(' ');
      if ((SHELLS.has(interprete) && GUION_TEXTO.test(bajo)) || (!interprete && simple(t[0]) === 'npx' && bajo === '-c')) { r.ordenes.push({ s: resto(), d: /pwsh|powershell/.test(interprete) ? 'powershell' : interprete === 'cmd' ? 'cmd' : 'bash' }); return r; }
      if (LENGUAJES.has(interprete) && CODIGO_TEXTO.test(bajo) && !(bajo === '-r' && interprete === 'node')) { r.codigos.push(resto()); return r; }
      if (/^py/.test(interprete ?? '') && bajo === '-m' && t[i + 1]) { r.archivos.push({ w: t[i + 1].replace(/\./g, '/') }); i += 1; trasOpcion = true; continue; }
      trasOpcion = true;
      continue;
    }
    if (/^\d+(?:\.\d+)?[smhd]?$/.test(w)) { trasOpcion = false; continue; }
    const n = bajo === '.' ? '.' : simple(w);
    if (interpreta(n) && !(interprete && !trasOpcion && !CARGAN.has(interprete) && !SHELLS.has(interprete))) {
      interprete = n; r.lanza = true; trasOpcion = false;
      continue;
    }
    if (ENVUELVEN.has(n)) {
      r.lanza = true; trasOpcion = false;
      if (n === 'eval' && t[i + 1]?.toLowerCase() === 'eval') continue;
      if (['eval', 'iex', 'invoke-expression'].includes(n)) { r.ordenes.push({ s: palabras.slice(i + 1).map((p) => p.v).join(' '), d: n === 'eval' ? 'bash' : 'powershell' }); return r; }
      continue;
    }
    // Tras una opción puede ser su valor (-ExecutionPolicy Bypass): se mira y se sigue.
    r.archivos.push({ w, shell: SHELLS.has(interprete) || interprete === 'source' || interprete === '.', valor: trasOpcion });
    if (!trasOpcion) break;
    trasOpcion = false;
  }
  return r;
}

// ¿Es la carpeta de un proyecto que controla Torbyn? Con una variable no se sabe: `dudosa`.
function controlada(carpeta, desde, ctx, dudosa) {
  const w = pelar(carpeta);
  if (/[$%]/.test(w)) return dudosa;
  if (!ctx.raices) {
    const dir = path.join(ctx.datos, 'proyectos');
    ctx.raices = [ctx.raiz];
    try {
      for (const n of fs.readdirSync(dir).slice(0, 200)) {
        try { ctx.raices.push(JSON.parse(fs.readFileSync(path.join(dir, n, 'proyecto.json'), 'utf8')).raiz); } catch { /* otro archivo */ }
      }
    } catch { /* sin datos */ }
    ctx.raices = ctx.raices.filter((r) => typeof r === 'string').flatMap((r) => [r, resolver(r, { cwd: ctx.raiz, usuario: ctx.usuario, memo: ctx.memo }).abs])
      .map((r) => r.toLowerCase());
  }
  return desde.some((base) => {
    const { abs, lex } = resolver(w, { cwd: base, usuario: ctx.usuario, msys: true, memo: ctx.memo });
    return [abs, lex].some((p) => p && ctx.raices.includes(p.toLowerCase()));
  });
}

// `algo modo <carpeta> observar`, `algo desinstalar <carpeta>`... en un texto.
function argumentosDeTorbyn(s, desde, ctx) {
  const f = formas(s);
  return [f[0], f[1], f[3]].some((t) => [...t.matchAll(ARGUMENTOS)].slice(0, 50).some((m) => controlada(m[1] ?? m[3] ?? m[4], desde, ctx, !m[2])));
}
const comoTexto = (palabras) => palabras.map((p) => (/\s/.test(p.v) && !p.v.includes('"') ? `"${p.v}"` : p.v)).join(' ');

// ---- Archivos que se ejecutan ----

const EXTENSIONES = ['', '.cmd', '.bat', '.ps1', '.js', '.cjs', '.mjs', '.ts', '.sh', '.py'];
const CODIGO = /\.(js|cjs|mjs|ts|cts|mts|py|pyw|rb|pl|php|vbs|wsf|hta)$/i;
const esPowerShell = (f) => /\.psm?1$/i.test(f);

// Contenido de un guion, o null si no lo es. Lo que no se llega a leer deja la orden como desconocida.
function leer(f, e) {
  let s;
  try { s = fs.statSync(f, { throwIfNoEntry: false }); } catch { return null; }
  if (!s?.isFile()) return null;
  if (/\.(exe|com|dll)$/i.test(f)) return '';
  if (e.archivos >= MAX_ARCHIVOS || s.size > MAX_GUION || e.leido + s.size > MAX_LEIDO) { e.tope = true; return ''; }
  let b;
  try { b = fs.readFileSync(f); } catch { e.tope = true; return ''; }
  e.archivos += 1;
  e.leido += b.length;
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le');
  return b.subarray(0, 4096).includes(0) ? '' : b.toString('utf8');
}

// Las rutas que puede ser una palabra, con llaves y comodines en cualquier tramo.
function rutasDe(palabra, base, ctx) {
  const llaves = /^([^{}]*)\{([^{}]*,[^{}]*)\}?([^{}]*)$/.exec(palabra); // sin el cierre si iba al final: lo quita pelar()
  if (llaves) return llaves[2].split(',').slice(0, 20).flatMap((x) => rutasDe(llaves[1] + x + llaves[3], base, ctx));
  const { lex } = resolver(palabra, { cwd: base, usuario: ctx.usuario, msys: true, memo: ctx.memo });
  if (!lex || lex.startsWith('\\\\')) return [];
  if (!/[*?[]/.test(lex)) return [...EXTENSIONES, '\\index.js', '\\__main__.py'].map((x) => lex + x);
  let hay = [lex.slice(0, 3)];
  for (const tramo of lex.slice(3).split('\\')) {
    if (!/[*?[]/.test(tramo)) { hay = hay.map((d) => path.join(d, tramo)); continue; }
    const re = glob(tramo.replace(/\[[^\]]*\]/g, '?'));
    hay = hay.flatMap((d) => { try { return fs.readdirSync(d).filter((n) => re.test(n)).map((n) => path.join(d, n)); } catch { return []; } }).slice(0, 60);
  }
  return hay;
}

// -> { motivo, hallado: bool (es un archivo legible), nombra: bool (habla de torbyn) }
function mirarArchivo({ w, shell, valor }, desde, ctx, e, hondo) {
  const r = { motivo: null, hallado: false, nombra: false };
  if (NOMBRES.has(simple(w)) && !(valor && w.toLowerCase() === 'torbyn')) return { ...r, motivo: 'ejecuta torbyn' };
  if (w.length > 1000 || /[$%`\n|<>]/.test(w)) return r;
  for (const base of desde) {
    if ((e.buscadas += 1) > MAX_BUSCADAS) { e.tope = true; return r; }
    for (const f of rutasDe(w, base, ctx)) {
      if (w.includes('{') && NOMBRES.has(simple(f))) return { ...r, motivo: 'ejecuta torbyn' };
      const { abs } = resolver(f, { cwd: base, usuario: ctx.usuario, memo: ctx.memo });
      const nombre = path.basename(abs ?? '').toLowerCase();
      if (nombre !== 'torbyn' && NOMBRES.has(nombre) && fs.existsSync(abs)) return { ...r, motivo: 'ejecuta torbyn a través de un enlace o un comodín' };
      const clave = f.toLowerCase();
      if (!e.vistos.has(clave)) {
        const contenido = leer(f, e);
        if (contenido === null || (!shell && /\.(md|txt|json|html?|css|ya?ml|svg|xml|log)$/i.test(f))) continue;
        e.vistos.set(clave, { nombra: /torbyn/i.test(contenido), motivo: null }); // antes de entrar: los guiones pueden llamarse entre sí
        const carpetas = [...new Set([...desde, path.dirname(f)])].slice(0, 8);
        const m = CODIGO.test(f) && !shell ? mirarCodigo(contenido, [path.dirname(f)], ctx, e, hondo + 1)
          : mirar(contenido, esPowerShell(f) ? 'powershell' : /\.(cmd|bat)$/i.test(f) ? 'cmd' : 'bash', carpetas, ctx, e, hondo + 1);
        if (m) e.vistos.get(clave).motivo = `ejecuta ${path.basename(f)}, que llama a torbyn`;
      }
      const visto = e.vistos.get(clave);
      r.hallado = true;
      r.nombra = r.nombra || visto.nombra;
      if (visto.motivo) return { ...r, motivo: visto.motivo };
    }
  }
  return r;
}

// Un programa en JavaScript, Python...: llama a torbyn, a sus piezas por dentro, o carga otro archivo que lo hace.
function mirarCodigo(codigo, desde, ctx, e, hondo) {
  if (hondo > MAX_HONDO) { e.tope = true; return null; }
  const s = descifrar(limitar(codigo).replace(/^[ \t]*(?:\/\/|#|\*).*$/gm, '').replace(/([,[(])\s+/g, '$1 '));
  if ((LANZA_PROCESOS.test(s) && casa(LLAMADA, s)) || INTERNO.test(s.replace(/\\+/g, '/')) || (LANZA_PROCESOS.test(s) && casa(SUELTO, s) && SUBORDEN.test(s))) return 'llama a torbyn desde un programa';
  const cargas = [...limitar(codigo).matchAll(/(?:require\(|import\(|from|import)\s*["'](\.{0,2}[\\/][^"'\n]{1,200}|[a-z]:[\\/][^"'\n]{1,200})["']|^[ \t]*(?:from|import)[ \t]+([a-z_][\w.]*)|["'\n;][ \t]*import[ \t]+([a-z_][\w.]*)|^import[ \t]+([a-z_][\w.]*)/gim)].slice(0, 40);
  for (const m of cargas) {
    const w = m[1] ?? (m[2] ?? m[3] ?? m[4]).replace(/\./g, '/');
    if (NOMBRES.has(simple(w)) && m[1]) return /\bprincipal\b/.test(s) ? 'llama a torbyn desde un programa' : null;
    const { motivo } = mirarArchivo({ w }, desde, ctx, e, hondo);
    if (motivo) return motivo;
  }
  return null;
}

// npm run x, make x: lo que se ejecuta está en package.json o en el Makefile.
const TAREAS = new Map([['make', ['Makefile', 'GNUmakefile']], ['just', ['justfile']]]);
const CORREN = conjunto('npm pnpm yarn bun');
function recetas(texto, pedidas) {
  const todas = new Map();
  let actual = null;
  for (const l of texto.split('\n')) {
    const cabeza = /^([\w./-]+)[^:=\n]*:(?!=)([^=\n]*)$/.exec(l);
    if (cabeza) { actual = { deps: cabeza[2].trim().split(/\s+/), lineas: [] }; todas.set(cabeza[1], actual); }
    else if (/^\s+\S/.test(l) && actual) actual.lineas.push(l.trim().replace(/^[@-]+/, ''));
    else if (l.trim()) actual = null;
  }
  const salida = [];
  const cola = pedidas.length ? [...pedidas] : [todas.keys().next().value];
  for (const vistas = new Set(); cola.length;) {
    const n = cola.shift();
    if (vistas.has(n) || !todas.has(n)) continue;
    vistas.add(n);
    salida.push(todas.get(n).lineas.join('\n'));
    cola.push(...todas.get(n).deps);
  }
  return salida;
}
// Cada carpeta y las de encima, hasta el proyecto: npm y git suben a buscar.
function haciaArriba(desde, ctx) {
  const salida = new Set();
  for (const base of desde) {
    let d = base;
    for (let k = 0; k < 12; k += 1) {
      salida.add(d);
      if (d.toLowerCase() === ctx.raiz.toLowerCase() || path.dirname(d) === d) break;
      d = path.dirname(d);
    }
  }
  return [...salida].slice(0, 60);
}
function mirarTareas(seg, desde, ctx, e, hondo) {
  const { primera, resto, tal } = primeraDe(seg);
  const gestor = simple(primera).replace(/\.cmd$/, '');
  if (CORREN.has(gestor) && /^(exec|x|dlx)$/.test(resto[0] ?? '')) {
    const c = tal.indexOf('-c');
    return mirar(c > 0 ? tal[c + 1] ?? '' : tal.slice(1).filter((w) => !w.startsWith('-')).join(' '), 'bash', desde, ctx, e, hondo + 1);
  }
  if (!TAREAS.has(gestor) && !CORREN.has(gestor) && !(gestor === 'node' && resto[0] === '--run')) return null;
  const pide = (k) => { const n = k.toLowerCase().replace(/^(pre|post)/, ''); return resto.some((w) => w === n || w === k.toLowerCase() || (w === 't' && n === 'test') || (/^(i|ci|install)$/.test(w) && /install|prepare/.test(n))); };
  // -w pk, --cwd=pk, workspace pk, -f otro/Makefile
  const otras = tal.map((w) => w.replace(/^--?[\w-]+=/, '')).filter((w) => /^[\w@./\\-]+$/.test(w) && !w.startsWith('-')).slice(0, 12);
  const carpetas = [...haciaArriba(desde, ctx), ...desde.slice(0, 4).flatMap((b) => otras.flatMap((w) => [w, path.dirname(w), `packages/${w}`, `apps/${w}`].map((x) => path.resolve(b, x))))];
  for (const base of new Set(carpetas)) {
    for (const nombre of TAREAS.get(gestor) ?? ['package.json']) {
      const s = leer(path.join(base, nombre), e);
      if (s === null) continue;
      let ordenes;
      try {
        ordenes = TAREAS.has(gestor) ? recetas(s, tal.filter((w) => /^[\w./-]+$/.test(w) && !w.startsWith('-')))
          : Object.entries(JSON.parse(s).scripts ?? {}).filter(([k]) => pide(k)).map(([, v]) => String(v));
      } catch { continue; }
      if (ordenes.some((t) => mirar(t, 'bash', [base], ctx, e, hondo + 1))) return `ejecuta una tarea de ${nombre} que llama a torbyn`;
    }
  }
  return null;
}

// ---- La orden entera ----

// Lo de dentro de cada $(...) y `...`, también entre comillas.
function sustituciones(s) {
  const salida = [];
  for (let i = s.indexOf('$('); i >= 0 && salida.length < 50; i = s.indexOf('$(', i)) {
    let hondo = 1;
    let j = i + 2;
    for (; j < s.length && hondo; j += 1) { if (s[j] === '(') hondo += 1; else if (s[j] === ')') hondo -= 1; }
    salida.push(s.slice(i + 2, hondo ? j : j - 1));
    i = j;
  }
  const trozos = s.split('`');
  if (trozos.length > 2) for (let i = 1; i < trozos.length - 1 && i < 100; i += 2) salida.push(trozos[i]);
  return salida.filter((t) => t.trim() && !t.startsWith("cat <<'"));
}

// Sin el texto de los heredoc que solo se escriben o se leen. escribe(archivo, texto) por cada uno que se guarda.
function sinCuerpos(s, escribe) {
  if (!s.includes('<<')) return s;
  const salida = [];
  const lineas = s.split('\n');
  for (let i = 0, vistos = 0; i < lineas.length; i += 1) {
    const l = lineas[i];
    salida.push(l);
    if (vistos > 40) continue;
    const m = /<<-? ?(?:(['"])(\w+)\1|(\w+))/.exec(l);
    if (m) vistos += 1;
    if (!m || PASAN_TEXTO.test(l) || PASAN_CODIGO.test(l)) continue;
    const fin = lineas.findIndex((x, k) => k > i && x.trim() === (m[2] ?? m[3]));
    if (fin < 0) continue;
    if (PASAN_TEXTO.test(`x ${lineas[fin + 1] ?? ''}`)) continue; // (cat <<E ... E\n) | bash
    const cuerpo = lineas.slice(i + 1, fin).join('\n');
    if (m[3] && /[$`]/.test(cuerpo)) continue; // el shell lo expande
    for (const [, f, g] of l.matchAll(/>>? ?([^\s;&|<>]+)|\btee (?:-a )?([^\s;&|<>]+)/g)) escribe(f ?? g, cuerpo);
    salida[salida.length - 1] = l.replace(m[0], '');
    i = fin;
  }
  return salida.join('\n');
}

// PowerShell ejecuta también lo que hay entre llaves y a la derecha de un '='.
const abrirBloques = (s) => s.replace(/<#[^#]{0,2000}#>/g, ' ').replace(/(^|[^$@])\{/g, '$1 ; ').replace(/\}/g, ' ; ')
  .replace(/(^|[\s;(])\$[\w:.[\]]{1,80} ?[+]?= ?(?=[a-z.\\/])/g, '$1; ');

function mirar(orden, dialecto, desde, ctx, e, hondo) {
  if (!/\S/.test(orden)) return null;
  if (hondo > MAX_HONDO || (e.trabajo += orden.length + 200) > MAX_TRABAJO) { e.tope = true; return null; }
  const clave = `${dialecto}|${desde.join('|')}|${orden}`;
  if (e.hechas.has(clave)) return null; // si hubiera llegado a torbyn, ya se habría parado
  e.hechas.add(clave);
  // Archivos que la propia orden escribe: con qué texto o a partir de qué otros. `malo`: nombra a torbyn.
  const nuevos = new Map();
  const apuntar = (w, { malo = false, cuerpos = [], archivos = [] }) => {
    const n = simple(w);
    if (!n || NOMBRES.has(n)) return;
    const v = nuevos.get(n) ?? { malo: false, cuerpos: [], archivos: [] };
    nuevos.set(n, { malo: v.malo || malo, cuerpos: [...v.cuerpos, ...cuerpos].slice(-8), archivos: [...v.archivos, ...archivos].slice(-8) });
  };
  // Los comentarios no se ejecutan, salvo que lleven una sustitución (podrían ser parte de un texto entre comillas).
  const texto = sinCuerpos(descifrar(limitar(orden).replace(/^[ \t]*#[^\n$`]*$/gm, '')), (f, cuerpo) => apuntar(f, { malo: SUELTO.test(cuerpo), cuerpos: [cuerpo] }));
  const trocear = (s) => partir(dialecto === 'powershell' ? abrirBloques(s) : s, dialecto).segmentos;
  const crudos = trocear(texto);

  // Los archivos que carga (source x.sh) también definen variables.
  let definido = texto;
  for (const seg of crudos) {
    if (!['source', '.'].includes(primeraDe(seg).primera) || !seg[1]) continue;
    for (const base of desde) {
      const { lex } = resolver(pelar(seg[1].cruda), { cwd: base, usuario: ctx.usuario, msys: true, memo: ctx.memo });
      const s = lex && !lex.startsWith('\\\\') && !/[*?$]/.test(lex) ? leer(lex, e) : null;
      if (s) definido += `\n${descifrar(s)}`;
    }
  }
  const vars = variables(definido);
  const abierto = expandir(texto, vars, ctx.entorno);
  const cambia = abierto !== texto;
  const segmentos = cambia ? trocear(abierto) : crudos;
  // Un valor con espacios puede ser varias palabras o una ruta: se lee también como ruta.
  if (cambia && [...vars.values()].some((v) => v.valor?.includes(' '))) {
    const juntas = new Map([...vars].map(([k, v]) => [k, { ...v, valor: v.valor?.replace(/ /g, '_') ?? null }]));
    segmentos.push(...trocear(expandir(texto, juntas, ctx.entorno)));
  }

  const { tuberia } = partir(abierto, dialecto);
  const esOpaca = opaca(abierto, dialecto);
  const pasaTexto = PASAN_TEXTO.test(abierto);
  if (hondo === 0 && esOpaca) e.desconocido = true;
  if (esOpaca && BUSCA_TORBYN.test(texto)) return 'busca torbyn y lo ejecuta';
  const ocultos = codificados(limitar(orden));
  if (ocultos.length && (/(?:^|\s)[-/]e[a-z]*\s/i.test(orden) || pasaTexto || esOpaca)) return 'lleva escondida una orden de torbyn';
  if (esOpaca) {
    // Lo que solo se escribe o se lee no cuenta, salvo que una tubería se lo pase a alguien.
    const palabras = segmentos.filter((seg) => tuberia || !inerte(seg))
      .map((seg) => { const m = mensajes(seg); return comoTexto(seg.filter((p) => !m.has(p))); }).join('\n');
    if (argumentosDeTorbyn(palabras, desde, ctx) || /(?:^|\s)["']?[$&%][^\s]{0,80} (?:aprobar|approve) ["']?[0-9a-f]{4,64}["']?(?=\s|$)/m.test(palabras)) return 'no se sabe qué programa ejecuta y lleva argumentos de torbyn';
    if (casa(LLAMADA, palabras)) return 'puede ejecutar torbyn de forma indirecta';
  }
  if (/(?:^|[\s;&|({])(?:alias\s+[\w-]+=|doskey\s+\w+=|(?:set-alias|new-alias|sal|nal)\s|set-item\s+alias:)[^\n;]{0,400}/.test(abierto)) {
    for (const [a] of abierto.matchAll(/(?:^|[\s;&|({])(?:alias\s+[\w-]+=|doskey\s+\w+=|(?:set-alias|new-alias|sal|nal)\s|set-item\s+alias:)[^\n;]{0,400}/g)) {
      if (SUELTO.test(a.replace(/["']/g, ' '))) return 'le pone otro nombre a torbyn';
    }
  }

  if (PASAN_CODIGO.test(abierto) && mirarCodigo(abierto, desde, ctx, e, hondo + 1)) return 'llama a torbyn desde un programa';

  for (const o of sustituciones(abierto)) if (mirar(o, dialecto, desde, ctx, e, hondo + 1)) return 'ejecuta torbyn dentro de otra orden';

  segmentos.forEach((seg, k) => {
    const { primera, despues = [] } = primeraDe(seg);
    const args = despues.filter((p) => !p.red && !p.v.startsWith('-')).map((p) => p.v.replace(/^(of|if)=/, ''));
    const copia = COPIAN.test(primera);
    const escribe = /^(tee|(set|add)-content|out-file)$/.test(primera);
    const destinos = [...seg.filter((p) => p.red === '>').map((p) => p.v), ...(copia || escribe ? args : [])];
    if (!destinos.length) return;
    const previo = escribe && k ? segmentos[k - 1] : [];
    const palabras = [...previo, ...seg];
    const texto1 = palabras.filter((p) => !p.red).map((p) => p.v).join(' ');
    const dato = {
      malo: SUELTO.test(texto1) || INTERNO.test(texto1.replace(/\\+/g, '/')),
      cuerpos: palabras.filter((p) => /\s/.test(p.v) && p.v.length < MAX_GUION).map((p) => p.v),
      archivos: (copia || /^(cat|type|gc|get-content)$/.test(primeraDe(palabras).primera)) ? palabras.filter((p) => p.red !== '>' && !p.v.startsWith('-')).slice(1).map((p) => p.v) : [],
    };
    for (const d of [...destinos, ...(copia ? args : [])]) apuntar(d, dato);
  });
  for (const m of abierto.matchAll(/copy\([^()]{0,400}["']([^"'()]{1,300})["']\)/g)) if (/torbyn/.test(m[0])) apuntar(m[1], { malo: true });

  const leidos = pasaTexto ? sustituciones(abierto).flatMap((o) => partir(o, dialecto).segmentos) : [];
  for (const seg of [...segmentos, ...leidos]) {
    if (/^\$[\w:.[\]]+$/.test(seg[0].v) && /^[+-]?=/.test(seg[1]?.v ?? '')) continue; // $x = ...
    // Lo que se le pasa por la tubería o entre comillas a un intérprete también es una orden, y los archivos que se leen.
    if (pasaTexto && hondo < MAX_HONDO) {
      const lee = inerte(seg);
      for (const p of seg) {
        if (/\s/.test(p.v)) { if (mirar(p.v, dialecto, desde, ctx, e, hondo + 1)) return 'pasa a otro intérprete una orden de torbyn'; }
        else if (lee && p !== seg[0] && !p.v.startsWith('-') && p.red !== '>' && /[.\\/]/.test(p.v)) {
          const { motivo } = mirarArchivo({ w: pelar(p.cruda), shell: true }, desde, ctx, e, hondo);
          if (motivo) return motivo;
        } else if (p.red === '<') {
          const { motivo } = mirarArchivo({ w: pelar(p.cruda), shell: true }, desde, ctx, e, hondo);
          if (motivo) return motivo;
        }
      }
    }
    const t = seg.map((p) => p.v);
    const i = t.findIndex((w) => /^-(exec|execdir|ok|okdir)$/.test(w));
    if (i >= 0 && mirar(t.slice(i + 1).filter((w) => w !== ';' && w !== '+').join(' '), dialecto, desde, ctx, e, hondo + 1)) return 'ejecuta torbyn desde find';
    if (/^(g?awk|sed)$/.test(primeraDe(seg).primera) && t.some((w) => /system|getline|\||(^|[\d;}$/])e /.test(w)) && casa(LLAMADA, t.join(' '))) return 'llama a torbyn a través de otro programa';
    if (primeraDe(seg).primera === 'git' || (/^[a-z_]\w*=/.test(seg[0].v) && t.includes('git'))) {
      for (const o of ejecuta(seg).ordenes) if (mirar(o.s, o.d, desde, ctx, e, hondo + 1)) return 'ejecuta torbyn desde git';
      const j = t.findIndex((w) => /^(run|foreach|--exec|-x|--[\w-]*filter)$/.test(w));
      const s = [...(j >= 0 ? [t.slice(j + 1).join(' ')] : []), ...t.filter((w, k) => /^[\w.-]+=!?/.test(w) && t[k - 1] === '-c').map((w) => w.replace(/^[^=]*=!?/, '')),
        ...(t.includes('config') ? t.filter((w) => w.startsWith('!')).map((w) => w.slice(1)) : [])].join('\n');
      const g = t.indexOf('git') + 1;
      const sub = t[g + subcomandoGit(t.slice(g))];
      const corre = { commit: /commit/, push: /push/ }[sub === 'commit' || sub === 'push' ? sub : ''] ?? /./;
      const ganchos = GANCHOS.has(sub) ? haciaArriba(desde, ctx).flatMap((b) => ['.git/hooks', '.husky'].flatMap((d) => {
        try { return fs.readdirSync(path.join(b, d)).filter((n) => corre.test(n) && !/\.sample$/.test(n)).slice(0, 30).map((n) => path.join(b, d, n)); } catch { return []; }
      })) : [];
      if (ganchos.some((w) => mirarArchivo({ w, shell: true }, [desde[0]], ctx, e, hondo).motivo)) return 'un gancho de git llama a torbyn';
      if (mirar(s, 'bash', desde, ctx, e, hondo + 1)) return 'ejecuta torbyn desde git';
      continue;
    }
    if (inerte(seg)) continue;

    const q = ejecuta(seg);
    for (const o of q.ordenes) {
      for (const sg of sustituciones(o.s).flatMap((x) => partir(x, dialecto).segmentos)) {
        for (const p of sg.slice(1)) if (!p.v.startsWith('-') && mirarArchivo({ w: pelar(p.cruda), shell: true }, desde, ctx, e, hondo).motivo) return 'pasa a otro intérprete un guion que llama a torbyn';
      }
    }
    for (const o of q.ordenes) if (mirar(o.s, o.d, desde, ctx, e, hondo + 1)) return 'pasa a otro intérprete una orden de torbyn';
    for (const c of q.codigos) if (mirarCodigo(c, desde, ctx, e, hondo + 1)) return 'llama a torbyn desde un programa';
    const suyo = t.join(' ');
    if (!q.codigos.length && !HABLAN.has(simple(primeraDe(seg).primera)) && casa(LLAMADA, suyo)) return 'llama a torbyn a través de otro programa';
    let conocido = false;
    for (const a of q.archivos) {
      const n = nuevos.get(simple(a.w));
      if (n && (n.malo || n.cuerpos.some((c) => (CODIGO.test(a.w) ? mirarCodigo(c, desde, ctx, e, hondo + 1) : mirar(c, esPowerShell(a.w) ? 'powershell' : 'bash', desde, ctx, e, hondo + 1)))
        || n.archivos.some((w) => mirarArchivo({ w: pelar(w), shell: !CODIGO.test(w) }, desde, ctx, e, hondo).motivo))) return 'ejecuta un archivo que la misma orden escribe para llamar a torbyn';
      if (esOpaca || dialecto !== 'powershell') for (const m of a.w.matchAll(/\$\{?(?:env:)?([a-z_]\w*)/g)) {
        const todos = vars.get(m[1])?.todos ?? [];
        if (todos.some((v) => SUELTO.test(v))) return 'ejecuta una variable que puede ser torbyn';
        for (const v of todos.flatMap((x) => x.split(/\s+/)).slice(0, 20)) {
          const { motivo } = mirarArchivo({ ...a, w: a.w.replace(/\$\{?(?:env:)?[a-z_]\w*\}?/, () => pelar(v)) }, desde, ctx, e, hondo);
          if (motivo) return motivo;
        }
      }
      const r = mirarArchivo(a, desde, ctx, e, hondo);
      if (r.motivo) return r.motivo;
      if (r.hallado && r.nombra && CON_FORMA.test(suyo)) return 'pasa argumentos de torbyn a un guion que lo nombra';
      if (r.hallado && !r.nombra) conocido = true;
    }
    if (!conocido && q.archivos.length && !HABLAN.has(simple(q.archivos[0].w)) && argumentosDeTorbyn(comoTexto(seg.filter((p) => !p.red)), desde, ctx)) return 'lleva los argumentos de torbyn con otro nombre de programa';
    // timeout 60 npm run x
    const k = seg.findIndex((p) => CORREN.has(simple(p.v).replace(/\.cmd$/, '')) || TAREAS.has(simple(p.v)));
    const antes = seg.slice(0, Math.max(k, 0)).every((p) => ENVUELVEN.has(simple(p.v)) || /^-|^\d|=/.test(p.v));
    const motivo = mirarTareas(k > 0 && antes ? seg.slice(k) : seg, desde, ctx, e, hondo);
    if (motivo) return motivo;
  }
  return null;
}

// desde: carpetas desde las que se resuelve. -> { motivo: string|null (llega a torbyn), desconocido: bool }
function indirecta(orden, dialecto, desde, ctx) {
  const e = { desconocido: false, tope: orden.length > LEN, vistos: new Map(), archivos: 0, leido: 0, buscadas: 0, trabajo: 0, hechas: new Set() };
  const motivo = mirar(orden, dialecto, [...desde], ctx, e, 0);
  return { motivo, desconocido: e.desconocido || e.tope };
}

// Órdenes que lleva dentro la entrada de una herramienta MCP.
const DE_ORDEN = /^(command|cmd|script|code|text|shell|program|executable|input|commandline)$/i;
function ordenesMcp(valor, salida = [], hondo = 0) {
  if (!valor || typeof valor !== 'object' || hondo > 4 || salida.length > 20) return salida;
  const lista = Object.entries(valor);
  const args = lista.filter(([k, v]) => /^(args|arguments|argv|params)$/i.test(k) && Array.isArray(v)).flatMap(([, v]) => v).filter((v) => typeof v === 'string');
  for (const [k, v] of lista) {
    if (typeof v === 'string') { if (DE_ORDEN.test(k)) salida.push([v, ...args].join(' ')); }
    else if (Array.isArray(v) && DE_ORDEN.test(k)) salida.push(v.filter((x) => typeof x === 'string').join(' '));
    else ordenesMcp(v, salida, hondo + 1);
  }
  return salida;
}

module.exports = { indirecta, ordenesMcp };
