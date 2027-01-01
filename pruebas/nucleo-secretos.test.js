'use strict';
// Archivos que suelen guardar claves: leerlos pregunta. Las órdenes son datos: se juzgan, nunca se ejecutan.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const util = require('./util');
const { instalado } = require('./instalar-util');
const { cargarReglas } = require('../nucleo');
const { puedeTenerClaves } = require('../nucleo/claves');
const { montar, nucleo } = require('./nucleo-util');

const LOCAL = '.claude/settings.local.json';

test('los ajustes de Claude Code no se leen sin preguntar, se pidan como se pidan', () => {
  const P = montar();
  const f = P.escribir(LOCAL, '{"env":{"K":"x"}}');
  P.escribir('a.txt');
  const casos = [
    ...[f, f.toUpperCase(), LOCAL, `${f}.`, `${f}::$DATA`, `\\\\?\\${f}`, '.claude/./x/../settings.local.json'].map((file_path) => ['Read', { file_path }]),
    ...[{ path: f }, { path: '.claude' }, {}, { glob: '*.json' }, { glob: '.claude/**' }, { type: 'json' }, { output_mode: 'content' }].map((o) => ['Grep', { pattern: 'K', ...o }]),
    ['mcp__fs__read_file', { path: LOCAL }],
    ...['cat F', 'head F', 'tail -n 3 F', 'wc -l F', 'cat a.txt F', 'cat F | head -5', 'cat "F"', 'cat .claude//settings.local.json', 'cat .CLAUDE/Settings.Local.Json', 'cat .claude/settings.*',
      'grep K F', 'jq .env F', 'sed -n 1,9p F', 'cp F b.json', 'base64 F', 'cat < F', 'cd .claude && cat settings.local.json', 'git diff --no-index a.txt F'].map((c) => ['Bash', { command: c.replaceAll('F', LOCAL) }]),
    ...['Get-Content F', 'Get-Content "F"', 'Get-Content a.txt,F', 'Get-Content -Raw F', 'gc F', 'type F', 'Select-String K F', '[IO.File]::ReadAllText("F")', 'Get-ChildItem .claude | Get-Content']
      .map((c) => ['PowerShell', { command: c.replaceAll('F', '.claude\\settings.local.json') }]),
  ];
  for (const [tool, input] of casos) assert.notStrictEqual(P.decidir(tool, input).decision, 'permitir', `${tool} ${JSON.stringify(input)}`);
});

test('otros sitios habituales con claves preguntan; los archivos corrientes, no', () => {
  const P = montar();
  const leer = (a) => P.decidir('Read', { file_path: path.join(P.raiz, a) }).decision;
  for (const a of ['.claude/settings.json', '.claude.json', '.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', '.codex/config.toml', '.gemini/settings.json', '.dev.vars', 'secrets.toml',
    '.secrets/x', 'local.settings.json', 'terraform.tfvars.json', 'kubeconfig.yaml', 'android/key.properties', '.m2/settings.xml', 'serviceAccountKey.json', 'client_secret_1.json', 'token.json',
    'private_key.json', '.pgpass', '.vault-token', 'wp-config.php', 'x.ovpn', 'passwords.txt', '.bash_history', '.vscode/sftp.json']) assert.strictEqual(leer(a), 'pedir', a);
  for (const a of ['package.json', 'config.json', 'tokens.json', 'appsettings.json', 'docker-compose.yml', 'gradle.properties', '.env.example', '.vscode/settings.json', 'settings.json', 'src/token.js',
    'src/password.js', 'kubeconfig.go', '.claude/CLAUDE.md', '.claude/commands/x.md']) assert.strictEqual(leer(a), 'permitir', a);
});

