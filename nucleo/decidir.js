'use strict';
// permitir | pedir | bloquear. Gana lo más estricto; lo no reconocido va a porDefecto.
const fs = require('node:fs');
const path = require('node:path');
const { resolver, lecturas, dentro, glob, casa } = require('./rutas');
const { ORDENES, dialectoDe, analizar, ejecutados, posibles, bases, soloLee, consumeNombres, mensajes, sinCuerpo,
  soloDestino } = require('./ordenes');
const { normalizar, programaLimpio } = require('./entorno');
const { gitSeguro } = require('./gitconfig');
const { loEjecutaUnAjuste } = require('./diferidos');
const { alVaciar } = require('./vaciar');
const { indirecta, ordenesMcp } = require('./indirecto');
const { deAgente, puedeTenerClaves } = require('./claves');
const { visible } = require('../estado/texto');

const PESO = { permitir: 0, pedir: 1, bloquear: 2 };
const MAX_ORDEN = 10000; // más largo: no se pasan las regex (podrían atascarse)
const MAX_PALABRAS = 2000;
const MAX_RUTAS = 4000; // rutas distintas que se resuelven; las repetidas no cuentan
// Borran, mueven o sobrescriben lo que nombran; los de COPIA, solo el destino.
const DESTRUYE = new Set(['rm', 'rmdir', 'del', 'erase', 'rd', 'ri', 'remove-item', 'mv', 'move', 'move-item', 'mi', 'ren', 'rename',
  'rename-item', 'rni', 'truncate', 'shred', 'tee', 'tee-object', 'set-content', 'clear-content', 'out-file', 'ln', 'robocopy', 'rsync', 'rimraf']);
const COPIA = new Set(['cp', 'copy', 'copy-item', 'cpi', 'xcopy', 'install']);
const MCP_LEE = /^(read|list|get|search|stat|view|directory_tree)(?![a-z])/i;
const MCP_TEXTO = new Set(['content', 'text', 'body', 'new_string', 'old_string']);
// Orden simple: sin comillas, tuberías, redirecciones, variables, comodines ni saltos.
const SIMPLE = { bash: /^[\p{L}\p{M}\p{N}_ ./:-]+$/u, powershell: /^[\p{L}\p{M}\p{N}_ .\\/:-]+$/u };
const ARCHIVO = {
  Read: ['file_path', 'leer'], Write: ['file_path', 'escribir'], Edit: ['file_path', 'escribir'],
  MultiEdit: ['file_path', 'escribir'], NotebookEdit: ['notebook_path', 'escribir'],
  Glob: ['path', 'leer'], Grep: ['path', 'leer'],
};
// Nombres que abarcan los tipos de ripgrep más usados, copiados de su default_types.rs (ignorando mayúsculas, para
// pecar de más). Un tipo que no esté aquí puede casar con todo.
const marcado = /\.(md|markdown|mdown|mdwn|mkd|mkdn|mdx)$/i;
const TIPOS = {
  js: /\.(js|jsx|vue|cjs|mjs)$/i, ts: /\.(ts|tsx|cts|mts)$/i, py: /\.(py|pyi)$/i, rust: /\.rs$/i, go: /\.go$/i,
  java: /\.(java|jsp|jspx|properties)$/i, c: /\.([ch](\.in)?|cats)$/i, cpp: /\.(([ch]|[ch]pp|[ch]xx|cc|hh)(\.in)?|inl)$/i,
  css: /\.s?css$/i, html: /\.(htm|html|ejs)$/i, md: marcado, markdown: marcado,
  json: /(\.(json|sarif)|^composer\.lock)$/i, yaml: /\.(yaml|yml)$/i,
};

const corto = (s) => visible(s).slice(0, 160);
const rutasDe = (regla, reglas) => (regla.rutas === 'secretos' ? reglas.secretos : regla.rutas);
// deTorbyn: toca al propio Torbyn. El hook avisa de ello a la persona.
const hallazgo = (regla, motivo) => ({
  decision: regla.decision, regla: regla.id, motivo, deTorbyn: ['torbyn-propio', 'torbyn-llave'].includes(regla.id),
});
const fijo = (nombre, motivo) => ({ decision: 'pedir', regla: `fijo:${nombre}`, motivo, deTorbyn: false });

