# -*- coding: utf-8 -*-
"""Por donde anda la gente y donde se para. Lo llama gente.py (paso `calle`); lee los sitios ocupados de la ciudad y escribe OBRA/caminos.npz.
Un camino es una vuelta cerrada a una manzana por su acera (o la ida y vuelta del paseo), con puntos cada PASO metros: quien anda por el no tiene que dar la vuelta ni pisar la calzada.
Cada manzana tiene dos: uno pegado a las casas y otro mas afuera, en sentido contrario. A cada metro se elige a que distancia de la fachada se pasa, para no tocar mesas, farolas, arboles, bancos, vallas ni gente parada.
"""
import math
import os
import pickle
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
import numpy as np  # noqa: E402

AQUI = os.path.dirname(os.path.abspath(__file__))
PASO = .5                      # metros entre puntos de un camino
CUERPO = .30                   # lo que ocupa una persona a cada lado
BORDILLO = .50                 # lo mas cerca que se anda del bordillo


def ciudad(obra):
    """El diccionario C de malla.py. Se guarda: tarda dos minutos."""
    g = os.path.join(obra, "calle", "C.pkl")
    de = [os.path.join(AQUI, q + ".py") for q in ("malla", "calle", "trastos", "solares", "trazado")]
    if not os.path.exists(g) or os.path.getmtime(g) < max(map(os.path.getmtime, de)) and "--vieja" not in sys.argv:
        sys.path[:0] = [AQUI, os.path.join(AQUI, "..", "lib")]
        import malla
        C, _ = malla.main(os.path.join(obra, "calle"))
        pickle.dump({k: v for k, v in C.items() if k != "edificios"}, open(g, "wb"))
    return pickle.load(open(g, "rb"))


def cadena(C, m):
    """Las fachadas de una manzana, seguidas."""
    F = [f for f in C["fachadas"] if m["x0"] - 1 < (f["p0"][0] + f["p1"][0]) / 2 < m["x1"] + 1 and m["y0"] - 1 < (f["p0"][1] + f["p1"][1]) / 2 < m["y1"] + 1]
    A = np.array([f["p0"] for f in F])
    q = [0]
    while True:
        d = np.linalg.norm(A - F[q[-1]]["p1"], axis=1)
        d[q[1:]] = 9e9
        k = int(d.argmin())
        if k == 0 or d[k] > 1:
            return [F[i] for i in q]
        q.append(k)


def a_segmentos(p, a, b):
    """Distancia de cada punto (n, 2) al segmento mas cercano."""
    m = np.full(len(p), 1e9)
    for u, v in zip(a, b):
        e = v - u
        t = np.clip(((p - u) @ e) / max(e @ e, 1e-12), 0, 1)
        m = np.minimum(m, np.hypot(*(p - u - t[:, None] * e).T))
    return m


def dentro(p, w):
    """Que puntos caen dentro del poligono w."""
    r = np.zeros(len(p), bool)
    for a, b in zip(w, np.roll(w, -1, 0)):
        k = (a[1] > p[:, 1]) != (b[1] > p[:, 1])
        r[k] ^= p[k, 0] < (b[0] - a[0]) * (p[k, 1] - a[1]) / (b[1] - a[1]) + a[0]
    return r


def estorbos(C, extra):
    """Discos (x, y, radio) y segmentos de todo lo que hay en la acera."""
    D = [(w[0], w[1], w[2]) for w in C["postes"]] + [(f["x"], f["y"], .12) for f in C["farolas"]] + [(a["x"], a["y"], .42) for a in C["arboles"]]
    D += [(w[0], w[1], .30) for w in np.asarray(C["sillas"]).reshape(-1, 4)] + [(w[0], w[1], .34) for w in np.asarray(C["publico"]).reshape(-1, 8)] + list(extra)
    M = np.array([w[:4] for w in C["muros"] if w[5] != 2], float)
    return np.array(D, float), M


