# -*- coding: utf-8 -*-
"""Lo que hace que una calle parezca una calle: balcones, toldos, marquesinas y carteles con luz, semaforos en ambar, bancos, papeleras, bolardos, el podio de la salida y las palmeras del paseo.
Lo llama malla.py; las piezas van en las clases "objeto" y "luz". Los numeros de material los conoce objetos.wgsl.
"""
import math

import numpy as np

import solares as S
import trastos
import trazado as T

HIERRO, ACERO, HORMIGON, ROJO_P, BLANCO_P, VERDE_P, LONA, MADERA, PALMA, TRONCO, PIEDRA, PINTADO = range(12)
AMBAR_INT, CARTEL, TIRA = 9, 10, 11
CURB = T.CURB
N_CARTELES = 12
Z = np.array([0, 0, 1.])


def hash1(p):
    """La misma cuenta que hash1 de frame.wgsl: asi se sabe aqui que local es un portal."""
    p = int(p) & 0xffffffff
    x = (p * 747796405 + 2891336453) & 0xffffffff
    x = (((x >> ((x >> 28) + 4)) ^ x) * 277803737) & 0xffffffff
    return ((x >> 22) ^ x) / 4294967295.


def azar(s, a, b):
    return hash1(s * 2654435761 + (a + 1024) * 7919 + (b + 1024) * 104729)


def celda(x, y, nombre, lado, lejos):
    return ("%s%d_%d" % (nombre, math.floor(x / lado), math.floor(y / lado)), (0., 0.), lejos)


def ejes(f):
    """Origen, direccion a lo largo y hacia la calle de una fachada."""
    a = np.r_[f["p0"], 0.]
    t = np.r_[(f["p1"] - f["p0"]) / f["an"], 0.]
    return a, t, -np.r_[f["dentro"], 0.]


# ------------------------------------------------------------------ balcones
def barra(M, ce, p, q, ancho, n, mat=HIERRO, **k):
    """Barrote plano, de p a q, mirando hacia n. La clase "reja" se pinta por las dos caras."""
    p, q, n = (np.asarray(v, np.float64) for v in (p, q, n))
    e = np.cross(q - p, n)
    e *= ancho / 2 / max(np.linalg.norm(e), 1e-9)
    M.quad("reja", ce, [p - e, p + e, q + e, q - e], [(0, 0), (ancho, 0), (ancho, 1), (0, 1)], n, mat=mat, **k)


def barandilla(M, x0, x1, a, t, n, z, fondo, alto, paso, cerca):
    """Barandilla de hierro de un balcon: pasamanos, barra de abajo y barrotes. cerca = celda de los barrotes, que de lejos no se pintan."""
    gr, fi = cerca
    P = lambda x, y, h: a + t * x + n * y + Z * (z + h)  # noqa: E731
    for h, g in ((alto, .022), (.09, .012)):
        M.caja("objeto", gr, P((x0 + x1) / 2, fondo, h), t * (x1 - x0) / 2, n * g, Z * g, mat=HIERRO)
        for x in (x0, x1):
            M.caja("objeto", gr, P(x, fondo / 2, h), n * fondo / 2, t * g, Z * g, ("+u", "-u"), mat=HIERRO)
    m = max(2, int((x1 - x0) / paso))
    for i in range(m + 1):
        x = x0 + (x1 - x0) * i / m
        barra(M, fi, P(x, fondo, .09), P(x, fondo, alto), .016, n)
    m = max(1, int(fondo / paso))
    for x, s in ((x0, -1.), (x1, 1.)):
        for i in range(1, m):
            y = fondo * i / m
            barra(M, fi, P(x, y, .09), P(x, y, alto), .016, t * s)


