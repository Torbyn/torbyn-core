'use strict';
// La llave de la persona. <datos>/llave.json guarda la clave pública Ed25519 y la privada cifrada con su frase
// secreta (scrypt + AES-256-GCM). Con la pública, el hook comprueba dos cosas:
//   - que cada aprobación la firmó quien sabe la frase;
//   - que proyecto.json (y con él, el modo y las reglas) es el que esa persona dio por bueno.
// No es una barrera del sistema: un programa con la misma cuenta de Windows puede cambiar este archivo o el propio hook.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { canonico, sha256 } = require('./texto');

const FORMATO = 'torbyn.llave/1';
const MINIMO_FRASE = 10;
// Unos 128 MB y varias décimas de segundo por intento: el archivo se puede leer, y probar frases tiene que costar.
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

const fallo = (codigo, mensaje) => Object.assign(new Error(mensaje), { codigo });
const archivo = (datos) => path.join(datos, 'llave.json');
const datosDe = (dir) => path.resolve(dir, '..', '..');
const cifrador = (frase, sal) => crypto.scryptSync(String(frase).normalize('NFC'), sal, 32, SCRYPT);

// null si no está o no se entiende.
function leer(datos) {
  for (let intento = 0; ; intento++) {
    try {
      const l = JSON.parse(fs.readFileSync(archivo(datos), 'utf8'));
      return l?.formato === FORMATO && typeof l.publica === 'string' ? l : null;
    } catch (e) {
      if (intento >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) return null;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

// Lo que se enseña a la persona para que pueda notar que alguien cambió su llave.
const huella = (publica) => sha256(Buffer.from(publica, 'base64')).slice(0, 16).match(/.{4}/g).join('-');

const loDeAprobacion = (dir, id, { permiso, aprobacion }) => Buffer.from(canonico({
  que: 'torbyn.aprobacion/2', proyecto: path.basename(dir), id, permiso, hora: aprobacion?.hora, caduca: aprobacion?.caduca, canal: aprobacion?.canal,
}));
const loDeProyecto = (id, bytes) => Buffer.from(canonico({ que: 'torbyn.proyecto/1', id, sha256: sha256(bytes) }));

// {publica, huella, firmar(dir, id, resolucion), firmarProyecto(id, bytes)}. La privada no sale de aquí.
function crearFirmante({ publicKey, privateKey }) {
  const publica = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const firma = (dato) => crypto.sign(null, dato, privateKey).toString('base64');
  return {
    publica,
    huella: huella(publica),
    firmar: (dir, id, res) => firma(loDeAprobacion(dir, id, res)),
    firmarProyecto: (id, bytes) => firma(loDeProyecto(id, bytes)),
  };
}

// Crea la llave. Nunca pisa una que ya exista. par: solo para pruebas.
function crear(datos, frase, par = crypto.generateKeyPairSync('ed25519')) {
  if (String(frase).normalize('NFC').length < MINIMO_FRASE) throw fallo('frase-corta', `La frase secreta necesita ${MINIMO_FRASE} caracteres o más.`);
  const firmante = crearFirmante(par);
  const sal = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cifrador(frase, sal), iv);
  const privada = Buffer.concat([c.update(par.privateKey.export({ type: 'pkcs8', format: 'der' })), c.final()]);
  const b64 = (b) => b.toString('base64');
  fs.mkdirSync(datos, { recursive: true });
  fs.writeFileSync(archivo(datos), JSON.stringify({
    formato: FORMATO, publica: firmante.publica, sal: b64(sal), iv: b64(iv), sello: b64(c.getAuthTag()), privada: b64(privada),
  }, null, 2), { flag: 'wx' });
  return firmante;
}

// Abre la llave con la frase, o lanza.
function abrir(datos, frase) {
  const l = leer(datos);
  if (!l) throw fallo('sin-llave', `Falta ${archivo(datos)} o está dañado.`);
  let privateKey;
  try {
    const de = (k) => Buffer.from(l[k], 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', cifrador(frase, de('sal')), de('iv'), { authTagLength: 16 });
    d.setAuthTag(de('sello'));
    privateKey = crypto.createPrivateKey({ key: Buffer.concat([d.update(de('privada')), d.final()]), format: 'der', type: 'pkcs8' });
  } catch {
    throw fallo('frase', 'La frase secreta no es correcta.');
  }
  const firmante = crearFirmante({ privateKey, publicKey: crypto.createPublicKey(privateKey) });
  if (firmante.publica !== l.publica) throw fallo('alterado', `${archivo(datos)} está cambiado: su parte pública no es la tuya.`);
  return firmante;
}

function vale(datos, dato, firma) {
  const l = leer(datos);
  if (!l || typeof firma !== 'string') return false;
  try {
    const clave = crypto.createPublicKey({ key: Buffer.from(l.publica, 'base64'), format: 'der', type: 'spki' });
    return clave.asymmetricKeyType === 'ed25519' && crypto.verify(null, dato, clave, Buffer.from(firma, 'base64'));
  } catch { return false; }
}
const firmaValida = (dir, id, res) => vale(datosDe(dir), loDeAprobacion(dir, id, res), res?.firma);
const proyectoValido = (datos, id, bytes, firma) => vale(datos, loDeProyecto(id, bytes), firma);

module.exports = { FORMATO, MINIMO_FRASE, archivo, leer, huella, crear, abrir, crearFirmante, firmaValida, proyectoValido };
