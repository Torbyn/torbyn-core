'use strict';
// Pone y quita Torbyn en un proyecto. `firmante` sale de abrir la llave con la frase secreta.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const c = require('./comun');
const { sha256, canonico, huellaAjustes } = require('../estado/texto');
const { cargarReglas } = require('../nucleo');
const { limpiar } = require('../nucleo/reglas');
const { dentro } = require('../nucleo/rutas');
const { generarCmd, rutaValida } = require('../hook/envoltorio');
const { ignorar, dejarDeIgnorar } = require('./git');
const { ponerAviso, quitarAviso } = require('./sin-conectar');

const CODIGO = path.join(__dirname, '..');
const DENEGAR = 'Edit(/.claude/settings*.json)';
const EVENTOS = ['PreToolUse', 'PreSkillShellCommand', 'ConfigChange', 'PostToolUse', 'PostToolUseFailure'];

const rutasAjustes = (raiz, usuario) => ({
  proyecto: path.join(raiz, '.claude', 'settings.json'),
  local: path.join(raiz, '.claude', 'settings.local.json'),
  usuario: path.join(usuario, '.claude', 'settings.json'),
});

function entenderAjustes(bytes, f) {
  if (bytes === null) return {};
  let o = null;
  try { o = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); } catch { /* se trata abajo */ }
  if (!c.esObjeto(o)) throw c.fallo('ajustes', `Cannot understand ${f}: it is not a JSON object. Fix it and try again.`);
  return o;
}

// ---- Lo que Torbyn pone en settings.local.json ----

// Id del proyecto de Torbyn al que llama un hook, o null. Vale el de otro proyecto: los hooks viajan dentro de
// .claude cuando la carpeta se renombra o se copia.
function idDeHook(h, datos) {
  const base = `${path.join(datos, 'proyectos')}\\`.toLowerCase();
  for (const a of Array.isArray(h?.args) ? h.args : []) {
    if (typeof a !== 'string' || !a.toLowerCase().startsWith(base)) continue;
    const m = /^([0-9a-f]{16})\\hook\.cmd$/.exec(a.toLowerCase().slice(base.length));
    if (m) return m[1];
  }
  return null;
}

// Ids de todos los hooks de Torbyn que hay en unos ajustes.
function idsDeHooks(ajustes, datos) {
  const grupos = Object.values(c.esObjeto(ajustes.hooks) ? ajustes.hooks : {}).flat();
  return new Set(grupos.flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks : [])).map((h) => idDeHook(h, datos)).filter(Boolean));
}

// Un hueco que quedó vacío vuelve a lo que era: null, ausente, o vacío si ya lo estaba.
function vaciar(o, clave, antes) {
  if (antes === undefined) delete o[clave];
  else if (antes === null) o[clave] = null;
}

function poner(ajustes, hookCmd) {
  const o = structuredClone(ajustes);
  const P = { type: 'command', command: c.CMD, args: ['/d', '/c', hookCmd], timeout: 10 };
  const H = { ...P, onFailure: 'block' };
  o.hooks ??= {};
  if (!c.esObjeto(o.hooks)) throw c.fallo('ajustes', 'In settings.local.json, "hooks" is not an object. Fix it and try again.');
  for (const e of EVENTOS) {
    o.hooks[e] ??= [];
    if (!Array.isArray(o.hooks[e])) throw c.fallo('ajustes', `In settings.local.json, "hooks.${e}" is not a list. Fix it and try again.`);
    const grupo = { hooks: [e.startsWith('PostToolUse') ? P : H] };
    o.hooks[e].push(e.includes('ToolUse') ? { matcher: '*', ...grupo } : grupo);
  }
  o.permissions ??= {};
  if (!c.esObjeto(o.permissions)) throw c.fallo('ajustes', 'In settings.local.json, "permissions" is not an object. Fix it and try again.');
  o.permissions.deny ??= [];
  if (!Array.isArray(o.permissions.deny)) throw c.fallo('ajustes', 'In settings.local.json, "permissions.deny" is not a list. Fix it and try again.');
  if (!o.permissions.deny.includes(DENEGAR)) o.permissions.deny.push(DENEGAR);
  return o;
}

