# -*- coding: utf-8 -*-
"""La malla de la ciudad y los datos del circuito para la fisica.

    python -I malla.py CARPETA_DE_SALIDA            # escribe ciudad.pack, circuito.pack y arboles.pack

Vertice de 32 bytes: posicion f32 x3 | normal oct16 | uv f32 x2 | mapa de luz unorm16 x2 | material u8 x4 (numero, a, b, oclusion)
Cada trozo ("draw") es de una celda y de una clase: calzada, acera, fachada, objeto, luz, agua. En calzada y acera uv es relativo al origen de su celda.
"""
import math
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [AQUI, os.path.join(AQUI, "..", "lib")]
import numpy as np  # noqa: E402
import calle  # noqa: E402
import pack  # noqa: E402
import solares as S  # noqa: E402
import trazado as T  # noqa: E402

CURB = T.CURB
CLASES = ["calzada", "acera", "fachada", "objeto", "reja", "sombra", "luz", "agua"]
# numeros de material; los de cada clase los conoce su sombreador
CALZADA, ACERA, BORDILLO, PIANO = 0, 0, 1, 2
FACHADA, MEDIANERA, AZOTEA, CORNISA = 0, 1, 2, 3
CELDA = 60.


def oct16(n):
    n = np.asarray(n, np.float64)
    n = n / np.maximum(np.abs(n).sum(-1, keepdims=True), 1e-12)
    x, y, z = n[..., 0], n[..., 1], n[..., 2]
    sx, sy = np.where(x >= 0, 1., -1.), np.where(y >= 0, 1., -1.)
    return np.round(np.stack([np.where(z < 0, (1 - np.abs(y)) * sx, x), np.where(z < 0, (1 - np.abs(x)) * sy, y)], -1) * 32767).astype(np.int16)


