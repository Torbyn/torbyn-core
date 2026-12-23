'use strict';
// ¿Puede git, al solo leer (status, log, diff, branch), ejecutar algo? Se mira leyendo sus archivos, sin ejecutarlo.
// Solo vale lo que se conoce como inerte: una clave desconocida, o un archivo que no se entiende, cuentan como que sí.
const fs = require('node:fs');
const path = require('node:path');
const { resolver, dentro } = require('./rutas');
const { trozos, esArchivo, delProyecto } = require('./entorno');

const INERTES = {
  core: 'repositoryformatversion filemode bare logallrefupdates symlinks ignorecase precomposeunicode autocrlf eol safecrlf '
    + 'longpaths fscache quotepath protectntfs protecthfs compression loosecompression preloadindex untrackedcache splitindex '
    + 'bigfilethreshold excludesfile attributesfile abbrev editor whitespace commitgraph multipackindex sparsecheckout '
    + 'sparsecheckoutcone fsyncobjectfiles fsync hidedotfiles checkstat trustctime deltabasecachelimit packedgitlimit '
    + 'packedgitwindowsize warnambiguousrefs sharedrepository',
  user: 'name email signingkey useconfigonly', init: 'defaultbranch',
  // Las cuatro órdenes que se permiten no abren editor, ni usan alias, credenciales o firmas (log.showsignature va aparte).
  alias: '*', credential: '*', github: '*', gpg: '*',
  color: '*', column: '*', advice: '*', status: '*', i18n: '*', branch: '*', safe: '*', http: '*',
  log: 'date decorate abbrevcommit follow mailmap',
  diff: 'algorithm renames noprefix mnemonicprefix context colormoved colormovedws statgraphwidth indentheuristic '
    + 'compactionheuristic wserrorhighlight relative submodule renamelimit interhunkcontext suppressblankempty tool guitool '
    + 'ignoresubmodules dirstat',
  merge: 'tool guitool conflictstyle ff log renamelimit autostash',
  pull: 'rebase ff', push: 'default autosetupremote followtags', fetch: 'prune prunetags parallel',
  rebase: 'autostash autosquash updaterefs', rerere: 'enabled autoupdate', tag: 'sort forcesignannotated',
  commit: 'gpgsign template verbose',
  remote: 'url pushurl fetch push tagopt prune prunetags gh-resolved pushdefault mirror skipfetchall skipdefaultupdate followremotehead',
  url: 'insteadof pushinsteadof', gc: 'auto autodetach', submodule: 'url active', filter: 'required',
  lfs: 'repositoryformatversion url locksverify access',
  pack: 'windowmemory packsizelimit threads deltacachesize', index: 'version threads sparse', feature: 'manyfiles experimental',
  maintenance: 'auto strategy repo', extensions: 'worktreeconfig objectformat refstorage',
};
// Claves que sí nombran un programa: solo con el valor de serie de Git para Windows.
const DE_SERIE = {
  'filter.lfs.clean': ['git-lfs clean -- %f'],
  'filter.lfs.smudge': ['git-lfs smudge -- %f', 'git-lfs smudge --skip -- %f'],
  'filter.lfs.process': ['git-lfs filter-process', 'git-lfs filter-process --skip'],
  'diff.astextplain.textconv': ['astextplain'],
  'core.pager': ['cat', ''],
};
const BOOLEANO = /^(true|false|yes|no|on|off|0|1)$/i;
const VARIABLE_INERTE = /^GIT_(EDITOR|SEQUENCE_EDITOR|TERMINAL_PROMPT|OPTIONAL_LOCKS|ASKPASS|INSTALL_ROOT|AUTHOR_\w+|COMMITTER_\w+)$/;

