'use strict';
// Pide la frase secreta sin enseñarla. Solo de una terminal: nunca de una tubería, un argumento ni una variable, que es
// lo que un agente tiene a mano. La terminal no demuestra que haya una persona; lo que protege es que no sepa la frase.
function pedirFrase(texto) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) {
    return Promise.reject(Object.assign(new Error('A person has to do this in their own terminal (PowerShell or Windows Terminal), because it asks for your passphrase.'), { codigo: 'sin-terminal' }));
  }
  return new Promise((bien, mal) => {
    let frase = '';
    const acabar = (hacer) => {
      stdin.removeListener('data', alLlegar);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      hacer();
    };
    function alLlegar(trozo) {
      if (trozo.startsWith('\x1b')) return; // flechas y demás
      for (const c of trozo) {
        if (c === '\r' || c === '\n') { acabar(() => bien(frase)); return; }
        if (c === '\x03') { acabar(() => mal(Object.assign(new Error('Cancelled.'), { codigo: 'cancelado' }))); return; }
        if (c === '\b' || c === '\x7f') frase = [...frase].slice(0, -1).join('');
        else if (c >= ' ') frase += c;
      }
    }
    stdout.write(texto);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.on('data', alLlegar);
    stdin.resume();
  });
}

module.exports = { pedirFrase };
