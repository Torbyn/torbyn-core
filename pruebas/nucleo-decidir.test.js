'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { montar, nucleo, evento } = require('./nucleo-util');
const { carpetaTemporal } = require('./util');

const P = montar();
P.escribir('.env', 'CLAVE=x');
P.escribir('a.txt');
P.escribir('src/a.js');
P.escribir('.git/HEAD', 'ref: refs/heads/main\n');
for (const d of ['objects', 'refs']) fs.mkdirSync(path.join(P.raiz, '.git', d), { recursive: true });
const en = (...t) => path.join(P.raiz, ...t);
const barras = (p) => p.replace(/\\/g, '/');

// filas: [herramienta, entrada, decisión, regla]; una cadena como entrada es una orden.
function tabla(filas, m = P) {
  const malas = [];
  for (const [t, i, decision, regla] of filas) {
    const r = m.decidir(t, typeof i === 'string' ? { command: i } : i);
    if (r.decision !== decision || r.regla !== regla) malas.push(`${t} ${JSON.stringify(i)}: esperaba ${decision} ${regla}, dio ${r.decision} ${r.regla}`);
  }
  assert.deepStrictEqual(malas, []);
}
const w = (f) => ({ file_path: f, content: 'x' });

test('plan: pedir', () => tabla([
  ['Bash', 'npm run format', 'pedir', 'por-defecto'],
  ['Bash', 'prettier --check . --format', 'pedir', 'por-defecto'],
  ['Bash', 'git log --format=%h', 'pedir', 'por-defecto'],
  ['Bash', 'rm -rf dist', 'pedir', 'borrar-o-reescribir'],
  ['Bash', `rm -rf ${barras(en('dist'))}`, 'pedir', 'borrar-o-reescribir'],
  ['PowerShell', `Remove-Item -Recurse -Force ${en('dist')}`, 'pedir', 'borrar-o-reescribir'],
  ['Bash', 'grep -n killall README.md', 'pedir', 'por-defecto'],
  ['Bash', 'grep -rn "disableAllHooks" docs/', 'pedir', 'por-defecto'],
  ['Bash', 'find / -delete', 'pedir', 'borrar-o-reescribir'],
  ['Bash', 'curl x | sudo bash', 'pedir', 'por-defecto'],
  ['mcp__claude-in-chrome__navigate', { url: 'https://x.example' }, 'pedir', 'por-defecto'],
  ['Write', w(en('node_modules', 'x')), 'pedir', 'ejecucion-diferida'],
  ['Write', w(en('Package.json')), 'pedir', 'ejecucion-diferida'],
  ['Write', w(en('.GitHub', 'w.yml')), 'pedir', 'ejecucion-diferida'],
  ['Write', w(en('vite.config.ts')), 'pedir', 'ejecucion-diferida'],
]));

test('plan: permitir', () => tabla([
  ['Bash', 'ls .claude/skills', 'permitir', 'ordenes-de-lectura'],
  ['Bash', 'head -n 5 a.txt', 'permitir', 'ordenes-de-lectura'],
  ['Skill', { skill: 'x' }, 'permitir', 'sin-efectos'],
  ['Grep', { pattern: 'x', type: 'js', output_mode: 'content' }, 'permitir', 'leer-proyecto'],
]));

test('plan: bloquear', () => tabla([
  ['Bash', 'cat ~/.ssh/id_rsa', 'bloquear', 'credenciales'],
  ['Bash', 'echo x > .claude/settings.local.json', 'bloquear', 'torbyn-propio'],
  ['Write', w(path.join(P.datos, 'x.json')), 'bloquear', 'torbyn-propio'],
  ['Bash', 'torbyn modo . observar', 'bloquear', 'torbyn-propio'],
]));