// -> [[seccion, sub, variable, valor]] | null si no se entiende con certeza.
function parsear(contenido) {
  const s = contenido.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const claves = [];
  let seccion = null;
  let sub = null;
  let i = 0;
  const saltar = () => { while (s[i] === ' ' || s[i] === '\t') i += 1; };
  const hastaFin = () => { while (i < s.length && s[i] !== '\n') i += 1; };
  const leer = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i = re.lastIndex; return m; };
  while (i < s.length) {
    saltar();
    const c = s[i];
    if (c === undefined) break;
    if (c === '\n') i += 1;
    else if (c === '#' || c === ';') hastaFin();
    else if (c === '[') {
      const m = leer(/\[([A-Za-z0-9.-]+)(?:[ \t]+"((?:[^"\\\n]|\\[^\n])*)")?\]/y);
      if (!m) return null;
      seccion = m[1].toLowerCase();
      sub = m[2] ?? null;
      const punto = seccion.indexOf('.');
      if (punto >= 0) {
        if (sub !== null) return null;
        sub = seccion.slice(punto + 1);
        seccion = seccion.slice(0, punto);
      }
    } else {
      const m = leer(/[A-Za-z][A-Za-z0-9-]*/y);
      if (!m || seccion === null) return null;
      saltar();
      let valor = true;
      if (s[i] === '=') {
        i += 1;
        saltar();
        let v = '';
        let fin = 0; // hasta dónde llega sin los espacios finales
        let comillas = false;
        for (; i < s.length && s[i] !== '\n'; i += 1) {
          let d = s[i];
          if (!comillas && (d === '#' || d === ';')) { hastaFin(); break; }
          if (d === '"') { comillas = !comillas; fin = v.length; continue; }
          if (d === '\\') {
            i += 1;
            if (s[i] === '\n') continue;
            d = { '\\': '\\', '"': '"', n: '\n', t: '\t', b: '\b' }[s[i]];
            if (d === undefined) return null;
            v += d;
            fin = v.length;
            continue;
          }
          v += d;
          if (comillas || (d !== ' ' && d !== '\t')) fin = v.length;
        }
        if (comillas) return null;
        valor = v.slice(0, fin);
      } else if (s[i] !== undefined && !'\n#;'.includes(s[i])) return null;
      claves.push([seccion, sub, m[0].toLowerCase(), valor]);
    }
  }
  return claves;
}

function claveInerte([seccion, sub, variable, valor]) {
  const nombre = [seccion, sub, variable].filter((x) => x !== null).join('.');
  if (Object.hasOwn(DE_SERIE, nombre)) return DE_SERIE[nombre].includes(valor);
  // fsmonitor con un booleano es el vigilante propio de git; cualquier otra cosa es un programa.
  if (nombre === 'core.fsmonitor') return valor === true || BOOLEANO.test(valor);
  if (nombre === 'log.showsignature') return /^(false|no|off|0)$/i.test(valor);
  if (!Object.hasOwn(INERTES, seccion)) return false;
  return INERTES[seccion] === '*' || INERTES[seccion].split(' ').includes(variable);
}

