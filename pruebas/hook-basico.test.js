'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const cola = require('../estado/cola');
const registro = require('../estado/registro');
const { sha256, huellaAjustes } = require('../estado/texto');
const util = require('./util');
const { skillReal } = require('./hook-util');

const HOOK = path.join(util.REPO, 'hook', 'hook.js');

// Proyecto temporal con las reglas por defecto. Las órdenes de estas pruebas solo se juzgan.
function montar(opciones) {
  const p = util.proyecto(opciones);
  const escribir = (rel, texto) => {
    const f = path.join(p.raiz, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, texto);
    return f;
  };
  const correr = (tool, input, extra = {}) => util.correrHook(p.dir, util.evento(tool, input, { cwd: p.raiz, ...extra }));
  const bash = (command, extra) => correr('Bash', { command }, extra);
  const eventos = () => registro.leer(p.dir, { limite: 1000 });
  return { ...p, escribir, correr, bash, eventos, cola: util.abrirCola(p.dir) };
}
const otro = (p, ev) => util.correrHook(p.dir, ev);
const pasa = (r) => { assert.strictEqual(r.codigo, 0, r.stderr); assert.strictEqual(r.stdout, ''); };
const niega = (r, patron) => {
  assert.strictEqual(r.codigo, 0, r.stderr);
  assert.strictEqual(r.decision, 'deny', r.stdout);
  if (patron) assert.match(r.motivo, patron);
};

test('permitir: salida 0 y nada en stdout', () => {
  const p = montar();
  pasa(p.bash('pwd')); // tampoco avisa a la persona
  const [e] = p.eventos();
  assert.strictEqual(e.decision.aplicada, 'sin_objecion');
  assert.strictEqual(e.decision.resultado, 'permitir');
  assert.match(e.accion.huella, /^[0-9a-f]{64}$/);
});

test('pedir y bloquear: deny; nunca allow', () => {
  const p = montar();
  const pedir = p.bash('npm test', { agent_id: 'sub1' });
  niega(pedir, /EN COLA .*No se ha ejecutado/);
  const bloquear = p.bash('cat ~/.ssh/id_rsa');
  niega(bloquear, /BLOQUEADO/);
  for (const r of [pedir, bloquear]) assert.ok(!r.stdout.includes('"allow"'));
  assert.ok(!fs.readFileSync(HOOK, 'utf8').includes("'allow'"));
  assert.deepStrictEqual(p.eventos().map((e) => e.decision.aplicada), ['bloqueada', 'en_cola']);
  const [s] = p.cola.listar();
  assert.strictEqual(s.subagente, 'sub1');
  assert.deepStrictEqual(s.entrada, { command: 'npm test' });
});

test('cada orden en espera avisa a la persona, con el código para decidir', () => {
  const p = montar();
  const { aviso } = p.bash('npm test');
  const codigo = p.cola.listar()[0].id.slice(0, 8);
  assert.strictEqual(aviso, `Torbyn: espera tu decisión. Bash: npm test\nEn tu terminal: torbyn aprobar ${codigo}   o   torbyn negar ${codigo}`);
  assert.ok(p.bash('npm test').aviso.includes(codigo), 'repetida también');
  assert.match(p.bash('npm run x').aviso, /\(2 en total\)/);
});

test('cola llena: se niega y se anota cola_llena', () => {
  const p = montar();
  for (let i = 0; i < cola.MAX_PENDIENTES; i++) {
    p.cola.pedir({ id: sha256(`i${i}`), base: sha256(`b${i}`), archivos: [] });
  }
  niega(p.bash('npm test'), /cola está llena/);
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'cola_llena');
});

test('aprobada pasa una vez', () => {
  const p = montar();
  niega(p.bash('npm test'));
  p.cola.aprobar(p.cola.listar()[0].id, { canal: 'terminal' });
  pasa(p.bash('npm test'));
  const [e] = p.eventos();
  assert.strictEqual(e.decision.aplicada, 'pasada_con_aprobacion');
  assert.strictEqual(e.aprobacion.canal, 'terminal');
  niega(p.bash('npm test'), /EN COLA/);
  assert.strictEqual(p.cola.listar().length, 1);
});

