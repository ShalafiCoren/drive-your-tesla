# -*- coding: utf-8 -*-
"""La mascota de la salida: un T-Rex hinchable, como los disfraces de las carreras. De formas escritas aqui a rex.pack, que se pinta con lo mismo que la azafata (azafata.ts, rex.ts).

    PY = python -I           (con numpy, scipy y numba)
    PY rex.py lisa OBRA [celda mm]          OBRA\\lisa.npz: solo la forma, para mirar proporciones
    PY rex.py cose OBRA [celda mm]          OBRA\\forma.npz: la funda de nailon cosida e hinchada (una tela de verdad: las costuras encogen, sobra algo de tela y dentro hay presion)
    blender --background --factory-startup --python rex_uv.py -- OBRA       OBRA\\uv.npz: el corte para los dibujos
    PY rex.py pinta OBRA                    OBRA\\malla.npz, meta.json y dib_*: dibujo, relieve, huesos, zapatillas, dientes, garras
    blender --background --factory-startup --python azafata.py -- OBRA      OBRA\\ao.npy (la oclusion, la misma cuenta que la de ella)
    PY rex.py junta OBRA CARPETA_DE_SALIDA  rex.pack

Ejes: Y arriba, +Z delante, +X su izquierda; metros; los pies en y = 0. Es el disfraz de una persona de 1,68: su cadera a 0,90 y su cara en la ventanilla del cuello, a 1,53.
"""
import json
import math
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
import numpy as np  # noqa: E402
from numba import njit, prange, set_num_threads  # noqa: E402

set_num_threads(4)
AQUI = os.path.dirname(os.path.abspath(__file__))


# ---------------------------------------------------------------- la forma lisa: distancias con signo
def curva(P, n=200):
    """Catmull-Rom por los puntos de control."""
    P = np.asarray(P, float)
    Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    t = np.linspace(0, len(P) - 1, n)
    i = np.minimum(t.astype(int), len(P) - 2)
    u = (t - i)[:, None]
    a, b, c, d = Q[i], Q[i + 1], Q[i + 2], Q[i + 3]
    return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)


# tubos del plano medio: cada fila (y, z, medio ancho, medio alto)
CUERPO = [(.56, 0, .10, .10), (.68, .01, .28, .26), (.85, .03, .390, .372), (1.00, .05, .420, .405), (1.18, .055, .385, .370), (1.36, .065, .318, .305), (1.50, .085, .266, .256), (1.64, .11, .236, .230), (1.82, .125, .212, .212), (1.98, .13, .17, .17)]
CABEZA = [(2.100, -.02, .16, .15), (2.112, .12, .214, .194), (2.116, .25, .210, .190), (2.102, .36, .182, .176), (2.092, .46, .160, .162), (2.088, .57, .153, .155), (2.092, .68, .149, .148)]
QUIJADA = [(1.855, .02, .13, .10), (1.820, .18, .166, .100), (1.775, .33, .150, .088), (1.738, .48, .134, .080), (1.714, .60, .124, .073), (1.708, .635, .120, .070)]
COLA = [(1.00, -.10, .32, .33), (.96, -.38, .285, .295), (.885, -.66, .230, .240), (.835, -.92, .175, .185), (.845, -1.16, .122, .130), (.915, -1.36, .078, .080), (.975, -1.46, .040, .040)]
# tubos redondos por el espacio, el lado izquierdo: cada fila (x, y, z, radio)
BRAZO = [(.262, 1.375, .185, .084), (.325, 1.300, .265, .078), (.352, 1.232, .352, .068), (.332, 1.224, .440, .058), (.312, 1.232, .520, .060), (.306, 1.236, .560, .058)]
DEDOS = [[(.278, 1.246, .570, .036), (.262, 1.262, .612, .031), (.262, 1.246, .650, .026), (.268, 1.216, .664, .020)], [(.334, 1.246, .575, .036), (.334, 1.264, .618, .031), (.328, 1.248, .656, .026), (.320, 1.218, .670, .020)]]
PULGAR = [(.306, 1.206, .556, .042), (.301, 1.177, .602, .034), (.297, 1.174, .640, .028), (.295, 1.194, .668, .022)]
PIERNA = [(.200, .84, .010, .225), (.215, .64, .040, .212), (.208, .46, .046, .180), (.192, .325, .024, .146), (.179, .222, .000, .112), (.172, .164, -.006, .072), (.171, .132, -.006, .064)]
# huevos de la cabeza: centro, radios y cuanto se funden
HUEVOS = [((0, 2.108, .030), (.188, .212, .178), .09), ((.152, 2.272, .258), (.058, .048, .108), .05), ((.160, 2.214, .322), (.056, .056, .062), .03), ((.062, 2.222, .715), (.042, .036, .058), .05), ((.150, 1.970, .160), (.080, .120, .125), .08)]

