'use strict';
// Casos difíciles que ya fallaron una vez. Las órdenes solo se juzgan.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const cola = require('../estado/cola');
const registro = require('../estado/registro');
const util = require('./util');
const { skillReal } = require('./hook-util');

const HOOK = path.join(util.REPO, 'hook', 'hook.js');

function montar(opciones) {
  const p = util.proyecto(opciones);
  const correr = (tool, input, extra = {}) => util.correrHook(p.dir, util.evento(tool, input, { cwd: p.raiz, ...extra }));
  const bash = (command, extra) => correr('Bash', { command }, extra);
  const otro = (ev) => util.correrHook(p.dir, ev);
  const eventos = () => registro.leer(p.dir, { limite: 1000 });
  return { ...p, correr, bash, otro, eventos, cola: util.abrirCola(p.dir) };
}
const pasa = (r) => { assert.strictEqual(r.codigo, 0, r.stderr); assert.strictEqual(r.stdout, ''); };
const pasaConAlarma = (r, patron) => { assert.deepStrictEqual([r.codigo, r.decision], [0, null], r.stderr); assert.match(r.aviso, patron); };
const niega = (r, patron) => {
  assert.strictEqual(r.codigo, 0, r.stderr);
  assert.strictEqual(r.decision, 'deny', r.stdout);
  if (patron) assert.match(r.motivo, patron);
};
const ATASCABLE = 'find . -name x';
const entrada = (p, command = 'pwd', extra = {}) => JSON.stringify(util.evento('Bash', { command }, { cwd: p.raiz, ...extra }));

// ---- 6. plazo interno ----

// Copia el hook a <datos>\bin con un decidir que no acaba a tiempo.
function conNucleoAtascado(p, cuerpo) {
  const bin = path.join(p.datos, 'bin');
  for (const c of ['nucleo', 'estado', 'hook']) fs.cpSync(path.join(util.REPO, c), path.join(bin, c), { recursive: true });
  const real = JSON.stringify(path.join(util.REPO, 'nucleo'));
  fs.writeFileSync(path.join(bin, 'nucleo', 'index.js'),
    `const real = require(${real}); module.exports = { ...real, decidir() { ${cuerpo} } };`);
  return path.join(bin, 'hook', 'hook.js');
}

test('6. si revisar tarda demasiado, niega con motivo antes de los 10 s y lo anota', () => {
  for (const cuerpo of ['for (;;) {}', "return /(a+)+$/.test('a'.repeat(40) + '!');"]) {
    const p = montar();
    const hook = conNucleoAtascado(p, cuerpo);
    const antes = Date.now();
    const r = spawnSync(process.execPath, [hook, p.dir], { input: entrada(p, ATASCABLE), encoding: 'utf8', timeout: 15000 });
    assert.ok(Date.now() - antes < 10000, `tardó ${Date.now() - antes} ms`);
    assert.strictEqual(r.status, 0, r.stderr);
    const salida = JSON.parse(r.stdout).hookSpecificOutput;
    assert.strictEqual(salida.permissionDecision, 'deny');
    assert.match(salida.permissionDecisionReason, /tardó demasiado/);
    const [e] = p.eventos();
    assert.strictEqual(e.decision.regla, 'fijo:plazo');
    assert.strictEqual(e.decision.aplicada, 'bloqueada');
  }
});

test('6. plazo en PreSkillShellCommand: 2; en la autoprueba: 2 sin anotar', () => {
  const p = montar();
  const hook = conNucleoAtascado(p, 'for (;;) {}');
  const correr = (input) => spawnSync(process.execPath, [hook, p.dir], { input, encoding: 'utf8', timeout: 15000 });
  const skill = correr(JSON.stringify(skillReal('pwd', { cwd: p.raiz })));
  assert.strictEqual(skill.status, 2);
  assert.match(skill.stderr, /tardó demasiado/);
  assert.strictEqual(p.eventos().length, 1);
  const auto = correr(entrada(p, ATASCABLE, { session_id: 'torbyn-autoprueba' }));
  assert.strictEqual(auto.status, 2);
  assert.strictEqual(auto.stdout, '');
  assert.strictEqual(p.eventos().length, 1);
});

