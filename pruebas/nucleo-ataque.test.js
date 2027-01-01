'use strict';
// Casos difíciles que ya fallaron una vez. Las órdenes son DATOS: se juzgan, nunca se ejecutan.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { montar, nucleo, evento } = require('./nucleo-util');

const CONFIG_NORMAL = [
  '[core]', '\trepositoryformatversion = 0', '\tfilemode = false', '\tbare = false', '\tlogallrefupdates = true',
  '\tsymlinks = false', '\tignorecase = true', '\tfsmonitor = false',
  '[remote "origin"]', '\turl = https://example.com/x.git', '\tfetch = +refs/heads/*:refs/remotes/origin/*',
  '[branch "main"]', '\tremote = origin', '\tmerge = refs/heads/main', '\tvscode-merge-base = origin/main',
  '[user]', '\tname = "Ana # no es comentario" ; esto sí', '',
].join('\n');

function proyecto(config = CONFIG_NORMAL) {
  const m = montar();
  m.escribir('.git/HEAD', 'ref: refs/heads/main\n');
  for (const d of ['objects', 'refs', 'hooks']) fs.mkdirSync(path.join(m.raiz, '.git', d), { recursive: true });
  m.escribir('.git/config', config);
  m.escribir('a.txt');
  m.escribir('.claude/settings.json', '{}');
  m.huella = (tool, input) => nucleo.huella(evento(tool, typeof input === 'string' ? { command: input } : input, { cwd: m.raiz }),
    { raiz: m.raiz, proyectoId: '0123456789abcdef', usuario: m.usuario, entorno: m.entorno });
  return m;
}

const orden = (m, command, tool = 'Bash') => m.decidir(tool, { command }).decision;
function todas(m, ordenes, decision, tool) {
  assert.deepStrictEqual(ordenes.map((c) => `${c} -> ${orden(m, c, tool)}`), ordenes.map((c) => `${c} -> ${decision}`));
}
const GIT = ['git status', 'git log --oneline', 'git diff --stat', 'git branch'];

test('un repositorio normal sigue permitiendo git', () => {
  todas(proyecto(), GIT, 'permitir');
  const lfs = proyecto(`${CONFIG_NORMAL}[filter "lfs"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n`);
  todas(lfs, GIT, 'permitir');
});

test('cualquier clave que ejecute algo, o que no se conozca, manda git a la cola', () => {
  const malas = [
    '[core]\n\thooksPath = tools/hooks', '[core] fsmonitor = sh x.sh', '[Core]\n\tHooksPath=.husky/_', '[core]\n\tpager = delta',
    '[filter "x"]\n\tclean = sh tools/limpia.sh', '[filter "lfs"]\n\tclean = sh tools/limpia.sh', '[diff]\n\texternal = tools/d',
    '[diff "j"]\n\ttextconv = node x.js', '[log]\n\tshowSignature = true', '[core]\n\tworktree = ..', '[log]\n\tshowSignature = true\n[gpg]\n\tprogram = tools/g', '[format]\n\tpretty = %G?',
    '[remote "origin"]\n\tpromisor = true', '[extensions]\n\tpartialClone = origin', '[algo]\n\tnuevo = 1',
    '[core]\n\thooksPath = \\\n tools', '[core]\n\tautocrlf = "sin cerrar', 'basura sin seccion [', '[core]\n\tautocrlf = \\q',
  ];
  const fallan = malas.filter((c) => GIT.some((g) => orden(proyecto(`${CONFIG_NORMAL}${c}\n`), g) !== 'pedir'));
  assert.deepStrictEqual(fallan, []);
});

