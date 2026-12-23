'use strict';
// Casos difíciles que ya fallaron una vez. lentitud y textos de los eventos. Las órdenes solo se juzgan.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const registro = require('../estado/registro');
const util = require('./util');
const { skillReal } = require('./hook-util');
const { spawnSync } = require('node:child_process');

// Copia el hook a <datos>\bin con `antes` metido delante de decidir.
function montar(antes, opciones) {
  const p = util.proyecto(opciones);
  const bin = path.join(p.datos, 'bin');
  for (const c of ['nucleo', 'estado', 'hook']) fs.cpSync(path.join(util.REPO, c), path.join(bin, c), { recursive: true });
  const real = JSON.stringify(path.join(util.REPO, 'nucleo'));
  fs.writeFileSync(path.join(bin, 'nucleo', 'index.js'),
    `const real = require(${real}); module.exports = { ...real, decidir(...a) { ${antes} return real.decidir(...a); } };`);
  const correr = (ev) => {
    const r = spawnSync(process.execPath, [path.join(bin, 'hook', 'hook.js'), p.dir], { input: JSON.stringify(ev), encoding: 'utf8', timeout: 20000 });
    let salida = null;
    try { salida = JSON.parse(r.stdout).hookSpecificOutput; } catch { /* sin JSON */ }
    return { codigo: r.status, stdout: r.stdout, stderr: r.stderr, decision: salida?.permissionDecision ?? null, motivo: salida?.permissionDecisionReason ?? null };
  };
  const pre = (tool, input) => util.evento(tool, input, { cwd: p.raiz });
  return { ...p, correr, pre, eventos: () => registro.leer(p.dir, { limite: 100 }) };
}

test('lo corto se decide sin hilo; lo que puede atascarse, con hilo', () => {
  const p = montar("const { isMainThread } = require('node:worker_threads'); require('fs').appendFileSync(a[1].datos + '/hilo.txt', isMainThread ? 'principal ' : 'hilo ');");
  const donde = (ev) => {
    // No se borra entre llamadas: en Windows el antivirus puede tenerlo abierto un instante.
    const f = path.join(p.datos, 'hilo.txt');
    const antes = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').length : 0;
    const r = p.correr(ev);
    assert.ok(r.codigo === 0 || r.codigo === 2, r.stderr);
    return fs.readFileSync(f, 'utf8').slice(antes).trim();
  };
  const sinHilo = [
    p.pre('Bash', { command: 'ls' }), p.pre('Bash', { command: 'npm test' }), p.pre('Bash', { command: 'node tarea.js 1' }),
    p.pre('Read', { file_path: path.join(p.raiz, 'a.txt') }), p.pre('Write', { file_path: path.join(p.raiz, 'a.txt'), content: 'x'.repeat(5000) }),
    p.pre('mcp__a__b', { texto: 'x' }),
  ];
  const conHilo = [
    p.pre('Bash', { command: 'find . -name x' }), p.pre('Bash', { command: 'cat ..' }), p.pre('Bash', { command: 'pytest src/' }),
    p.pre('Bash', { command: `echo ${'a'.repeat(300)}` }), p.pre('PowerShell', { command: 'Get-ChildItem src\\' }),
    p.pre('Bash', { command: 'ls ~' }), p.pre('Grep', { pattern: 'x', output_mode: 'content' }), p.pre('Grep', { pattern: 'x' }),
    p.pre('Read', { file_path: path.join(p.raiz, 'a'.repeat(1500)) }), skillReal('ls', { cwd: p.raiz }),
  ];
  for (const ev of sinHilo) assert.strictEqual(donde(ev), 'principal', JSON.stringify(ev.tool_input).slice(0, 80));
  for (const ev of conHilo) assert.strictEqual(donde(ev), 'hilo', JSON.stringify(ev.tool_input).slice(0, 80));
});

test('sin hilo y fuera de plazo: niega, lo anota y no gasta la aprobación; también en observar', () => {
  // Tarda hasta pasados 8,6 s desde que arrancó node, solo mientras exista la marca.
  const lento = "if (require('fs').existsSync(a[1].datos + '/lento')) while (process.uptime() < 8.6) {}";
  for (const modo of ['controlar', 'observar']) {
    const p = montar(lento, { modo });
    const marca = path.join(p.datos, 'lento');
    const orden = () => p.pre('Bash', { command: modo === 'controlar' ? 'npm test' : 'ls' });
    if (modo === 'controlar') {
      assert.strictEqual(p.correr(orden()).decision, 'deny');
      util.abrirCola(p.dir).aprobar(util.abrirCola(p.dir).listar()[0].id, { canal: 'terminal' });
    }
    fs.writeFileSync(marca, '');
    const r = p.correr(orden());
    assert.strictEqual(r.codigo, 0, r.stderr);
    assert.strictEqual(r.decision, 'deny', r.stdout);
    assert.match(r.motivo, /tardó demasiado/);
    assert.strictEqual(p.eventos()[0].decision.regla, 'fijo:plazo');
    assert.ok(p.eventos().every((e) => !['sin_objecion', 'solo_registrada', 'pasada_con_aprobacion'].includes(e.decision?.aplicada)));
    if (modo === 'controlar') {
      fs.rmSync(marca);
      assert.strictEqual(p.correr(orden()).stdout, '');
      assert.strictEqual(p.eventos()[0].decision.aplicada, 'pasada_con_aprobacion');
    }
  }
});

test('el evento de dejar pasar dice que Torbyn no se opuso, no que se ejecutara', () => {
  const p = montar('');
  p.correr(p.pre('Bash', { command: 'pwd' }));
  assert.match(p.eventos()[0].decision.motivo, /^Torbyn no se opuso: /);
  p.correr(p.pre('Bash', { command: 'npm test' }));
  util.abrirCola(p.dir).aprobar(util.abrirCola(p.dir).listar()[0].id, { canal: 'terminal' });
  p.correr(p.pre('Bash', { command: 'npm test' }));
  assert.match(p.eventos()[0].decision.motivo, /^Torbyn no se opuso porque lo aprobaste: /);
  const q = montar('', { modo: 'observar' });
  q.correr(q.pre('Bash', { command: 'npm test' }));
  assert.match(q.eventos()[0].decision.motivo, /^Observando, Torbyn no se opuso: /);
});

test('PostToolUseFailure queda como ejecutada con fallo; PostToolUse, sin él', () => {
  const p = montar('');
  const ev = p.pre('Bash', { command: 'pwd' });
  p.correr({ ...ev, hook_event_name: 'PostToolUse' });
  assert.strictEqual(p.eventos()[0].fallo, undefined);
  p.correr({ ...ev, hook_event_name: 'PostToolUseFailure' });
  assert.strictEqual(p.eventos()[0].fallo, true);
  assert.strictEqual(p.eventos()[0].tipo, 'ejecutada');
});
