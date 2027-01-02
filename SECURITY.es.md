# Seguridad

[English](SECURITY.md) · **Español**

## Avisar de un fallo

No abras un aviso público si encuentras una forma de saltarte la protección. [Avisa en privado](https://github.com/Torbyn/torbyn-core/security/advisories/new). Si no puedes usar GitHub, escribe a hello@torbyn.com con el asunto «Seguridad».

Incluye la acción exacta, el commit de Torbyn y las versiones de Claude Code y Node.js. Quita antes cualquier secreto. Solo se corrige la última versión.

## De qué protege

De un agente de código que usa las herramientas de Claude Code y que, por error o por un texto que leyó, intenta algo que no querías. También si intenta aprobarse sus acciones, cambiar las reglas o desinstalar Torbyn.

**No** protege de programas maliciosos ni de ningún programa que ya corra con tu cuenta de Windows.

## Cómo se protege

| Camino | Qué lo para |
|---|---|
| El agente ejecuta `torbyn aprobar`, `reglas` o `desinstalar` | El hook lo bloquea; la orden pide además tu frase |
| Lo mismo con un guion, alias, variable u orden codificada | El hook bloquea las formas que reconoce; la frase cubre el resto |
| El agente escribe en los archivos de Torbyn o en los ajustes de Claude Code | El hook lo bloquea |
| Aprobación falsificada, copiada o alargada | La firma Ed25519 no encaja |
| Reglas editadas, aunque se recalculen las huellas | El archivo del proyecto va firmado; se niega todo |
| Llave borrada o estropeada | Se niega todo |
| El hook falla, tarda demasiado o no entiende lo que recibe | Sale con 2, que Claude Code trata como bloqueo |

La llave privada está en `llave.json`, cifrada con AES-256-GCM. La clave de cifrado sale de tu frase con scrypt (N=2^17, r=8, p=1).

## Qué no puede evitar

**Programas con tu cuenta.** Un guion aprobado, un paso de compilación o un programa que abras tú puede:

- quitar los hooks de `.claude\settings.local.json` o editar el hook instalado;
- cambiar la llave por la suya y firmar lo que quiera. `torbyn estado` enseña entonces otra huella y tu frase deja de servir;
- devolver una configuración anterior que sí firmaste, por ejemplo una con reglas más abiertas;
- borrar la marca de una aprobación usada y volver a usarla mientras valga (30 minutos);
- leer `llave.json` y probar frases por su cuenta. Lo que lo frena es una frase larga;
- capturar la frase mientras la escribes, o cambiar tu `PATH` para que `torbyn` sea otro programa.

**Llamadas que el hook no reconoce.** Las órdenes se analizan como texto, no se ejecutan. Se conocen formas de esconder lo que corre: archivos de pruebas, lanzadores como `turbo` o `task`, `tmux`, `find -exec bash`, un `BASH_ENV` puesto en otro sitio, alias de `gh` y `crontab`. Leer la `llave.json` cifrada con un comodín o con un programa también puede pasar sin que se note.

**Sesiones sin el hook.** Claude Code abierto en otra carpeta, en una subcarpeta o en un worktree de git, con los hooks desactivados o con ajustes de administración que los sustituyen. En una carpeta sin Torbyn, Claude Code enseña un aviso al abrirse, desde tus ajustes de usuario: no bloquea nada, y no sale si los hooks están desactivados o se usan otros ajustes de usuario. Una rama que traiga su propio `settings.local.json` también puede cambiarlos. Los hooks, líneas de estado y servidores MCP de Claude Code corren fuera de Torbyn.

**Código que se ejecuta al guardar.** Las ediciones corrientes de los archivos del proyecto no preguntan. Un servidor de desarrollo o unas pruebas que se repiten al guardar ejecutan al momento lo que escribe el agente, sin que ninguna orden pase por Torbyn. La lista de fábrica solo cubre, por su nombre, archivos que se sabe que se ejecutan después.

**Lo que apruebas.** La aprobación cubre la acción y los archivos que Torbyn identifica en ella, no todo lo que un programa vaya a cargar. Si ejecuta código que Torbyn no ve, o se sabe que falta algo, la pantalla de aprobar lo dice.

**También conviene saber:**

- El registro no va firmado y se puede editar. No tapa nada de forma fiable: trátalo como privado. Los archivos de hasta 5 MB se copian en `copias` antes de que Claude Code los edite. Perder un archivo poco a poco, en varias ediciones, no pregunta: quedan esas copias.
- Si apruebas una acción y después Claude Code la rechaza, la aprobación ya se gastó.
- Si el archivo firmado del proyecto se estropea, `instalar` lo rehace con las reglas que encuentra y te avisa. Revísalas.
- Una terminal interactiva no demuestra que haya una persona. La protección es la frase: no se la des nunca a un agente.

Ejecuta `torbyn estado` de vez en cuando y compara la huella de la llave con la que viste al instalar.

## El verificador de recibos

Un fallo grave sería que dijera *válido* de algo que no lo es, o que la página pudiera enviar datos fuera. Avisa en privado de cualquiera de los dos. Qué demuestra un recibo y qué no está en [verifier/FORMATO.md](verifier/FORMATO.md).
