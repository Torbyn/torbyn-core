'use strict';
// Lo que hace la línea de órdenes con la cola y el registro.
const path = require('node:path');
const cola = require('../estado/cola');
const registro = require('../estado/registro');
const { programaDe, visible, canonico } = require('../estado/texto');
const nucleo = require('../nucleo');
const c = require('../instalar/comun');

const MAX_RESUMEN = 5000; // eventos más recientes que se cuentan
const MAX_TEXTO = 8000; // letras de una acción que se enseñan antes de aprobarla
const CORTO = 8;

const abrirCola = (dir, firmar = null) => cola.abrir(dir, { sellador: registro.cargarSellador(), firmar });
const corto = (id) => id.slice(0, CORTO);

// Hora del último evento que vino de Claude Code desde la instalación, o null: "el hook responde" no prueba que lo llame.
function ultimaLlamada(dir, proyecto) {
  const e = registro.leer(dir, { limite: 200 }).find((x) => x.tipo !== 'aprobacion' && x.tipo !== 'rechazo');
  return e && e.hora >= String(proyecto?.instalado ?? '') ? e.hora : null;
}

// Cuentas de decisiones por regla y por programa.
function cifras(dir) {
  const porRegla = Object.create(null);
  const porPrograma = Object.create(null);
  const sumar = (tabla, clave, resultado) => {
    tabla[clave] ??= { permitir: 0, pedir: 0, bloquear: 0 };
    if (Object.hasOwn(tabla[clave], resultado)) tabla[clave][resultado] += 1;
  };
  for (const e of registro.leer(dir, { limite: MAX_RESUMEN })) {
    if (e.tipo !== 'decision' || !e.decision) continue;
    sumar(porRegla, String(e.decision.regla), e.decision.resultado);
    sumar(porPrograma, programaDe(e.accion?.herramienta ?? '?', e.accion?.resumen), e.decision.resultado);
  }
  return { porRegla, porPrograma };
}

// Lo que espera en todos los proyectos: [{dir, nombre, s}], lo más antiguo primero.
function pendientes(datos) {
  return c.listarProyectos(datos).flatMap((dir) => {
    const nombre = c.leerProyecto(dir).proyecto?.nombre ?? path.basename(dir);
    return abrirCola(dir).listar().map((s) => ({ dir, nombre, s }));
  }).sort((a, b) => a.s.creada.localeCompare(b.s.creada));
}

// La única pendiente cuyo código empieza así, o lanza.
function buscar(datos, codigo) {
  if (!/^[0-9a-f]{4,64}$/i.test(codigo)) throw c.fallo('codigo', 'The code is the letters and numbers shown by: torbyn pending');
  const hay = pendientes(datos).filter((p) => p.s.id.startsWith(codigo.toLowerCase()));
  if (!hay.length) throw c.fallo('no-pendiente', `Nothing is waiting with code ${codigo}. Check with: torbyn pending`);
  if (hay.length > 1) throw c.fallo('codigo', `${hay.length} waiting actions start with ${codigo}. Type more letters: ${hay.map((p) => p.s.id.slice(0, 16)).join(', ')}`);
  return hay[0];
}

// Lo que dice nucleo/huella.js cuando la acción pone en marcha código que Torbyn no ve.
const POR_DENTRO = /runs code that has not been listed|what an MCP tool does/;
const AVISO_POR_DENTRO = [
  'WARNING:    approving this allows EVERYTHING that program does. Torbyn does not see inside it, and it will not ask again:',
  '            it can delete files, send data out, or remove Torbyn. Approve it only if you trust it and the files it uses.',
];

// Ficha de una solicitud, línea a línea. Todo pasa por visible(): la escribió el agente y podría llevar órdenes para la terminal.
function ficha({ nombre, s }) {
  const e = s.entrada ?? {};
  const { description, command, ...resto } = e;
  const entero = [
    ...(typeof command === 'string' ? [command] : []),
    ...Object.entries(typeof command === 'string' ? resto : e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : canonico(v)}`),
  ].join('\n');
  const recortado = entero.slice(0, MAX_TEXTO);
  const lineas = [
    `Code:       ${corto(s.id)}`,
    `Project:    ${visible(nombre)}`,
    `Folder:     ${visible(s.cwd)}`,
    ...(s.subagente ? [`Subagent:   ${visible(s.subagente)}`] : []),
    `Wants:      ${visible(s.herramienta)}`,
    ...recortado.replace(/\r\n/g, '\n').split('\n').map((l) => `  | ${visible(l)}`),
  ];
  if (entero.length > MAX_TEXTO) lineas.push(`WARNING: ${entero.length - MAX_TEXTO} more characters are not shown. You would also be approving what you cannot see.`);
  lineas.push(`Why:        ${visible(s.motivo)}`);
  if (s.archivos?.length) lineas.push(`Files:      ${s.archivos.slice(0, 20).map((a) => visible(a.ruta)).join(', ')}${s.archivos.length > 20 ? ` and ${s.archivos.length - 20} more` : ''}`);
  if (s.incompleta) lineas.push(`Warning:    ${visible(s.incompleta)}`);
  if (POR_DENTRO.test(s.incompleta ?? '')) lineas.push(...AVISO_POR_DENTRO);
  if (s.detalle?.deshacer) lineas.push(`Undo:       ${visible(s.detalle.deshacer.porque)}`);
  return lineas;
}

// Aprueba solo si los archivos siguen siendo los que se enseñaron. -> {ok: true} o {cambio: solicitud nueva o null}.
function aprobar(dir, sid, firmante) {
  const q = abrirCola(dir, firmante.firmar);
  const s = q.listar().find((x) => x.id === sid);
  if (s) {
    const { proyecto, intacto } = c.leerProyecto(dir);
    if (!intacto) throw c.fallo('alterado', 'proyecto.json was changed outside Torbyn. Install again before approving anything.');
    const h = nucleo.huella(
      { tool_name: s.herramienta, tool_input: s.entrada, cwd: s.cwd, session_id: s.sesion, agent_id: s.subagente },
      { raiz: proyecto.raiz, proyectoId: proyecto.id, usuario: proyecto.usuario },
    );
    if (h.id !== s.id) {
      const { creada, caduca, ...resto } = s;
      q.sustituir(s.id, {
        ...resto, id: h.id, base: h.base, archivos: h.archivos, incompleta: h.incompleta,
        cambios: nucleo.cambios(s.archivos, h.archivos), reglasHuella: proyecto.reglasHuella,
      });
      return { cambio: q.listar().find((x) => x.id === h.id) ?? null };
    }
  }
  q.aprobar(sid, { canal: 'terminal' });
  return { ok: true };
}

const negar = (dir, sid) => { abrirCola(dir).rechazar(sid, { canal: 'terminal' }); };

module.exports = { corto, ultimaLlamada, cifras, pendientes, buscar, ficha, aprobar, negar };
