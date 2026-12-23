'use strict';
// Utilidades de prueba. Todo vive en carpetas temporales que se borran al salir.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { sha256 } = require('../estado/texto');
const cola = require('../estado/cola');
const llave = require('../estado/llave');

const REPO = path.join(__dirname, '..');
const HOOK = path.join(REPO, 'hook', 'hook.js');
const DEFECTO = path.join(REPO, 'nucleo', 'defecto.json');
const temporales = [];

process.on('exit', () => {
  for (const d of temporales) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* queda en TEMP */ }
  }
});

function carpetaTemporal() {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tb-')));
  temporales.push(d);
  return d;
}

const escribirJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));

// Reescribe proyecto.json (con cambios) y actualiza indice.json.
function guardarProyecto(p, cambios = {}) {
  const f = path.join(p.dir, 'proyecto.json');
  const actual = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  const nuevo = { ...actual, ...cambios };
  escribirJson(f, nuevo);
  const fi = path.join(p.datos, 'indice.json');
  const indice = fs.existsSync(fi) ? JSON.parse(fs.readFileSync(fi, 'utf8')) : {};
  indice[nuevo.id] = firmante.firmarProyecto(nuevo.id, fs.readFileSync(f));
  escribirJson(fi, indice);
  return nuevo;
}

// Clave fija de prueba (semilla conocida): así también firma un proceso hijo.
const privateKey = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.alloc(32, 7)]), format: 'der', type: 'pkcs8' });
const firmante = llave.crearFirmante({ privateKey, publicKey: crypto.createPublicKey(privateKey) });
const FRASE = 'frase de pruebas';
// La misma llave para todas, abierta con FRASE. Cifrarla cuesta a propósito: se hace una vez por proceso.
let bytesLlave = null;
function ponerLlave(datos) {
  fs.mkdirSync(datos, { recursive: true });
  if (bytesLlave) { fs.writeFileSync(llave.archivo(datos), bytesLlave); return; }
  fs.rmSync(llave.archivo(datos), { force: true });
  llave.crear(datos, FRASE, { privateKey, publicKey: crypto.createPublicKey(privateKey) });
  bytesLlave = fs.readFileSync(llave.archivo(datos));
}
// La cola tal como la abre quien sabe la frase: puede aprobar.
const abrirCola = (dir, opciones = {}) => cola.abrir(dir, { firmar: firmante.firmar, ...opciones });

// opciones: { modo = 'controlar', reglas (objeto entero), datos, extra (campos de proyecto.json) }
function proyecto(opciones = {}) {
  const datos = opciones.datos ?? carpetaTemporal();
  const raiz = carpetaTemporal();
  const usuario = carpetaTemporal();
  const id = sha256(raiz.toLowerCase()).slice(0, 16);
  const dir = path.join(datos, 'proyectos', id);
  for (const c of ['cola', 'resoluciones', 'rechazadas', 'usadas', 'eventos', 'copias']) {
    fs.mkdirSync(path.join(dir, c), { recursive: true });
  }
  let reglas = opciones.reglas;
  if (!reglas) {
    reglas = fs.existsSync(DEFECTO)
      ? JSON.parse(fs.readFileSync(DEFECTO, 'utf8'))
      : { version: 1, porDefecto: 'pedir', secretos: [], reglas: [] };
    reglas.modo = opciones.modo ?? 'controlar';
  }
  const fr = path.join(dir, 'reglas.json');
  escribirJson(fr, reglas);
  const reglasHuella = sha256(fs.readFileSync(fr));
  const p = { datos, raiz, usuario, dir };
  ponerLlave(datos);
  guardarProyecto(p, {
    id, raiz, nombre: path.basename(raiz), usuario, instalado: new Date().toISOString(),
    node: process.execPath, cmd: 'C:\\Windows\\System32\\cmd.exe', claude: null,
    reglasHuella, huellas: { [fr]: reglasHuella }, bloqueAjustes: {}, originalAjustes: null, instaladoAjustes: null,
    ...opciones.extra,
  });
  return p;
}

// Evento PreToolUse. extra.cwd es obligatorio; el resto de extra pisa los campos.
function evento(tool, input, extra = {}) {
  if (!extra.cwd) throw new Error('evento(): falta extra.cwd');
  return {
    hook_event_name: 'PreToolUse', session_id: 'sesion-prueba',
    tool_use_id: `toolu_${crypto.randomBytes(8).toString('hex')}`,
    tool_name: tool, tool_input: input, ...extra,
  };
}

// Lanza hook/hook.js del repo. evento: objeto, o string/Buffer tal cual. env se suma a process.env.
function correrHook(dir, ev, env = {}) {
  const input = typeof ev === 'string' || Buffer.isBuffer(ev) ? ev : JSON.stringify(ev);
  const r = spawnSync(process.execPath, [HOOK, dir], { input, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 20000 });
  let salida = null;
  let aviso = null;
  try { ({ hookSpecificOutput: salida = null, systemMessage: aviso = null } = JSON.parse(r.stdout)); } catch { /* sin JSON */ }
  return {
    codigo: r.status, aviso, stdout: r.stdout, stderr: r.stderr,
    decision: salida?.permissionDecision ?? null, motivo: salida?.permissionDecisionReason ?? null,
  };
}

module.exports = { FRASE, ponerLlave, abrirCola, firmante, carpetaTemporal, proyecto, guardarProyecto, evento, correrHook, REPO };