// ¿Está dentro de un entorno virtual de Python, se llame como se llame?
function enEntornoVirtual(abs, raiz) {
  if (!abs || !dentro(abs, raiz)) return false;
  for (let d = path.dirname(abs); dentro(d, raiz) && d !== path.dirname(d); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'pyvenv.cfg'))) return true;
  }
  return false;
}

// Una orden simple, sin tuberías. 'sub' pueden ser varias palabras; '-N' en opciones admite -20.
function simplePermitida(regla, orden, dialecto, cwd, ctx) {
  if (!regla.comandos || !SIMPLE[dialecto].test(orden)) return false;
  const [programa, ...resto] = orden.trim().split(/ +/);
  const aqui = resolver(cwd, { cwd, usuario: ctx.usuario });
  if (aqui.rara || !dentro(aqui.abs, ctx.raiz)) return false;
  return regla.comandos.some((c) => {
    const sub = c.sub === undefined ? [] : c.sub.split(' ');
    if (c.programa !== programa || !sub.every((s, i) => resto[i] === s)) return false;
    // Ni el programa ni su configuración pueden venir del proyecto.
    if (!programaLimpio(programa, dialecto, aqui.abs, ctx)) return false;
    if (programa === 'git' && !sub[0]?.startsWith('-') && !gitSeguro(aqui.abs, ctx)) return false;
    return resto.slice(sub.length).every((a) => {
      if (a.startsWith('-')) return (c.opciones ?? []).includes(a) || (/^-\d+$/.test(a) && (c.opciones ?? []).includes('-N'));
      if (c.argumentos !== 'rutas') return false;
      const r = resolver(a, { cwd: aqui.abs, usuario: ctx.usuario, msys: dialecto === 'bash' });
      return !r.rara && dentro(r.abs, ctx.raiz);
    });
  });
}

// La regla que permite la orden, o undefined. En Bash, también una tubería de órdenes permitidas
// (en PowerShell no: la tubería entrega archivos, y 'Get-ChildItem | Get-Content' los leería todos).
function reglaQuePermite(orden, dialecto, cwd, ctx) {
  if (orden.length > 500) return undefined;
  const partes = dialecto === 'bash' ? orden.split('|') : [orden];
  const reglas = partes.map((p) => ctx.reglas.reglas.find((g) => g.decision === 'permitir' && simplePermitida(g, p, dialecto, cwd, ctx)));
  return reglas.every(Boolean) ? reglas[0] : undefined;
}

// Reglas que bloquean escribir en esa ruta, o en los ajustes que hay dentro si es una carpeta .claude.
function protegen(rutas, ctx) {
  const { reglas, raiz, datos, usuario } = ctx;
  return reglas.reglas.filter((g) => g.decision === 'bloquear' && g.operacion === 'escribir' && g.rutas
    && rutas.some((p) => p && [p, path.join(p, 'settings.json')]
      .some((q) => casa(rutasDe(g, reglas), q, { raiz, datos, usuario }))));
}

// Palabras que un segmento borra, mueve o sobrescribe.
function destruidas(seg) {
  const { nombres } = ejecutados(seg);
  const argumentos = seg.filter((p) => !p.red);
  const t = argumentos.map((p) => p.v.toLowerCase());
  if (nombres.some((n) => DESTRUYE.has(n))) return argumentos;
  if (nombres.includes('git') && t.some((w) => w === 'rm' || w === 'mv')) return argumentos;
  if (nombres.includes('find') && t.some((w) => w === '-delete' || w === '-exec' || w === '-execdir')) return argumentos;
  if (!nombres.some((n) => COPIA.has(n))) return [];
  const i = t.findIndex((w) => w === '-destination' || w === '-t');
  if (i >= 0) return argumentos.slice(i + 1, i + 2);
  return argumentos.filter((p) => !p.v.startsWith('-')).slice(-1);
}