def holgura(p, D, M):
    """Metros libres alrededor de cada punto (n, 2), hasta 3."""
    from scipy.spatial import cKDTree
    m = np.full(len(p), 3.)
    lo, hi = p.min(0) - 3, p.max(0) + 3
    d = D[((D[:, :2] > lo) & (D[:, :2] < hi)).all(1)]
    if len(d):
        t = cKDTree(p)
        for x, y, r in d:
            k = t.query_ball_point((x, y), 3 + r)
            m[k] = np.minimum(m[k], np.hypot(p[k, 0] - x, p[k, 1] - y) - r)
    c = (M[:, :2] + M[:, 2:]) / 2
    for a in M[((c > lo) & (c < hi)).all(1)]:
        k = np.nonzero((p[:, 0] > min(a[0], a[2]) - 3) & (p[:, 0] < max(a[0], a[2]) + 3) & (p[:, 1] > min(a[1], a[3]) - 3) & (p[:, 1] < max(a[1], a[3]) + 3))[0]
        if len(k):
            m[k] = np.minimum(m[k], a_segmentos(p[k], [a[:2]], [a[2:]]))
    return m


def mejor(coste, salto=2, suave=1.1):
    """El camino mas barato por una tabla cerrada (a lo largo, de lado): de una columna a la siguiente se mueve `salto` filas como mucho."""
    n, m = coste.shape
    K = np.concatenate([coste] * 3)
    v, de = K[0].copy(), np.zeros((3 * n, m), np.int16)
    for i in range(1, 3 * n):
        w, q = np.full(m, 1e18), np.zeros(m, np.int16)
        for s in range(-salto, salto + 1):
            e = np.full(m, 1e18)
            if s >= 0:
                e[s:] = v[:m - s] + suave * s * s
            else:
                e[:s] = v[-s:] + suave * s * s
            k = e < w
            w[k], q[k] = e[k], s
        v, de[i] = w + K[i], q
    j = int(v.argmin())
    r = np.zeros(3 * n, int)
    for i in range(3 * n - 1, -1, -1):
        r[i] = j
        j -= de[i, j]
    return r[n:2 * n]


def ablanda(u, sigma):
    k = np.arange(-9, 10)
    w = np.exp(-.5 * (k / sigma) ** 2)
    return np.convolve(np.r_[u[-9:], u, u[:9]], w / w.sum(), "valid")