T_CUERPO, T_CABEZA, T_QUIJADA, T_COLA = (curva(q) for q in (CUERPO, CABEZA, QUIJADA, COLA))
T_BRAZO, T_PIERNA, T_DEDO0, T_DEDO1 = (curva(q, n) for q, n in ((BRAZO, 90), (PIERNA, 110), (DEDOS[0], 40), (DEDOS[1], 40)))
T_PULGAR = curva(PULGAR, 40)
LENGUA = curva([(1.872, .22, .066, .028), (1.858, .34, .076, .028), (1.822, .48, .068, .026), (1.797, .585, .048, .022)], 80)                      # y, z, medio ancho, medio alto
T_HUEVOS = np.array([[*c, *r, k] for c, r, k in HUEVOS], float)


@njit(cache=True, fastmath=True)
def _tubo(x, y, z, C, e):
    n, b, k = len(C), 1e9, 0
    for i in range(0, n, 7):                                                # primero a saltos y luego alrededor del mejor
        q = math.sqrt((y - C[i, 0]) ** 2 + (z - C[i, 1]) ** 2) - min(C[i, 2], C[i, 3])
        if q < b:
            b, k = q, i
    for i in range(max(0, k - 7), min(n, k + 8)):
        q = math.sqrt((y - C[i, 0]) ** 2 + (z - C[i, 1]) ** 2) - min(C[i, 2], C[i, 3])
        if q < b:
            b, k = q, i
    # entre dos puntos de la curva, el sitio justo
    bd, rx, rn, bq = 0., 1., 1., 1e9
    for i in (k - 1, k):
        if i < 0 or i >= n - 1:
            continue
        ay, az, dy, dz = C[i, 0], C[i, 1], C[i + 1, 0] - C[i, 0], C[i + 1, 1] - C[i, 1]
        t = min(1., max(0., ((y - ay) * dy + (z - az) * dz) / (dy * dy + dz * dz + 1e-12)))
        a, c = C[i, 2] + t * (C[i + 1, 2] - C[i, 2]), C[i, 3] + t * (C[i + 1, 3] - C[i, 3])
        q = math.sqrt((y - ay - t * dy) ** 2 + (z - az - t * dz) ** 2)
        if q - min(a, c) < bq:
            bq, bd, rx, rn = q - min(a, c), q, a, c
    f = ((abs(x) / rx) ** e + (bd / rn) ** e) ** (1 / e)
    return (f - 1) * min(rx, rn)


@njit(cache=True, fastmath=True)
def _salchicha(x, y, z, C):
    n, b, k = len(C), 1e9, 0
    for i in range(0, n, 6):
        q = math.sqrt((x - C[i, 0]) ** 2 + (y - C[i, 1]) ** 2 + (z - C[i, 2]) ** 2) - C[i, 3]
        if q < b:
            b, k = q, i
    for i in range(max(0, k - 6), min(n, k + 7)):
        q = math.sqrt((x - C[i, 0]) ** 2 + (y - C[i, 1]) ** 2 + (z - C[i, 2]) ** 2) - C[i, 3]
        if q < b:
            b, k = q, i
    for i in (k - 1, k):
        if i < 0 or i >= n - 1:
            continue
        dx, dy, dz = C[i + 1, 0] - C[i, 0], C[i + 1, 1] - C[i, 1], C[i + 1, 2] - C[i, 2]
        t = min(1., max(0., ((x - C[i, 0]) * dx + (y - C[i, 1]) * dy + (z - C[i, 2]) * dz) / (dx * dx + dy * dy + dz * dz + 1e-12)))
        q = math.sqrt((x - C[i, 0] - t * dx) ** 2 + (y - C[i, 1] - t * dy) ** 2 + (z - C[i, 2] - t * dz) ** 2) - C[i, 3] - t * (C[i + 1, 3] - C[i, 3])
        b = min(b, q)
    return b