// 'git clean -x' y 'git stash -a' se llevan lo ignorado, donde suelen estar los ajustes.
// -> null, o las rutas a las que se limitan ([] = todo el árbol).
function limpiaGit(seg) {
  if (!ejecutados(seg).nombres.includes('git')) return null;
  const t = seg.filter((p) => !p.red).map((p) => p.v);
  const i = t.findIndex((w) => w === 'clean' || w === 'stash');
  if (i < 0) return null;
  const resto = t.slice(i + 1);
  const corta = (letras) => resto.some((w) => new RegExp(`^-[a-zA-Z]*[${letras}]`).test(w));
  const limpia = t[i] === 'clean';
  if (limpia ? !corta('xX') || corta('n') || resto.includes('--dry-run') : !corta('a') && !resto.includes('--all')) return null;
  const corte = resto.indexOf('--');
  if (corte >= 0) return resto.slice(corte + 1);
  // 'git stash' solo admite rutas tras '--' (lo demás son órdenes y mensajes).
  return limpia ? resto.filter((w, k) => !w.startsWith('-') && resto[k - 1] !== '-e') : [];
}

// Lo que alcanza un comodín en el último tramo. En Bash, '*' no toca los nombres con punto.
function alcanza(ruta, dialecto) {
  const nombre = path.basename(ruta);
  if (!/[*?]/.test(nombre)) return [];
  let hay;
  try { hay = fs.readdirSync(path.dirname(ruta)); } catch { return []; }
  const re = glob(nombre);
  return hay.filter((n) => re.test(n) && !(dialecto === 'bash' && n.startsWith('.') && !nombre.startsWith('.')))
    .map((n) => path.join(path.dirname(ruta), n));
}

// Cadenas de la entrada de una herramienta MCP que pueden ser una ruta.
function cadenas(valor, clave = '', salida = [], hondo = 0) {
  if (typeof valor === 'string') {
    if (!MCP_TEXTO.has(clave) && valor.length <= 1000 && !valor.includes('\n')) salida.push(valor.replace(/^file:\/\/\/?/i, ''));
  } else if (valor && typeof valor === 'object' && hondo < 4 && salida.length < 200) {
    for (const [k, v] of Object.entries(valor)) cadenas(v, Array.isArray(valor) ? clave : k, salida, hondo + 1);
  }
  return salida;
}

function mirarMcp(herramienta, entrada, cwd, ctx) {
  if (!herramienta.startsWith('mcp__') || MCP_LEE.test(herramienta.split('__').pop())) return [];
  const llaman = ordenesMcp(entrada).some((s) => ['bash', 'powershell'].some((d) => indirecta(s, d, [cwd], ctx).motivo))
    ? ctx.reglas.reglas.filter((g) => g.programas?.includes('torbyn')).map((g) => hallazgo(g, `asks to run torbyn (${g.id})`)) : [];
  return llaman.concat(cadenas(entrada).flatMap((c) => {
    const r = resolver(c, { cwd, usuario: ctx.usuario });
    return protegen(lecturas(c, { cwd, usuario: ctx.usuario }), ctx).map((g) => hallazgo(g, `may change ${corto(r.lex)} (rule ${g.id})`));
  }));
}