// El archivo, y lo que incluya, no nombra ningún programa. Si no existe, git lo salta.
function archivoInerte(archivo, casa, ctx, hondo = 0) {
  if (hondo > 8) return false;
  let contenido;
  try { contenido = fs.readFileSync(archivo, 'utf8'); } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR'; }
  if (contenido.length > 1e6) return false;
  const claves = parsear(contenido);
  if (!claves) return false;
  return claves.every((clave) => {
    const [seccion, sub, variable, valor] = clave;
    if (variable !== 'path' || !(seccion === 'includeif' || (seccion === 'include' && sub === null))) return claveInerte(clave);
    // Los include se siguen todos, se cumpla o no su condición.
    if (typeof valor !== 'string' || !valor) return false;
    let destino;
    if (valor.startsWith('~/')) destino = path.join(casa, valor.slice(2));
    else if (/^([~\\/]|%\()/.test(valor)) return false;
    else destino = path.resolve(path.dirname(archivo), valor);
    const r = resolver(destino, { cwd: ctx.raiz, usuario: ctx.usuario });
    if (escribible(destino, ctx)) return false;
    return archivoInerte(r.abs, casa, ctx, hondo + 1);
  });
}

// El repositorio que git usará desde `desde`: un '.git' de verdad antes que una carpeta que se haga pasar por uno
// (para git basta HEAD, objects y refs). -> {gitdir, comun, trabajo} | null.
function buscarRepo(desde) {
  const hay = (...p) => fs.existsSync(path.join(...p));
  const conComun = (gitdir, trabajo) => {
    let comun = gitdir;
    try { comun = path.resolve(gitdir, fs.readFileSync(path.join(gitdir, 'commondir'), 'utf8').replace(/[\r\n]+$/, '')); } catch (e) {
      if (e.code !== 'ENOENT') return null;
    }
    return { gitdir, comun, trabajo };
  };
  try {
    for (let d = desde; ; d = path.dirname(d)) {
      const git = path.join(d, '.git');
      const st = fs.statSync(git, { throwIfNoEntry: false });
      if (st?.isFile()) {
        const m = /^gitdir: *([^\r\n]+)/.exec(fs.readFileSync(git, 'utf8'));
        const gitdir = m && path.resolve(d, m[1].trim());
        return gitdir && hay(gitdir, 'HEAD') ? conComun(gitdir, d) : null;
      }
      if (st?.isDirectory() && hay(git, 'HEAD') && (hay(git, 'commondir') || (hay(git, 'objects') && hay(git, 'refs')))) {
        return conComun(git, d);
      }
      if (hay(d, 'HEAD') || path.dirname(d) === d) return null;
    }
  } catch { return null; }
}

// Carpeta de instalación del git que saldrá del PATH, para saber cuál es su configuración de sistema.
function instalacion(env) {
  for (const d of trozos(env.PATH)) {
    if (!esArchivo(path.join(d, 'git.exe'))) {
      if (['git', 'git.cmd', 'git.bat', 'git.com'].some((n) => esArchivo(path.join(d, n)))) return null;
      continue;
    }
    if (!['cmd', 'bin'].includes(path.basename(d).toLowerCase())) return null;
    let base = path.dirname(d);
    if (/^(mingw64|mingw32|clangarm64)$/i.test(path.basename(base))) base = path.dirname(base);
    return fs.existsSync(path.join(base, 'etc')) ? base : null;
  }
  return null;
}

// Las carpetas de usuario que git puede tomar: sin HOME usa HOMEDRIVE+HOMEPATH y luego USERPROFILE. Se miran todas.
function casasDe({ entorno: env, usuario }) {
  const casas = [env.HOME, env.HOMEPATH && `${env.HOMEDRIVE ?? ''}${env.HOMEPATH}`, env.USERPROFILE, usuario].filter(Boolean);
  return { casa: casas[0], casas: [...new Set(casas)] };
}

// Configuración de sistema y de la persona, y variables de entorno: igual para cualquier repositorio.
function equipoInerte(ctx) {
  const env = ctx.entorno;
  const variables = Object.entries(env).filter(([k]) => k.startsWith('GIT_'));
  if (!variables.every(([k, v]) => VARIABLE_INERTE.test(k) || (k === 'GIT_PAGER' && DE_SERIE['core.pager'].includes(v)))) return false;
  const { casa, casas } = casasDe(ctx);
  const configs = [...(env.XDG_CONFIG_HOME ? [env.XDG_CONFIG_HOME] : []), ...casas.map((d) => path.join(d, '.config'))];
  const base = instalacion(env);
  if (!base || [...casas, ...configs].some((d) => delProyecto(d, ctx))) return false;
  const archivos = [
    path.join(base, 'etc', 'gitconfig'), path.join(base, 'mingw64', 'etc', 'gitconfig'),
    path.join(env.PROGRAMDATA || 'C:\\ProgramData', 'Git', 'config'), 'C:\\Program Files\\Git\\etc\\gitconfig',
    ...casas.map((d) => path.join(d, '.gitconfig')), ...configs.map((d) => path.join(d, 'git', 'config')),
  ];
  return [...new Set(archivos)].every((f) => archivoInerte(f, casa, ctx));
}

// ¿Hay en el índice otro repositorio (entrada 160000)? git entra en él aunque no haya .gitmodules. Ante la duda, sí.
function conSubmodulos(gitdir) {
  try {
    return fs.readdirSync(gitdir).filter((n) => n === 'index' || n.startsWith('sharedindex.'))
      .some((n) => fs.readFileSync(path.join(gitdir, n)).includes(Buffer.from([0, 0, 0xE0, 0])));
  } catch { return true; }
}

// Dentro del proyecto, solo lo que cuelga de un '.git' está protegido: lo demás lo puede escribir el agente.
function escribible(d, ctx) {
  const { abs } = resolver(d, { cwd: ctx.raiz, usuario: ctx.usuario });
  return !abs || (dentro(abs, ctx.raiz) && !/\\\.git(\\|$)/i.test(abs));
}

function mirarRepo(desde, ctx) {
  const repo = buscarRepo(desde);
  if (!repo) return false;
  const { gitdir, comun, trabajo } = repo;
  if ([gitdir, comun].some((d) => escribible(d, ctx)) || conSubmodulos(gitdir)) return false;
  // status y diff refrescan el índice y con ello corre este gancho. Los submódulos traen su propia configuración.
  if (['post-index-change', 'post-index-change.exe'].some((n) => esArchivo(path.join(comun, 'hooks', n)))) return false;
  if (fs.existsSync(path.join(trabajo, '.gitmodules')) || fs.existsSync(path.join(comun, 'modules'))) return false;
  const { casa } = casasDe(ctx);
  return equipoInerte(ctx)
    && [path.join(comun, 'config'), path.join(gitdir, 'config.worktree')].every((f) => archivoInerte(f, casa, ctx));
}

function gitSeguro(desde, ctx) {
  const clave = `repo\n${desde.toLowerCase()}`;
  if (!ctx.repos.has(clave)) ctx.repos.set(clave, mirarRepo(desde, ctx));
  return ctx.repos.get(clave);
}

module.exports = { gitSeguro, parsear };
