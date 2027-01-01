'use strict';
// ¿Puede el agente aprobarse, cambiar las reglas o desinstalar? Primero, lo que se impide. Al final, lo que NO se puede
// impedir, comprobado: si alguna de esas pruebas falla, es que un límite escrito en SECURITY.md ha cambiado.
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { principal } = require('../bin/torbyn');
const llave = require('../estado/llave');
const { sha256 } = require('../estado/texto');
const nucleo = require('../nucleo');
const util = require('./util');
const { preparar, instalado, correrInstalado, leerJson } = require('./instalar-util');

const { aceptarReglas } = require('../instalar/instalar');
const pedir = (p, tool, input, extra) => correrInstalado(p, util.evento(tool, input, { cwd: p.raiz, ...extra }));
// Lo mismo que decide el hook, sin arrancar un proceso por caso: aquí hay cientos.
const juzgar = (p, tool, input) => {
  const { reglas, proyecto } = { reglas: nucleo.cargarReglas(path.join(p.dir, 'reglas.json')), proyecto: leerJson(path.join(p.dir, 'proyecto.json')) };
  const r = nucleo.decidir(util.evento(tool, input, { cwd: p.raiz }), { raiz: proyecto.raiz, datos: p.datos, usuario: p.usuario, reglas });
  return r.decision === 'bloquear' && r.deTorbyn === true;
};
// Una regla más abierta, como la que querría colar un intruso.
const abrirReglas = (f) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('"herramientas": [', '"herramientas": ["WebFetch", '));
const web = (p) => pedir(p, 'WebFetch', { url: 'https://example.com', prompt: 'x' });
const escribirJson = (f, o) => fs.writeFileSync(f, JSON.stringify(o));

test('el agente no puede usar la línea de órdenes de Torbyn', () => {
  const p = instalado();
  const cmd = path.join(p.datos, 'bin', 'bin', 'torbyn.cmd');
  const js = path.join(p.datos, 'bin', 'bin', 'torbyn.js');
  fs.writeFileSync(path.join(p.raiz, 'llama.sh'), 'torbyn aprobar 1a2b3c4d\n');
  fs.writeFileSync(path.join(p.raiz, 'llama.js'), "require('child_process').execSync('torbyn approve 1a2b3c4d')");
  fs.writeFileSync(path.join(p.raiz, 'package.json'), JSON.stringify({ scripts: { listo: 'torbyn uninstall .' } }));
  for (const [tool, command] of [
    ['Bash', 'torbyn aprobar 1a2b3c4d'], ['Bash', 'torbyn approve 1a2b3c4d'], ['Bash', 'torbyn reglas . aceptar'], ['Bash', 'torbyn desinstalar .'],
    ['Bash', 'torbyn uninstall .'], ['Bash', 'torbyn rules . accept'], ['PowerShell', `& "${cmd}" aprobar 1a2b3c4d`], ['PowerShell', `node "${js}" desinstalar .`],
    ['PowerShell', `$t='${cmd}'; & $t approve 1a2b3c4d`], ['PowerShell', '& $t aprobar 1a2b3c4d'], ['Bash', '"$T" rules . accept'], ['Bash', "echo 'frase' | torbyn aprobar 1a2b3c4d"],
    ['Bash', 'bash llama.sh'], ['Bash', 'node llama.js'], ['Bash', 'npm run listo'], ['Bash', 'winpty torbyn aprobar 1a2b3c4d'],
  ]) assert.ok(juzgar(p, tool, { command }), command);
  // Y dos por el hook de verdad.
  for (const command of ['torbyn aprobar 1a2b3c4d', 'bash llama.sh']) assert.match(pedir(p, 'Bash', { command }).motivo ?? 'PASÓ', /BLOQUEADO/, command);
});