function mirarOrden(herramienta, entrada, cwd, ctx) {
  const vistos = [];
  const orden = entrada.command;
  if (entrada.run_in_background) vistos.push(fijo('segundo-plano', 'asks to run in the background'));
  if (entrada.dangerouslyDisableSandbox) vistos.push(fijo('sin-sandbox', 'asks to turn off the sandbox'));
  if (typeof orden !== 'string' || !orden.trim()) return { deRegla: [], vistos };

  const { reglas, raiz, datos, usuario } = ctx;
  const dialecto = dialectoDe(herramienta);
  // El cuerpo de 'cat > x <<EOF' es texto: no se miran sus palabras (las regex sí ven la orden entera).
  const mirada = dialecto === 'bash' ? sinCuerpo(orden) : orden;
  const a = analizar(mirada, dialecto);
  const larga = orden.length > MAX_ORDEN || a.segmentos.reduce((n, seg) => n + seg.length, 0) > MAX_PALABRAS;
  if (larga) vistos.push(fijo('tamano', 'command too long to check in full'));
  if (/\\\\[^\\\s"'$]+\\|::\$/.test(orden)) vistos.push(fijo('ruta-rara', 'uses a network path or an alternate stream'));

  const memo = new Map(); // lo ya preguntado al disco
  const hechas = new Map(); // carpeta y palabra -> ruta resuelta
  let sobran = false;
  const conUsuario = (p, base) => resolver(p, { cwd: base, usuario, msys: dialecto === 'bash', memo });
  const desde = bases(a, cwd, conUsuario);
  // Las rutas que puede nombrar una palabra, desde cada carpeta.
  const rutasDePalabra = (palabra) => posibles(palabra).flatMap((w) => desde.map((base) => {
    const clave = `${base}\n${w}`;
    let r = hechas.get(clave);
    if (!r) {
      if (hechas.size >= MAX_RUTAS) { sobran = true; return null; }
      r = conUsuario(w, base);
      hechas.set(clave, r);
    }
    return r;
  }).filter(Boolean));

  // Las reglas de escritura no miran los segmentos que solo leen, salvo que su salida pueda
  // acabar decidiendo qué se toca (sustituciones, o tubería hacia xargs, Remove-Item...).
  const sinExencion = a.sustitucion || (a.tuberia && a.segmentos.some((seg) => consumeNombres(seg, dialecto)));
  const texto = new Set(a.segmentos.flatMap((seg) => [...mensajes(seg)]));
  const esCarpeta = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  const escribe = (seg) => {
    if (sinExencion) return seg;
    const redirigidas = seg.filter((p) => p.red === '>');
    if (soloLee(seg)) return redirigidas;
    // Copiar dentro de una carpeta ('cp -r x/.claude .') escribe nombres que salen del origen.
    const d = soloDestino(seg);
    if (!d || /[\\/.]$|[*?$]/.test(d.v) || rutasDePalabra(d).some((r) => esCarpeta(r.abs))) return seg;
    return [...redirigidas, d];
  };
  const todas = a.segmentos.flat().filter((p) => !texto.has(p));
  const escritas = a.segmentos.flatMap(escribe).filter((p) => !texto.has(p));
  const cache = new Map();
  const rutas = (palabras) => {
    if (!cache.has(palabras)) cache.set(palabras, palabras.flatMap(rutasDePalabra));
    return cache.get(palabras);
  };

  const permitida = reglaQuePermite(orden, dialecto, cwd, ctx);
  const oculta = permitida ? { motivo: null, desconocido: false } : indirecta(mirada, dialecto, desde, ctx);
  if (oculta.desconocido) vistos.push(fijo('programa-desconocido', 'cannot tell which program it runs'));
  const deRegla = [];
  for (const g of reglas.reglas) {
    if (g.decision === 'permitir') {
      if (g === permitida) deRegla.push(hallazgo(g, `command on the allowed list (${g.id})`));
      continue;
    }
    if (g.herramientas?.includes(herramienta)) deRegla.push(hallazgo(g, `tool named by rule ${g.id}`));
    if (g.regex && !larga && g.regex.some((e) => new RegExp(e, 'im').test(orden))) {
      deRegla.push(hallazgo(g, `the command matches rule ${g.id}`));
    }
    const programas = g.programas?.map((p) => p.toLowerCase());
    if (programas && a.programas.some((p) => programas.includes(p))) {
      deRegla.push(hallazgo(g, `runs a protected program (${g.id})`));
    } else if (oculta.motivo && programas?.includes('torbyn')) deRegla.push(hallazgo(g, `${oculta.motivo} (${g.id})`));
    if (g.rutas) {
      const patrones = rutasDe(g, reglas);
      const tocada = rutas(g.operacion === 'escribir' ? escritas : todas)
        .find((r) => casa(patrones, r.abs, { raiz, datos, usuario }) || casa(patrones, r.lex, { raiz, datos, usuario }));
      if (tocada) deRegla.push(hallazgo(g, `touches ${corto(tocada.lex)} (rule ${g.id})`));
    }
  }

  const protege = (posiblesRutas, verbo, nombre) => {
    for (const g of protegen(posiblesRutas, ctx)) deRegla.push(hallazgo(g, `${verbo} ${corto(nombre)} (rule ${g.id})`));
  };
  const existe = (p) => { try { return fs.existsSync(p); } catch { return false; } };
  for (const seg of a.segmentos) {
    for (const r of destruidas(seg).flatMap(rutasDePalabra)) {
      // 'carpeta/*' destruye lo de dentro de la carpeta.
      const [abs, lex] = [r.abs, r.lex].map((p) => p?.replace(/\\(\*|\*\.\*)$/, ''));
      protege([abs, lex, ...alcanza(r.lex ?? '', dialecto)], 'deletes, moves or overwrites', r.lex);
    }
    const limite = limpiaGit(seg);
    if (limite) {
      const carpetas = limite.length
        ? limite.flatMap((p) => desde.map((base) => conUsuario(p, base).abs)).filter(Boolean)
        : [raiz, ...desde];
      const ajustes = carpetas.flatMap((d) => [d, path.join(d, '.claude')]).filter((d) => path.basename(d).toLowerCase() === '.claude' && existe(d));
      protege(ajustes, 'may delete', path.join(raiz, '.claude'));
    }
  }
  if (rutas(escritas).some((r) => enEntornoVirtual(r.abs, raiz))) {
    vistos.push(fijo('entorno-virtual', 'may write to a Python virtual environment'));
  }
  if (sobran && !larga) vistos.push(fijo('tamano', 'too many paths to check them all'));
  return { deRegla, vistos };
}

// ---- Grep sobre carpetas con secretos ----

const MAX_ALTERNATIVAS = 64;

// ¿Llaves que no sé desplegar? (anidadas, sueltas o con demasiadas opciones)
function llavesOpacas(g) {
  const grupos = g.match(/\{[^{}]*\}/g) ?? [];
  if (/[{}]/.test(g.replace(/\{[^{}]*\}/g, ''))) return true;
  return grupos.reduce((n, x) => n * x.split(',').length, 1) > MAX_ALTERNATIVAS;
}

function llaves(g) {
  const m = /\{([^{}]*)\}/.exec(g);
  if (!m) return [g];
  return m[1].split(',').flatMap((o) => llaves(g.slice(0, m.index) + o + g.slice(m.index + m[0].length)));
}

// Devuelve un predicado "¿puede Grep leer este archivo?" (ruta relativa a lo buscado y a cwd, con '/').
// En ripgrep un glob que incluye anula 'type' y gana el último: si hay alguno, no se miran ni el
// tipo ni las exclusiones. Lo que no se entiende ([...], '\', llaves raras) puede casar con todo.
function alcanceGrep(entrada) {
  const globs = typeof entrada.glob === 'string' ? entrada.glob.split(/\s+|,(?![^{}]*\})/).filter(Boolean) : [];
  const opaco = (g) => /[[\]\\]/.test(g) || llavesOpacas(g);
  // ripgrep distingue mayúsculas: al incluir se exagera, al excluir no.
  const regexDe = (g, banderas) => llaves(g).map((x) => glob(x.includes('/') ? x.replace(/^\//, '') : `**/${x}`, banderas));
  const incluyen = globs.filter((g) => !g.startsWith('!'));
  if (incluyen.length) {
    if (incluyen.some(opaco)) return () => true;
    const si = incluyen.flatMap((g) => regexDe(g, 'i'));
    return (...rel) => si.some((re) => rel.some((r) => re.test(r)));
  }
  // Claude Code excluye .git; solo un glob que incluya puede volver a meterlo.
  const no = globs.filter((g) => !opaco(g.slice(1))).flatMap((g) => regexDe(g.slice(1), ''));
  const tipo = typeof entrada.type === 'string' && Object.hasOwn(TIPOS, entrada.type) ? TIPOS[entrada.type] : null;
  return (...rel) => {
    if (/^\.git\/|\/\.git\//.test(rel[0])) return false;
    if (tipo && !tipo.test(path.basename(rel[0]))) return false;
    return !no.some((re) => rel.every((r) => re.test(r)));
  };
}

// Primer secreto al alcance bajo `carpeta`; '?' si es demasiado grande para saberlo; null si no hay.
function secretoAlAlcance(carpeta, puede, cwd, ctx) {
  const cola = [''];
  let vistas = 0;
  while (cola.length) {
    const sub = cola.pop();
    let entradas;
    try { entradas = fs.readdirSync(path.join(carpeta, sub), { withFileTypes: true }); } catch { return '?'; }
    for (const e of entradas) {
      if (++vistas > 20000) return '?';
      const rel = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && !/(^|\/)\.git\/(objects|lfs)$/.test(rel)) cola.push(rel);
        continue;
      }
      const f = path.join(carpeta, rel);
      if (casa(ctx.reglas.secretos, f, ctx) && puede(rel, path.relative(cwd, f).replace(/\\/g, '/'))
        && (!deAgente(f) || puedeTenerClaves(f, ctx.datos))) return rel;
    }
  }
  return null;
}

// ---- Herramientas de archivo ----

function mirarArchivo(herramienta, entrada, cwd, ctx) {
  const [campo, operacion] = ARCHIVO[herramienta];
  const { reglas, raiz, datos, usuario } = ctx;
  const vistos = [];
  const deRegla = [];
  const esBusqueda = herramienta === 'Glob' || herramienta === 'Grep';
  const pedida = entrada[campo] ?? (esBusqueda ? cwd : undefined);

  let patrones = [];
  if (herramienta === 'Glob') {
    const patron = String(entrada.pattern ?? '').trim();
    // Con llaves se mira cada alternativa: '{C:/Windows/*,x}' sale de la carpeta, '*.{ts,tsx}' no.
    const opaco = llavesOpacas(patron);
    patrones = opaco ? [patron] : llaves(patron);
    if (opaco || patrones.some((x) => /^([\\/~$%]|[A-Za-z]:)/.test(x) || x.includes('..'))) {
      vistos.push(fijo('glob', 'search pattern that may leave the folder'));
    }
  }
  if (typeof pedida !== 'string' || !pedida) return { deRegla, vistos };

  const r = resolver(pedida, { cwd, usuario });
  if (r.rara) vistos.push(fijo('ruta-rara', `unusual path: ${r.rara}`));
  const tocadas = lecturas(pedida, { cwd, usuario });
  for (const patron of patrones) {
    // La parte fija del patrón: para que un bloqueo la reconozca.
    const tramos = patron.split(/[\\/]/);
    const corte = tramos.findIndex((t) => /[*?[{]/.test(t));
    const fija = tramos.slice(0, corte < 0 ? tramos.length : corte).join('/');
    if (fija) {
      tocadas.push(...lecturas(fija, { cwd: r.abs ?? cwd, usuario }));
    }
  }

  for (const g of reglas.reglas) {
    const porNombre = g.herramientas?.includes(herramienta) === true;
    if (g.operacion && g.operacion !== operacion) continue;
    if (g.decision === 'permitir') {
      if (g.herramientas && !porNombre) continue;
      if (g.rutas ? !r.rara && casa(rutasDe(g, reglas), r.abs, { raiz, datos, usuario }) : porNombre) {
        deRegla.push(hallazgo(g, `allowed by rule ${g.id}`));
      }
      continue;
    }
    const porRuta = g.rutas && tocadas.some((p) => casa(rutasDe(g, reglas), p, { raiz, datos, usuario }));
    if (porRuta || porNombre) deRegla.push(hallazgo(g, `${operacion === 'leer' ? 'reads' : 'writes'} ${corto(r.lex)} (rule ${g.id})`));
  }

  if (operacion === 'escribir') {
    const ajuste = loEjecutaUnAjuste(r.abs, ctx);
    if (ajuste) vistos.push(fijo('ejecucion-diferida', `Claude Code may run that file on its own: it is named in ${corto(ajuste)}`));
    if (enEntornoVirtual(r.abs, raiz)) vistos.push(fijo('entorno-virtual', 'writes to a Python virtual environment'));
    try {
      const st = fs.statSync(r.abs);
      if (st.isFile() && st.nlink > 1) vistos.push(fijo('enlace-duro', 'the file has hard links'));
    } catch { /* aún no existe */ }
    const pierde = r.abs && !r.abs.startsWith('\\\\') ? alVaciar(herramienta, entrada, r.abs) : null;
    if (pierde) vistos.push(fijo('vaciar', pierde));
  }

  // Sin 'content' también: repitiendo la búsqueda se adivina lo que hay dentro.
  if (herramienta === 'Grep' && !r.abs.startsWith('\\\\')) {
    let esCarpeta = false;
    try { esCarpeta = fs.statSync(r.abs).isDirectory(); } catch { /* no existe */ }
    const secreto = esCarpeta ? secretoAlAlcance(r.abs, alcanceGrep(entrada), cwd, ctx) : null;
    if (secreto) {
      const que = secreto === '?' ? 'the folder is too large to rule out secrets' : `the search may show ${corto(secreto)}`;
      vistos.push(fijo('grep-secretos', `${que}; repeat it with a type (e.g. js) or glob (e.g. *.js) that does not reach secrets`));
    }
  }
  return { deRegla, vistos };
}

// entorno: el de quien ejecutará la orden. El hook no lo pasa: hereda el de Claude Code.
function decidir(ev, { raiz, datos, usuario, reglas, entorno = process.env }) {
  const ctx = { raiz, datos, usuario, reglas, entorno: normalizar(entorno), memo: new Map(), repos: new Map() };
  const herramienta = String(ev.tool_name ?? '');
  const entrada = ev.tool_input && typeof ev.tool_input === 'object' ? ev.tool_input : {};
  const cwd = typeof ev.cwd === 'string' && ev.cwd ? ev.cwd : raiz;

  let mirado;
  if (ORDENES.includes(herramienta)) mirado = mirarOrden(herramienta, entrada, cwd, ctx);
  else if (Object.hasOwn(ARCHIVO, herramienta)) mirado = mirarArchivo(herramienta, entrada, cwd, ctx);
  else {
    const porNombre = reglas.reglas.filter((g) => g.herramientas?.includes(herramienta))
      .map((g) => hallazgo(g, `tool ${corto(herramienta)} (rule ${g.id})`));
    mirado = { deRegla: [...porNombre, ...mirarMcp(herramienta, entrada, cwd, ctx)], vistos: [] };
  }
  if ((herramienta === 'Agent' || herramienta === 'Task') && entrada.isolation) {
    mirado.vistos.push(fijo('isolation', 'subagent in another copy of the project or in the cloud'));
  }

  // Orden de desempate: reglas del archivo, casos fijos y, si ninguna regla casó, porDefecto.
  const todos = [...mirado.deRegla, ...mirado.vistos];
  if (!mirado.deRegla.length) {
    todos.push({
      decision: reglas.porDefecto, regla: 'por-defecto', deTorbyn: false,
      motivo: `no rule allows ${corto(herramienta)} like this`,
    });
  }
  const gana = todos.reduce((a, b) => (PESO[b.decision] > PESO[a.decision] ? b : a));
  return { ...gana, deTorbyn: todos.some((h) => h.deTorbyn) };
}

module.exports = { decidir };
