"""El traspaso del vinilo. Los dibujos están hechos sobre la plantilla del Model 3 de 2024 y la de este coche es otra: aquí se apunta qué sitio de aquella le toca a cada sitio de esta.

    COCHE=anterior python -I pipeline/tesla/traspaso.py

Con las dos carrocerías puestas eje con eje, para cada punto de la plantilla de este coche busca el punto de chapa más cercano del otro: puerta con puerta, capó con capó. Solo cambia de pieza donde la raya entre dos no cae en el mismo sitio y la de al lado queda claramente más cerca.
Donde las formas no se parecen, en el morro, el más cercano a secas salta de un lado a otro de una arista y parte el dibujo: por eso lo que se anda de un coche al otro se alisa por la chapa y se vuelve a buscar, unas cuantas veces. Y donde el otro coche no tiene chapa (sus faros caen en otro sitio), se sigue por el reborde del dibujo, que pasa unos 10 puntos de la raya de la plantilla.
Lee piezas.npz de los dos coches. Deja SALE/traspaso.pack (mapa: LADO x LADO, dos números de 16 bits: el sitio en la plantilla del otro; 0, 0 = aquí no hay chapa) y OBRA/traspaso.npz con lo que hace falta para medirlo. Lo aplica src/tesla/pintura.ts al poner un dibujo."""
import subprocess
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from pack import write_pack
from scipy import ndimage
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
import numba as nb

import traza

assert COCHE, "el coche de 2024 lleva los dibujos en su propia plantilla"
LADO = 2048
OTRO = CASA + "/obra_coche/"
MARGEN = .015                                                               # metros: cuánto más cerca tiene que estar la pieza de al lado para quitarle el sitio a la suya
GIRO = .03                                                                  # metros que cuesta mirar a otro lado: entre el lomo de una arista y su doblez, gana el lomo
REBORDE = 9 / 1024, .045, .012                                              # lo que se sigue por fuera de la raya: en la plantilla y en metros, como mucho; y lo que cuesta, para que no le gane a la chapa
ALISA = (.10, .08, .06, .05, .05, .05)                                      # metros que se alisa en cada vuelta


def chapa(ruta):
    """Puntos, normales, plantilla, caras con sitio en ella y pieza de cada cara."""
    z = np.load(ruta)
    T = json.loads(str(z["grupos"]))
    pinta = [x["id"] for x in T if x["clase"] == "paint"]
    k = np.isin(z["G"], pinta)
    F, nodo = z["F"][k].astype(np.int64), np.array([x["nodo"] for x in T])[z["G"][k]]
    V, N, W = z["V"].astype(float), z["N"].astype(float), z["W"].astype(float)
    t = W[F]
    a = np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1])) / 2
    k = ((t > 0) & (t < 1)).all((1, 2)) & (a > 1e-11) & (area(V, F) > 1e-12)
    F, nodo = F[k], nodo[k].astype("U12")
    c = V[F].mean(1)
    nodo[(np.abs(c[:, 0]) > .85) & (c[:, 1] > .49) & (c[:, 1] < .73) & (c[:, 2] > .91)] = "espejo"      # la carcasa del retrovisor va con la puerta, pero no es la puerta
    nodo[(nodo == "espejo") & (c[:, 0] > 0)] = "espejo_d"
    F, V, N, W = compacta(F, V, N, W)
    return V, N, W, F, nodo


@nb.njit(parallel=True, cache=True)
def _llano(nl, nh, na, nc, T, o, lado):
    q, t = np.full((lado, lado), -1, np.int64), np.zeros((lado, lado), np.float32)
    for y in nb.prange(lado):
        pila = np.empty(96, np.int32)
        for x in range(lado):
            t[y, x], q[y, x] = traza.toca(nl, nh, na, nc, T, o, np.float32((x + .5) / lado), np.float32((y + .5) / lado), np.float32(1), np.float32(1e-7), np.float32(1e-7), np.float32(-1), np.float32(9), pila)
    return q


