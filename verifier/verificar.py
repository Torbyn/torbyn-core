#!/usr/bin/env python3
"""Comprueba un archivo de recibos de Torbyn sin conexión y sin Torbyn.

    python verificar.py recibo.json [huella-de-la-clave]      (o recibo.pdf)

Escrito aparte del verificador de la página, leyendo solo FORMATO.md, para que dos
programas distintos tengan que estar de acuerdo. Solo usa lo que trae Python:
las cuentas de la firma (ECDSA sobre P-256) están aquí, a la vista.

Sale con 0 si es válido, 1 si fue alterado, 2 si la clave es desconocida y 3 si
el archivo no se entiende.
"""
import base64
import hashlib
import json
import re
import sys

DOMINIO = "torbyn-recibo-accion/1\n"
PARTES = {"publico", "accion", "contexto", "decision", "interno"}
SPKI = bytes.fromhex("3059301306072a8648ce3d020106082a8648ce3d03010703420004")

P = 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF
N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
B = 0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B
G = (0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296,
     0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5)


class Mal(Exception):
    def __init__(self, porque, donde=None):
        super().__init__(porque)
        self.porque, self.donde = porque, donde


def _doble(p):
    x, y, z = p
    if not y or not z:
        return (0, 1, 0)
    a = 3 * (x - z * z) * (x + z * z) % P
    s = 4 * x * y * y % P
    x3 = (a * a - 2 * s) % P
    return x3, (a * (s - x3) - 8 * pow(y, 4, P)) % P, 2 * y * z % P


def _suma(p, q):
    if not p[2]:
        return q
    if not q[2]:
        return p
    z1, z2 = p[2] * p[2] % P, q[2] * q[2] % P
    u1, u2 = p[0] * z2 % P, q[0] * z1 % P
    s1, s2 = p[1] * q[2] * z2 % P, q[1] * p[2] * z1 % P
    if u1 == u2:
        return _doble(p) if s1 == s2 else (0, 1, 0)
    h, r = u2 - u1, s2 - s1
    h2 = h * h % P
    h3, v = h * h2 % P, u1 * h2 % P
    x = (r * r - h3 - 2 * v) % P
    return x, (r * (v - x) - s1 * h3) % P, h * p[2] * q[2] % P


def firma_vale(clave, mensaje, firma):
    r, s = int.from_bytes(firma[:32], "big"), int.from_bytes(firma[32:], "big")
    if not 0 < r < N or not 0 < s <= N // 2:  # la otra mitad daría una segunda firma para lo mismo
        return False
    e = int.from_bytes(hashlib.sha256(mensaje).digest(), "big")
    w = pow(s, -1, N)
    u, v = e * w % N, r * w % N
    a, b = (*G, 1), (*clave, 1)
    ab, t = _suma(a, b), (0, 1, 0)
    for i in range(255, -1, -1):
        t = _doble(t)
        x, y = u >> i & 1, v >> i & 1
        if x or y:
            t = _suma(t, ab if x and y else a if x else b)
    return bool(t[2]) and t[0] * pow(t[2] * t[2], -1, P) % P % N == r


def canonico(v):
    if isinstance(v, dict):
        return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + canonico(v[k])
                              for k in sorted(v, key=lambda k: k.encode("utf-16-be"))) + "}"
    if isinstance(v, list):
        return "[" + ",".join(map(canonico, v)) + "]"
    return json.dumps(v, ensure_ascii=False)


def _sin_repetir(pares):
    o = dict(pares)
    if len(o) != len(pares):
        raise ValueError("clave repetida")
    return o


def _no(_):
    raise ValueError("número no entero")


def _entero(s):
    if s == "-0" or abs(int(s)) > 2 ** 53 - 1:
        raise ValueError("número fuera de rango")
    return int(s)


ADJUNTO = re.compile(rb"\n[0-9]{1,9} 0 obj\n<</Type /EmbeddedFile /Subtype /application#2Fjson /Params <</Size ([0-9]{1,9})>> /Length ([0-9]{1,9})>>\nstream\n")


