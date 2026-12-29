# -*- coding: utf-8 -*-
"""Lo que se le va colgando a una casa con los anos: bajantes, aires acondicionados, cables, toldos de balcon, macetas; y en la azotea chimeneas, casetones, depositos y antenas de television.
Y lo que las tiendas sacan a la acera: las mesas de los bares, las flores de la floristeria, los libros de la libreria, las macetas del hotel.
Lo llama calle.py. Lo de las casas es adorno: ni la luz calculada ni la fisica lo conocen. Lo de la acera si cuenta para los golpes."""
import math

import numpy as np

import solares as S
import trazado as T

HIERRO, ACERO, HORMIGON, LONA, MADERA, PALMA, PIEDRA, PINTADO, APARATO = 0, 1, 2, 6, 7, 8, 10, 11, 12
TRONCO = 9
Z = np.array([0, 0, 1.])


def modo_balcon(f):
    """El mismo sorteo que balcones() de calle.py: que balcon le toco a la casa."""
    r = np.random.default_rng(f["semilla"] + 31)
    est = f["estilo"]
    if est == 0:
        return r.choice(["uno", "uno", "corrido", "nada"]), 1
    if est == 1:
        m = r.choice(["uno", "nada", "obra"])
    elif est == 3:
        m = r.choice(["obra", "nada", "nada"])
    elif est == 4:
        m = "terraza"
    else:
        m = "nada"
    return m, (int(r.integers(1, 3)) if m == "obra" else 1)


def maceta(M, ce, p, r):
    al = r.uniform(.16, .26)
    M.tubo("objeto", ce, p, p + Z * al, .085, .12, 7, mat=PINTADO if r.random() < .3 else MADERA, a=1)
    ho, tono, k = p + Z * al, int(r.integers(0, 256)), r.uniform(.8, 1.4)
    for _ in range(int(r.integers(9, 16))):
        g, e = r.uniform(0, 2 * math.pi), r.uniform(.15, 1.25)
        d = np.array([math.cos(g) * math.cos(e), math.sin(g) * math.cos(e), math.sin(e)])
        s = np.array([-math.sin(g), math.cos(g), 0.]) * .035 * k
        q = ho + d * r.uniform(.02, .06)
        w = q + d * r.uniform(.14, .30) * k - Z * .03
        nn = np.cross(s, d)
        M.quad("reja", ce, [q - s * .4, q + s * .4, w + s, w - s], [(.05, 0), (.05, 1), (.2, 1), (.2, 0)], nn / np.linalg.norm(nn), mat=PALMA, a=tono)


def antena(M, C2, p, alto, giro, r):
    """De peine, de las de television: mastil, brazo y varillas."""
    ma, va = C2
    M.tubo("objeto", ma, p, p + Z * alto, .020, .016, 5, mat=ACERO)
    for h in ((alto - .15,) if r.random() < .6 else (alto - .15, alto - .75)):
        d = np.array([math.cos(giro), math.sin(giro), 0.])
        e = np.array([-d[1], d[0], 0.])
        m, largo = int(r.integers(5, 9)), r.uniform(.8, 1.5)
        q = p + Z * h
        M.caja("objeto", ma, q + d * largo * .3, d * largo / 2, e * .009, Z * .009, mat=ACERO)
        for i in range(m):
            c = q + d * (largo * (i / (m - 1) - .2))
            w = .62 - .34 * i / m
            M.caja("objeto", va, c, e * w / 2, d * .005, Z * .005, ("+u", "-u"), mat=ACERO)
        giro += 1.2


