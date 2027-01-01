'use strict';
// El hook no lanza ningún proceso. Nada de aquí llega a lanzarse: los lanzadores se sustituyen ANTES de cargar Torbyn.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const util = require('./util');

const js = JSON.stringify;
const HOOK = path.join(util.REPO, 'hook', 'hook.js');

// Ejecuta un guion de node con los dos puntos de lanzamiento cambiados por un registro, y sin la marca de pruebas, para
// que nada pueda portarse distinto por saber que lo prueban.
function vigilado(guion, args, input = '') {
  const d = util.carpetaTemporal();
  const registro = path.join(d, 'lanzados.txt');
  const falso = path.join(d, 'falso.js');
  fs.writeFileSync(registro, '');
  fs.writeFileSync(falso, `
    const cp = require('child_process'), fs = require('fs');
    const anotar = (o) => fs.appendFileSync(${js(registro)}, [o.file, ...(o.args ?? []).slice(1)].join(' ').slice(0, 200) + '\\n');
    cp.ChildProcess.prototype.spawn = function (o) { anotar(o); return 0; };
    process.binding('spawn_sync').spawn = (o) => { anotar(o); return { pid: 0, status: 0, signal: null, output: null }; };
    delete process.env.NODE_TEST_CONTEXT;
  `);
  const r = spawnSync(process.execPath, ['--require', falso, guion, ...args], { input, encoding: 'utf8', timeout: 20000 });
  return { ...r, lanzados: fs.readFileSync(registro, 'utf8').split('\n').filter(Boolean) };
}

test('control: el registro ve lo que se lanza', () => {
  const f = path.join(util.carpetaTemporal(), 'x.js');
  fs.writeFileSync(f, "const cp = require('child_process'); cp.spawn('a.exe', ['1']); cp.spawnSync('b.exe'); cp.exec('c');");
  assert.strictEqual(vigilado(f, []).lanzados.length, 3);
});

test('el hook avisa sin lanzar nada: al encolar, al bloquear y con el control alterado', () => {
  const p = util.proyecto();
  const correr = (tool, input) => vigilado(HOOK, [p.dir], js(util.evento(tool, input, { cwd: p.raiz })));
  const casos = [
    [() => correr('Bash', { command: 'node suma.js 4 5' }), /QUEUED/, 'Torbyn: waiting for your decision'],
    [() => correr('Write', { file_path: path.join(p.raiz, '.claude', 'settings.json'), content: '{}' }), /BLOCKED/, 'Torbyn: blocked a change to Torbyn'],
    [() => { fs.appendFileSync(path.join(p.dir, 'reglas.json'), ' '); return correr('Bash', { command: 'pwd' }); }, /changed outside Torbyn/, 'Torbyn: guard tampered with'],
  ];
  for (const [hacer, respuesta, titulo] of casos) {
    const r = hacer();
    assert.match(r.stdout, respuesta);
    assert.ok(JSON.parse(r.stdout).systemMessage.startsWith(titulo));
    assert.deepStrictEqual(r.lanzados, [], titulo);
  }
});

// La lista entera de sitios que lanzan procesos. Uno nuevo hay que añadirlo aquí a sabiendas.
test('solo lanza procesos el instalador', () => {
  const vistos = [];
  const mirar = (d) => {
    for (const e of fs.readdirSync(path.join(util.REPO, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) mirar(rel);
      else if (/\.[cm]?js$/.test(e.name)) {
        const s = fs.readFileSync(path.join(util.REPO, rel), 'utf8').replace(/^\s*\/\/.*$/gm, '')
          // Un patrón que busca esas palabras en guiones ajenos: solo esa línea, y solo si es una expresión regular y nada más.
          .replace(/^const LANZA_PROCESOS = \/(?:[^\/\\\n]|\\.)+\/;$/m, '');
        if (/child_process|spawn_sync|process\.binding|process_wrap/.test(s)) {
          vistos.push(`${rel}: ${s.match(/\bcp\.\w+\(/g)?.join(' ')}`);
          assert.doesNotMatch(s, /powershell\.exe|EncodedCommand|wscript|mshta|msg\.exe/i, rel);
        }
      }
    }
  };
  for (const d of ['bin', 'estado', 'hook', 'instalar', 'nucleo']) mirar(d);
  assert.deepStrictEqual(vistos.sort(), [
    'instalar/comun.js: cp.spawnSync( cp.spawnSync( cp.spawnSync(', // autoprueba del hook y versión de Claude Code
    'instalar/git.js: cp.spawnSync(', // git, para que ignore los ajustes
  ]);
});