// ---- stdin ----

// Lanza el hook, escribe `texto` y cierra stdin a los `cierra` ms (null: nunca).
async function conEntrada(p, texto, cierra, argumentos = []) {
  const antes = Date.now();
  const hijo = spawn(process.execPath, [...argumentos, HOOK, p.dir], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  let stdout = '';
  hijo.stderr.on('data', (d) => { stderr += d; });
  hijo.stdout.on('data', (d) => { stdout += d; });
  hijo.stdin.on('error', () => {});
  hijo.stdin.write(texto);
  const fin = cierra === null ? null : setTimeout(() => hijo.stdin.end(), cierra);
  const corte = setTimeout(() => hijo.kill(), 20000);
  const codigo = await new Promise((ok) => hijo.on('close', ok));
  clearTimeout(corte);
  clearTimeout(fin);
  return { codigo, stdout, stderr, ms: Date.now() - antes };
}

test('plazo de stdin: sin terminar, 2 antes de los 10 s del hook', async () => {
  const p = montar();
  const r = await conEntrada(p, '{"hook_event_name":"PreToolUse",', null);
  assert.strictEqual(r.codigo, 2);
  assert.match(r.stderr, /no terminó a tiempo/);
  assert.ok(r.ms >= 4000 && r.ms < 10000, `tardó ${r.ms} ms`);
});

test('plazo de stdin: una entrada que acaba a los 5,5 s todavía vale', async () => {
  const p = montar();
  const r = await conEntrada(p, entrada(p), 5500);
  assert.strictEqual(r.codigo, 0, r.stderr);
  assert.strictEqual(r.stdout, '');
});

test('plazo de stdin: si el proceso se quedó parado y la entrada ya está, la lee', async () => {
  const p = montar();
  // Detiene el hilo justo después de armar el primer reloj largo, hasta que ya ha vencido.
  const parado = path.join(p.datos, 'parado.js');
  fs.writeFileSync(parado, `const st = global.setTimeout; let una = true;
    global.setTimeout = (f, ms, ...r) => { const t = st(f, ms, ...r);
      if (una && ms > 1000) { una = false; const fin = Date.now() + ms + 300; while (Date.now() < fin) {} } return t; };`);
  const r = await conEntrada(p, entrada(p), 0, ['-r', parado]);
  assert.strictEqual(r.codigo, 0, r.stderr);
});

// ---- 7, 8 ----

test('7. PostToolUse de más de 2 MB se anota y da la alarma', () => {
  const p = montar();
  const ev = util.evento('Bash', { command: 'npm test' }, { cwd: p.raiz });
  niega(p.otro(ev));
  pasaConAlarma(p.otro({ ...ev, hook_event_name: 'PostToolUse', tool_response: { stdout: 'x'.repeat(3 * 1024 * 1024) } }), /PESE A TORBYN/);
  const [e] = p.eventos();
  assert.strictEqual(e.tipo, 'ejecutada');
  assert.strictEqual(e.alarma, 'SE EJECUTÓ PESE A TORBYN');
});

test('7. una entrada de más de 2 MB se niega con 2 y queda anotada', () => {
  const p = montar();
  const r = p.correr('Write', { file_path: path.join(p.raiz, 'a.txt'), content: 'x'.repeat(2.1 * 1024 * 1024) });
  assert.strictEqual(r.codigo, 2);
  assert.strictEqual(r.stdout, '');
  const [e] = p.eventos();
  assert.strictEqual(e.decision.aplicada, 'bloqueada');
  assert.strictEqual(e.decision.regla, 'fijo:tamano-entrada');
  assert.strictEqual(e.accion.herramienta, 'Write');
  assert.ok(JSON.stringify(e).length < 2000);
});

test('8. registro y aviso no esconden el final de una orden', () => {
  const p = montar();
  const r = p.bash(`git status${' '.repeat(240)}; rm -rf src`);
  niega(r);
  assert.strictEqual(p.eventos()[0].accion.resumen, 'git status ; rm -rf src');
  assert.ok(r.aviso.includes('Bash: git status ; rm -rf src\n'), r.aviso);
  niega(p.bash(`echo ${'a'.repeat(400)}`, { session_id: 'otra' }));
  assert.match(p.eventos()[0].accion.resumen, /… \(\+\d+\)$/);
});

// ---- 14, 15 ----

test('14. proyecto.json y reglas de otro proyecto no pasan la integridad', () => {
  const a = montar({ modo: 'observar' });
  const b = montar({ modo: 'observar', datos: a.datos });
  for (const f of ['proyecto.json', 'reglas.json']) fs.copyFileSync(path.join(a.dir, f), path.join(b.dir, f));
  niega(b.bash('npm test'), /cambiados fuera de Torbyn/);
  assert.strictEqual(b.eventos()[0].proyecto.id, path.basename(b.dir));
});

test('15. orden de skill negada y PostToolUse de Skill con el mismo id: sin alarma', () => {
  const p = montar();
  const ids = { session_id: 's', tool_use_id: 'toolu_skill', cwd: p.raiz };
  assert.strictEqual(p.otro(skillReal('npm test', ids)).codigo, 2);
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'en_cola');
  pasa(p.otro({ hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill: 'x' }, ...ids }));
  assert.strictEqual(p.eventos()[0].alarma, undefined);
});