def trastos(M, C):
    n_ = dict(bajantes=0, aires=0, toldos=0, macetas=0, chimeneas=0, antenas=0)
    for f in C["fachadas"]:
        if not f["a_la_vista"] or f["cerca"] > 170:
            continue
        r = np.random.default_rng(f["semilla"] + 97)
        a = np.r_[f["p0"], 0.]
        t = np.r_[(f["p1"] - f["p0"]) / f["an"], 0.]
        n = -np.r_[f["dentro"], 0.]
        c = (f["p0"] + f["p1"]) / 2
        est, an, al, bajo, planta = f["estilo"], f["an"], f["alto"], f["bajo"], f["planta"]
        nom, _, hw, hh, ante, _ = S.ESTILOS[est]
        vano = an / f["vanos"]
        cel = lambda nombre, lado, lejos: ("%s%d_%d" % (nombre, math.floor(c[0] / lado), math.floor(c[1] / lado)), (0., 0.), lejos)  # noqa: E731
        P = lambda x, y, z: a + t * x + n * y + Z * z  # noqa: E731
        modo, salto = modo_balcon(f)
        casa = est in (0, 1, 3, 4)
        # ---- bajantes: por la junta con el vecino, de la azotea al suelo
        if casa and an > 5:
            for x in (.13, an - .13) if an > 13 else (.13,):
                if r.random() < .8:
                    ce, col = cel("baj", 40., 150.), int(r.choice([4, 4, 0]))
                    M.tubo("objeto", ce, P(x, .075, .28), P(x, .075, al - .75), .048, .048, 6, mat=PINTADO, a=col)
                    M.tubo("objeto", ce, P(x, .075, al - .75), P(x, .02, al - .55), .048, .075, 6, mat=PINTADO, a=col)
                    for z in np.arange(1.4, al - 1.5, 2.9):
                        M.tubo("objeto", cel("abr", 40., 45.), P(x, .075, z), P(x, .075, z + .035), .058, .058, 6, mat=HIERRO)
                    n_["bajantes"] += 1
        # ---- aires acondicionados: entre dos ventanas, o debajo de una
        entre = vano - hw > 1.25
        if casa and (entre or modo == "nada"):
            p = {0: .10, 1: .22, 3: .26, 4: .10}[est] * r.uniform(.4, 1.5)
            ce, cd = cel("aire", 40., 120.), cel("aird", 40., 60.)
            for k in range(f["pisos"]):
                for j in range(f["vanos"]):
                    if r.random() > p:
                        continue
                    x = (j + 1) * vano if entre else (j + .5) * vano
                    if x > an - .6:
                        continue
                    z = bajo + k * planta + (ante + r.uniform(-.1, .5) if entre else .42)
                    if modo in ("obra", "terraza") and entre and vano - hw < 1.9:
                        continue
                    M.caja("objeto", ce, P(x, .25, z), t * .40, n * .14, Z * .27, ("-v",), mat=APARATO, a=0, b=int(r.integers(0, 256)))
                    M.quad("objeto", ce, [P(x - .40, .392, z - .27), P(x + .40, .392, z - .27), P(x + .40, .392, z + .27), P(x - .40, .392, z + .27)], [(0, 0), (1, 0), (1, 1), (0, 1)], n, mat=APARATO, a=1, b=int(r.integers(0, 256)))
                    for s in (-.26, .26):
                        M.caja("objeto", cd, P(x + s, .20, z - .29), t * .018, n * .20, Z * .018, ("-v",), mat=HIERRO)
                    M.tubo("objeto", cd, P(x + .40, .12, z - .12), P(x + .40, .05, z - r.uniform(.6, 1.1)), .018, .018, 5, mat=PINTADO, a=1)
                    n_["aires"] += 1
        # ---- toldos de los balcones: el mismo color en toda la casa, y cada uno a su altura
        if modo in ("obra", "terraza") and r.random() < .72:
            col, ce = int(r.choice([2, 2, 3, 1, 5])), cel("tob", 40., 175.)
            fo = .85 if modo == "obra" else 1.15
            for k in range(f["pisos"]):
                z = bajo + k * planta
                for j in range(0, f["vanos"], salto):
                    if r.random() > .36:
                        continue
                    x, w = (j + .5) * vano, min(hw / 2 + .42, vano / 2 - .12)
                    za, sale = z + min(ante + hh + .16, planta - .22), fo + r.uniform(.18, .42)
                    zb = z + r.uniform(1.35, 1.75)
                    nn = n * (za - zb) + Z * sale
                    nn /= np.linalg.norm(nn)
                    L = math.hypot(sale, za - zb)
                    for s in (1., -1.):
                        M.quad("objeto", ce, [P(x - w, .03, za), P(x + w, .03, za), P(x + w, sale, zb), P(x - w, sale, zb)], [(0, 0), (2 * w, 0), (2 * w, L), (0, L)], nn * s, mat=LONA, a=col, b=0 if s > 0 else 255)
                        M.quad("objeto", ce, [P(x - w, sale, zb), P(x + w, sale, zb), P(x + w, sale + .005, zb - .17), P(x - w, sale + .005, zb - .17)], [(0, L), (2 * w, L), (2 * w, L + .17), (0, L + .17)], n * s, mat=LONA, a=col, b=0 if s > 0 else 255)
                    n_["toldos"] += 1
        # ---- macetas en los balcones
        if modo != "nada" and f["cerca"] < 60:
            ce = cel("mac", 24., 52.)
            for k in range(min(3, f["pisos"])):
                for j in range(0, f["vanos"], salto):
                    if r.random() > .30:
                        continue
                    fo = {"uno": .36, "corrido": .48, "obra": .70, "terraza": .95}[modo]
                    for _ in range(int(r.integers(1, 4))):
                        x = (j + .5) * vano + r.uniform(-hw / 2, hw / 2)
                        maceta(M, ce, P(x, fo - .06, bajo + k * planta + (.20 if modo != "obra" else 1.08)), r)
                        n_["macetas"] += 1
        # ---- la azotea
        ce, va = cel("azo", 40., 280.), cel("ant", 40., 100.)
        ro = al - .9
        A = lambda x, y, z: a + t * x - n * y + Z * z  # noqa: E731    y = metros hacia dentro desde la fachada
        if est == 2:
            for _ in range(int(r.integers(1, 4))):
                w, d, h = r.uniform(1.0, 2.2), r.uniform(.8, 1.5), r.uniform(.7, 1.3)
                M.caja("objeto", ce, A(r.uniform(w + .5, max(w + .6, an - w - .5)), r.uniform(2.2, 6.), ro + h), t * w, n * d, Z * h, ("-w",), mat=APARATO, a=2, b=int(r.integers(0, 256)))
        else:
            if an > 8 and r.random() < .75:
                w, d, h = r.uniform(1.3, 2.0), r.uniform(1.2, 1.8), r.uniform(1.25, 1.5)
                x, y = r.uniform(w + .6, an - w - .6), r.uniform(3.2, 5.5)
                M.caja("objeto", ce, A(x, y, ro + h), t * w, n * d, Z * h, ("-w",), mat=PIEDRA, a=int(r.integers(0, 4)))
                M.caja("objeto", ce, A(x, y, ro + 2 * h + .06), t * (w + .14), n * (d + .14), Z * .07, mat=HORMIGON)
            for _ in range(int(r.integers(1, 4))):
                w, d, h = r.uniform(.22, .42), r.uniform(.20, .30), r.uniform(.45, 1.35) + .45
                p = A(r.uniform(.8, max(.9, an - .8)), r.uniform(.9, 3.6), ro + h)
                M.caja("objeto", ce, p, t * w, n * d, Z * h, ("-w",), mat=PIEDRA, a=int(r.integers(0, 4)))
                M.caja("objeto", ce, p + Z * (h + .11), t * (w + .05), n * (d + .05), Z * .035, mat=HORMIGON)
                for s in (-1, 1):
                    M.caja("objeto", va, p + Z * (h + .04) + t * s * w * .85, t * .03, n * d * .9, Z * .05, mat=PIEDRA, a=0)
                n_["chimeneas"] += 1
            if r.random() < .22 and an > 7:
                p = A(r.uniform(1.4, an - 1.4), r.uniform(2.0, 4.5), ro + .5)
                M.tubo("objeto", ce, p, p + Z * 1.35, .62, .62, 14, mat=HORMIGON)
                M.tubo("objeto", ce, p + Z * 1.35, p + Z * 1.62, .64, .05, 14, mat=HORMIGON)
        for _ in range(int(r.integers(1, 4)) if est != 2 else int(r.integers(0, 2))):
            antena(M, (cel("mas", 40., 210.), va), A(r.uniform(.6, max(.7, an - .6)), r.uniform(.8, 4.2), ro), .9 + r.uniform(1.5, 3.4), 2.2 + r.normal(0, .12), r)
            n_["antenas"] += 1
    print("  trastos", n_)


