const T = {
  es: {
    titulo: 'Comprueba un recibo de Torbyn', intro: 'Todo ocurre en este navegador. La página no puede conectarse a internet y no le pregunta nada a Torbyn.', archivo: 'Archivo de recibos (.json o .pdf)',
    clave: 'Clave de quien lo firmó', claveNota: 'Son 64 letras y números. Pídesela a esa persona por otro lado: en persona, por teléfono o en el panel de su empresa. Si la copias del mismo archivo, no prueba nada. Si hay varias, sepáralas con comas.',
    mas: 'Ya tenía un recibo posterior', ultimo: 'Número del último recibo que conoces', huella: 'Su huella', ultimoNota: 'Sirve para notar si alguien borró los últimos recibos de un historial.',
    queSi: 'Qué demuestra', si: 'Que la clave que has escrito firmó esos registros, en ese orden, y que nadie los cambió después.', queNo: 'Qué no demuestra',
    no: 'Quién estaba delante de la computadora, que su reloj estuviera en hora, ni que el agente dijera la verdad sobre lo que hizo. Quien controle del todo esa cuenta de Windows puede hacer que se firme algo falso.',
    v: { valido: 'Válido', alterado: 'Alterado', 'clave-desconocida': 'Clave desconocida', ilegible: 'No se puede leer' },
    d: {
      valido: 'Nadie ha cambiado nada desde que se firmó, y la clave es la que has escrito.', alterado: 'No es como se firmó, o falta algo. No te fíes de este archivo.',
      'clave-desconocida': 'Las firmas encajan con la clave que viene en el archivo, pero no es una que hayas escrito. Cualquiera puede hacer un archivo así con una clave suya.', ilegible: 'No es un archivo de recibos de Torbyn, o está roto.',
    },
    p: {
      firma: 'La firma no corresponde a lo que dice el recibo', contenido: 'Lo que se enseña no es lo que se firmó', enlace: 'No encaja con el recibo anterior', repetido: 'Hay un recibo repetido', orden: 'Los recibos no están en orden', falta: 'Falta un recibo',
      recorte: 'Faltan recibos del final', otro: 'Este recibo no es el que tú conocías con ese número', formato: 'El recibo está incompleto o tiene algo que no debería', json: 'El archivo está dañado', pdf: 'Este PDF no lleva dentro un recibo firmado. Si alguien lo volvió a guardar con otro programa, pide el original o el JSON', imagen: 'Una imagen no se puede comprobar. Pide el JSON o el PDF original', 'no-es': 'No es un archivo de recibos de Torbyn', grande: 'El archivo es demasiado grande', navegador: 'Este navegador no puede comprobar firmas. Prueba con otro',
    },
    n: 'Recibo n.º', hora: 'Hora de esa computadora', proyecto: 'Proyecto', tipo: 'Tipo', paso: 'Qué pasó', archivoDe: 'Archivo', lineas: 'Líneas', regla: 'Regla', pidio: 'Pidió', donde: 'Carpeta', motivo: 'Por qué', laHuella: 'Huella', claves: 'Clave del archivo',
    sueltos: 'Este archivo no trae los recibos', a: 'a', yEsNormal: 'Es normal si solo te dieron algunos.', reloj: 'El reloj de esa computadora fue hacia atrás en el recibo', delPdf: 'Esto es lo que se firmó, sacado de dentro del PDF. El dibujo del PDF no se comprueba: si dice otra cosa, no te fíes de él.', cerrado: 'Sin abrir: quien lo exportó decidió no enseñarlo.', recorte: 'Si alguien borró los últimos recibos, aquí no se puede saber sin conocer uno posterior.', yMas: 'recibos más, también comprobados.', nueva: 'Empieza una cadena nueva',
    pasos: { pasada: 'Torbyn la dejó pasar', pasada_con_aprobacion: 'Pasó con la aprobación de la persona', solo_registrada: 'Pasó: solo se observaba', en_cola: 'Quedó esperando permiso', cola_llena: 'Negada: había demasiadas esperando', bloqueada: 'Bloqueada', rechazada: 'Negada otra vez', ejecutada: 'El agente dice que terminó', fallo: 'El agente dice que terminó con error', aprobacion: 'La persona la aprobó', rechazo: 'La persona la negó', ajustes: 'Cambiaron los ajustes' },
    clases: { Archivo: 'Archivo', Orden: 'Orden', Red: 'Red', Ajustes: 'Ajustes', Otro: 'Otro' }, sello: 'Sello de Torbyn: recibo válido',
  },
  en: {
    titulo: 'Check a Torbyn receipt', intro: 'Everything happens in this browser. The page cannot connect to the internet and asks Torbyn nothing.', archivo: 'Receipt file (.json or .pdf)',
    clave: 'Key of whoever signed it', claveNota: '64 letters and numbers. Ask that person for it another way: face to face, by phone or in their company panel. Copied from the same file, it proves nothing. If there are several, separate them with commas.',
    mas: 'I already had a later receipt', ultimo: 'Number of the last receipt you know', huella: 'Its fingerprint', ultimoNota: 'It reveals whether someone deleted the last receipts of a history.',
    queSi: 'What it proves', si: 'That the key you typed signed those records, in that order, and that nobody changed them afterwards.', queNo: 'What it does not prove',
    no: 'Who was at the computer, that its clock was right, or that the agent told the truth about what it did. Whoever fully controls that Windows account can get something false signed.',
    v: { valido: 'Valid', alterado: 'Altered', 'clave-desconocida': 'Unknown key', ilegible: 'Cannot be read' },
    d: {
      valido: 'Nobody has changed anything since it was signed, and the key is the one you typed.', alterado: 'It is not as it was signed, or something is missing. Do not trust this file.',
      'clave-desconocida': 'The signatures match the key inside the file, but it is not one you typed. Anyone can make a file like this with a key of their own.', ilegible: 'This is not a Torbyn receipt file, or it is broken.',
    },
    p: {
      firma: 'The signature does not match what the receipt says', contenido: 'What is shown is not what was signed', enlace: 'It does not follow from the previous receipt', repetido: 'A receipt is repeated', orden: 'The receipts are out of order', falta: 'A receipt is missing',
      recorte: 'Receipts are missing at the end', otro: 'This receipt is not the one you knew by that number', formato: 'The receipt is incomplete or has something it should not', json: 'The file is damaged', pdf: 'This PDF does not carry a signed receipt inside. If someone saved it again with another program, ask for the original or the JSON', imagen: 'An image cannot be verified. Ask for the JSON or the original PDF', 'no-es': 'This is not a Torbyn receipt file', grande: 'The file is too large', navegador: 'This browser cannot check signatures. Try another one',
    },
    n: 'Receipt no.', hora: 'Time on that computer', proyecto: 'Project', tipo: 'Type', paso: 'What happened', archivoDe: 'File', lineas: 'Lines', regla: 'Rule', pidio: 'Asked for', donde: 'Folder', motivo: 'Why', laHuella: 'Fingerprint', claves: 'Key in the file',
    sueltos: 'This file does not include receipts', a: 'to', yEsNormal: 'That is normal if you were only given some.', reloj: 'That computer’s clock went backwards at receipt', delPdf: 'This is what was signed, taken from inside the PDF. The drawing in the PDF is not verified: if it says something else, do not trust it.', cerrado: 'Not opened: whoever exported it chose not to show it.', recorte: 'If someone deleted the last receipts, it cannot be known here without a later one.', yMas: 'more receipts, also checked.', nueva: 'A new chain starts',
    pasos: { pasada: 'Torbyn let it through', pasada_con_aprobacion: 'Went through with the person’s approval', solo_registrada: 'Went through: only observing', en_cola: 'Left waiting for permission', cola_llena: 'Denied: too many waiting', bloqueada: 'Blocked', rechazada: 'Denied again', ejecutada: 'The agent says it finished', fallo: 'The agent says it finished with an error', aprobacion: 'The person approved it', rechazo: 'The person denied it', ajustes: 'Settings changed' },
    clases: { Archivo: 'File', Orden: 'Command', Red: 'Network', Ajustes: 'Settings', Otro: 'Other' }, sello: 'Torbyn seal: valid receipt',
  },
};
const MAX_VISTOS = 200;
const $ = (id) => document.getElementById(id);
let idioma = /^es\b/i.test(navigator.language) ? 'es' : 'en';
let bytesDe = null;
let turno = 0;
const el = (que, clase, ...hijos) => { const e = document.createElement(que); if (clase) e.className = clase; e.append(...hijos.filter((h) => h !== null && h !== undefined && h !== false)); return e; };
// Lo del archivo entra como texto, con lo invisible a la vista: no puede esconder ni dar la vuelta a nada.
const ver = (v) => String(v ?? '').replace(/(?![\n ])[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);

function textos() {
  document.documentElement.lang = idioma;
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = T[idioma][e.dataset.t]; });
  document.querySelectorAll('[data-idioma]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.idioma === idioma)));
}
function uno(r, t) {
  const p = r.partes.publico;
  const filas = [[t.hora, r.hora]];
  if (p) filas.push([t.proyecto, p.proyecto], [t.tipo, t.clases[p.clase] ?? p.clase], [t.paso, t.pasos[p.paso] ?? p.paso], [t.archivoDe, p.archivo], [t.lineas, p.mas || p.menos ? `+${p.mas} −${p.menos}` : null], [t.regla, p.regla]);
  if (r.partes.accion) filas.push([t.pidio, `${r.partes.accion.herramienta ?? ''} ${r.partes.accion.resumen ?? ''}`], [t.donde, r.partes.accion.cwd]);
  if (r.partes.decision?.decision?.motivo) filas.push([t.motivo, r.partes.decision.decision.motivo]);
  filas.push([t.laHuella, r.huella]);
  return el('article', '', el('strong', '', `${t.n} ${r.numero}`), r.inicio && el('p', '', `${t.nueva}.`), !p && el('p', '', t.cerrado), el('dl', '', ...filas.filter(([, v]) => v !== null && v !== undefined && v !== '').flatMap(([k, v]) => [el('dt', '', k), el('dd', '', ver(v))])));
}
async function pintar() {
  const mio = ++turno;
  const t = T[idioma];
  if (!bytesDe) return;
  const conocidas = $('clave').value.split(/[,;\n]+/).map((x) => x.toLowerCase().replace(/[^0-9a-f]/g, '')).filter((x) => x.length === 64);
  const n = Number($('ultimo').value.replace(/\D/g, ''));
  const h = $('huella').value.toLowerCase().replace(/[^0-9a-f]/g, '');
  const r = await verificar(bytesDe, { conocidas, ultimo: conocidas.length === 1 && n > 0 && h.length === 64 ? { clave: conocidas[0], numero: n, huella: h } : null });
  if (mio !== turno) return;
  const notas = r.pdf && r.recibos.length ? [t.delPdf] : [];
  if (r.veredicto === 'valido' || r.veredicto === 'clave-desconocida') {
    for (const x of r.huecos.slice(0, 20)) notas.push(`${t.sueltos} ${x.desde}${x.hasta > x.desde ? ` ${t.a} ${x.hasta}` : ''}. ${t.yEsNormal}`);
    for (const x of r.reloj.slice(0, 20)) notas.push(`${t.reloj} ${x}.`);
    if (r.clase === 'historial') notas.push(t.recorte);
  }
  const papel = el('div', 'papel', el('h2', '', t.v[r.veredicto]), el('p', '', t.d[r.veredicto]), r.porque && el('p', '', `${t.p[r.porque] ?? r.porque}${r.donde ? ` (${t.n} ${r.donde})` : ''}.`), ...notas.map((x) => el('p', '', x)),
    r.veredicto === 'clave-desconocida' && el('p', '', `${t.claves}: ${r.claves.join(', ')}`), ...r.recibos.slice(-MAX_VISTOS).reverse().map((x) => uno(x, t)), r.recibos.length > MAX_VISTOS && el('p', '', `${r.recibos.length - MAX_VISTOS} ${t.yMas}`));
  // El sello, solo con el veredicto bueno.
  const sello = r.veredicto === 'valido' ? Object.assign(new Image(70, 90), { className: 'sello', src: SELLO, alt: t.sello }) : null;
  $('resultado').className = r.veredicto;
  $('resultado').replaceChildren(...[sello, sello ? papel : el('div', 'solo', papel)].filter(Boolean));
}
document.querySelectorAll('[data-idioma]').forEach((b) => b.addEventListener('click', () => { idioma = b.dataset.idioma; textos(); pintar(); }));
$('archivo').addEventListener('change', async () => { const [f] = $('archivo').files; bytesDe = f ? new Uint8Array(await f.arrayBuffer()) : null; $('resultado').replaceChildren(); pintar(); });
for (const id of ['clave', 'ultimo', 'huella']) $(id).addEventListener('input', pintar);
$('datos').addEventListener('submit', (e) => e.preventDefault());
textos();