def cose(p, k):
    """Curva cerrada con puntos cada PASO metros justos; k = otra medida que la acompana."""
    c = np.vstack([p, p[:1]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
    n = int(round(s[-1] / PASO))
    q = np.arange(n) * s[-1] / n
    return np.stack([np.interp(q, s, c[:, 0]), np.interp(q, s, c[:, 1]), np.interp(q, s, np.r_[k, k[:1]])], 1), float(s[-1])


def elige(p_de, us, n, hol, pref, otro=None):
    """Una fila de la tabla por metro: a que distancia de la casa se va. p_de(u) = puntos. Devuelve distancias y holgura."""
    U = np.broadcast_to(us, hol.shape)
    c = np.where(hol < CUERPO, 4e3 * (1 + CUERPO - hol), 0) + 9 * np.maximum(0, .62 - hol) ** 2 + .10 * (U - pref) ** 2
    if otro is not None:
        g = np.abs(U - otro[:, None])
        c += np.where(g < .55, 60 * (.55 - g) + 8, 0) + 7 * np.maximum(0, .95 - g) ** 2
    j = mejor(c)
    return us[j]


def acaba(base, nor, u, D, M, ref, vale):
    """Suaviza lo elegido sin tocar nada, y cose la curva."""
    for sigma in (3., 2., 1.2, .7, .35):
        v = ablanda(u, sigma)
        h = holgura(base + nor * (v - ref)[:, None], D, M)
        if (h > CUERPO - .06)[vale].all():
            break
    return v, h


def manzana(C, m, D, M, dice):
    F = cadena(C, m)
    V = np.array([f["p0"] for f in F])
    ref = 1.6
    # la curva a 1,6 m de las casas: tramos rectos y un arco en cada esquina
    B, N = [], []
    for i, f in enumerate(F):
        a, b, n = np.asarray(f["p0"], float), np.asarray(f["p1"], float), -np.asarray(f["dentro"], float)
        q = max(1, int(round(np.linalg.norm(b - a) / .4)))
        t = (np.arange(q) + .5) / q
        B.append(a + (b - a) * t[:, None] + n * ref)
        N.append(np.repeat(n[None], q, 0))
        n2 = -np.asarray(F[(i + 1) % len(F)]["dentro"], float)
        g = math.atan2(n[0] * n2[1] - n[1] * n2[0], n @ n2)
        if abs(g) > .05:
            q = max(1, int(round(abs(g) * 6.5 / .4)))                         # fino: por fuera de la esquina los pasos son mas largos
            w = math.atan2(n[1], n[0]) + g * (np.arange(q) + .5) / q
            e = np.stack([np.cos(w), np.sin(w)], 1)
            B.append(b + e * ref)
            N.append(e)
    B, N = np.concatenate(B), np.concatenate(N)
    pol = min((np.asarray(p["pts"], float)[:, :2] for p in C["plataformas"] if p["tipo"] == "acera"), key=lambda w: np.linalg.norm((w.min(0) + w.max(0)) / 2 - (V.min(0) + V.max(0)) / 2) + abs(np.ptp(w[:, 0]) - np.ptp(V[:, 0])) * .1)
    us = np.arange(.42, 7.6, .08)
    p = (B[:, None] + N[:, None] * (us - ref)[None, :, None]).reshape(-1, 2)
    fuera = np.where(dentro(p, pol), a_segmentos(p, pol, np.roll(pol, -1, 0)), -1.)
    hol = np.minimum(holgura(p, D, M), fuera - BORDILLO + CUERPO).reshape(len(B), -1)
    ancho = ((fuera > .1).reshape(len(B), -1).sum(1) * .08 + .4)
    # donde esta el publico no se pasa: se llega, se da la vuelta y se vuelve por el otro carril
    from scipy.spatial import cKDTree
    lejos = np.where(fuera.reshape(len(B), -1) > 0, cKDTree(np.asarray(C["publico"], float).reshape(-1, 8)[:, :2]).query(p)[0].reshape(len(B), -1), 9.).min(1)
    corte = lejos < 1.2
    if not corte.any():                                                       # ni donde una tapia cierra la acera
        q = elige(None, us, len(B), hol, np.full((len(B), 1), .95))
        corte = holgura(B + N * (q - ref)[:, None], D, M) < .21
    if corte.any():
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(B, axis=0).T))]
        T = s[-1] + .4
        corte = np.array([(np.abs((s[corte] - x + T / 2) % T - T / 2) < 5).any() for x in s])
        k = int(np.nonzero(corte & ~np.roll(corte, -1))[0][0]) + 1
        B, N, hol, ancho, corte = (np.roll(w, -k, 0) for w in (B, N, hol, ancho, corte))
        assert (np.diff(corte.astype(int)) != 0).sum() == 1, "dos cortes en la misma manzana"
        hol[corte] = 3.
    vale = ~corte
    sale = []
    u1 = elige(None, us, len(B), hol, np.full((len(B), 1), .95))
    v1, h1 = acaba(B, N, u1, D, M, ref, vale)
    u2 = elige(None, us, len(B), hol, np.where(ancho > 5.5, 3.1, 2.25)[:, None], v1)
    v2, h2 = acaba(B, N, u2, D, M, ref, vale)
    g = np.abs(v1 - v2)
    if corte.any():
        B, N, v1, v2, h1, h2, g = (w[vale] for w in (B, N, v1, v2, h1, h2, g))
        r1, r2 = B + N * (v1 - ref)[:, None], B + N * (v2 - ref)[:, None]
        d = [np.array([-N[i, 1], N[i, 0]]) for i in (0, -1)]
        d = [q * np.sign(q @ (B[j] - B[i])) for q, i, j in ((d[0], 0, 3), (d[1], -4, -1))]
        sale.append(lazo(r1, r2, d, g, h1, h2))
        dice("manzana %.0f, %.0f: %.0f m de ida y vuelta, por el publico; holgura minima %.2f y %.2f; se cruzan a menos de 0,5 m en %.1f %%" % (m["x0"], m["y0"], sale[0][1], h1.min(), h2.min(), 100 * (g < .5).mean()))
        return sale
    for v, h, s in ((v1, h1, 1), (v2, h2, -1)):
        k = np.clip((np.minimum(h, np.maximum(g - .42, 0)) - .34) / .30, 0, 1)                      # cuanto se pueden separar dos que van juntos
        for _ in range(3):
            k = np.minimum(k, np.minimum(np.roll(k, 1), np.roll(k, -1)) + .12)                        # y se juntan poco a poco
        c = B + N * (v - ref)[:, None]
        if s < 0:
            c, k = c[::-1], k[::-1]
        sale.append(cose(c, ablanda(k, 2.5)))
    dice("manzana %.0f, %.0f: %.0f m, acera de %.1f a %.1f; holgura minima %.2f y %.2f; se cruzan a menos de 0,5 m en %.1f %%" % (m["x0"], m["y0"], sale[0][1], ancho.min(), ancho.max(), h1.min(), h2.min(), 100 * (g < .5).mean()))
    return sale