# ------------------------------------------------------------------ lo que las tiendas sacan a la acera
PIZARRA = 13
CAFES, FLORES, LIBROS, HOTEL = (1, 8, 13, 16, 20), 9, (3, 22), 7


def _hash1(p):
    p = int(p) & 0xffffffff
    x = (p * 747796405 + 2891336453) & 0xffffffff
    x = (((x >> ((x >> 28) + 4)) ^ x) * 277803737) & 0xffffffff
    return ((x >> 22) ^ x) / 4294967295.


def _azar(s, a, b):
    """La misma cuenta que azar() de fachada.wgsl: aqui dice que local esta abierto y a que lado tiene la puerta."""
    return _hash1(s * 2654435761 + (a + 1024) * 7919 + (b + 1024) * 104729)


def disco(M, ce, p, r, n=14, **k):
    a = np.linspace(0, 2 * math.pi, n + 1)[:-1]
    M.pon("objeto", ce, np.vstack([p, p + np.stack([np.cos(a), np.sin(a), a * 0], 1) * r]), Z, np.zeros((n + 1, 2)), [(0, i + 1, (i + 1) % n + 1) for i in range(n)], **k)


def hojas(M, ce, p, u, v, alto, n, r, tono, k=1.):
    """Mata de n hojas sueltas sobre un rectangulo de medio lado u, v."""
    for _ in range(n):
        o = p + u * r.uniform(-1, 1) + v * r.uniform(-1, 1) + Z * alto * r.uniform(0, 1) ** .7
        g, e = r.uniform(0, 2 * math.pi), r.uniform(-.2, 1.3)
        d = np.array([math.cos(g) * math.cos(e), math.sin(g) * math.cos(e), math.sin(e)])
        q = np.array([-math.sin(g), math.cos(g), 0.]) * .03 * k
        w = o + d * r.uniform(.09, .17) * k
        nn = np.cross(q, d)
        M.quad("reja", ce, [o - q * .4, o + q * .4, w + q, w - q], [(.05, 0), (.05, 1), (.2, 1), (.2, 0)], nn / np.linalg.norm(nn), mat=PALMA, a=tono)