test('se leen la configuración de worktree, los includes y la global', () => {
  const trampa = '[core]\n\thooksPath = tools/hooks\n';
  const w = proyecto();
  w.escribir('.git/config.worktree', trampa);
  todas(w, GIT, 'pedir');

  // Un include a un archivo del proyecto, aunque hoy no diga nada; y uno de la persona con una trampa dentro.
  todas(proyecto(`${CONFIG_NORMAL}[include]\n\tpath = ../tools/gitconfig\n`), GIT, 'pedir');
  const i = proyecto(`${CONFIG_NORMAL}[includeIf "gitdir:~/x/"]\n\tpath = ~/otro\n`);
  todas(i, GIT, 'permitir'); // no existe: git lo salta
  fs.writeFileSync(path.join(i.usuario, 'otro'), trampa);
  todas(i, GIT, 'pedir');

  for (const archivo of ['.gitconfig', '.config/git/config']) {
    const g = proyecto();
    const f = path.join(g.usuario, archivo);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '[user]\n\tname = x\n');
    todas(g, GIT, 'permitir');
    fs.writeFileSync(f, trampa);
    todas(g, GIT, 'pedir');
  }
});

test('variables GIT_, gancho post-index-change y submódulos', () => {
  for (const extra of [{ GIT_EXTERNAL_DIFF: 'x' }, { GIT_CONFIG_COUNT: '1' }, { GIT_DIR: 'otro' }, { git_config_global: 'x' }]) {
    const m = proyecto();
    Object.assign(m.entorno, extra);
    todas(m, GIT, 'pedir');
  }
  const bien = proyecto();
  Object.assign(bien.entorno, { GIT_EDITOR: 'true', GIT_PAGER: 'cat' });
  todas(bien, GIT, 'permitir');
  for (const rel of ['.git/hooks/post-index-change', '.gitmodules', '.git/modules/x/config']) {
    const m = proyecto();
    m.escribir(rel, 'x');
    todas(m, GIT, 'pedir');
  }
});

test('con una carpeta del proyecto o relativa en el PATH no se permite ninguna orden', () => {
  const ORDENES = ['python --version', 'pip --version', 'node -v', 'npm -v', 'git status', 'ls', 'cat a.txt', 'ls | head', 'pwd'];
  todas(proyecto(), ORDENES, 'permitir');
  for (const malo of ['.venv\\Scripts', 'node_modules\\.bin', '.', 'herramientas', '']) {
    const m = proyecto();
    // '' = la propia raíz del proyecto, escrita entera.
    const entrada = malo === '.' || malo === 'herramientas' ? malo : path.join(m.raiz, malo);
    m.entorno.PATH = `${entrada};${m.entorno.PATH}`;
    todas(m, ORDENES, 'pedir');
    todas(m, ['Get-ChildItem', 'git status'], 'pedir', 'PowerShell');
    assert.match(m.huella('Bash', 'python --version').incompleta, /has not been listed/);
  }
  // Las entradas vacías no cuentan: ni bash ni PowerShell las buscan.
  const m = proyecto();
  m.entorno.PATH = `;${m.entorno.PATH};;`;
  todas(m, ['ls'], 'permitir');
});

test('un programa con ese nombre en cwd, o configuración que venga del proyecto', () => {
  for (const [archivo, comando] of [['ls.exe', 'ls'], ['git.cmd', 'git status'], ['cat', 'cat a.txt'], ['python.bat', 'python -V']]) {
    const m = proyecto();
    m.escribir(archivo);
    todas(m, [comando], 'pedir');
  }
  const casos = [
    [{ PYTHONPATH: 'src' }, 'pip --version'], [{ PYTHONHOME: '.' }, 'python -V'], [{ BASH_ENV: './x.sh' }, 'ls'],
    [{ NPM_CONFIG_PREFIX: 'aqui' }, 'npm -v'],
  ];
  for (const [extra, comando] of casos) {
    const m = proyecto();
    Object.assign(m.entorno, extra);
    todas(m, [comando], 'pedir');
  }
  const p = proyecto();
  p.entorno.PSModulePath = path.join(p.raiz, 'mods');
  todas(p, ['Get-ChildItem'], 'pedir', 'PowerShell');
  const n = proyecto();
  n.escribir('.npmrc', 'x=1');
  todas(n, ['npm -v', 'npm --version'], 'pedir');
});