@nb.njit(cache=True)
def _cerca(p, a, b, c):
    """Punto del triángulo más cercano a p, en coordenadas de sus esquinas (Ericson)."""
    ab, ac, ap = b - a, c - a, p - a
    d1, d2 = (ab * ap).sum(), (ac * ap).sum()
    if d1 <= 0 and d2 <= 0:
        return 0., 0.
    bp = p - b
    d3, d4 = (ab * bp).sum(), (ac * bp).sum()
    if d3 >= 0 and d4 <= d3:
        return 1., 0.
    vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0:
        return d1 / (d1 - d3), 0.
    cp = p - c
    d5, d6 = (ab * cp).sum(), (ac * cp).sum()
    if d6 >= 0 and d5 <= d6:
        return 0., 1.
    vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0:
        return 0., d2 / (d2 - d6)
    va = d3 * d6 - d5 * d4
    if va <= 0 and d4 - d3 >= 0 and d5 - d6 >= 0:
        w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
        return 1 - w, w
    s = 1 / (va + vb + vc)
    return vb * s, vc * s


@nb.njit(parallel=True, cache=True)
def _elige(P, M, de, J, V, N, F, pieza, cuesta, giro, margen):
    """De las caras J de cada punto, la que queda más cerca; mirar a otro lado, ser de otra pieza y estar fuera de la raya cuentan como distancia."""
    n = len(P)
    q, uv, d = np.full(n, -1, np.int64), np.zeros((n, 2)), np.full(n, 1e9)
    for i in nb.prange(n):
        for j in J[i]:
            if j < 0:
                continue
            f = F[j]
            u, v = _cerca(P[i], V[f[0]], V[f[1]], V[f[2]])
            r = V[f[0]] * (1 - u - v) + V[f[1]] * u + V[f[2]] * v - P[i]
            m = N[f[0]] * (1 - u - v) + N[f[1]] * u + N[f[2]] * v
            e = np.sqrt((r * r).sum()) + giro * (1 - max((m * M[i]).sum() / max(np.sqrt((m * m).sum()), 1e-9), 0.)) + cuesta[j] + margen * (pieza[j] != de[i])
            if e < d[i]:
                d[i], q[i], uv[i, 0], uv[i, 1] = e, j, u, v
    return q, uv, d


