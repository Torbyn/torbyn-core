'use strict';
// hook.cmd: limpia las variables con las que se puede inyectar código en node antes de que arranque,
// y convierte cualquier fallo en salida 2 (Claude Code bloquea).

// `dir` es la carpeta donde se escribirá hook.cmd; el texto no la contiene (usa %~dp0).
const generarCmd = (dir, node) => [
  '@echo off',
  // Solo si la ruta de node no es ASCII: chcp es un proceso más en cada acción.
  ...(/[^\x00-\x7F]/.test(node) ? ['C:\\Windows\\System32\\chcp.com 65001 >nul'] : []),
  // El núcleo no puede verlas ya borradas, pero la orden que se juzga sí las recibirá.
  'set TORBYN_NODE=',
  ...['NODE_OPTIONS', 'NODE_PATH', 'OPENSSL_CONF'].map((v) => `if defined ${v} set TORBYN_NODE=1`),
  'set NODE_OPTIONS=',
  'set NODE_PATH=',
  'set OPENSSL_CONF=',
  'set NODE_V8_COVERAGE=',
  `"${node}" "%~dp0..\\..\\bin\\hook\\hook.js" "%~dp0."`,
  'if errorlevel 1 exit /b 2',
  'if not errorlevel 0 exit /b 2',
  'exit /b 0',
  '',
].join('\r\n');

// false si cmd.exe podría interpretar algo de la ruta.
const rutaValida = (p) => typeof p === 'string' && p !== '' && !/[&()^%!|<>@",;=\r\n]/.test(p);

module.exports = { generarCmd, rutaValida };
