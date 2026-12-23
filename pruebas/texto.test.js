'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const t = require('../estado/texto');
const util = require('./util');
const { proyectoValido } = require('../estado/llave');

test('visible: lo invisible sale como \\uXXXX', () => {
  assert.strictEqual(t.visible('\u001b'), '\\u001B');
  assert.strictEqual(t.visible('\u202e'), '\\u202E');
  assert.strictEqual(t.visible('\u200b'), '\\u200B');
  assert.strictEqual(t.visible('\u2028'), '\\u2028');
  assert.strictEqual(t.visible('a\nb\r\tc'), 'a\\u000Ab\\u000D\\u0009c');
  assert.strictEqual(t.visible('\u00a0\u3000\u3164\ufeff\ufe0f\u2800'), '\\u00A0\\u3000\\u3164\\uFEFF\\uFE0F\\u2800');
  assert.strictEqual(t.visible('\u{e0041}'), '\\uDB40\\uDC41');
  assert.strictEqual(t.visible('\ud800'), '\\uD800');
});

test('visible: deja el texto normal', () => {
  const s = 'año ñ á € ｒｍ 😀 C:\\x "y"';
  assert.strictEqual(t.visible(s), s);
  assert.strictEqual(t.visible(undefined), '');
});

test('canonico, resumir, programaDe y huellaAjustes', () => {
  assert.strictEqual(t.canonico({ b: 1, a: [null, { d: 'x', c: undefined }] }), '{"a":[null,{"d":"x"}],"b":1}');
  assert.strictEqual(t.resumir('Bash', { command: 'ls\n' + 'a'.repeat(500) }).length, 240);
  assert.strictEqual(t.programaDe('Bash', 'npm test'), 'npm');
  assert.strictEqual(t.programaDe('Write', 'C:\\x'), 'Write');
  assert.strictEqual(t.huellaAjustes(null), t.huellaAjustes('{"permissions":{"allow":["x"]}}'));
  assert.notStrictEqual(t.huellaAjustes(null), t.huellaAjustes('{"disableAllHooks":true}'));
  assert.throws(() => t.huellaAjustes('[]'));
});

test('util.proyecto: temporal, con índice firmado', () => {
  const p = util.proyecto();
  const f = path.join(p.dir, 'proyecto.json');
  const pj = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(proyectoValido(p.datos, pj.id, fs.readFileSync(f), JSON.parse(fs.readFileSync(path.join(p.datos, 'indice.json'), 'utf8'))[pj.id]));
  assert.strictEqual(util.evento('Bash', { command: 'ls' }, { cwd: p.raiz }).cwd, p.raiz);
});

test('NODE_TEST_CONTEXT llega a los procesos hijos y nietos', () => {
  const nieto = "process.stdout.write(require('child_process').execFileSync(process.execPath,['-p','!!process.env.NODE_TEST_CONTEXT']))";
  assert.strictEqual(spawnSync(process.execPath, ['-e', nieto], { encoding: 'utf8' }).stdout.trim(), 'true');
});
