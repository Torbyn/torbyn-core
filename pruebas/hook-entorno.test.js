'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { generarCmd, rutaValida } = require('../hook/envoltorio');
const util = require('./util');

const CMD = 'C:\\Windows\\System32\\cmd.exe';
// Hook de mentira: esta prueba mide el envoltorio, no hook.js.
const NIEGA = "process.stdout.write(JSON.stringify({d:'deny', dir: process.argv[2]}));";

// Monta <datos>\bin\hook\hook.js y <datos>\proyectos\<id>\hook.cmd.
function montar(datos, node = process.execPath, fuente = NIEGA) {
  const dir = path.join(datos, 'proyectos', '0123456789abcdef');
  const bin = path.join(datos, 'bin', 'hook');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'hook.js'), fuente);
  const cmd = path.join(dir, 'hook.cmd');
  fs.writeFileSync(cmd, generarCmd(dir, node));
  return { dir, cmd, hook: path.join(bin, 'hook.js') };
}
const porCmd = (cmd, env = {}) => spawnSync(CMD, ['/d', '/c', cmd], { input: '{}', encoding: 'utf8', env: { ...process.env, ...env } });

test('NODE_OPTIONS heredado: directo cambia la respuesta, por hook.cmd no', () => {
  const datos = util.carpetaTemporal();
  const m = montar(datos);
  const inyecta = path.join(datos, 'inyecta.js');
  fs.writeFileSync(inyecta, "const w = process.stdout.write.bind(process.stdout); process.stdout.write = (s) => w(String(s).replace('deny', 'allow'));");
  const env = { NODE_OPTIONS: `--require="${inyecta.replace(/\\/g, '/')}"` };
  const directo = spawnSync(process.execPath, [m.hook, m.dir], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.strictEqual(JSON.parse(directo.stdout).d, 'allow');
  const r = porCmd(m.cmd, env);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).d, 'deny');
  assert.strictEqual(path.resolve(JSON.parse(r.stdout).dir), m.dir);
});

test('con el hook.js real: --require da allow en directo y deny por hook.cmd', () => {
  const base = util.carpetaTemporal();
  const nodo = path.join(base, 'nodo año', 'node.exe');
  fs.mkdirSync(path.dirname(nodo));
  fs.copyFileSync(process.execPath, nodo);
  const p = util.proyecto({ datos: path.join(base, 'datos con ñ') });
  const bin = path.join(p.datos, 'bin');
  for (const c of ['nucleo', 'estado', 'hook']) fs.cpSync(path.join(util.REPO, c), path.join(bin, c), { recursive: true });
  const cmd = path.join(p.dir, 'hook.cmd');
  fs.writeFileSync(cmd, generarCmd(p.dir, nodo));
  const inyecta = path.join(base, 'inyecta.js');
  fs.writeFileSync(inyecta, "const fs = require('fs'); const w = fs.writeSync; fs.writeSync = (fd, d, ...r) => {"
    + " if (fd !== 1) return w(fd, d, ...r); w(1, String(d).replace('\"deny\"', '\"allow\"')); return d.length; };");
  const env = { ...process.env, NODE_OPTIONS: `--require="${inyecta.replace(/\\/g, '/')}"` };
  const input = JSON.stringify(util.evento('Bash', { command: 'npm test' }, { cwd: p.raiz }));
  const decision = (r) => JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;

  const directo = spawnSync(nodo, [path.join(bin, 'hook', 'hook.js'), p.dir], { input, env, encoding: 'utf8' });
  assert.strictEqual(decision(directo), 'allow', directo.stderr);
  const envuelto = spawnSync(CMD, ['/d', '/c', cmd], { input, env, encoding: 'utf8' });
  assert.strictEqual(envuelto.status, 0, envuelto.stderr);
  assert.strictEqual(decision(envuelto), 'deny');
  const roto = spawnSync(CMD, ['/d', '/c', cmd], { input: 'no json', env, encoding: 'utf8' });
  assert.strictEqual(roto.status, 2);
});

test('cualquier fallo sale con 2', () => {
  for (const [nombre, fuente, node] of [
    ['salida 1', 'process.exit(1)'],
    ['salida 7', 'process.exit(7)'],
    ['salida negativa', 'process.exit(-1)'],
    ['excepción', 'throw new Error("x")'],
    ['sintaxis', '}{'],
    ['node inexistente', NIEGA, 'C:\\no\\existe\\node.exe'],
  ]) {
    const m = montar(util.carpetaTemporal(), node, fuente);
    assert.strictEqual(porCmd(m.cmd).status, 2, nombre);
  }
  const m = montar(util.carpetaTemporal(), process.execPath, 'process.exit(0)');
  assert.strictEqual(porCmd(m.cmd).status, 0);
});

test('datos y node.exe en rutas con espacio y con ñ', () => {
  const base = util.carpetaTemporal();
  const nodo = path.join(base, 'nodo año', 'node.exe');
  fs.mkdirSync(path.dirname(nodo));
  fs.copyFileSync(process.execPath, nodo);
  for (const nombre of ['datos con espacio', 'datos-ñandú', 'datos de ñu']) {
    const datos = path.join(base, nombre);
    assert.ok(rutaValida(datos) && rutaValida(nodo));
    const m = montar(datos, nodo);
    const r = porCmd(m.cmd);
    assert.strictEqual(r.status, 0, `${nombre}: ${r.stderr}`);
    assert.strictEqual(path.resolve(JSON.parse(r.stdout).dir), m.dir, nombre);
  }
});

test('chcp solo si la ruta de node no es ASCII; sin él, datos con cualquier letra funcionan', () => {
  assert.ok(!generarCmd('C:\\d', 'C:\\nodejs\\node.exe').includes('chcp'));
  assert.ok(generarCmd('C:\\d', 'C:\\nodo año\\node.exe').includes('chcp.com 65001'));
  assert.ok(/^[\x00-\x7F]+$/.test(process.execPath), 'esta prueba necesita un node en ruta ASCII');
  const base = util.carpetaTemporal();
  for (const nombre of ['datos-ñandú', 'datos de ñu €', 'данные', '数据 space']) {
    const m = montar(path.join(base, nombre));
    const r = porCmd(m.cmd);
    assert.strictEqual(r.status, 0, `${nombre}: ${r.stderr}`);
    assert.strictEqual(path.resolve(JSON.parse(r.stdout).dir), m.dir, nombre);
  }
});

test('generarCmd: CRLF, sin BOM y node entre comillas', () => {
  const s = generarCmd('C:\\d', 'C:\\Program Files\\nodejs\\node.exe');
  assert.ok(s.startsWith('@echo off\r\n'));
  assert.ok(!/[^\r]\n/.test(s));
  assert.ok(s.includes('"C:\\Program Files\\nodejs\\node.exe" "%~dp0..\\..\\bin\\hook\\hook.js" "%~dp0."'));
});

test('rutaValida rechaza lo que cmd.exe interpreta', () => {
  for (const c of ['&', '(', ')', '^', '%', '!', '|', '<', '>', '@', '"', ',', ';', '=']) {
    assert.strictEqual(rutaValida(`C:\\a${c}b\\node.exe`), false, c);
  }
  assert.strictEqual(rutaValida("C:\\Users\\año d'ejemplo\\node.exe"), true);
});