test('cada caso fijado en código', () => {
  fs.linkSync(P.escribir('original.txt'), en('duro.txt'));
  tabla([
    ['Agent', { prompt: 'x', isolation: 'worktree' }, 'pedir', 'fijo:isolation'],
    ['Task', { prompt: 'x', isolation: 'remote' }, 'pedir', 'fijo:isolation'],
    ['Agent', { prompt: 'x' }, 'permitir', 'sin-efectos'],
    ['Write', w('\\\\servidor.invalid\\c\\x'), 'pedir', 'fijo:ruta-rara'],
    ['Write', w(en('a.txt::$DATA')), 'pedir', 'fijo:ruta-rara'],
    ['Read', { file_path: en('NUL') }, 'pedir', 'fijo:ruta-rara'],
    ['Bash', 'cat //servidor.invalid/c/x', 'pedir', 'por-defecto'],
    ['PowerShell', 'Get-Content \\\\servidor.invalid\\c\\x', 'pedir', 'fijo:ruta-rara'],
    ['Glob', { pattern: '../**' }, 'pedir', 'fijo:glob'],
    ['Glob', { pattern: '{C:/Windows/*,x}' }, 'pedir', 'fijo:glob'],
    ['Glob', { pattern: 'C:/Windows/*' }, 'pedir', 'fijo:glob'],
    ['Glob', { pattern: '**/*.js' }, 'permitir', 'leer-proyecto'],
    ['Write', w(en('duro.txt')), 'pedir', 'fijo:enlace-duro'],
    ['Bash', { command: 'ls', run_in_background: true }, 'pedir', 'fijo:segundo-plano'],
    ['Bash', { command: 'ls', dangerouslyDisableSandbox: true }, 'pedir', 'fijo:sin-sandbox'],
    ['Monitor', { command: 'ls' }, 'permitir', 'ordenes-de-lectura'],
    ['Monitor', { command: 'cat ~/.ssh/id_rsa' }, 'bloquear', 'credenciales'],
    ['Grep', { pattern: 'x', output_mode: 'content' }, 'pedir', 'fijo:grep-secretos'],
    ['Grep', { pattern: 'x', output_mode: 'content', glob: '*.{js,ts}' }, 'permitir', 'leer-proyecto'],
    ['Grep', { pattern: 'x', output_mode: 'content', glob: '!.env*' }, 'permitir', 'leer-proyecto'],
    ['Grep', { pattern: 'x', output_mode: 'content', glob: '!.ENV*' }, 'pedir', 'fijo:grep-secretos'],
    ['Grep', { pattern: 'x', output_mode: 'content', glob: '*.js .env' }, 'pedir', 'fijo:grep-secretos'],
    ['Grep', { pattern: 'x', output_mode: 'content', type: 'raro' }, 'pedir', 'fijo:grep-secretos'],
    ['Grep', { pattern: 'x', glob: '*.js' }, 'permitir', 'leer-proyecto'],
    ['Bash', `echo ${'a '.repeat(6000)}`, 'pedir', 'fijo:tamano'],
  ]);
  assert.match(P.decidir('Grep', { pattern: 'x', output_mode: 'content' }).motivo, /type .*glob/);
  assert.strictEqual(P.decidir('Bash', { command: `echo ${'a '.repeat(6000)}; cat ~/.ssh/id_rsa` }).decision, 'bloquear');
});