def mesa(M, ce, cd, p, r):
    M.sombra(p[0], p[1], p[2], .16, .16, fuerza=.55, borde=.35)
    M.tubo("objeto", ce, p, p + Z * .03, .21, .18, 10, mat=HIERRO)
    M.tubo("objeto", ce, p + Z * .03, p + Z * .72, .024, .024, 6, mat=HIERRO)
    M.tubo("objeto", ce, p + Z * .72, p + Z * .748, .345, .345, 16, mat=ACERO)
    disco(M, ce, p + Z * .748, .345, 16, mat=PINTADO, a=1)
    for _ in range(int(r.integers(0, 4))):
        g, d = r.uniform(0, 6.28), r.uniform(.08, .24)
        q = p + np.array([math.cos(g) * d, math.sin(g) * d, .748])
        M.tubo("objeto", cd, q, q + Z * r.uniform(.05, .15), .028, .034, 7, mat=PINTADO, a=int(r.choice([1, 1, 2, 5, 7])))


def silla(M, ce, p, giro, col):
    u = np.array([math.cos(giro), math.sin(giro), 0.])
    v = np.array([-u[1], u[0], 0.])
    M.sombra(p[0], p[1], p[2], .15, .15, t=u, fuerza=.45, borde=.25)
    M.caja("objeto", ce, p + Z * .45, u * .20, v * .20, Z * .014, mat=PINTADO, a=col)
    M.caja("objeto", ce, p - u * .205 + Z * .735, u * .010, v * .19, Z * .085, mat=PINTADO, a=col)
    for a, b in ((.17, .17), (.17, -.17), (-.19, .17), (-.19, -.17)):
        h = .218 if a > 0 else .41
        M.caja("objeto", ce, p + u * a + v * b + Z * h, u * .011, v * .011, Z * h, ("-w", "+w"), mat=HIERRO)


def sombrilla(M, ce, p, col, giro, abierta=True):
    M.tubo("objeto", ce, p, p + Z * .09, .27, .25, 10, mat=HORMIGON)
    disco(M, ce, p + Z * .09, .25, 10, mat=HORMIGON)
    M.tubo("objeto", ce, p, p + Z * 2.62, .024, .020, 6, mat=ACERO)
    if not abierta:
        for i in range(7):
            a, b = (giro + (i + q) * 2 * math.pi / 7 for q in (0, 1))
            A, B = (np.array([math.cos(q), math.sin(q), 0.]) for q in (a, b))
            nn = (A + B) / np.linalg.norm(A + B)
            M.quad("objeto", ce, [p + A * .13 + Z * 1.15, p + B * .13 + Z * 1.15, p + B * .05 + Z * 2.58, p + A * .05 + Z * 2.58], [(i * .3, 0), (i * .3 + .3, 0), (i * .3 + .3, 1.4), (i * .3, 1.4)], nn, mat=LONA, a=col, b=0)
        return
    R, n = 1.38, 8
    for i in range(n):
        a, b = (giro + (i + q) * 2 * math.pi / n for q in (0, 1))
        A, B = (np.array([math.cos(q), math.sin(q), 0.]) for q in (a, b))
        nn = np.cross((B - A) * R, Z * .46 - A * R)
        nn = nn / np.linalg.norm(nn)
        nn = nn if nn[2] > 0 else -nn
        fu = (A + B) / np.linalg.norm(A + B)
        x0 = i * 1.06
        for s in (1., -1.):
            b8 = 0 if s > 0 else 255
            M.pon("objeto", ce, [p + A * R + Z * 2.12, p + B * R + Z * 2.12, p + Z * 2.58], nn * s, [(x0, 1.4), (x0 + 1.06, 1.4), (x0 + .53, 0)], [(0, 1, 2)], mat=LONA, a=col, b=b8)
            M.quad("objeto", ce, [p + A * R + Z * 1.95, p + B * R + Z * 1.95, p + B * R + Z * 2.12, p + A * R + Z * 2.12], [(x0, 1.6), (x0 + 1.06, 1.6), (x0 + 1.06, 1.4), (x0, 1.4)], fu * s, mat=LONA, a=col, b=b8)