def lazo(r1, r2, d, g, h1, h2):
    """Ida por r1 y vuelta por r2, con media vuelta en cada punta. d = hacia donde se anda en r1 al empezar y al acabar; g = separacion."""
    def media(p, q, hacia):
        c, r = (p + q) / 2, np.linalg.norm(q - p) / 2
        w = np.linspace(0, math.pi, 9)[1:-1]
        return c + (p - c) * np.cos(w)[:, None] + hacia * r * np.sin(w)[:, None]
    c = np.concatenate([r1, media(r1[-1], r2[-1], d[1]), r2[::-1], media(r2[0], r1[0], -d[0])])
    k = [np.clip((np.minimum(h, np.maximum(g - .42, 0)) - .34) / .30, 0, 1) for h in (h1, h2)]
    k = np.concatenate([k[0], np.zeros(7), k[1][::-1], np.zeros(7)])
    for _ in range(3):
        k = np.minimum(k, np.minimum(np.roll(k, 1), np.roll(k, -1)) + .12)
    return cose(c, ablanda(k, 2.5))


def paseo(C, D, M, dice):
    """Ida por el lado del mar y vuelta mas adentro."""
    q = [p for p in C["plataformas"] if p["tipo"] == "paseo"][0]
    pts, mar = np.asarray(q["pts"], float)[:, :2], np.asarray(q["agua"], float)[:, :2]
    n = len(mar)
    otro = pts[:n] if np.hypot(*(pts[:n] - mar).T).mean() > .5 else pts[n:]
    if np.hypot(*(otro - mar).T).mean() > np.hypot(*(otro[::-1] - mar).T).mean():
        otro = otro[::-1]
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(mar, axis=0).T))]
    t = np.arange(16., s[-1] - 16., .4)
    a = np.stack([np.interp(t, s, mar[:, i]) for i in (0, 1)], 1)
    b = np.stack([np.interp(t, s, otro[:, i]) for i in (0, 1)], 1)
    d = np.gradient(a, axis=0)
    d /= np.hypot(*d.T)[:, None]
    e = np.stack([d[:, 1], -d[:, 0]], 1)
    e *= np.sign(((b - a) * e).sum(1))[:, None]
    W = np.abs(((b - a) * e).sum(1))
    us = np.arange(.5, W.max(), .08)
    p = (a[:, None] + e[:, None] * us[None, :, None]).reshape(-1, 2)
    hol = np.minimum(holgura(p, D, M).reshape(len(a), -1), (W[:, None] - us) - BORDILLO + CUERPO)
    ini = np.r_[np.zeros(6), np.ones(len(a) - 12), np.zeros(6)][:, None]

    def uno(pref, ot=None):
        U = np.broadcast_to(us, hol.shape)
        c = np.where(hol < CUERPO, 4e3 * (1 + CUERPO - hol), 0) * ini + 9 * np.maximum(0, .62 - hol) ** 2 + .10 * (U - pref) ** 2 + (1 - ini) * 50 * (U - pref) ** 2
        if ot is not None:
            g = np.abs(U - ot[:, None])
            c += np.where(g < .55, 60 * (.55 - g) + 8, 0) + 7 * np.maximum(0, .95 - g) ** 2
        return us[mejor(c)]
    v1 = uno(1.15)
    v2 = uno(2.75, v1)
    v1, v2 = (np.r_[v[:9], ablanda(v, 2.)[9:-9], v[-9:]] for v in (v1, v2))
    r1, r2 = a + e * v1[:, None], a + e * v2[:, None]
    h1, h2 = holgura(r1, D, M), holgura(r2, D, M)

    z = lazo(r1, r2, (d[0], d[-1]), np.abs(v1 - v2), h1, h2)
    dice("paseo: %.0f m, ancho %.1f a %.1f, holgura minima %.2f y %.2f" % (z[1], W.min(), W.max(), h1.min(), h2.min()))
    return z


