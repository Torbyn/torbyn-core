'use strict';
// Línea de órdenes. Lo que abre la mano (aprobar, aceptar reglas, desinstalar) pide la frase secreta.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const c = require('../instalar/comun');
const { instalar, desinstalar, aceptarReglas } = require('../instalar/instalar');
const { ajustesDe } = require('../instalar/sin-conectar');
const { revisar } = require('../instalar/revisar');
const { cargarReglas } = require('../nucleo');
const { leer } = require('../estado/registro');
const { visible } = require('../estado/texto');
const llave = require('../estado/llave');
const d = require('./decisiones');
const { pedirFrase } = require('./frase');

const AYUDA = `Usage:
  torbyn install <folder>          protects a project from that moment
  torbyn pending                   what is waiting for your decision, with its code
  torbyn approve <code>            lets that action through once
  torbyn deny <code>               rejects it for that session
  torbyn status                    what is installed, whether the hook responds, and what asks most
  torbyn log [folder]              the latest recorded decisions
  torbyn rules <folder> accept     accepts the rules you have edited
  torbyn uninstall <folder>        removes it from a project

Español: instalar, pendientes, aprobar, negar, estado, registro, reglas <carpeta> aceptar, desinstalar`;

const EN_INGLES = {
  install: 'instalar', uninstall: 'desinstalar', pending: 'pendientes', approve: 'aprobar', deny: 'negar', status: 'estado', log: 'registro', rules: 'reglas',
};
const EXTRA_EN_INGLES = { accept: 'aceptar' };
const FORMA = { instalar: [2], desinstalar: [2], pendientes: [1], aprobar: [2], negar: [2], estado: [1], registro: [1, 2], reglas: [3] };
const MAX_REGISTRO = 30;

function dirInstalado(datos, carpeta) {
  const raiz = c.realODada(carpeta);
  const dir = c.listarProyectos(datos).find((x) => path.basename(x) === c.idDe(raiz));
  if (!dir) throw c.fallo('no-instalado', `Torbyn is not installed in ${raiz}.`);
  return dir;
}

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('en-GB') : 'none');

function tabla(titulo, cuentas, decir) {
  const filas = Object.entries(cuentas).sort(([, a], [, b]) => b.pedir + b.bloquear - a.pedir - a.bloquear).slice(0, 10);
  if (!filas.length) return;
  decir(`  ${titulo}`);
  for (const [clave, n] of filas) decir(`    ${visible(clave).slice(0, 40).padEnd(40)} allow ${n.permitir}, ask ${n.pedir}, block ${n.bloquear}`);
}

function estado(datos, versionClaude, decir) {
  const dirs = c.listarProyectos(datos);
  if (!dirs.length) decir('Torbyn is not installed in any project. Start with: torbyn install <folder>');
  let todoBien = true;
  const l = llave.leer(datos);
  if (l) decir(`Your key: ${llave.huella(l.publica)} (if it is not the one you saw when installing, someone changed it)`);
  for (const dir of dirs) {
    const { proyecto } = c.leerProyecto(dir);
    const control = revisar(dir, { versionClaude });
    decir(`${visible(proyecto?.nombre ?? path.basename(dir))}  ${visible(proyecto?.raiz ?? '')}`);
    decir(`  Guard: ${control.ok ? 'The hook responds' : 'HAS PROBLEMS'}`);
    for (const p of control.problemas) decir(`    - ${p}`);
    const llamada = d.ultimaLlamada(dir, proyecto);
    decir(llamada ? `  Claude Code last called it: ${fecha(llamada)}` : '  Not confirmed: Claude Code has not called it since you installed it. Open it in exactly that folder: a subfolder or another copy is not protected.');
    decir(`  Waiting: ${d.pendientes(datos).filter((p) => p.dir === dir).length}. Last event: ${fecha(leer(dir, { limite: 1 })[0]?.hora)}`);
    const { porRegla, porPrograma } = d.cifras(dir);
    tabla('Decisions by rule:', porRegla, decir);
    tabla('Decisions by program:', porPrograma, decir);
    todoBien &&= control.ok;
  }
  return todoBien ? 0 : 1;
}

function verPendientes(datos, decir) {
  const hay = d.pendientes(datos);
  if (!hay.length) decir('Nothing is waiting for your decision.');
  for (const { nombre, s } of hay) {
    decir(`${d.corto(s.id)}  ${fecha(s.creada)}  ${visible(nombre)}`);
    decir(`  ${visible(s.herramienta)}: ${visible(s.resumen)}`);
  }
  if (hay.length) decir('To decide: torbyn approve <code>   or   torbyn deny <code>');
  return 0;
}