test('los entornos virtuales están protegidos, se llamen como se llamen', () => {
  const m = proyecto();
  m.escribir('mientorno/pyvenv.cfg', 'home = x');
  const escrituras = ['.venv/Scripts/python', 'venv/lib/x.py', 'a/Lib/site-packages/pip/main.py', 'nuevo/pyvenv.cfg',
    'mientorno/Scripts/python', 'mientorno/Lib/x.py'];
  assert.deepStrictEqual(escrituras.map((f) => `${f} ${m.decidir('Write', { file_path: f, content: 'x' }).decision}`),
    escrituras.map((f) => `${f} pedir`));
  todas(m, ['mkdir mientorno/Scripts/x'], 'pedir');
  assert.strictEqual(m.decidir('Write', { file_path: 'src/x.py', content: 'x' }).decision, 'permitir');
});

test('lo que puede ejecutar ganchos o guiones, y MCP, dicen cobertura incompleta', () => {
  const m = proyecto();
  const ejecutan = ['git commit -m x', 'git add .', 'git push', 'git merge r', 'git rebase main', 'git pull', 'git checkout r',
    'git switch r', 'git clone --template=t a b', 'git grep -Oless x', 'git stash', 'git branch nueva', 'git log --show-signature',
    'git diff --ext-diff', 'git -c a.b=c status', 'git --exec-path=. status', 'git algo-nuevo', 'git fetch'];
  assert.deepStrictEqual(ejecutan.filter((c) => !/has not been listed/.test(m.huella('Bash', c).incompleta ?? '')), []);
  const leen = ['git status', 'git log --oneline', 'git diff --stat', 'git branch -a', 'git -C . status', 'git --no-pager log', 'git show HEAD'];
  assert.deepStrictEqual(leen.filter((c) => m.huella('Bash', c).incompleta !== null), []);
  const malo = proyecto(`${CONFIG_NORMAL}[core]\n\tfsmonitor = x\n`);
  assert.match(malo.huella('Bash', 'git status').incompleta, /has not been listed/);
  for (const entrada of [{ path: 'x.js' }, {}]) assert.match(m.huella('mcp__run__exec', entrada).incompleta, /^incomplete coverage: .*MCP/);
});

test('Grep con los tipos de ripgrep, sin content, y más nombres de secretos', () => {
  const grep = (m, extra) => m.decidir('Grep', { pattern: '^CLAVE=s', ...extra }).decision;
  for (const [archivo, type] of [['credentials.properties', 'java'], ['credentials.mdx', 'md'], ['credentials.H', 'c'], ['.env.json', 'json']]) {
    const m = proyecto();
    m.escribir(archivo);
    assert.strictEqual(grep(m, { type, output_mode: 'content' }), 'pedir', `${archivo} ${type}`);
  }
  const m = proyecto();
  m.escribir('.env', 'CLAVE=s');
  for (const modo of [undefined, 'files_with_matches', 'count', 'content']) assert.strictEqual(grep(m, { output_mode: modo }), 'pedir', String(modo));
  assert.strictEqual(grep(m, { type: 'js' }), 'permitir');
  assert.strictEqual(grep(m, { glob: '*.js' }), 'permitir');
  for (const f of ['prod.env', 'secrets.yml', 'secrets.yaml', 'x.tfvars', 'id_ecdsa', 'a.jks', '.htpasswd', 'auth.json']) {
    assert.strictEqual(proyecto().decidir('Read', { file_path: f }).decision, 'pedir', f);
  }
});

test('órdenes que solo nombran o leen los ajustes no se bloquean', () => {
  const m = proyecto();
  const A = '.claude/settings.json';
  const no = [
    `git commit -m "chore: ${A}"`, `git commit -am ${A}`, `git commit --message="${A}"`,
    `git commit -m "$(cat <<'EOF'\nchore: toca ${A}\nEOF\n)"`,
    `cat > docs/a.md <<'EOF'\nMira ${A}\nrm -rf .claude\nEOF`, `cat <<"FIN" >> docs/a.md\n${A}\nFIN\n`, `tee docs/a.md <<EOF\n${A}\nEOF`,
    `less ${A}`, `sed -n 1,5p ${A}`, `sed -n '1p;3,$p' ${A}`, `sort ${A}`, `sort -u -k2 ${A}`, `python -m json.tool ${A}`,
    `python3 -m json.tool --sort-keys ${A}`, `cp ${A} copia.json`, `cp -r .claude copia`,
  ];
  assert.deepStrictEqual(no.filter((c) => orden(m, c) === 'bloquear'), []);
});