def de_un_pdf(crudo):
    """El archivo de recibos que un PDF de Torbyn lleva dentro. Lo que el PDF dibuja no se mira."""
    hay = list(ADJUNTO.finditer(crudo))
    exigir(len(hay) == 1 and hay[0][1] == hay[0][2], "pdf")
    hasta = hay[0].end() + int(hay[0][2])
    exigir(crudo.startswith(b"\nendstream\nendobj\n", hasta), "pdf")
    return crudo[hay[0].end():hasta]


def leer(crudo):
    exigir(not crudo.startswith((b"\x89PNG", b"\xff\xd8\xff")), "imagen")
    if crudo.startswith(b"%PDF-"):
        crudo = de_un_pdf(crudo)
    try:
        x = json.loads(crudo.decode("utf-8"), object_pairs_hook=_sin_repetir, parse_float=_no, parse_int=_entero, parse_constant=_no)
        canonico(x).encode("utf-8")  # medios caracteres
    except (ValueError, RecursionError):
        raise Mal("json") from None
    if not isinstance(x, dict) or x.get("formato") != "torbyn.recibos/1":
        raise Mal("no-es")
    return x


def exigir(bien, porque="formato", donde=None):
    if not bien:
        raise Mal(porque, donde)


def es_hex(v):
    return isinstance(v, str) and re.fullmatch(r"[0-9a-f]{64}", v, re.ASCII) is not None


def es_numero(n):
    return type(n) is int and n >= 1


def exacto(o, claves):
    return isinstance(o, dict) and set(o) == set(claves)


def de_base64(s, largo):
    try:
        b = base64.b64decode(s, validate=True)
    except (ValueError, TypeError):
        return None
    return b if len(b) == largo and base64.b64encode(b).decode() == s else None


def sha(b):
    return hashlib.sha256(b).hexdigest()


def abrir_clave(k):
    exigir(exacto(k, ("algoritmo", "id", "publica")) and k["algoritmo"] == "ES256")
    der = de_base64(k["publica"], 91)
    exigir(der is not None and der.startswith(SPKI) and sha(der) == k["id"])
    x, y = int.from_bytes(der[27:59], "big"), int.from_bytes(der[59:], "big")
    exigir(x < P and y < P and (y * y - (x * x * x - 3 * x + B)) % P == 0)
    return x, y