class Malla:
    def __init__(self):
        self.extra = []                                      # luces que solo cuentan para luz.py: x, y, z, reparto, r, g, b, fuerza
        self.p, self.celdas = {}, {}

    def pon(self, clase, celda, pos, nrm, uv, tris, mat=0, a=0, b=0, ao=255, lm=None):
        """pos (n, 3), nrm (n, 3) o (3,), uv (n, 2), tris (m, 3). celda = (nombre, origen_uv)"""
        pos = np.asarray(pos, np.float64).reshape(-1, 3)
        n = len(pos)
        f = lambda v, t=np.float64: np.broadcast_to(np.asarray(v, t), (n,))  # noqa: E731
        m = np.stack([np.clip(np.round(f(q)), 0, 255).astype(np.uint8) for q in (mat, a, b, ao)], 1)
        nn = np.broadcast_to(np.asarray(nrm, np.float64), (n, 3))
        lm = np.zeros((n, 2)) if lm is None else np.asarray(lm, np.float64).reshape(-1, 2)
        t = np.array(tris, np.int64).reshape(-1, 3)
        # la cara de un triangulo es la que dice su normal: si esta al reves, se le da la vuelta
        g = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
        mal = np.einsum("ij,ij->i", g, nn[t].mean(1)) < 0
        t[mal] = t[mal][:, ::-1]
        self.p.setdefault((clase, celda), []).append((pos, oct16(nn), np.asarray(uv, np.float64).reshape(-1, 2), lm, m, t))

    def quad(self, clase, celda, p, uv, nrm=None, **k):
        """p = cuatro puntos en orden antihorario vistos desde fuera"""
        p = np.asarray(p, np.float64)
        if nrm is None:
            nrm = np.cross(p[1] - p[0], p[2] - p[0])
            nrm = nrm / max(np.linalg.norm(nrm), 1e-12)
        self.pon(clase, celda, p, nrm, uv, [(0, 1, 2), (0, 2, 3)], **k)

    def caja(self, clase, celda, c, u, v, w, quita=(), **k):
        """caja de centro c y semiejes u, v, w (vectores); uv en metros. quita = caras que nadie ve: '-v', '+w'..."""
        c, u, v, w = (np.asarray(q, np.float64) for q in (c, u, v, w))
        for a, b, d, q in ((u, v, w, "w"), (v, w, u, "u"), (w, u, v, "v")):
            for s in (1., -1.):
                if ("+" if s > 0 else "-") + q in quita:
                    continue
                n = d * s / np.linalg.norm(d)
                e, f = (a, b) if s > 0 else (b, a)
                le, lf = np.linalg.norm(e), np.linalg.norm(f)
                self.quad(clase, celda, [c + d * s - e - f, c + d * s + e - f, c + d * s + e + f, c + d * s - e + f], [(-le, -lf), (le, -lf), (le, lf), (-le, lf)], n, **k)

    def sombra(self, x, y, z, a, b, giro=0., fuerza=.6, borde=.25, t=None):
        """Mancha de contacto en el suelo: rectangulo de semilados a, b con el borde difuminado. giro en radianes, o t = direccion del lado a."""
        c, s = (math.cos(giro), math.sin(giro)) if t is None else (float(t[0]), float(t[1]))
        A, D = a + borde, b + borde
        q = [(x + c * u * A - s * v * D, y + s * u * A + c * v * D, z + .006) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        ce = ("som%d_%d" % (math.floor(x / 40.), math.floor(y / 40.)), (0., 0.), 120.)
        self.quad("sombra", ce, q, [(-A, -D), (A, -D), (A, D), (-A, D)], (0, 0, 1), mat=min(255, round(a * 50)), a=min(255, round(b * 50)), b=min(255, round(borde * 200)), ao=round(255 * fuerza))

    def tubo(self, clase, celda, p0, p1, r0, r1, lados=8, **k):
        p0, p1 = np.asarray(p0, np.float64), np.asarray(p1, np.float64)
        d = p1 - p0
        L = np.linalg.norm(d)
        d /= L
        a = np.cross(d, (0, 0, 1) if abs(d[2]) < .9 else (1, 0, 0))
        a /= np.linalg.norm(a)
        b = np.cross(d, a)
        t = np.linspace(0, 2 * math.pi, lados + 1)
        n = np.cos(t)[:, None] * a + np.sin(t)[:, None] * b
        pos = np.concatenate([p0 + n * r0, p1 + n * r1])
        uv = np.concatenate([np.stack([t * r0, np.zeros(lados + 1)], 1), np.stack([t * r0, np.full(lados + 1, L)], 1)])
        i = np.arange(lados)
        q = lados + 1
        tr = np.concatenate([np.stack([i, i + q, i + 1], 1), np.stack([i + 1, i + q, i + q + 1], 1)])
        # orden hacia fuera
        if np.dot(np.cross(pos[q] - pos[0], pos[1] - pos[0]), n[0]) < 0:
            tr = tr[:, ::-1]
        self.pon(clase, celda, pos, np.concatenate([n, n]), uv, tr, **k)

    def empaqueta(self):
        vb, ib, draws, celdas, nv, ni = [], [], [], [], 0, 0
        for c in CLASES:
            for (clase, celda), L in self.p.items():
                if clase != c:
                    continue
                pos, nrm, uv, lm, m = (np.concatenate([q[i] for q in L]) for i in range(5))
                of = np.cumsum([0] + [len(q[0]) for q in L[:-1]])
                tri = np.concatenate([q[5] + o for q, o in zip(L, of)])
                b = np.zeros((len(pos), 32), np.uint8)
                b[:, 0:12] = pos.astype(np.float32).view(np.uint8).reshape(-1, 12)
                b[:, 12:16] = nrm.view(np.uint8).reshape(-1, 4)
                b[:, 16:24] = uv.astype(np.float32).view(np.uint8).reshape(-1, 8)
                b[:, 24:28] = np.clip(np.round(lm * 65535), 0, 65535).astype(np.uint16).view(np.uint8).reshape(-1, 4)
                b[:, 28:32] = m
                og = celda[1] if isinstance(celda, tuple) and len(celda) > 1 and isinstance(celda[1], tuple) else (0., 0.)
                draws.append(dict(clase=clase, first=ni, count=int(tri.size), id=len(celdas), lejos=float(celda[2]) if len(celda) > 2 else 1e9, lo=[float(v) for v in pos.min(0)], hi=[float(v) for v in pos.max(0)]))
                celdas.append((og[0], og[1], 0., 0.))
                vb.append(b)
                ib.append((tri + nv).astype(np.uint32).ravel())
                nv += len(pos)
                ni += tri.size
        return np.concatenate(vb), np.concatenate(ib), draws, np.array(celdas, np.float32)


def orejas(p):
    """Triangula un poligono simple antihorario por orejas."""
    p = np.asarray(p, np.float64)
    idx, out = list(range(len(p))), []

    def area(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    vueltas = 0
    while len(idx) > 3 and vueltas < 4 * len(p) * len(p):
        n = len(idx)
        for k in range(n):
            vueltas += 1
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % n]
            a, b, c = p[i], p[j], p[l]
            if area(a, b, c) <= 1e-9:
                if abs(area(a, b, c)) <= 1e-9:
                    idx.pop(k)
                    break
                continue
            q = p[[m for m in idx if m not in (i, j, l)]]
            s1 = (b[0] - a[0]) * (q[:, 1] - a[1]) - (b[1] - a[1]) * (q[:, 0] - a[0])
            s2 = (c[0] - b[0]) * (q[:, 1] - b[1]) - (c[1] - b[1]) * (q[:, 0] - b[0])
            s3 = (a[0] - c[0]) * (q[:, 1] - c[1]) - (a[1] - c[1]) * (q[:, 0] - c[0])
            if not np.any((s1 > -1e-9) & (s2 > -1e-9) & (s3 > -1e-9)):
                out.append((i, j, l))
                idx.pop(k)
                break
        else:
            break
    if len(idx) == 3:
        out.append(tuple(idx))
    return np.array(out)


def celda_de(x, y, nombre="", lado=CELDA):
    i, j = math.floor(x / lado), math.floor(y / lado)
    return ("%s%d,%d" % (nombre, i, j), (i * lado, j * lado))


# ---------------------------------------------------------------- suelo
def calzada(M, C):
    P = C["P"]
    L, ds = P["L"], P["ds"]
    # el circuito, barrido: filas cada metro, once columnas; b = metros hasta el borde x 40
    trozo = 40.
    n = int(round(L / trozo))
    for c in range(n):
        s = np.linspace(c * L / n, (c + 1) * L / n, 41)
        i = s / ds
        f = lambda a: np.interp(i, np.arange(len(a)), a)  # noqa: E731
        x, y, h, el, er = f(P["x"]), f(P["y"]), f(P["h"]), f(P["edgeL"]), f(P["edgeR"])
        cols = [-1., -.94, -.7, -.35, 0., .35, .7, .94, 1.]
        d = np.stack([np.where(q < 0, q * el, q * er) for q in np.array(cols)], 1)
        pos = np.stack([x[:, None] + np.cos(h)[:, None] * d, y[:, None] - np.sin(h)[:, None] * d, np.zeros_like(d)], -1)
        borde = np.stack([(1 - abs(q)) * (el if q < 0 else er) for q in cols], 1)
        uv = np.stack([d, np.broadcast_to((s - s[0])[:, None], d.shape)], -1)
        M.pon("calzada", ("s%d" % c, (0., float(s[0]))), pos, (0, 0, 1), uv, rejilla(41, 9), CALZADA, 0, borde.ravel() * 40)
    # el resto del asfalto: un plano unos milimetros mas abajo
    q = 12.
    for i in range(math.floor(-340 / CELDA), math.ceil(560 / CELDA)):
        for j in range(math.floor(-340 / CELDA), math.ceil(770 / CELDA)):
            g = np.arange(0, CELDA + .1, q)
            X, Y = np.meshgrid(g, g, indexing="ij")
            if i * CELDA >= 535:
                X = np.minimum(X, 10.)
            pos = np.stack([X + i * CELDA, Y + j * CELDA, np.full_like(X, -.006)], -1)
            M.pon("calzada", ("b%d,%d" % (i, j), (i * CELDA, j * CELDA)), pos, (0, 0, 1), np.stack([X, Y], -1), rejilla(len(g), len(g))[:, ::-1], 1, 0, 255)


def rejilla(n, m):
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing="ij")
    a = (i * m + j).ravel()
    return np.concatenate([np.stack([a, a + 1, a + m + 1], 1), np.stack([a, a + m + 1, a + m], 1)])