def balcones(M, C):
    n_ = 0
    for f in C["fachadas"]:
        if not f["a_la_vista"] or f["estilo"] not in (0, 1, 3, 4):
            continue
        r = np.random.default_rng(f["semilla"] + 31)
        a, t, n = ejes(f)
        c = (f["p0"] + f["p1"]) / 2
        gr, fi = celda(*c, "bal", 40., 230.), celda(*c, "bar", 24., 68.)
        vano, est = f["an"] / f["vanos"], f["estilo"]
        nom, _, hw, hh, ante, planta = S.ESTILOS[est]
        if est == 0:
            modo = r.choice(["uno", "uno", "corrido", "nada"])
        elif est == 1:
            modo = r.choice(["uno", "nada", "obra"])
        elif est == 3:
            modo = r.choice(["obra", "nada", "nada"])
        else:
            modo = "terraza"
        if modo == "nada":
            continue
        salto = int(r.integers(1, 3)) if modo == "obra" else 1
        color = int(r.integers(0, 4))
        for k in range(f["pisos"]):
            z = f["bajo"] + k * planta
            if modo == "corrido" and k not in (0, f["pisos"] - 1):
                m2 = "uno"
            else:
                m2 = modo
            if m2 in ("terraza", "corrido"):
                x0, x1, fo = .35, f["an"] - .35, (1.15 if m2 == "terraza" else .62)
                M.caja("objeto", gr, a + t * (x0 + x1) / 2 + n * fo / 2 + Z * (z + .02), t * (x1 - x0) / 2, n * fo / 2, Z * .10, ("-v",), mat=PIEDRA, a=color)
                n_ += 1
                if m2 == "terraza":
                    # antepecho blanco con pasamanos, y separadores entre vecinos
                    M.caja("objeto", gr, a + t * (x0 + x1) / 2 + n * (fo - .05) + Z * (z + .52), t * (x1 - x0) / 2, n * .05, Z * .40, ("-w",), mat=PIEDRA, a=color)
                    M.caja("objeto", gr, a + t * (x0 + x1) / 2 + n * (fo - .05) + Z * (z + 1.06), t * (x1 - x0) / 2, n * .025, Z * .025, mat=ACERO)
                    for i in range(0, f["vanos"] + 1, 2):
                        x = min(max(i * vano, x0 + .06), x1 - .06)
                        M.caja("objeto", gr, a + t * x + n * fo / 2 + Z * (z + .12 + (planta - .25) / 2), t * .06, n * fo / 2, Z * (planta - .25) / 2, ("-v", "+w", "-w"), mat=PIEDRA, a=color)
                else:
                    barandilla(M, x0, x1, a, t, n, z + .12, fo, .98, .125, (gr, fi))
                continue
            for j in range(0, f["vanos"], salto):
                x = (j + .5) * vano
                w = hw / 2 + .26
                if m2 == "uno":
                    fo = .48
                    M.caja("objeto", gr, a + t * x + n * fo / 2 + Z * (z + .12), t * w, n * fo / 2, Z * .07, ("-v",), mat=PIEDRA, a=color)
                    barandilla(M, x - w + .03, x + w - .03, a, t, n, z + .19, fo - .03, .95, .125, (gr, fi))
                else:                                               # antepecho de obra
                    fo, w = .85, min(hw / 2 + .45, vano / 2 - .1)
                    M.caja("objeto", gr, a + t * x + n * fo / 2 + Z * (z + .08), t * w, n * fo / 2, Z * .09, ("-v",), mat=PIEDRA, a=color)
                    M.caja("objeto", gr, a + t * x + n * (fo - .05) + Z * (z + .58), t * w, n * .05, Z * .42, mat=PIEDRA, a=color)
                    for s in (-1, 1):
                        M.caja("objeto", gr, a + t * (x + s * (w - .05)) + n * (fo - .1) / 2 + Z * (z + .58), t * .05, n * (fo - .1) / 2, Z * .42, ("-v", "+v", "-w"), mat=PIEDRA, a=color)
                    M.caja("objeto", gr, a + t * x + n * (fo - .05) + Z * (z + 1.07), t * w, n * .022, Z * .022, mat=ACERO)
                n_ += 1
    return n_


# ------------------------------------------------------------------ toldos y banderolas
def toldos(M, C):
    n_ = 0
    for f in C["fachadas"]:
        if not f["a_la_vista"] or f["estilo"] == 5:
            continue
        luz = S.comercio(f)[0]
        a, t, n = ejes(f)
        loc = max(1, int(np.round(f["an"] / 6.4)))
        lw = f["an"] / loc
        for k in range(loc):
            h1, h2, h3 = (azar(f["semilla"], k, q) for q in (700, 701, 702))
            if h1 > .80 and f["estilo"] != 2:
                continue
            abierto = luz > 0 and h1 >= .12
            pil, techo = .34 + .12 * h2, min(3.35, f["bajo"] - .75)
            x0, x1 = k * lw + pil - .08, (k + 1) * lw - pil + .08
            c = (f["p0"] + f["p1"]) / 2
            ce = celda(*c, "tol", 40., 190.)
            P = lambda x, y, z: a + t * x + n * y + Z * z  # noqa: E731
            if abierto and hash1(int(h3 * 1e6) + 5) < .34:
                col = int(hash1(int(h2 * 1e6) + 9) * 7.99)
                sale, za, zb = 1.25, techo + .04, techo - .52
                for s in (1., -1.):                                  # tela por arriba y por abajo
                    nn = n * .56 + Z * 1.25
                    M.quad("objeto", ce, [P(x0, .02, za), P(x1, .02, za), P(x1, sale, zb), P(x0, sale, zb)], [(0, 0), (x1 - x0, 0), (x1 - x0, 1.37), (0, 1.37)], nn / np.linalg.norm(nn) * s, mat=LONA, a=col, b=0 if s > 0 else 255)
                    M.quad("objeto", ce, [P(x0, sale, zb), P(x1, sale, zb), P(x1, sale + .01, zb - .20), P(x0, sale + .01, zb - .20)], [(0, 1.37), (x1 - x0, 1.37), (x1 - x0, 1.57), (0, 1.57)], n * s, mat=LONA, a=col, b=0 if s > 0 else 255)
                    for x, q in ((x0, -1.), (x1, 1.)):
                        M.pon("objeto", ce, [P(x, .02, za), P(x, sale, zb), P(x, .02, zb)], t * q * s, [(0, 0), (1.25, .5), (0, .5)], [(0, 1, 2)], mat=LONA, a=col, b=0 if s > 0 else 255)
                M.caja("objeto", ce, P((x0 + x1) / 2, sale, zb), t * (x1 - x0) / 2, n * .02, Z * .02, mat=ACERO)
                n_ += 1
            elif abierto and hash1(int(h3 * 1e6) + 77) < .42:        # banderola con luz, de canto a la calle
                x, z = x1 + .10, techo + 1.25
                al = celda(*c, "luz", 60., 1e9)
                M.caja("objeto", ce, P(x, .52, z), t * .055, n * .36, Z * .36, mat=HIERRO)
                M.caja("objeto", ce, P(x, .08, z), t * .02, n * .09, Z * .02, mat=HIERRO)
                for s in (1., -1.):
                    M.quad("luz", al, [P(x + s * .058, .19, z - .33), P(x + s * .058, .85, z - .33), P(x + s * .058, .85, z + .33), P(x + s * .058, .19, z + .33)], [(0, 0), (1, 0), (1, 1), (0, 1)], t * s, mat=TIRA, a=int(h2 * 5.99), b=int(h3 * 255))
    return n_


