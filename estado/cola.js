'use strict';
// Cola de revisión en archivos.
//   cola/<id>.json           la solicitud
//   resoluciones/<id>.json   aprobada o rechazada; se crea una sola vez (gana el primero)
//                            una aprobación sin la firma de la persona no cuenta: la orden sigue pendiente
//   usadas/<id>-<permiso>    la aprobación ya se gastó
//   rechazadas/<huella de base+sesión>
// Una resolución a medias (sin permiso, o rechazo sin su marca) de más de 1 min no cuenta.
// Una entrada muerta (caducada o usada) se borra en el siguiente `pedir`, nunca al consumirla:
// así quien pierde la carrera de un reintento no ve desaparecer su nueva solicitud.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sha256, canonico } = require('./texto');
const { registrar } = require('./registro');
const { firmaValida } = require('./llave');

const MAX_PENDIENTES = 50;
const CADUCA_PENDIENTE_MS = 24 * 60 * 60 * 1000;
const CADUCA_APROBACION_MS = 30 * 60 * 1000;
const A_MEDIAS_MS = 60 * 1000; // sin terminar pasado esto: quien resolvía murió

const MENSAJES = {
  'id-invalido': 'invalid code', 'ya-resuelta': 'it was already answered', 'sin-firma': 'missing signature',
  'no-pendiente': 'it is no longer waiting', caducada: 'it has expired',
};
const fallo = (codigo) => Object.assign(new Error(`queue: ${MENSAJES[codigo] ?? codigo}`), { codigo });

function validar(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) throw fallo('id-invalido');
  return id;
}