@njit(cache=True, fastmath=True)
def _huevo(x, y, z, h):
    a, b, c = x - h[0], y - h[1], z - h[2]
    k0 = math.sqrt((a / h[3]) ** 2 + (b / h[4]) ** 2 + (c / h[5]) ** 2)
    k1 = math.sqrt((a / h[3] ** 2) ** 2 + (b / h[4] ** 2) ** 2 + (c / h[5] ** 2) ** 2)
    return k0 * (k0 - 1) / max(k1, 1e-6)


@njit(cache=True, fastmath=True)
def _une(a, b, k):
    h = max(k - abs(a - b), 0.) / k
    return min(a, b) - h * h * h * k / 6


@njit(cache=True, fastmath=True)
def _dist(x, y, z, que, TC, TH, TQ, TL, TB, TP, D0, D1, HU):
    """que: 0 todo; 1 sin brazos; 2 solo el brazo; 3 solo el tronco con la cola; 4 solo la pierna; 5 solo la quijada; 6 solo la cabeza."""
    puno = x > 0                                                            # la mano izquierda va cerrada alrededor del palo; la otra, abierta
    x = abs(x)
    if que == 5:
        return _tubo(x, y, z, TQ, 2.5)
    if que == 6:
        c = _tubo(x, y, z, TH, 2.6)
        for i in range(len(HU)):
            c = _une(c, _huevo(x, y, z, HU[i]), HU[i, 6])
        return c
    if que == 2:
        b = _une(_une(_salchicha(x, y, z, TB), _salchicha(x, y, z, D0), .014), _salchicha(x, y, z, D1), .014)
        return _une(b, _salchicha(x, y, z, T_PULGAR), .012) if puno else b
    if que == 4:
        return _salchicha(x, y, z, TP)
    d = _une(_tubo(x, y, z, TC, 2.), _tubo(x, y, z, TL, 2.), .20)
    if que == 3:
        return d
    d = _une(d, _salchicha(x, y, z, TP), .10)
    c = _tubo(x, y, z, TH, 2.6)
    for i in range(len(HU)):
        c = _une(c, _huevo(x, y, z, HU[i]), HU[i, 6])
    d = _une(d, c, .10)
    d = _une(d, _tubo(x, y, z, TQ, 2.5), .04)
    d = _une(d, _tubo(x, y, z, LENGUA, 2.2), .02)
    if que == 0:
        b = _une(_une(_salchicha(x, y, z, TB), _salchicha(x, y, z, D0), .014), _salchicha(x, y, z, D1), .014)
        if puno:
            b = _une(b, _salchicha(x, y, z, T_PULGAR), .012)
        d = _une(d, b, .045)
    return d


@njit(cache=True, fastmath=True, parallel=True)
def _varios(p, que, TC, TH, TQ, TL, TB, TP, D0, D1, HU):
    o = np.empty(len(p))
    for i in prange(len(p)):
        o[i] = _dist(p[i, 0], p[i, 1], p[i, 2], que, TC, TH, TQ, TL, TB, TP, D0, D1, HU)
    return o


@njit(cache=True, fastmath=True, parallel=True)
def _rejilla(X, Y, Z, TC, TH, TQ, TL, TB, TP, D0, D1, HU):
    D = np.empty((len(X), len(Y), len(Z)), np.float32)
    for i in prange(len(X)):
        for j in range(len(Y)):
            for k in range(len(Z)):
                D[i, j, k] = _dist(X[i], Y[j], Z[k], 0, TC, TH, TQ, TL, TB, TP, D0, D1, HU)
    return D


@njit(cache=True, fastmath=True, parallel=True)
def _lengua(p, T):
    o = np.empty(len(p))
    for i in prange(len(p)):
        o[i] = _tubo(p[i, 0], p[i, 1], p[i, 2], T, 2.2)
    return o


TABLAS = (T_CUERPO, T_CABEZA, T_QUIJADA, T_COLA, T_BRAZO, T_PIERNA, T_DEDO0, T_DEDO1, T_HUEVOS)