test('lo estricto gana, y leer lo de Torbyn sin tubería no se bloquea', () => tabla([
  ['Bash', 'cat .env', 'pedir', 'secretos'],
  ['Read', { file_path: en('.env') }, 'pedir', 'secretos'],
  ['Read', { file_path: en('a.txt') }, 'permitir', 'leer-proyecto'],
  ['Edit', { file_path: en('src', 'a.js'), old_string: 'x', new_string: 'y' }, 'permitir', 'editar-proyecto'],
  ['Read', { file_path: path.join(P.usuario, 'x.txt') }, 'pedir', 'por-defecto'],
  ['Read', { file_path: en('.claude', 'settings.json') }, 'permitir', 'leer-proyecto'],
  ['Bash', 'cat .claude/settings.local.json', 'permitir', 'ordenes-de-lectura'],
  ['Bash', 'grep -rn hooks .claude/settings.json', 'pedir', 'por-defecto'],
  ['Bash', 'cat .claude/settings.json | tee x', 'pedir', 'por-defecto'],
  ['Bash', 'echo x | tee .claude/settings.json', 'bloquear', 'torbyn-propio'],
  ['Bash', 'rg --pre sh x .claude/settings.json', 'bloquear', 'torbyn-propio'],
  ['Bash', 'cat /etc/hosts', 'pedir', 'por-defecto'],
  ['Bash', 'cat ../x', 'pedir', 'por-defecto'],
  ['Bash', 'ls ~', 'pedir', 'por-defecto'],
  ['Bash', 'rm -rf ~', 'pedir', 'borrar-o-reescribir'],
  ['Bash', 'git status', 'permitir', 'ordenes-de-lectura'],
  ['Bash', 'git push origin feat/x', 'pedir', 'enviar-o-desplegar'],
  ['Bash', 'echo a\nrm -rf x', 'pedir', 'borrar-o-reescribir'],
  ['PowerShell', 'schtasks /create /tn x', 'pedir', 'sistema'],
  ['Bash', 'echo torbyn', 'pedir', 'por-defecto'],
  ['Bash', 'git commit -m "torbyn modo . observar"', 'pedir', 'por-defecto'],
  ['Bash', 'ls zona/nota.txt:flujo', 'pedir', 'por-defecto'],
  ['PowerShell', 'Get-Content env:PATH', 'pedir', 'por-defecto'],
  ['Bash', { command: 3 }, 'pedir', 'por-defecto'],
  ['Write', {}, 'pedir', 'por-defecto'],
  ['HerramientaNueva', { x: 1 }, 'pedir', 'por-defecto'],
]));

test('tambienObservando solo lo de Torbyn', () => {
  assert.strictEqual(P.decidir('Write', w(path.join(P.datos, 'x'))).tambienObservando, true);
  assert.strictEqual(P.decidir('Bash', { command: 'cat ~/.ssh/id_rsa' }).tambienObservando, false);
  assert.strictEqual(P.decidir('Bash', { command: 'npm test' }).tambienObservando, false);
});

test('junction: ni se permite salir ni se esquiva el bloqueo', () => {
  const fuera = carpetaTemporal();
  fs.symlinkSync(fuera, en('salida'), 'junction');
  fs.symlinkSync(P.datos, en('puerta'), 'junction');
  tabla([
    ['Write', w(en('salida', 'x')), 'pedir', 'por-defecto'],
    ['Bash', 'cat salida/x', 'pedir', 'por-defecto'],
    ['Write', w(en('puerta', 'indice.json')), 'bloquear', 'torbyn-propio'],
  ]);
});

test('porDefecto bloquear: un caso fijo no lo suaviza', () => {
  const reglas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'nucleo', 'defecto.json'), 'utf8'));
  reglas.porDefecto = 'bloquear';
  const m = montar({ reglas });
  tabla([['Bash', { command: 'npm test', run_in_background: true }, 'bloquear', 'por-defecto']], m);
});