def cinta(M, C, s0, s1, d0, d1, pintura, z=.004, clase="calzada", paso=1.):
    """Pintura sobre el circuito: de s0 a s1 y de d0 a d1 (numeros, o listas del mismo largo que s)."""
    P = C["P"]
    L = P["L"]
    m = max(2, int(math.ceil((s1 - s0) / paso)) + 1)
    s = np.linspace(s0, s1, m)
    c = int((s0 % L) // 40.)
    q = np.mod(s, L)
    f = lambda a: np.interp(q, P["s"], a)  # noqa: E731
    h = np.interp(q, P["s"], P["h"])
    D = np.stack([np.broadcast_to(d0, m), np.broadcast_to(d1, m)], 1).astype(float)
    pos = np.stack([f(P["x"])[:, None] + np.cos(h)[:, None] * D, f(P["y"])[:, None] - np.sin(h)[:, None] * D, np.full_like(D, z)], -1)
    uv = np.stack([D, np.broadcast_to((s - s0 + (s0 % L) - c * 40.)[:, None], D.shape)], -1)
    M.pon(clase, ("p%d" % c, (0., c * 40.)), pos, (0, 0, 1), uv, rejilla(m, 2), CALZADA, pintura, 200)


def rect(M, x0, y0, x1, y1, pintura, z=.002):
    c = celda_de((x0 + x1) / 2, (y0 + y1) / 2, "q")
    p = np.array([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)])
    M.pon("calzada", c, p, (0, 0, 1), p[:, :2] - np.array(c[1]), [(0, 1, 2), (0, 2, 3)], 1, pintura, 200)


BLANCO, AMARILLO, ROJO, NEGRO = 1, 2, 3, 4
# pasos de peatones: calle y con que calles se cruza
PASOS_V = (("seda", ("teatro", "estacion", "olmo", "relojeros", "mercado")), ("fuente", ("teatro", "olmo", "relojeros", "mercado", "levante")))
PASOS_H = (("olmo", ("avenida", "seda", "fuente")), ("relojeros", ("avenida", "seda", "fuente")), ("mercado", ("seda", "fuente")), ("teatro", ("seda", "fuente")))