def parados(C, D0, M, r):
    """Quien mira un escaparate, quien charla en la acera y quien espera en un cruce: x, y, z, rumbo (0 = +Y, horario), azar, que hace (1 escaparate, 2 cruce, 3 habla, 4 escucha), paraguas, talla."""
    import solares as S
    import trastos as T
    P = C["P"]
    li = np.stack([P["x"], P["y"]], 1)[::4]
    D, _ = estorbos(C, [])
    G = np.asarray(C["publico"], float).reshape(-1, 8)[:, :2]
    q = []
    caf = set(T.CAFES) | {T.FLORES, *T.LIBROS}

    def cabe(p, m=.55, otros=1.3):
        k = np.hypot(D[:, 0] - p[0], D[:, 1] - p[1]) - D[:, 2]
        return k.min() > m - .30 and np.hypot(*(G - p[:2]).T).min() > 5 and all(math.hypot(p[0] - w[0], p[1] - w[1]) > otros for w in q) and a_segmentos(np.array([p[:2]]), M[:, :2], M[:, 2:])[0] > .4

    def pon(p, rumbo, que, lluvia):
        q.append((p[0], p[1], .14, rumbo, r.random(), que, 1. if r.random() < lluvia else 0., r.uniform(.94, 1.05)))
    for f in C["fachadas"]:
        c = (np.asarray(f["p0"]) + f["p1"]) / 2
        if not f["a_la_vista"] or f["estilo"] == 5 or f["cerca"] > 34 or S.comercio(f)[0] <= 0:
            continue
        a, t, n = np.asarray(f["p0"], float), (np.asarray(f["p1"], float) - f["p0"]) / f["an"], -np.asarray(f["dentro"], float)
        loc = max(1, int(np.round(f["an"] / 6.4)))
        lw = f["an"] / loc
        for k in range(loc):
            h1 = T._azar(f["semilla"], k, 700)
            of = (f["tiendas"] + k * 5) % 23
            if (h1 > .80 and f["estilo"] != 2) or h1 < .12 or of in caf or r.random() > .17:
                continue
            x = (k + .5) * lw + r.uniform(-.9, .9)
            u = r.uniform(.85, 1.15)
            rum = math.atan2(-n[0], -n[1])
            if r.random() < .38:                                              # dos juntos
                for s in (-.34, .34):
                    p = a + t * (x + s) + n * u
                    if cabe(p, .5, .6):
                        v = -n - t * s * .8                                   # cada uno vuelto un poco hacia el otro
                        pon(p, math.atan2(v[0], v[1]) + r.normal(0, .08), 1, .15)
            else:
                p = a + t * x + n * u
                if cabe(p, .5):
                    pon(p, rum + r.normal(0, .25), 1, .35)
    # en los cruces, junto al bordillo y mirando a la calle que van a cruzar
    pol = [np.asarray(p["pts"], float)[:, :2] for p in C["plataformas"] if p["tipo"] == "acera"]
    for w in pol:
        lo, hi = w.min(0), w.max(0)
        for x in (lo[0], hi[0]):
            for y in (lo[1], hi[1]):
                sx, sy = np.sign((lo + hi)[0] / 2 - x), np.sign((lo + hi)[1] / 2 - y)
                if np.hypot(*(li - (x, y)).T).min() > 30:
                    continue
                for _ in range(int(r.choice([0, 1, 1, 2, 3]))):
                    if r.random() < .5:
                        p, rum = np.array([x + sx * r.uniform(4.0, 6.5), y + sy * r.uniform(.55, .8)]), math.pi if sy > 0 else 0.
                    else:
                        p, rum = np.array([x + sx * r.uniform(.55, .8), y + sy * r.uniform(4.0, 6.5)]), -math.pi / 2 if sx > 0 else math.pi / 2
                    if dentro(p[None], w)[0] and a_segmentos(p[None], w, np.roll(w, -1, 0))[0] > .45 and cabe(p, .5, .75):
                        pon(p, rum + r.normal(0, .2), 2, .45)
    # dos que se han encontrado y charlan: en la mitad de fuera de la acera
    F = [f for f in C["fachadas"] if f["a_la_vista"] and f["cerca"] < 26 and f["an"] > 5]
    for f in (F[i] for i in r.permutation(len(F))[:150]):
        a, t, n = np.asarray(f["p0"], float), (np.asarray(f["p1"], float) - f["p0"]) / f["an"], -np.asarray(f["dentro"], float)
        c = a + t * r.uniform(1, f["an"] - 1) + n * r.uniform(2.9, 3.1)
        g = r.uniform(0, 2 * math.pi)
        e = np.array([math.sin(g), math.cos(g)]) * .47
        if sum(w[5] == 3 for w in q) < 26 and cabe(c - e, .55, 2.5) and cabe(c + e, .55, 2.5) and any(dentro(c[None], w)[0] and a_segmentos(c[None], w, np.roll(w, -1, 0))[0] > .75 for w in pol):
            pon(c - e, g + r.normal(0, .1), 3, .2)
            pon(c + e, g + math.pi + r.normal(0, .1), 4, .2)
    return np.array(q, np.float32).reshape(-1, 8)


