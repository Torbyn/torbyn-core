'use strict';
// Apoyo de las pruebas del núcleo. Las órdenes de las pruebas son datos: aquí solo se juzgan.
const fs = require('node:fs');
const path = require('node:path');
const util = require('./util');
const nucleo = require('../nucleo');

// Proyecto temporal con las reglas por defecto en modo controlar.
function montar(opciones) {
  const p = util.proyecto(opciones);
  const reglas = nucleo.cargarReglas(path.join(p.dir, 'reglas.json'));
  // Entorno fijo: el PATH de la máquina y una carpeta de usuario vacía, para no leer la configuración de la persona.
  const entorno = { PATH: process.env.PATH, HOME: p.usuario };
  const decidir = (tool, input, cwd = p.raiz) => nucleo.decidir(util.evento(tool, input, { cwd }), { ...p, reglas, entorno });
  const escribir = (rel, texto = 'x') => {
    const f = path.join(p.raiz, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, texto);
    return f;
  };
  return { ...p, reglas, entorno, decidir, escribir };
}

module.exports = { montar, nucleo, evento: util.evento };
