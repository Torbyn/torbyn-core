# The receipt verifier

**English** · [Español](README.es.md)

1. Download **[verificar.html](https://github.com/Torbyn/torbyn-core/releases/latest/download/verificar.html)**.
2. Open it in your browser and choose the receipt (JSON or PDF).

It is a single file, it works offline and it cannot send anything anywhere. To try it, use the files in [`examples`](examples): the key is in `key.txt`.

How it works and what it proves: [FORMAT.md](FORMAT.md).

| File | What it is |
|---|---|
| `verificar.html` | The page, ready to use |
| `nucleo.js`, `pagina.*`, `hacer.js` | What it is made from; `node verifier/hacer.js` builds it again, byte for byte |
| `verificar.py`, `verificar.mjs` | The same check in a terminal |
| `compare.py` | Compares both verifiers |
