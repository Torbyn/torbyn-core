# The receipt verifier / El verificador de recibos

**English.** Download **[verificar.html](https://github.com/Torbyn/torbyn-core/releases/latest/download/verificar.html)**, open it in your browser and choose the receipt (JSON or PDF). It is a single file, it works offline and it cannot send anything anywhere. To try it, use the files in [`examples`](examples): the key is in `key.txt`. How it works and what it proves: [FORMAT.md](FORMAT.md).

**Español.** Baja **[verificar.html](https://github.com/Torbyn/torbyn-core/releases/latest/download/verificar.html)**, ábrelo en el navegador y elige el recibo (JSON o PDF). Es un solo archivo, funciona sin conexión y no puede enviar nada a ningún sitio. Para probarlo, usa los archivos de [`examples`](examples): la clave está en `key.txt`. Cómo funciona y qué demuestra: [FORMATO.md](FORMATO.md).

| File / Archivo | |
|---|---|
| `verificar.html` | The page, ready to use / La página, lista para usar |
| `nucleo.js`, `pagina.*`, `hacer.js` | What it is made from; `node verifier/hacer.js` builds it again, byte for byte / De qué está hecha |
| `verificar.py`, `verificar.mjs` | The same check in a terminal / Lo mismo en la terminal |
| `compare.py` | Compares both verifiers / Compara los dos verificadores |