const HECHO = {
  sin_objecion: 'passed', solo_registrada: 'passed', /* de versiones anteriores */ pasada_con_aprobacion: 'passed, approved', en_cola: 'waiting',
  cola_llena: 'denied, queue full', bloqueada: 'BLOCKED', rechazada: 'denied by you',
};
const TIPO = { aprobacion: 'you approved it', rechazo: 'you denied it', ejecutada: 'finished', ajustes: 'settings change' };
function verRegistro(dirs, decir) {
  for (const dir of dirs) {
    decir(`${visible(c.leerProyecto(dir).proyecto?.nombre ?? path.basename(dir))}  (${path.join(dir, 'eventos')})`);
    for (const e of leer(dir, { limite: MAX_REGISTRO }).reverse()) {
      const que = e.tipo === 'decision' ? HECHO[e.decision?.aplicada] : TIPO[e.tipo];
      decir(`  ${fecha(e.hora)}  ${visible(que ?? e.tipo).padEnd(18)} ${visible(e.accion?.herramienta)}: ${visible(e.accion?.resumen)}${e.alarma ? `  ${visible(e.alarma)}` : ''}`);
    }
  }
  if (!dirs.length) decir('Torbyn is not installed in any project.');
  return 0;
}

const decirPermisos = (r, decir) => decir(
  `Allowed without asking: ${r.reglas.filter((g) => g.decision === 'permitir').map((g) => visible(g.id)).join(', ') || 'nothing'}.`);

