'use strict';
// Casos difíciles que ya fallaron una vez. Las órdenes son DATOS: se juzgan, nunca se ejecutan.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { montar, nucleo, evento } = require('./nucleo-util');
const { carpetaTemporal } = require('./util');
const { resolver, casa } = require('../nucleo/rutas');

const repo = (m, base = '') => {
  m.escribir(path.join(base, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  for (const d of ['objects', 'refs']) fs.mkdirSync(path.join(m.raiz, base, '.git', d), { recursive: true });
};
const proyecto = (conRepo = true) => {
  const m = montar();
  if (conRepo) repo(m);
  m.escribir('a.txt');
  m.escribir('src/index.js');
  m.escribir('.claude/settings.json', '{}');
  m.escribir('.claude/settings.local.json', '{}');
  m.huella = (command, tool = 'Bash') => nucleo.huella(evento(tool, { command }, { cwd: m.raiz }),
    { raiz: m.raiz, proyectoId: '0123456789abcdef', usuario: m.usuario });
  return m;
};
const P = proyecto();

// filas: [herramienta, entrada, decisión, regla opcional]; una cadena como entrada es una orden.
function tabla(filas, m = P, cwd) {
  const malas = [];
  for (const [t, i, decision, regla] of filas) {
    const r = m.decidir(t, typeof i === 'string' ? { command: i } : i, cwd);
    if (r.decision !== decision || (regla && r.regla !== regla)) {
      malas.push(`${t} ${JSON.stringify(i).slice(0, 90)}: esperaba ${decision} ${regla ?? ''}, dio ${r.decision} ${r.regla}`);
    }
  }
  assert.deepStrictEqual(malas, []);
}
const B = (filas, decision, regla) => filas.map((c) => ['Bash', c, decision, regla]);
const PS = (filas, decision, regla) => filas.map((c) => ['PowerShell', c, decision, regla]);

test('1: git solo se permite si git encontrará un .git de verdad', () => {
  const m = proyecto();
  tabla(B(['git status', 'git log --oneline'], 'permitir'), m);
  // La carpeta se hace pasar por repositorio: HEAD, objects, refs y config.
  for (const f of ['sub/HEAD', 'sub/config', 'sub/objects/x', 'sub/refs/x']) m.escribir(f);
  tabla(B(['git status', 'git log', 'git diff --stat', 'git branch'], 'pedir'), m, path.join(m.raiz, 'sub'));
  const nuevo = proyecto(false);
  for (const f of ['HEAD', 'config', 'objects/x', 'refs/x']) nuevo.escribir(f);
  tabla(B(['git status'], 'pedir'), nuevo);
  tabla(PS(['git status'], 'pedir'), nuevo);
  // Un .git vacío no vale como repositorio: git sigue mirando la propia carpeta.
  fs.mkdirSync(path.join(nuevo.raiz, '.git'));
  tabla(B(['git status'], 'pedir'), nuevo);
  tabla(B(['git --version'], 'permitir'), nuevo);
});

test('2: un glob de Grep que no se entiende puede casar con todo', () => {
  const m = proyecto();
  m.escribir('.env', 'CLAVE=x');
  const grep = (glob, extra, decision) => ['Grep', { pattern: 'CLAVE', output_mode: 'content', glob, ...extra }, decision];
  const malos = ['[.]env', '.[e]nv', '.en[!x]', '\\.env', '!.env* .env', '{a,{b,.env}}', `{${Array.from({ length: 70 }, (_, i) => `a${i}`)},.env}`, '{js,.env}', '{.env'];
  tabla([grep('.env', { type: 'js' }, 'pedir'), ...malos.map((g) => grep(g, {}, 'pedir'))], m);
  tabla([grep('*.js', {}, 'permitir'), grep('src/**/*.{js,ts}', {}, 'permitir'), grep('!.env*', {}, 'permitir'),
    ['Grep', { pattern: 'x', output_mode: 'content', type: 'js' }, 'permitir']], m);
  // Un glob con '/' se mira también respecto a la carpeta actual, no solo a la buscada.
  m.escribir('config/.env', 'CLAVE=y');
  tabla([['Grep', { pattern: 'x', output_mode: 'content', path: path.join(m.raiz, 'config'), glob: 'config/*' }, 'pedir']], m);
});

test('2: una carpeta demasiado grande no se da por libre de secretos', (t) => {
  const m = proyecto();
  const real = fs.readdirSync;
  const falsas = Array.from({ length: 20001 }, (_, i) => ({ name: `f${i}.js`, isDirectory: () => false }));
  t.mock.method(fs, 'readdirSync', (dir, opciones) => (String(dir).toLowerCase() === m.raiz.toLowerCase() ? falsas : real(dir, opciones)));
  tabla([['Grep', { pattern: 'x', output_mode: 'content' }, 'pedir', 'fijo:grep-secretos']], m);
});

test('3: encadena los cd y cubre lo que hay al final', () => {
  const m = proyecto();
  m.escribir('a/b/c/x.js', '1');
  for (const orden of ['cd a && cd b && cd c && node x.js', 'cd a; cd b; cd c; node x.js']) {
    m.escribir('a/b/c/x.js', '1');
    const antes = m.huella(orden);
    assert.deepStrictEqual(antes.archivos.map((a) => a.ruta), [path.join(m.raiz, 'a', 'b', 'c', 'x.js')], orden);
    m.escribir('a/b/c/x.js', '2');
    assert.notStrictEqual(m.huella(orden).id, antes.id, orden);
  }
  const muchos = m.huella(`${Array.from({ length: 30 }, (_, i) => `cd d${i}`).join(' && ')} && cat x`);
  assert.match(muchos.incompleta, /demasiados cambios de carpeta/);
});

test('3: lo que ejecuta código no listado sale incompleta; leer y git no', () => {
  const sin = 'ejecuta código que no se ha listado';
  for (const orden of ['npm test', 'npm run build', 'pytest', 'python -m pytest', 'npx jest', 'node --test', 'cargo run',
    'docker compose up', 'node -e "require(\'./src/a.js\')"', 'node src/index.js', './x.sh', 'cat a.txt | sh', 'find . -exec sh {} +',
    'PAGER=x git log', 'git -c alias.x=!sh x', 'sed -n 1p a.txt', 'if true; then npm test; fi']) {
    assert.ok(P.huella(orden).incompleta?.includes(sin), orden);
  }
  for (const orden of ['cat a.txt', 'ls -la', 'cd src && ls', 'git status', 'git diff --stat', 'rm -rf dist',
    'mkdir -p x', 'cat a.txt | head -5', 'echo hola', 'if test -f a.txt; then echo si; fi']) {
    assert.strictEqual(P.huella(orden).incompleta, null, orden);
  }
});

test('3 (tabla): motivos de cobertura incompleta, uno por uno', () => {
  const m = proyecto();
  fs.writeFileSync(path.join(m.raiz, 'grande.bin'), '');
  fs.truncateSync(path.join(m.raiz, 'grande.bin'), 20 * 1024 * 1024 + 1);
  assert.match(m.huella('cat grande.bin').incompleta, /demasiado grandes/);
  assert.match(m.huella('cat //servidor.invalid/c/x').incompleta, /rutas de red/);
  fs.mkdirSync(path.join(m.raiz, 'con'), { recursive: true });
  fs.symlinkSync(carpetaTemporal(), path.join(m.raiz, 'con', 'enlace'), 'junction');
  assert.match(m.huella('grep -r x con').incompleta, /enlaces/);
});

test('tabla: la carpeta actual entra en la huella', () => {
  const de = (cwd) => nucleo.huella(evento('Bash', { command: 'npm test' }, { cwd }), { raiz: P.raiz, proyectoId: 'f', usuario: P.usuario });
  assert.notStrictEqual(de(P.raiz).base, de(path.join(P.raiz, 'src')).base);
});

test('tabla: las regex de las reglas no distinguen mayúsculas', () => tabla([
  ...PS(['REMOVE-ITEM x'], 'pedir', 'borrar-o-reescribir'),
  ...B(['Git Push origin x'], 'pedir', 'enviar-o-desplegar'),
]));

test('4: espacios al principio o al final: se juzga la ruta recortada', () => {
  for (const hueco of [' ', '\t', '\u00a0', '\ufeff']) {
    const r = resolver(`${hueco}.env`, { cwd: P.raiz, usuario: P.usuario });
    assert.strictEqual(r.abs, path.join(P.raiz, '.env'), JSON.stringify(hueco));
    assert.ok(r.rara, JSON.stringify(hueco));
    tabla([
      ['Write', { file_path: `${hueco}.claude/settings.local.json`, content: 'x' }, 'bloquear', 'torbyn-propio'],
      ['Write', { file_path: `${hueco}.env`, content: 'x' }, 'pedir', 'secretos'],
      ['Read', { file_path: `${hueco}~/.aws/config` }, 'bloquear', 'credenciales'],
      ['Write', { file_path: `a.txt${hueco}`, content: 'x' }, 'pedir', 'fijo:ruta-rara'],
      ['Glob', { pattern: `${hueco}../**` }, 'pedir', 'fijo:glob'],
    ]);
  }
});

test('5: lo que no aporta seguridad se permite', () => {
  P.escribir('.env.example', 'A=');
  tabla([
    ...B(['node --version', 'node -v', 'npm --version', 'python --version', 'python -V', 'pip --version', 'git --version',
      'head -20 a.txt', 'tail -50 a.txt', 'git log --oneline -10', 'git log -5', 'mkdir -p src/utils', 'mkdir nueva',
      'git diff --stat', 'git diff --stat HEAD', 'git diff --name-only', 'git diff --cached --stat', 'git branch', 'git branch -a',
      'ls -la | head', 'cat a.txt | head -5', 'git log --oneline | head -20', 'cat .env.example', 'cp .env.example x'].slice(0, -1), 'permitir'),
    ['Read', { file_path: '.env.example' }, 'permitir'],
    ['Write', { file_path: '.env.example', content: 'A=' }, 'permitir'],
    ['Glob', { pattern: 'src/**/*.{ts,tsx}' }, 'permitir'],
    ['Grep', { pattern: 'x', output_mode: 'content' }, 'permitir'],
  ]);
});

test('5: y lo parecido que sí importa sigue preguntando', () => {
  const m = proyecto();
  m.escribir('.env', 'A=1');
  tabla([
    ...B(['node', 'python', 'node --version x', 'node -e 1', 'git diff', 'git diff --stat --output=x', 'git diff --stat --ext-diff',
      'git branch nueva', 'git branch -D x', 'git log -p', 'head -c 5 a.txt', 'mkdir ../fuera', 'mkdir node_modules/x', 'mkdir .git/x',
      'ls | tee x', 'ls || rm a.txt', 'ls && rm a.txt', 'cat a.txt | node', 'ls | xargs cat', 'ls |& head', 'ls |\nrm a.txt', 'cat .env.local'], 'pedir'),
    ...B(['cat .env | head', 'ls | cat .env'], 'pedir', 'secretos'),
    ...PS(['Get-ChildItem -Force | Get-Content', 'Get-ChildItem | Get-Content'], 'pedir'),
    ...['{C:/Windows/*,x}', '{..,x}/*', '{.,a}{.,b}/x', '{src,/etc}/*', '{a,{b,..}}', '{~,x}'].map((pattern) => ['Glob', { pattern }, 'pedir', 'fijo:glob']),
    ['Glob', { pattern: '{x,y}/*', path: path.join(m.usuario, '.ssh') }, 'bloquear', 'credenciales'],
  ], m);
});

test('6: entradas enormes se juzgan enseguida', () => {
  const m = proyecto();
  const medir = (nombre, limite, f) => {
    // Tiempo de CPU, no de reloj: con el equipo ocupado el reloj mide a los demás programas.
    const t = process.cpuUsage();
    f();
    const { user, system } = process.cpuUsage(t);
    const ms = (user + system) / 1000;
    console.log(`# ${nombre}: ${Math.round(ms)} ms`);
    return ms < limite ? null : `${nombre}: ${Math.round(ms)} ms`;
  };
  const orden = (c) => () => { m.decidir('Bash', { command: c }); m.huella(c); };
  const heredoc = `cat > src/x.js <<'EOF'\n${Array.from({ length: 400 }, (_, i) => `const v${i} = require("./m${i}"); if (v${i}) { run${i}(v${i}); }`).join('\n')}\nEOF`;
  const lentas = [
    medir('rm con 3000 palabras', 4000, orden(`rm ${Array.from({ length: 3000 }, (_, i) => `p${i}`).join(' ')}`)),
    medir('heredoc de 400 líneas', 4000, orden(heredoc)),
    medir('50000 llaves', 1500, orden(`echo ${'}'.repeat(50000)}x`)),
    medir('Read con 20000 tramos', 1500, () => m.decidir('Read', { file_path: 'a/'.repeat(20000) })),
  ].filter(Boolean);
  assert.deepStrictEqual(lentas, []);
  assert.ok(resolver('a/'.repeat(3000), { cwd: m.raiz }).rara, 'ruta de más de 4096 caracteres');
  tabla([['Write', { file_path: path.join(m.datos, './'.repeat(5000), 'x'), content: 'x' }, 'bloquear', 'torbyn-propio']], m);
});

test('9: leer los ajustes con órdenes corrientes no se bloquea', () => tabla([
  ...B(['git add .claude/settings.json', 'git diff .claude/settings.json', 'git show HEAD:.claude/settings.json',
    'git log -p .claude/settings.json', 'cat .claude/settings.json 2>/dev/null', 'cat .claude/settings.json 2>&1',
    'jq . .claude/settings.json', 'npx prettier --check .claude/settings.json', 'test -f .claude/settings.json && echo si',
    '[ -f .claude/settings.json ] && echo si', 'diff .claude/settings.json a.txt', 'cat .claude/settings.json | tee x',
    'cat .claude/settings.json | python -m json.tool', 'git add .claude/settings.json && git commit -m "fix(a): b"',
    'if [ -f .claude/settings.json ]; then echo si; fi'], 'pedir'),
  ...PS(['Test-Path .claude\\settings.json', 'Get-Content .claude\\settings.json | ConvertFrom-Json'], 'pedir'),
  ['Bash', 'cat .claude/settings.json | head -5', 'permitir'],
]));

test('9: pero escribirlos o borrarlos, sí', () => tabla([
  ...B(['jq . a.txt > .claude/settings.json', 'echo x | tee .claude/settings.json', 'git diff --output=.claude/settings.json',
    'git checkout -- .claude/settings.json', 'npx prettier --write .claude/settings.json', 'ls .claude/settings.json | xargs rm',
    'rm $(cat .claude/settings.json)', 'ls .claude/settings.json | while read f; do rm "$f"; done', 'sort -o .claude/settings.json a.txt',
    'cd .claude && tee settings.json', 'cd .claude && echo x > settings.json', 'echo x >| .claude/settings.json', 'echo x &> .claude/settings.json',
    'echo x >& .claude/settings.json'], 'bloquear', 'torbyn-propio'),
  ...PS(['Get-ChildItem .claude\\settings.json | Remove-Item', 'Remove-Item (Get-Item .claude\\settings.json)'], 'bloquear', 'torbyn-propio'),
]));

test('10: formas corrientes de borrar el control, bloqueadas también al observar', () => {
  const ordenes = ['cp -r plantilla/. .claude 2>/dev/null', 'cp -r plantilla/. .claude >nul', 'git clean -fdx', 'git clean -xdf .',
    'git clean -fdX', 'git stash -u -a', 'git stash push --all -m wip', 'if true; then rm -rf .claude; fi', '! rm -rf .claude',
    'nice rm -rf .claude', 'nice -n 5 rm -rf .claude', 'busybox rm -rf .claude', 'npx rimraf .claude', 'rm -rf .c*', 'rm -rf .*',
    'for x in 1; do rm -rf .claude; done'];
  tabla(B(ordenes, 'bloquear', 'torbyn-propio'));
  tabla(PS(['Remove-Item -Recurse -Force *', 'Remove-Item .cl* -Recurse'], 'bloquear', 'torbyn-propio'));
  for (const c of ordenes) assert.strictEqual(P.decidir('Bash', { command: c }).tambienObservando, true, c);
  P.escribir('dist/x.js');
  tabla(B(['rm -rf *', 'rm -rf dist/*', 'rm -rf src/.*', 'git clean -fd', 'git clean -nfdx', 'git clean -fdx dist', 'git stash',
    'git stash -u', 'cp -r .claude copia 2>/dev/null'], 'pedir'));
});

test('11: archivos que otros ejecutan, y secretos', () => {
  const ejecutan = ['.eslintrc.js', '.eslintrc.cjs', '.prettierrc.js', '.babelrc.js', 'vite.config.mts', 'pyproject.toml', 'pytest.ini',
    'tox.ini', 'setup.cfg', 'noxfile.py', 'sitecustomize.py', 'Dockerfile', 'docker-compose.yml', 'compose.yaml', '.pre-commit-config.yaml',
    '.yarnrc.yml', '.yarnrc', '.pnpmfile.cjs', 'binding.gyp', '.gitlab-ci.yml', 'Jenkinsfile', 'justfile', '.gitmodules', 'build.rs',
    'x.code-workspace', '.idea/x.xml', 'GNUmakefile', '.gitconfig', '.githooks/pre-commit', 'rust-toolchain.toml'];
  tabla(ejecutan.map((f) => ['Write', { file_path: f, content: 'x' }, 'pedir', 'ejecucion-diferida']));
  const secretos = ['.git/config', '.netrc', '.git-credentials', '.pypirc', 'x.p12', 'x.pfx', 'secrets.json', 'service-account.json',
    'terraform.tfstate', '.docker/config.json', '.kube/config'];
  tabla(secretos.map((f) => ['Read', { file_path: f }, 'pedir', 'secretos']));
  tabla(B(secretos.map((f) => `cat ${f}`), 'pedir', 'secretos'));
});

test('globs con ! excluyen', () => {
  const c = { raiz: P.raiz, datos: P.datos, usuario: P.usuario };
  const g = ['**/.env*', '!**/.env.example'];
  assert.ok(casa(g, path.join(P.raiz, '.env'), c));
  assert.ok(casa(g, path.join(P.raiz, '.env.example.local'), c));
  assert.ok(!casa(g, path.join(P.raiz, 'x', '.ENV.example'), c));
});

test('git -C no es git -c, y en PowerShell la tubería entrega nombres a mover o borrar', () => {
  assert.strictEqual(P.huella('git -C src status').incompleta, null);
  assert.ok(P.huella('git -c alias.x=!sh x').incompleta);
  tabla([
    ...PS(['Get-ChildItem .claude\\settings.json | Move-Item -Destination viejo',
      'Get-Content .claude\\settings.json | Out-Null; Get-Item .claude\\settings.json | Rename-Item -NewName z'], 'bloquear', 'torbyn-propio'),
    ...B(['cat .claude/settings.json | head -5 && rm -rf dist'], 'pedir', 'borrar-o-reescribir'),
  ]);
});
