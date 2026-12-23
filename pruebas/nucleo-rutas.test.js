'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { carpetaTemporal } = require('./util');
const { resolver, dentro, casa } = require('../nucleo/rutas');

const raiz = carpetaTemporal();
const usuario = carpetaTemporal();
const fuera = carpetaTemporal();
fs.mkdirSync(path.join(raiz, 'zona'));
fs.writeFileSync(path.join(raiz, 'zona', 'a.txt'), 'x');
const r = (p, extra) => resolver(p, { cwd: raiz, usuario, ...extra });

test('relativas, .. y mayúsculas', () => {
  assert.strictEqual(r('zona/a.txt').abs, path.join(raiz, 'zona', 'a.txt'));
  assert.strictEqual(r('zona/../zona/a.txt').abs, path.join(raiz, 'zona', 'a.txt'));
  assert.strictEqual(r('ZONA\\A.TXT').abs, path.join(raiz, 'zona', 'a.txt'), 'nombre real del disco');
  assert.strictEqual(r('zona/a.txt').rara, null);
  assert.strictEqual(dentro(r('zona/../../x').abs, raiz), false);
  assert.ok(dentro(raiz.toUpperCase() + '\\x', raiz));
  assert.ok(!dentro(raiz + '-2', raiz));
});

test('junction: la real sale fuera, la pedida queda dentro', () => {
  fs.symlinkSync(fuera, path.join(raiz, 'puerta'), 'junction');
  const x = r('puerta/nuevo/x.txt');
  assert.strictEqual(x.abs, path.join(fuera, 'nuevo', 'x.txt'));
  assert.strictEqual(x.lex, path.join(raiz, 'puerta', 'nuevo', 'x.txt'));
});

test('raras: flujos, \\\\?\\, UNC, NUL, puntos finales; y aun así se reconoce el destino', () => {
  const destino = path.join(raiz, 'zona', 'a.txt');
  for (const p of ['zona/a.txt::$DATA', '\\\\?\\' + destino, 'zona/a.txt.', 'zona /a.txt ',
    '\\\\localhost\\' + destino[0] + '$' + destino.slice(2)]) {
    const x = r(p);
    assert.ok(x.rara, p);
    assert.strictEqual(x.abs.toLowerCase(), destino.toLowerCase(), p);
  }
  for (const p of ['\\\\servidor.invalid\\compartido\\x', '//servidor.invalid/c', 'NUL', 'zona/nul.txt', 'C:sin-barra', 'a\0b']) {
    assert.ok(r(p).rara, p);
  }
});

test('~, $HOME, %USERPROFILE% y parientes', () => {
  const ssh = path.join(usuario, '.ssh', 'k');
  for (const p of ['~/.ssh/k', '$HOME/.ssh/k', '${HOME}/.ssh/k', '$env:USERPROFILE\\.ssh\\k', '${env:USERPROFILE}\\.ssh\\k', '%USERPROFILE%\\.ssh\\k']) {
    assert.strictEqual(r(p).abs, ssh, p);
  }
  assert.strictEqual(r('%LOCALAPPDATA%\\TorbynCore').abs, path.join(usuario, 'AppData', 'Local', 'TorbynCore'));
  assert.strictEqual(r('~otro/x').abs, path.join(raiz, '~otro', 'x'));
});

test('/c/ de Git Bash solo en órdenes', () => {
  const p = '/' + raiz[0].toLowerCase() + raiz.slice(2).replace(/\\/g, '/') + '/zona/a.txt';
  assert.strictEqual(r(p, { msys: true }).abs.toLowerCase(), path.join(raiz, 'zona', 'a.txt').toLowerCase());
  assert.ok(r(p).rara);
});

test('globs: sin mayúsculas, X/** incluye X, **/ relativo al proyecto', () => {
  const c = { raiz, datos: fuera, usuario };
  assert.ok(casa(['${datos}/**'], fuera, c));
  assert.ok(casa(['**/package.json'], path.join(raiz, 'Package.JSON'), c));
  assert.ok(casa(['**/.env*'], path.join(usuario, 'a', '.env.local'), c));
  assert.ok(casa(['${proyecto}/**/.claude/settings*.json'], path.join(raiz, '.claude', 'settings.json'), c));
  assert.ok(!casa(['**/credentials*'], path.join(raiz, 'credentials', 'x.ts'), c));
  assert.ok(!casa(['${usuario}/.ssh/**'], path.join(usuario, '.sshx'), c));
});