def estufa(M, ce, lu, p):
    """De las de terraza, de gas: la rejilla de arriba al rojo."""
    M.sombra(p[0], p[1], p[2], .16, .16, fuerza=.6, borde=.25)
    M.tubo("objeto", ce, p, p + Z * .72, .20, .19, 12, mat=ACERO)
    disco(M, ce, p + Z * .72, .19, 12, mat=ACERO)
    M.tubo("objeto", ce, p + Z * .72, p + Z * 1.72, .032, .032, 8, mat=ACERO)
    M.tubo("luz", lu, p + Z * 1.72, p + Z * 1.98, .085, .10, 10, mat=5, a=30)
    M.tubo("objeto", ce, p + Z * 2.02, p + Z * 2.17, .43, .06, 14, mat=ACERO)
    M.tubo("objeto", ce, p + Z * 2.03, p + Z * 2.02, .10, .43, 14, mat=ACERO)


def pizarra(M, ce, p, u, n, r):
    v = np.array([-u[1], u[0], 0.]) * (1. if np.dot([-u[1], u[0], 0.], n) > 0 else -1.)
    M.sombra(p[0], p[1], p[2], .30, .20, t=u, fuerza=.5, borde=.2)
    for s in (1., -1.):
        a, b = p + v * .24 * s, p + v * .03 * s + Z * 1.02
        nn = np.cross(u, b - a)
        nn = nn / np.linalg.norm(nn) * 1.
        nn = nn if np.dot(nn, v * s) > 0 else -nn
        M.quad("objeto", ce, [a - u * .31, a + u * .31, b + u * .31, b - u * .31], [(0, 0), (1, 0), (1, 1), (0, 1)], nn, mat=PIZARRA, a=int(r.integers(0, 256)))
        M.quad("objeto", ce, [a - u * .31, a + u * .31, b + u * .31, b - u * .31], [(0, 0), (1, 0), (1, 1), (0, 1)], -nn, mat=MADERA)


def jardinera(M, ce, cd, p, u, v, col, r, largo=.50):
    M.sombra(p[0], p[1], p[2], largo, .17, t=u, fuerza=.75, borde=.22)
    M.caja("objeto", ce, p + Z * .24, u * largo, v * .17, Z * .20, ("-w",), mat=PINTADO, a=col)
    tono = int(r.integers(0, 256))
    hojas(M, ce, p + Z * .44, u * largo * .95, v * .15, .40, int(110 * largo / .5), r, tono, 1.15)
    hojas(M, cd, p + Z * .44, u * largo * .97, v * .17, .42, int(150 * largo / .5), r, tono, .95)
    M.caja("objeto", ce, p + Z * .58, u * largo * .88, v * .07, Z * .16, ("-w",), mat=PINTADO, a=0)


