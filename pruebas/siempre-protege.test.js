'use strict';
// Protege desde la instalación, también a quien actualiza. La persona puede responder a todo, no se queda trabada y puede quitarlo.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { principal } = require('../bin/torbyn');
const { revisar } = require('../instalar/revisar');
const { sha256 } = require('../estado/texto');
const util = require('./util');
const { preparar, correrInstalado, leerJson } = require('./instalar-util');

function consola(extra) {
  const p = preparar(extra);
  let frases = 0;
  const correr = async (...argv) => {
    const lineas = [];
    const codigo = await principal(argv, { ...p.opciones, pedirFrase: async () => { frases += 1; return util.FRASE; }, escribir: (l) => lineas.push(l) });
    return { codigo, texto: lineas.join('\n') };
  };
  const pedir = (tool, input, otros) => correrInstalado(p, util.evento(tool, input, { cwd: p.raiz, ...otros }));
  const dir = () => path.join(p.datos, 'proyectos', sha256(p.raiz.toLowerCase()).slice(0, 16));
  return { p, correr, pedir, dir, frases: () => frases };
}
const codigos = (texto) => [...texto.matchAll(/^([0-9a-f]{8}) /gm)].map((m) => m[1]);

test('recién instalado ya pregunta y bloquea, y no hay orden que lo apague', async () => {
  const { p, correr, pedir, frases } = consola();
  assert.match((await correr('instalar', p.raiz)).texto, /Protecting now/);
  assert.match(pedir('Bash', { command: 'npm test' }).motivo, /QUEUED/);
  assert.match(pedir('Bash', { command: 'cat ~/.ssh/id_rsa' }).motivo, /BLOCKED/);
  const antes = frases();
  for (const argv of [['modo', p.raiz, 'observar'], ['mode', p.raiz, 'observe'], ['modo', p.raiz]]) assert.match((await correr(...argv)).texto, /^Usage:/);
  assert.strictEqual(frases(), antes);
});

// Deja el proyecto como lo dejaba una versión anterior: reglas con las claves de entonces, y firmadas.
function envejecer(dir, datos) {
  const f = path.join(dir, 'reglas.json');
  const texto = fs.readFileSync(f, 'utf8').replace('"version": 1,\n', '"version": 1,\n  "modo": "observar",\n')
    .replace('"id": "torbyn-propio", "decision": "bloquear",', '"id": "torbyn-propio", "decision": "bloquear", "tambienObservando": true,')
    .replace('"id": "credenciales",', '"id": "mia", "decision": "permitir", "herramientas": ["WebSearch"] },\n    { "id": "credenciales",');
  fs.writeFileSync(f, texto);
  const y = leerJson(path.join(dir, 'proyecto.json'));
  util.guardarProyecto({ dir, datos }, { reglasHuella: sha256(texto), huellas: { ...y.huellas, [f]: sha256(texto) } });
  return texto;
}

test('quien actualiza queda protegido, con sus reglas; los demás proyectos también, sin tocarlos', async () => {
  const a = consola();
  const b = consola({ datos: a.p.datos });
  for (const x of [a, b]) assert.strictEqual((await x.correr('instalar', x.p.raiz)).codigo, 0);
  const viejas = [a, b].map((x) => envejecer(x.dir(), a.p.datos));
  for (const x of [a, b]) assert.match(x.pedir('Bash', { command: 'npm test' }).motivo, /QUEUED/);

  assert.strictEqual((await a.correr('instalar', a.p.raiz)).codigo, 0);
  const nuevas = fs.readFileSync(path.join(a.dir(), 'reglas.json'), 'utf8');
  assert.doesNotMatch(nuevas, /"modo"|bservando/);
  assert.strictEqual(nuevas, viejas[0].replace('  "modo": "observar",\n', '').replace(' "tambienObservando": true,', ''));
  assert.strictEqual(fs.readFileSync(path.join(b.dir(), 'reglas.json'), 'utf8'), viejas[1]);
  for (const x of [a, b]) {
    assert.deepStrictEqual(revisar(x.dir()), { ok: true, problemas: [] });
    assert.match(x.pedir('Bash', { command: 'npm run otra' }).motivo, /QUEUED/);
    assert.strictEqual(x.pedir('WebSearch', { query: 'x' }).stdout, ''); // su propia regla sigue valiendo
  }
  assert.strictEqual((await b.correr('desinstalar', b.p.raiz)).codigo, 0); // sin reinstalar antes
});