def dist(p, que=0):
    return _varios(np.ascontiguousarray(p, dtype=np.float64), que, *TABLAS)


def grad(p, que=0, e=1.5e-3, d=dist):
    g = np.stack([d(p + e * u, que) - d(p - e * u, que) for u in np.eye(3)], 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- de la distancia a una malla de cuadros
def red(D, X, Y, Z):
    """Un punto por celda que cruza la superficie y una cara por cada arista de la rejilla que la cruza."""
    s = D < 0
    n = [q - 1 for q in D.shape]
    cu = np.zeros(n, np.uint8)
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                cu += s[i:i + n[0], j:j + n[1], k:k + n[2]]
    act = (cu > 0) & (cu < 8)
    I = np.stack(np.nonzero(act), 1)
    num = np.full(n, -1, int)
    num[act] = np.arange(len(I))
    P, m = np.zeros((len(I), 3)), np.zeros(len(I))
    E = np.eye(3, dtype=int)
    for e in range(3):
        o1, o2 = E[(e + 1) % 3], E[(e + 2) % 3]
        for a in (0, 1):
            for b in (0, 1):
                q = I + a * o1 + b * o2
                r = q + E[e]
                d0, d1 = D[q[:, 0], q[:, 1], q[:, 2]].astype(float), D[r[:, 0], r[:, 1], r[:, 2]].astype(float)
                c = (d0 < 0) != (d1 < 0)
                t = np.where(c, d0 / np.where(c, d0 - d1, 1), 0)
                P += c[:, None] * (a * o1 + b * o2 + t[:, None] * E[e])
                m += c
    v = np.array([X[0], Y[0], Z[0]]) + (I + P / m[:, None]) * (X[1] - X[0])
    Q = []
    for e in range(3):
        a, b = (e + 1) % 3, (e + 2) % 3
        t = np.moveaxis(s, e, 0)
        i = np.stack(np.nonzero(np.moveaxis(t[:-1] != t[1:], 0, e)), 1)
        i = i[(i[:, a] > 0) & (i[:, b] > 0) & (i[:, a] < D.shape[a] - 1) & (i[:, b] < D.shape[b] - 1)]
        den = s[i[:, 0], i[:, 1], i[:, 2]]
        f = []
        for x, y in ((1, 1), (0, 1), (0, 0), (1, 0)):
            w = i - x * E[a] - y * E[b]
            f.append(num[w[:, 0], w[:, 1], w[:, 2]])
        f = np.stack(f, 1)
        Q.append(np.where(den[:, None], f, f[:, ::-1]))
    return v, np.concatenate(Q)


def aristas(q):
    return np.unique(np.sort(np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]]), 1), axis=0)


def suma(i, w, n):
    return np.stack([np.bincount(i, w[:, c], n) for c in range(w.shape[1])], 1)


def malla(h, relaja, d=dist, caja=(.50, (.02, 2.42), (-1.58, 1.02))):
    """Media rejilla y su espejo: el plano medio cae en puntos de la malla."""
    X = (np.arange(int(caja[0] / h) + 1) + .5) * h
    Y, Z = np.arange(*caja[1], h), np.arange(*caja[2], h)
    if d is dist:
        D, D_ = _rejilla(X, Y, Z, *TABLAS), _rejilla(-X, Y, Z, *TABLAS)
    else:
        g = np.stack(np.meshgrid(X, Y, Z, indexing="ij"), -1).reshape(-1, 3)
        D = D_ = d(g, 0).reshape(len(X), len(Y), len(Z)).astype(np.float32)
    v, q = red(np.concatenate([D_[::-1], D], 0), np.concatenate([-X[::-1], X]), Y, Z)
    v, q = mayor(v, q)
    ar = aristas(q)
    gr = np.bincount(ar.ravel(), minlength=len(v)).astype(float)[:, None]
    for _ in range(relaja):                                              # que las caras queden parejas, sin salirse de la forma
        m = (suma(ar[:, 0], v[ar[:, 1]], len(v)) + suma(ar[:, 1], v[ar[:, 0]], len(v))) / gr
        n = grad(v, d=d)
        u = m - v
        v = v + .6 * (u - n * np.einsum("ij,ij->i", u, n)[:, None])
        v = v - n * d(v, 0)[:, None]
    if np.einsum("ij,ij->i", normales(v, q), grad(v, d=d)).mean() < 0:
        q = q[:, ::-1]
    print("celda %.1f mm: puntos %d, caras %d" % (h * 1000, len(v), len(q)), flush=True)
    return v, q


