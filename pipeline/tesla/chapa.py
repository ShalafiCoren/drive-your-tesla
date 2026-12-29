"""Paso 1 y medio: afina la chapa para que los reflejos salgan limpios. El modelo trae pocos puntos y las normales redondeadas: una luz fina se reflejaba en zigzag.

    COCHE=anterior python -I pipeline/tesla/chapa.py

Deja FUENTE/chapa.npz con el mismo formato que la del coche de 2024, que ya venía hecha del taller (fuente_coche/bl/alisa_chapa.py): cada triángulo partido en 16 siguiendo su curva, y las normales más suaves que pasan cerca de las suyas, sin tocar las aristas vivas."""
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from modelo import busca, trozo

import alisa

assert COCHE, "la chapa del coche de 2024 ya está en fuente_coche/chapa.npz y no se rehace"
sal = {}
for mat in ("Paint", "PaintRough"):
    q = [trozo(i) for i in busca(mat=mat)]
    s = np.cumsum([0] + [len(x[0]) for x in q])
    P, N, U, W = [np.concatenate([x[k] for x in q]) for k in range(4)]
    F = np.concatenate([x[4] + a for x, a in zip(q, s)])
    P, N = a_blend(P), a_blend(N, False)
    F, P, N, U, W = compacta(F, P, N, U, W)
    dato, n0 = np.arange(len(P)), len(F)
    P, N, U, W, F = alisa.parte(P, N, U, W, F, False)
    N, mov = alisa.alisa(P, N, F, dato)
    P, N, U, W, F = alisa.parte(P, N, U, W, F, False)
    mal = ((normales(P, F) * N[F].mean(1)).sum(1) < .2).mean()              # un triángulo mirando al revés de su normal deja una mancha
    di("%-10s %6d -> %7d triángulos; las normales giran p50 %.2f grados, p99 %.2f; mirando mal %.3f %%" % (mat, n0, len(F), *np.percentile(mov, [50, 99]), mal * 100))
    for k, x, t in (("p", P, "f4"), ("n", N, "f4"), ("u", U * [1, -1] + [0, 1], "f4"), ("v", W * [1, -1] + [0, 1], "f4"), ("f", F, "i4")):
        sal["%s_%s" % (mat, k)] = x.astype(t)
np.savez_compressed(FUENTE + "chapa.npz", **sal)