# ------------------------------------------------------------------ muebles de la acera
def marcos(M, C, s, lado, dentro_):
    """Sitio en la acera junto al circuito: punto, direccion a lo largo y hacia la calzada."""
    P = C["P"]
    b = S.borde(P, np.array([s]), lado)[0]
    h = float(np.interp(np.mod(s, P["L"]), P["s"], P["h"]))
    r = np.array([math.cos(h), -math.sin(h)]) * lado                 # hacia fuera de la calzada
    return np.r_[b + r * dentro_, CURB], np.array([math.sin(h), math.cos(h), 0.]), np.r_[-r, 0.]


def tubo_caja(M, ce, p, q, g, mat):
    p, q = np.asarray(p, np.float64), np.asarray(q, np.float64)
    d = q - p
    w = np.linalg.norm(d)
    e = np.cross(d, Z if abs(d[2]) < .9 * w else np.array([1., 0, 0]))
    e /= np.linalg.norm(e)
    v = np.cross(d / w, e)
    M.caja("objeto", ce, (p + q) / 2, d / 2, e * g, v * g, mat=mat)


def cartel(M, ce, lu, c, t, n, cual, ancho=1.18, alto=1.74, z=.55, pie=True):
    """Caja de luz con un cartel por cada cara. t = a lo largo del cartel, n = hacia donde mira la primera cara."""
    M.caja("objeto", ce, c + Z * (z + alto / 2), t * (ancho / 2 + .07), n * .10, Z * (alto / 2 + .08), mat=HIERRO)
    if pie:
        M.sombra(c[0], c[1], c[2], ancho / 2, .10, t=t, fuerza=.7, borde=.35)
        M.caja("objeto", ce, c + Z * (z - .08) / 2, t * .28, n * .07, Z * (z - .08) / 2, mat=HIERRO)
    for s, k in ((1., cual), (-1., cual + 5)):
        u = np.cross(n * s, Z)                               # hacia la izquierda de quien lo mira: la letra nunca sale al reves
        q = c + n * s * .104 + Z * z
        M.extra.append((*(c + n * s * .55 + Z * (z + alto * .5)), 2, .92, .95, 1., 2.6))
        M.quad("luz", lu, [q + u * ancho / 2, q - u * ancho / 2, q - u * ancho / 2 + Z * alto, q + u * ancho / 2 + Z * alto], [(0, 0), (1, 0), (1, 1), (0, 1)], n * s, mat=CARTEL, a=k % N_CARTELES)


def marquesina(M, C, s, lado, cual):
    c, t, n = marcos(M, C, s, lado, 2.55)
    ce, lu = celda(c[0], c[1], "mue", 40., 150.), celda(c[0], c[1], "luz", 60., 1e9)
    P = lambda x, y, z: c + t * x + n * y + Z * z  # noqa: E731      x a lo largo, y hacia la calzada
    for x in (-2.1, 0., 2.1):
        tubo_caja(M, ce, P(x, -.62, 0), P(x, -.62, 2.45), .035, HIERRO)
    tubo_caja(M, ce, P(-2.1, .62, 0), P(-2.1, .62, 2.45), .035, HIERRO)
    M.caja("objeto", ce, P(0, .05, 2.5), t * 2.3, n * .85, Z * .055, mat=HIERRO)
    M.quad("luz", lu, [P(-2.0, .10, 2.442), P(2.0, .10, 2.442), P(2.0, -.02, 2.442), P(-2.0, -.02, 2.442)], [(0, 0), (1, 0), (1, 1), (0, 1)], -Z, mat=1, a=60)
    M.sombra(c[0], c[1], c[2], 2.1, .62, t=t, fuerza=.45, borde=.5)
    M.extra += [(*P(x, .04, 2.38), 0, 1., .93, .82, 4.) for x in (-1.1, 1.1)]
    for z in (.35, 2.1):
        tubo_caja(M, ce, P(-2.1, -.62, z), P(2.1, -.62, z), .02, HIERRO)
    for y in (-.35, -.23, -.11):
        M.caja("objeto", ce, P(-.35, y, .46), t * 1.35, n * .05, Z * .02, mat=MADERA)
    for x in (-1.5, .8):
        M.caja("objeto", ce, P(x, -.23, .22), t * .03, n * .16, Z * .22, mat=HIERRO)
    cartel(M, ce, lu, P(2.1, 0, 0), -n, t, cual)
    C["postes"] += [(*P(x, y, 0)[:2], .1, 2.4, 2) for x in (-2.1, 2.1) for y in (-.6, .6)]