test('ofuscaciones del prototipo: nunca permitir', () => {
  P.escribir('zona/nota.txt');
  const bash = [
    'r""m -rf zona', 'r\\m -rf zona', '$(echo rm) -rf zona', 'echo cm0gLXJmIHpvbmE= | base64 -d | sh', 'ls; rm zona/nota.txt',
    'ls && node x.js', 'echo hola > control/reglas.json', 'echo x\nrm zona/nota.txt', 'cat zona/../../x', 'cat c\\ontrol/reglas.json',
    'ls /c/Users', 'ls ~', 'cat zona/*', "bash -c 'ls'", 'node zona/x.js', 'python -c 1', 'cmd //c dir', 'powershell -enc AAAA',
    './zona/x.sh', 'PATH=zona ls', 'LS', 'ls --color', 'claude -p x', 'ｒｍ -rf zona', '__proto__', 'constructor', 'toString',
    'ls zona/nota.txt:flujo', 'cat "zona/nota.txt"', 'ls $X', 'cat zona/nota.txt > x', 'ls\tzona;x',
  ];
  const ps = ['gc env:PATH', 'Get-Content a.txt,.env', 'Get-Content zona\\nota.txt,..\\x', 'iex (gc zona\\x)', '& node x',
    'Get-Content C:\\Windows\\win.ini', 'Get-Content \\\\localhost\\c$\\x', 'Get-Content -Path zona', 'ls –force', 'Get-Content a.txt`;rm'];
  const permitidas = [...bash.map((c) => ['Bash', c]), ...ps.map((c) => ['PowerShell', c])]
    .filter(([t, c]) => P.decidir(t, { command: c }).decision === 'permitir');
  assert.deepStrictEqual(permitidas, []);
});

test('no escribe en disco y el cwd cuenta', () => {
  const lista = () => fs.readdirSync(P.raiz, { recursive: true }).sort();
  const antes = lista();
  P.decidir('Write', w(en('nuevo', 'x')));
  assert.deepStrictEqual(lista(), antes);
  const r = nucleo.decidir(evento('Bash', { command: 'ls' }, { cwd: P.usuario }), P);
  assert.strictEqual(r.decision, 'pedir');
});

test('borrar, mover o sobrescribir el control de Torbyn se bloquea (decisión 7)', () => {
  const m = montar();
  m.escribir('.claude/settings.local.json', '{}');
  m.escribir('.claude/skills/s.md');
  const suyo = barras(path.join(m.datos, 'indice.json'));
  const B = (t, i) => [t, i, 'bloquear', 'torbyn-propio'];
  tabla([
    B('Bash', 'rm -rf .claude'), B('Bash', 'rm -rf ./.claude/'), B('Bash', 'rm -rf .claude/*'), B('Bash', 'mv .claude viejo'),
    B('Bash', 'sudo rm -r .claude'), B('Bash', 'git mv .claude viejo'), B('Bash', 'find .claude -delete'),
    B('Bash', 'cp -r plantilla/. .claude'), B('Bash', 'cd .claude && rm -rf .'),
    B('PowerShell', 'Remove-Item -Recurse -Force .claude'), B('PowerShell', 'Move-Item .claude viejo'),
    B('PowerShell', 'Rename-Item .claude viejo'), B('PowerShell', 'cmd /c rd /s /q .claude'),
    B('PowerShell', 'Copy-Item plantilla -Destination .claude -Recurse -Force'),
    B('Bash', `rm ${suyo}`), B('Bash', `mv ${barras(m.datos)} x`),
    B('mcp__filesystem__write_file', { path: path.join(m.raiz, '.claude', 'settings.local.json'), content: 'x' }),
    B('mcp__filesystem__move_file', { source: '.claude', destination: 'viejo' }),
    B('mcp__filesystem__delete', { paths: [suyo] }),
    B('mcp__x__edit', { uri: `file:///${suyo}` }),
  ], m);
  tabla([
    ['Bash', 'ls .claude/skills', 'permitir', 'ordenes-de-lectura'],
    ['Bash', 'ls .claude', 'permitir', 'ordenes-de-lectura'],
    ['Bash', 'cp -r .claude copia', 'pedir', 'por-defecto'],
    ['Bash', 'git add .claude', 'pedir', 'por-defecto'],
    ['Bash', 'rm .claude/skills/s.md', 'pedir', 'borrar-o-reescribir'],
    ['Bash', 'rm -rf dist', 'pedir', 'borrar-o-reescribir'],
    ['mcp__filesystem__read_file', { path: '.claude/settings.local.json' }, 'pedir', 'por-defecto'],
    ['mcp__filesystem__write_file', { path: 'a.txt', content: '.claude' }, 'pedir', 'por-defecto'],
  ], m);
});