def pintura(M, C):
    P = C["P"]
    L = P["L"]
    cual = lambda s: int(round(np.interp(s % L, P["s"], P["cual"])))  # noqa: E731
    e = lambda s, l: float(np.interp(s % L, P["s"], P["edgeR"] if l > 0 else P["edgeL"]))  # noqa: E731
    # lineas de carril: tres carriles en la avenida, dos en las demas
    cruce = [(a - 6.5, b + 6.5) for a, b in (T.lado(c) for c in ("relojeros", "olmo", "estacion"))]
    cebras = [(-5.3, y0, 5.3, y0 + 4.) for a, b in (T.lado(c) for c in ("relojeros", "olmo", "estacion")) for y0 in (a - 5.6, b + 1.6)]
    cebras += [(T.CALLES[q]["p"] - T.CALLES[q]["hw"], y0, T.CALLES[q]["p"] + T.CALLES[q]["hw"], y0 + 3.6) for q, z in PASOS_V for c in z for y0 in (T.lado(c)[0] - 5., T.lado(c)[1] + 1.4)]
    cebras += [(x0, T.CALLES[q]["p"] - T.CALLES[q]["hw"], x0 + 3.6, T.CALLES[q]["p"] + T.CALLES[q]["hw"]) for q, z in PASOS_H for c in z for x0 in (([T.lado(c)[0] - 5.] if c != "avenida" else []) + [T.lado(c)[1] + 1.4])]
    paseo = [float(P["s"][P["cual"] == 5][0]) + q for q in (95, 250, 410)]

    def libre(s, largo):
        for q in np.linspace(s, s + largo, 5):
            x, y = np.interp(q, P["s"], P["x"]), np.interp(q, P["s"], P["y"])
            if any(x0 - .7 < x < x1 + .7 and y0 - .7 < y < y1 + .7 for x0, y0, x1, y1 in cebras) or any(q0 - .7 < q < q0 + 4.9 for q0 in paseo):
                return False
        return True
    s = 0.
    while s < L - 8:
        x, y = np.interp(s, P["s"], P["x"]), np.interp(s, P["s"], P["y"])
        curva = np.abs(np.interp(np.linspace(s - 4, s + 8, 13) % L, P["s"], P["k"])).max() > 1 / 90
        if cual(s) == 0 and not curva and not any(a < y < b for a, b in cruce) and s > 8 and s < L - 28:
            for d in (-1.85, 1.85):
                if libre(s, 3.5):
                    cinta(M, C, s, s + 3.5, d - .06, d + .06, BLANCO)
        elif cual(s) not in (0, 4) and not curva and libre(s, 2.5):
            cinta(M, C, s, s + 2.5, -.05, .05, BLANCO)
        s += 9. if cual(s) == 0 else 7.
    # linea continua junto al bordillo, salvo en cruces abiertos y pianos
    for l in (-1., 1.):
        ab = C["abierto"][l]
        s = 0.
        while s < L - 1:
            if not ab[int(s) % len(ab)] and abs(np.interp(s, P["s"], P["k"])) < 1 / 90:
                ss = np.linspace(s, s + 4, 5)
                dd = np.array([e(q, l) for q in ss])
                cinta(M, C, s, s + 4, l * (dd - .42), l * (dd - .32), BLANCO)
            s += 4.
    # pasos de peatones, con su linea de parada, a los dos lados de cada cruce de la avenida
    for a, b in (T.lado(c) for c in ("relojeros", "olmo", "estacion")):
        for y0 in (a - 5.6, b + 1.6):
            for x in np.arange(-5.05, 5.1, 1.0):
                rect(M, x - .25, y0, x + .25, y0 + 4., BLANCO, .004)
            for x in np.arange(-21.05, -10.9, 1.0):
                rect(M, x - .25, y0, x + .25, y0 + 4., BLANCO)
        rect(M, -5.2, a - 7.4, 5.2, a - 7.0, BLANCO, .004)
    for q, z in PASOS_V:
        for c in z:
            x, y = T.CALLES[q], T.lado(c)
            for y0 in (y[0] - 5., y[1] + 1.4):
                for u in np.arange(-x["hw"] + .5, x["hw"], 1.0):
                    rect(M, x["p"] + u - .25, y0, x["p"] + u + .25, y0 + 3.6, BLANCO)
    for q, z in PASOS_H:
        for c in z:
            y, x = T.CALLES[q], T.lado(c)
            for x0 in (([x[0] - 5.] if c != "avenida" else []) + [x[1] + 1.4]):
                for u in np.arange(-y["hw"] + .5, y["hw"], 1.0):
                    rect(M, x0, y["p"] + u - .25, x0 + 3.6, y["p"] + u + .25, BLANCO)
    # paseo maritimo: tres pasos de peatones anchos
    sp = P["s"][P["cual"] == 5]
    for s0 in (sp[0] + 95, sp[0] + 250, sp[0] + 410):
        for d in np.arange(-4., 4.1, 1.0):
            cinta(M, C, s0, s0 + 4.2, d - .25, d + .25, BLANCO)
    # salida: ajedrez de dos filas y casillas de la parrilla
    for i in range(22):
        for f in range(3):
            cinta(M, C, L - .75 + f * .5, L - .25 + f * .5, -5.5 + i * .5, -5. + i * .5, BLANCO if (i + f) % 2 else NEGRO, .004)
    for k in range(4):
        d = -2.6 if k % 2 else 2.6
        s0 = L - 6. - k * 8.
        cinta(M, C, s0, s0 + .14, d - 1.25, d + 1.25, BLANCO)
        for q in (-1.25, 1.11):
            cinta(M, C, s0 - 1.2, s0, d + q, d + q + .14, BLANCO)


def pianos(C):
    """Anchura del piano a cada lado: en el interior de cada esquina y a la salida por fuera."""
    P = C["P"]
    n = len(P["s"])
    out = {1.: np.zeros(n), -1.: np.zeros(n)}
    s = P["s"]
    for a, b, l in S.esquinas_interiores(P):
        for lado, s0, s1 in ((l, a - 3, b + 3), (-l, b - 6, b + 16)):
            q = np.mod(s - s0 + P["L"] / 2, P["L"]) - P["L"] / 2
            w = np.clip(np.minimum(q / 2.5, (s1 - s0 - q) / 2.5), 0, 1) * .95
            out[lado] = np.maximum(out[lado], w)
    # la isla de la glorieta
    q = np.mod(s - 946 + P["L"] / 2, P["L"]) - P["L"] / 2
    out[-1.] = np.maximum(out[-1.], np.clip(np.minimum((q + 17) / 2.5, (17 - q) / 2.5), 0, 1) * .95)
    return out