// opciones: solo para pruebas. -> promesa con el código de salida.
async function principal(argv, opciones = {}) {
  const decir = opciones.escribir ?? console.log;
  const preguntar = opciones.pedirFrase ?? pedirFrase;
  // `\"` al final de una ruta (lo que deja el tabulador de PowerShell) llega como una comilla pegada a lo siguiente.
  argv = argv.flatMap((a, i) => {
    const m = i === 1 && /^([^"]+)"(?: +(\S+))?$/.exec(a);
    return m ? [m[1], m[2]].filter(Boolean) : [a];
  });
  const [pedida, carpeta, extraPedido] = argv;
  const orden = Object.hasOwn(EN_INGLES, pedida ?? '') ? EN_INGLES[pedida] : pedida;
  const extra = Object.hasOwn(EXTRA_EN_INGLES, extraPedido ?? '') ? EXTRA_EN_INGLES[extraPedido] : extraPedido;
  if (!Object.hasOwn(FORMA, orden ?? '') || !FORMA[orden].includes(argv.length) || (orden === 'reglas' && extra !== 'aceptar')) {
    decir(AYUDA);
    return 1;
  }
  const usuario = opciones.usuario ?? os.homedir();
  const datos = c.realODada(opciones.datos ?? path.join(usuario, 'AppData', 'Local', 'TorbynCore'));
  const claude = opciones.claude !== undefined ? opciones.claude : c.buscarClaude();
  const version = () => (opciones.versionClaude !== undefined ? opciones.versionClaude : c.versionDe(claude));
  const abrirLlave = async () => llave.abrir(datos, await preguntar('Your Torbyn passphrase: '));

  try {
    if (orden === 'estado') return estado(datos, version(), decir);
    if (orden === 'pendientes') return verPendientes(datos, decir);
    if (orden === 'registro') return verRegistro(carpeta ? [dirInstalado(datos, carpeta)] : c.listarProyectos(datos), decir);

    if (orden === 'aprobar') {
      const p = d.buscar(datos, carpeta);
      for (const l of d.ficha(p)) decir(l);
      decir('If this is what you want, type your passphrase. To cancel, press Ctrl+C.');
      const r = d.aprobar(p.dir, p.s.id, await abrirLlave());
      if (r.ok) {
        decir('Approved: valid once, for the same action and session, for 30 minutes. It does not run by itself: tell the agent to repeat it.');
        return 0;
      }
      decir('NOT approved: its files changed while you were deciding. It is waiting again as it is now.');
      if (r.cambio) decir(`Review it again: torbyn approve ${d.corto(r.cambio.id)}`);
      return 1;
    }
    if (orden === 'negar') {
      const p = d.buscar(datos, carpeta);
      d.negar(p.dir, p.s.id);
      decir(`Denied: ${visible(p.s.herramienta)}: ${visible(p.s.resumen)}. It cannot be repeated in that session.`);
      return 0;
    }

    if (orden === 'instalar') {
      let firmante;
      if (llave.leer(datos)) firmante = await abrirLlave();
      else {
        if (fs.existsSync(llave.archivo(datos))) throw c.fallo('alterado', `${llave.archivo(datos)} is damaged. See "If you forget the passphrase" in the README.`);
        decir('First time: choose a passphrase. You will need it to approve, change the rules and uninstall.');
        decir(`At least ${llave.MINIMO_FRASE} characters; several random words are best. Do not tell the agent or save it in a file. It cannot be recovered.`);
        const frase = await preguntar('New passphrase: ');
        if (frase !== await preguntar('Repeat it: ')) throw c.fallo('frase', 'They do not match. Nothing was installed.');
        firmante = llave.crear(datos, frase);
      }
      const { dir, reglasSinComprobar, git, aviso } = instalar(carpeta, {
        datos, usuario, firmante, node: opciones.node ?? process.execPath, claude, versionClaude: version(),
      });
      const reglas = cargarReglas(path.join(dir, 'reglas.json'));
      decir(`Installed in ${c.realODada(carpeta)}. The hook responds.`);
      decir(`Your key: ${firmante.huella}. Write it down: torbyn status must always show the same one.`);
      decir('Protecting now: whatever your rules do not allow waits for your answer. To answer: torbyn pending, then torbyn approve <code> or torbyn deny <code>.');
      decir(`Rules: ${path.join(dir, 'reglas.json')}`);
      if (reglasSinComprobar) {
        decir('Warning: proyecto.json did not carry your signature and was rebuilt. The rules are the ones that were there: review them.');
        decirPermisos(reglas, decir);
      }
      if (git.anadido) decir(`So that git does not remove or commit .claude\\settings.local.json: added to ${git.anadido} (removed when you uninstall).`);
      if (git.aviso) decir(`Warning: ${visible(git.aviso)}`);
      decir(`From now on, use the protected copy: ${path.join(datos, 'bin', 'bin', 'torbyn.cmd')}`);
      decir('');
      decir('IMPORTANT: it only protects Claude Code opened in exactly this folder:');
      decir(`  ${visible(c.realODada(carpeta))}`);
      decir('Opened in any other folder, a subfolder or another copy of the project (a worktree), Claude Code works WITHOUT Torbyn. Install it there too.');
      decir(aviso ? `Warning: nothing will tell you when that happens. ${visible(aviso)}`
        : `Claude Code will tell you when it opens in a folder without Torbyn, and will not block anything there. Added to ${ajustesDe(usuario)}; removed when you uninstall the last project.`);
      decir('Close and reopen the Claude Code sessions of this project.');
      decir('Not confirmed yet: do not count on it until torbyn status shows when Claude Code last called it.');
      return 0;
    }
    if (orden === 'desinstalar') {
      // Sin llave no hay nada con lo que comprobar la frase, pero los hooks que queden lo bloquean todo: se dejan quitar.
      if (fs.existsSync(llave.archivo(datos))) await abrirLlave();
      const { dir, compartido, avisoGit, quedan, aviso } = desinstalar(carpeta, { datos, usuario });
      if (!fs.existsSync(carpeta)) decir('That folder does not exist. If you renamed or copied it, uninstall from the new one too: its settings still call Torbyn.');
      decir(`${quedan.length ? 'Only partly removed' : 'Removed'} from ${c.realODada(carpeta)}.${fs.existsSync(dir) ? ` The events and rules are still in ${dir}.` : ''}`);
      if (compartido) decir(`There were also Torbyn hooks in ${compartido}: removed. If that file is in git, commit the change.`);
      for (const f of quedan) decir(`Warning: ${visible(f)} still calls Torbyn, and Torbyn has not touched it. Remove the hooks with \\proyectos\\…\\hook.cmd from it by hand; otherwise it will block the sessions that use it.`);
      if (avisoGit) decir(visible(avisoGit));
      if (aviso) decir(`Warning: the notice for folders without Torbyn is still there. It blocks nothing. ${visible(aviso)}`);
      decir('Close and reopen the Claude Code sessions of this project: any still open will be blocked.');
      return 0;
    }
    const dir = dirInstalado(datos, carpeta);
    // Se enseña lo que se acepta antes de pedir la frase.
    const r = cargarReglas(path.join(dir, 'reglas.json'));
    decir(`You are about to accept ${path.join(dir, 'reglas.json')}: ${r.reglas.length} rules, everything else: ${r.porDefecto === 'pedir' ? 'ask' : 'block'}.`);
    decirPermisos(r, decir);
    aceptarReglas(dir, await abrirLlave(), r.huella);
    decir('Rules accepted.');
    return 0;
  } catch (e) {
    decir(`Could not do it: ${visible(e.message)}`);
    return 1;
  }
}

module.exports = { principal };

if (require.main === module) principal(process.argv.slice(2)).then((n) => { process.exitCode = n; });