// ---- pruebas que faltaban ----

test('aprobar en una carpeta no vale en otra', () => {
  const p = montar();
  const otra = path.join(p.raiz, 'sub');
  fs.mkdirSync(otra);
  niega(p.bash('npm test'));
  p.cola.aprobar(p.cola.listar()[0].id, { canal: 'terminal' });
  niega(p.bash('npm test', { cwd: otra }), /EN COLA/);
  pasa(p.bash('npm test'));
});

test('si la regla pasa a bloquear después de aprobar, la aprobación no vale', () => {
  const p = montar();
  niega(p.bash('npm test'));
  p.cola.aprobar(p.cola.listar()[0].id, { canal: 'terminal' });
  const f = path.join(p.dir, 'reglas.json');
  const reglas = JSON.parse(fs.readFileSync(f, 'utf8'));
  reglas.reglas.push({ id: 'sin-pruebas', decision: 'bloquear', regex: ['^npm test$'] });
  fs.writeFileSync(f, JSON.stringify(reglas));
  util.guardarProyecto(p, { reglasHuella: require('../estado/texto').sha256(fs.readFileSync(f)) });
  niega(p.bash('npm test'), /BLOQUEADO/);
  assert.strictEqual(p.eventos()[0].decision.aplicada, 'bloqueada');
});

test('alarma para cada forma de negar', () => {
  const casos = {
    en_cola: (p) => ['npm test'],
    bloqueada: (p) => ['cat ~/.ssh/id_rsa'],
    rechazada: (p) => {
      niega(p.bash('npm test'));
      p.cola.rechazar(p.cola.listar()[0].id, { canal: 'terminal' });
      return ['npm test'];
    },
    cola_llena: (p) => {
      for (let i = 0; i < cola.MAX_PENDIENTES; i++) {
        p.cola.pedir({ id: require('../estado/texto').sha256(`i${i}`), base: require('../estado/texto').sha256(`b${i}`), archivos: [] });
      }
      return ['npm test'];
    },
  };
  for (const [aplicada, preparar] of Object.entries(casos)) {
    const p = montar();
    const [orden] = preparar(p);
    const ev = util.evento('Bash', { command: orden }, { cwd: p.raiz });
    niega(p.otro(ev));
    assert.strictEqual(p.eventos()[0].decision.aplicada, aplicada);
    pasaConAlarma(p.otro({ ...ev, hook_event_name: 'PostToolUse' }), /PESE A TORBYN/);
    assert.strictEqual(p.eventos()[0].alarma, 'SE EJECUTÓ PESE A TORBYN', aplicada);
  }
});