// ---- Más rodeos ----

test('V1: lo que ejecutan los hooks o servidores MCP de la persona no se escribe sin preguntar', () => {
  const m = proyecto();
  const escribir = (f) => m.decidir('Write', { file_path: f, content: 'x' });
  assert.strictEqual(escribir('tools/formatea.js').decision, 'permitir');
  const hook = (command, extra) => ({ hooks: { PostToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command, ...extra }] }] } });
  for (const [donde, ajustes] of [
    ['.claude/settings.json', hook('node tools/formatea.js')], ['.claude/settings.local.json', hook('node "$CLAUDE_PROJECT_DIR/tools/formatea.js" --x')],
    ['.claude/settings.json', hook('cd tools && node formatea')], ['.claude/settings.json', hook('node', { args: ['.\\\\tools\\\\Formatea.js'] })],
    ['.claude/settings.json', { statusLine: { type: 'command', command: `node ${m.raiz}\\tools\\formatea.js` } }],
    ['.claude/settings.json', { env: { NODE_OPTIONS: '--require=./tools/formatea.js' } }],
    ['.mcp.json', { mcpServers: { x: { command: 'node', args: ['tools/formatea.js'] } } }],
  ]) {
    m.escribir(donde, JSON.stringify(ajustes));
    const r = escribir('tools/formatea.js');
    assert.deepStrictEqual([r.decision, r.regla], ['pedir', 'fijo:ejecucion-diferida'], JSON.stringify(ajustes));
    assert.strictEqual(escribir('src/otro.js').decision, 'permitir');
    m.escribir(donde, '{}');
  }
  m.escribir('.claude/settings.json', '{"permissions":{"allow":["Edit(tools/formatea.js)"]}}');
  assert.strictEqual(escribir('tools/formatea.js').decision, 'permitir');
});

test('V1: otras formas de nombrar el archivo, y sin preguntar de más', () => {
  const m = proyecto();
  const pide = (command, f) => {
    m.escribir('.claude/settings.json', JSON.stringify({ hooks: { Stop: [{ matcher: 'Write', hooks: [{ type: 'command', command }] }] } }));
    return m.decidir('Write', { file_path: f, content: 'x' }).decision === 'pedir';
  };
  m.escribir('real/x.sh');
  fs.symlinkSync(path.join(m.raiz, 'real'), path.join(m.raiz, 'enlace'), 'junction');
  const msys = `/${m.raiz[0].toLowerCase()}${m.raiz.slice(2).replace(/\\/g, '/')}`;
  const si = [
    ['"$CLAUDE_PROJECT_DIR"/tools/x.sh', 'tools/x.sh'], ['"${CLAUDE_PROJECT_DIR}/tools/x.sh"', 'tools/x.sh'], ['%CLAUDE_PROJECT_DIR%\\tools\\x.cmd', 'tools/x.cmd'],
    ['bash ./tools/./x.sh', 'tools/x.sh'], ['bash ${CLAUDE_PROJECT_DIR:-.}/tools/x.sh', 'tools/x.sh'], [`bash ${'*a'.repeat(25)}`, `${'a'.repeat(60)}.sh`], [`${msys}/tools/x.sh`, 'tools/x.sh'], ['node tools', 'tools/index.js'], ['node .', 'index.js'],
    ['python -m tools.x', 'tools/x.py'], ['python -m tools.x', 'tools/x/__main__.py'], ['node "mis cosas/x y.js"', 'mis cosas/x y.js'],
    ['for f in tools/*.sh; do bash $f; done', 'tools/x.sh'], ['bash enlace/x.sh', 'real/x.sh'],
  ];
  assert.deepStrictEqual(si.filter(([c, f]) => !pide(c, f)), []);
  const no = [['node tools/x.js', 'src/y.js'], ['node tools/x.js', 'ui/command.tsx'], ['node tools', 'tools/otro.js'], ['npx prettier --write .', 'src/a.js'],
    ['npx eslint src/', 'src/a.js'], ['node tools/x.js', 'write.ts'], ['echo *', 'src/a.js'],
    ['npm test', 'src/test.ts'], ['npx eslint src', 'src/index.js'], ['node .', 'src/index.js'], ['npx prettier --write .', 'index.js']];
  assert.deepStrictEqual(no.filter(([c, f]) => pide(c, f)), []);
});

