'use strict';
// Comprueba que el control siga puesto.
const fs = require('node:fs');
const path = require('node:path');
const c = require('./comun');
const { rutasAjustes, idsDeHooks, DENEGAR } = require('./instalar');
const { sinIgnorar } = require('./git');
const { sha256, visible, huellaAjustes } = require('../estado/texto');
const llave = require('../estado/llave');

function mirarAjustes(proyecto, datos) {
  const problemas = [];
  const rutas = rutasAjustes(proyecto.raiz, proyecto.usuario);
  for (const f of Object.values(rutas)) {
    try {
      const bytes = c.leerBytes(f);
      const ajustes = bytes ? JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) : {};
      const ids = [...idsDeHooks(ajustes, datos)];
      if (f !== rutas.local && ids.length) {
        problemas.push(`${f} has Torbyn hooks, which belong only in settings.local.json. ${f === rutas.proyecto ? 'Install again to remove them from there.' : 'Remove them by hand.'}`);
      } else if (ids.some((id) => id !== proyecto.id)) {
        problemas.push(`${f} has a hook from another Torbyn project (was the folder copied or renamed?). Install again to remove it.`);
      }
      if (f === rutas.local && bytes && proyecto.instaladoAjustes && !ajustes.permissions?.deny?.includes?.(DENEGAR)) {
        problemas.push(`The Torbyn line is missing from permissions.deny in ${f}. Install again to restore it.`);
      }
      if (huellaAjustes(bytes) === (proyecto.bloqueAjustes?.[path.resolve(f).toLowerCase()] ?? huellaAjustes(null))) continue;
      problemas.push(ajustes.disableAllHooks
        ? `${f} turns off all hooks (disableAllHooks): Torbyn sees nothing. Remove it.`
        : `The hooks or environment changed in ${f}. If it was you, install again to accept it; if not, review it.`);
    } catch (e) {
      if (c.PASAJEROS.includes(e.code)) throw e;
      problemas.push(`Cannot read ${f}.`);
    }
  }
  return problemas;
}

function mirarArchivos(dir, proyecto) {
  const problemas = [];
  const huellas = c.esObjeto(proyecto.huellas) ? proyecto.huellas : {};
  const reglas = path.join(dir, 'reglas.json');
  for (const [f, esperada] of Object.entries({ ...huellas, [reglas]: proyecto.reglasHuella })) {
    const actual = c.leerBytes(f);
    if (actual && sha256(actual) === esperada) continue;
    problemas.push(f === reglas
      ? `The rules were changed outside Torbyn. Review them and run: torbyn rules "${proyecto.raiz}" accept`
      : `${actual ? 'Changed' : 'Missing'}: ${f}. Install again to restore it.`);
  }
  if (!fs.existsSync(proyecto.node)) problemas.push(`${proyecto.node} (node.exe) does not exist: the hook cannot start. Install again.`);
  // Un archivo de más en bin\ podría cargarse como parte del hook.
  for (const f of c.archivosBajo(path.join(c.datosDe(dir), 'bin'))) {
    if (!f.endsWith('.tmp') && !huellas[f]) problemas.push(`Unexpected file: ${f}. Install again to remove it.`);
  }
  return problemas;
}

// versionClaude: undefined = no se mira; null = no se pudo saber.
// probar(dir, raiz) -> null | motivo: la autoprueba. `ok` dice que el hook está puesto y responde, no que Claude Code
// lo llame.
function revisar(dirPedido, { versionClaude, probar = c.autoprueba, git = sinIgnorar, gestionados } = {}) {
  const dir = c.realODada(dirPedido);
  let problemas;
  try {
    const { proyecto, intacto } = c.leerProyecto(dir);
    if (!proyecto || typeof proyecto.raiz !== 'string' || typeof proyecto.usuario !== 'string') {
      problemas = ['proyecto.json is missing or damaged. Install again: torbyn install <folder>'];
    } else if (intacto && !fs.existsSync(proyecto.raiz)) {
      problemas = [`The folder ${proyecto.raiz} no longer exists. If you renamed or moved it, install in the new one, and remove this one with: torbyn uninstall "${proyecto.raiz}"`];
    } else {
      problemas = [
        ...(llave.leer(c.datosDe(dir)) ? [] : [`${llave.archivo(c.datosDe(dir))} is missing or damaged: without your key everything is denied. See "If you forget the passphrase" in the README.`]),
        ...(intacto ? [] : ['proyecto.json was changed outside Torbyn, or does not carry your signature. Install again to rebuild it: torbyn install <folder>']),
        ...mirarArchivos(dir, proyecto),
        ...mirarAjustes(proyecto, c.datosDe(dir)),
      ];
      const apagado = c.apagadoPorGestionados(gestionados);
      if (apagado) problemas.push(apagado);
      if (versionClaude === null) problemas.push('Could not tell the Claude Code version.');
      else if (versionClaude !== undefined && !c.versionValida(versionClaude)) {
        problemas.push(`Claude Code ${versionClaude} is too old: ${c.VERSION_MINIMA} or later is needed.`);
      }
      // Con archivos alterados no se ejecuta nada de ellos.
      if (!problemas.length) {
        const fallo = probar(dir, proyecto.raiz);
        if (fallo) problemas.push(`The guard does not answer the self-test: ${fallo}`);
        const suelto = git(proyecto.raiz);
        if (suelto) problemas.push(suelto);
      }
    }
  } catch (e) {
    problemas = [`Could not check the guard: ${e.message}`];
  }
  return { ok: !problemas.length, problemas: problemas.map(visible) };
}

module.exports = { revisar };
