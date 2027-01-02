'use strict';
// Las instrucciones usan la copia protegida con su ruta completa y no tocan el Path de la persona.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { REPO } = require('./util');

const PROPIA = '& "$env:LOCALAPPDATA\\TorbynCore\\bin\\bin\\torbyn.cmd" ';
for (const f of ['README.md', 'README.es.md']) {
  test(`${f}: cada orden que se copia lleva la ruta completa`, () => {
    const texto = fs.readFileSync(path.join(REPO, f), 'utf8');
    assert.doesNotMatch(texto, /SetEnvironmentVariable|setx/i);
    const ordenes = [...texto.matchAll(/```powershell\r?\n([\s\S]*?)```/g)].flatMap((m) => m[1].split(/\r?\n/)).map((l) => l.trim()).filter((l) => /torbyn/i.test(l) && !l.startsWith('#'));
    assert.ok(ordenes.length >= 6, String(ordenes.length));
    for (const o of ordenes) assert.ok(o.startsWith(PROPIA) || /^\.\\bin\\torbyn\.cmd inst/.test(o) || /^(git clone|cd) /.test(o), o);
  });
}
