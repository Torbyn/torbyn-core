'use strict';
// Junta la página en un solo archivo, verificar.html, que funciona sin conexión y sin nada al lado.   node verifier/hacer.js
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const leer = (...n) => fs.readFileSync(path.join(__dirname, ...n), 'utf8').replaceAll('\r\n', '\n');
const huella = (s) => crypto.createHash('sha256').update(s).digest('base64');
function pagina() {
  const css = leer('pagina.css');
  const sello = `data:image/svg+xml;base64,${Buffer.from(leer('sello.svg')).toString('base64')}`;
  const js = `'use strict';\n${leer('nucleo.js')}\nconst SELLO = '${sello}';\n${leer('pagina.js')}`;
  const partes = { '@GUION@': huella(js), '@ESTILO@': huella(css), '@CSS@': css, '@JS@': js };
  return leer('pagina.html').replace(/@(GUION|ESTILO|CSS|JS)@/g, (x) => partes[x]);
}
module.exports = { pagina };
if (require.main === module) fs.writeFileSync(path.join(__dirname, 'verificar.html'), pagina());