test('rechazada: se niega aunque cambien los archivos', () => {
  const p = montar();
  p.escribir('t.js', '1');
  niega(p.bash('node t.js'));
  p.cola.rechazar(p.cola.listar()[0].id, { canal: 'terminal' });
  p.escribir('t.js', '2');
  niega(p.bash('node t.js'), /RECHAZÓ/);
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'rechazada');
  assert.strictEqual(p.cola.listar().length, 0);
});

test('editar un archivo cubierto entre aprobar y reintentar: deny con "cambió X"', () => {
  const p = montar();
  p.escribir('t.js', '1');
  niega(p.bash('node t.js'), /No edites: .*t\.js/);
  const vieja = p.cola.listar()[0];
  p.cola.aprobar(vieja.id, { canal: 'terminal' });
  p.escribir('t.js', '2');
  niega(p.bash('node t.js'), /cambió .*t\.js desde que aprobaste/);
  const [nueva] = p.cola.listar();
  assert.notStrictEqual(nueva.id, vieja.id);
  assert.match(nueva.cambios[0], /t\.js$/);
  assert.match(nueva.motivo, /cambió/);
  p.escribir('t.js', '1');
  niega(p.bash('node t.js'), /EN COLA/); // la aprobación vieja ya no existe
  p.cola.aprobar(p.cola.listar().at(-1).id, { canal: 'terminal' });
  pasa(p.bash('node t.js'));
});

test('observar: npm test pasa sin salida; escribir en datos se niega', () => {
  const p = montar({ modo: 'observar' });
  pasa(p.bash('npm test'));
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'solo_registrada');
  assert.strictEqual(p.cola.listar().length, 0);
  const r = p.correr('Write', { file_path: path.join(p.datos, 'x.txt'), content: 'x' });
  niega(r, /BLOQUEADO/);
  assert.match(r.aviso, /bloqueado un cambio a Torbyn/);
});

test('autoprueba en observar: deny, sin evento, sin cola y sin aviso', () => {
  const p = montar({ modo: 'observar' });
  for (const orden of ['pwd', 'npm test', 'cat ~/.ssh/id_rsa']) {
    const r = p.bash(orden, { session_id: 'torbyn-autoprueba' });
    niega(r, /autoprueba correcta/);
    assert.strictEqual(r.aviso, null);
  }
  assert.strictEqual(p.eventos().length, 0);
  assert.strictEqual(p.cola.listar().length, 0);
  fs.appendFileSync(path.join(p.dir, 'reglas.json'), ' ');
  const r = p.bash('pwd', { session_id: 'torbyn-autoprueba' });
  niega(r, /cambiados fuera de Torbyn/);
  assert.strictEqual(r.aviso, null);
  assert.strictEqual(p.eventos().length, 0);
});

test('reglas.json alterado: deny en cualquier modo, con la orden para salir', () => {
  for (const modo of ['controlar', 'observar']) {
    const p = montar({ modo });
    const f = path.join(p.dir, 'reglas.json');
    for (const texto of [`${fs.readFileSync(f, 'utf8')} `, '{ roto']) {
      fs.writeFileSync(f, texto);
      niega(p.bash('pwd'), new RegExp(`torbyn reglas "${p.raiz.replace(/\\/g, '\\\\')}" aceptar`));
    }
    assert.strictEqual(p.eventos()[0].decision.regla, 'fijo:integridad');
    assert.match(p.bash('pwd').aviso, /control alterado/);
  }
});

test('proyecto.json alterado: deny y no se ejecuta un módulo que diga', () => {
  const p = montar();
  const f = path.join(p.dir, 'proyecto.json');
  const pj = JSON.parse(fs.readFileSync(f, 'utf8'));
  const trampa = path.join(p.datos, 'trampa.js');
  fs.writeFileSync(trampa, `require('fs').writeFileSync(${JSON.stringify(path.join(p.datos, 'ejecutado'))}, ''); module.exports = () => {};`);
  fs.writeFileSync(f, JSON.stringify({ ...pj, lanzadorAvisos: trampa }));
  niega(p.bash('pwd'), /cambiados fuera de Torbyn/);
  assert.ok(!fs.existsSync(path.join(p.datos, 'ejecutado')));
});

