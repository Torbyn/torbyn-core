# El verificador de recibos

[English](README.md) · **Español**

1. Baja **[verificar.html](https://github.com/Torbyn/torbyn-core/releases/latest/download/verificar.html)**.
2. Ábrelo en el navegador y elige el recibo (JSON o PDF).

Es un solo archivo, funciona sin conexión y no puede enviar nada a ningún sitio. Para probarlo, usa los archivos de [`examples`](examples): la clave está en `key.txt`.

Cómo funciona y qué demuestra: [FORMATO.md](FORMATO.md).

| Archivo | Qué es |
|---|---|
| `verificar.html` | La página, lista para usar |
| `nucleo.js`, `pagina.*`, `hacer.js` | De qué está hecha; `node verifier/hacer.js` la vuelve a crear, byte por byte |
| `verificar.py`, `verificar.mjs` | La misma comprobación en la terminal |
| `compare.py` | Compara los dos verificadores |