// Quita solo lo nuestro. `original` (los ajustes de antes) dice qué huecos y qué denegación ya estaban.
function quitar(ajustes, original, datos) {
  const esNuestro = (h) => idDeHook(h, datos) !== null;
  const o = structuredClone(ajustes);
  if (c.esObjeto(o.hooks)) {
    for (const e of Object.keys(o.hooks)) {
      if (!Array.isArray(o.hooks[e])) continue;
      o.hooks[e] = o.hooks[e].flatMap((g) => {
        if (!Array.isArray(g?.hooks) || !g.hooks.some(esNuestro)) return [g];
        const ajenos = g.hooks.filter((h) => !esNuestro(h));
        return ajenos.length ? [{ ...g, hooks: ajenos }] : [];
      });
      if (!o.hooks[e].length) vaciar(o.hooks, e, original.hooks?.[e]);
    }
    if (!Object.keys(o.hooks).length) vaciar(o, 'hooks', original.hooks);
  }
  const p = o.permissions;
  if (Array.isArray(p?.deny)) {
    if (!original.permissions?.deny?.includes(DENEGAR)) p.deny = p.deny.filter((x) => x !== DENEGAR);
    if (!p.deny.length) vaciar(p, 'deny', original.permissions?.deny);
    if (!Object.keys(p).length) vaciar(o, 'permissions', original.permissions);
  }
  return o;
}

// Los ajustes de antes de Torbyn cuando ya traen hooks suyos: los que guardó el proyecto del que vienen o, si no se
// puede saber, los actuales sin lo nuestro. Devuelve bytes o null (no había archivo).
function originalHeredado(ajustes, datos) {
  for (const id of idsDeHooks(ajustes, datos)) {
    const { proyecto, intacto } = c.leerProyecto(c.dirDe(datos, id));
    if (intacto) return proyecto.originalAjustes === null ? null : Buffer.from(proyecto.originalAjustes, 'base64');
  }
  const limpios = quitar(ajustes, {}, datos);
  return Object.keys(limpios).length ? Buffer.from(`${JSON.stringify(limpios, null, 2)}\n`) : null;
}

// Los hooks de Torbyn solo van en settings.local.json. Si alguien los movió o copió a settings.json: ese archivo sin
// ellos (texto). null si no hay ninguno. Uno que no se entiende no cuenta: Claude Code tampoco lo usa.
function compartidoLimpio(f, bytes, datos) {
  let ajustes;
  try { ajustes = entenderAjustes(bytes, f); } catch { return null; }
  if (!idsDeHooks(ajustes, datos).size) return null;
  if (fs.lstatSync(f).isSymbolicLink()) throw c.fallo('carpeta', `${f} is a link and has Torbyn hooks. Remove them by hand: Torbyn does not write through links.`);
  return `${JSON.stringify(quitar(ajustes, {}, datos), null, 2)}\n`;
}

// ---- Código en <datos>\bin ----

// Deja bin\ igual que este código. Devuelve {ruta: sha256}.
function copiarBin(datos) {
  const huellas = {};
  // package.json va también: sin él, uno de más arriba con "type": "module" impediría arrancar al hook.
  for (const f of [path.join(CODIGO, 'package.json'), ...c.PARTES_BIN.flatMap((parte) => c.archivosBajo(path.join(CODIGO, parte)))]) {
    const destino = path.join(datos, 'bin', path.relative(CODIGO, f));
    const bytes = fs.readFileSync(f);
    huellas[destino] = sha256(bytes);
    const actual = c.leerBytes(destino);
    if (!actual || !actual.equals(bytes)) c.escribir(destino, bytes);
  }
  for (const f of c.archivosBajo(path.join(datos, 'bin'))) if (!huellas[f]) fs.rmSync(f, { force: true });
  return huellas;
}

