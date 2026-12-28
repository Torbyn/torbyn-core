'use strict';
// El hook de Claude Code: node hook.js <carpeta del proyecto en datos>.
// Niega con `deny` (o salida 2), deja pasar callando y NUNCA devuelve `allow`.
// Cualquier duda sale con 2, que Claude Code toma como bloqueo.
process.exitCode = 2;

const fs = require('node:fs');
const path = require('node:path');

const MAX_ENTRADA = 2 * 1024 * 1024;
const MAX_ENTRADA_POST = 50 * 1024 * 1024; // PostToolUse trae la respuesta entera de la herramienta
// Plazos propios, en ms desde que arrancó node. Claude Code corta a los 10 s contados desde antes
// (cmd.exe y chcp), y cortado por él no habría ni motivo ni evento.
const CORTE_ENTRADA_MS = 7000;
const CORTE_CALCULO_MS = 6000;
const MINIMO_CALCULO_MS = 1000;
const MAX_ORDEN_SIN_HILO = 200;
const MAX_RUTA_SIN_HILO = 1000;
const AUTOPRUEBA = 'torbyn-autoprueba';
const COPIABLES = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const MAX_COPIA = 5 * 1024 * 1024;
const NEGADAS = ['en_cola', 'cola_llena', 'bloqueada', 'rechazada'];
const ALARMA = 'SE EJECUTÓ PESE A TORBYN';
// Dejar pasar no es ejecutar: Claude Code aún puede preguntar, negar o cortar. Solo `ejecutada` lo dice.
const SIN_OBJECION = {
  sin_objecion: 'Torbyn no se opuso',
  solo_registrada: 'Observando, Torbyn no se opuso',
  pasada_con_aprobacion: 'Torbyn no se opuso porque lo aprobaste',
};

function fallar(mensaje) {
  try { fs.writeSync(2, `Torbyn: ${mensaje}\n`); } catch { /* la salida 2 basta */ }
  process.exit(2);
}
process.on('uncaughtException', (e) => fallar(`fallo interno (${e.message})`));

const msHasta = (corte) => Math.max(0, corte - process.uptime() * 1000);

// Llama a `vencido` cuando pasan `ms`, pero dando antes una vuelta más al bucle: si el equipo iba
// cargado y lo esperado ya había llegado, se lee en vez de darlo por perdido.
function plazo(ms, vencido) {
  let reloj = setTimeout(() => { reloj = setTimeout(vencido, 200); }, ms);
  return () => clearTimeout(reloj);
}

