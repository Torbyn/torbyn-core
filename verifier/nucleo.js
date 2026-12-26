// Comprueba un archivo de recibos de Torbyn. Sin red, sin Torbyn y sin fiarse del equipo que lo hizo. El formato está en FORMATO.md.
// Este mismo texto va dentro de verificar.html y lo usa verificar.mjs. Está escrito aparte del código que firma, a propósito.
const FORMATO_ARCHIVO = 'torbyn.recibos/1';
const FORMATO = 'torbyn.recibo-accion/1';
const DOMINIO = 'torbyn-recibo-accion/1\n';
const PARTES = ['accion', 'contexto', 'decision', 'interno', 'publico'];
const PRIMERO = '0'.repeat(64);
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const SPKI = '3059301306072a8648ce3d020106082a8648ce3d03010703420004';
const MAX = { bytes: 64 * 1024 * 1024, hondo: 24, texto: 200000 };

class Mal extends Error { constructor(porque, donde = null) { super(porque); this.porque = porque; this.donde = donde; } }

// Un PDF exportado por Torbyn lleva dentro el archivo de recibos, sin comprimir (FORMATO.md, «Dentro de un PDF»). Se saca ese y nada más: el dibujo del PDF no se mira.
const empieza = (b, ...x) => x.every((v, i) => b[i] === v);
function sacarDelPdf(b) {
  if (b.length > MAX.bytes) throw new Mal('grande');
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  const hay = [...s.matchAll(/\n[0-9]{1,9} 0 obj\n<<\/Type \/EmbeddedFile \/Subtype \/application#2Fjson \/Params <<\/Size ([0-9]{1,9})>> \/Length ([0-9]{1,9})>>\nstream\n/g)];
  if (hay.length !== 1 || hay[0][1] !== hay[0][2]) throw new Mal('pdf');
  const desde = hay[0].index + hay[0][0].length;
  const hasta = desde + Number(hay[0][2]);
  if (!s.startsWith('\nendstream\nendobj\n', hasta)) throw new Mal('pdf');
  return b.subarray(desde, hasta);
}

// JSON sin segundas lecturas: rechaza claves repetidas, decimales, medios caracteres y lo que sobre. JSON.parse se queda con la última clave repetida.
function leerJson(bytes) {
  if (bytes.length > MAX.bytes) throw new Mal('grande');
  let s;
  try { s = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { throw new Mal('json'); }
  let i = 0;
  const mal = () => { throw new Mal('json'); };
  const hueco = () => { while (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r') i += 1; };
  const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
  function texto() {
    if (s[i] !== '"') mal();
    i += 1;
    let r = '';
    for (;;) {
      const c = s[i];
      if (c === undefined || c < ' ') mal();
      i += 1;
      if (c === '"') break;
      if (c !== '\\') { r += c; continue; }
      const e = s[i];
      i += 1;
      if (e === 'u') { const h = s.slice(i, i + 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) mal(); r += String.fromCharCode(parseInt(h, 16)); i += 4; } else if (Object.hasOwn(ESCAPES, e ?? '')) r += ESCAPES[e]; else mal();
    }
    if (r.length > MAX.texto || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(r)) mal();
    return r;
  }
  function valor(hondo) {
    if (hondo > MAX.hondo) mal();
    hueco();
    const c = s[i];
    if (c === '"') return texto();
    if (c === '{') {
      const o = Object.create(null);
      i += 1; hueco();
      if (s[i] === '}') { i += 1; return o; }
      for (;;) {
        hueco();
        const k = texto();
        if (Object.hasOwn(o, k)) mal();
        hueco();
        if (s[i] !== ':') mal();
        i += 1;
        o[k] = valor(hondo + 1);
        hueco();
        if (s[i] === ',') { i += 1; continue; }
        if (s[i] === '}') { i += 1; return o; }
        mal();
      }
    }
    if (c === '[') {
      const l = [];
      i += 1; hueco();
      if (s[i] === ']') { i += 1; return l; }
      for (;;) {
        l.push(valor(hondo + 1));
        hueco();
        if (s[i] === ',') { i += 1; continue; }
        if (s[i] === ']') { i += 1; return l; }
        mal();
      }
    }
    for (const [t, v] of [['true', true], ['false', false], ['null', null]]) if (s.startsWith(t, i)) { i += t.length; return v; }
    const m = /^-?(?:0|[1-9][0-9]*)(?![0-9.eE])/.exec(s.slice(i, i + 24));
    if (!m || m[0] === '-0' || !Number.isSafeInteger(Number(m[0]))) mal();
    i += m[0].length;
    return Number(m[0]);
  }
  const v = valor(0);
  hueco();
  if (i !== s.length) mal();
  return v;
}

function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
const deHex = (h) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const aHex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (s) => new TextEncoder().encode(s);
const sha256 = async (b) => aHex(new Uint8Array(await crypto.subtle.digest('SHA-256', b)));
function deBase64(s, largo) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  let b;
  try { b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); } catch { return null; }
  return b.length === largo && btoa(String.fromCharCode(...b)) === s ? b : null;
}
const esHex = (v, n) => typeof v === 'string' && v.length === n && /^[0-9a-f]+$/.test(v);
const exacto = (o, ...claves) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).sort().join() === claves.sort().join();
const esNumero = (n) => Number.isSafeInteger(n) && n >= 1;

async function abrirClave(k) {
  if (!exacto(k, 'algoritmo', 'id', 'publica') || k.algoritmo !== 'ES256') throw new Mal('formato');
  const der = deBase64(k.publica, 91);
  if (!der || !aHex(der).startsWith(SPKI) || await sha256(der) !== k.id) throw new Mal('formato');
  try { return await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); } catch { throw new Mal('formato'); }
}

function mirarForma(r) {
  if (!exacto(r, 'cuerpo', 'firma', 'abierto')) throw new Mal('formato');
  const c = r.cuerpo;
  const n = c?.numero;
  if (!exacto(c, 'formato', 'numero', 'anterior', 'hora', 'clave', 'compromisos', ...(n === 1 ? ['inicio'] : [])) || c.formato !== FORMATO || !esNumero(n) || !esHex(c.anterior, 64) || !esHex(c.clave, 64) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(c.hora)) throw new Mal('formato', n);
  if ((n === 1) !== (c.anterior === PRIMERO) || !exacto(c.compromisos, ...PARTES) || PARTES.some((p) => !esHex(c.compromisos[p], 64))) throw new Mal('formato', n);
  if (n === 1) {
    const a = c.inicio?.anterior;
    if (!exacto(c.inicio, 'motivo', 'anterior') || typeof c.inicio.motivo !== 'string' || (a !== null && (!exacto(a, 'clave', 'numero', 'huella') || !esHex(a.clave, 64) || !(a.numero === null ? a.huella === null : esNumero(a.numero) && esHex(a.huella, 64))))) throw new Mal('formato', n);
  }
  if (r.abierto === null || typeof r.abierto !== 'object' || Object.keys(r.abierto).some((p) => !PARTES.includes(p) || !exacto(r.abierto[p], 'sal', 'valor') || !esHex(r.abierto[p].sal, 64))) throw new Mal('formato', n);
}

// archivo: Uint8Array. conocidas: huellas de clave (64 hex) que quien comprueba consiguió por otro lado. ultimo: {numero, huella} que ya tuviera de esa clave.
// -> {veredicto: 'valido' | 'alterado' | 'clave-desconocida' | 'ilegible', porque, donde, clase, claves, recibos, huecos, reloj, hasta}
//   valido: nada se cambió desde que se firmó, y las claves son las que se dieron por conocidas. No dice que lo anotado sea verdad.
async function verificar(archivo, { conocidas = [], ultimo = null } = {}) {
  const base = { pdf: false, porque: null, donde: null, clase: null, claves: [], recibos: [], huecos: [], reloj: [], hasta: [] };
  if (!globalThis.crypto?.subtle) return { ...base, veredicto: 'ilegible', porque: 'navegador' };
  let x;
  try {
    if (empieza(archivo, 0x89, 0x50, 0x4e, 0x47) || empieza(archivo, 0xff, 0xd8, 0xff)) throw new Mal('imagen');
    base.pdf = empieza(archivo, 0x25, 0x50, 0x44, 0x46, 0x2d);
    x = leerJson(base.pdf ? sacarDelPdf(archivo) : archivo);
    if (x?.formato !== FORMATO_ARCHIVO) throw new Mal('no-es');
  } catch (e) { if (e instanceof Mal) return { ...base, veredicto: 'ilegible', porque: e.porque }; throw e; }
  const r = { ...base };
  try {
    if (!exacto(x, 'formato', 'clase', 'exportado', 'claves', 'recibos') || !['recibo', 'historial'].includes(x.clase) || !Array.isArray(x.claves) || !Array.isArray(x.recibos) || !x.recibos.length || !x.claves.length) throw new Mal('formato');
    r.clase = x.clase;
    const llaves = new Map();
    for (const k of x.claves) { const llave = await abrirClave(k); if (llaves.has(k.id)) throw new Mal('formato'); llaves.set(k.id, llave); }
    r.claves = [...llaves.keys()];
    const finales = new Map(); // clave -> último {numero, huella, hora}
    let anterior = null;
    for (const recibo of x.recibos) {
      mirarForma(recibo);
      const { cuerpo: c, firma, abierto } = recibo;
      const llave = llaves.get(c.clave);
      if (!llave) throw new Mal('formato', c.numero);
      const f = deBase64(firma, 64);
      const mensaje = bytes(`${DOMINIO}${canonico(c)}`);
      if (!f || BigInt(`0x${aHex(f.subarray(32))}`) > N / 2n || !await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, llave, f, mensaje)) throw new Mal('firma', c.numero);
      const huella = await sha256(mensaje);
      for (const [parte, { sal, valor }] of Object.entries(abierto)) if (await sha256(bytes(`${DOMINIO}parte=${parte}\nsal=${sal}\n${canonico(valor)}`)) !== c.compromisos[parte]) throw new Mal('contenido', c.numero);
      const antes = finales.get(c.clave);
      if (antes && anterior.clave !== c.clave) throw new Mal('orden', c.numero);
      if (antes && c.numero <= antes.numero) throw new Mal(c.numero === antes.numero ? 'repetido' : 'orden', c.numero);
      if (antes && c.numero === antes.numero + 1 && c.anterior !== antes.huella) throw new Mal('enlace', c.numero);
      if (antes && c.numero > antes.numero + 1) r.huecos.push({ clave: c.clave, desde: antes.numero + 1, hasta: c.numero - 1 });
      if (!antes && x.clase === 'historial' && c.numero > 1) r.huecos.push({ clave: c.clave, desde: 1, hasta: c.numero - 1 });
      if (antes && c.hora < antes.hora) r.reloj.push(c.numero);
      // Una cadena que sigue a otra tiene que encajar con cómo acabó la anterior.
      const a = c.numero === 1 ? c.inicio.anterior : null;
      const previa = a && finales.get(a.clave);
      if (previa && a.numero !== null) {
        if (a.numero < previa.numero || (a.numero === previa.numero && a.huella !== previa.huella)) throw new Mal('enlace', c.numero);
        if (a.numero > previa.numero && x.clase === 'historial') r.huecos.push({ clave: a.clave, desde: previa.numero + 1, hasta: a.numero });
      }
      anterior = c;
      finales.set(c.clave, { numero: c.numero, huella, hora: c.hora });
      if (ultimo && ultimo.numero === c.numero && ultimo.clave === c.clave && ultimo.huella !== huella) throw new Mal('otro', c.numero);
      r.recibos.push({ numero: c.numero, hora: c.hora, clave: c.clave, huella, inicio: c.inicio ?? null, partes: Object.fromEntries(Object.entries(abierto).map(([p, v]) => [p, v.valor])) });
    }
    r.hasta = [...finales].map(([clave, u]) => ({ clave, numero: u.numero, huella: u.huella }));
    if (ultimo && x.clase === 'historial' && (finales.get(ultimo.clave)?.numero ?? 0) < ultimo.numero) throw new Mal('recorte', ultimo.numero);
    if (x.clase === 'historial' && r.huecos.length) throw new Mal('falta', r.huecos[0].desde);
  } catch (e) {
    if (!(e instanceof Mal)) throw e;
    return { ...r, recibos: [], veredicto: 'alterado', porque: e.porque, donde: e.donde };
  }
  const buenas = new Set(conocidas.map((h) => String(h).toLowerCase().replace(/[^0-9a-f]/g, '')));
  return { ...r, veredicto: r.claves.every((k) => buenas.has(k)) ? 'valido' : 'clave-desconocida' };
}
/* fin */