// Los demás proyectos comparten bin\. Uno alterado se queda como está: no se da por bueno de paso.
function actualizarHuellas(datos, huellasBin, firmante) {
  const bin = path.join(datos, 'bin');
  for (const dir of c.listarProyectos(datos)) {
    const { proyecto, intacto } = c.leerProyecto(dir);
    if (!intacto || !proyecto) continue;
    const propias = Object.entries(proyecto.huellas ?? {}).filter(([f]) => !dentro(f, bin));
    const huellas = { ...huellasBin, ...Object.fromEntries(propias) };
    if (canonico(huellas) !== canonico(proyecto.huellas)) c.guardarProyecto(dir, { ...proyecto, huellas }, firmante);
  }
}

// ---- Instalar ----

// -> {id, dir, reglasSinComprobar, git, aviso}. reglasSinComprobar: proyecto.json estaba alterado y las reglas son las que
// había. git: lo que devuelve ignorar(). aviso: null, o por qué no se pudo poner el de las carpetas sin Torbyn.
function instalar(raizPedida, opciones) {
  const { datos: datosPedidos, usuario: usuarioPedido, node, versionClaude, gestionados, versionNode = process.versions.node } = opciones;
  if (!opciones.firmante) throw c.fallo('sin-firma', 'Your passphrase is needed.');
  if (!(parseInt(versionNode, 10) >= c.NODE_MINIMO)) throw c.fallo('version', `Node ${versionNode} is too old: ${c.NODE_MINIMO} or later is needed.`);
  if (!c.versionValida(versionClaude)) {
    throw c.fallo('version', versionClaude
      ? `Claude Code ${versionClaude} is too old: ${c.VERSION_MINIMA} or later is needed.`
      : `Could not find Claude Code in PATH: ${c.VERSION_MINIMA} or later is needed.`);
  }
  for (const p of [datosPedidos, node]) {
    if (!rutaValida(p) || !path.isAbsolute(p)) throw c.fallo('ruta', `Torbyn cannot work from this path: ${p}. It has characters that cmd.exe interprets.`);
  }
  if (!fs.existsSync(node)) throw c.fallo('ruta', `${node} does not exist.`);
  let raiz;
  try { raiz = fs.realpathSync.native(raizPedida); } catch { throw c.fallo('carpeta', `The folder ${raizPedida} does not exist.`); }
  if (!fs.statSync(raiz).isDirectory()) throw c.fallo('carpeta', `${raiz} is not a folder.`);
  const usuario = c.realODada(usuarioPedido);
  if (dentro(usuario, raiz)) throw c.fallo('carpeta', 'That folder contains your user folder. Install in a project folder.');

  const apagado = c.apagadoPorGestionados(gestionados);
  if (apagado) throw c.fallo('hooks-desactivados', apagado);
  const f = rutasAjustes(raiz, usuario);
  const real = c.realODada(path.dirname(f.local));
  if (fs.existsSync(path.dirname(f.local)) && !dentro(real, raiz)) throw c.fallo('carpeta', `The .claude folder of the project leads to ${real}. Torbyn does not write outside the project.`);
  if (fs.lstatSync(f.local, { throwIfNoEntry: false })?.isSymbolicLink()) throw c.fallo('carpeta', `${f.local} is a link. Torbyn does not write through links.`);

  if (dentro(raiz, c.realODada(datosPedidos))) throw c.fallo('carpeta', 'That is the Torbyn data folder.');
  fs.mkdirSync(datosPedidos, { recursive: true });
  const datos = fs.realpathSync.native(datosPedidos);
  if (!rutaValida(datos)) throw c.fallo('ruta', `Torbyn cannot work from this path: ${datos}.`);
  return c.conCandado(datos, () => {
    let reglasSinComprobar = false;
    for (let intento = 0; intento < 3; intento++) {
      const r = intentar({ ...opciones, raiz, usuario, datos, f });
      reglasSinComprobar ||= r.reglasSinComprobar;
      if (r.hecho) return { id: r.id, dir: r.dir, reglasSinComprobar, git: ignorar(raiz), aviso: ponerAviso({ datos, usuario, node, firmante: opciones.firmante }) };
    }
    throw c.fallo('ocupado', 'The Claude Code settings keep changing during the install. Close its sessions in this project and try again.');
  });
}