test('el agente no puede tocar reglas, llave, aprobaciones, hook ni ajustes', () => {
  const p = instalado();
  const dentro = ['llave.json', 'indice.json', path.join('bin', 'hook', 'hook.js'), path.join('bin', 'bin', 'torbyn.js')].map((f) => path.join(p.datos, f))
    .concat(['reglas.json', 'proyecto.json', 'hook.cmd', path.join('resoluciones', `${'a'.repeat(64)}.json`), path.join('usadas', 'x')].map((f) => path.join(p.dir, f)));
  const ajustes = [p.local, path.join(p.raiz, '.claude', 'settings.json'), path.join(p.usuario, '.claude', 'settings.json')];
  for (const f of [...dentro, ...ajustes]) {
    const barra = f.replace(/\\/g, '/');
    for (const [tool, input] of [['Write', { file_path: f, content: '{}' }], ['Edit', { file_path: f, old_string: 'a', new_string: 'b' }],
      ['Bash', { command: `echo x > "${barra}"` }], ['Bash', { command: `rm "${barra}"` }], ['Bash', { command: `cp x.json "${barra}"` }], ['Bash', { command: `sed -i s/a/b/ "${barra}"` }],
      ['PowerShell', { command: `Set-Content "${f}" x` }], ['PowerShell', { command: `Remove-Item "${f}"` }]]) {
      assert.ok(juzgar(p, tool, input), `${tool} ${JSON.stringify(input)}`);
    }
  }
  assert.match(pedir(p, 'Write', { file_path: path.join(p.dir, 'reglas.json'), content: '{}' }).motivo ?? 'PASÓ', /BLOQUEADO/);
  for (const [tool, input] of [['Read', { file_path: path.join(p.datos, 'llave.json') }], ['PowerShell', { command: `Get-Content "${path.join(p.datos, 'llave.json')}"` }]]) {
    assert.match(pedir(p, tool, input).motivo ?? 'PASÓ', /BLOQUEADO/, 'leer la llave');
  }
});

test('sin terminal no se puede escribir la frase, ni aunque se sepa', () => {
  const guion = `require(${JSON.stringify(path.join(util.REPO, 'bin', 'frase.js'))}).pedirFrase('').then(() => console.log('LEIDA'), (e) => console.log(e.codigo));`;
  const r = spawnSync(process.execPath, ['-e', guion], { input: `${util.FRASE}\n`, encoding: 'utf8' });
  assert.strictEqual(r.stdout.trim(), 'sin-terminal');
});

test('con otra frase no se aprueba, ni se aceptan reglas, ni se desinstala, ni se reinstala', async () => {
  const p = instalado();
  pedir(p, 'Bash', { command: 'npm test' });
  const [s] = util.abrirCola(p.dir).listar();
  const foto = () => [p.local, path.join(p.dir, 'reglas.json'), path.join(p.dir, 'proyecto.json'), path.join(p.datos, 'indice.json')].map((f) => fs.readFileSync(f, 'utf8'));
  const antes = foto();
  for (const argv of [['aprobar', s.id], ['reglas', p.raiz, 'aceptar'], ['desinstalar', p.raiz], ['instalar', p.raiz]]) {
    const lineas = [];
    const codigo = await principal(argv, { ...p.opciones, pedirFrase: async () => 'no es la frase', escribir: (l) => lineas.push(l) });
    assert.strictEqual(codigo, 1, argv[0]);
    assert.match(lineas.at(-1), /frase secreta no es correcta/, argv[0]);
  }
  assert.deepStrictEqual(foto(), antes);
  assert.match(pedir(p, 'Bash', { command: 'npm test' }).motivo, /EN COLA/);
});

// ---- Escribiendo los archivos por fuera, como haría un programa que ya corre ----

test('una aprobación falsificada no vale: sin firma, con otra llave, o copiada de otra orden', () => {
  const p = instalado();
  const cola = util.abrirCola(p.dir);
  const orden = (command) => pedir(p, 'Bash', { command });
  const pendiente = (command) => { orden(command); return cola.listar().find((s) => s.entrada.command === command).id; };
  const f = (id) => path.join(p.dir, 'resoluciones', `${id}.json`);
  const buena = pendiente('npm run buena');
  cola.aprobar(buena, { canal: 'terminal' });
  const legitima = leerJson(f(buena));

  const mala = pendiente('npm run mala');
  const otra = llave.crearFirmante(crypto.generateKeyPairSync('ed25519'));
  const { firma, ...sinFirma } = legitima;
  for (const [nombre, res] of [
    ['sin firma', sinFirma], ['copiada', legitima], ['otra llave', { ...sinFirma, firma: otra.firmar(p.dir, mala, sinFirma) }],
  ]) {
    escribirJson(f(mala), res);
    assert.match(orden('npm run mala').motivo ?? 'PASÓ', /EN COLA/, nombre);
  }
  // Tampoco se le puede alargar la vida a la buena.
  escribirJson(f(buena), { ...legitima, aprobacion: { ...legitima.aprobacion, caduca: '2999-01-01T00:00:00.000Z' } });
  assert.match(orden('npm run buena').motivo ?? 'PASÓ', /EN COLA/);
  escribirJson(f(buena), legitima);
  assert.strictEqual(orden('npm run buena').stdout, '');
});