def forma(r):
    exigir(exacto(r, ("cuerpo", "firma", "abierto")) and isinstance(r["cuerpo"], dict))
    c = r["cuerpo"]
    n = c.get("numero")
    exigir(es_numero(n))
    claves = ["formato", "numero", "anterior", "hora", "clave", "compromisos"] + (["inicio"] if n == 1 else [])
    exigir(exacto(c, claves) and c["formato"] == "torbyn.recibo-accion/1" and es_hex(c["anterior"]) and es_hex(c["clave"]), donde=n)
    exigir(isinstance(c["hora"], str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", c["hora"], re.ASCII), donde=n)
    exigir((n == 1) == (c["anterior"] == "0" * 64) and exacto(c["compromisos"], PARTES) and all(map(es_hex, c["compromisos"].values())), donde=n)
    if n == 1:
        i = c["inicio"]
        exigir(exacto(i, ("motivo", "anterior")) and isinstance(i["motivo"], str), donde=n)
        a = i["anterior"]
        if a is not None:
            exigir(exacto(a, ("clave", "numero", "huella")) and es_hex(a["clave"]), donde=n)
            exigir(a["huella"] is None if a["numero"] is None else es_numero(a["numero"]) and es_hex(a["huella"]), donde=n)
    exigir(isinstance(r["abierto"], dict) and set(r["abierto"]) <= PARTES, donde=n)
    exigir(all(exacto(v, ("sal", "valor")) and es_hex(v["sal"]) for v in r["abierto"].values()), donde=n)


def verificar(crudo, conocidas=()):
    """-> (veredicto, porqué, dónde, recibos)"""
    try:
        x = leer(crudo)
    except Mal as e:
        return "ilegible", e.porque, None, []
    recibos, huecos = [], []
    try:
        exigir(exacto(x, ("formato", "clase", "exportado", "claves", "recibos")) and x["clase"] in ("recibo", "historial"))
        exigir(isinstance(x["claves"], list) and x["claves"] and isinstance(x["recibos"], list) and x["recibos"])
        claves = {}
        for k in x["claves"]:
            punto = abrir_clave(k)
            exigir(k["id"] not in claves)
            claves[k["id"]] = punto
        historial = x["clase"] == "historial"
        finales, en = {}, None
        for r in x["recibos"]:
            forma(r)
            c, n = r["cuerpo"], r["cuerpo"]["numero"]
            exigir(c["clave"] in claves, donde=n)
            firma, mensaje = de_base64(r["firma"], 64), (DOMINIO + canonico(c)).encode()
            exigir(firma is not None and firma_vale(claves[c["clave"]], mensaje, firma), "firma", n)
            huella = sha(mensaje)
            for parte, v in r["abierto"].items():
                exigir(sha(f"{DOMINIO}parte={parte}\nsal={v['sal']}\n{canonico(v['valor'])}".encode()) == c["compromisos"][parte], "contenido", n)
            antes = finales.get(c["clave"])
            if antes:
                exigir(en == c["clave"], "orden", n)
                exigir(n != antes[0], "repetido", n)
                exigir(n > antes[0], "orden", n)
                exigir(n != antes[0] + 1 or c["anterior"] == antes[1], "enlace", n)
                if n > antes[0] + 1:
                    huecos.append(antes[0] + 1)
            elif historial and n > 1:
                huecos.append(1)
            a = c["inicio"]["anterior"] if n == 1 else None
            previa = finales.get(a["clave"]) if a else None
            if previa and a["numero"] is not None:
                exigir(a["numero"] > previa[0] or (a["numero"] == previa[0] and a["huella"] == previa[1]), "enlace", n)
                if a["numero"] > previa[0] and historial:
                    huecos.append(previa[0] + 1)
            en, finales[c["clave"]] = c["clave"], (n, huella)
            recibos.append({"numero": n, "hora": c["hora"], "clave": c["clave"], "huella": huella, "partes": {k: v["valor"] for k, v in r["abierto"].items()}})
        exigir(not (historial and huecos), "falta", huecos[0] if huecos else None)
    except Mal as e:
        return "alterado", e.porque, e.donde, []
    buenas = {re.sub(r"[^0-9a-f]", "", h.lower()) for h in conocidas}
    return ("valido" if set(claves) <= buenas else "clave-desconocida"), None, None, recibos


TEXTO = {
    "valido": "VÁLIDO. Nadie ha cambiado estos recibos desde que se firmaron, y la clave es la que tú diste.",
    "alterado": "ALTERADO. Estos recibos no son como se firmaron, o falta alguno. No te fíes de este archivo.",
    "clave-desconocida": "CLAVE DESCONOCIDA. Las firmas encajan, pero no se sabe de quién es la clave. Pide su huella por otro lado y repite.",
    "ilegible": "NO SE ENTIENDE. Este archivo no es de recibos de Torbyn, o está roto.",
}
SALIDA = {"valido": 0, "alterado": 1, "clave-desconocida": 2, "ilegible": 3}

if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    with open(sys.argv[1], "rb") as f:
        veredicto, porque, donde, lista = verificar(f.read(), sys.argv[2:])
    print(TEXTO[veredicto])
    if lista and sys.argv[1].lower().endswith(".pdf"):
        print("Es lo que se firmó, sacado de dentro del PDF. El dibujo del PDF no se comprueba.")
    if porque:
        print(f"Motivo: {porque}" + (f", en el recibo {donde}" if donde else ""))
    for r in lista:
        p = r["partes"].get("publico", {})
        print(f"  {r['numero']:>6}  {r['hora']}  {p.get('clase', '?')}  {p.get('paso', '?')}  {p.get('proyecto', '')}")
    if lista:
        print("Claves:", *sorted({r["clave"] for r in lista}), sep="\n  ")
    sys.exit(SALIDA[veredicto])
