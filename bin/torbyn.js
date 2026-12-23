'use strict';
// Línea de órdenes. Lo que abre la mano (aprobar, cambiar de modo, aceptar reglas, desinstalar) pide la frase secreta.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const c = require('../instalar/comun');
const { instalar, desinstalar, cambiarModo, aceptarReglas } = require('../instalar/instalar');
const { revisar } = require('../instalar/revisar');
const { cargarReglas } = require('../nucleo');
const { leer } = require('../estado/registro');
const { visible } = require('../estado/texto');
const llave = require('../estado/llave');
const d = require('./decisiones');
const { pedirFrase } = require('./frase');

const AYUDA = `Uso:
  torbyn instalar <carpeta>                  pone el control en un proyecto (empieza observando)
  torbyn modo <carpeta> controlar|observar   cambia el modo
  torbyn pendientes                          lo que espera tu decisión, con su código
  torbyn aprobar <código>                    deja pasar esa acción una vez
  torbyn negar <código>                      la rechaza para esa sesión
  torbyn estado                              qué hay instalado, si el hook responde y qué pregunta más
  torbyn registro [carpeta]                  las últimas decisiones anotadas
  torbyn reglas <carpeta> aceptar            da por buenas las reglas que has editado
  torbyn desinstalar <carpeta>               lo quita de un proyecto

English: install, mode <folder> enforce|observe, pending, approve, deny, status, log, rules <folder> accept, uninstall`;

const OBSERVANDO = 'OBSERVANDO: casi todo pasa y se anota. Solo niega lo que toca o parece tocar a Torbyn o a los ajustes de '
  + 'Claude Code, lo que tarda demasiado en revisarse y lo de más de 2 MB (menos escribir un archivo).';
const EN_INGLES = {
  install: 'instalar', uninstall: 'desinstalar', mode: 'modo', pending: 'pendientes', approve: 'aprobar', deny: 'negar', status: 'estado', log: 'registro', rules: 'reglas',
};
const EXTRA_EN_INGLES = { enforce: 'controlar', observe: 'observar', accept: 'aceptar' };
const FORMA = { instalar: [2], desinstalar: [2], modo: [3], pendientes: [1], aprobar: [2], negar: [2], estado: [1], registro: [1, 2], reglas: [3] };
const MAX_REGISTRO = 30;

function dirInstalado(datos, carpeta) {
  const raiz = c.realODada(carpeta);
  const dir = c.listarProyectos(datos).find((x) => path.basename(x) === c.idDe(raiz));
  if (!dir) throw c.fallo('no-instalado', `Torbyn no está instalado en ${raiz}.`);
  return dir;
}

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-ES') : 'ninguno');

function tabla(titulo, cuentas, decir) {
  const filas = Object.entries(cuentas).sort(([, a], [, b]) => b.pedir + b.bloquear - a.pedir - a.bloquear).slice(0, 10);
  if (!filas.length) return;
  decir(`  ${titulo}`);
  for (const [clave, n] of filas) decir(`    ${visible(clave).slice(0, 40).padEnd(40)} permitir ${n.permitir}, pedir ${n.pedir}, bloquear ${n.bloquear}`);
}

function estado(datos, versionClaude, decir) {
  const dirs = c.listarProyectos(datos);
  if (!dirs.length) decir('Torbyn no está instalado en ningún proyecto. Empieza con: torbyn instalar <carpeta>');
  let todoBien = true;
  const l = llave.leer(datos);
  if (l) decir(`Tu llave: ${llave.huella(l.publica)} (si no es la que viste al instalar, alguien la cambió)`);
  for (const dir of dirs) {
    const { proyecto } = c.leerProyecto(dir);
    const control = revisar(dir, { versionClaude });
    let modo = 'desconocido (reglas ilegibles)';
    try { modo = cargarReglas(path.join(dir, 'reglas.json')).modo; } catch { /* lo dice control */ }
    decir(`${visible(proyecto?.nombre ?? path.basename(dir))}  ${visible(proyecto?.raiz ?? '')}`);
    decir(`  Modo: ${modo === 'observar' ? OBSERVANDO : modo}`);
    decir(`  Control: ${control.ok ? 'El hook responde' : 'CON PROBLEMAS'}`);
    for (const p of control.problemas) decir(`    - ${p}`);
    const llamada = d.ultimaLlamada(dir, proyecto);
    decir(llamada ? `  Claude Code lo llamó por última vez: ${fecha(llamada)}` : '  Sin confirmar: Claude Code aún no lo ha llamado desde que lo instalaste.');
    decir(`  Pendientes: ${d.pendientes(datos).filter((p) => p.dir === dir).length}. Último evento: ${fecha(leer(dir, { limite: 1 })[0]?.hora)}`);
    const { porRegla, porPrograma } = d.cifras(dir);
    tabla('Decisiones por regla:', porRegla, decir);
    tabla('Decisiones por programa:', porPrograma, decir);
    todoBien &&= control.ok;
  }
  return todoBien ? 0 : 1;
}

