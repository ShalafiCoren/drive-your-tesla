# -*- coding: utf-8 -*-
"""Junta los cuartos de interiores.py en interiores.pack: por cada uno, dos fotos (WebP, luz / 2 en sRGB: el cuarto, y los muebles sueltos con transparencia) y dos fondos (PNG gris, 1 = todo el fondo del cuarto).
Todas las fotos quedan con la misma luz media, .25: la fuerza de cada ventana la pone el sombreador.

    python -I interiores_junta.py CARPETA_DE_LOS_NPY CARPETA_DE_SALIDA
"""
import io
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import pack  # noqa: E402

CLASES = [("tienda", 1, 24, 5.5), ("casa", 0, 14, 4.2), ("oficina", 0, 6, 7.5)]


def srgb(x):
    return np.where(x <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)



def rellena(c, op):
    """Lleva el color de los muebles hacia fuera, para que el borde no coja negro al reducir."""
    w = (op > .02).astype(np.float64)[..., None] * op[..., None]
    a, p = c * w, w.copy()
    out, lleno = np.where(w > 0, c, 0), (w > 0)
    for r in (1, 2, 4, 8, 16):
        for e in (0, 1):
            a = (np.roll(a, r, e) + a + np.roll(a, -r, e)) / 3
            p = (np.roll(p, r, e) + p + np.roll(p, -r, e)) / 3
        q = ~lleno & (p > 1e-6)
        out = np.where(q, a / np.maximum(p, 1e-9), out)
        lleno |= q
    return out


def main(de, a):
    arr, meta, n = {}, {}, 0
    for clase, k0, k1, D in CLASES:
        meta[clase] = [n, k1 - k0]
        for k in range(k0, k1):
            f = os.path.join(de, "%s_%02d.npy" % (clase, k))
            q = np.load(f)
            g = np.clip(.25 / np.minimum(q[0, ..., :3], 2.).mean(), .5, 4.)
            for i in (0, 1):
                c, op, y = q[i, ..., :3].astype(np.float64), q[i, ..., 3], q[i, ..., 4] / D
                if i:
                    c = rellena(c, op)
                c = np.clip(srgb(np.clip(c * g / 2, 0, 1)) * 255 + .5, 0, 255).astype(np.uint8)
                b = io.BytesIO()
                if i:
                    Image.fromarray(np.dstack([c, np.clip(op * 255 + .5, 0, 255).astype(np.uint8)])).save(b, "WEBP", quality=88, method=6, exact=True)
                else:
                    Image.fromarray(c).save(b, "WEBP", quality=88, method=6)
                arr["%s%02d" % ("cs"[i], n)] = np.frombuffer(b.getvalue(), np.uint8)
                b = io.BytesIO()
                Image.fromarray((np.clip(y, 0, 1) * 255 + .5).astype(np.uint8)).resize((384, 192), Image.NEAREST).save(b, "PNG", optimize=True)
                arr["%s%02d" % ("ft"[i], n)] = np.frombuffer(b.getvalue(), np.uint8)
            n += 1
    meta["n"] = n
    t = pack.write_pack(os.path.join(a, "interiores.pack"), meta, arr)
    print("interiores.pack: %d cuartos, %.1f MB" % (n, t / 1e6), meta)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