// Una pasada completa. hecho = false si alguien cambió los ajustes entre medias: no se ha escrito en ellos.
function intentar({ raiz, usuario, datos, f, node, firmante, claude = null }) {
  const leer = () => Object.fromEntries(Object.entries(f).map(([k, ruta]) => [k, c.leerBytes(ruta)]));
  const bytes = leer();
  const ajustes = Object.fromEntries(Object.entries(f).map(([k, ruta]) => [k, entenderAjustes(bytes[k], ruta)]));
  for (const k of Object.keys(f)) {
    if (ajustes[k].disableAllHooks) throw c.fallo('hooks-desactivados', `${f[k]} has "disableAllHooks". Remove it: with it, Torbyn would see nothing.`);
  }
  const id = c.idDe(raiz);
  const dir = c.dirDe(datos, id);
  const fReglas = path.join(dir, 'reglas.json');
  const hookCmd = path.join(dir, 'hook.cmd');

  const previo = c.leerProyecto(dir);
  const reinstala = fs.existsSync(path.join(dir, 'proyecto.json'));
  const reglasPrevias = c.leerBytes(fReglas);
  if (previo.intacto && reglasPrevias && sha256(reglasPrevias) !== previo.proyecto.reglasHuella) {
    throw c.fallo('alterado', `The rules were changed outside Torbyn. Review ${fReglas} and run: torbyn rules "${raiz}" accept`);
  }
  // Un proyecto.json alterado se rehace entero: de él no se aprovecha nada.
  const reglasSinComprobar = reinstala && !previo.intacto && reglasPrevias !== null;
  let originalAjustes;
  if (previo.intacto) originalAjustes = previo.proyecto.originalAjustes;
  else {
    const antes = idsDeHooks(ajustes.local, datos).size ? originalHeredado(ajustes.local, datos) : bytes.local;
    originalAjustes = antes?.toString('base64') ?? null;
  }
  const original = entenderAjustes(originalAjustes === null ? null : Buffer.from(originalAjustes, 'base64'), f.local);
  // Quitar y volver a poner: así reinstalar no duplica.
  const nuevos = poner(quitar(ajustes.local, original, datos), hookCmd);
  const bytesNuevos = canonico(nuevos) === canonico(ajustes.local) ? bytes.local : Buffer.from(`${JSON.stringify(nuevos, null, 2)}\n`);

  const compartido = compartidoLimpio(f.proyecto, bytes.proyecto, datos);

  const clave = (ruta) => path.resolve(ruta).toLowerCase();
  try {
    for (const s of ['cola', 'resoluciones', 'rechazadas', 'usadas', 'eventos', 'copias']) fs.mkdirSync(path.join(dir, s), { recursive: true });
    if (!fs.existsSync(fReglas)) c.escribir(fReglas, fs.readFileSync(path.join(CODIGO, 'nucleo', 'defecto.json')));
    cargarReglas(fReglas); // lanza si no valen
    const cmd = generarCmd(dir, node);
    c.escribir(hookCmd, cmd);
    const huellasBin = copiarBin(datos);
    actualizarHuellas(datos, huellasBin, firmante);
    // Justo antes de firmar: entre una cosa y otra el hook lo niega todo.
    const deAntes = c.leerBytes(fReglas);
    const limpias = limpiar(deAntes);
    if (!limpias.equals(deAntes)) c.escribir(fReglas, limpias);
    const reglas = cargarReglas(fReglas);
    c.guardarProyecto(dir, {
      id, raiz, nombre: path.basename(raiz), usuario, instalado: new Date().toISOString(),
      node, cmd: c.CMD, claude,
      reglasHuella: reglas.huella,
      huellas: { ...huellasBin, [hookCmd]: sha256(cmd), [fReglas]: reglas.huella },
      bloqueAjustes: {
        [clave(f.proyecto)]: huellaAjustes(compartido ?? bytes.proyecto),
        [clave(f.local)]: huellaAjustes(bytesNuevos),
        [clave(f.usuario)]: huellaAjustes(bytes.usuario),
      },
      originalAjustes,
      instaladoAjustes: sha256(bytesNuevos),
    }, firmante);
    // Los ajustes van al final: si el hook no funciona, Claude Code no llega a depender de él.
    const problema = c.autoprueba(dir, raiz);
    if (problema) throw c.fallo('autoprueba', `The guard does not respond correctly and was not turned on: ${problema}`);
    // La autoprueba tarda: si entretanto alguien escribió en los ajustes, se vuelve a empezar con lo suyo.
    const ahora = leer();
    if (Object.keys(f).some((k) => !iguales(ahora[k], bytes[k]))) {
      if (!reinstala) retirar(datos, dir);
      return { hecho: false, reglasSinComprobar };
    }
    if (bytesNuevos !== bytes.local) c.escribir(f.local, bytesNuevos);
    if (compartido !== null) c.escribir(f.proyecto, compartido);
  } catch (e) {
    if (!reinstala) retirar(datos, dir);
    throw e;
  }
  return { hecho: true, id, dir, reglasSinComprobar };
}

