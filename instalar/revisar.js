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
        problemas.push(`${f} tiene hooks de Torbyn, que solo van en settings.local.json. ${f === rutas.proyecto ? 'Vuelve a instalar para quitarlos de ahí.' : 'Quítalos a mano.'}`);
      } else if (ids.some((id) => id !== proyecto.id)) {
        problemas.push(`${f} tiene un hook de otro proyecto de Torbyn (¿carpeta copiada o renombrada?). Vuelve a instalar para quitarlo.`);
      }
      if (f === rutas.local && bytes && proyecto.instaladoAjustes && !ajustes.permissions?.deny?.includes?.(DENEGAR)) {
        problemas.push(`Falta la línea de Torbyn en permissions.deny de ${f}. Vuelve a instalar para reponerla.`);
      }
      if (huellaAjustes(bytes) === (proyecto.bloqueAjustes?.[path.resolve(f).toLowerCase()] ?? huellaAjustes(null))) continue;
      problemas.push(ajustes.disableAllHooks
        ? `${f} desactiva todos los hooks (disableAllHooks): Torbyn no ve nada. Quítalo.`
        : `Cambiaron los hooks o el entorno en ${f}. Si fuiste tú, vuelve a instalar para aceptarlo; si no, revísalo.`);
    } catch (e) {
      if (c.PASAJEROS.includes(e.code)) throw e;
      problemas.push(`No se puede leer ${f}.`);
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
      ? `Las reglas cambiaron fuera de Torbyn. Revísalas y ejecuta: torbyn reglas "${proyecto.raiz}" aceptar`
      : `${actual ? 'Cambió' : 'Falta'} ${f}. Vuelve a instalar para reponerlo.`);
  }
  if (!fs.existsSync(proyecto.node)) problemas.push(`No existe ${proyecto.node} (node.exe): el hook no puede arrancar. Vuelve a instalar.`);
  // Un archivo de más en bin\ podría cargarse como parte del hook.
  for (const f of c.archivosBajo(path.join(c.datosDe(dir), 'bin'))) {
    if (!f.endsWith('.tmp') && !huellas[f]) problemas.push(`Sobra ${f}. Vuelve a instalar para quitarlo.`);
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
      problemas = ['proyecto.json falta o está dañado. Vuelve a instalar: torbyn instalar <carpeta>'];
    } else if (intacto && !fs.existsSync(proyecto.raiz)) {
      problemas = [`La carpeta ${proyecto.raiz} ya no existe. Si la renombraste o moviste, instala en la nueva; y quita esta con: torbyn desinstalar "${proyecto.raiz}"`];
    } else {
      problemas = [
        ...(llave.leer(c.datosDe(dir)) ? [] : [`Falta ${llave.archivo(c.datosDe(dir))} o está dañado: sin tu llave se niega todo. Mira «Si olvidas la frase» en el README.`]),
        ...(intacto ? [] : ['proyecto.json cambió fuera de Torbyn, o no lleva tu firma. Vuelve a instalar para rehacerlo: torbyn instalar <carpeta>']),
        ...mirarArchivos(dir, proyecto),
        ...mirarAjustes(proyecto, c.datosDe(dir)),
      ];
      const apagado = c.apagadoPorGestionados(gestionados);
      if (apagado) problemas.push(apagado);
      if (versionClaude === null) problemas.push('No se pudo saber la versión de Claude Code.');
      else if (versionClaude !== undefined && !c.versionValida(versionClaude)) {
        problemas.push(`Claude Code ${versionClaude} es demasiado antiguo: hace falta ${c.VERSION_MINIMA} o posterior.`);
      }
      // Con archivos alterados no se ejecuta nada de ellos.
      if (!problemas.length) {
        const fallo = probar(dir, proyecto.raiz);
        if (fallo) problemas.push(`El control no responde a la autoprueba: ${fallo}`);
        const suelto = git(proyecto.raiz);
        if (suelto) problemas.push(suelto);
      }
    }
  } catch (e) {
    problemas = [`No se pudo comprobar el control: ${e.message}`];
  }
  return { ok: !problemas.length, problemas: problemas.map(visible) };
}

module.exports = { revisar };