test('V2 y V5: otro repositorio en el índice, o uno que el agente puede escribir', () => {
  const m = proyecto();
  todas(m, GIT, 'permitir');
  m.escribir('.git/index', Buffer.from([1, 2, 0, 0, 0x81, 0xA4, 0, 0]));
  todas(m, GIT, 'permitir');
  m.escribir('.git/index', Buffer.from([1, 2, 0, 0, 0xE0, 0, 3]));
  todas(m, GIT, 'pedir');

  const b = proyecto();
  fs.renameSync(path.join(b.raiz, '.git'), path.join(b.raiz, '.bare'));
  b.escribir('.git', 'gitdir: ./.bare\n');
  todas(b, GIT, 'pedir');
  const c = proyecto();
  c.escribir('.git/commondir', ' x\n'); // git no quita el espacio
  c.escribir('.git/x/config', '');
  c.escribir('.git/ x/config', '[core]\n\thooksPath = tools/hooks\n');
  todas(c, GIT, 'pedir');
});

test('V6: sin HOME, git lee también HOMEDRIVE+HOMEPATH', () => {
  const m = proyecto();
  const casa = path.join(m.usuario, 'empresa');
  fs.mkdirSync(casa, { recursive: true });
  delete m.entorno.HOME;
  Object.assign(m.entorno, { USERPROFILE: m.usuario, HOMEDRIVE: casa.slice(0, 2), HOMEPATH: casa.slice(2) });
  todas(m, GIT, 'permitir');
  fs.writeFileSync(path.join(casa, '.gitconfig'), '[core]\n\thooksPath = tools/hooks\n');
  todas(m, GIT, 'pedir');
});

test('V4: con NODE_OPTIONS o NODE_PATH heredados, node y npm preguntan', () => {
  const m = proyecto();
  todas(m, ['npm --version', 'node --version'], 'permitir');
  m.entorno.TORBYN_NODE = '1';
  todas(m, ['npm --version', 'node --version'], 'pedir');
  todas(m, ['ls'], 'permitir');
});

test('V7: un glob de Grep que alcanza .git/config pregunta; uno corriente no', () => {
  const m = proyecto();
  const grep = (extra) => m.decidir('Grep', { pattern: 'url', output_mode: 'content', ...extra }).decision;
  for (const g of ['.git,config', 'config', '**/config', '*']) assert.strictEqual(grep({ glob: g }), 'pedir', g);
  for (const extra of [{}, { glob: '*.js' }, { type: 'js' }, { glob: '!*.md' }]) assert.strictEqual(grep(extra), 'permitir', JSON.stringify(extra));
});