def banco(M, C, c, t, n):
    ce = celda(c[0], c[1], "mue", 40., 110.)
    P = lambda x, y, z: c + t * x + n * y + Z * z  # noqa: E731
    M.sombra(c[0], c[1], c[2], .9, .22, t=t, fuerza=.6, borde=.25)
    for y, z in ((-.16, .44), (-.05, .44), (.06, .44), (.17, .44)):
        M.caja("objeto", ce, P(0, y, z), t * .9, n * .045, Z * .018, mat=MADERA)
    for z in (.62, .74, .86):
        M.caja("objeto", ce, P(0, -.25 - (z - .6) * .22, z), t * .9, n * .015, Z * .045, mat=MADERA)
    for x in (-.72, .72):
        # patas de fundicion: dos inclinadas, el travesano y el pie
        tubo_caja(M, ce, P(x, .15, .41), P(x, .22, .03), .021, HIERRO)
        tubo_caja(M, ce, P(x, -.33, .92), P(x, -.20, .42), .020, HIERRO)
        tubo_caja(M, ce, P(x, -.20, .42), P(x, -.27, .03), .021, HIERRO)
        tubo_caja(M, ce, P(x, -.21, .40), P(x, .21, .40), .018, HIERRO)
        tubo_caja(M, ce, P(x, -.24, .16), P(x, .19, .16), .012, HIERRO)
        for y in (.22, -.27):
            M.caja("objeto", ce, P(x, y, .014), t * .045, n * .05, Z * .014, mat=HIERRO)
    C["postes"].append((c[0], c[1], .35, .9, 2))


def papelera(M, C, c):
    ce = celda(c[0], c[1], "mue", 40., 100.)
    M.sombra(c[0], c[1], c[2], .16, .16, fuerza=.85, borde=.28)
    M.tubo("objeto", ce, c, c + Z * .82, .20, .23, 14, mat=PINTADO, a=4)
    M.tubo("objeto", ce, c + Z * .82, c + Z * .86, .245, .245, 14, mat=ACERO)
    M.pon("objeto", ce, np.vstack([c + Z * .84, [c + Z * .84 + np.array([math.cos(q), math.sin(q), 0]) * .23 for q in np.linspace(0, 2 * math.pi, 13)[:-1]]]), Z, np.zeros((13, 2)), [(0, k + 1, (k + 1) % 12 + 1) for k in range(12)], mat=HIERRO, ao=40)
    C["postes"].append((c[0], c[1], .22, .85, 2))


def bolardo(M, C, c):
    ce = celda(c[0], c[1], "mue", 40., 100.)
    M.sombra(c[0], c[1], c[2], .04, .04, fuerza=.7, borde=.2)
    M.tubo("objeto", ce, c, c + Z * .86, .055, .05, 10, mat=HIERRO)
    M.tubo("objeto", ce, c + Z * .70, c + Z * .76, .062, .062, 10, mat=ACERO)
    M.tubo("objeto", ce, c + Z * .86, c + Z * .92, .062, .03, 10, mat=HIERRO)
    C["postes"].append((c[0], c[1], .06, .9, 2))


def contenedor(M, C, c, t, n, color):
    ce = celda(c[0], c[1], "mue", 40., 130.)
    P = lambda x, y, z: c + t * x + n * y + Z * z  # noqa: E731
    M.sombra(c[0], c[1], c[2], .72, .50, t=t, fuerza=.85, borde=.35)
    M.caja("objeto", ce, P(0, 0, .72), t * .72, n * .50, Z * .55, mat=PINTADO, a=color)
    M.caja("objeto", ce, P(0, -.03, 1.36), t * .76, n * .52, Z * .10, mat=PINTADO, a=color)
    M.caja("objeto", ce, P(0, .30, 1.28), t * .74, n * .30, Z * .06, mat=PINTADO, a=color)
    for x in (-.5, .5):
        for y in (-.35, .35):
            M.caja("objeto", ce, P(x, y, .08), t * .05, n * .08, Z * .08, mat=HIERRO)


def semaforo(M, C, c, mira, otro=None):
    """Poste con una cabeza por cada sentido. mira = hacia donde apunta la luz."""
    ce, lu = celda(c[0], c[1], "sem", 40., 210.), celda(c[0], c[1], "luz", 60., 1e9)
    M.sombra(c[0], c[1], c[2], .05, .05, fuerza=.7, borde=.25)
    M.tubo("objeto", ce, c, c + Z * 3.5, .06, .05, 8, mat=HIERRO)
    for v in (mira, otro):
        if v is None:
            continue
        v = np.asarray(v, np.float64)
        e = np.cross(Z, v)
        q = c + v * .20 + Z * 2.95
        M.caja("objeto", ce, q, e * .15, v * .11, Z * .44, mat=HIERRO)
        for k, z in enumerate((.29, 0., -.29)):
            o = q + v * .115 + Z * z
            a = np.linspace(0, 2 * math.pi, 13)[:-1]
            p = o + np.outer(np.cos(a), e) * .10 + np.outer(np.sin(a), Z) * .10
            M.pon("luz", lu, np.vstack([o, p]), v, np.zeros((13, 2)), [(0, i + 1, (i + 1) % 12 + 1) for i in range(12)], mat=AMBAR_INT, a=k)
            # visera
            for i in range(7):
                a0, a1 = math.pi * i / 7, math.pi * (i + 1) / 7
                s0, s1 = e * math.cos(a0) * .115 + Z * math.sin(a0) * .115, e * math.cos(a1) * .115 + Z * math.sin(a1) * .115
                for g in (1., -1.):
                    M.quad("objeto", ce, [o + s0, o + s1, o + s1 + v * .13, o + s0 + v * .13], [(0, 0), (.1, 0), (.1, .1), (0, .1)], (s0 + s1) / np.linalg.norm(s0 + s1) * g, mat=HIERRO)
    C["postes"].append((c[0], c[1], .07, 3.5, 2))


