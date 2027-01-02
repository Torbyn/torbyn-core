'use strict';
// Lo llama Claude Code al abrirse en cualquier carpeta (SessionStart, desde los ajustes de la persona). En las que no están conectadas
// enseña un aviso; en las conectadas calla. Solo avisa: no ve las acciones, y pase lo que pase sale con 0 y Claude Code sigue.
const COMO = 'To protect this one too, install Torbyn in it and reopen Claude Code.';
try {
  const fs = require('node:fs');
  const path = require('node:path');
  const { visible } = require('../estado/texto');
  // Torbyn puede estar puesto por la app o por el programa de terminal: sus datos son carpetas vecinas.
  const vecinas = `${path.resolve(__dirname, '..', '..', '..')}\\`.toLowerCase();
  const esControl = (a) => typeof a === 'string' && a.toLowerCase().startsWith(vecinas) && /\\proyectos\\[0-9a-f]{16}\\hook\.cmd$/i.test(a) && fs.existsSync(a);
  const conectada = (carpeta) => ['settings.local.json', 'settings.json'].some((n) => {
    try {
      const { hooks } = JSON.parse(fs.readFileSync(path.join(carpeta, '.claude', n), 'utf8').replace(/^\uFEFF/, ''));
      return hooks.PreToolUse.some((g) => g?.hooks?.some((h) => h?.args?.some?.(esControl)));
    } catch { return false; } // no está o no se entiende: ahí no hay control
  });
  const aqui = path.resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  if (!conectada(aqui)) {
    let arriba = path.dirname(aqui);
    while (!conectada(arriba) && arriba !== path.dirname(arriba)) arriba = path.dirname(arriba);
    const como = conectada(arriba) ? `The protected folder is ${visible(arriba)}: open Claude Code exactly there. ${COMO}` : COMO;
    fs.writeSync(1, JSON.stringify({ systemMessage: `Torbyn is NOT protecting this folder: ${visible(aqui)}. Claude Code works here without it. ${como}` }));
  }
} catch { /* sin aviso, pero sin estorbar */ }
process.exit(0);