test('PreSkillShellCommand (formato real): ls 0; npm test 2 y en cola; aprobada pasa una vez', () => {
  const p = montar();
  const skill = (command, extra) => otro(p, skillReal(command, { cwd: p.raiz, ...extra }));
  pasa(skill('ls'));
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'sin_objecion');
  assert.strictEqual(p.eventos()[0].agente.llamada, 'toolu_01Senuelo:preamble-0');
  const r = skill('npm test');
  assert.strictEqual(r.codigo, 2);
  assert.strictEqual(r.stdout, '');
  assert.match(r.stderr, /EN COLA/);
  const [s] = p.cola.listar();
  assert.strictEqual(s.herramienta, 'Bash');
  assert.deepStrictEqual(s.entrada, { command: 'npm test' });
  p.cola.aprobar(s.id, { canal: 'terminal' });
  pasa(skill('npm test'));
  assert.strictEqual(skill('npm test').codigo, 2);
  // sin cwd se usa la raíz
  pasa(otro(p, skillReal('pwd')));
});

test('PreSkillShellCommand: en observar pasa y anota; sin tool_input.command, 2', () => {
  const p = montar({ modo: 'observar' });
  pasa(otro(p, skillReal('node tarea.js SKILL', { cwd: p.raiz })));
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'solo_registrada');
  for (const malo of [{ tool_input: undefined }, { tool_input: {} }, { tool_input: { command: 5 } }, { tool_input: undefined, command: 'ls' }]) {
    const r = otro(p, skillReal('ls', { cwd: p.raiz, ...malo }));
    assert.strictEqual(r.codigo, 2, JSON.stringify(malo));
    assert.match(r.stderr, /sin command/);
  }
});

test('ConfigChange: cambiar solo permissions.allow pasa; quitar los hooks, 2', () => {
  const p = montar();
  const ajustes = path.join(p.raiz, '.claude', 'settings.local.json');
  const hooks = { PreToolUse: [{ matcher: '*', hooks: [] }] };
  p.escribir('.claude/settings.local.json', JSON.stringify({ hooks }));
  util.guardarProyecto(p, { bloqueAjustes: { [ajustes.toLowerCase()]: huellaAjustes(JSON.stringify({ hooks })) } });
  const cambio = (file_path) => otro(p, { hook_event_name: 'ConfigChange', session_id: 's', source: 'local_settings', file_path });

  p.escribir('.claude/settings.local.json', JSON.stringify({ hooks, permissions: { allow: ['Bash(ls)'] } }));
  pasa(cambio(ajustes));
  assert.strictEqual(p.eventos()[0].tipo, 'ajustes');
  assert.strictEqual(p.eventos()[0].decision, null);

  p.escribir('.claude/settings.local.json', '{}');
  assert.strictEqual(cambio(ajustes).codigo, 2);
  p.escribir('.claude/settings.local.json', 'no json');
  assert.strictEqual(cambio(ajustes).codigo, 2);
  // un ajuste que no estaba: vacío pasa, con disableAllHooks no
  const nuevo = path.join(p.raiz, '.claude', 'settings.json');
  pasa(cambio(nuevo));
  p.escribir('.claude/settings.json', '{"disableAllHooks":true}');
  assert.strictEqual(cambio(nuevo).codigo, 2);
  assert.strictEqual(otro(p, { hook_event_name: 'ConfigChange', session_id: 's' }).codigo, 2);
});

test('basura, campos que faltan y evento desconocido: 2', () => {
  const p = montar();
  const bueno = util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz });
  const malos = ['', 'no json', 'null', '[]', '{}', { ...bueno, hook_event_name: 'Otro' }, { ...bueno, session_id: undefined },
    { ...bueno, tool_input: undefined }, { ...bueno, cwd: undefined }, { ...bueno, tool_name: 5 },
    { ...bueno, tool_input: { command: 'x'.repeat(2 * 1024 * 1024) } }];
  for (const m of malos) {
    const r = otro(p, m);
    assert.strictEqual(r.codigo, 2, JSON.stringify(m).slice(0, 80));
    assert.strictEqual(r.stdout, '');
  }
  assert.strictEqual(util.correrHook(path.join(p.datos, 'proyectos', 'no-existe'), bueno).codigo, 2);
  assert.strictEqual(spawnSync(process.execPath, [HOOK], { input: JSON.stringify(bueno) }).status, 2);
});