test('recién instalado, buscar por el proyecto no pregunta; con una clave en los ajustes, sí', () => {
  const p = instalado({ ajustes: '{"permissions":{"allow":["Bash(npm run test:*)","WebFetch(domain:docs.python.org)"]}}' });
  const reglas = cargarReglas(path.join(p.dir, 'reglas.json'));
  const buscar = (input) => nucleo.decidir(util.evento('Grep', { pattern: 'x', ...input }, { cwd: p.raiz }), { ...p, reglas }).decision;
  for (const o of [{}, { output_mode: 'content' }, { glob: '**/*.json' }, { path: '.claude' }]) assert.strictEqual(buscar(o), 'permitir', JSON.stringify(o));
  const a = JSON.parse(fs.readFileSync(p.local, 'utf8'));
  fs.writeFileSync(p.local, JSON.stringify({ ...a, env: { LO_QUE_SEA: 'abc' } }));
  for (const o of [{}, { glob: '**/*.json' }, { path: '.claude' }]) assert.strictEqual(buscar(o), 'pedir', JSON.stringify(o));
  assert.strictEqual(buscar({ glob: '*.js' }), 'permitir');
});

test('qué puede ser una clave dentro de esos archivos', () => {
  const f = path.join(util.carpetaTemporal(), 'x.json');
  const puede = (texto) => { fs.writeFileSync(f, texto); return puedeTenerClaves(f, 'C:\\datos'); };
  const larga = 'a1'.repeat(10); // inventada
  for (const o of [{ env: { X: 'abc' } }, { apiKeyHelper: 'x.cmd' }, { permissions: { allow: [`Bash(curl -H "X: ${larga}")`] } }, { permissions: { allow: ['Bash(PASSWORD=x npm test)'] } },
    { mcpServers: { a: { args: ['--token', 'x'] } } }, { mcpServers: { a: { headers: { Authorization: 'Bearer abc' } } } }, { mcpServers: { a: { url: 'https://u:c@example.com' } } },
    { a: '12345678-1234-1234-1234-123456789abc' }]) assert.strictEqual(puede(JSON.stringify(o)), true, JSON.stringify(o));
  for (const o of [{}, { model: 'x', permissions: { allow: ['Bash(npm run build)', 'mcp__servidor__una_herramienta_con_nombre_largo'] } }, { env: { DEBUG: '1', X: '' } },
    { mcpServers: { a: { command: 'npx', args: ['-y', 'paquete'], env: { GITHUB_TOKEN: '${GITHUB_TOKEN}' }, headers: { Authorization: 'Bearer ${TOKEN}' } } } },
    { hooks: { PreToolUse: [{ hooks: [{ command: 'cmd', args: [`C:\\datos\\proyectos\\${larga}\\hook.cmd`] }] }] } }]) assert.strictEqual(puede(JSON.stringify(o)), false, JSON.stringify(o));
  for (const texto of ['', '{ roto', `"${'x'.repeat(300 * 1024)}"`]) assert.strictEqual(puede(texto), true);
  const antes = Date.now();
  puede(JSON.stringify({ a: 'a'.repeat(250 * 1024), b: '://'.repeat(1000) }));
  assert.ok(Date.now() - antes < 1000);
});

test('los secretos de fábrica valen también con un archivo de reglas anterior, y se pueden excluir', () => {
  const viejas = JSON.parse(fs.readFileSync(path.join(util.REPO, 'nucleo', 'defecto.json'), 'utf8'));
  const con = (secretos) => {
    const P = montar({ reglas: { ...viejas, secretos } });
    return (a) => P.decidir('Read', { file_path: path.join(P.raiz, a) }).decision;
  };
  const leer = con(['**/.env*', '**/lo-mio.txt', '!**/.env.example']);
  for (const a of [LOCAL, '.mcp.json', '.env', 'lo-mio.txt']) assert.strictEqual(leer(a), 'pedir', a);
  assert.strictEqual(leer('.env.example'), 'permitir');
  const abierta = con([...viejas.secretos, '!**/.mcp.json']);
  assert.strictEqual(abierta('.mcp.json'), 'permitir');
  assert.strictEqual(abierta(LOCAL), 'pedir');
});