function verPendientes(datos, decir) {
  const hay = d.pendientes(datos);
  if (!hay.length) decir('Nada espera tu decisión.');
  for (const { nombre, s } of hay) {
    decir(`${d.corto(s.id)}  ${fecha(s.creada)}  ${visible(nombre)}`);
    decir(`  ${visible(s.herramienta)}: ${visible(s.resumen)}`);
  }
  if (hay.length) decir('Para decidir: torbyn aprobar <código>   o   torbyn negar <código>');
  return 0;
}

const HECHO = {
  sin_objecion: 'pasó', solo_registrada: 'pasó (observando)', pasada_con_aprobacion: 'pasó, aprobada', en_cola: 'en espera',
  cola_llena: 'negada, cola llena', bloqueada: 'BLOQUEADA', rechazada: 'negada por ti',
};
const TIPO = { aprobacion: 'la aprobaste', rechazo: 'la negaste', ejecutada: 'terminó', ajustes: 'cambio de ajustes' };
function verRegistro(dirs, decir) {
  for (const dir of dirs) {
    decir(`${visible(c.leerProyecto(dir).proyecto?.nombre ?? path.basename(dir))}  (${path.join(dir, 'eventos')})`);
    for (const e of leer(dir, { limite: MAX_REGISTRO }).reverse()) {
      const que = e.tipo === 'decision' ? HECHO[e.decision?.aplicada] : TIPO[e.tipo];
      decir(`  ${fecha(e.hora)}  ${visible(que ?? e.tipo).padEnd(18)} ${visible(e.accion?.herramienta)}: ${visible(e.accion?.resumen)}${e.alarma ? `  ${visible(e.alarma)}` : ''}`);
    }
  }
  if (!dirs.length) decir('Torbyn no está instalado en ningún proyecto.');
  return 0;
}

