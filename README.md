<p align="center"><img src="docs/img/banner-en.png" alt="Torbyn. Control what your AI agents do. Before it happens." width="860"></p>

# torbyn-core

**English** · [Español](README.es.md) · [torbyn.com](https://torbyn.com) · [All of Torbyn](https://github.com/Torbyn)

**Follow Torbyn:** [Instagram](https://www.instagram.com/torbynai/) · [X](https://x.com/TorbynAi) · [YouTube](https://www.youtube.com/@TorbynAi) · [LinkedIn](https://www.linkedin.com/company/torbyn)

**Control what your AI agents do. Before it happens.** Your rules allow, ask or block each action, and the app signs a receipt of each action it sees.

This is the open part: rules, local log, command line and receipt verifier. **The app is in private testing and cannot be downloaded.**

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/how-en-dark.png"><img src="docs/img/how-en-light.png" alt="How it works. Your rules decide. Allow: git status runs. Ask: npm test waits for you. Block: torbyn approve never runs. Then the app signs a receipt of each action it sees." width="860"></picture></p>
<p align="center"><sub>Examples with the default rules.</sub></p>

<p align="center"><a href="#install">Install</a> · <a href="#try-it">Try it</a> · <a href="#signed-receipts">Receipts</a> · <a href="#commands">Commands</a> · <a href="#rules">Rules</a> · <a href="#limits">Limits</a> · <a href="#uninstall">Uninstall</a></p>

> [!IMPORTANT]
> **Early version, for Windows with Claude Code only.** It is a guard rail, not a sandbox: it does not protect you from programs already running under your Windows account, or from what a program does once you approve it. Read [the limits](#limits) first.
>
> Approving needs a **passphrase that cannot be recovered** if you forget it. Messages are in English; the names inside `reglas.json` are in Spanish.

**Just want to check a receipt?** [Go to the verifier](verifier).

## Install

You need Windows, Node.js 20 or later, and Claude Code 2.1.295 or later. There are no other dependencies.

1. [Download the code](https://github.com/Torbyn/torbyn-core/archive/refs/heads/main.zip), unzip it and open PowerShell in the folder.
2. Install it in a project. Start with a throwaway one:

   ```powershell
   .\bin\torbyn.cmd install C:\path\to\project
   ```

   The first time, you choose a **passphrase** (10 characters or more). Nobody can recover it for you.
3. Use the protected copy from now on, with its full path. In PowerShell:

   ```powershell
   & "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" status
   ```

   Wherever this page or Torbyn itself says `torbyn`, type `& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd"` instead.
4. Close Claude Code and reopen it **in exactly that folder**. In any other folder, a subfolder or another copy of the project (a git worktree), it works without Torbyn: Claude Code tells you so when it opens, but nothing is blocked. Install it there too.
5. Use it once, then run the command of step 3 again. Until it shows when Claude Code last called it, do not count on it.

It **protects from that moment**: whatever your rules do not allow waits for your answer.

**Updating?** Download the code again and repeat step 2. Your rules are kept, and every project you had installed is protected from then on.

## Try it

Ask Claude Code to run `npm test`. It is stopped, and you see a code such as `1a2b3c4d`. In your own terminal:

```powershell
# what is waiting
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" pending
# shows the full action, then asks for your passphrase
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" approve 1a2b3c4d
# or rejects it; no passphrase
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" deny 1a2b3c4d
```

If you approve it, tell the agent to repeat it. The approval works **once**, for that exact action, in that session and for the agent or subagent that
asked, for 30 minutes. If a file the command names has changed, you are asked again.

## Signed receipts

The Torbyn desktop app (not open, in private testing) signs a receipt of the actions it sees. **This repository has what you need to check one**, without the app and without our servers: [the verifier](verifier).

<p align="center"><img src="docs/img/receipt-en.png" alt="A receipt exported by Torbyn, with the guard standing on it because its signature was verified" width="420"></p>

1. Someone gives you a receipt: a JSON file, or a PDF with the receipt attached.
2. You open [verificar.html](verifier/README.md) and choose the file.
3. You type that person's key, which you got **another way**.
4. It says *valid*, *altered* or *unknown key*.

A valid receipt proves that this key signed this record, in this order, and that nobody changed it. It does **not** prove who was at the computer, that the clock was right, that the agent told the truth, or that nothing is missing at the end. [The details, and the format](verifier/FORMAT.md).

The command line in this repository does **not** sign receipts. Its log is not a substitute.

## What is open and what is not

| Open, in this repository | Not open |
|---|---|
| Hook, rules engine, local log, command line | Desktop app |
| Receipt format, two verifiers and their test cases | Company server and panel |

The Torbyn name and character are not covered by the license of the code.

## Commands

| Command | Spanish | What it does | Passphrase |
|---|---|---|---|
| `install <folder>` | `instalar` | Protects a project from then on | yes |
| `pending` | `pendientes` | Lists what is waiting | no |
| `approve <code>` | `aprobar` | Lets that action through once | yes |
| `deny <code>` | `negar` | Rejects it for that session | no |
| `status` | `estado` | Checks the hooks, files and key | no |
| `log [folder]` | `registro` | Shows recent decisions | no |
| `rules <folder> accept` | `reglas … aceptar` | Accepts rules you edited | yes |
| `uninstall <folder>` | `desinstalar` | Removes it; keeps the log | yes |

## Rules

Each project has its own `reglas.json` in `%LOCALAPPDATA%\TorbynCore\proyectos\<id>\`; `install` prints the path.
Edit it yourself, then run `& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" rules <folder> accept`. Until you do, every action is denied.
The built-in lists of files with keys (`secretos`) and of files that run later (`ejecucion-diferida`) always apply, also to rules from an earlier version; to leave one out, add it to that list with `!` in front, such as `"!**/.mcp.json"`.

By default:

- **Allowed:** reading and editing files inside the project, and a short list of read-only commands (`ls`, `git status`…).
- **Asks:** everything else, including edits that leave a file empty, remove almost everything in it or change a file too large to copy first (over 5 MB), tests, builds, installs, deletes, `git push`, files that often hold keys (`.env`, `.claude/settings*.json`, `.mcp.json`…) and files that run later (`package.json`, lock files, CI and deploy settings, git hooks…).
- **Blocked:** Torbyn's own files and commands, Claude Code settings, `~/.ssh`, `~/.aws`, and browser profiles.

Expect many questions until you adjust the rules. Each action also takes from about half a second to a few seconds longer.

## How the agent is kept from approving itself

- Approvals and the rules are **signed** with a key that is encrypted with your passphrase. The hook checks the signature. Editing the files, or recalculating their hashes, is not enough.
- The passphrase is only read from an interactive terminal. It is never taken from an argument, a pipe or an environment variable.
- The agent's attempts to run `torbyn` or to write to its files are blocked, including many indirect forms (scripts, variables, aliases, encoded commands).

`pruebas/autoproteccion.test.js` tries these paths, and also demonstrates the ones that **do** work.

## Limits

- **It is not isolation.** Any program running under your Windows account can remove the hooks, replace the key, or read what you type. If you approve a script, that script can do all of this without asking again. For real isolation, run the agent in a virtual machine or under another account.
- **It judges what is asked, not what then happens.** It does not see inside a program once it runs: approving a program allows everything it does.
- **Edited code may run at once.** Ordinary edits to your code do not ask. If a development server or tests that rerun on save are running, what the agent writes runs immediately.
- **Hidden calls can get past.** Commands are read as text. Some launchers (test runners, task runners, `tmux`, `find -exec bash`…) can hide what they run. Those commands ask first; if you approve one, what it hides runs too.
- **It only covers sessions of the installed project** that load its hooks. In other folders, subfolders and other copies (git worktrees) it only shows a notice when Claude Code opens. Other agents, and sessions with hooks disabled or with other user settings, are not covered and show no notice.
- **The log is not proof.** It is a set of local, unsigned files that you or any program of yours can change. It grows until you delete it, and it can contain parts of commands.

[SECURITY.md](SECURITY.md) has the full list.

## Uninstall

In your own terminal, for each project:

```powershell
& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" uninstall C:\path\to\project
```

It asks for your passphrase, gives your Claude Code settings back as they were and keeps the log. The notice for other folders, in `%USERPROFILE%\.claude\settings.json`, goes away with the last project. Then close and reopen the Claude Code sessions of that project.

To leave nothing behind, when no project is left: delete `%LOCALAPPDATA%\TorbynCore` (this also deletes the logs and your rules). Earlier instructions added `TorbynCore\bin\bin` to your `Path`: if you followed them, remove it from there.

## If you forget the passphrase

There is no reset, but you can take Torbyn out without it. In File Explorer or your own terminal:

1. Delete `%LOCALAPPDATA%\TorbynCore\llave.json`. From then on everything is blocked until you finish.
2. Run `& "$env:LOCALAPPDATA\TorbynCore\bin\bin\torbyn.cmd" uninstall C:\path\to\project` for each project. Without that file it does not ask for the passphrase.
3. Install again and choose a new one. Your rules are kept: review them.

If that fails, open `.claude\settings.local.json` in the project and remove the hooks that point to `TorbynCore\proyectos\…\hook.cmd`.

Uninstall before you move, rename or copy a project: the hooks travel with the folder.

## Tests

```powershell
npm test
```

They use temporary folders and never run the dangerous commands they judge. They need Node.js 20.10 or later and take several minutes.

## Contributing

Small, specific changes with a test are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Found a way around the protection? [Report it privately](https://github.com/Torbyn/torbyn-core/security/advisories/new).

## License

[Apache-2.0](LICENSE). Copyright 2026 Torbyn.