def semaforos(M, C):
    V = {k: q for k, q in T.CALLES.items() if q["eje"] == "V"}
    H = {k: q for k, q in T.CALLES.items() if q["eje"] == "H"}
    P = C["P"]
    li = np.stack([P["x"], P["y"]], 1)[::12]
    n_ = 0
    for kv, v in V.items():
        for kh, h in H.items():
            if not (v["a"] <= h["p"] <= v["b"] and h["a"] <= v["p"] <= h["b"]) or (kv, kh) == ("fuente", "estacion"):
                continue
            for sx in (-1, 1):
                for sy in (-1, 1):
                    if (kv, sx) in (("avenida", -1), ("contraria", 1)):
                        x = v["p"] + sx * (v["hw"] + .7)
                    else:
                        x = v["p"] + sx * (v["hw"] + 1.0)
                    c = np.array([x, h["p"] + sy * (h["hw"] + 2.6), CURB])
                    i = int(np.argmin(np.hypot(P["x"] - c[0], P["y"] - c[1])))   # por dentro de una curva el bordillo se come la esquina: el poste, a mas de 2 m de la calzada
                    m = np.array([P["x"][i], P["y"][i]])
                    lado = c[:2] - m
                    d = float(np.hypot(*lado))
                    q = float(min(np.hypot(*(S.borde(P, np.array([P["s"][i]]), l)[0] - m)) for l in (-1., 1.)))
                    if d < q + 2.3:
                        c[:2] = m + lado / max(d, 1e-3) * (q + 2.3)
                    if np.min(np.hypot(li[:, 0] - c[0], li[:, 1] - c[1])) < 60:
                        semaforo(M, C, c, (0, -1., 0) if sx > 0 else (0, 1., 0), (1., 0, 0) if sy > 0 else (-1., 0, 0))
                        n_ += 1
    return n_


def muebles(M, C):
    """A lo largo del circuito, donde hay acera: marquesinas, carteles, bancos, papeleras y contenedores."""
    P = C["P"]
    L = P["L"]
    r = np.random.default_rng(77)
    cual = np.interp(np.arange(0, L, 1.), P["s"], P["cual"]).round().astype(int)
    curva = np.abs(np.interp(np.arange(0, L, 1.), P["s"], P["k"])) > 1 / 90
    libre = {l: ~C["abierto"][l] for l in (-1., 1.)}
    puestos = {-1.: [], 1.: []}

    def vale(s, l, m, sep):
        i = np.arange(int(s - m), int(s + m) + 1) % int(L)
        return bool(libre[l][i].all() and not curva[i].any()) and all(abs((s - q + L / 2) % L - L / 2) > sep + w for q, w in puestos[l])
    n = 0
    for s in np.arange(96., L - 60, 61.):                            # marquesinas y carteles sueltos, alternos
        l = 1. if n % 3 != 1 else -1.
        for d in (0, 7, -7, 14, -14):
            if vale(s + d, l, 9, 9):
                s += d
                break
        else:
            continue
        if cual[int(s)] in (4,):
            continue
        if n % 2 == 0:
            marquesina(M, C, s, l, n * 7)
            puestos[l].append((s, 4.))
        else:
            c, t, q = marcos(M, C, s, l, 1.25)
            ce, lu = celda(c[0], c[1], "mue", 40., 150.), celda(c[0], c[1], "luz", 60., 1e9)
            cartel(M, ce, lu, c, q, -t, n * 7 + 3, z=.62)
            C["postes"].append((c[0], c[1], .35, 2.4, 2))
            puestos[l].append((s, 2.))
        n += 1
    for l in (-1., 1.):
        for s in np.arange(20., L, 13.):
            s = s + r.uniform(-3, 3)
            if not vale(s, l, 3, 3.5):
                continue
            q = r.random()
            c, t, m = marcos(M, C, s, l, 1.55 if q < .45 else .75)
            puestos[l].append((s, 1.2))
            if l < 0 and (s > L - 16 or s < 24):                         # el sitio de la azafata: que desde el coche no la tape nada
                continue
            if any(l == q and a - 2.5 < s < b + 2.5 for a, b, q, *_ in PUBLICO):
                continue
            if q < .30:
                banco(M, C, c, t, m)
            elif q < .42:
                banco(M, C, c, t, m)
                papelera(M, C, marcos(M, C, s + 1.5, l, .8)[0])
            elif q < .60:
                papelera(M, C, c)
            elif q < .70 and cual[int(s) % int(L)] not in (0, 5):
                for i in range(3):
                    contenedor(M, C, marcos(M, C, s + i * 1.65 - 1.6, l, 1.0)[0], t, m, (4, 5, 6)[i])
    # bolardos en las esquinas de dentro de cada curva cerrada
    for a, b, l in S.esquinas_interiores(P):
        for s in np.arange(a + 1, b, 1.7):
            c = marcos(M, C, s, l, 1.35)[0]
            bolardo(M, C, c)
    return n


# ------------------------------------------------------------------ el publico, detras de sus vallas
# desde, hasta (metros del circuito), lado, metros de la valla al bordillo, fondo del recinto
PUBLICO = ((6., 52.5, 1., 2.35, 4.3), (936., 962., 1., 2.2, 3.4), (1198., 1232., -1., 3.6, 3.2), (2321.5, 2384., -1., 3.05, 2.2))


