# Torbyn receipts: the format and how to check them

[Español](FORMATO.md)

This page is enough to write another verifier. There are two here, written separately: `nucleo.js` (the one in the page) and `verificar.py`.

## Check a receipt
1. Open `verificar.html` in a browser. It works offline: the page cannot reach the internet.
2. Choose the file you were given: the JSON, or the PDF exactly as Torbyn exported it.
3. Type the key of whoever signed it: 64 letters and digits. **Get it another way** (in person, by phone, from their company's panel). Copying it from the same file proves nothing.

Without a browser: `python verificar.py receipt.json <key>` or `node verificar.mjs receipt.json <key>`. Exit codes: 0 valid, 1 altered, 2 unknown key, 3 not understood.

| It says | It means |
|---|---|
| **Valid** | The signatures and the order are right, and the keys are the ones you gave. |
| **Altered** | Something is not as it was signed, or a receipt is missing from a history. Its content is not shown. |
| **Unknown key** | The signatures match each other, but you did not give that key. Anyone can make a file like this. |
| **Cannot be read** | It is not a receipt file, or it is broken. |

## What it proves and what it does not
**It proves** that this key signed this record, at this position in the chain, and that it has not changed since.

**It does not prove:**
- Who was at the computer, or that the person understood what they approved.
- That the time is real: it is the Windows clock. Only the order is protected.
- That the agent told the truth about what it did or whether it finished.
- That everything is there. What Torbyn did not see has no receipt, and if someone deletes the **last** ones of a history, the file does not show it. You notice if you have a later one: write down its number and fingerprint.
- Anything against someone who fully controls that Windows account. They cannot copy the key, but they can ask Windows to sign something false, or delete everything and start another chain with another key.

## The file
JSON in UTF-8, with no repeated keys, no decimals and nothing after it. The field names are in Spanish in every language: they are part of what is signed.
```
{ "formato": "torbyn.recibos/1", "clase": "recibo" | "historial", "exportado": <time>,
  "claves": [ { "algoritmo": "ES256", "id": <64 hex>, "publica": <base64> } ],
  "recibos": [ { "cuerpo": {...}, "firma": <base64>, "abierto": { <part>: { "sal": <64 hex>, "valor": ... } } } ] }
```
- `publica`: SPKI in DER (91 bytes) of a P-256 key with the uncompressed point. `id`: SHA-256 of those bytes.
- `clase`, `exportado` and the order of the keys are not signed. In a `historial` (history) none may be missing from number 1 on; in a `recibo` (receipt) gaps are reported.

## Inside a PDF
The PDF that Torbyn exports is a copy for reading with the receipt file attached. It is added at the end, uncompressed, and starts exactly like this:
```
\n<n> 0 obj\n<</Type /EmbeddedFile /Subtype /application#2Fjson /Params <</Size <bytes>>> /Length <bytes>>>\nstream\n   ...the JSON...   \nendstream\nendobj\n
```
- There must be exactly one, and both sizes must be equal. Otherwise it is not understood.
- **The drawing in the PDF is not signed.** What counts is what the verifier shows, not what you see on the page.
- If another program saves the PDF again, the attachment may change shape and is no longer recognised. Ask for the original or the JSON.
- An image (PNG) carries no receipt and cannot be verified.
- The file name does not matter and can be changed.

## The signed body
```
{ "formato": "torbyn.recibo-accion/1", "numero": 1.., "anterior": <64 hex>, "hora": "2026-12-25T10:00:00.000Z", "clave": <id>,
  "compromisos": { "publico", "accion", "contexto", "decision", "interno": <64 hex> },
  "inicio": { "motivo": <text>, "anterior": null | { "clave", "numero", "huella" } } }      <- only in number 1
```
- **Canonical text:** JSON without spaces, with keys sorted by UTF-16 units and strings as `JSON.stringify` writes them. Integers only.
- **Message:** `torbyn-recibo-accion/1\n` + the canonical body. **Fingerprint** (`huella`) of the receipt: its SHA-256.
- **Signature:** ECDSA P-256 with SHA-256 of the message, 64 bytes (r and s). `s` must be the lower of the two possible values.
- **Chain:** `anterior` is the fingerprint of the receipt with the previous number; in number 1, sixty-four zeros.
- **Commitment** (`compromisos`) of a part: SHA-256 of `torbyn-recibo-accion/1\nparte=<part>\nsal=<salt>\n` + its canonical value. Each part has its own salt, so what is not opened cannot be guessed by trying.
- **`inicio`:** why the chain starts (`primera`, the first one, or the previous key was lost) and how the previous one ended, if known.

## The parts
| Part | Contains | Leaves the computer |
|---|---|---|
| `publico` | type, what happened, class, project name, file inside it, lines, rule | always; it is the only part a company receives |
| `accion` | tool, text of the command or path, folder | if whoever exports wants to |
| `contexto` | project and agent session | if whoever exports wants to |
| `decision` | rule, reason, approval | if whoever exports wants to |
| `interno` | the rest | never |

## Test it
`pruebas/datos/recibos.json.gz` has more than 400 files: good, attacked and randomly damaged, each with the expected answer. `node --test pruebas/verifier.test.js` checks the JavaScript verifier and `python verifier/compare.py pruebas/datos/recibos.json.gz` the Python one.
