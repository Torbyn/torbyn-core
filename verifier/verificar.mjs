// node verificar.mjs recibo.json [huella-de-la-clave]. Lo mismo que verificar.html, en la terminal. Sale con 0 válido, 1 alterado, 2 clave desconocida, 3 no se entiende.
import fs from 'node:fs';

const { verificar } = new Function(`${fs.readFileSync(new URL('./nucleo.js', import.meta.url), 'utf8')};return { verificar };`)();
const [archivo, ...conocidas] = process.argv.slice(2);
if (!archivo) { console.error('Uso: node verificar.mjs recibo.json [huella-de-la-clave]'); process.exit(3); }
const r = await verificar(new Uint8Array(fs.readFileSync(archivo)), { conocidas });
console.log(JSON.stringify(r, null, 1));
process.exitCode = { valido: 0, alterado: 1, 'clave-desconocida': 2, ilegible: 3 }[r.veredicto];