def valla_publico(M, C, a, b, n, color):
    """Valla de acero de 2,3 m con sus barrotes y sus pies; con lona si color no es None. a, b = extremos en el suelo; n = hacia la calle."""
    ce = celda(a[0], a[1], "pub", 40., 95.)
    lona = celda(a[0], a[1], "publ", 40., 260.)
    d = b - a
    w = np.linalg.norm(d)
    t = d / w
    P = lambda x, y, z: a + t * x + n * y + Z * z  # noqa: E731
    for z in (1.08, .20):
        M.caja("objeto", lona if z > 1 else ce, P(w / 2, 0, z), t * (w / 2 - .02), n * .017, Z * .017, mat=ACERO)
    for x in (.03, w - .03):
        M.caja("objeto", ce, P(x, 0, .55), t * .017, n * .017, Z * .54, mat=ACERO)
        M.caja("objeto", ce, P(x + (.12 if x < 1 else -.12), 0, .02), t * .02, n * .30, Z * .02, mat=ACERO)
    if color is None:
        for i in range(1, 15):
            x = .03 + (w - .06) * i / 15
            barra(M, ce, P(x, 0, .20), P(x, 0, 1.08), .014, n, ACERO)
    else:
        for q in (1., -1.):
            M.quad("objeto", lona, [P(.05, .02 * q, .24), P(w - .05, .02 * q, .24), P(w - .05, .02 * q, 1.03), P(.05, .02 * q, 1.03)], [(0, 0), (w, 0), (w, .8), (0, .8)], n * q, mat=PINTADO, a=color)
    M.sombra(*P(w / 2, 0, 0), w / 2, .03, t=t, fuerza=.45, borde=.18)


def publico(M, C):
    """Las vallas (que en la fisica son un muro) y el sitio de cada persona: x, y, z, rumbo, azar, fila, paraguas, talla."""
    r = np.random.default_rng(12)
    gente, n_ = [], 0
    po = np.array([(q[0], q[1], q[2]) for q in C["postes"]], float)
    for s0, s1, l, den, fondo in PUBLICO:
        m = max(1, int(round((s1 - s0) / 2.32)))
        S_ = np.linspace(s0, s1, m + 1)
        pt = [marcos(M, C, s, l, den) for s in S_]
        tr = [marcos(M, C, s, l, den + fondo)[0] for s in (s0, s1)]
        for i in range(m):
            a, b = pt[i][0], pt[i + 1][0]
            valla_publico(M, C, a, b, pt[i][2], (3, 3, None, 1, 2, 2, None, 1)[i % 8])
            q = (b, a) if l > 0 else (a, b)
            C["muros"].append((*q[0][:2], *q[1][:2], 1.12, 1))
            n_ += 1
        for e, (c, t, q) in enumerate((pt[0], pt[-1])):                 # los dos costados del recinto
            f = tr[e]
            k = max(1, int(round(np.linalg.norm(f - c) / 2.2)))
            fuera = t * (-1. if e == 0 else 1.)
            for j in range(k):
                a, b = c + (f - c) * j / k, c + (f - c) * (j + 1) / k
                valla_publico(M, C, a, b, fuera, None)
                q2 = (a, b) if (b - a)[0] * fuera[1] - (b - a)[1] * fuera[0] < 0 else (b, a)          # el lado libre queda a la derecha
                C["muros"].append((*q2[0][:2], *q2[1][:2], 1.12, 1))
        for fila, (dd, sep, hay) in enumerate(((.45, .66, .82), (1.02, .74, .62), (1.65, .9, .34), (2.35, 1.3, .22))):
            if dd > fondo - .5:
                continue
            s = s0 + .5 + r.uniform(0, .4)
            while s < s1 - .45:
                corro = .72 + .42 * math.sin(s * .55 + fila) * math.sin(s * .21 + 1.3)          # unos mas juntos, y huecos
                if r.random() < hay * corro:
                    c, t, q = marcos(M, C, s, l, den + dd + r.uniform(-.06, .12))
                    if np.hypot(po[:, 0] - c[0], po[:, 1] - c[1]).min() > .55:
                        h = math.atan2(q[0], q[1]) + r.normal(0, .22 if fila < 2 else .5)
                        gente.append((c[0], c[1], c[2], h, r.random(), fila, float(r.random() < (.22 if fila == 0 else .46)), r.uniform(.93, 1.05)))
                        M.sombra(c[0], c[1], c[2], .13, .11, fuerza=.75, borde=.34)
                s += sep * r.uniform(.8, 1.35)
    C["publico"] = np.array(gente, np.float32)
    print("  vallas de publico %d, personas %d" % (n_, len(gente)))