const iguales = (a, b) => (a === null || b === null ? a === b : a.equals(b));

// Quita el proyecto de los datos. Conserva eventos, copias y reglas.
function retirar(datos, dir) {
  try {
    const indice = c.leerIndice(datos);
    if (path.basename(dir) in indice) {
      delete indice[path.basename(dir)];
      c.guardarIndice(datos, indice);
    }
  } catch (e) {
    if (e.codigo !== 'alterado') throw e; // índice dañado: no impide quitar lo demás
  }
  for (const n of ['proyecto.json', 'hook.cmd', 'avisos.json', 'cola', 'resoluciones', 'rechazadas', 'usadas']) {
    fs.rmSync(path.join(dir, n), { recursive: true, force: true });
  }
}

// Archivos de ajustes que siguen llamando a Torbyn. Mira el texto: así ve también lo que no se entiende o se reescribió.
function quedan(raiz, usuario, datos) {
  const base = `${path.join(datos, 'proyectos')}\\`.toLowerCase();
  return Object.values(rutasAjustes(raiz, usuario)).filter((f) => {
    let texto;
    try { texto = c.leerBytes(f)?.toString('utf8') ?? ''; } catch { return false; }
    const s = texto.toLowerCase().replace(/[\\/]+/g, '\\');
    return s.split(base).slice(1).some((x) => /^[0-9a-f]{16}\\hook\.cmd/.test(x));
  });
}

// -> {id, dir, compartido, avisoGit, quedan, aviso}. compartido: settings.json si también hubo que limpiarlo, o null.
// quedan: ajustes con hooks de Torbyn que hay que quitar a mano (de los de usuario solo se quita el aviso, con la última carpeta). aviso: null, o por qué no se pudo.
function desinstalar(raizPedida, { datos: datosPedidos, usuario = os.homedir() }) {
  const raiz = c.realODada(raizPedida);
  const datos = c.realODada(datosPedidos);
  // Aunque alguien haya borrado los datos, los hooks siguen en los ajustes y lo bloquean todo: hay que quitarlos.
  const restos = () => quedan(raiz, usuario, datos);
  try {
    const todo = () => ({ ...quitarDe(raiz, datos), aviso: quitarAviso({ datos, usuario }) });
    const r = fs.existsSync(datos) ? c.conCandado(datos, todo) : todo();
    return { ...r, quedan: restos() };
  } catch (e) {
    if (e.codigo === 'no-instalado') quitarAviso({ datos, usuario }); // si borraron los datos a mano, el aviso puede seguir
    if (e.codigo === 'no-instalado' && restos().length) e.message += ` But these still call Torbyn: ${restos().join(', ')}. Remove the hooks with \\proyectos\\…\\hook.cmd from them by hand.`;
    throw e;
  }
}

