"""Normales y curvas limpias para la chapa y los cristales: las funciones de fuente_coche/bl/alisa_chapa.py, tal cual. Aquí solo se usan para los cristales; la chapa ya viene hecha en chapa.npz."""
import os

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree


def funde(V, tol=1e-4):
    """Índice de punto geométrico de cada vértice."""
    _, w = np.unique(np.round(V / tol).astype(np.int64), axis=0, return_inverse=True)
    return w.ravel()


def nudos(V, N, ang=14.):
    """Agrupa los vértices que están en el mismo sitio y miran casi igual: son el mismo punto de la superficie aunque la plantilla los separe."""
    w = funde(V)
    o = np.lexsort((N[:, 2], N[:, 1], N[:, 0], w))
    k = np.full(len(V), -1)
    cs, n, ini = np.cos(np.radians(ang)), 0, 0
    wo = w[o]
    cortes = np.r_[0, np.nonzero(np.diff(wo))[0] + 1, len(o)]
    for a, b in zip(cortes[:-1], cortes[1:]):
        g = o[a:b]
        lib = list(g)
        while lib:
            p = N[lib[0]]
            j = [q for q in lib if N[q] @ p > cs]
            k[j] = n
            n += 1
            lib = [q for q in lib if k[q] < 0]
    return k, n


def parte(V, N, U0, U1, F, cuadra=True):
    """Un nivel: cada arista se parte por la mitad siguiendo la curva que marcan las normales de sus puntas. Con `cuadra`, la normal del medio tiene en cuenta la inclinación de la arista."""
    w = funde(V)
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    a, b = np.minimum(E[:, 0], E[:, 1]), np.maximum(E[:, 0], E[:, 1])
    m = a * len(V) + b
    u, ix, inv = np.unique(m, return_index=True, return_inverse=True)
    inv = inv.ravel()
    a, b = a[ix], b[ix]
    e = V[b] - V[a]
    s = N[a] + N[b]
    l2 = np.maximum((e * e).sum(1), 1e-12)
    ref = s - 2 * ((e * s).sum(1) / l2)[:, None] * e
    ref /= np.maximum(np.linalg.norm(ref, axis=1, keepdims=True), 1e-9)
    med = N[a] + N[b] + 2 * ref
    med /= np.maximum(np.linalg.norm(med, axis=1, keepdims=True), 1e-9)
    igual = (N[a] * N[b]).sum(1) > np.cos(np.radians(50))
    med = np.where((igual & cuadra)[:, None], med, s / np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-9))
    flecha = np.clip(((N[b] - N[a]) * e).sum(1) / 8, -.08 * np.sqrt(l2), .08 * np.sqrt(l2)) * igual
    d = med * flecha[:, None]
    # la misma arista vista desde dos plantillas o dos lados se mueve lo mismo: si no, se abriría una raja
    wa, wb = np.minimum(w[a], w[b]), np.maximum(w[a], w[b])
    _, g = np.unique(wa.astype(np.int64) * (w.max() + 1) + wb, return_inverse=True)
    g = g.ravel()
    c = np.bincount(g)
    d = np.stack([np.bincount(g, d[:, i]) / c for i in range(3)], 1)[g]
    n = len(V)
    M = n + inv.reshape(3, -1)
    F2 = np.concatenate([np.stack(q, 1) for q in ((F[:, 0], M[0], M[2]), (M[0], F[:, 1], M[1]), (M[2], M[1], F[:, 2]), (M[0], M[1], M[2]))])
    r = lambda X: np.concatenate([X, (X[a] + X[b]) / 2])
    return np.concatenate([V, (V[a] + V[b]) / 2 + d]), np.concatenate([N, med]), r(U0), r(U1), F2