def floristeria(M, ce, cd, P, x, t, n, r):
    """Tres peldanos de madera con cubos de flores."""
    for i in range(3):
        y, z = .28 + .30 * i, .78 - .27 * i
        M.caja("objeto", ce, P(x, y, z - .02), t * 1.05, n * .15, Z * .02, mat=MADERA)
        for s in (-.95, 0., .95):
            M.caja("objeto", ce, P(x + s, y, z / 2 - .02), t * .025, n * .14, Z * (z / 2 - .02), ("-w", "+w"), mat=MADERA)
        for j in range(6):
            p = P(x - .85 + j * .34 + r.uniform(-.03, .03), y, z)
            M.tubo("objeto", ce, p, p + Z * .20, .085, .115, 8, mat=PINTADO if r.random() < .6 else ACERO, a=int(r.choice([1, 0, 4, 7])))
            hojas(M, cd, p + Z * .20, t * .07, n * .07, .12, 9, r, int(r.integers(0, 256)), .9)
            col = int(r.choice([2, 2, 5, 1, 1, 6]))
            for _ in range(int(r.integers(8, 13))):
                g, d = r.uniform(0, 6.28), r.uniform(0, .13)
                q = p + np.array([math.cos(g) * d, math.sin(g) * d, .30 + r.uniform(0, .13)])
                nn = np.array([math.cos(g) * .5, math.sin(g) * .5, .75])
                a = np.array([-math.sin(g), math.cos(g), 0.])
                b = np.cross(nn / np.linalg.norm(nn), a)
                k = r.uniform(.022, .036)
                M.quad("reja", cd, [q - a * k - b * k, q + a * k - b * k, q + a * k + b * k, q - a * k + b * k], [(0, 0), (1, 0), (1, 1), (0, 1)], nn / np.linalg.norm(nn), mat=PINTADO, a=col)


def cajones(M, ce, cd, P, x, t, n, r):
    """Dos cajones de libros sobre una mesa plegable."""
    M.caja("objeto", ce, P(x, .45, .70), t * .75, n * .28, Z * .018, mat=MADERA)
    for s in (-.65, .65):
        for q in (-.2, .2):
            M.caja("objeto", ce, P(x + s, .45 + q, .34), t * .018, n * .018, Z * .34, ("-w", "+w"), mat=MADERA)
    for i in (-.37, .37):
        for q in (-.24, .24):
            M.caja("objeto", ce, P(x + i, .45 + q, .80), t * .33, n * .012, Z * .085, mat=MADERA)
        y = .45 - .21
        while y < .45 + .20:
            g = r.uniform(.012, .035)
            M.caja("objeto", cd, P(x + i + r.uniform(-.02, .02), y + g, .82), t * r.uniform(.20, .29), n * g * .92, Z * r.uniform(.09, .125), ("-w",), mat=PINTADO, a=int(r.choice([1, 2, 3, 4, 5, 6, 7])))
            y += 2 * g


def aro(M, ce, x, y, r, g, z0, z1, n, **k):
    """Murete redondo de radio medio r y grueso g: cara de fuera, de dentro y tapa."""
    a = np.linspace(0, 2 * math.pi, n + 1)
    e = np.stack([np.cos(a), np.sin(a), a * 0], 1)
    c = np.array([x, y, 0.])
    for i in range(n):
        q, w = e[i], e[i + 1]
        m, u0, u1 = (q + w) / np.linalg.norm(q + w), a[i] * r, a[i + 1] * r
        R1, R0 = r + g / 2, r - g / 2
        M.quad("objeto", ce, [c + q * R1 + Z * z0, c + w * R1 + Z * z0, c + w * R1 + Z * z1, c + q * R1 + Z * z1], [(u0, 0), (u1, 0), (u1, z1 - z0), (u0, z1 - z0)], m, **k)
        M.quad("objeto", ce, [c + w * R0 + Z * z0, c + q * R0 + Z * z0, c + q * R0 + Z * z1, c + w * R0 + Z * z1], [(u1, 0), (u0, 0), (u0, z1 - z0), (u1, z1 - z0)], -m, **k)
        M.quad("objeto", ce, [c + q * R1 + Z * z1, c + w * R1 + Z * z1, c + w * R0 + Z * z1, c + q * R0 + Z * z1], [(u0, 0), (u1, 0), (u1, g), (u0, g)], Z, **k)


ARRIATE = dict(fuera=12.42, dentro=10.70, medio=4.6, tierra=.34)          # arboles.py planta en ellos