def malla_pianos(M, C, w):
    P = C["P"]
    for l, a in w.items():
        i = np.flatnonzero(a > .02)
        for r in np.split(i, np.flatnonzero(np.diff(i) > 1) + 1):
            if len(r) < 4:
                continue
            for k in range(0, len(r) - 1, 80):
                q = r[max(0, k):k + 81]
                x, y, h, e = P["x"][q], P["y"][q], P["h"][q], P["edgeR" if l > 0 else "edgeL"][q]
                u = np.array([0., .18, .4, .7, 1.])
                d = l * (e[:, None] - a[q][:, None] * (1 - u))
                t = np.clip(u / .35, 0, 1)
                z = .035 * (t * t * (3 - 2 * t)) * np.clip(a[q][:, None] / .3, 0, 1) + .007
                pos = np.stack([x[:, None] + np.cos(h)[:, None] * d, y[:, None] - np.sin(h)[:, None] * d, np.broadcast_to(z, d.shape)], -1)
                s = P["s"][q]
                uv = np.stack([np.broadcast_to(u * .95, d.shape), np.broadcast_to((s - s[0])[:, None], d.shape)], -1)
                tr = rejilla(len(q), 5)
                M.pon("acera", ("k%d" % (s[0] // 40), (0., float(s[0]))) if False else ("k%s%d" % (l, q[0]), (0., float(s[0]))), pos, (0, 0, 1), uv, tr if l > 0 else tr[:, ::-1], PIANO)


def aceras(M, C):
    P = C["P"]
    for k, p in enumerate(C["plataformas"]):
        if p["tipo"] == "jardin":
            # tierra firme entre la calle del paseo y las manzanas
            b = p["borde"]
            x0 = 535.4
            pol = [tuple(v) for v in b if v[0] > x0 - .05]
            if len(pol) < 3:
                continue
            pol = pol + [(x0, pol[-1][1]), (x0, pol[0][1])]
            pts = np.array(pol)
            tipo = 3
        else:
            pts = p["pts"]
            tipo = {"acera": 0, "isleta": 1, "glorieta": 1, "paseo": 2}[p["tipo"]]
        pts = np.asarray(pts, float)
        ar = np.sum(pts[:, 0] * np.roll(pts[:, 1], -1) - np.roll(pts[:, 0], -1) * pts[:, 1])
        if ar < 0:
            pts = pts[::-1]
        d = np.linalg.norm(pts - np.roll(pts, 1, 0), axis=1)
        pts = pts[d > 1e-3]
        c = pts.mean(0)
        og = (math.floor(c[0]), math.floor(c[1]))
        ce = ("a%d" % k, og)
        n = len(pts)
        if p["tipo"] == "paseo":
            m = n // 2
            tr = np.concatenate([np.array([(i, i + 1, n - 2 - i), (i, n - 2 - i, n - 1 - i)]) for i in range(m - 1)])
        else:
            tr = orejas(pts)
        a, b, q = pts[tr[:, 0]], pts[tr[:, 1]], pts[tr[:, 2]]
        s = (b[:, 0] - a[:, 0]) * (q[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (q[:, 0] - a[:, 0])
        tr[s < 0] = tr[s < 0][:, ::-1]
        M.pon("acera", ce, np.c_[pts, np.full(n, CURB)], (0, 0, 1), pts - np.array(og), tr, ACERA, tipo)
        # bordillo de granito: cara de arriba de 16 cm, canto y cara de fuera
        ant, sig = np.roll(pts, 1, 0), np.roll(pts, -1, 0)
        t = sig - ant
        t /= np.linalg.norm(t, axis=1)[:, None]
        fuera = np.stack([t[:, 1], -t[:, 0]], 1)
        s = np.r_[0, np.cumsum(np.linalg.norm(sig - pts, axis=1))]
        P2, F2 = np.vstack([pts, pts[:1]]), np.vstack([fuera, fuera[:1]])
        perfil = [(-.17, CURB + .003, (0, 1)), (-.012, CURB + .003, (0, 1)), (-.012, CURB + .003, (.7, .7)), (0., CURB - .010, (.7, .7)), (0., CURB - .010, (1, 0)), (0., -.03, (1, 0))]
        ac = 0.
        pos, nr, uv = [], [], []
        for i, (o, z, (nx, nz)) in enumerate(perfil):
            if i:
                ac += math.hypot(o - perfil[i - 1][0], z - perfil[i - 1][1])
            pos.append(np.c_[P2 + F2 * o, np.full(len(P2), z)])
            nr.append(np.c_[F2 * nx, np.full(len(P2), nz)])
            uv.append(np.c_[s, np.full(len(P2), ac)])
        m = len(P2)
        tr = []
        for i in (0, 2, 4):
            j = np.arange(m - 1)
            tr += [np.stack([i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1], 1), np.stack([i * m + j, (i + 1) * m + j + 1, i * m + j + 1], 1)]
        M.pon("acera", ("b%d" % k, og), np.concatenate(pos), np.concatenate(nr), np.concatenate(uv), np.concatenate(tr), BORDILLO)


# ---------------------------------------------------------------- edificios
def reparte(C):
    """Sitio de cada fachada en el mapa de luz: estantes. Texel de 0,5 m cerca del circuito, 1,5 m lejos."""
    P = C["P"]
    li = np.stack([P["x"], P["y"]], 1)[::16]
    F = C["fachadas"]
    for f in F:
        c = (f["p0"] + f["p1"]) / 2
        f["cerca"] = float(np.min(np.hypot(li[:, 0] - c[0], li[:, 1] - c[1])))
        f["texel"] = .5 if f["cerca"] < 70 else 1.5
        # se ve desde el circuito: hay calle delante de su plano, no detras
        q = li - c
        r = np.hypot(q[:, 0], q[:, 1])
        f["a_la_vista"] = bool(((r < 85) & (q @ -f["dentro"] > .16 * r)).any())
        f["tw"], f["th"] = int(math.ceil(f["an"] / f["texel"])) + 2, int(math.ceil(f["alto"] / f["texel"])) + 2
    W = 2048
    x = y = alto = 0
    for f in sorted(F, key=lambda q: -q["th"]):
        if x + f["tw"] > W:
            x, y, alto = 0, y + alto, 0
        f["tx"], f["ty"] = x, y
        x += f["tw"]
        alto = max(alto, f["th"])
    H = 4 * math.ceil((y + alto) / 4)
    C["atlas"] = (W, H)
    return W, H


def edificios(M, C):
    W, H = reparte(C)
    tabla = []
    for i, f in enumerate(C["fachadas"]):
        p0, p1, den, an, al = f["p0"], f["p1"], f["dentro"], f["an"], f["alto"]
        ce = celda_de(*((p0 + p1) / 2), "f")
        ce = (ce[0], (0., 0.))
        n = (-den[0], -den[1], 0.)
        u = lambda v: ((f["tx"] + 1 + v[0] / f["texel"]) / W, (f["ty"] + 1 + v[1] / f["texel"]) / H)  # noqa: E731
        a3, b3 = np.r_[p0, 0.], np.r_[p1, 0.]
        z = np.array([0, 0, 1.])
        uv = [(0, 0), (an, 0), (an, al), (0, al)]
        base = CURB - .02
        M.quad("fachada", ce, [a3 + z * base, b3 + z * base, b3 + z * al, a3 + z * al], uv, n, mat=FACHADA, a=i % 256, b=i // 256, lm=[u(q) for q in uv])
        fo = f["fondo"]
        d3 = np.r_[den, 0.]
        gris = u((an * .5, al * .7))
        tejado = al - .9
        M.quad("fachada", ce, [b3 + z * base, b3 + d3 * fo + z * base, b3 + d3 * fo + z * al, b3 + z * al], [(0, 0), (fo, 0), (fo, al), (0, al)], np.cross(d3, z), mat=MEDIANERA, a=i % 256, b=i // 256, lm=[gris] * 4)
        M.quad("fachada", ce, [a3 + d3 * fo + z * base, a3 + z * base, a3 + z * al, a3 + d3 * fo + z * al], [(0, 0), (fo, 0), (fo, al), (0, al)], -np.cross(d3, z), mat=MEDIANERA, a=i % 256, b=i // 256, lm=[gris] * 4)
        M.quad("fachada", ce, [b3 + d3 * fo + z * base, a3 + d3 * fo + z * base, a3 + d3 * fo + z * al, b3 + d3 * fo + z * al], [(0, 0), (an, 0), (an, al), (0, al)], d3, mat=MEDIANERA, a=i % 256, b=i // 256, lm=[gris] * 4)
        M.quad("fachada", ce, [a3 + z * tejado, b3 + z * tejado, b3 + d3 * fo + z * tejado, a3 + d3 * fo + z * tejado], [(0, 0), (an, 0), (an, fo), (0, fo)], z, mat=AZOTEA, a=i % 256, b=i // 256, lm=[gris] * 4)
        # cornisa y linea de impostas: cajas que sobresalen
        t = np.r_[(p1 - p0) / an, 0.]
        N = np.array(n)
        if f["estilo"] in (0, 5, 1, 3, 4):
            for (h0, h1, sale) in (((al - .55, al, .38),) if f["estilo"] in (0, 5) else ((al - .3, al, .12),)) + (((f["bajo"] - .22, f["bajo"] + .1, .14),) if f["cerca"] < 160 else ()):
                c = (a3 + b3) / 2 + z * (h0 + h1) / 2 + N * sale / 2
                lm = u((an / 2, (h0 + h1) / 2))
                M.caja("fachada", ce, c, t * an / 2, N * sale / 2, z * (h1 - h0) / 2, mat=CORNISA, a=i % 256, b=i // 256, lm=[lm] * 4)
        tabla.append((an, al, f["bajo"], f["planta"], an / f["vanos"], f["pisos"], f["estilo"], f["semilla"], 1. if f["chaflan"] else 0., f["cerca"], *S.ESTILOS[f["estilo"]][2:5], *S.comercio(f)[:2], f["tiendas"]))
    return np.array(tabla, np.float32)


# ---------------------------------------------------------------- objetos
HIERRO, ACERO, HORMIGON, ROJO_P, BLANCO_P, VERDE_P = 0, 1, 2, 3, 4, 5
CALIDA, NEUTRA, FRIA, ROJA, VERDE, AMBAR = 0, 1, 2, 3, 4, 5


def farolas(M, C):
    luces = []
    for f in C["farolas"]:
        x, y, z, al = f["x"], f["y"], f["z"], f["alto"]
        ce = (celda_de(x, y, "o", 40.)[0], (0., 0.), 170.)
        lu = (celda_de(x, y, "l")[0], (0., 0.))
        g = .085 if al > 6 else .05
        M.sombra(x, y, z, g, g, fuerza=.75, borde=.32)
        M.tubo("objeto", ce, (x, y, z), (x, y, z + .9), g * 1.5, g * 1.35, 10, mat=HIERRO)
        M.tubo("objeto", ce, (x, y, z + .9), (x, y, z + al), g, g * .62, 8, mat=HIERRO)
        for bx, by, lar in f["brazos"]:
            if lar > .8:
                p = np.array([x, y, z + al])
                q = p + np.array([bx * lar, by * lar, .32])
                M.tubo("objeto", ce, p - (0, 0, .1), q, .04, .035, 6, mat=HIERRO)
                e = np.array([bx, by, 0.])
                v = np.array([-by, bx, 0.])
                c = q + e * .28
                M.caja("objeto", ce, c + (0, 0, .03), e * .36, v * .13, np.array([0, 0, .045]), mat=HIERRO)
                # cristal luminoso debajo
                M.quad("luz", lu, [c - e * .30 - v * .10 + (0, 0, -.018), c - e * .30 + v * .10 + (0, 0, -.018), c + e * .30 + v * .10 + (0, 0, -.018), c + e * .30 - v * .10 + (0, 0, -.018)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 0, -1), mat=CALIDA, a=230)
                luces.append((*c, 0, 1., .74, .46, 46. if al > 9 else 34.))
            elif lar > .1:                                         # globos del paseo
                c = np.array([x + bx * lar, y + by * lar, z + al])
                M.tubo("objeto", ce, (x, y, z + al - .35), c - (0, 0, .2), .025, .025, 6, mat=HIERRO)
                esfera(M, "luz", lu, c, .21, mat=NEUTRA, a=95)
                luces.append((*c, 1, 1., .82, .6, 8.))
            else:                                                  # farol de acera
                c = np.array([x, y, z + al + .22])
                M.tubo("luz", lu, c - (0, 0, .2), c + (0, 0, .2), .10, .15, 8, mat=CALIDA, a=120)
                M.tubo("objeto", ce, c + (0, 0, .2), c + (0, 0, .36), .2, .03, 8, mat=HIERRO)
                luces.append((*c, 2, 1., .76, .5, 9.))
    return np.array(luces, np.float32)


def esfera(M, clase, ce, c, r, n=8, **k):
    t = np.linspace(0, math.pi, n + 1)
    a = np.linspace(0, 2 * math.pi, 2 * n + 1)
    A, B = np.meshgrid(t, a, indexing="ij")
    nn = np.stack([np.sin(A) * np.cos(B), np.sin(A) * np.sin(B), np.cos(A)], -1).reshape(-1, 3)
    tr = rejilla(n + 1, 2 * n + 1)
    M.pon(clase, ce, np.asarray(c) + nn * r, nn, np.stack([B, A], -1).reshape(-1, 2), tr[:, ::-1], **k)


def vallas(M, C):
    """Barrera de plastico de 2 m, roja y blanca, con su perfil ancho por abajo."""
    for v in C["vallas"]:
        a, b, l = v["p0"], v["p1"], v["lado"]
        d = b - a
        w = np.linalg.norm(d)
        t = d / w
        n = np.array([t[1], -t[0]]) * l                            # hacia fuera de la calzada
        c0, c1 = a + t * .02, b - t * .02
        ce = (celda_de(*a, "v", 40.)[0], (0., 0.), 260.)
        perfil = [(0., 0.), (.0, .28), (.13, .42), (.17, 1.0), (.33, 1.0), (.37, .42), (.50, .28), (.50, 0.)]
        col = ROJO_P if v["i"] % 2 else BLANCO_P
        q = (a + b) / 2 + n * .25
        M.sombra(q[0], q[1], 0., w / 2, .25, t=t, fuerza=.8, borde=.35)
        P0 = [np.r_[c0 + n * o, z] for o, z in perfil]
        P1 = [np.r_[c1 + n * o, z] for o, z in perfil]
        largo = 0.
        for i in range(len(perfil) - 1):
            h = math.hypot(perfil[i + 1][0] - perfil[i][0], perfil[i + 1][1] - perfil[i][1])
            q = [P0[i], P1[i], P1[i + 1], P0[i + 1]]
            uv = [(0, largo), (w, largo), (w, largo + h), (0, largo + h)]
            if l < 0:
                q, uv = [q[1], q[0], q[3], q[2]], [uv[1], uv[0], uv[3], uv[2]]
            M.quad("objeto", ce, q, uv, mat=col, a=1)
            largo += h
        for pp, s in ((P0, -1), (P1, 1)):
            q = np.array(pp)
            tr = orejas(np.stack([np.array([o for o, _ in perfil]) * (1 if s * l > 0 else -1), [z for _, z in perfil]], 1)[::1 if s * l < 0 else -1])
            q = q[::1 if s * l < 0 else -1]
            if len(tr):
                M.pon("objeto", ce, q, np.r_[t * s, 0.], np.zeros((len(q), 2)), tr, mat=col, a=1)


def portico(M, C):
    """Portico de salida sobre la avenida: dos pilares de celosia, viga y cinco semaforos rojos."""
    P = C["P"]
    y = float(P["y"][0])
    ce, lu = ("portico", (0., 0.)), ("porticoluz", (0., 0.))
    for x in (-6.4, 6.4):
        M.sombra(x, y, CURB, .25, .25, fuerza=.7, borde=.35)
        for dx in (-.22, .22):
            for dy in (-.22, .22):
                M.tubo("objeto", ce, (x + dx, y + dy, CURB), (x + dx, y + dy, 6.9), .035, .035, 6, mat=ACERO)
        for k in range(14):
            z = CURB + .2 + k * .48
            s = 1 if k % 2 else -1
            for (ax, ay, bx, by) in ((-s, -1, s, -1), (-s, 1, s, 1), (-1, -s, -1, s), (1, -s, 1, s)):
                M.tubo("objeto", ce, (x + ax * .22, y + ay * .22, z), (x + bx * .22, y + by * .22, z + .48), .016, .016, 5, mat=ACERO)
    for dz in (6.1, 6.9):
        for dy in (-.22, .22):
            M.tubo("objeto", ce, (-6.6, y + dy, dz), (6.6, y + dy, dz), .035, .035, 6, mat=ACERO)
    M.caja("objeto", ce, (0, y - .06, 6.5), np.array([5.6, 0, 0]), np.array([0, .13, 0]), np.array([0, 0, .52]), mat=HIERRO)
    M.quad("luz", lu, [(-5.5, y - .2, 6.03), (5.5, y - .2, 6.03), (5.5, y - .2, 6.97), (-5.5, y - .2, 6.97)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, -1, 0), mat=7, a=0)
    M.caja("objeto", ce, (0, y - .1, 5.62), np.array([1.75, 0, 0]), np.array([0, .12, 0]), np.array([0, 0, .27]), mat=HIERRO)
    # por detras: el mismo rotulo para quien llega a la meta, y una franja de cuadros
    M.quad("luz", lu, [(5.5, y + .2, 6.03), (-5.5, y + .2, 6.03), (-5.5, y + .2, 6.97), (5.5, y + .2, 6.97)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 1, 0), mat=7, a=0)
    for i in range(14):
        for j in range(2):
            x, z = 1.75 - i * .25, 5.37 + j * .25
            M.quad("objeto", ce, [(x, y + .025, z), (x - .25, y + .025, z), (x - .25, y + .025, z + .25), (x, y + .025, z + .25)], [(0, 0), (.25, 0), (.25, .25), (0, .25)], (0, 1, 0), mat=11, a=1 if (i + j) % 2 else 0)
    for i in range(5):
        c = np.array([-1.3 + i * .65, y - .235, 5.62])
        t = np.linspace(0, 2 * math.pi, 17)[:-1]
        q = c + np.stack([np.cos(t) * .2, np.zeros(16), np.sin(t) * .2], 1)
        M.pon("luz", lu, np.vstack([c, q]), (0, -1, 0), np.zeros((17, 2)), [(0, k + 1, (k + 1) % 16 + 1) for k in range(16)], mat=8, a=i)


def agua(M, C):
    pas = [p for p in C["plataformas"] if p["tipo"] == "paseo"][0]
    b = pas["agua"]
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(b, axis=0), axis=1))]
    ce = ("pretil", (0., 0.))
    n = len(b)
    # muro del muelle y pretil bajo
    t = np.gradient(b, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    f = np.stack([-t[:, 1], t[:, 0]], 1)                           # hacia el agua
    for o0, z0, o1, z1, nn in ((.0, CURB, .0, 1.05, -1), (.0, 1.05, .32, 1.05, 0), (.32, 1.05, .32, -3., 1)):
        pos = np.concatenate([np.c_[b + f * o0, np.full(n, z0)], np.c_[b + f * o1, np.full(n, z1)]])
        nr = np.tile(np.c_[f * nn, np.full(n, 0. if nn else 1.)], (2, 1))
        uv = np.concatenate([np.c_[s, np.full(n, z0 + o0)], np.c_[s, np.full(n, z1 + o1)]])
        j = np.arange(n - 1)
        tr = np.concatenate([np.stack([j, j + 1, n + j + 1], 1), np.stack([j, n + j + 1, n + j], 1)])
        a, q, c = pos[tr[0, 0]], pos[tr[0, 1]], pos[tr[0, 2]]
        if np.dot(np.cross(q - a, c - a), nr[0]) < 0:
            tr = tr[:, ::-1]
        M.pon("objeto", ce, pos, nr, uv, tr, mat=HORMIGON)
    z = S.AGUA_Z
    for (x0, y0, x1, y1) in ((540., -1400., 700., 1700.), (700., -1400., 2600., 1700.)):
        m, k = 9, 17
        X, Y = np.meshgrid(np.linspace(x0, x1, m), np.linspace(y0, y1, k), indexing="ij")
        M.pon("agua", ("agua%d" % x0, (0., 0.)), np.stack([X, Y, np.full_like(X, z)], -1), (0, 0, 1), np.stack([X, Y], -1), rejilla(m, k)[:, ::-1])


# ---------------------------------------------------------------- circuito para la fisica
def circuito(C, w, ruta):
    P = C["P"]
    L, n = P["L"], len(P["s"])
    solidos = np.array(C["postes"], np.float32)
    muros = np.array(C["muros"], np.float32)
    paso = 4.
    x0, y0, W, H = -120., -260., 200, 220
    X, Y = np.meshgrid(x0 + np.arange(W) * paso, y0 + np.arange(H) * paso)
    li = np.stack([P["x"], P["y"]], 1)[:-1:4]
    d = [np.argmin((li[:, 0] - a) ** 2 + (li[:, 1] - b) ** 2) for a, b in zip(X.ravel(), Y.ravel())]
    sm = (np.array(d) * 4 * P["ds"] / .05).round().astype(np.uint16).reshape(H, W)
    f = lambda a: np.asarray(a, np.float32)  # noqa: E731
    trz = np.zeros(n)
    meta = dict(length=float(L), ds=float(P["ds"]), n=n, closed=True, start=0., grid=float(L - 8.), curb=CURB, curbW=.12, water=.35, surf=None, sdmap=dict(x0=x0, y0=y0, step=paso, w=W, h=H, sUnit=.05),
                podio=C.get("podio"), solidInfo=[dict(name="farola", kind="fixed", mass=0), dict(name="arbol", kind="fixed", mass=0), dict(name="mueble", kind="fixed", mass=0)], wallInfo=["muro", "valla", "fachada", "coche"], streets=P["tramos"])
    pack.write_pack(ruta, meta, dict(x=f(P["x"]), y=f(P["y"]), head=f(P["h"]), k=f(P["k"]), edgeL=f(P["edgeL"]), edgeR=f(P["edgeR"]), pianoL=f(w[-1.]), pianoR=f(w[1.]), line_d=f(trz), line_v=f(trz + 14), smap=sm, solids=solidos, walls=muros))


def main(sal):
    C = S.ciudad()
    M = Malla()
    w = pianos(C)
    calzada(M, C)
    pintura(M, C)
    malla_pianos(M, C, w)
    aceras(M, C)
    tabla = edificios(M, C)
    luces = farolas(M, C)
    vallas(M, C)
    portico(M, C)
    calle.todo(M, C)
    for q in C["arboles"]:
        M.sombra(q["x"], q["y"], q["z"], .14, .14, fuerza=.8, borde=.45)
    agua(M, C)
    vb, ib, draws, celdas = M.empaqueta()
    os.makedirs(sal, exist_ok=True)
    pack.write_pack(os.path.join(sal, "ciudad.pack"), dict(draws=draws, atlas=list(C["atlas"])), dict(vb=vb, ib=ib, celdas=celdas, fachadas=tabla, luces=luces, aparcados=C["aparcados"], publico=C["publico"], sillas=C["sillas"]))
    circuito(C, w, os.path.join(sal, "circuito.pack"))
    print("vertices %d, triangulos %d, trozos %d, atlas %s, luces %d" % (len(vb), len(ib) // 3, len(draws), C["atlas"], len(luces)))
    for c in CLASES:
        print("  %-9s %8d" % (c, sum(d["count"] for d in draws if d["clase"] == c) // 3))
    return C, M


if __name__ == "__main__":
    main(sys.argv[1])