def alisa(V, N, F, dato, onda=.5, c=90., borde=40., vueltas=4):
    """Busca las normales más suaves que pasan cerca de las del modelo (una placa fina apoyada en ellas). Penaliza que la curvatura cambie, no la curvatura: no aplana los bordes.
    `dato`: qué vértices son del modelo original; `onda`: ondulaciones más cortas que esto (m) se quitan; donde la curva cambia de golpe (c, rad/m²) se respeta la arista."""
    k, n = nudos(V, N)
    m = np.stack([np.bincount(k, N[:, i], n) for i in range(3)], 1)
    m /= np.linalg.norm(m, axis=1, keepdims=True)
    p = np.stack([np.bincount(k, V[:, i], n) for i in range(3)], 1) / np.bincount(k, minlength=n)[:, None]
    G = k[F]
    G = G[(G[:, 0] != G[:, 1]) & (G[:, 1] != G[:, 2]) & (G[:, 2] != G[:, 0])]
    I, J, W, A = [], [], [], np.zeros(n)
    x = p[G]
    ar = np.linalg.norm(np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]), axis=1) / 2
    for i in range(3):
        a, b, o = G[:, (i + 1) % 3], G[:, (i + 2) % 3], x[:, i]
        u, v = x[:, (i + 1) % 3] - o, x[:, (i + 2) % 3] - o
        ct = np.clip((u * v).sum(1) / np.maximum(2 * ar, 1e-12), -40, 40) / 2
        I += [a, b, a, b]
        J += [b, a, a, b]
        W += [-ct, -ct, ct, ct]
        A += np.bincount(G[:, i], ar / 3, n)
    L = coo_matrix((np.concatenate(W), (np.concatenate(I), np.concatenate(J))), (n, n)).tocsr()
    A = np.maximum(A, np.median(A) * .05)
    E = np.sort(np.concatenate([G[:, [0, 1]], G[:, [1, 2]], G[:, [2, 0]]]), 1)
    u, cu = np.unique(E[:, 0] * n + E[:, 1], return_counts=True)
    bor = np.unique(np.concatenate([u[cu != 2] // n, u[cu != 2] % n]))
    libre = np.ones(n)
    libre[bor] = 0
    d = np.zeros(n)
    d[k[dato]] = 1
    dens = d.sum() / A.sum()
    mu = dens / (2 * np.pi / onda) ** 4
    D = diags(d + .25 * (d == 0))                                        # los puntos nuevos también tiran un poco hacia la media de sus dos vecinos
    # y una membrana corta quita el rizo junto a los bordes, donde la placa queda suelta
    I, J, W = np.concatenate(I), np.concatenate(J), np.concatenate(W)
    cerca = 1 + borde * np.exp(-(cKDTree(p[bor]).query(p, workers=4)[0] / .05) ** 2) if len(bor) else np.ones(n)
    q = np.concatenate([np.tile((cerca[G[:, (i + 1) % 3]] + cerca[G[:, (i + 2) % 3]]) / 2, 4) for i in range(3)])
    fina = dens / (2 * np.pi / .07) ** 2 * coo_matrix((np.maximum(W * q, -1e3), (I, J)), (n, n)).tocsr()
    y, w = m.copy(), libre
    for q in range(vueltas):
        S = (D + fina + mu * (L.T @ diags(w / A) @ L)).tocsc()
        f = splu(S, permc_spec="MMD_AT_PLUS_A", options={"SymmetricMode": True}, diag_pivot_thresh=0.)
        y = f.solve(D @ m)
        y /= np.maximum(np.linalg.norm(y, axis=1, keepdims=True), 1e-9)
        w = libre / (1 + (np.linalg.norm(L @ y, axis=1) / A / c) ** 2)
    t = np.clip((np.degrees(np.arccos(np.clip((y * m).sum(1), -1, 1))) - 14) / 20, 0, 1)[:, None]
    y = y * (1 - t) + m * t                                              # si se aleja mucho, manda el modelo
    y /= np.linalg.norm(y, axis=1, keepdims=True)
    mov = np.degrees(np.arccos(np.clip((y * m).sum(1), -1, 1)))
    return y[k], mov
