'use strict';
// Que git no se lleve (stash -u, clean) ni suba .claude\settings.local.json: sin él no hay control, y subido bloquea a
// quien clone el proyecto. La línea va en info\exclude, que no se comparte; lo comparten los worktrees de este equipo.
// Que ya lo ignore un .gitignore no basta: cambia con la rama y git stash -u puede llevárselo.
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const c = require('./comun');
const { dentro } = require('../nucleo/rutas');

const MARCA = '# Torbyn: hooks for this computer only. The next line is removed when you uninstall.';
const MARCA_ANTERIOR = '# Torbyn: hooks de este equipo. La siguiente línea se quita al desinstalar.'; // la de versiones anteriores: también se reconoce y se quita
const LOCAL = '.claude/settings.local.json';
// Variables que harían que git mirase otro repositorio.
const DE_OTRO = /^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|PREFIX|NAMESPACE|OBJECT_DIRECTORY)$/i;

function hayRepo(raiz) {
  for (let d = raiz; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
}

// Repositorio de `raiz`: {git, exclude, prefijo, bloques}. Lanza si git falta o no lo entiende.
function abrir(raiz) {
  // Nunca un git que venga del proyecto.
  const delEquipo = String(process.env.PATH ?? '').split(';').filter((d) => !dentro(c.realODada(d.replace(/"/g, '').trim() || raiz), raiz));
  const programa = c.buscarEnPath(['git.exe'], delEquipo.join(';'));
  if (!programa) throw new Error('could not find git in PATH');
  // Sin GIT_NO_LAZY_FETCH, a un clon parcial podría faltarle algo y git lo pediría con el programa que diga el proyecto.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !DE_OTRO.test(k))), GIT_NO_LAZY_FETCH: '1' };
  // Devuelve [código, texto]; un código que no esté en `valen` es un error.
  const git = (args, valen = [0]) => {
    const r = cp.spawnSync(programa, ['-C', raiz, '-c', 'core.fsmonitor=false', ...args], { env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    if (!valen.includes(r.status)) throw new Error(String(r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n')[0]);
    return [r.status, r.stdout];
  };
  const [prefijo, exclude] = git(['rev-parse', '--show-prefix', '--git-path', 'info/exclude'])[1].split(/\r?\n/);
  const linea = `/${prefijo.replace(/[\\*?[\]]/g, '\\$&')}${LOCAL}`;
  return { git, prefijo, exclude: c.realODada(path.resolve(raiz, exclude)), bloques: [MARCA, MARCA_ANTERIOR].map((m) => Buffer.from(`${m}\n${linea}\n`)) };
}

const tieneBloque = ({ exclude, bloques }) => { const bytes = c.leerBytes(exclude); return bloques.some((b) => bytes?.includes(b)); };
function quitarBloque({ exclude, bloques }) {
  for (const bloque of bloques) {
    const bytes = c.leerBytes(exclude);
    const i = bytes ? bytes.indexOf(bloque) : -1;
    if (i >= 0) c.escribir(exclude, Buffer.concat([bytes.subarray(0, i), bytes.subarray(i + bloque.length)]));
  }
}

// Lo ignorado lo pisa git checkout sin avisar si la otra rama trae ese archivo.
function enOtraRama(repo) {
  try {
    if (!repo.git(['rev-list', '--all', '-1', '--', LOCAL])[1]) return null;
    return `some branch or commit of this repository contains ${LOCAL}: when you switch to it, git overwrites the file without warning and Torbyn stops protecting. Install again afterwards, or remove it from that branch.`;
  } catch { return `could not check whether another branch contains ${LOCAL}: if one does, Torbyn stops protecting when you switch to it.`; }
}

// Problema si git, hoy, no ignora los ajustes; null si los ignora, no hay repositorio o no se puede saber.
function sinIgnorar(raiz) {
  try {
    if (!hayRepo(raiz) || abrir(raiz).git(['check-ignore', '-q', '--', LOCAL], [0, 1])[0] === 0) return null;
    return `git does not ignore ${path.join(raiz, LOCAL)}: git stash -u or git clean can remove the guard. Install again to fix it.`;
  } catch { return null; }
}

// -> {anadido, aviso}: el exclude donde se añadió la línea, o por qué no se pudo. Nunca lanza: no impide instalar.
function ignorar(raiz) {
  const mal = (porQue) => ({
    anadido: null,
    aviso: `git does not ignore ${LOCAL}, or it could not be checked (${porQue}). git stash -u or git clean can remove the guard, and if you commit the file, anyone who clones the project will be blocked. Make git ignore it.`,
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
    if (ignorado() && (!pasajero || tieneBloque(repo))) return hecho(null);
    if (repo.git(['ls-files', '--', LOCAL])[1]) return mal('it is already in the repository: take it out with git rm --cached');
    const antes = c.leerBytes(repo.exclude) ?? Buffer.alloc(0);
    const salto = antes.length && antes.at(-1) !== 10 ? '\n' : '';
    c.escribir(repo.exclude, Buffer.concat([antes, Buffer.from(salto), repo.bloques[0]]));
    if (ignorado()) return hecho(repo.exclude);
    quitarBloque(repo);
    return mal('a .gitignore in the project says otherwise');
  } catch (e) {
    return mal(e.message);
  }
}

// Quita la línea que puso ignorar(), salvo que la use otro worktree. usaTorbyn(archivo) -> bool. Devuelve un aviso o null.
function dejarDeIgnorar(raiz, usaTorbyn) {
  try {
    if (!hayRepo(raiz)) return null;
    const repo = abrir(raiz);
    if (!tieneBloque(repo)) return null;
    const arboles = repo.git(['worktree', 'list', '--porcelain'])[1].split(/\r?\n/).filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
    if (!arboles.some((a) => usaTorbyn(path.join(a, repo.prefijo, LOCAL)))) quitarBloque(repo);
    return null;
  } catch (e) {
    return `Could not check git info\\exclude (${e.message}). If Torbyn added a line there, you can delete it.`;
  }
}

module.exports = { ignorar, dejarDeIgnorar, sinIgnorar };
