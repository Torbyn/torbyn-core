'use strict';
// Que git no se lleve (stash -u, clean) ni suba .claude\settings.local.json: sin él no hay control, y subido bloquea a
// quien clone el proyecto. La línea va en info\exclude, que no se comparte; lo comparten los worktrees de este equipo.
// Que ya lo ignore un .gitignore no basta: cambia con la rama y git stash -u puede llevárselo.
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const c = require('./comun');
const { dentro } = require('../nucleo/rutas');

const MARCA = '# Torbyn: hooks de este equipo. La siguiente línea se quita al desinstalar.';
const LOCAL = '.claude/settings.local.json';
// Variables que harían que git mirase otro repositorio.
const DE_OTRO = /^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|PREFIX|NAMESPACE|OBJECT_DIRECTORY)$/i;

function hayRepo(raiz) {
  for (let d = raiz; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
}

// Repositorio de `raiz`: {git, exclude, prefijo, bloque}. Lanza si git falta o no lo entiende.
function abrir(raiz) {
  // Nunca un git que venga del proyecto.
  const delEquipo = String(process.env.PATH ?? '').split(';').filter((d) => !dentro(c.realODada(d.replace(/"/g, '').trim() || raiz), raiz));
  const programa = c.buscarEnPath(['git.exe'], delEquipo.join(';'));
  if (!programa) throw new Error('no encuentro git en el PATH');
  // Sin GIT_NO_LAZY_FETCH, a un clon parcial podría faltarle algo y git lo pediría con el programa que diga el proyecto.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !DE_OTRO.test(k))), GIT_NO_LAZY_FETCH: '1' };
  // Devuelve [código, texto]; un código que no esté en `valen` es un error.
  const git = (args, valen = [0]) => {
    const r = cp.spawnSync(programa, ['-C', raiz, '-c', 'core.fsmonitor=false', ...args], { env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    if (!valen.includes(r.status)) throw new Error(String(r.stderr || r.error?.message || `salida ${r.status}`).trim().split('\n')[0]);
    return [r.status, r.stdout];
  };
  const [prefijo, exclude] = git(['rev-parse', '--show-prefix', '--git-path', 'info/exclude'])[1].split(/\r?\n/);
  const linea = `/${prefijo.replace(/[\\*?[\]]/g, '\\$&')}${LOCAL}`;
  return { git, prefijo, exclude: c.realODada(path.resolve(raiz, exclude)), bloque: Buffer.from(`${MARCA}\n${linea}\n`) };
}

function quitarBloque({ exclude, bloque }) {
  const bytes = c.leerBytes(exclude);
  const i = bytes ? bytes.indexOf(bloque) : -1;
  if (i >= 0) c.escribir(exclude, Buffer.concat([bytes.subarray(0, i), bytes.subarray(i + bloque.length)]));
}

// Lo ignorado lo pisa git checkout sin avisar si la otra rama trae ese archivo.
function enOtraRama(repo) {
  try {
    if (!repo.git(['rev-list', '--all', '-1', '--', LOCAL])[1]) return null;
    return `alguna rama o commit de este repositorio trae ${LOCAL}: al cambiar a ella, git lo pisa sin avisar y Torbyn deja de controlar. Vuelve a instalar después, o quítalo de esa rama.`;
  } catch { return `no se ha podido mirar si otra rama trae ${LOCAL}: si la hay, al cambiar a ella Torbyn deja de controlar.`; }
}

// Problema si git, hoy, no ignora los ajustes; null si los ignora, no hay repositorio o no se puede saber.
function sinIgnorar(raiz) {
  try {
    if (!hayRepo(raiz) || abrir(raiz).git(['check-ignore', '-q', '--', LOCAL], [0, 1])[0] === 0) return null;
    return `git no ignora ${path.join(raiz, LOCAL)}: git stash -u o git clean pueden quitar el control. Vuelve a instalar para arreglarlo.`;
  } catch { return null; }
}

// -> {anadido, aviso}: el exclude donde se añadió la línea, o por qué no se pudo. Nunca lanza: no impide instalar.
function ignorar(raiz) {
  const mal = (porQue) => ({
    anadido: null,
    aviso: `git no ignora ${LOCAL} o no se ha podido saber (${porQue}). git stash -u o git clean pueden quitar el control, y si lo subes, quien clone el proyecto quedará bloqueado. Haz que git lo ignore.`,
  });
  try {
    if (!hayRepo(raiz)) return { anadido: null, aviso: null };
    const repo = abrir(raiz);
    const hecho = (anadido) => ({ anadido, aviso: enOtraRama(repo) });
    // Quién lo ignora: 'archivo:línea:patrón<tab>ruta', o nada. Los .gitignore del proyecto salen con ruta relativa,
    // y entre comillas si llevan caracteres raros.
    const quien = () => /^"?(.*?)"?:\d+:(.*)\t/.exec(repo.git(['check-ignore', '-v', '--', LOCAL], [0, 1])[1]);
    const ignorado = () => { const q = quien(); return q !== null && !q[2].startsWith('!'); };
    const origen = quien()?.[1] ?? '';
    const pasajero = !path.isAbsolute(origen) && path.posix.basename(origen) === '.gitignore';
    if (ignorado() && (!pasajero || c.leerBytes(repo.exclude)?.includes(repo.bloque))) return hecho(null);
    if (repo.git(['ls-files', '--', LOCAL])[1]) return mal('ya está en el repositorio: sácalo con git rm --cached');
    const antes = c.leerBytes(repo.exclude) ?? Buffer.alloc(0);
    const salto = antes.length && antes.at(-1) !== 10 ? '\n' : '';
    c.escribir(repo.exclude, Buffer.concat([antes, Buffer.from(salto), repo.bloque]));
    if (ignorado()) return hecho(repo.exclude);
    quitarBloque(repo);
    return mal('un .gitignore del proyecto dice lo contrario');
  } catch (e) {
    return mal(e.message);
  }
}

// Quita la línea que puso ignorar(), salvo que la use otro worktree. usaTorbyn(archivo) -> bool. Devuelve un aviso o null.
function dejarDeIgnorar(raiz, usaTorbyn) {
  try {
    if (!hayRepo(raiz)) return null;
    const repo = abrir(raiz);
    if (!c.leerBytes(repo.exclude)?.includes(repo.bloque)) return null;
    const arboles = repo.git(['worktree', 'list', '--porcelain'])[1].split(/\r?\n/).filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
    if (!arboles.some((a) => usaTorbyn(path.join(a, repo.prefijo, LOCAL)))) quitarBloque(repo);
    return null;
  } catch (e) {
    return `No se ha podido mirar info\\exclude de git (${e.message}). Si Torbyn añadió ahí una línea, puedes borrarla.`;
  }
}

module.exports = { ignorar, dejarDeIgnorar, sinIgnorar };
