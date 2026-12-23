# Torbyn (núcleo abierto)

[English](README.md) · **Español**

Torbyn se pone entre un agente de código y tu computadora. Antes de cada acción decide: **permitir**, **preguntarte** o **bloquear**.
Solo funciona en **Windows con Claude Code**. No es aislamiento: no te protege de los programas que ya corren con tu cuenta de Windows, ni
de lo que haga un programa después de que lo apruebes. Para aprobar hace falta una **frase secreta que no se puede recuperar** si la olvidas.

Este es el núcleo abierto: el hook, el motor de reglas, el registro local y una línea de órdenes.

> **Versión temprana.** Solo Windows y [Claude Code](https://claude.com/claude-code). Es una barandilla, **no un aislamiento**: lee [los límites](#límites) antes de fiarte.

## Instalar

Necesitas Windows, Node.js 20 o posterior y Claude Code 2.1.295 o posterior. No hay más dependencias.

1. Consigue esta carpeta y abre PowerShell en ella.
2. Instálalo en un proyecto. Empieza con uno de usar y tirar:

   ```powershell
   .\bin\torbyn.cmd instalar C:\ruta\al\proyecto
   ```

   La primera vez eliges una **frase secreta** (10 caracteres o más). Nadie te la puede recuperar.
3. Desde ahora usa la copia protegida. Esto deja `torbyn` disponible en las terminales nuevas de tu cuenta:

   ```powershell
   $p = [Environment]::GetEnvironmentVariable('Path','User')
   [Environment]::SetEnvironmentVariable('Path', "$p;$env:LOCALAPPDATA\TorbynCore\bin\bin", 'User')
   ```
4. Cierra y vuelve a abrir las sesiones de Claude Code de ese proyecto.

Empieza **observando**: anota lo que habría hecho y deja pasar casi todo.
Cuando quieras que pregunte de verdad: `torbyn modo C:\ruta\al\proyecto controlar`.

## Pruébalo

En modo controlar, pide a Claude Code que ejecute `npm test`. Se detiene y ves un código, por ejemplo `1a2b3c4d`. En tu terminal:

```powershell
torbyn pendientes         # lo que espera
torbyn aprobar 1a2b3c4d   # enseña la acción entera y pide tu frase
```

Después dile al agente que la repita. La aprobación vale **una vez**, para esa misma acción, en esa sesión y durante 30 minutos. Si
cambió un archivo que la orden nombra, te vuelve a preguntar.

## Órdenes

| Orden | En inglés | Qué hace | Frase |
|---|---|---|---|
| `instalar <carpeta>` | `install` | Pone los hooks en un proyecto | sí |
| `modo <carpeta> controlar\|observar` | `mode … enforce\|observe` | Cambia el modo | sí |
| `pendientes` | `pending` | Lista lo que espera | no |
| `aprobar <código>` | `approve` | Deja pasar esa acción una vez | sí |
| `negar <código>` | `deny` | La rechaza para esa sesión | no |
| `estado` | `status` | Revisa los hooks, los archivos y la llave | no |
| `registro [carpeta]` | `log` | Enseña las últimas decisiones | no |
| `reglas <carpeta> aceptar` | `rules … accept` | Acepta las reglas que editaste | sí |
| `desinstalar <carpeta>` | `uninstall` | Lo quita; conserva el registro | sí |

## Reglas

Cada proyecto tiene su `reglas.json` en `%LOCALAPPDATA%\TorbynCore\proyectos\<id>\`; `instalar` te dice la ruta.
Edítalo tú y ejecuta `torbyn reglas <carpeta> aceptar`. Hasta entonces se niega todo.

De fábrica, en modo controlar:

- **Permite:** leer y editar archivos del proyecto, y una lista corta de órdenes de lectura (`ls`, `git status`…).
- **Pregunta:** todo lo demás, incluidas pruebas, compilaciones, instalaciones, borrados, `git push`, los `.env` y los archivos que se ejecutan más tarde (`package.json`, ganchos de git…).
- **Bloquea:** los archivos y órdenes de Torbyn, los ajustes de Claude Code, `~/.ssh`, `~/.aws` y los perfiles del navegador.

Espera muchas preguntas hasta que ajustes las reglas. Además, cada acción tarda entre medio segundo y unos pocos segundos más.

## Por qué el agente no puede aprobarse a sí mismo

- Las aprobaciones, el modo y las reglas van **firmados** con una llave cifrada con tu frase. El hook comprueba la firma. Editar los archivos o recalcular sus huellas no basta.
- La frase solo se lee de una terminal interactiva. Nunca de un argumento, una tubería ni una variable de entorno.
- Los intentos del agente de ejecutar `torbyn` o escribir en sus archivos se bloquean **en los dos modos**, también muchas formas indirectas (guiones, variables, alias, órdenes codificadas).

`pruebas/autoproteccion.test.js` prueba esos caminos y también demuestra los que **sí** funcionan.

## Límites

- **No es aislamiento.** Cualquier programa con tu cuenta de Windows puede quitar los hooks, cambiar la llave o leer lo que tecleas. Si apruebas un guion, ese guion puede hacer todo eso sin volver a preguntar. Para aislar de verdad, usa una máquina virtual u otra cuenta.
- **Juzga lo que se pide, no lo que pasa después.** No ve lo que hace un programa cuando ya está en marcha.
- **Una llamada escondida puede escapar.** Las órdenes se leen como texto. Algunos lanzadores (de pruebas, de tareas, `tmux`, `find -exec bash`…) pueden esconder lo que ejecutan. En modo controlar esas órdenes preguntan antes; observando, pasan.
- **Solo cubre las sesiones del proyecto instalado** que carguen sus hooks. No cubre otras carpetas, otros agentes ni sesiones con los hooks desactivados.
- **El registro no es una prueba.** Son archivos locales sin firmar que tú o cualquier programa tuyo puede cambiar. Crece hasta que lo borres y puede contener trozos de órdenes.
- **Observar no protege tu trabajo.** Solo se bloquean los archivos de Torbyn y los ajustes de Claude Code.

La lista completa está en [SECURITY.md](SECURITY.md) (en inglés).

## Si olvidas la frase

No hay forma de cambiarla. En el Explorador o en tu terminal:

1. En cada proyecto, abre `.claude\settings.local.json` y quita los hooks que apuntan a `TorbynCore\proyectos\…\hook.cmd`. Mientras sigan ahí, lo bloquean todo.
2. Borra `%LOCALAPPDATA%\TorbynCore`. Borra también los registros y tus reglas: cópialos antes si los quieres.
3. Vuelve a instalar.

Desinstala antes de mover, renombrar o copiar un proyecto: los hooks viajan con la carpeta.

## Planeado, no disponible

- **Recibos firmados** de cada decisión.
- Un **verificador sin conexión** de esos recibos.

Ninguno está en este repositorio. El registro no los sustituye.

## Pruebas

```powershell
npm test
```

Usan carpetas temporales y nunca ejecutan las órdenes peligrosas que juzgan. Necesitan Node.js 20.10 o posterior y tardan varios minutos.

## Licencia

[Apache-2.0](LICENSE). Copyright 2026 Torbyn.