// Windows niega un momento abrir, renombrar o borrar lo que otro proceso está tocando: se insiste.
function insistir(accion) {
  for (let intento = 0; ; intento++) {
    try {
      return accion();
    } catch (e) {
      if (intento >= 100 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

const borrar = (f) => insistir(() => fs.rmSync(f, { force: true }));

// null si no existe. Ilegible o sin permiso: lanza.
function leerJson(f) {
  try {
    return JSON.parse(insistir(() => fs.readFileSync(f, 'utf8')));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function temporalDe(f, valor) {
  const t = `${f}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  fs.writeFileSync(t, JSON.stringify(valor), { flag: 'wx' });
  return t;
}

// Crea f entero o nada; false si ya existía. (Un enlace duro es exclusivo y no deja ver medio archivo.)
function crear(f, valor) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const t = temporalDe(f, valor);
  try {
    insistir(() => fs.linkSync(t, f));
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  } finally {
    borrar(t);
  }
}

// Sustituye f de una vez.
function reemplazar(f, valor) {
  const t = temporalDe(f, valor);
  try {
    insistir(() => fs.renameSync(t, f));
  } catch (e) {
    borrar(t);
    throw e;
  }
}

// firmar(dir, id, resolucion): sale de abrir la llave con la frase secreta. Sin él no se puede aprobar.
function abrir(dir, { ahora = Date.now, sellador = null, firmar = null } = {}) {
  const enCola = (id) => path.join(dir, 'cola', `${id}.json`);
  const resolucion = (id) => path.join(dir, 'resoluciones', `${id}.json`);
  const usada = (id, permiso) => path.join(dir, 'usadas', `${id}-${permiso}`);
  const marcaRechazo = (base, sesion) => path.join(dir, 'rechazadas', `${sha256(canonico([base, sesion ?? null]))}.json`);
  const vencida = (hora) => !(ahora() < Date.parse(hora));
  const gastada = (id, res) => fs.existsSync(usada(id, res.permiso)) || vencida(res.aprobacion?.caduca);
  // Una aprobación que no firmó la persona no vale nada: la orden sigue pendiente.
  const abandonada = (solicitud, res) => {
    if (res.resultado === 'aprobada' && res.permiso) return !gastada(solicitud.id, res) && !firmaValida(dir, solicitud.id, res);
    return (res.resultado === 'aprobada' || !fs.existsSync(marcaRechazo(solicitud.base, solicitud.sesion)))
      && !(ahora() - Date.parse(res.aprobacion?.hora) < A_MEDIAS_MS);
  };

  // {solicitud, res, estado: 'pendiente'|'aprobada'|'resuelta'|'muerta'} o null si no está.
  function ver(id) {
    const solicitud = leerJson(enCola(id));
    if (!solicitud) return null;
    if (solicitud.id !== id) throw new Error('queue: the request does not match its file');
    const res = leerJson(resolucion(id));
    let estado;
    if (!res || abandonada(solicitud, res)) estado = vencida(solicitud.caduca) ? 'muerta' : 'pendiente';
    else if (res.resultado === 'aprobada' && res.permiso) {
      estado = gastada(id, res) ? 'muerta' : 'aprobada';
    } else estado = vencida(solicitud.caduca) ? 'muerta' : 'resuelta'; // rechazada o a medio resolver
    return { solicitud, res, estado };
  }

  function todas() {
    let nombres;
    try {
      nombres = fs.readdirSync(path.join(dir, 'cola'));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
    const lista = [];
    for (const n of nombres) {
      const m = /^([0-9a-f]{64})\.json$/.exec(n);
      if (!m) continue;
      try {
        const v = ver(m[1]);
        if (v) lista.push(v);
      } catch { /* ilegible: no está pendiente ni aprobada */ }
    }
    return lista;
  }

  function quitar(id) {
    borrar(resolucion(id));
    borrar(enCola(id));
  }

  const listar = () => todas()
    .filter((v) => v.estado === 'pendiente')
    .map((v) => v.solicitud)
    .sort((a, b) => a.creada.localeCompare(b.creada));

  function pedir(solicitud) {
    const id = validar(solicitud?.id);
    validar(solicitud.base);
    for (const v of todas()) if (v.estado === 'muerta') quitar(v.solicitud.id);
    if (ver(id)) return 'repetida';
    // El tope es aproximado si varios procesos piden a la vez.
    if (listar().length >= MAX_PENDIENTES) return 'llena';
    borrar(resolucion(id)); // huérfana de una entrada ya borrada
    const t = ahora();
    const nueva = {
      ...solicitud,
      creada: new Date(t).toISOString(),
      caduca: new Date(t + CADUCA_PENDIENTE_MS).toISOString(),
    };
    return crear(enCola(id), nueva) ? 'nueva' : 'repetida';
  }

  function sustituir(idViejo, solicitudNueva) {
    validar(idViejo);
    validar(solicitudNueva?.id);
    quitar(idViejo);
    return pedir(solicitudNueva);
  }

  function consumir(id) {
    validar(id);
    const v = ver(id);
    if (v?.estado !== 'aprobada') return null;
    const f = usada(id, v.res.permiso);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    try {
      insistir(() => fs.writeFileSync(f, new Date(ahora()).toISOString(), { flag: 'wx' }));
    } catch (e) {
      if (e.code === 'EEXIST') return null;
      throw e;
    }
    return { aprobacion: v.res.aprobacion };
  }

  const aprobadaPorBase = (base, subagente = null) => todas()
    .find((v) => v.estado === 'aprobada' && v.solicitud.base === base && (v.solicitud.subagente ?? null) === subagente)?.solicitud ?? null;

  const rechazada = (base, sesion) => fs.existsSync(marcaRechazo(base, sesion));

  // Quita una resolución abandonada. Si no lo está, o la retira otro, lanza 'ya-resuelta'.
  function retirar(id, solicitud) {
    let res;
    try { res = leerJson(resolucion(id)); } catch { throw fallo('ya-resuelta'); }
    if (!res) return;
    if (solicitud?.id !== id || vencida(solicitud.caduca) || !abandonada(solicitud, res)) throw fallo('ya-resuelta');
    const marca = /^[0-9a-f]+$/.test(res.marca) ? res.marca : 'sin-marca';
    if (!crear(`${resolucion(id)}.${marca}.retirada`, {})) throw fallo('ya-resuelta');
    borrar(resolucion(id));
  }

  function resolver(id, resultado, { canal } = {}) {
    validar(id);
    if (resultado === 'aprobada' && !firmar) throw fallo('sin-firma');
    const s = leerJson(enCola(id));
    retirar(id, s);
    if (s?.id !== id) throw fallo('no-pendiente');
    if (vencida(s.caduca)) throw fallo('caducada');
    const aprobada = resultado === 'aprobada';
    const t = ahora();
    const aprobacion = {
      canal,
      hora: new Date(t).toISOString(),
      caduca: aprobada ? new Date(t + CADUCA_APROBACION_MS).toISOString() : null,
      archivos: s.archivos,
      incompleta: s.incompleta,
    };
    // Primero se gana la carrera (sin permiso: aún no se puede consumir) y solo después se anota.
    const marca = crypto.randomBytes(16).toString('hex');
    if (!crear(resolucion(id), { resultado, aprobacion, marca })) throw fallo('ya-resuelta');
    const sigueSiendoMia = () => leerJson(resolucion(id))?.marca === marca;
    try {
      const p = leerJson(path.join(dir, 'proyecto.json'));
      registrar(dir, {
        tipo: aprobada ? 'aprobacion' : 'rechazo',
        proyecto: { id: p.id, raiz: p.raiz },
        agente: { herramienta: 'claude', sesion: s.sesion, subagente: s.subagente ?? null, llamada: s.llamada ?? null },
        accion: { herramienta: s.herramienta, cwd: s.cwd, resumen: s.resumen, huella: s.id },
        decision: { resultado: 'pedir', regla: s.regla, motivo: s.motivo, aplicada: aprobada ? 'en_cola' : 'rechazada' },
        reglasHuella: s.reglasHuella,
        aprobacion,
      }, { entrada: s.entrada, sellador });
      if (!sigueSiendoMia()) throw fallo('ya-resuelta'); // tardó tanto que otro la retiró
      if (aprobada) {
        const res = { resultado, aprobacion, marca, permiso: crypto.randomBytes(16).toString('hex') };
        reemplazar(resolucion(id), { ...res, firma: firmar(dir, id, res) });
      } else crear(marcaRechazo(s.base, s.sesion), { base: s.base, sesion: s.sesion, hora: aprobacion.hora });
    } catch (e) {
      if (sigueSiendoMia()) borrar(resolucion(id));
      throw e;
    }
    return { aprobacion };
  }

  return {
    pedir,
    sustituir,
    consumir,
    aprobadaPorBase,
    rechazada,
    listar,
    aprobar: (id, opciones) => resolver(id, 'aprobada', opciones),
    rechazar: (id, opciones) => resolver(id, 'rechazada', opciones),
  };
}

module.exports = { abrir, MAX_PENDIENTES, CADUCA_PENDIENTE_MS, CADUCA_APROBACION_MS };
