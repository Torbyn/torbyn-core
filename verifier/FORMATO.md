# Recibos de Torbyn: formato y cómo comprobarlos

[English](FORMAT.md)

Con este texto basta para escribir otro verificador. Aquí hay dos hechos por separado: `nucleo.js` (el de la página) y `verificar.py`.

## Comprobar un recibo
1. Abre `verificar.html` en un navegador. Funciona sin conexión: la página no puede salir a internet.
2. Elige el archivo que te dieron: el JSON, o el PDF tal como salió de Torbyn.
3. Escribe la clave de quien lo firmó: 64 letras y números. **Consíguela por otro lado** (en persona, por teléfono, en el panel de su empresa). Copiarla del mismo archivo no prueba nada.

Sin navegador: `python verificar.py recibo.json <clave>` o `node verificar.mjs recibo.json <clave>`. Salen con 0 válido, 1 alterado, 2 clave desconocida, 3 no se entiende.

| Dice | Significa |
|---|---|
| **Válido** | Las firmas y el orden son correctos, y las claves son las que tú diste. |
| **Alterado** | Algo no es como se firmó, o falta un recibo en un historial. No se enseña su contenido. |
| **Clave desconocida** | Las firmas encajan entre sí, pero no diste esa clave. Cualquiera puede fabricar un archivo así. |
| **No se puede leer** | No es un archivo de recibos, o está roto. |

## Qué demuestra y qué no
**Demuestra** que esa clave firmó ese registro, en esa posición de la cadena, y que no ha cambiado desde entonces.

**No demuestra:**
- Quién estaba delante de la computadora, ni que la persona entendiera lo que aprobó.
- Que la hora sea la real: es la del reloj de Windows. Solo el orden está asegurado.
- Que el agente dijera la verdad sobre lo que hizo o sobre si terminó.
- Que esté todo. Lo que Torbyn no vio no tiene recibo, y si alguien borra los **últimos** de un historial, el archivo no lo delata. Se nota si tienes uno posterior: escribe su número y su huella.
- Nada frente a quien controla del todo esa cuenta de Windows. No puede copiar la clave, pero sí pedirle a Windows que firme algo falso, o borrarlo todo y empezar otra cadena con otra clave.

## El archivo
JSON en UTF-8, sin claves repetidas, sin decimales y sin nada detrás.
```
{ "formato": "torbyn.recibos/1", "clase": "recibo" | "historial", "exportado": <hora>,
  "claves": [ { "algoritmo": "ES256", "id": <64 hex>, "publica": <base64> } ],
  "recibos": [ { "cuerpo": {...}, "firma": <base64>, "abierto": { <parte>: { "sal": <64 hex>, "valor": ... } } } ] }
```
- `publica`: SPKI en DER (91 bytes) de una clave P-256 con el punto sin comprimir. `id`: SHA-256 de esos bytes.
- `clase`, `exportado` y el orden de las claves no van firmados. En un `historial` no puede faltar ninguno desde el 1; en un `recibo` se dicen los huecos.

## Dentro de un PDF
El PDF que exporta Torbyn es una copia para leer con el archivo de recibos adjunto. Se añade al final, sin comprimir, y empieza exactamente así:
```
\n<n> 0 obj\n<</Type /EmbeddedFile /Subtype /application#2Fjson /Params <</Size <bytes>>> /Length <bytes>>>\nstream\n   ...el JSON...   \nendstream\nendobj\n
```
- Tiene que haber uno y solo uno, y las dos medidas tienen que ser iguales. Si no, no se entiende.
- **El dibujo del PDF no va firmado.** Vale lo que enseña el verificador, no lo que se ve en la página.
- Si otro programa vuelve a guardar el PDF, el adjunto puede cambiar de forma y ya no se reconoce. Pide el original o el JSON.
- Una imagen (PNG) no lleva recibo y no se puede comprobar.
- El nombre del archivo no importa: puede cambiarse.

## El cuerpo firmado
```
{ "formato": "torbyn.recibo-accion/1", "numero": 1.., "anterior": <64 hex>, "hora": "2026-12-25T10:00:00.000Z", "clave": <id>,
  "compromisos": { "publico", "accion", "contexto", "decision", "interno": <64 hex> },
  "inicio": { "motivo": <texto>, "anterior": null | { "clave", "numero", "huella" } } }      <- solo en el número 1
```
- **Texto canónico:** JSON sin espacios, con las claves ordenadas por unidades UTF-16 y los textos como los escribe `JSON.stringify`. Solo enteros.
- **Mensaje:** `torbyn-recibo-accion/1\n` + el cuerpo canónico. **Huella** del recibo: su SHA-256.
- **Firma:** ECDSA P-256 con SHA-256 del mensaje, 64 bytes (r y s). `s` tiene que ser la menor de las dos posibles.
- **Cadena:** `anterior` es la huella del recibo con el número de antes; en el 1, sesenta y cuatro ceros.
- **Compromiso** de una parte: SHA-256 de `torbyn-recibo-accion/1\nparte=<parte>\nsal=<sal>\n` + su valor canónico. Cada una tiene su sal, así que lo que no se abre no se puede adivinar probando.
- **`inicio`:** por qué empieza la cadena (`primera`, o que la clave de antes se perdió) y cómo acabó la anterior, si se sabe.

## Las partes
| Parte | Lleva | Sale |
|---|---|---|
| `publico` | tipo, qué pasó, clase, nombre del proyecto, archivo dentro de él, líneas, regla | siempre; es lo único que llega a la empresa |
| `accion` | herramienta, texto de la orden o ruta, carpeta | si quien exporta quiere |
| `contexto` | proyecto y sesión del agente | si quien exporta quiere |
| `decision` | regla, motivo, aprobación | si quien exporta quiere |
| `interno` | lo demás | nunca |

## Probarlo
`pruebas/datos/recibos.json.gz` tiene más de 400 archivos: buenos, atacados y estropeados al azar, cada uno con la respuesta esperada. `node --test pruebas/verifier.test.js` comprueba el verificador de JavaScript y `python verifier/compare.py pruebas/datos/recibos.json.gz` el de Python.
