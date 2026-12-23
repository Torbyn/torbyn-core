# Torbyn (open core)

**English** · [Español](README.es.md)

Torbyn sits between a coding agent and your computer. Before each action it decides: **allow**, **ask you**, or **block**.
It only works on **Windows with Claude Code**. It is not isolation: it does not protect you from programs already running under your Windows
account, or from what a program does once you approve it. Approving needs a **passphrase that cannot be recovered** if you forget it.

This is the open core: the hook, the rules engine, the local log and a command line.

> **Early version.** Windows and [Claude Code](https://claude.com/claude-code) only. It is a guard rail, **not a sandbox**: read [the limits](#limits) before relying on it.
> Messages and rule names are in Spanish. Every command also has an English name.

## Install

You need Windows, Node.js 20 or later, and Claude Code 2.1.295 or later. There are no other dependencies.

1. Get this folder and open PowerShell in it.
2. Install it in a project. Start with a throwaway one:

   ```powershell
   .\bin\torbyn.cmd install C:\path\to\project
   ```

   The first time, you choose a **passphrase** (10 characters or more). Nobody can recover it for you.
3. Use the protected copy from now on. This makes `torbyn` available in new terminals of your user account:

   ```powershell
   $p = [Environment]::GetEnvironmentVariable('Path','User')
   [Environment]::SetEnvironmentVariable('Path', "$p;$env:LOCALAPPDATA\TorbynCore\bin\bin", 'User')
   ```
4. Close and reopen the Claude Code sessions of that project.

It starts in **observe** mode: it writes down what it would have done and lets almost everything through.
When you are ready: `torbyn mode C:\path\to\project enforce`.

## Try it

In enforce mode, ask Claude Code to run `npm test`. It is stopped, and you see a code such as `1a2b3c4d`. In your own terminal:

```powershell
torbyn pending            # what is waiting
torbyn approve 1a2b3c4d   # shows the full action, then asks for your passphrase
```

Then tell the agent to repeat it. The approval works **once**, for that exact action, in that session, for 30 minutes. If a file the
command names has changed, you are asked again.

## Commands

| Command | Spanish | What it does | Passphrase |
|---|---|---|---|
| `install <folder>` | `instalar` | Adds the hooks to a project | yes |
| `mode <folder> enforce\|observe` | `modo … controlar\|observar` | Changes the mode | yes |
| `pending` | `pendientes` | Lists what is waiting | no |
| `approve <code>` | `aprobar` | Lets that action through once | yes |
| `deny <code>` | `negar` | Rejects it for that session | no |
| `status` | `estado` | Checks the hooks, files and key | no |
| `log [folder]` | `registro` | Shows recent decisions | no |
| `rules <folder> accept` | `reglas … aceptar` | Accepts rules you edited | yes |
| `uninstall <folder>` | `desinstalar` | Removes it; keeps the log | yes |

## Rules

Each project has its own `reglas.json` in `%LOCALAPPDATA%\TorbynCore\proyectos\<id>\`; `install` prints the path.
Edit it yourself, then run `torbyn rules <folder> accept`. Until you do, every action is denied.

By default, in enforce mode:

- **Allowed:** reading and editing files inside the project, and a short list of read-only commands (`ls`, `git status`…).
- **Asks:** everything else, including tests, builds, installs, deletes, `git push`, `.env` files and files that run later (`package.json`, git hooks…).
- **Blocked:** Torbyn's own files and commands, Claude Code settings, `~/.ssh`, `~/.aws`, and browser profiles.

Expect many questions until you adjust the rules. Each action also takes from about half a second to a few seconds longer.

## How the agent is kept from approving itself

- Approvals, the mode and the rules are **signed** with a key that is encrypted with your passphrase. The hook checks the signature. Editing the files, or recalculating their hashes, is not enough.
- The passphrase is only read from an interactive terminal. It is never taken from an argument, a pipe or an environment variable.
- The agent's attempts to run `torbyn` or to write to its files are blocked **in both modes**, including many indirect forms (scripts, variables, aliases, encoded commands).

`pruebas/autoproteccion.test.js` tries these paths, and also demonstrates the ones that **do** work.

## Limits

- **It is not isolation.** Any program running under your Windows account can remove the hooks, replace the key, or read what you type. If you approve a script, that script can do all of this without asking again. For real isolation, run the agent in a virtual machine or under another account.
- **It judges what is asked, not what then happens.** It does not see inside a program once it runs.
- **Hidden calls can get past.** Commands are read as text. Some launchers (test runners, task runners, `tmux`, `find -exec bash`…) can hide what they run. In enforce mode those commands ask first; in observe mode they pass.
- **It only covers sessions of the installed project** that load its hooks. Other folders, other agents and sessions with hooks disabled are not covered.
- **The log is not proof.** It is a set of local, unsigned files that you or any program of yours can change. It grows until you delete it, and it can contain parts of commands.
- **Observe mode does not protect your work.** Only Torbyn's own files and Claude Code's settings are blocked.

[SECURITY.md](SECURITY.md) has the full list.

## If you forget the passphrase

There is no reset. In File Explorer or your own terminal:

1. In each project, open `.claude\settings.local.json` and remove the hooks that point to `TorbynCore\proyectos\…\hook.cmd`. Until you do, they block everything.
2. Delete `%LOCALAPPDATA%\TorbynCore`. This also deletes the logs and your rules: copy them first if you want them.
3. Install again.

Uninstall before you move, rename or copy a project: the hooks travel with the folder.

## Planned, not available

- **Signed receipts** of each decision.
- An **offline verifier** for those receipts.

Neither is in this repository. Do not treat the log as a substitute.

## Tests

```powershell
npm test
```

They use temporary folders and never run the dangerous commands they judge. They need Node.js 20.10 or later and take several minutes.

## License

[Apache-2.0](LICENSE). Copyright 2026 Torbyn.