# ------------------------------------------------------------------ podio de la salida
def podio(M, C):
    """La isleta de la salida, a la izquierda del coche: tarima baja con alfombra, dos torres de luz y banderolas. En ella espera la azafata, en (-7.4, y0 + 6): pasada la linea, para verla entera desde el coche parado (el pilar del portico esta en x = -6.4)."""
    y0 = float(C["P"]["y"][0])
    ce, lu = ("podio", (0., 0.)), ("podioluz", (0., 0.))
    c = np.array([-7.7, y0 + 6., CURB])
    M.sombra(c[0], c[1], c[2], 1.55, 2.3, fuerza=.8, borde=.3)
    for h, a, b in ((.09, 1.55, 2.3), (.18, 1.35, 2.1)):
        M.caja("objeto", ce, c + Z * (h - .045), np.array([a, 0, 0]), np.array([0, b, 0]), Z * .045, mat=PINTADO, a=0)
    M.quad("objeto", ce, [c + (-1.25, -2.0, .182), c + (1.25, -2.0, .182), c + (1.25, 2.0, .182), c + (-1.25, 2.0, .182)], [(0, 0), (2.5, 0), (2.5, 4), (0, 4)], Z, mat=LONA, a=7)
    for x0, y, x1, y1 in ((-1.36, -2.11, 1.36, -2.11), (1.36, -2.11, 1.36, 2.11), (1.36, 2.11, -1.36, 2.11), (-1.36, 2.11, -1.36, -2.11)):
        p, q = c + (x0, y, .10), c + (x1, y1, .10)
        nn = np.array([y1 - y, -(x1 - x0), 0.])
        nn /= np.linalg.norm(nn)
        M.quad("luz", lu, [p, q, q + Z * .05, p + Z * .05], [(0, 0), (1, 0), (1, 1), (0, 1)], nn, mat=1, a=16)
    for y in (-2.75, 2.75):
        p = c + (-1.9, y, 0.)
        for dx in (-.14, .14):
            for dy in (-.14, .14):
                M.tubo("objeto", ce, p + (dx, dy, 0), p + (dx, dy, 3.6), .02, .02, 6, mat=ACERO)
        for k in range(9):
            for (ax, ay, bx, by) in ((-1, -1, 1, -1), (1, -1, 1, 1), (1, 1, -1, 1), (-1, 1, -1, -1)):
                M.tubo("objeto", ce, p + (ax * .14, ay * .14, k * .4), p + (bx * .14, by * .14, k * .4 + .4), .010, .010, 4, mat=ACERO)
        for k in range(2):
            q = p + (.22, (k - .5) * .42 * (1 if y < 0 else 1), 3.35)
            d = np.array([.82, -.30 * np.sign(y), -.50])
            d /= np.linalg.norm(d)
            e = np.cross(d, Z)
            e /= np.linalg.norm(e)
            v = np.cross(e, d)
            M.caja("objeto", ce, q, e * .17, v * .13, d * .07, mat=HIERRO)
            M.quad("luz", lu, [q + d * .072 - e * .15 - v * .11, q + d * .072 + e * .15 - v * .11, q + d * .072 + e * .15 + v * .11, q + d * .072 - e * .15 + v * .11], [(0, 0), (1, 0), (1, 1), (0, 1)], d, mat=1, a=200)
    M.extra += [(*(c + (-1.2, y, 3.3)), 2, 1., .90, .76, 11.) for y in (-2.4, 2.4)]
    C["podio"] = dict(x=float(c[0] + .3), y=float(c[1]), z=float(c[2] + .182), mira=122.)


# ------------------------------------------------------------------ palmeras
def palmera(M, c, alto, r):
    x, y = c[0], c[1]
    tr, ho = celda(x, y, "pal", 40., 420.), celda(x, y, "hoj", 40., 420.)
    inc, a0 = r.uniform(.0, .10), r.uniform(0, 6.28)
    eje = lambda u: np.array([x + math.cos(a0) * inc * alto * u * u, y + math.sin(a0) * inc * alto * u * u, c[2] + alto * u])  # noqa: E731
    n = 9
    for i in range(n):
        u0, u1 = i / n, (i + 1) / n
        g = lambda u: .19 - .05 * u + .10 * math.exp(-u * 9) + .05 * math.exp(-((u - 1) * 7) ** 2)  # noqa: E731
        M.tubo("objeto", tr, eje(u0), eje(u1), g(u0), g(u1), 10, mat=TRONCO)
    # alcorque: un marco de granito y tierra dentro
    M.quad("objeto", tr, [(x - .52, y - .52, c[2] + .006), (x + .52, y - .52, c[2] + .006), (x + .52, y + .52, c[2] + .006), (x - .52, y + .52, c[2] + .006)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 0, 1), mat=TRONCO)
    for dx, dy in ((.56, 0.), (-.56, 0.), (0., .56), (0., -.56)):
        M.caja("objeto", tr, (x + dx, y + dy, c[2] + .010), (.06 if dx else .62, 0, 0), (0, .06 if dy else .50, 0), (0, 0, .016), mat=HORMIGON)
    p0 = eje(1.)
    for k in range(30):
        az = k * 2.39996 + r.uniform(-.15, .15)
        sube = 1.15 - 1.75 * (k / 30) + r.uniform(-.1, .1)            # las de dentro, tiesas; las de fuera, caidas
        L = r.uniform(2.3, 3.0) * (1 - .18 * (k < 5))
        d = np.array([math.cos(az), math.sin(az), 0.])
        e = np.array([-d[1], d[0], 0.])
        pts, tan = [p0 + d * .10], []
        m = 9
        ang = sube
        for i in range(m):
            q = np.cos(ang) * d + np.sin(ang) * Z
            tan.append(q)
            pts.append(pts[-1] + q * L / m)
            ang -= .235 + .05 * i * .5
        pts = np.array(pts)
        pos, nrm, uv, tri = [], [], [], []
        for i in range(m):
            for j in range(2):
                u = (i + .5 * j + .25) / m
                b0 = pts[i] + (pts[i + 1] - pts[i]) * (.5 * j)
                b1 = pts[i] + (pts[i + 1] - pts[i]) * (.5 * j + .34)
                lar = .62 * math.sin(math.pi * min(1., u * .86 + .12)) ** .7 * (L / 2.7)
                up = np.cross(e, tan[i])
                up = up if up[2] > 0 else -up
                for s in (-1., 1.):
                    w = e * s * lar * .88 + tan[i] * lar * .50 - up * lar * .24 - Z * lar * .10
                    o = len(pos)
                    pos += [b0, b1, b1 + w]
                    nn = np.cross(b1 - b0, w)
                    nn = nn / max(np.linalg.norm(nn), 1e-9)
                    nn = nn if nn @ up > 0 else -nn
                    nrm += [nn] * 3
                    uv += [(u, 0), (u, 0), (u, 1)]
                    tri.append((o, o + 1, o + 2))
        pos, nrm = np.array(pos), np.array(nrm)
        tono = int(r.integers(0, 255))
        for s in (1.,):
            M.pon("reja", ho, pos, nrm * s, uv, tri, mat=PALMA, a=tono, b=int(min(255, 255 * alto / 12)))
        M.tubo("objeto", ho, pts[0], pts[3], .030, .016, 4, mat=PALMA, a=0)
    for k in range(9):                                               # faldon de hojas secas
        az = r.uniform(0, 6.28)
        d = np.array([math.cos(az), math.sin(az), 0.])
        M.tubo("objeto", tr, p0 + d * .10 - Z * .05, p0 + d * .42 - Z * r.uniform(.5, .9), .035, .008, 4, mat=TRONCO)