def rebordes(V, N, W, F, nodo):
    """La chapa sigue un poco más allá de su raya en la plantilla: una tira por fuera de cada borde, tangente, con el sitio en la plantilla que le tocaría."""
    s = np.unique(np.concatenate([np.round(V / 1e-4), np.round(W / 2e-5)], 1).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    e = np.concatenate([F[:, [0, 1, 2]], F[:, [1, 2, 0]], F[:, [2, 0, 1]]])
    c = np.tile(np.arange(len(F)), 3)
    a = np.sort(s[e[:, :2]], 1)
    _, i, n = np.unique(a[:, 0] * (s.max() + 1) + a[:, 1], return_index=True, return_counts=True)
    e, c = e[i[n == 1]], c[i[n == 1]]
    a, b, t = V[e[:, 0]], V[e[:, 1]], V[e[:, 2]]
    g = normales(V, F)[c]
    fuera = unitario(np.cross(b - a, g))
    fuera *= np.sign(((a - t) * fuera).sum(1))[:, None]
    m = s.max() + 1                                                         # en cada punto, lo que mira fuera la media de sus dos bordes
    media = np.stack([np.bincount(s[e[:, :2]].ravel(), np.repeat(fuera[:, k], 2), m) for k in range(3)], 1)
    media = unitario(media)
    # cuánto cambia el sitio en la plantilla al andar por la cara: resuelve en los dos ejes de la cara
    x = unitario(b - a)
    y = fuera
    T = np.stack([np.stack([((b - a) * x).sum(1), ((b - a) * y).sum(1)], 1), np.stack([((t - a) * x).sum(1), ((t - a) * y).sum(1)], 1)], 1)
    J = np.linalg.solve(T + np.eye(2) * 1e-12, np.stack([W[e[:, 1]] - W[e[:, 0]], W[e[:, 2]] - W[e[:, 0]]], 1))
    por_metro = np.linalg.norm(J[:, 1], axis=1)
    largo = np.minimum(REBORDE[1], REBORDE[0] / np.maximum(por_metro, 1e-6))
    ok = (por_metro > .05) & (por_metro < 1.5)
    P, Q, U, G = [], [], [], []
    for k in (0, 1):
        o = media[s[e[:, k]]]
        o = unitario(o - (o * g).sum(1, keepdims=True) * g)
        P.append(V[e[:, k]] + o * largo[:, None])
        U.append(W[e[:, k]] + ((o * x).sum(1, keepdims=True) * J[:, 0] + (o * y).sum(1, keepdims=True) * J[:, 1]) * largo[:, None])
    n = len(V)
    k = np.arange(len(e))
    F1 = np.concatenate([np.stack([e[:, 0], e[:, 1], n + len(e) + k], 1), np.stack([e[:, 0], n + len(e) + k, n + k], 1)])
    ok = np.tile(ok, 2)
    N1 = np.concatenate([N[e[:, 0]], N[e[:, 1]]])
    return np.concatenate([V, *P]), np.concatenate([N, N1]), np.concatenate([W, *U]), np.concatenate([F, F1[ok]]), np.concatenate([nodo, np.tile(nodo[c], 2)[ok]]), np.concatenate([np.zeros(len(F)), np.full(ok.sum(), REBORDE[2])])


class Chapa:
    """Para preguntar el punto más cercano: puntos repartidos cada 5 mm por las caras, en un árbol por pieza y otro con todas; de los que salgan, las caras."""
    def __init__(self, V, N, F, pieza, cuesta):
        self.V, self.N, self.F, self.pieza, self.cuesta = V, N, F, pieza, cuesta
        t = V[F]
        n = np.clip(np.ceil(np.linalg.norm(t - np.roll(t, 1, 1), axis=2).max(1) / .005).astype(int), 1, 24)
        S, D = [], []
        for k in np.unique(n):
            c = np.nonzero(n == k)[0]
            for i in range(k):
                for j in range(k - i):
                    u, v = (i + 1 / 3) / k, (j + 1 / 3) / k
                    S.append(t[c, 0] * (1 - u - v) + t[c, 1] * u + t[c, 2] * v)
                    D.append(c)
        S, D = np.concatenate(S), np.concatenate(D)
        self.arboles = {k: (D[m], cKDTree(S[m])) for k in np.unique(pieza) for m in [pieza[D] == k]}
        m = cuesta[D] == 0
        self.todas = D[m], cKDTree(S[m])

    def busca(self, P, M, de, k=16):
        """Cara, sitio en ella y distancia (con lo que cuesta) para cada punto P, que mira a M y es de la pieza `de`."""
        J = np.full((len(P), 2 * k), -1)
        J[:, k:] = self.todas[0][self.todas[1].query(P, k=k, workers=4)[1]]
        for q, (D, a) in self.arboles.items():
            i = np.nonzero(de == q)[0]
            if len(i):
                J[i, :k] = D[a.query(P[i], k=k, workers=4)[1]]
        return _elige(P, M, de, J, self.V, self.N, self.F, self.pieza, self.cuesta, GIRO, MARGEN)


def alisador(V, F, radio):
    """Reparte un valor por la chapa en unos `radio` metros: un paso de calor con el laplaciano de la malla. Las piezas que no se tocan no se mezclan."""
    n = len(V)
    I, J, C = [], [], []
    for k in range(3):
        a, b, c = F[:, k], F[:, (k + 1) % 3], F[:, (k + 2) % 3]
        u, v = V[a] - V[c], V[b] - V[c]
        w = np.clip((u * v).sum(1) / np.maximum(np.linalg.norm(np.cross(u, v), axis=1), 1e-9), .02, 20) / 2
        I += [a, b]
        J += [b, a]
        C += [w, w]
    A = coo_matrix((np.concatenate(C), (np.concatenate(I), np.concatenate(J))), (n, n)).tocsr()
    m = np.maximum(np.bincount(F.ravel(), np.repeat(area(V, F) / 3, 3), n), 1e-9)
    return splu((diags(m) + radio ** 2 / 4 * (diags(np.asarray(A.sum(1)).ravel()) - A)).tocsc()), m


if __name__ == "__main__":
    V, N, W, F, nodo = chapa(OBRA + "piezas.npz")
    V2, N2, W2, F2, nodo2 = chapa(OTRO + "piezas.npz")
    di("chapa con sitio en la plantilla: este %d caras, %.2f m2; el otro %d caras, %.2f m2" % (len(F), area(V, F).sum(), len(F2), area(V2, F2).sum()))
    NOM = sorted(set(nodo) | set(nodo2))
    V2, N2, W2, F2, nodo2, cuesta = rebordes(V2, N2, W2, F2, nodo2)
    otra = Chapa(V2, N2, F2, np.array([NOM.index(k) for k in nodo2]), cuesta)
    # ---------------------------------------------------------------- a dónde va cada punto de la malla: el más cercano, y alisado
    ip = np.array([NOM.index(k) for k in nodo])
    pv = np.zeros(len(V), int)
    pv[F.ravel()] = np.repeat(ip, 3)
    s = np.unique(np.concatenate([np.round(V / 1e-4), pv[:, None]], 1).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    primero, s = s[1], s[2].ravel()                                         # la plantilla parte los puntos: aquí van juntos los del mismo sitio y la misma pieza
    X, Y = V[primero], unitario(np.stack([np.bincount(s, N[:, k]) for k in range(3)], 1))
    Fs, dp = s[F], pv[primero]
    Fs = Fs[(Fs[:, 0] != Fs[:, 1]) & (Fs[:, 1] != Fs[:, 2]) & (Fs[:, 2] != Fs[:, 0])]
    va, viejo = X.copy(), None
    for r in (0,) + ALISA:
        if r:
            if r != viejo:
                (paso, masa), viejo = alisador(X, Fs, r), r
            va = X + paso.solve(D * masa[:, None])
        q, uv, d = otra.busca(va, Y, dp)
        g = F2[q]
        D = V2[g[:, 0]] * (1 - uv.sum(1))[:, None] + V2[g[:, 1]] * uv[:, :1] + V2[g[:, 2]] * uv[:, 1:] - X
        di("  vuelta con %.2f m: de un coche al otro %.1f mm de media, p99 %.1f" % (r, 1000 * np.linalg.norm(D, axis=1).mean(), 1000 * np.percentile(np.linalg.norm(D, axis=1), 99)))
    va = va[s]
    # ---------------------------------------------------------------- y a cada punto de la plantilla
    llano = np.concatenate([W, np.zeros((len(W), 1))], 1).astype(np.float32)
    cara = _llano(*traza.Escena(llano, F).datos, LADO)
    y, x = np.nonzero(cara >= 0)
    f = F[cara[y, x]]
    p = np.stack([(x + .5) / LADO, (y + .5) / LADO], 1)
    a, b, c = W[f[:, 0]], W[f[:, 1]], W[f[:, 2]]
    det = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    u = ((p[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (p[:, 1] - a[:, 1])) / det
    v = ((b[:, 0] - a[:, 0]) * (p[:, 1] - a[:, 1]) - (p[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])) / det
    en = lambda A, f, u, v: A[f[:, 0]] * (1 - u - v)[:, None] + A[f[:, 1]] * u[:, None] + A[f[:, 2]] * v[:, None]
    P, M, pieza = en(V, f, u, v), unitario(en(N, f, u, v)), nodo[cara[y, x]]
    di("%d puntos de la plantilla con chapa, %.1f %% del lienzo" % (len(P), 100 * len(P) / LADO ** 2))
    q, uv, d = otra.busca(en(va, f, u, v), M, ip[cara[y, x]])
    suya = nodo2[q] == pieza
    for k in np.unique(pieza):
        i = np.nonzero(pieza == k)[0]
        r = np.linalg.norm(en(V2, F2[q[i]], uv[i, 0], uv[i, 1]) - P[i], axis=1) * 1000
        di("  %-8s %7d puntos: a %.1f mm de media, p90 %.1f, p99 %.1f, máximo %.0f; en otra pieza %.1f %%, por el reborde %.1f %%" % (k, len(i), r.mean(), *np.percentile(r, [90, 99]), r.max(), 100 * (~suya[i]).mean(), 100 * (cuesta[q[i]] > 0).mean()))
    g = F2[q]
    P2, S = en(V2, g, uv[:, 0], uv[:, 1]), np.clip(en(W2, g, uv[:, 0], uv[:, 1]), 0, 1)
    # ---------------------------------------------------------------- cuánto se estira: de un punto de la plantilla a los de al lado, lo que se anda en un coche y en el otro
    A, B = np.full((LADO, LADO, 3), np.nan), np.full((LADO, LADO, 3), np.nan)
    A[y, x], B[y, x] = P, P2
    d1, d2, e1, e2 = A[y, np.minimum(x + 1, LADO - 1)] - P, A[np.minimum(y + 1, LADO - 1), x] - P, B[y, np.minimum(x + 1, LADO - 1)] - P2, B[np.minimum(y + 1, LADO - 1), x] - P2
    junto = np.isfinite(d1[:, 0]) & np.isfinite(d2[:, 0]) & (np.linalg.norm(d1, axis=1) < .02) & (np.linalg.norm(d2, axis=1) < .02)
    salta = np.maximum(np.linalg.norm(e1, axis=1) - 3 * np.linalg.norm(d1, axis=1), np.linalg.norm(e2, axis=1) - 3 * np.linalg.norm(d2, axis=1)) > .004
    I = np.stack([np.stack([(d1 * d1).sum(1), (d1 * d2).sum(1)], 1), np.stack([(d1 * d2).sum(1), (d2 * d2).sum(1)], 1)], 1)
    K = np.stack([np.stack([(e1 * e1).sum(1), (e1 * e2).sum(1)], 1), np.stack([(e1 * e2).sum(1), (e2 * e2).sum(1)], 1)], 1)
    k = np.nonzero(junto & ~salta)[0]
    R = np.linalg.solve(I[k] + np.eye(2) * 1e-14, K[k])
    tr, dt = R[:, 0, 0] + R[:, 1, 1], R[:, 0, 0] * R[:, 1, 1] - R[:, 0, 1] * R[:, 1, 0]
    z = np.sqrt(np.maximum(tr * tr / 4 - dt, 0))
    estira = np.full((len(P), 2), np.nan)
    estira[k] = np.sqrt(np.maximum(np.stack([tr / 2 - z, tr / 2 + z], 1), 0))      # metros del otro coche por metro de este: menos de 1, el dibujo se ve más grande; más de 1, más pequeño
    peso = np.linalg.norm(np.cross(d1, d2), axis=1)
    def reparto(s, w, c): o = np.argsort(s); a = np.cumsum(w[o]); return s[o][np.searchsorted(a, np.array(c) / 100 * a[-1]).clip(0, len(s) - 1)]
    for nom, m in [("todo", np.ones(len(k), bool))] + [(n, pieza[k] == n) for n in np.unique(pieza)]:
        s, w = estira[k][m], peso[k][m]
        malo = (s[:, 0] < 1 / 1.25) | (s[:, 1] > 1.25)
        muy = (s[:, 0] < .5) | (s[:, 1] > 2)
        di("  %-8s encoge/estira p1 %.2f p50 %.2f %.2f p99 %.2f; más de un 25 %%: %.1f %% de la chapa; más del doble: %.1f %%" % (nom, reparto(s[:, 0], w, [1])[0], reparto(s[:, 0], w, [50])[0], reparto(s[:, 1], w, [50])[0], reparto(s[:, 1], w, [99])[0], 100 * w[malo].sum() / w.sum(), 100 * w[muy].sum() / w.sum()))
    di("  saltos: %.2f %% de los puntos" % (100 * (salta & junto).sum() / junto.sum()))
    # ---------------------------------------------------------------- a disco, con un reborde de 16 puntos para que los niveles pequeños no cojan el fondo
    mapa = np.zeros((LADO, LADO, 2))
    mapa[y, x] = S
    hay = cara >= 0
    lejos, (iy, ix) = ndimage.distance_transform_edt(~hay, return_indices=True)
    mapa = np.where((lejos <= 16)[..., None], mapa[iy, ix], 0)
    m16 = np.maximum(np.round(mapa * 65535), (lejos <= 16)[..., None]).astype(np.uint16)
    os.makedirs(SALE, exist_ok=True)
    write_pack(OBRA + "traspaso.pack", dict(lado=LADO), dict(mapa=m16.reshape(-1, 2)), hints=dict(mapa="vertex"))
    subprocess.run(["node", JUEGO + "/pipeline/lib/squeeze.mjs", OBRA + "traspaso.pack", SALE + "traspaso.pack"], check=True, cwd=JUEGO, creationflags=0x4000)
    np.savez(OBRA + "traspaso.npz", mapa=m16, P=P.astype("f4"), P2=P2.astype("f4"), y=y.astype("i2"), x=x.astype("i2"), estira=estira.astype("f4"), salta=salta & junto, pieza=pieza, suya=suya)