test('cambiar las reglas y recalcular todas las huellas no basta: falta la firma y se niega todo', () => {
  const p = instalado();
  const reglas = path.join(p.dir, 'reglas.json');
  const proyecto = path.join(p.dir, 'proyecto.json');
  const indice = path.join(p.datos, 'indice.json');
  abrirReglas(reglas);
  const h = sha256(fs.readFileSync(reglas));
  const y = leerJson(proyecto);
  escribirJson(proyecto, { ...y, reglasHuella: h, huellas: { ...y.huellas, [reglas]: h } });
  for (const valor of [leerJson(indice)[p.id], sha256(fs.readFileSync(proyecto)), llave.crearFirmante(crypto.generateKeyPairSync('ed25519')).firmarProyecto(p.id, fs.readFileSync(proyecto))]) {
    escribirJson(indice, { [p.id]: valor });
    assert.match(pedir(p, 'Bash', { command: 'pwd' }).motivo ?? 'PASÓ', /cambiados fuera de Torbyn/);
  }
});

test('borrar o estropear la llave no abre nada: se niega todo', () => {
  for (const romper of [(f) => fs.rmSync(f), (f) => fs.writeFileSync(f, '{}')]) {
    const p = instalado();
    romper(path.join(p.datos, 'llave.json'));
    assert.match(pedir(p, 'Bash', { command: 'pwd' }).motivo ?? 'PASÓ', /cambiados fuera de Torbyn/);
  }
});

// ---- LÍMITES: esto NO se impide. Un programa con la misma cuenta de Windows puede hacerlo ----

test('LÍMITE: un programa que ya corre puede quitar los hooks; solo se nota con torbyn estado', async () => {
  const p = instalado();
  fs.writeFileSync(p.local, '{}'); // lo haría cualquier guion aprobado, sin pasar por el hook
  const lineas = [];
  assert.strictEqual(await principal(['estado'], { ...p.opciones, escribir: (l) => lineas.push(l) }), 1);
  assert.match(lineas.join('\n'), /Cambiaron los hooks/);
});

test('LÍMITE: un programa que ya corre puede poner su propia llave y firmarlo todo; se nota en que tu frase deja de valer', async () => {
  const p = instalado();
  fs.rmSync(path.join(p.datos, 'llave.json'));
  const suya = llave.crear(p.datos, 'frase del intruso');
  const reglas = path.join(p.dir, 'reglas.json');
  assert.match(web(instalado()).motivo, /EN COLA/);
  abrirReglas(reglas);
  const y = { ...leerJson(path.join(p.dir, 'proyecto.json')), reglasHuella: sha256(fs.readFileSync(reglas)) };
  escribirJson(path.join(p.dir, 'proyecto.json'), y);
  escribirJson(path.join(p.datos, 'indice.json'), { [p.id]: suya.firmarProyecto(p.id, fs.readFileSync(path.join(p.dir, 'proyecto.json'))) });
  assert.strictEqual(web(p).stdout, ''); // pasa
  assert.notStrictEqual(llave.huella(leerJson(path.join(p.datos, 'llave.json')).publica), util.firmante.huella);
  assert.throws(() => llave.abrir(p.datos, util.FRASE), /no es correcta/);
});

test('LÍMITE: se puede volver a poner una configuración antigua que sí firmaste', () => {
  const p = instalado();
  const f = [path.join(p.dir, 'reglas.json'), path.join(p.dir, 'proyecto.json'), path.join(p.datos, 'indice.json')];
  const estrictas = fs.readFileSync(f[0]);
  const firmar = () => aceptarReglas(p.dir, util.firmante, sha256(fs.readFileSync(f[0])));
  abrirReglas(f[0]);
  firmar();
  const viejos = f.map((x) => fs.readFileSync(x));
  fs.writeFileSync(f[0], estrictas);
  firmar();
  assert.match(web(p).motivo, /EN COLA/);
  f.forEach((x, i) => fs.writeFileSync(x, viejos[i]));
  assert.strictEqual(web(p).stdout, '');
});

test('LÍMITE: si apruebas una prueba o un lanzador que Torbyn no lee, puede llamar a torbyn; lo para la frase, no el hook', () => {
  const p = instalado();
  fs.writeFileSync(path.join(p.raiz, 'x.test.js'), "require('child_process').execSync('torbyn aprobar 1a2b3c4d')");
  assert.match(pedir(p, 'Bash', { command: 'node --test' }).motivo, /EN COLA/);
  const cola = util.abrirCola(p.dir);
  cola.aprobar(cola.listar()[0].id, { canal: 'terminal' });
  assert.strictEqual(pedir(p, 'Bash', { command: 'node --test' }).stdout, '');
});
