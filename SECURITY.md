# Security

**English** · [Español](SECURITY.es.md)

## Reporting a vulnerability

Please do not open a public issue for a way around the protection. [Report it privately](https://github.com/Torbyn/torbyn-core/security/advisories/new).
If you cannot use GitHub, write to hello@torbyn.com with the subject "Security".

Include the exact action, the Torbyn commit, and the Claude Code and Node.js versions. Remove any secret first.
Only the latest version gets fixes.

## What it defends against

A coding agent that acts through Claude Code's tools and, by mistake or because of text it has read, tries something you did not want. That
includes trying to approve its own actions, change the rules, or uninstall Torbyn.

It does **not** defend against malware, or against any program already running under your Windows account.

## How it protects itself

| Path | What stops it |
|---|---|
| Agent runs `torbyn approve`, `rules` or `uninstall` | The hook blocks it; the command also needs your passphrase |
| Same, through a script, alias, variable or encoded command | The hook blocks the forms it recognises; the passphrase covers the rest |
| Agent writes to Torbyn's files or to Claude Code settings | The hook blocks it |
| Forged, copied or extended approval file | The Ed25519 signature does not match |
| Edited rules, even with all hashes recalculated | The project file is signed; every action is denied |
| Deleted or damaged key | Every action is denied |
| Hook crash, timeout or unreadable input | Exit code 2, which Claude Code treats as a block |

The private key is stored in `llave.json`, encrypted with AES-256-GCM. The encryption key is derived from your passphrase with scrypt (N=2^17, r=8, p=1).

## What it cannot prevent

**Programs under your account.** An approved script, a build step, or a program you start yourself can:

- remove the hooks from `.claude\settings.local.json`, or edit the installed hook;
- replace the key with its own and sign anything. `torbyn status` then shows a different key fingerprint and your passphrase stops working;
- restore an older configuration that you did sign, for example one with looser rules;
- delete the marker of a used approval, and so reuse it while it is still valid (30 minutes);
- read `llave.json` and try passphrases against it offline. A long passphrase is what slows this down;
- capture the passphrase as you type it, or change your `PATH` so that `torbyn` is another program.

**Calls the hook does not recognise.** Commands are analysed as text, not executed. Known ways to hide what runs include test files, task
runners such as `turbo` or `task`, `tmux`, `find -exec bash`, `BASH_ENV` set elsewhere, `gh` aliases and `crontab`. Reading the encrypted
`llave.json` through a wildcard or a program may also go unnoticed.

**Sessions without the hook.** Claude Code started in another folder, in a subfolder or git worktree, with hooks disabled, or with managed settings that replace them.
In a folder without Torbyn, Claude Code shows a notice when it opens, from your user settings. It blocks nothing, and it does not
appear if hooks are disabled or other user settings are used. A branch that brings its own `settings.local.json` can also change the hooks. Hooks, status lines and MCP servers configured in Claude Code
run outside Torbyn.

**Code that runs on save.** Ordinary edits to project files do not ask. A development server, a watcher or tests that rerun on save will run what the agent
writes at once, without any command passing through Torbyn. The built-in list only covers files known to run later, by name.

**What you approve.** The approval covers the action and the files Torbyn can identify in it. It does not cover everything a program will
load. When it runs code Torbyn cannot see, or coverage is known to be incomplete, the approval screen says so.

**Also worth knowing:**

- The log is unsigned and can be edited. It redacts nothing reliably: treat it as private. Files of up to 5 MB are copied to `copias` before
  Claude Code edits them. Losing a file little by little, over several edits, does not ask: those copies are what is left.
- If you approve an action and Claude Code itself then refuses it, the approval is already spent.
- If the signed project file is damaged, `install` rebuilds it around the rules it finds and warns you. Review those rules.
- An interactive terminal does not prove that a person is there. The passphrase is the protection: never give it to an agent.

Run `torbyn status` now and then, and compare the key fingerprint with the one shown when you installed.

## The receipt verifier

A serious failure would be saying *valid* about something that is not, or the page being able to send data out. Report either one privately. What a receipt
proves and what it does not is in [verifier/FORMAT.md](verifier/FORMAT.md).
