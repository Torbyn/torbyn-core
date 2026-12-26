"""Checks verificar.py against known files / Contrasta verificar.py con archivos conocidos:  python verifier/compare.py pruebas/datos/recibos.json.gz"""
import base64
import gzip
import json
import sys
from collections import Counter

from verificar import verificar

sys.stdout.reconfigure(encoding="utf-8")
with gzip.open(sys.argv[1], "rt", encoding="utf-8") as f:
    x = json.load(f)
mal, cuenta = 0, Counter()
for c in x["casos"]:
    mio = verificar(base64.b64decode(c["archivo"]), x["conocidas"])
    cuenta[mio[0]] += 1
    if mio[0] != c["veredicto"]:
        mal += 1
        print(f"NO COINCIDE {c['nombre']}: {mio[:3]} / {c['veredicto']}")
print(f"{len(x['casos'])} casos, {mal} distintos. {dict(cuenta)}")
sys.exit(mal > 0)
