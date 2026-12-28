'use strict';
// Huella de una acción: lo que hay que aprobar, incluidos los archivos que la orden nombra.
const fs = require('node:fs');
const path = require('node:path');
const { resolver, dentro } = require('./rutas');
const { ORDENES, CAMBIA_CARPETA, dialectoDe, analizar, posibles, bases, baseDe, ejecutaCodigo, primeraDe,
  subcomandoGit } = require('./ordenes');
const { normalizar, programaLimpio } = require('./entorno');
const { gitSeguro } = require('./gitconfig');
const { sha256, canonico, visible } = require('../estado/texto');

const EXTENSIONES = ['.js', '.mjs', '.cjs', '.ts', '.cmd', '.bat', '.exe', '.ps1', '.sh', '.py'];
const MAX_ARCHIVOS = 500;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_CARPETAS = 5000;
const MAX_PALABRAS = 2000;
const MAX_RUTAS = 4000;
const NO_RECORRE = new Set(['.git', 'ls', 'dir', 'get-childitem', 'gci', 'tree']);
const MANIFIESTOS = { npm: ['package.json'], pnpm: ['package.json'], yarn: ['package.json'], make: ['Makefile', 'GNUmakefile'] };

// ¿Lo que arranca el segmento puede no ser el programa del equipo, o git ejecutar algo por su configuración?
function sospechoso(seg, dialecto, cwd, desde, ctx) {
  const { primera, tal } = primeraDe(seg);
  if (!primera || CAMBIA_CARPETA.has(primera)) return false;
  if (!programaLimpio(primera, dialecto, cwd, ctx)) return true;
  return primera === 'git' && !tal[subcomandoGit(tal)]?.startsWith('-') && !desde.every((d) => gitSeguro(d, ctx));
}

function cubrir(orden, dialecto, cwd, { raiz, usuario, entorno }) {
  const a = analizar(orden, dialecto);
  const memo = new Map();
  const conUsuario = (p, base) => resolver(p, { cwd: base, usuario, msys: dialecto === 'bash', memo });
  // Se lista cada carpeta una sola vez: casi todo lo que se prueba (palabra + extensión) no existe.
  const listas = new Map();
  const puedeHaber = (f) => {
    const nombre = path.basename(f).toLowerCase();
    if (!nombre) return true;
    const dir = path.dirname(f);
    let lista = listas.get(dir.toLowerCase());
    if (lista === undefined) {
      try { lista = new Set(fs.readdirSync(dir).map((n) => n.toLowerCase())); } catch (e) {
        lista = e.code === 'ENOENT' || e.code === 'ENOTDIR' ? new Set() : null;
      }
      listas.set(dir.toLowerCase(), lista);
    }
    return lista === null || lista.has(nombre);
  };
  const estado = (f) => {
    if (!puedeHaber(f)) return null;
    try { return fs.statSync(f); } catch { return null; }
  };
  const desde = bases(a, cwd, conUsuario);
  const motivos = new Set();
  const archivos = new Map(); // ruta en minúsculas -> {ruta, sha256}
  const carpetas = new Set();
  const presupuesto = { archivos: 0, bytes: 0, carpetas: 0 };

  const anotar = (ruta) => {
    const clave = ruta.toLowerCase();
    if (archivos.has(clave)) return 0;
    const st = estado(ruta);
    if (!st?.isFile()) return 0;
    let huella;
    if (st.size > MAX_BYTES) {
      huella = `grande:${st.size}:${st.mtimeMs}`;
      motivos.add('hay archivos demasiado grandes');
    } else {
      try { huella = sha256(fs.readFileSync(ruta)); } catch { huella = 'ilegible'; motivos.add('hay archivos ilegibles'); }
    }
    archivos.set(clave, { ruta, sha256: huella });
    return st.size;
  };

  // En orden de ruta relativa en minúsculas, para que el corte sea siempre el mismo.
  const recorrer = (carpeta) => {
    if (++presupuesto.carpetas > MAX_CARPETAS) { motivos.add('hay demasiados archivos'); return; }
    let entradas;
    try { entradas = fs.readdirSync(carpeta, { withFileTypes: true }); } catch { motivos.add('hay carpetas ilegibles'); return; }
    const clave = (e) => e.name.toLowerCase() + (e.isDirectory() ? '/' : '');
    entradas.sort((x, y) => (clave(x) < clave(y) ? -1 : 1));
    for (const e of entradas) {
      const ruta = path.join(carpeta, e.name);
      if (e.isSymbolicLink()) motivos.add('hay enlaces que no se siguen');
      else if (e.isDirectory()) {
        if (e.name !== '.git' && e.name !== 'node_modules') recorrer(ruta);
      } else if (e.isFile()) {
        const tam = estado(ruta)?.size ?? 0;
        if (presupuesto.archivos >= MAX_ARCHIVOS || presupuesto.bytes + tam > MAX_BYTES) {
          motivos.add('hay demasiados archivos');
          presupuesto.archivos = MAX_ARCHIVOS;
          return;
        }
        presupuesto.archivos += 1;
        presupuesto.bytes += tam;
        anotar(ruta);
      }
    }
  };

  if (desde.recortada) motivos.add('hay demasiados cambios de carpeta');

  let palabras = 0;
  const vistas = new Set(); // carpeta, palabra y cómo se trata: cada combinación una vez
  for (const seg of a.segmentos) {
    const primera = seg[0].v.toLowerCase();
    const cambia = CAMBIA_CARPETA.has(primera);
    const programa = baseDe(seg.find((p) => !/^(sudo|env|call|time|nohup|[A-Za-z_]\w*=.*)$/.test(p.v))?.v ?? '');
    const sinCarpetas = cambia || programa === 'git' || NO_RECORRE.has(programa);
    for (const p of seg) {
      if (++palabras > MAX_PALABRAS) { motivos.add('la orden es demasiado larga'); break; }
      for (const w of posibles(p)) {
        if (w.startsWith('-')) continue;
        for (const base of desde) {
          const clave = `${cambia} ${sinCarpetas} ${base}\n${w}`;
          if (vistas.has(clave)) continue;
          if (vistas.size >= MAX_RUTAS) { motivos.add('la orden es demasiado larga'); break; }
          vistas.add(clave);
          const r = conUsuario(w, base);
          if (!r.abs) continue;
          if (r.abs.startsWith('\\\\')) { motivos.add('hay rutas de red'); continue; }
          const st = estado(r.abs);
          if (st?.isFile()) { anotar(r.abs); continue; }
          if (!cambia) for (const ext of EXTENSIONES) anotar(r.abs + ext);
          if (st?.isDirectory() && !sinCarpetas) {
            if (dentro(r.abs, raiz)) carpetas.add(r.abs);
            else motivos.add('hay carpetas fuera del proyecto');
          }
        }
      }
    }
  }
  for (const programa of a.programas) {
    const nombres = MANIFIESTOS[programa.replace(/\.(cmd|exe|ps1)$/, '')];
    if (!nombres) continue;
    for (const base of desde) {
      // El más cercano: en la carpeta o hacia arriba sin salir del proyecto.
      for (let d = base; ; d = path.dirname(d)) {
        const hallados = nombres.map((n) => path.join(d, n)).filter((f) => estado(f)?.isFile());
        hallados.forEach(anotar);
        if (hallados.length || d.toLowerCase() === raiz.toLowerCase() || !dentro(d, raiz)) break;
      }
    }
  }
  for (const c of [...carpetas].sort()) recorrer(c);

  if (/\$|%[A-Za-z_]\w*%|<\(/.test(orden) || (dialecto === 'bash' && orden.includes('`'))) motivos.add('usa variables o sustituciones');
  if (a.segmentos.flat().some((p) => /[*?]/.test(p.v))) motivos.add('usa comodines');
  const ctx = { raiz, usuario, entorno: normalizar(entorno), memo: new Map(), repos: new Map() };
  if (a.segmentos.some((seg) => ejecutaCodigo(seg) || sospechoso(seg, dialecto, cwd, desde, ctx))) {
    motivos.add('ejecuta código que no se ha listado');
  }

  return {
    archivos: [...archivos.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, v]) => v),
    incompleta: motivos.size ? `cobertura incompleta: ${[...motivos].join('; ')}` : null,
  };
}

