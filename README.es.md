<p align="center"><img src="docs/img/banner-es.png" alt="Torbyn. Controla lo que hacen tus agentes de IA. Antes de que ocurra." width="860"></p>

# torbyn-core

[English](README.md) · **Español** · [torbyn.com](https://torbyn.com) · [Todo Torbyn](https://github.com/Torbyn)

**Sigue a Torbyn:** [Instagram](https://www.instagram.com/torbynai/) · [X](https://x.com/TorbynAi) · [YouTube](https://www.youtube.com/@TorbynAi) · [LinkedIn](https://www.linkedin.com/company/torbyn)

**Controla lo que hacen tus agentes de IA. Antes de que ocurra.** Tus reglas permiten, preguntan o bloquean cada acción, y la app firma un recibo de cada acción que ve.

Esta es la parte abierta: reglas, registro local, línea de órdenes y verificador de recibos. **La app está en pruebas privadas y no se puede descargar.**

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/how-es-dark.png"><img src="docs/img/how-es-light.png" alt="Cómo funciona. Tus reglas deciden. Permitir: git status se ejecuta. Preguntar: npm test te espera. Bloquear: torbyn aprobar nunca se ejecuta. Después, la app firma un recibo de cada acción que ve." width="860"></picture></p>
<p align="center"><sub>Ejemplos con las reglas iniciales.</sub></p>

<p align="center"><a href="#instalar">Instalar</a> · <a href="#pruébalo">Pruébalo</a> · <a href="#recibos-firmados">Recibos</a> · <a href="#órdenes">Órdenes</a> · <a href="#reglas">Reglas</a> · <a href="#límites">Límites</a> · <a href="#desinstalar">Desinstalar</a></p>

> [!IMPORTANT]
> **Versión temprana, solo para Windows con Claude Code.** Es una barandilla, no un aislamiento: no te protege de los programas que ya corren con tu cuenta de Windows, ni de lo que haga un programa después de que lo apruebes. Lee antes [los límites](#límites).
>
> Para aprobar hace falta una **frase secreta que no se puede recuperar** si la olvidas. Los mensajes del programa están en inglés; las órdenes también funcionan en español.

**¿Solo quieres comprobar un recibo?** [Ve al verificador](verifier/README.es.md).

## Instalar

Necesitas Windows, Node.js 20 o posterior y Claude Code 2.1.295 o posterior. No hay más dependencias.

1. [Baja el código](https://github.com/Torbyn/torbyn-core/archive/refs/heads/main.zip), descomprímelo y abre PowerShell en la carpeta.
2. Instálalo en un proyecto. Empieza con uno de usar y tirar:

   ```powershell
   .\bin\torbyn.cmd instalar C:\ruta\al\proyecto
   ```

   La primera vez eliges una **frase secreta** (10 caracteres o más). Nadie te la puede recuperar.
3. Desde ahora usa la copia protegida, con su ruta completa. En PowerShell:

   ```powershell
   & "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" estado
   ```

   Donde esta página o el propio Torbyn digan `torbyn`, escribe `& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd"`.
4. Cierra Claude Code y vuelve a abrirlo **en esa carpeta exacta**. En cualquier otra carpeta, una subcarpeta u otra copia del proyecto (un worktree de git), trabaja sin Torbyn: Claude Code te lo dice al abrirse, pero no se bloquea nada. Instálalo también ahí.
5. Úsalo una vez y repite la orden del paso 3. Hasta que diga cuándo lo llamó Claude Code por última vez, no cuentes con él.

**Protege desde ese momento**: lo que tus reglas no permiten espera tu respuesta.

**¿Actualizas?** Baja otra vez el código y repite el paso 2. Tus reglas se conservan, y todos los proyectos que tenías instalados quedan protegidos desde entonces.

## Pruébalo

Pide a Claude Code que ejecute `npm test`. Se detiene y ves un código, por ejemplo `1a2b3c4d`. En tu terminal:

```powershell
# lo que espera
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" pendientes
# enseña la acción entera y pide tu frase
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" aprobar 1a2b3c4d
# o la rechaza; sin frase
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" negar 1a2b3c4d
```

Si la apruebas, dile al agente que la repita. La aprobación vale **una vez**, para esa misma acción, en esa sesión, para el agente o subagente
que la pidió y durante 30 minutos. Si cambió un archivo que la orden nombra, te vuelve a preguntar.

## Recibos firmados

La app de escritorio de Torbyn (no es abierta y está en pruebas privadas) firma un recibo de las acciones que ve. **En este repositorio está lo necesario para comprobar uno**, sin la app y sin nuestros servidores: [el verificador](verifier/README.es.md).

<p align="center"><img src="docs/img/receipt-es.png" alt="Un recibo exportado por Torbyn, con el guardia encima porque su firma se comprobó" width="420"></p>

1. Alguien te da un recibo: un archivo JSON, o un PDF con el recibo adjunto.
2. Abres [verificar.html](verifier/README.es.md) y eliges el archivo.
3. Escribes la clave de esa persona, que conseguiste **por otro lado**.
4. Te dice *válido*, *alterado* o *clave desconocida*.

Un recibo válido demuestra que esa clave firmó ese registro, en ese orden, y que nadie lo cambió. **No** demuestra quién estaba delante, que el reloj estuviera en hora, que el agente dijera la verdad ni que no falte nada al final. [Los detalles y el formato](verifier/FORMATO.md).

La línea de órdenes de este repositorio **no** firma recibos. Su registro no los sustituye.

## Qué es abierto y qué no

| Abierto, en este repositorio | No abierto |
|---|---|
| Hook, motor de reglas, registro local y línea de órdenes | App de escritorio |
| Formato del recibo, dos verificadores y sus casos de prueba | Servidor y panel de empresa |

La licencia del código no cubre el nombre ni el personaje de Torbyn.

## Órdenes

| Orden | En inglés | Qué hace | Frase |
|---|---|---|---|
| `instalar <carpeta>` | `install` | Protege un proyecto desde entonces | sí |
| `pendientes` | `pending` | Lista lo que espera | no |
| `aprobar <código>` | `approve` | Deja pasar esa acción una vez | sí |
| `negar <código>` | `deny` | La rechaza para esa sesión | no |
| `estado` | `status` | Revisa los hooks, los archivos y la llave | no |
| `registro [carpeta]` | `log` | Enseña las últimas decisiones | no |
| `reglas <carpeta> aceptar` | `rules … accept` | Acepta las reglas que editaste | sí |
| `desinstalar <carpeta>` | `uninstall` | Lo quita; conserva el registro | sí |

## Reglas

Cada proyecto tiene su `reglas.json` en `%LOCALAPPDATA%\TorbynCore\proyectos\<id>\`; `instalar` te dice la ruta.
Edítalo tú y ejecuta `& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" reglas <carpeta> aceptar`. Hasta entonces se niega todo.
Las listas de fábrica de archivos con claves (`secretos`) y de los que se ejecutan más tarde (`ejecucion-diferida`) valen siempre, también con reglas de una versión anterior; para dejar uno fuera, añádelo a esa lista con `!` delante, por ejemplo `"!**/.mcp.json"`.

De fábrica:

- **Permite:** leer y editar archivos del proyecto, y una lista corta de órdenes de lectura (`ls`, `git status`…).
- **Pregunta:** todo lo demás, incluidos los cambios que dejan un archivo vacío, le quitan casi todo o tocan uno demasiado grande para copiarlo antes (más de 5 MB), pruebas, compilaciones, instalaciones, borrados, `git push`, los archivos que suelen guardar claves (`.env`, `.claude/settings*.json`, `.mcp.json`…) y los que se ejecutan más tarde (`package.json`, versiones fijadas, ajustes de CI y de despliegue, ganchos de git…).
- **Bloquea:** los archivos y órdenes de Torbyn, los ajustes de Claude Code, `~/.ssh`, `~/.aws` y los perfiles del navegador.

Espera muchas preguntas hasta que ajustes las reglas. Además, cada acción tarda entre medio segundo y unos pocos segundos más.

## Por qué el agente no puede aprobarse a sí mismo

- Las aprobaciones y las reglas van **firmados** con una llave cifrada con tu frase. El hook comprueba la firma. Editar los archivos o recalcular sus huellas no basta.
- La frase solo se lee de una terminal interactiva. Nunca de un argumento, una tubería ni una variable de entorno.
- Los intentos del agente de ejecutar `torbyn` o escribir en sus archivos se bloquean, también muchas formas indirectas (guiones, variables, alias, órdenes codificadas).

`pruebas/autoproteccion.test.js` prueba esos caminos y también demuestra los que **sí** funcionan.

## Límites

- **No es aislamiento.** Cualquier programa con tu cuenta de Windows puede quitar los hooks, cambiar la llave o leer lo que tecleas. Si apruebas un guion, ese guion puede hacer todo eso sin volver a preguntar. Para aislar de verdad, usa una máquina virtual u otra cuenta.
- **Juzga lo que se pide, no lo que pasa después.** No ve lo que hace un programa cuando ya está en marcha: aprobar un programa es permitirle todo lo que haga.
- **El código editado puede ejecutarse al momento.** Las ediciones corrientes de tu código no preguntan. Si tienes en marcha un servidor de desarrollo o pruebas que se repiten al guardar, lo que escribe el agente se ejecuta enseguida.
- **Una llamada escondida puede escapar.** Las órdenes se leen como texto. Algunos lanzadores (de pruebas, de tareas, `tmux`, `find -exec bash`…) pueden esconder lo que ejecutan. Esas órdenes preguntan antes; si apruebas una, lo que esconde también se ejecuta.
- **Solo cubre las sesiones del proyecto instalado** que carguen sus hooks. En otras carpetas, subcarpetas y otras copias (worktrees de git) solo enseña un aviso al abrir Claude Code. No cubre, ni avisa en, otros agentes ni sesiones con los hooks desactivados o con otros ajustes de usuario.
- **El registro no es una prueba.** Son archivos locales sin firmar que tú o cualquier programa tuyo puede cambiar. Crece hasta que lo borres y puede contener trozos de órdenes.

La lista completa está en [SECURITY.es.md](SECURITY.es.md).

## Desinstalar

En tu terminal, para cada proyecto:

```powershell
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" desinstalar C:\ruta\al\proyecto
```

Pide tu frase, deja los ajustes de Claude Code como estaban y conserva el registro. El aviso para las demás carpetas, en `%USERPROFILE%\.claude\settings.json`, se va con el último proyecto. Después cierra y vuelve a abrir las sesiones de Claude Code de ese proyecto.

Para no dejar nada, cuando no quede ningún proyecto: borra `%LOCALAPPDATA%\TorbynCore` (borra también los registros y tus reglas). Las instrucciones anteriores añadían `TorbynCore\bin\bin` a tu `Path`: si las seguiste, quítalo de ahí.

## Si olvidas la frase

No hay forma de cambiarla, pero puedes quitar Torbyn sin ella. En el Explorador o en tu terminal:

1. Borra `%LOCALAPPDATA%\TorbynCore\llave.json`. Desde ahí se bloquea todo hasta que termines.
2. Ejecuta `& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" desinstalar C:\ruta\al\proyecto` en cada proyecto. Sin ese archivo no pide la frase.
3. Vuelve a instalar y elige una nueva. Tus reglas se conservan: revísalas.

Si eso falla, abre `.claude\settings.local.json` en el proyecto y quita los hooks que apuntan a `TorbynCore\proyectos\…\hook.cmd`.

Desinstala antes de mover, renombrar o copiar un proyecto: los hooks viajan con la carpeta.

## Pruebas

```powershell
npm test
```

Usan carpetas temporales y nunca ejecutan las órdenes peligrosas que juzgan. Necesitan Node.js 20.10 o posterior y tardan varios minutos.

## Contribuir

Se agradecen los cambios pequeños y concretos con su prueba: [CONTRIBUTING.es.md](CONTRIBUTING.es.md). ¿Encontraste una forma de saltarte la protección? [Avisa en privado](https://github.com/Torbyn/torbyn-core/security/advisories/new).

## Licencia

[Apache-2.0](LICENSE). Copyright 2026 Torbyn.