def en_la_pared(C):
    """Gente del publico que cae dentro de una casa o pegada a su pared: no se pinta."""
    G = np.asarray(C["publico"], float).reshape(-1, 8)[:, :2]
    mal = np.zeros(len(G), bool)
    for m in C["P"]["manzanas"]:
        if (G[:, 0].max() < m["x0"]) | (G[:, 0].min() > m["x1"]):
            continue
        V = np.array([f["p0"] for f in cadena(C, m)])
        mal |= dentro(G, V) | (a_segmentos(G, V, np.roll(V, -1, 0)) < .28)
    return np.nonzero(mal)[0]


def main(obra):
    sys.path[:0] = [AQUI, os.path.join(AQUI, "..", "lib")]
    C = ciudad(obra)
    r = np.random.default_rng(99)
    M = np.array([w[:4] for w in C["muros"] if w[5] != 2], float)
    Q = parados(C, None, M, r)
    D, M = estorbos(C, [(w[0], w[1], .30) for w in Q])
    P = C["P"]
    li = np.stack([P["x"], P["y"]], 1)[::4]
    J, L, de = [], [], [0]
    for m in P["manzanas"]:
        d = np.hypot(np.maximum(np.maximum(m["x0"] - li[:, 0], li[:, 0] - m["x1"]), 0), np.maximum(np.maximum(m["y0"] - li[:, 1], li[:, 1] - m["y1"]), 0)).min()
        if d < 26:
            for c, l in manzana(C, m, D, M, print):
                J.append(c)
                L.append(l)
    c, l = paseo(C, D, M, print)
    J.append(c)
    L.append(l)
    for c in J:
        de.append(de[-1] + len(c))
    from scipy.spatial import cKDTree
    J = np.concatenate(J)
    ve = cKDTree(li).query(J[:, :2])[0] < 62                                  # mas adentro de las calles nadie mira
    J = np.concatenate([J, ve[:, None]], 1)
    print("puntos que se ven desde el circuito: %.0f %%" % (100 * ve.mean()))
    np.savez_compressed(os.path.join(obra, "obra", "caminos.npz"), xyk=J.astype("f4"), de=np.array(de), largo=np.array(L), parados=Q, pared=en_la_pared(C))
    print("publico dentro de una pared:", en_la_pared(C).tolist())
    print("%d caminos, %.1f km; %d parados: %s" % (len(L), sum(L) / 1000, len(Q), np.bincount(Q[:, 5].astype(int)).tolist()))


if __name__ == "__main__":
    main(sys.argv[1])