def mayor(v, q):
    """Solo la pieza con mas puntos."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    ar = aristas(q)
    _, r = connected_components(coo_matrix((np.ones(len(ar)), (ar[:, 0], ar[:, 1])), (len(v), len(v))), directed=False)
    q = q[r[q[:, 0]] == np.bincount(r).argmax()]
    s, i = np.unique(q, return_inverse=True)
    return v[s], i.reshape(q.shape)


def normales(v, q):
    t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]) if q.shape[1] == 4 else q
    f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    n = sum(suma(t[:, k], f, len(v)) for k in range(3))
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# ---------------------------------------------------------------- los paneles y sus costuras, en la forma lisa
def st(a, b, t):
    u = np.clip((t - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


VENTANA = (1.512, .136, .108)                                              # altura, medio ancho y medio alto


def eje(T, y):
    """El eje de un tubo a la altura y: z, medio ancho, medio alto."""
    o = np.argsort(T[:, 0])
    return [np.interp(y, T[o, 0], T[o, k]) for k in (1, 2, 3)]


def lomo_cola(z):
    """Altura del eje de la cola a la distancia z, y su radio."""
    o = np.argsort(T_COLA[:, 1])
    return np.interp(z, T_COLA[o, 1], T_COLA[o, 0]), np.interp(z, T_COLA[o, 1], T_COLA[o, 3])


def bajo_cola(p):
    """Positivo = en la tela clara de debajo de la cola, que empieza en punta; metros hasta su borde."""
    yl, rl = lomo_cola(p[:, 2])
    return np.minimum((yl - p[:, 1]) - rl * .55, rl * 1.12 * np.sqrt(np.clip((-.40 - p[:, 2]) / .13, 0, 1)) - .004 - np.abs(p[:, 0]))


def boca(p):
    """Negativo = dentro de la boca (el paladar, la lengua, la garganta); metros hasta el labio, mas o menos."""
    z = p[:, 2]
    o = np.argsort(T_CABEZA[:, 1])
    yc, hc = np.interp(z, T_CABEZA[o, 1], T_CABEZA[o, 0]), np.interp(z, T_CABEZA[o, 1], T_CABEZA[o, 3])
    o = np.argsort(T_QUIJADA[:, 1])
    yq, hq = np.interp(z, T_QUIJADA[o, 1], T_QUIJADA[o, 0]), np.interp(z, T_QUIJADA[o, 1], T_QUIJADA[o, 3])
    a, b = yc - .62 * hc, yq + .50 * hq                                    # el labio de arriba y el de abajo
    m, h = (a + b) / 2, (a - b) / 2
    u = np.maximum((.385 - z) / .150, 0)                                   # hacia el rincon se cierra redonda
    return (np.hypot(u, (p[:, 1] - m + .035 * np.minimum(u, 1) ** 2) / h) - 1) * h


def ventana(p):
    """Negativo = dentro del plastico; metros."""
    e, x = 3.2, np.abs(p[:, 0])
    r = ((np.abs(p[:, 1] - VENTANA[0]) / VENTANA[2]) ** e + (x / VENTANA[1]) ** e) ** (1 / e)
    return np.where(p[:, 2] > .12, (r - 1) * VENTANA[2], .5)


def ancho_panza(y):
    return np.interp(y, [.455, .58, .70, .85, 1.00, 1.18, 1.34, 1.46, 1.60, 1.72], [.0, .062, .15, .225, .250, .235, .200, .182, .176, .172])


def campos(p):
    """Cada costura es la linea donde una funcion vale cero, y solo cuenta donde su mascara es 1. Devuelve [(nombre, valor en metros, mascara)]."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    zc, _, _ = eje(T_CUERPO, y)
    yl, rl = lomo_cola(z)
    cola = st(-.20, -.34, z) * st(.62, .68, y)
    brazo = 1 - st(.0, .012, dist(p, 2))                                   # 1 en el brazo
    cabeza = np.maximum(1 - st(.01, .03, dist(p, 5)), 1 - st(.01, .03, dist(p, 6)))     # 1 en la cabeza y en la quijada
    pierna = st(.66, .56, y) * (1 - cola)
    detras = z < zc
    L = []
    L.append(("lomo", x, np.where(detras | (y > 2.16), 1., 0.) * (1 - pierna) * np.where((z < -.24) & (y < yl), 0, 1)))
    L.append(("panza", x - ancho_panza(y), np.where(detras, 0., 1.) * (1 - cola) * st(.45, .47, y) * (1 - cabeza) * (1 - brazo) * st(1.88, 1.80, y)))
    L.append(("cola_abajo", bajo_cola(p), st(.62, .68, y) * st(-.385, -.405, z)))
    for k, q in enumerate((-.46, -.80, -1.12)):
        L.append(("cola_aro%d" % k, (z - q) + .12 * (y - yl), cola))
    L.append(("ventana", ventana(p), st(.13, .16, z) * (1 - cabeza)))
    L.append(("cuello", y - (1.795 + .20 * (.12 - z)), np.where(z < .22, 1., 0.)))
    L.append(("fuera", (z - .02) - .02 * np.sin(y * 9), np.where(x > .19, 1., 0.) * st(.98, .92, y) * st(.09, .10, y) * (1 - cola)))
    L.append(("dentro", z - .02, np.where(x < .17, 1., 0.) * st(.60, .55, y) * st(.09, .10, y)))
    ing = y - (.655 + 1.05 * np.clip(x - .02, 0, .5) - .9 * np.clip(x - .24, 0, .3))
    L.append(("ingle", ing, st(.02, .05, z) * st(-.002, .004, x - ancho_panza(y)) * (1 - brazo)))
    L.append(("sisa", dist(p, 3) - .030, brazo_cerca(p) * st(.10, .13, z)))
    L.append(("labio", boca(p), cabeza * st(.22, .25, z) * st(.80, .77, z) + st(.76, .79, z) * cabeza))
    return L