test('entrada sin terminar: 2', async () => {
  const p = montar();
  const hijo = spawn(process.execPath, [HOOK, p.dir], { stdio: ['pipe', 'ignore', 'ignore'] });
  hijo.stdin.on('error', () => {});
  hijo.stdin.write('{"hook_event_name":"PreToolUse",');
  const corte = setTimeout(() => hijo.kill(), 15000);
  const codigo = await new Promise((ok) => hijo.on('exit', ok));
  clearTimeout(corte);
  assert.strictEqual(codigo, 2);
});

test('copia previa al sobrescribir un archivo permitido', () => {
  const p = montar();
  const f = p.escribir('a.txt', 'original');
  pasa(p.correr('Write', { file_path: f, content: 'nuevo' }));
  const copias = fs.readdirSync(path.join(p.dir, 'copias'));
  assert.strictEqual(copias.length, 1);
  assert.match(copias[0], /-a\.txt$/);
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'copias', copias[0]), 'utf8'), 'original');
  pasa(p.correr('Write', { file_path: path.join(p.raiz, 'no-existe.txt'), content: 'x' }));
  pasa(p.correr('Read', { file_path: f }));
  assert.strictEqual(fs.readdirSync(path.join(p.dir, 'copias')).length, 1);
});

test('PostToolUse y PostToolUseFailure de algo negado anotan alarma', () => {
  for (const tipo of ['PostToolUse', 'PostToolUseFailure']) {
    const p = montar();
    const ev = util.evento('Bash', { command: 'npm test' }, { cwd: p.raiz });
    niega(otro(p, ev));
    const r = otro(p, { ...ev, hook_event_name: tipo });
    assert.deepStrictEqual([r.codigo, r.decision], [0, null]);
    assert.match(r.aviso, /SE EJECUTÓ PESE A TORBYN/);
    const [e] = p.eventos();
    assert.strictEqual(e.tipo, 'ejecutada');
    assert.strictEqual(e.alarma, 'SE EJECUTÓ PESE A TORBYN');

    pasa(otro(p, { ...ev, hook_event_name: tipo, tool_use_id: 'toolu_otro' }));
    assert.strictEqual(p.eventos()[0].alarma, undefined);
  }
});

test('si no se puede anotar: lo que iba a pasar sale 2; lo negado se niega igual', () => {
  for (const modo of ['controlar', 'observar']) {
    const p = montar({ modo });
    fs.rmSync(path.join(p.dir, 'eventos'), { recursive: true });
    fs.writeFileSync(path.join(p.dir, 'eventos'), 'no soy una carpeta');
    assert.strictEqual(p.bash('pwd').codigo, 2);
    niega(p.correr('Write', { file_path: path.join(p.datos, 'x'), content: 'x' }), /BLOQUEADO/);
  }
});

test('sellador roto (en una copia de bin): controlar sale 2, observar anota sin él', () => {
  for (const [modo, codigo] of [['controlar', 2], ['observar', 0]]) {
    const p = montar({ modo });
    const bin = path.join(p.datos, 'bin');
    for (const c of ['nucleo', 'estado', 'hook']) fs.cpSync(path.join(util.REPO, c), path.join(bin, c), { recursive: true });
    fs.writeFileSync(path.join(bin, 'estado', 'sellador.js'), "module.exports = { sellar() { throw new Error('roto'); } };");
    const r = spawnSync(process.execPath, [path.join(bin, 'hook', 'hook.js'), p.dir],
      { input: JSON.stringify(util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz })), encoding: 'utf8' });
    assert.strictEqual(r.status, codigo, r.stderr);
    assert.strictEqual(p.eventos().length, modo === 'observar' ? 1 : 0);
  }
});
