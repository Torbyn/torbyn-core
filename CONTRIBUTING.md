# Contributing

[Español](CONTRIBUTING.es.md)

Thanks for looking. Torbyn is small and early, so the most useful contributions are small and specific.

## Before you write code

- **A way around the protection?** Do not open an issue. [Report it privately](https://github.com/Torbyn/torbyn-core/security/advisories/new).
- **A bug or a wrong decision?** Open an issue with the exact action and the versions. Remove keys, names and paths first.
- **A new feature?** Open an issue before the code, so nobody works for nothing.

## What we accept

- Fixes with a test that fails without them.
- New cases for the rules: a command that should ask or be blocked and is not, or the reverse.
- Corrections to the documents, in either language. If you change one, change the other or say so.
- Another independent verifier. [FORMAT.md](https://github.com/Torbyn/torbyn-core/blob/main/verifier/FORMAT.md) should be enough to write one; if it is not, that is a bug.

We avoid new dependencies. The core and the verifiers have none.

## Running the tests

You need Windows and Node.js 20.10 or later. From `torbyn-core`:

```powershell
npm test                                        # everything; takes several minutes
node --test pruebas/verifier.test.js            # only the verifier; any system
python verifier/compare.py pruebas/datos/recibos.json.gz   # the Python one; Python 3.9 or later
```

The tests use temporary folders and never run the dangerous commands they judge.

The code and its comments are in Spanish; the messages people see are in English. Issues and pull requests are welcome in English or Spanish.

## License

By contributing you agree that your contribution is under [Apache-2.0](https://github.com/Torbyn/torbyn-core/blob/main/LICENSE).