def brazo_cerca(p):
    return 1 - st(.02, .04, dist(p, 2))


def lejos_costura(p):
    """Metros, sobre la tela, hasta la costura mas cercana (y cual es). La pendiente de cada funcion se mide en el plano tangente."""
    n = grad(p)
    a = np.cross(n, np.where(np.abs(n[:, 1:2]) < .8, [[0., 1., 0.]], [[1., 0., 0.]]))
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    b, e = np.cross(n, a), 2e-3
    F = campos(p)
    A1, A0, B1, B0 = (campos(p + s * e * w) for w in (a, b) for s in (1, -1))
    d, cual = np.full(len(p), 9.), np.full(len(p), -1)
    for k, (nom, f, m) in enumerate(F):
        g = np.hypot((A1[k][1] - A0[k][1]) / (2 * e), (B1[k][1] - B0[k][1]) / (2 * e))
        r = np.where(m > .5, np.abs(f) / np.clip(g, .3, 4), 9.)
        cual[r < d] = k
        d = np.minimum(d, r)
    return d, cual, [f[0] for f in F]


# ---------------------------------------------------------------- la tela: hilos que no ceden, costuras que encogen, presion dentro
@njit(cache=True, fastmath=True, parallel=True)
def _paso(x, y, ptr, vec, largo, peso, w):
    """Una vuelta de Jacobi: cada punto se va a la media de lo que le piden sus hilos."""
    for i in prange(len(x)):
        a = b = c = s = 0.
        for k in range(ptr[i], ptr[i + 1]):
            j = vec[k]
            dx, dy, dz = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]
            l = math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-12
            f = .5 * (largo[k] - l) / l * peso[k]
            a += dx * f
            b += dy * f
            c += dz * f
            s += peso[k]
        s = w / s
        y[i, 0], y[i, 1], y[i, 2] = x[i, 0] + a * s, x[i, 1] + b * s, x[i, 2] + c * s


AJ = dict(presion=.00026, sujeta=.012, dobla=.12, sobra=1., hilo=1.7, pliegue=1., pasos=260, vueltas=9)