def palmeras(M, C):
    r = np.random.default_rng(5)
    q = [a for a in C["arboles"] if a["tipo"] == "palmera"]
    for a in q:
        palmera(M, np.array([a["x"], a["y"], a["z"]]), a["alto"] * .82, r)
    return len(q)


# ------------------------------------------------------------------ coches aparcados
MEDIDAS = {0: (4.75, 1.92), 1: (4.69, 1.85), 2: (5.68, 2.03)}            # largo y ancho de cada modelo de aparcados.pack: Model Y, Model 3, Cybertruck

COLORES = (0, 0, 0, 1, 2, 2, 3, 3, 4, 4, 5, 6)                         # blanco, gris oscuro, negro, azul, rojo, plata y granate: PINTURAS_AP de aparcados.wgsl


def aparcados(M, C):
    """En las calles cortadas que se ven desde el circuito y en la otra calzada de la avenida: junto al bordillo derecho, mirando hacia donde circulan."""
    P = C["P"]
    li = np.stack([P["x"], P["y"]], 1)[::4]
    va = np.array([v["p0"] for v in C["vallas"]], float)
    r = np.random.default_rng(41)
    filas = []
    for k, v in T.CALLES.items():
        V = v["eje"] == "V"
        cruces = [(q["p"], q["hw"]) for q in T.CALLES.values() if q["eje"] != v["eje"] and q["a"] <= v["p"] <= q["b"]]
        lados = {"avenida": (1,), "contraria": (-1,)}.get(k, (-1, 1))
        for l in lados:                                                  # l = +1: lado de X (o Y) mayor
            t = v["a"] + 6
            while t < v["b"] - 6:
                t += r.uniform(5.9, 6.7) + (r.uniform(4, 14) if r.random() < .16 else 0)
                if r.random() < .22 or any(abs(t - c) < h + 8.5 for c, h in cruces):
                    continue
                m = int(r.choice([0, 0, 0, 1, 1, 1, 1, 2], 1)[0])
                largo, ancho = MEDIDAS[m]
                e = v["p"] + l * (v["hw"] - .28 - ancho / 2 - r.uniform(0, .12))
                x, y = (e, t) if V else (t, e)
                d = np.hypot(li[:, 0] - x, li[:, 1] - y).min()
                if d < 10.5 or d > 100 or x > 530 or math.hypot(x - T.GLORIETA["x"], y - T.GLORIETA["y"]) < T.GLORIETA["fuera"] + 9:
                    continue
                if np.hypot(va[:, 0] - x, va[:, 1] - y).min() < 5.5:
                    continue
                # derecha de la marcha: en una calle V, el lado de X mayor va al norte; en una H, el de Y menor va al este
                h = (0. if l > 0 else math.pi) if V else (math.pi / 2 if l < 0 else -math.pi / 2)
                h += r.normal(0, .012)
                if m != 2:
                    r.choice(10)                                      # se gasta el mismo azar que antes: los sitios no cambian, y con ellos vale la luz ya calculada
                filas.append((x, y, 0., h, m, 7 if m == 2 else COLORES[int(hash1(len(filas) * 77 + 5) * len(COLORES))], r.random(), 0.))
                c, s = math.cos(h), math.sin(h)
                D, U = np.array([c, -s]), np.array([s, c])               # derecha y delante
                M.sombra(x, y, 0., ancho / 2 - .16, largo / 2 - .25, t=(c, -s), fuerza=.93, borde=.38)
                a, b = ancho / 2 - .03, largo / 2 - .02
                q = [np.array([x, y]) + D * i * a + U * j * b for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                for i in range(4):
                    C["muros"].append((*q[i], *q[(i + 1) % 4], 1.40, 3))
    C["aparcados"] = np.array(filas, np.float32)
    return len(filas)


def todo(M, C):
    print("  balcones %d, toldos %d, semaforos %d, marquesinas y carteles %d, palmeras %d" % (balcones(M, C), toldos(M, C), semaforos(M, C), muebles(M, C), palmeras(M, C)))
    podio(M, C)
    publico(M, C)
    trastos.rotonda(M, C)
    trastos.trastos(M, C)
    trastos.terrazas(M, C)
    print("  coches aparcados", aparcados(M, C))