function huella(ev, { raiz, proyectoId, usuario, entorno = process.env }) {
  const herramienta = String(ev.tool_name ?? '');
  let entrada = ev.tool_input ?? {};
  if ((herramienta === 'Bash' || herramienta === 'PowerShell') && typeof entrada === 'object') {
    const { description, ...resto } = entrada;
    entrada = resto;
  }
  const pedido = typeof ev.cwd === 'string' && ev.cwd ? ev.cwd : raiz;
  const cwd = resolver(pedido, { cwd: raiz, usuario }).abs ?? pedido;
  const base = sha256(canonico({ herramienta, entrada, cwd, proyecto: proyectoId, sesion: ev.session_id ?? null }));
  const orden = ORDENES.includes(herramienta) && typeof entrada?.command === 'string' ? entrada.command : null;
  // De una herramienta MCP no se sabe qué archivos usa ni qué ejecuta.
  const sinMirar = herramienta.startsWith('mcp__') ? 'cobertura incompleta: no se comprueba lo que hace una herramienta MCP' : null;
  const { archivos, incompleta } = orden
    ? cubrir(orden, dialectoDe(herramienta), cwd, { raiz, usuario, entorno })
    : { archivos: [], incompleta: sinMirar };
  // El subagente va solo en id: la aprobación es de quien la pidió; el rechazo (por base) vale para toda la sesión.
  return { id: sha256(canonico({ base, archivos, subagente: ev.agent_id ?? null })), base, archivos, incompleta: incompleta && visible(incompleta) };
}

// Rutas añadidas, quitadas o con contenido distinto.
function cambios(antes, despues) {
  const mapa = (l) => new Map((l ?? []).map((a) => [a.ruta.toLowerCase(), a]));
  const a = mapa(antes);
  const d = mapa(despues);
  return [...new Set([...a.keys(), ...d.keys()])]
    .filter((k) => a.get(k)?.sha256 !== d.get(k)?.sha256)
    .sort()
    .map((k) => (d.get(k) ?? a.get(k)).ruta);
}

module.exports = { huella, cambios };