// ¿Se puede decidir sin hilo (se ahorra arrancarlo)? Solo lo que casi seguro acaba enseguida: una orden
// corta sin barras, comodines, variables ni `.`, o una herramienta que no recorre carpetas. Si aun así se
// atascara, Claude Code corta a los 10 s y bloquea (onFailure): sigue cerrado, pero sin motivo ni evento.
function sinHilo(herramienta, e) {
  if (['Bash', 'PowerShell', 'Monitor'].includes(herramienta)) {
    return typeof e.command === 'string' && e.command.length <= MAX_ORDEN_SIN_HILO
      && !/[\\/~$%*?]|(^|[\s'"=])\.\.?($|[\s'";&|])/.test(e.command);
  }
  if (herramienta === 'Grep') return false; // recorre la carpeta buscando secretos
  return [e.file_path, e.notebook_path, e.path, e.pattern]
    .every((v) => typeof v !== 'string' || v.length <= MAX_RUTA_SIN_HILO);
}

// decidir y huella en un hilo. null si no acaban a tiempo (el hilo sigue: hay que salir con process.exit).
const calcular = (workerData, ms) => new Promise((ok, mal) => {
  const { Worker } = require('node:worker_threads');
  const hilo = new Worker(path.join(__dirname, 'calculo.js'), { workerData, stdout: true });
  const parar = plazo(ms, () => ok(null));
  hilo.on('message', (m) => { parar(); ok(m); });
  hilo.on('error', (e) => { parar(); mal(e); });
  hilo.on('exit', () => { parar(); mal(new Error('el cálculo acabó sin respuesta')); });
});

async function main(dirPedido, texto, tamano) {
  const { sha256, visible, resumir, huellaAjustes } = require('../estado/texto');
  const registro = require('../estado/registro');
  // Lo demás se carga cuando hace falta: así cada acción tarda menos.

  const ev = JSON.parse(texto.replace(/^\uFEFF/, ''));
  const exigir = (bien, que) => { if (!bien) throw new Error(`entrada no válida: ${que}`); };
  const esTexto = (v) => typeof v === 'string' && v !== '';
  const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  exigir(esObjeto(ev), 'no es un objeto');
  const tipo = ev.hook_event_name;
  if (tipo === 'PreToolUse') {
    exigir(esTexto(ev.session_id) && esTexto(ev.tool_name) && esObjeto(ev.tool_input) && esTexto(ev.cwd), 'faltan campos');
  } else if (tipo === 'PreSkillShellCommand') exigir(typeof ev.tool_input?.command === 'string', 'sin command');
  else if (tipo === 'ConfigChange') exigir(esTexto(ev.file_path), 'sin file_path');
  else if (tipo === 'PostToolUse' || tipo === 'PostToolUseFailure') exigir(esTexto(ev.tool_name), 'sin tool_name');
  else exigir(false, 'evento desconocido');
  const posterior = tipo === 'PostToolUse' || tipo === 'PostToolUseFailure';
  if (posterior) delete ev.tool_response; // no se usa

  const dir = path.resolve(dirPedido);
  const datos = path.resolve(dir, '..', '..');
  const proyectoId = path.basename(dir);
  let bytesProyecto;
  let proyecto = null;
  try {
    bytesProyecto = fs.readFileSync(path.join(dir, 'proyecto.json'));
    proyecto = JSON.parse(bytesProyecto.toString('utf8'));
  } catch { /* se trata abajo */ }
  const { raiz, usuario } = proyecto ?? {};
  if (!esTexto(raiz) || !esTexto(usuario)) {
    return fallar('proyecto.json falta o está dañado. En tu terminal: torbyn instalar "<carpeta del proyecto>"');
  }

  let proyectoIntacto = false;
  let reglasIntactas = false;
  const fReglas = path.join(dir, 'reglas.json');
  try {
    const indice = JSON.parse(fs.readFileSync(path.join(datos, 'indice.json'), 'utf8'));
    proyectoIntacto = proyecto.id === proyectoId && require('../estado/llave').proyectoValido(datos, proyectoId, bytesProyecto, indice[proyectoId]);
    reglasIntactas = sha256(fs.readFileSync(fReglas)) === proyecto.reglasHuella;
  } catch { /* sin índice o sin reglas: no está intacto */ }
  let integro = proyectoIntacto && reglasIntactas;
  let reglas = null;
  if (integro) {
    reglas = require('../nucleo/reglas').cargarReglas(fReglas);
    integro = reglas.huella === proyecto.reglasHuella;
  }

  const esSkill = tipo === 'PreSkillShellCommand';
  const accionEv = esSkill
    ? {
      ...ev, tool_name: ev.tool_name === 'PowerShell' ? 'PowerShell' : 'Bash',
      tool_input: { command: ev.tool_input.command }, cwd: esTexto(ev.cwd) ? ev.cwd : raiz,
    }
    : ev;
  const autoprueba = tipo === 'PreToolUse' && ev.session_id === AUTOPRUEBA;

  const datosEvento = (tipoEvento, accion, decision, aprobacion = null) => ({
    tipo: tipoEvento,
    proyecto: { id: proyectoId, raiz },
    agente: { herramienta: 'claude', sesion: ev.session_id ?? null, subagente: ev.agent_id ?? null, llamada: ev.tool_use_id ?? null },
    accion,
    decision,
    reglasHuella: proyecto.reglasHuella,
    aprobacion,
  });

  // true si quedó anotado. En observar se reintenta sin sellador.
  const anotar = (evento) => {
    try {
      registro.registrar(dir, evento, { entrada: accionEv.tool_input, sellador: registro.cargarSellador() });
      return true;
    } catch (e) {
      if (integro && reglas.modo === 'observar') {
        try {
          registro.registrar(dir, evento, { entrada: accionEv.tool_input, sellador: null });
          return true;
        } catch { /* tampoco sin sellador */ }
      }
      try { fs.writeSync(2, `Torbyn: no se pudo anotar (${e.message})\n`); } catch { /* sin stderr */ }
      return false;
    }
  };

  // Para la persona: Claude Code lo enseña en su pantalla (systemMessage). Nunca cambia la decisión.
  const avisos = [];
  const avisar = (titulo, cuerpo) => { if (!autoprueba) avisos.push(`${titulo}. ${cuerpo}`); };
  const paraPersona = () => (avisos.length ? { systemMessage: avisos.join('\n') } : {});

  const pasar = () => {
    if (avisos.length) try { fs.writeSync(1, JSON.stringify(paraPersona())); } catch { /* solo era un aviso */ }
    process.exitCode = 0;
  };
  const negar = (motivo) => {
    if (tipo !== 'PreToolUse') return fallar(motivo.replace(/^Torbyn: /, ''));
    const salida = Buffer.from(JSON.stringify({
      ...paraPersona(),
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: motivo },
    }));
    if (fs.writeSync(1, salida) !== salida.length) return fallar('no se pudo escribir la respuesta');
    process.exitCode = 0;
    return undefined;
  };
  // Qué se cambió decide la salida: `reglas aceptar` solo vale si proyecto.json y el índice están bien y
  // reglas.json sigue ahí; si no, hay que reinstalar.
  const soloReglas = proyectoIntacto && fs.existsSync(fReglas);
  const CAMBIADO = soloReglas ? 'reglas.json' : 'proyecto.json, índice o reglas borradas';
  // De un proyecto.json alterado solo se repite la raíz si es la que da nombre a esta carpeta de datos.
  const raizDicha = proyectoIntacto || sha256(raiz.toLowerCase()).slice(0, 16) === proyectoId
    ? visible(raiz) : '<carpeta del proyecto>';
  const MOTIVO_INTEGRIDAD = `Torbyn: archivos de control cambiados fuera de Torbyn (${CAMBIADO}). En tu terminal: `
    + (soloReglas ? `torbyn reglas "${raizDicha}" aceptar` : `torbyn instalar "${raizDicha}"`);

  const accionDe = (herramienta, huella) => ({
    herramienta, cwd: accionEv.cwd ?? raiz, resumen: resumir(herramienta, accionEv.tool_input), huella,
  });

  // Observando, un Write grande se juzga por su destino: si no toca a Torbyn, pasa anotado y sin huella.
  const { content, ...sinContenido } = tipo === 'PreToolUse' ? ev.tool_input : {};
  const writeGrande = tipo === 'PreToolUse' && tamano > MAX_ENTRADA && integro && reglas.modo === 'observar'
    && ev.tool_name === 'Write' && typeof content === 'string' && JSON.stringify(sinContenido).length < MAX_ORDEN_SIN_HILO + MAX_RUTA_SIN_HILO;

  // Demasiado grande para revisarla: se niega, pero queda anotado.
  if (!posterior && tamano > MAX_ENTRADA && !writeGrande) {
    if (!autoprueba && tipo !== 'ConfigChange') {
      anotar(datosEvento('decision', accionDe(accionEv.tool_name, null), {
        resultado: 'bloquear', regla: 'fijo:tamano-entrada', motivo: 'entrada de más de 2 MB',
        modo: reglas?.modo ?? 'controlar', aplicada: 'bloqueada',
      }));
    }
    return fallar('BLOQUEADO (entrada demasiado grande). Divídela en partes.');
  }

  if (posterior) {
    // Vale la última decisión sobre esta llamada: casi siempre está entre los primeros y ahí se deja de leer.
    let negada = false;
    if (esTexto(ev.tool_use_id)) {
      registro.leer(dir, {
        limite: 500,
        hasta: (e) => {
          const suya = e.tipo === 'decision' && e.agente?.llamada === ev.tool_use_id && e.accion?.herramienta === ev.tool_name;
          if (suya) negada = NEGADAS.includes(e.decision?.aplicada);
          return suya;
        },
      });
    }
    const evento = datosEvento('ejecutada', accionDe(ev.tool_name, null), null);
    if (tipo === 'PostToolUseFailure') evento.fallo = true;
    if (negada) {
      evento.alarma = ALARMA;
      avisar(`Torbyn: ${ALARMA}`, `${ev.tool_name}: ${evento.accion.resumen}`);
    }
    if (!integro) avisar('Torbyn: control alterado', MOTIVO_INTEGRIDAD);
    return anotar(evento) ? pasar() : undefined;
  }

  if (!integro) {
    if (!autoprueba) {
      const herramienta = tipo === 'ConfigChange' ? 'ConfigChange' : accionEv.tool_name;
      const accion = tipo === 'ConfigChange'
        ? { herramienta, cwd: raiz, resumen: visible(ev.file_path), huella: null }
        : accionDe(herramienta, null);
      anotar(datosEvento('decision', accion, {
        resultado: 'bloquear', regla: 'fijo:integridad', motivo: `cambiado fuera de Torbyn: ${CAMBIADO}`,
        modo: reglas?.modo ?? 'controlar', aplicada: 'bloqueada',
      }));
      avisar('Torbyn: control alterado', MOTIVO_INTEGRIDAD);
    }
    return negar(MOTIVO_INTEGRIDAD);
  }

  if (tipo === 'ConfigChange') {
    const archivo = path.resolve(ev.file_path);
    let igual = false;
    try {
      let contenido = null;
      try { contenido = fs.readFileSync(archivo); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const esperada = proyecto.bloqueAjustes?.[archivo.toLowerCase()] ?? huellaAjustes(null);
      igual = huellaAjustes(contenido) === esperada;
    } catch { /* ilegible: distinto */ }
    const anotado = anotar(datosEvento('ajustes',
      { herramienta: 'ConfigChange', cwd: raiz, resumen: visible(ev.file_path), huella: null }, null));
    if (!igual) {
      avisar('Torbyn: cambiaron los ajustes de Claude Code', visible(ev.file_path));
      return fallar('cambio en hooks, env o disableAllHooks: no se recarga.');
    }
    return anotado ? pasar() : undefined;
  }

  const herramienta = accionEv.tool_name;
  const pedido = { ev: writeGrande ? { ...accionEv, tool_input: { ...sinContenido, content: '' } } : accionEv, raiz, datos, usuario, reglas, proyectoId, copiable: COPIABLES.includes(herramienta), sinContenido: writeGrande };
  const limite = Math.max(CORTE_CALCULO_MS, process.uptime() * 1000 + MINIMO_CALCULO_MS);
  const calculado = tipo === 'PreToolUse' && sinHilo(herramienta, accionEv.tool_input)
    ? require('./calculo')(pedido)
    : await calcular(pedido, msHasta(limite));
  // Fuera de plazo aunque haya respondido: Claude Code puede estar a punto de cortar, y entonces no hay que
  // anotar que se dejó pasar ni gastar una aprobación. Se niega en los dos modos.
  if (!calculado || process.uptime() * 1000 > limite) {
    if (autoprueba) return fallar('la autoprueba tardó demasiado');
    anotar(datosEvento('decision', accionDe(herramienta, null), {
      resultado: 'bloquear', regla: 'fijo:plazo', motivo: 'tardó demasiado en revisarse', modo: reglas.modo, aplicada: 'bloqueada',
    }));
    negar('Torbyn: BLOQUEADO (la acción tardó demasiado en revisarse). No se ha ejecutado. Divídela en pasos más cortos.');
    return process.exit(); // el hilo del cálculo puede seguir ocupado
  }
  const { r, h, destino, detalle } = calculado;
  if (writeGrande) {
    h.id = null;
    r.motivo += '; más de 2 MB: contenido sin revisar';
  }
  if (autoprueba) return negar('Torbyn: autoprueba correcta');

  const accion = { ...accionDe(herramienta, h.id), detalle };
  const anotarDecision = (aplicada, motivo = r.motivo, aprobacion = null) => anotar(datosEvento('decision', accion,
    { resultado: r.decision, regla: r.regla, motivo, modo: reglas.modo, aplicada }, aprobacion));

  // Copia del archivo que se va a sobrescribir. Devuelve su ruta, o null si no hacía falta o no se hace.
  const copiar = () => {
    if (!destino) return null;
    let info;
    try { info = fs.statSync(destino); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    if (!info.isFile() || info.size > MAX_COPIA) return null;
    const carpeta = path.join(dir, 'copias');
    fs.mkdirSync(carpeta, { recursive: true });
    const nombre = `${Date.now()}-${require('node:crypto').randomBytes(4).toString('hex')}-${path.basename(destino).slice(-120)}`;
    fs.copyFileSync(destino, path.join(carpeta, nombre), fs.constants.COPYFILE_EXCL);
    return path.join(carpeta, nombre);
  };

  // Deja pasar solo si quedó anotado (y copiado, en modo controlar).
  const dejarPasar = (aplicada, aprobacion = null) => {
    try {
      const copia = copiar();
      if (copia && detalle) detalle.copia = copia;
    } catch (e) {
      if (reglas.modo !== 'observar') throw e;
      if (detalle) detalle.deshacer = { estado: 'no', porque: 'Torbyn no pudo guardar la copia del archivo.' };
    }
    if (anotarDecision(aplicada, `${SIN_OBJECION[aplicada]}: ${r.motivo}`, aprobacion)) pasar();
  };

  if (r.decision === 'permitir') return dejarPasar('sin_objecion');
  if (reglas.modo === 'observar' && !r.tambienObservando) return dejarPasar('solo_registrada');

  if (r.decision !== 'pedir') { // bloquear, o algo que no debería existir
    anotarDecision('bloqueada');
    if (r.tambienObservando) avisar('Torbyn: bloqueado un cambio a Torbyn', `${herramienta}: ${accion.resumen}`);
    return negar(`Torbyn: BLOQUEADO (${r.motivo}). No busques otra forma; sigue con otra cosa.`);
  }

  const sesion = ev.session_id ?? null;
  const pendientes = require('../estado/cola').abrir(dir);
  if (pendientes.rechazada(h.base, sesion)) {
    anotarDecision('rechazada');
    return negar('Torbyn: RECHAZÓ la persona esta acción. No la reintentes.');
  }
  const usada = pendientes.consumir(h.id);
  if (usada) return dejarPasar('pasada_con_aprobacion', usada.aprobacion);

  const solicitud = {
    id: h.id, base: h.base, sesion, subagente: ev.agent_id ?? null, llamada: ev.tool_use_id ?? null,
    herramienta, cwd: accionEv.cwd, entrada: accionEv.tool_input, resumen: accion.resumen, regla: r.regla,
    motivo: r.motivo, modo: reglas.modo, reglasHuella: proyecto.reglasHuella, archivos: h.archivos,
    incompleta: h.incompleta, cambios: [], detalle,
  };
  const aprobada = pendientes.aprobadaPorBase(h.base, solicitud.subagente);
  let resultado;
  if (aprobada && aprobada.id !== h.id) {
    solicitud.cambios = require('../nucleo/huella').cambios(aprobada.archivos, h.archivos);
    solicitud.motivo = `cambió ${solicitud.cambios.map(visible).join(', ')} desde que aprobaste`;
    resultado = pendientes.sustituir(aprobada.id, solicitud);
  } else resultado = pendientes.pedir(solicitud);

  if (resultado === 'llena') {
    anotarDecision('cola_llena', solicitud.motivo);
    return negar('Torbyn: la cola está llena. No se ha ejecutado. Para y avisa a la persona.');
  }
  anotarDecision('en_cola', solicitud.motivo);
  const codigo = h.id.slice(0, 8);
  const cuantas = pendientes.listar().length;
  avisar(`Torbyn: espera tu decisión${cuantas > 1 ? ` (${cuantas} en total)` : ''}`,
    `${herramienta}: ${accion.resumen}\nEn tu terminal: torbyn aprobar ${codigo}   o   torbyn negar ${codigo}`);
  let mensaje = `Torbyn: EN COLA (${solicitud.motivo}). No se ha ejecutado. Sigue con otra cosa; si la aprueban, repite la orden exacta.`;
  if (h.archivos.length) {
    const nombres = h.archivos.slice(0, 20).map((a) => visible(a.ruta)).join(', ');
    const resto = h.archivos.length > 20 ? ` y ${h.archivos.length - 20} más` : '';
    mensaje += ` No edites: ${nombres}${resto}.`;
  }
  if (h.incompleta) mensaje += ' Cobertura incompleta.';
  if (esSkill) mensaje += ` Código para la persona: ${codigo}.`; // aquí Claude Code no enseña systemMessage
  return negar(mensaje);
}

const trozos = [];
let bytes = 0;
const pararEntrada = plazo(msHasta(CORTE_ENTRADA_MS), () => fallar('la entrada no terminó a tiempo'));
process.stdin.on('data', (d) => {
  bytes += d.length;
  if (bytes > MAX_ENTRADA_POST) fallar('entrada demasiado grande');
  trozos.push(d);
});
process.stdin.on('error', (e) => fallar(`no se pudo leer la entrada (${e.message})`));
process.stdin.on('end', () => {
  pararEntrada();
  if (!process.argv[2]) fallar('falta la carpeta del proyecto');
  main(process.argv[2], Buffer.concat(trozos).toString('utf8'), bytes)
    .catch((e) => fallar(`fallo interno (${e.message})`));
});
