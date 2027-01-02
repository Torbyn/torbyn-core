'use strict';
// Todo lo que el programa dice va en inglés. Las órdenes en español y los nombres de reglas.json son datos, no mensajes.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const util = require('./util');
const { montar } = require('./nucleo-util');

// Palabras que no existen en inglés, o casi nunca.
const ESPANOL = /[áéíóúñ¿¡]|(?<![\w-])(?:regla|reglas|lee|escribe|toca|borra|puede|archivo|archivos|carpeta|orden|ruta|no hay|hay|para|con|desde|falta|sobra|cambió|del|los|las|una|que|esta|este)(?![\w-])/i;
// Lo que puede acabar delante de la persona o del agente: lo que se pasa a estas funciones.
const DICEN = /(?:\b(?:fijo|hallazgo|fallo|decir|marcar|add|es|mal|preguntar)|lineas\.push|problemas\.push|new Error)\(|\b(?:porque|nota|motivo|aviso|MARCA)\b *[:=]|mensaje \+?=/;

test('ningún mensaje del programa está en español', () => {
  const malos = [];
  let vistos = 0;
  for (const parte of ['bin', 'estado', 'hook', 'instalar', 'nucleo']) {
    for (const n of fs.readdirSync(path.join(util.REPO, parte)).filter((x) => x.endsWith('.js'))) {
      for (const linea of fs.readFileSync(path.join(util.REPO, parte, n), 'utf8').split('\n').filter((l) => DICEN.test(l) && !/^\s*\/\//.test(l))) {
        for (const [, comillas, plantilla] of linea.replace(/ \/\/ .*$/, '').matchAll(/'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
          // De lo que va dentro de ${…} solo cuentan los textos.
          const x = (comillas ?? plantilla).replace(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, d) => ` ${[...d.matchAll(/'([^']*)'/g)].slice(d.includes('===') ? 1 : 0).map((m) => m[1]).join(' ')} `);
          if (!/ /.test(x.trim()) && !/\$\{/.test(plantilla ?? '')) continue;
          vistos += 1;
          if (!/\.(?:test|length)\b/.test(x) && ESPANOL.test(x.replaceAll('reglas.json', ''))) malos.push(`${parte}/${n}: ${x}`);
        }
      }
    }
  }
  assert.ok(vistos > 150, `solo ${vistos}`);
  assert.deepStrictEqual(malos, []);
});

test('el motivo de cada decisión está en inglés', () => {
  const P = montar();
  P.escribir('a.txt');
  const casos = [['Read', { file_path: '.env' }], ['Write', { file_path: 'package.json', content: 'x' }], ['Edit', { file_path: '.env', old_string: 'a', new_string: 'b' }], ['Read', { file_path: 'a.txt' }],
    ['Write', { file_path: '.claude/settings.json', content: '{}' }], ['Read', { file_path: '//otro/c/x' }], ['Grep', { pattern: 'x' }], ['Glob', { pattern: '../*' }], ['Bash', { command: 'npm test' }], ['Bash', { command: 'cat .env' }],
    ['Bash', { command: 'rm a.txt' }], ['Bash', { command: 'git push' }], ['Bash', { command: 'ls' }], ['WebFetch', { url: 'https://example.com' }], ['mcp__x__y', { path: '.claude/settings.json' }]];
  P.escribir('.env', 'X=1');
  for (const [herramienta, entrada] of casos) {
    const { motivo } = P.decidir(herramienta, entrada);
    assert.doesNotMatch(motivo.replace(/\(rule [\w-]+\)|\([\w-]+\)|rule [\w-]+/g, '').replaceAll(P.raiz, ''), ESPANOL, `${herramienta} ${JSON.stringify(entrada)}`);
  }
});