function quitarDe(raiz, datos) {
  const id = c.idDe(raiz);
  const dir = c.dirDe(datos, id);
  const fLocal = path.join(raiz, '.claude', 'settings.local.json');
  const { proyecto } = c.leerProyecto(dir);
  const bytes = c.leerBytes(fLocal);
  const actuales = entenderAjustes(bytes, fLocal);
  const fCompartido = path.join(raiz, '.claude', 'settings.json');
  const compartido = compartidoLimpio(fCompartido, c.leerBytes(fCompartido), datos);

  // Se mira por los hooks: la denegación sola podría ser de la persona.
  const conHooks = idsDeHooks(actuales, datos).size > 0;
  let enIndice = false;
  try { enIndice = id in c.leerIndice(datos); } catch { /* dañado */ }
  if (!conHooks && compartido === null && !enIndice && !fs.existsSync(path.join(dir, 'proyecto.json'))) {
    throw c.fallo('no-instalado', `Torbyn is not installed in ${raiz}.`);
  }

  // Un original ilegible (proyecto.json alterado) no impide quitar lo nuestro.
  let bytesOriginales = null;
  let original = {};
  if (typeof proyecto?.originalAjustes === 'string') {
    try {
      const b = Buffer.from(proyecto.originalAjustes, 'base64');
      original = entenderAjustes(b, fLocal);
      bytesOriginales = b;
    } catch { /* se limpia sin él */ }
  } else if (!proyecto && conHooks) {
    bytesOriginales = originalHeredado(actuales, datos);
    original = entenderAjustes(bytesOriginales, fLocal);
  }
  const limpios = quitar(actuales, original, datos);
  const teniaLoNuestro = canonico(limpios) !== canonico(actuales);
  if (teniaLoNuestro) {
    const vacio = !Object.keys(limpios).length;
    if (bytesOriginales && canonico(limpios) === canonico(original)) c.escribir(fLocal, bytesOriginales);
    else if (vacio && !bytesOriginales) {
      fs.rmSync(fLocal);
      try { fs.rmdirSync(path.dirname(fLocal)); } catch { /* tiene más cosas */ }
    } else c.escribir(fLocal, `${JSON.stringify(limpios, null, 2)}\n`);
  }
  if (compartido !== null) c.escribir(fCompartido, compartido);
  retirar(datos, dir);
  const avisoGit = dejarDeIgnorar(raiz, (f) => {
    try { return idsDeHooks(entenderAjustes(c.leerBytes(f), f), datos).size > 0; } catch { return true; } // ante la duda, se queda
  });
  return { id, dir, compartido: compartido === null ? null : fCompartido, avisoGit };
}

// ---- Reglas ----

// vista: huella de las reglas que se enseñaron a la persona; si ya son otras, no se aceptan.
const aceptarReglas = (dir, firmante, vista) => c.conCandado(c.datosDe(dir), () => darPorBuenas(dir, firmante, vista));

// Aquí solo se aceptan reglas. Un proyecto.json cambiado puede esconder cualquier cosa: se rehace instalando.
function exigirIntacto(intacto) {
  if (!intacto) throw c.fallo('alterado', 'proyecto.json was changed outside Torbyn, and that is not accepted. Install again: torbyn install <folder>');
}

function darPorBuenas(dir, firmante, vista) {
  const { proyecto, intacto } = c.leerProyecto(dir);
  exigirIntacto(intacto);
  const f = path.join(dir, 'reglas.json');
  const { huella } = cargarReglas(f);
  if (huella !== vista) throw c.fallo('alterado', 'The rules changed while you were accepting them. Look at them again.');
  c.guardarProyecto(dir, { ...proyecto, reglasHuella: huella, huellas: { ...proyecto.huellas, [f]: huella } }, firmante);
}

module.exports = { instalar, desinstalar, aceptarReglas, rutasAjustes, idsDeHooks, DENEGAR };