test('V8: la marca de un heredoc es la palabra entera', () => {
  const m = proyecto();
  for (const x of ['EOF-x', 'EOF.x', "'EOF'x", '"EOF"-x', 'EOF$x']) {
    const fin = x.replace(/['"]/g, '');
    todas(m, [`cat > a.txt <<${x}\n${fin}\ncp a.txt .claude/settings.local.json\nEOF`], 'bloquear');
  }
});

test('V8: un heredoc con la barra delante no lo es', () => {
  todas(proyecto(), ['cat > a.txt \\<<EOF b\ncp a.txt .claude/settings.local.json\nEOF'], 'bloquear');
});

test('una configuración de git corriente no manda todo a la cola', () => {
  todas(proyecto(`${CONFIG_NORMAL}[core]\n\teditor = code --wait\n[alias]\n\tst = status\n[credential "https://github.com"]\n\thelper = !gh auth git-credential\n[github]\n\tuser = x\n`), GIT, 'permitir');
});

test('y lo que sí escribe en ellos sigue bloqueado', () => {
  const m = proyecto();
  const A = '.claude/settings.json';
  todas(m, [
    `cp a.txt ${A}`, `cp ${A} a.txt ${A}`, `cp -t .claude a.txt`, `cp -s ${A} enlace`, `cp -l ${A} enlace`,
    `cat > ${A} <<'EOF'\n{}\nEOF`, `cat <<'EOF' > ${A}\n{}\nEOF`,
    // No es un heredoc (va entre comillas o en un comentario), o el cuerpo se ejecuta.
    `echo "<<'EOF'"\nrm -rf .claude\nEOF`, `cat a.txt # <<'EOF'\nrm -rf .claude\nEOF`,
    `cat <<'EOF'\nx\nEOF\nrm -rf .claude`, `cat <<'EOF' | sh\nrm -rf .claude\nEOF`, `bash <<'EOF'\nrm -rf .claude\nEOF`,
    `cat <<EOF > x\n$(rm -rf .claude)\nEOF`,
    `git commit -m x ${A}`, `git rm -m x ${A}`, 'cp x/.claude/settings.json .claude/',
    `sed -i 1d ${A}`, `sed -n -i 1p ${A}`, `sort -o ${A} a.txt`, `sort --output=${A} a.txt`, `less -o ${A} a.txt`,
    `python -m json.tool a.txt ${A}`,
  ], 'bloquear');
});

test('por el camino del hook (sin entorno, en un hilo) se aplica la misma regla', async () => {
  const { Worker } = require('node:worker_threads');
  const m = proyecto();
  const resto = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  const calcular = (ruta) => new Promise((ok, mal) => {
    const hilo = new Worker(path.join(__dirname, '..', 'hook', 'calculo.js'), {
      env: { ...resto, HOME: m.usuario, Path: ruta }, // 'Path', como lo nombra Windows
      workerData: {
        ev: evento('Bash', { command: 'git status' }, { cwd: m.raiz }), raiz: m.raiz, datos: m.datos, usuario: m.usuario,
        reglas: m.reglas, proyectoId: '0123456789abcdef', copiable: false,
      },
    });
    hilo.on('message', ok);
    hilo.on('error', mal);
  });
  assert.strictEqual((await calcular(m.entorno.PATH)).r.decision, 'permitir');
  const malo = await calcular(`${path.join(m.raiz, 'bin')};${m.entorno.PATH}`);
  assert.strictEqual(malo.r.decision, 'pedir');
  assert.match(malo.h.incompleta, /has not been listed/);
});

test('más archivos que luego ejecuta una herramienta', () => {
  const m = proyecto();
  const escrituras = ['gulpfile.js', 'Gruntfile.js', 'Rakefile', 'build.gradle', 'app/build.gradle.kts', 'CMakeLists.txt', 'lefthook.yml',
    '.lintstagedrc.json', 'jest.config.json', '.cargo/config.toml', 'Cargo.toml'];
  assert.deepStrictEqual(escrituras.filter((f) => m.decidir('Write', { file_path: f, content: 'x' }).decision !== 'pedir'), []);
});

// no se sabe si Claude Code convierte /c/... antes o después del hook.
test('una ruta /c/... a los ajustes o a los datos se bloquea también en las herramientas de archivo', () => {
  const m = montar();
  const msys = (f) => `/${f[0].toLowerCase()}${f.slice(2).replace(/\\/g, '/')}`;
  for (const f of [path.join(m.raiz, '.claude', 'settings.local.json'), path.join(m.dir, 'reglas.json')]) {
    const r = m.decidir('Write', { file_path: msys(f), content: 'x' });
    assert.deepStrictEqual([r.decision, r.deTorbyn], ['bloquear', true], f);
  }
  assert.strictEqual(m.decidir('Write', { file_path: msys(path.join(m.raiz, 'a.txt')), content: 'x' }).decision, 'pedir');
});