const decirPermisos = (r, decir) => decir(
  `Permiten sin preguntar: ${r.reglas.filter((g) => g.decision === 'permitir').map((g) => visible(g.id)).join(', ') || 'nada'}.`);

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
  if (!Object.hasOwn(FORMA, orden ?? '') || !FORMA[orden].includes(argv.length) || (orden === 'reglas' && extra !== 'aceptar')
    || (orden === 'modo' && !['controlar', 'observar'].includes(extra))) {
    decir(AYUDA);
    return 1;
  }
  const usuario = opciones.usuario ?? os.homedir();
  const datos = c.realODada(opciones.datos ?? path.join(usuario, 'AppData', 'Local', 'TorbynCore'));
  const claude = opciones.claude !== undefined ? opciones.claude : c.buscarClaude();
  const version = () => (opciones.versionClaude !== undefined ? opciones.versionClaude : c.versionDe(claude));
  const abrirLlave = async () => llave.abrir(datos, await preguntar('Tu frase secreta de Torbyn: '));

  try {
    if (orden === 'estado') return estado(datos, version(), decir);
    if (orden === 'pendientes') return verPendientes(datos, decir);
    if (orden === 'registro') return verRegistro(carpeta ? [dirInstalado(datos, carpeta)] : c.listarProyectos(datos), decir);

    if (orden === 'aprobar') {
      const p = d.buscar(datos, carpeta);
      for (const l of d.ficha(p)) decir(l);
      decir('Si es lo que quieres, escribe tu frase. Para dejarlo, Ctrl+C.');
      const r = d.aprobar(p.dir, p.s.id, await abrirLlave());
      if (r.ok) {
        decir('Aprobada: vale una vez, para la misma orden y sesión, durante 30 minutos. No se ejecuta sola: dile al agente que la repita.');
        return 0;
      }
      decir('NO aprobada: sus archivos cambiaron mientras decidías. Queda pendiente como está ahora.');
      if (r.cambio) decir(`Revísala otra vez: torbyn aprobar ${d.corto(r.cambio.id)}`);
      return 1;
    }
    if (orden === 'negar') {
      const p = d.buscar(datos, carpeta);
      d.negar(p.dir, p.s.id);
      decir(`Negada: ${visible(p.s.herramienta)}: ${visible(p.s.resumen)}. En esa sesión no se podrá repetir.`);
      return 0;
    }

    if (orden === 'instalar') {
      let firmante;
      if (llave.leer(datos)) firmante = await abrirLlave();
      else {
        if (fs.existsSync(llave.archivo(datos))) throw c.fallo('alterado', `${llave.archivo(datos)} está dañado. Mira «Si olvidas la frase» en el README.`);
        decir('Primera vez: elige una frase secreta. La pedirá para aprobar, cambiar de modo o de reglas y desinstalar.');
        decir(`Mínimo ${llave.MINIMO_FRASE} caracteres; mejor varias palabras al azar. No se la digas al agente ni la guardes en un archivo. No se puede recuperar.`);
        const frase = await preguntar('Frase nueva: ');
        if (frase !== await preguntar('Repítela: ')) throw c.fallo('frase', 'No coinciden. No se ha instalado nada.');
        firmante = llave.crear(datos, frase);
      }
      const { dir, reglasSinComprobar, git } = instalar(carpeta, {
        datos, usuario, firmante, node: opciones.node ?? process.execPath, claude, versionClaude: version(),
      });
      const reglas = cargarReglas(path.join(dir, 'reglas.json'));
      decir(`Instalado en ${c.realODada(carpeta)}. El hook responde.`);
      decir(`Tu llave: ${firmante.huella}. Apúntala: torbyn estado tiene que enseñar siempre la misma.`);
      decir(reglas.modo === 'observar'
        ? `${OBSERVANDO} Para que pregunte de verdad: torbyn modo <carpeta> controlar`
        : 'Modo controlar.');
      decir(`Reglas: ${path.join(dir, 'reglas.json')}`);
      if (reglasSinComprobar) {
        decir('Atención: proyecto.json no llevaba tu firma y se ha rehecho. Las reglas son las que había: revísalas.');
        decirPermisos(reglas, decir);
      }
      if (git.anadido) decir(`Para que git no se lleve ni suba .claude\\settings.local.json: añadido a ${git.anadido} (se quita al desinstalar).`);
      if (git.aviso) decir(`Atención: ${visible(git.aviso)}`);
      decir(`A partir de ahora usa la copia protegida: ${path.join(datos, 'bin', 'bin', 'torbyn.cmd')}`);
      decir('Cierra y vuelve a abrir las sesiones de Claude Code de este proyecto.');
      decir('Sin confirmar que Claude Code llame al hook: usa una sesión y mira torbyn estado.');
      return 0;
    }
    if (orden === 'desinstalar') {
      // Sin llave no hay nada con lo que comprobar la frase, pero los hooks que queden lo bloquean todo: se dejan quitar.
      if (fs.existsSync(llave.archivo(datos))) await abrirLlave();
      const { dir, compartido, avisoGit, quedan } = desinstalar(carpeta, { datos, usuario });
      if (!fs.existsSync(carpeta)) decir('Esa carpeta no existe. Si la renombraste o copiaste, desinstala también en la nueva: sus ajustes siguen llamando a Torbyn.');
      decir(`${quedan.length ? 'Quitado solo en parte' : 'Quitado'} de ${c.realODada(carpeta)}.${fs.existsSync(dir) ? ` Los eventos y las reglas siguen en ${dir}.` : ''}`);
      if (compartido) decir(`También había hooks de Torbyn en ${compartido}: quitados. Si ese archivo está en git, sube el cambio.`);
      for (const f of quedan) decir(`Atención: ${visible(f)} sigue llamando a Torbyn y Torbyn no lo ha tocado. Quita de ahí, a mano, los hooks con \\proyectos\\…\\hook.cmd: si no, bloqueará las sesiones que lo usen.`);
      if (avisoGit) decir(visible(avisoGit));
      decir('Cierra y vuelve a abrir las sesiones de Claude Code de este proyecto: las que sigan abiertas quedarán bloqueadas.');
      return 0;
    }
    const dir = dirInstalado(datos, carpeta);
    if (orden === 'modo') {
      cambiarModo(dir, extra, await abrirLlave());
      decir(extra === 'observar' ? OBSERVANDO : 'Controlando: lo que no esté permitido espera tu aprobación.');
      return 0;
    }
    // Se enseña lo que se acepta antes de pedir la frase.
    const r = cargarReglas(path.join(dir, 'reglas.json'));
    decir(`Vas a aceptar ${path.join(dir, 'reglas.json')}: modo ${r.modo}, ${r.reglas.length} reglas, lo demás ${r.porDefecto}.`);
    decirPermisos(r, decir);
    aceptarReglas(dir, await abrirLlave(), r.huella);
    decir('Reglas aceptadas.');
    return 0;
  } catch (e) {
    decir(`No se ha podido: ${visible(e.message)}`);
    return 1;
  }
}

module.exports = { principal };

if (require.main === module) principal(process.argv.slice(2)).then((n) => { process.exitCode = n; });