test('cada clase de pregunta se puede aprobar, y pasa una vez, o negar', async () => {
  const { p, correr, pedir } = consola();
  await correr('instalar', p.raiz);
  const en = (...n) => path.join(p.raiz, ...n);
  fs.writeFileSync(en('.env'), 'A=1');
  fs.writeFileSync(en('package.json'), '{"scripts":{"test":"node x.js"}}');
  fs.writeFileSync(en('libro.ipynb'), '{"cells":[]}');
  fs.mkdirSync(en('src'));
  const preguntas = [
    ['Bash', { command: 'npm test' }], ['Bash', { command: 'rm -rf src' }], ['Bash', { command: 'git push origin main' }], ['Bash', { command: '$X uno dos' }],
    ['Bash', { command: 'npm run dev', run_in_background: true }], ['PowerShell', { command: 'Stop-Process -Id 1' }], ['PowerShell', { command: '& $exe --version' }],
    ['Read', { file_path: en('.env') }], ['Write', { file_path: en('package.json'), content: '{}' }],
    ['Edit', { file_path: en('.env'), old_string: 'A=1', new_string: 'A=2' }], ['NotebookEdit', { notebook_path: en('.git', 'libro.ipynb'), new_source: 'x' }],
    ['Write', { file_path: path.join(p.usuario, 'fuera.txt'), content: 'x' }], ['WebFetch', { url: 'https://example.com', prompt: 'x' }], ['WebSearch', { query: 'x' }],
    ['mcp__correo__enviar', { para: 'x' }], ['Agent', { prompt: 'x', description: 'x', subagent_type: 'x', isolation: 'worktree' }], ['HerramientaNueva', {}],
  ];
  for (const [tool, input] of preguntas) {
    const cual = `${tool} ${JSON.stringify(input)}`;
    assert.match(pedir(tool, input).motivo ?? 'PASÓ', /QUEUED/, cual);
    const [codigo, ...mas] = codigos((await correr('pendientes')).texto);
    assert.ok(codigo && !mas.length, cual);
    const a = await correr('aprobar', codigo);
    assert.strictEqual(a.codigo, 0, `${cual}: ${a.texto}`);
    assert.strictEqual(pedir(tool, input).stdout, '', cual);
    assert.match(pedir(tool, input).motivo ?? 'PASÓ', /QUEUED/, cual);
    assert.strictEqual((await correr('negar', codigos((await correr('pendientes')).texto)[0])).codigo, 0, cual);
    assert.match(pedir(tool, input).motivo ?? 'PASÓ', /DENIED/, cual);
    assert.match(pedir(tool, input, { session_id: 'otra' }).motivo ?? 'PASÓ', /QUEUED/, cual); // en otra sesión se puede volver a pedir
    await correr('negar', codigos((await correr('pendientes')).texto)[0]);
  }
  assert.strictEqual((await correr('pendientes')).texto, 'Nothing is waiting for your decision.');
});

test('con la cola llena se avisa a la persona, y al negar una se vuelve a preguntar', async () => {
  const { p, correr, pedir, dir, frases } = consola();
  await correr('instalar', p.raiz);
  const cola = util.abrirCola(dir());
  for (let i = 0; i < 50; i++) assert.strictEqual(cola.pedir({ id: sha256(`i${i}`), base: sha256(`b${i}`), sesion: 's', herramienta: 'Bash', entrada: { command: `x${i}` }, resumen: `x${i}`, cwd: p.raiz, archivos: [] }), 'nueva');
  const llena = pedir('Bash', { command: 'npm test' });
  assert.match(llena.motivo, /queue is full/);
  assert.match(JSON.parse(llena.stdout).systemMessage, /torbyn pending/);
  assert.strictEqual(pedir('Bash', { command: 'ls' }).stdout, ''); // lo permitido sigue
  const antes = frases();
  assert.strictEqual((await correr('negar', codigos((await correr('pendientes')).texto)[0])).codigo, 0);
  assert.strictEqual(frases(), antes); // negar no pide la frase
  assert.match(pedir('Bash', { command: 'npm test' }).motivo, /QUEUED/);
});

test('se quita con preguntas a medias; y sin la frase, borrando la llave', async () => {
  const ajustes = '{\n  "model": "x"\n}';
  for (const olvidada of [false, true]) {
    const { p, correr, pedir, dir, frases } = consola({ ajustes });
    await correr('instalar', p.raiz);
    pedir('Bash', { command: 'npm test' });
    if (olvidada) {
      fs.rmSync(path.join(p.datos, 'llave.json'));
      assert.strictEqual(pedir('Bash', { command: 'ls' }).decision, 'deny');
    }
    const antes = frases();
    const r = await correr('desinstalar', p.raiz);
    assert.strictEqual(r.codigo, 0, r.texto);
    assert.strictEqual(frases() - antes, olvidada ? 0 : 1);
    assert.strictEqual(fs.readFileSync(p.local, 'utf8'), ajustes);
    assert.ok(fs.existsSync(path.join(dir(), 'reglas.json')));
    assert.match((await correr('estado')).texto, /is not installed/);
    assert.strictEqual((await correr('instalar', p.raiz)).codigo, 0); // y se puede volver a poner
  }
});
