# Cómo contribuir

[English](CONTRIBUTING.md)

Gracias por mirar. Torbyn es pequeño y está empezando, así que lo que más ayuda son cambios pequeños y concretos.

## Antes de escribir código

- **¿Una forma de saltarse la protección?** No abras un aviso público. [Avisa en privado](https://github.com/Torbyn/torbyn-core/security/advisories/new).
- **¿Un fallo o una decisión equivocada?** Abre un aviso con la acción exacta y las versiones. Quita antes claves, nombres y rutas.
- **¿Una función nueva?** Abre un aviso antes de programarla, para que nadie trabaje en balde.

## Qué aceptamos

- Arreglos con una prueba que falle sin ellos.
- Casos nuevos para las reglas: una orden que debería preguntar o bloquearse y no lo hace, o al revés.
- Correcciones de los documentos, en cualquiera de los dos idiomas. Si cambias uno, cambia el otro o dilo.
- Otro verificador independiente. Debería bastar con [FORMATO.md](https://github.com/Torbyn/torbyn-core/blob/main/verifier/FORMATO.md); si no basta, es un fallo.

Evitamos las dependencias. El núcleo y los verificadores no tienen ninguna.

## Pasar las pruebas

Necesitas Windows y Node.js 20.10 o posterior. En `torbyn-core`:

```powershell
npm test                                        # todas; tardan varios minutos
node --test pruebas/verifier.test.js            # solo el verificador; en cualquier sistema
python verifier/compare.py pruebas/datos/recibos.json.gz   # el de Python; Python 3.9 o posterior
```

Las pruebas usan carpetas temporales y nunca ejecutan las órdenes peligrosas que juzgan.

El código y sus comentarios están en español; los mensajes que ve la persona, en inglés. Puedes escribir avisos y propuestas en español o en inglés.

## Licencia

Al contribuir aceptas que tu aporte quede bajo [Apache-2.0](https://github.com/Torbyn/torbyn-core/blob/main/LICENSE).