def rotonda(M, C):
    """Dos arriates de piedra en la isla de la glorieta, con su tierra: uno redondo en medio y otro en corona. Las matas las pone arboles.py."""
    G, A, ce, z = T.GLORIETA, ARRIATE, ("rotonda", (0., 0.)), T.CURB
    x, y = G["x"], G["y"]
    for r, n in ((A["fuera"], 72), (A["dentro"], 64), (A["medio"], 36)):
        aro(M, ce, x, y, r, .20, z, z + .42, n, mat=PIEDRA, a=1)
    for r0, r1, n in ((A["dentro"], A["fuera"], 72), (0., A["medio"], 36)):
        a = np.linspace(0, 2 * math.pi, n + 1)
        for i in range(n):
            p = [np.array([x + math.cos(t) * r, y + math.sin(t) * r, z + A["tierra"]]) for t, r in ((a[i], r0), (a[i], r1), (a[i + 1], r1), (a[i + 1], r0))]
            M.quad("objeto", ce, p, [(q[0] * .5, q[1] * .5) for q in p], Z, mat=TRONCO)
    for r in (A["fuera"] + .1, A["medio"] + .1):
        a = np.linspace(0, 2 * math.pi, 37)
        for i in range(36):
            p, q = (np.array([x + math.cos(t) * r, y + math.sin(t) * r]) for t in (a[i], a[i + 1]))          # el lado libre, a la derecha del que va de p a q: por fuera
            C["muros"].append((*p, *q, z + .42, 0))
            m = (p + q) / 2
            M.sombra(m[0], m[1], z, np.linalg.norm(q - p) / 2, .05, t=(q - p) / np.linalg.norm(q - p), fuerza=.55, borde=.28)


