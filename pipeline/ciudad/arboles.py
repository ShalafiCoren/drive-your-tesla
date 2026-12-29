# -*- coding: utf-8 -*-
"""Los arboles de la ciudad con las plantas de RallyBench (veg.pack): abedules y serbales a tamano de arbol de calle, y setos en la isleta y la glorieta.

    python -I arboles.py CARPETA_DE_SALIDA

Escribe arboles.pack, con el mismo formato que stage/scatter.pack: inst = x, y, z f32 y un u32: giro (8 bits), escala x 100 (8), inclinaciones (4 + 4), forma (8).
"""
import math
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [AQUI, os.path.join(AQUI, "..", "lib")]
import numpy as np  # noqa: E402
import pack  # noqa: E402
import solares as S  # noqa: E402
import trazado as T  # noqa: E402
from trastos import ARRIATE  # noqa: E402

ALTO = dict(birch_a=12.8, birch_b=8.3, birch_c=10.8, birch_d=6.6, rowan_a=5.1, rowan_b=3.5, shrub_a=2.5, shrub_b=1.8, shrub_c=3.1)


def main(sal):
    C = S.ciudad()
    rng = np.random.default_rng(5)
    formas = list(ALTO)
    grupos = {"arbol": [], "seto": []}
    for a in C["arboles"]:
        n = "birch_c" if a["alto"] > 6.8 else ("birch_b", "birch_d")[int(rng.integers(0, 2))]
        if a["tipo"] == "palmera":                                     # las hace calle.py
            continue
        grupos["arbol"].append((a["x"], a["y"], a["z"], n, a["alto"] / ALTO[n]))
    G = T.GLORIETA
    A = ARRIATE
    for i in range(64):                                                # la corona: matas bajas, que dejan ver el coche
        t, r = (i + rng.uniform(-.25, .25)) / 64 * 2 * math.pi, rng.uniform(A["dentro"] + .45, A["fuera"] - .45)
        n = ("shrub_a", "shrub_b", "shrub_c")[int(rng.choice(3, p=(.3, .55, .15)))]
        grupos["seto"].append((G["x"] + r * math.cos(t), G["y"] + r * math.sin(t), T.CURB + A["tierra"] - .03, n, rng.uniform(.52, .78) / ALTO[n]))
    for i in range(22):
        t, r = i * 2.39996, A["medio"] * .86 * math.sqrt((i + .6) / 22)
        n = ("shrub_a", "shrub_b")[i % 2]
        grupos["seto"].append((G["x"] + r * math.cos(t), G["y"] + r * math.sin(t), T.CURB + A["tierra"] - .03, n, rng.uniform(.6, .95) / ALTO[n]))
    grupos["arbol"] += [(G["x"] + 2.6 * math.cos(q), G["y"] + 2.6 * math.sin(q), T.CURB + A["tierra"] - .02, "birch_a", rng.uniform(.75, .95)) for q in (.3, 2.4, 4.5)]
    inst, clases, m = [], [], 0
    for g, L in grupos.items():
        L.sort(key=lambda q: (math.floor(q[0] / 40), math.floor(q[1] / 40)))
        celda, ant = [m], None
        for k, (x, y, z, n, e) in enumerate(L):
            c = (math.floor(x / 40), math.floor(y / 40))
            if ant is not None and c != ant:
                celda.append(m + k)
            ant = c
            w = int(rng.integers(0, 256)) | min(255, int(round(e * 100))) << 8 | int(rng.integers(6, 11)) << 16 | int(rng.integers(6, 11)) << 20 | formas.index(n) << 24
            inst.append(np.array([x, y, z], np.float32).tobytes() + np.uint32(w).tobytes())
        m += len(L)
        celda.append(m)
        clases.append(dict(name=g, first=celda[0], count=len(L), cell=celda))
    b = np.frombuffer(b"".join(inst), np.uint8).reshape(-1, 16)
    pack.write_pack(os.path.join(sal, "arboles.pack"), dict(variants=formas, tilt=[.02] * len(formas), classes=clases, big=[]), dict(inst=b))
    print("arboles", len(b), {c["name"]: c["count"] for c in clases})


if __name__ == "__main__":
    main(sys.argv[1])