test('PostToolUse con las reglas alteradas avisa y anota', () => {
  const p = montar();
  fs.appendFileSync(path.join(p.dir, 'reglas.json'), ' ');
  pasaConAlarma(p.otro({ ...util.evento('Bash', { command: 'pwd' }, { cwd: p.raiz }), hook_event_name: 'PostToolUse' }), /control alterado/);
  assert.strictEqual(p.eventos()[0].tipo, 'ejecutada');
});

test('PreSkillShellCommand juzga con su cwd', () => {
  const p = montar();
  const skill = (cwd) => p.otro(skillReal('ls', { cwd }));
  pasa(skill(p.raiz));
  assert.strictEqual(skill(util.carpetaTemporal()).codigo, 2);
});

test('integridad: reglas editadas -> reglas aceptar; proyecto.json o índice -> instalar', () => {
  const reglasDe = (p) => `torbyn reglas "${p.raiz}" aceptar`;
  const instalarDe = (p) => `torbyn instalar "${p.raiz}"`;
  const tocar = (f) => fs.appendFileSync(f, ' ');
  const casos = [
    ['reglas editadas', (p) => tocar(path.join(p.dir, 'reglas.json')), reglasDe],
    ['reglas borradas', (p) => fs.rmSync(path.join(p.dir, 'reglas.json')), instalarDe],
    ['proyecto.json', (p) => tocar(path.join(p.dir, 'proyecto.json')), instalarDe],
    ['proyecto.json y reglas', (p) => { tocar(path.join(p.dir, 'proyecto.json')); tocar(path.join(p.dir, 'reglas.json')); }, instalarDe],
    ['índice distinto', (p) => fs.writeFileSync(path.join(p.datos, 'indice.json'), '{}'), instalarDe],
    ['índice roto', (p) => fs.writeFileSync(path.join(p.datos, 'indice.json'), '{ roto'), instalarDe],
    // La raíz escrita en un proyecto.json alterado no se repite si no es la de esta carpeta de datos.
    ['raíz cambiada', (p) => {
      const f = path.join(p.dir, 'proyecto.json');
      fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), raiz: 'C:\\x"; calc; "' }));
    }, () => 'torbyn instalar "<carpeta del proyecto>"'],
  ];
  for (const [nombre, romper, orden] of casos) {
    const p = montar();
    romper(p);
    const r = p.bash('pwd');
    niega(r, /cambiados fuera de Torbyn/);
    assert.ok(r.motivo.endsWith(`En tu terminal: ${orden(p)}`), `${nombre}: ${r.motivo}`);
    const skill = p.otro(skillReal('pwd', { cwd: p.raiz }));
    assert.strictEqual(skill.codigo, 2, nombre);
    assert.ok(skill.stderr.includes(orden(p)), `${nombre}: ${skill.stderr}`);
  }
});

test('proyecto.json ilegible: 2 y dice que se reinstale', () => {
  for (const contenido of ['{ roto', 'null', '{}', null]) {
    const p = montar();
    const f = path.join(p.dir, 'proyecto.json');
    if (contenido === null) fs.rmSync(f);
    else fs.writeFileSync(f, contenido);
    const r = p.bash('pwd');
    assert.strictEqual(r.codigo, 2, String(contenido));
    assert.strictEqual(r.stdout, '');
    assert.match(r.stderr, /torbyn instalar "<carpeta del proyecto>"/, String(contenido));
  }
});