def terrazas(M, C):
    r = np.random.default_rng(404)
    pol = [p["pts"] for p in C["plataformas"] if p.get("pts") is not None]
    caj = [(p[:, 0].min(), p[:, 0].max(), p[:, 1].min(), p[:, 1].max()) for p in pol]
    est = np.array([(q["x"], q["y"]) for q in C["farolas"] + C["arboles"]] + [(q[0], q[1]) for q in C["postes"]])
    gen = np.asarray(C["publico"], float).reshape(-1, 8)[:, :2]
    n_ = dict(terrazas=0, mesas=0, flores=0, libros=0, hoteles=0)
    C["sillas"] = []

    def acera(x, y):
        return any(a <= x <= b and c <= y <= d and S.dentro(w, x, y)[0] for w, (a, b, c, d) in zip(pol, caj))

    def libre(p, m=.55, hueco=.75):
        return all(acera(p[0] + i, p[1] + j) for i, j in ((m, 0), (-m, 0), (0, m), (0, -m))) and np.hypot(*(est - p[:2]).T).min() > hueco and (not len(gen) or np.hypot(*(gen - p[:2]).T).min() > 1.3)
    for f in C["fachadas"]:
        if not f["a_la_vista"] or f["estilo"] == 5 or f["cerca"] > 32 or S.comercio(f)[0] <= 0:
            continue
        a = np.r_[f["p0"], 0.]
        t = np.r_[(f["p1"] - f["p0"]) / f["an"], 0.]
        n = -np.r_[f["dentro"], 0.]
        loc = max(1, int(np.round(f["an"] / 6.4)))
        lw = f["an"] / loc
        P = lambda x, y, z: a + t * x + n * y + Z * (z + S.ACERA)  # noqa: E731
        for k in range(loc):
            h1, h2 = _azar(f["semilla"], k, 700), _azar(f["semilla"], k, 701)
            of = (f["tiendas"] + k * 5) % 23
            if (h1 > .80 and f["estilo"] != 2) or h1 < .12 or of not in (*CAFES, FLORES, *LIBROS, HOTEL):
                continue
            pil = .34 + .12 * h2
            izq, der = k * lw + pil + .2, (k + 1) * lw - pil - .2
            izq, der = (izq, der - 1.35) if h2 > .5 else (izq + 1.35, der)                 # la puerta, libre
            m = P((izq + der) / 2, 0, 0)
            cel = lambda nombre, lado, lejos: ("%s%d_%d" % (nombre, math.floor(m[0] / lado), math.floor(m[1] / lado)), (0., 0.), lejos)  # noqa: E731,B023
            ce, cd, lu = cel("ter", 30., 95.), cel("tee", 30., 40.), cel("tel", 60., 260.)
            if of in CAFES:
                if not all(libre(P(x, 1.35, 0), 1.0, .5) for x in (izq + .5, (izq + der) / 2, der - .5)):
                    continue
                col, tela, n0 = int(r.choice([2, 7, 6, 0, 0, 5])), int(r.integers(0, 8)), n_["mesas"]
                filas = (1.25, 2.95) if libre(P((izq + der) / 2, 4.6, 0), .8, .6) else (1.25,)
                som = r.random()
                for y in filas:
                    m_ = max(1, int((der - izq) / 1.75))
                    for j in range(m_):
                        q = P(izq + (der - izq) * (j + .5) / m_ + r.uniform(-.08, .08), y + r.uniform(-.08, .08), 0)
                        if not libre(q, .7, .8) or r.random() < .10:
                            continue
                        mesa(M, ce, cd, q, r)
                        g0 = math.atan2(t[1], t[0]) + r.normal(0, .15) + (0 if r.random() < .7 else math.pi / 4)
                        for i in range(int(r.choice([2, 2, 3, 4]))):
                            g = g0 + (0, math.pi, math.pi / 2, -math.pi / 2)[i] + r.normal(0, .10)
                            w, h = q + np.array([math.cos(g), math.sin(g), 0.]) * r.uniform(.52, .66), g + math.pi + r.normal(0, .16)
                            silla(M, ce, w, h, col)
                            C["sillas"].append((w[0], w[1], w[2], math.pi / 2 - h))          # rumbo: 0 = norte, como los relojes
                        C["postes"].append((q[0], q[1], .42, .75, 2))
                        if som < .55 and j % 2 == 0:
                            sombrilla(M, ce, q + n * .02, tela, r.uniform(0, 1), som < .40)
                        n_["mesas"] += 1
                if n_["mesas"] == n0:
                    continue
                n_["terrazas"] += 1
                for x in (izq - .35, der + .35) if len(filas) > 1 else (izq - .3,):
                    q = P(x, filas[-1] * .55 + .35, 0)
                    if libre(q, .3, .7) and abs(x - (izq + der) / 2) < lw / 2:
                        jardinera(M, ce, cd, q, n, t, int(r.choice([0, 4, 0])), r, .62)
                        C["postes"].append((q[0], q[1], .5, .45, 2))
                if r.random() < .55:
                    q = P(der + .15 if h2 <= .5 else izq - .15, filas[-1] + .55, 0)
                    if libre(q, .3, .7):
                        estufa(M, ce, lu, q)
                        C["postes"].append((q[0], q[1], .2, 2.0, 2))
                q = P(der + .9 if h2 > .5 else izq - .9, 2.1, 0)
                if libre(q, .4, .7):
                    pizarra(M, ce, q, t, n, r)
            elif of == FLORES and libre(P((izq + der) / 2, .8, 0), .7, .6):
                for x in (izq + 1.1, der - 1.1) if der - izq > 4.4 else ((izq + der) / 2,):
                    floristeria(M, ce, cd, P, x, t, n, r)
                    C["postes"].append((*P(x, .6, 0)[:2], .6, .8, 2))
                n_["flores"] += 1
            elif of in LIBROS and libre(P((izq + der) / 2, .8, 0), .7, .6):
                for x in (izq + .85, der - .85) if der - izq > 3.6 else ((izq + der) / 2,):
                    cajones(M, ce, cd, P, x, t, n, r)
                    C["postes"].append((*P(x, .45, 0)[:2], .5, .8, 2))
                n_["libros"] += 1
            elif of == HOTEL:
                xp = (der + .95) if h2 > .5 else (izq - .95)
                for x in (xp - 1.0, xp + 1.0):
                    q = P(x, .45, 0)
                    M.sombra(q[0], q[1], q[2], .2, .2, fuerza=.7, borde=.25)
                    M.tubo("objeto", ce, q, q + Z * .46, .19, .26, 12, mat=PINTADO, a=0)
                    M.tubo("objeto", ce, q + Z * .4, q + Z * .95, .025, .02, 6, mat=9)
                    for _ in range(150):
                        d = r.normal(size=3)
                        d /= np.linalg.norm(d)
                        o = q + Z * 1.22 + d * .27
                        s_ = np.cross(d, [.3, .5, .8])
                        s_ = s_ / np.linalg.norm(s_) * .035
                        w = o + d * .10 + np.cross(d, s_) * r.uniform(-1.5, 1.5)
                        nn = d
                        M.quad("reja", ce, [o - s_ * .5, o + s_ * .5, w + s_, w - s_], [(.05, 0), (.05, 1), (.2, 1), (.2, 0)], nn, mat=PALMA, a=int(60 + 40 * r.random()))
                    C["postes"].append((q[0], q[1], .25, 1.4, 2))
                n_["hoteles"] += 1
    print("  acera", n_, "sillas", len(C["sillas"]))
    C["sillas"] = np.array(C["sillas"], np.float32).reshape(-1, 4)