def cose(obra, celda):
    os.makedirs(obra, exist_ok=True)
    import time
    t0 = time.time()
    v, q = malla(celda, 8)
    n = len(v)
    ar = aristas(q)
    di = np.concatenate([q[:, [0, 2]], q[:, [1, 3]]])
    # los que doblan: de un punto al de enfrente, saltando uno
    ca = np.concatenate([q[:, [0, 1, 2, 3]], q[:, [1, 2, 3, 0]], q[:, [2, 3, 0, 1]], q[:, [3, 0, 1, 2]]])      # arista (0,1); junto a 0 esta 3; junto a 1 esta 2
    lla = np.sort(ca[:, :2], 1)
    o = np.lexsort((lla[:, 1], lla[:, 0]))
    ca, lla = ca[o], lla[o]
    ig = np.where((lla[1:] == lla[:-1]).all(1))[0]
    A, B = ca[ig], ca[ig + 1]
    mismo = A[:, 0] == B[:, 0]
    do = np.concatenate([np.stack([A[:, 3], np.where(mismo, B[:, 3], B[:, 2])], 1), np.stack([A[:, 2], np.where(mismo, B[:, 2], B[:, 3])], 1)])
    print("  %.0f s: hilos %d, en diagonal %d, que doblan %d" % (time.time() - t0, len(ar), len(di), len(do)), flush=True)
    N = grad(v)
    cerca, cual, nombres = lejos_costura(v)
    # ---- cuanta tela hay: lo que mide cada hilo en reposo frente a la forma lisa
    y, z = v[:, 1], v[:, 2]
    brazo = 1 - st(.0, .02, dist(v, 2))
    boquilla = brazo * st(.40, .52, z)
    tobillo, ingle_, cuello = st(.39, .23, y) * st(.134, .164, y), st(.48, .58, y) * st(.80, .68, y) * st(.36, .26, np.abs(v[:, 0])), st(1.64, 1.72, y) * st(1.92, 1.84, y) * (z < .3)
    base_cola = st(-.20, -.30, z) * st(-.62, -.45, z) * st(.62, .68, y)
    sobra = AJ["sobra"] * (.004 + .022 * ingle_ + .012 * cuello + .008 * brazo * (1 - boquilla) + .014 * np.exp(-(cerca / .035) ** 2))
    # la tela que sobra a lo largo y no alrededor hace pliegues de verdad: en los tobillos, el cuello, el codo y donde nace la cola
    largo = AJ["pliegue"] * (.17 * tobillo + .02 * st(.62, .50, y) * st(.34, .44, y) + .045 * cuello + .050 * base_cola + .060 * brazo * (1 - boquilla))
    k = np.argmin(((np.c_[np.abs(v[:, 0]), v[:, 1:]][:, None] - T_BRAZO[None, ::3, :3]) ** 2).sum(2), 1) if brazo.any() else 0
    tb = np.gradient(T_BRAZO[:, :3], axis=0)[::3][k] * np.c_[np.where(v[:, 0] < 0, -1, 1), np.ones(n), np.ones(n)]
    eje_ = np.where(base_cola[:, None] > 0, [[0., 0., 1.]], np.where(brazo[:, None] > .5, tb / np.linalg.norm(tb, axis=1, keepdims=True), [[0., 1., 0.]]))
    sobra *= 1 - .7 * (1 - st(.01, .03, np.minimum(dist(v, 5), dist(v, 6)))) * st(.10, .25, z)     # la cabeza, mas tirante
    sobra = np.where(ventana(v) < .0, -.004, sobra)
    an = max(.0060, celda * .85)
    cos = np.exp(-(cerca / an) ** 2)                                       # 1 en la costura
    fuerza = np.array([{"ventana": .05, "labio": .06, "sisa": .10, "ingle": .10, "cuello": .09, "panza": .085, "lomo": .085}.get(k, .08) for k in nombres] + [0.])[cual] * AJ["hilo"]
    goma = np.exp(-((y - .162) / .012) ** 2) * (y < .3)                      # la goma del tobillo
    muneca = brazo * np.exp(-((z - .475) / .012) ** 2)                       # y la del puno
    e_p = np.maximum.reduce([cos * fuerza, goma * .16, muneca * .14])

    def reposo(P):
        d = v[P[:, 0]] - v[P[:, 1]]
        l = np.linalg.norm(d, axis=1)
        s = .5 * (sobra[P[:, 0]] + sobra[P[:, 1]]) + .5 * (largo[P[:, 0]] + largo[P[:, 1]]) * (np.einsum("ij,ij->i", d, eje_[P[:, 0]]) / l) ** 2
        e = np.minimum(e_p[P[:, 0]], e_p[P[:, 1]])                          # solo los hilos que van por la costura
        return l * (1 + np.where(e > .02, s * (1 - np.clip(e / .06, 0, 1)) - e, s))

    fu = lambda P: 1 + 3 * np.clip(np.minimum(e_p[P[:, 0]], e_p[P[:, 1]]) / .06, 0, 1)      # los hilos de la costura mandan mas que los de la tela
    H = [(ar, reposo(ar), fu(ar)), (di, reposo(di), .45 * fu(di)), (do, reposo(do), np.full(len(do), AJ["dobla"]))]
    i = np.concatenate([P[:, 0] for P, _, _ in H] + [P[:, 1] for P, _, _ in H])
    j = np.concatenate([P[:, 1] for P, _, _ in H] + [P[:, 0] for P, _, _ in H])
    la = np.concatenate([l for _, l, _ in H] * 2)
    pe = np.concatenate([w for _, _, w in H] * 2)
    o = np.argsort(i, kind="stable")
    i, j, la, pe = i[o], j[o].astype(np.int64), la[o], pe[o]
    ptr = np.searchsorted(i, np.arange(n + 1)).astype(np.int64)
    # ---- la hinchada: presion hacia fuera, un hilo flojo que la sujeta a su sitio, y los pies cogidos
    ru = np.random.default_rng(7).normal(size=n)
    gr = np.bincount(ar.ravel(), minlength=n)
    for _ in range(2):
        ru = (ru + np.bincount(ar[:, 0], ru[ar[:, 1]], n) + np.bincount(ar[:, 1], ru[ar[:, 0]], n)) / (gr + 1)
    X = v + N * (ru / ru.std() * .0012)[:, None]
    fijo = np.where(y < .138, 1., .0)
    V, Y = np.zeros_like(X), np.empty_like(X)
    PASOS, VUELTAS, P0 = int(AJ["pasos"]), int(AJ["vueltas"]), AJ["presion"] * (celda / .007)
    for k in range(PASOS):
        u = k / (PASOS - 1)
        nn = normales(X, q)
        antes = X
        X = X + V * .90 + nn * (P0 * min(1, 3 * (1 - u) + .55)) - (X - v) * (AJ["sujeta"] + .10 * fijo[:, None])
        X[:, 1] -= .00003
        for _ in range(VUELTAS if u < .8 else VUELTAS * 2):
            _paso(X, Y, ptr, j, la, pe, 1.35)
            X, Y = Y, X
        V = X - antes
        X = X.copy()
        if k % 40 == 0 or k == PASOS - 1:
            s = np.linalg.norm(X - v, axis=1)
            print("  %.0f s, paso %d: fuera de la forma %.1f mm de media, hasta %.0f; ultimo paso %.2f mm" % (time.time() - t0, k, 1000 * s.mean(), 1000 * s.max(), 1000 * np.abs(V).max()), flush=True)
    np.savez(os.path.join(obra, "forma.npz"), lisa=v, caras=q, hinchada=X, cerca=cerca, cual=cual, celda=celda)
    print("FOTO cosida en %.0f s: %d puntos" % (time.time() - t0, n))


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if "=" not in x]
    AJ.update({k: float(x) for k, x in (q.split("=") for q in sys.argv[1:] if "=" in q)})
    if a[0] == "lisa":
        v, q = malla(float(a[2] if len(a) > 2 else 14) / 1000, 3)
        os.makedirs(a[1], exist_ok=True)
        np.savez(os.path.join(a[1], "lisa.npz"), v=v, q=q)
        print("alto %.2f, ancho %.2f, de la punta de la cola al morro %.2f" % tuple(np.ptp(v, axis=0)[[1, 0, 2]]))
    elif a[0] == "cose":
        cose(a[1], float(a[2] if len(a) > 2 else 7) / 1000)
