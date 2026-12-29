# -*- coding: utf-8 -*-
"""La mascota, segunda mitad: de la funda cosida (rex.py cose) a rex.pack. PY = python -I (con numpy, scipy y numba)

    PY rex_pinta.py corta OBRA                                  OBRA\\baja.npz: la malla del juego, una zapatilla, un diente, una garra y la tarjeta de la cara
    blender --background --factory-startup --python rex_uv.py -- OBRA        OBRA\\uv.npz
    PY rex_pinta.py pinta OBRA [lado=2048] CARA.png             OBRA\\malla.npz, meta.json, dib_color, dib_relieve, dib_orm
    blender --background --factory-startup --python azafata.py -- OBRA       OBRA\\ao.npy
    PY rex_pinta.py junta OBRA CARPETA                          CARPETA\\rex.pack

Los dibujos son funciones del sitio: cada punto de la textura sabe donde cae en la forma lisa y de ahi sale su color. El relieve sale de la tela cosida, que tiene seis veces mas puntos que la malla del juego.
Vertice de 40 bytes, como el de la azafata. color: sitio en la ventanilla (rojo y verde), cuanto tiembla con el aire (azul). Textura de color: su cuarto canal es cuanta luz deja pasar la tela.
orm: oclusion de las arrugas, aspereza, ventanilla.
"""
import json
import math
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import rex as X  # noqa: E402
import numpy as np  # noqa: E402
from numba import njit, prange  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

st = X.st
FUNDA, ZAPATO, DIENTE, GARRA, TARJETA, PUA = range(6)
CARTA, OJOS = (.34, .32), .0389                                                         # ancho y alto de la tarjeta de la cara, en metros
TOBILLO = (.171, 0., -.006)
GIRA_PIE = math.radians(9)


# ---------------------------------------------------------------- huesos
def _huesos():
    yl = lambda z: float(X.lomo_cola(np.array([z]))[0][0])
    b = [("cadera", 0, .92, .02), ("tronco", 0, 1.10, .045), ("pecho", 0, 1.32, .06), ("cuello", 0, 1.56, .09), ("cabeza", 0, 1.93, .08), ("quijada", 0, 1.90, .14)]
    b += [("cola%d" % (k + 1), 0, yl(z), z) for k, z in enumerate((-.22, -.46, -.69, -.91, -1.11, -1.29))]
    for l, s in (("i", 1), ("d", -1)):
        b += [("muslo_" + l, s * .17, .84, .01), ("pierna_" + l, s * .200, .47, .045), ("pie_" + l, s * .171, .09, -.006), ("punta_" + l, s * .185, .025, .100)]
        b += [("brazo_" + l, s * .262, 1.375, .185), ("codo_" + l, s * .352, 1.232, .352), ("mano_" + l, s * .312, 1.232, .500)]
    b += [("hombro_" + l, s * .262, 1.375, .185) for l, s in (("i", 1), ("d", -1))]                # gira la mitad que el brazo: sin el, la tela se chafa al levantarlo
    return [q[0] for q in b], np.array([q[1:] for q in b], float)


HUESOS, REPOSO = _huesos()
N_ = {k: i for i, k in enumerate(HUESOS)}
COLA_Z = [REPOSO[N_["cola%d" % k], 2] for k in range(1, 7)]


AXILA = 260      # cuantas veces se reparte con los vecinos


def pesos(p, q):
    """Que hueso manda en cada punto de la funda (forma lisa), repartido con los vecinos para que la tela doble en blando."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax, n = np.abs(x), len(p)
    W = np.zeros((n, len(HUESOS)))
    dq, db = X.dist(p, 5), X.dist(p, 2)
    # el brazo: por el sitio de su eje que tiene mas cerca
    E = X.T_BRAZO[:, :3]
    l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(E, axis=0), axis=1))]
    t = l[cKDTree(E).query(np.c_[ax, y, z])[1]] / l[-1]
    dedo = (z > .575) & (db < .02) & (y < 1.36)
    t = np.where(dedo, 1., t)
    fuera = (1 - st(.010, .030, db)) * (ax > .18)
    br, br2 = st(.02, .24, t) * fuera, st(.18, .44, t) * fuera
    # la cola
    c = [st(k + .10, k - .10, z) for k in COLA_Z] + [np.zeros(n)]
    c[0] = c[0] * np.maximum(st(.58, .70, y), st(-.36, -.44, z))
    # las piernas
    izq = st(-.05, .05, x)
    ps = st(.94, .60, y - .10 * st(.20, .40, ax)) * (1 - c[0])
    ro, pi = st(.57, .39, y), st(.184, .146, y)
    # el tronco y el cuello
    t1, t2, t3 = st(.96, 1.20, y), st(1.18, 1.44, y), st(1.42, 1.68, y)
    ca = st(1.70, 2.00, y)
    qu = st(.17, .36, z) * (1 - st(.012, .035, dq))
    res = (1 - br) * (1 - c[0]) * (1 - ps)
    W[:, N_["cadera"]] = res * (1 - t1)
    W[:, N_["tronco"]] = res * (t1 - t2)
    W[:, N_["pecho"]] = res * (t2 - t3)
    W[:, N_["cuello"]] = res * (t3 - ca) * (1 - qu)
    W[:, N_["cabeza"]] = res * ca * (1 - qu)
    W[:, N_["quijada"]] = res * t3 * qu
    for k in range(6):
        W[:, N_["cola%d" % (k + 1)]] = (1 - br) * (c[k] - np.minimum(c[k + 1], c[k]))
    for s, m in (("i", izq), ("d", 1 - izq)):
        W[:, N_["muslo_" + s]] = (1 - br) * ps * m * (1 - ro)
        W[:, N_["pierna_" + s]] = (1 - br) * ps * m * ro * (1 - pi)
        W[:, N_["pie_" + s]] = (1 - br) * ps * m * ro * pi
        lado = (x > 0) if s == "i" else (x <= 0)
        b = br2 * lado
        co, ma = st(.44, .62, t), st(.80, .92, t)
        W[:, N_["hombro_" + s]] = (br - br2) * lado
        W[:, N_["brazo_" + s]] = b * (1 - co)
        W[:, N_["codo_" + s]] = b * co * (1 - ma)
        W[:, N_["mano_" + s]] = b * co * ma
    ar = X.aristas(q)
    gr = np.bincount(ar.ravel(), minlength=n)[:, None]
    for _ in range(10):
        W = .5 * W + .5 * (X.suma(ar[:, 0], W[ar[:, 1]], n) + X.suma(ar[:, 1], W[ar[:, 0]], n)) / np.maximum(gr, 1)
    # alrededor del hombro, mucho mas blando: al levantar el brazo, la axila se estira y no se pellizca
    m = np.exp(-(np.sqrt((ax - .262) ** 2 + (y - 1.375) ** 2 + (z - .185) ** 2) / .15) ** 2)[:, None]
    for _ in range(40):
        W = W + m * .5 * ((X.suma(ar[:, 0], W[ar[:, 1]], n) + X.suma(ar[:, 1], W[ar[:, 0]], n)) / np.maximum(gr, 1) - W)
    # y la axila, mucho mas aun: el brazo en alto la abre del todo, y si pasa de tronco a brazo en pocos centimetros se rasga en picos
    m = np.exp(-(np.sqrt((ax - .31) ** 2 + ((y - 1.23) / 1.25) ** 2 + (z - .235) ** 2) / .15) ** 2)
    s, nu = np.flatnonzero(m > .02), np.full(n, -1)
    nu[s] = np.arange(len(s))
    e = nu[ar[(nu[ar] >= 0).all(1)]]
    k = np.flatnonzero(W[s].max(0) > 1e-4)
    V, o, gr = W[np.ix_(s, k)], m[s][:, None], np.bincount(e.ravel(), minlength=len(s))[:, None]
    for _ in range(AXILA):
        V = V + o * .5 * ((X.suma(e[:, 0], V[e[:, 1]], len(s)) + X.suma(e[:, 1], V[e[:, 0]], len(s))) / np.maximum(gr, 1) - V)
    W[np.ix_(s, k)] = V
    # y solo caben cuatro huesos por punto: aqui la cadera cuenta como tronco y el codo como brazo, que casi giran igual
    for l in "id":
        co, bz = W[:, N_["codo_" + l]].copy(), N_["brazo_" + l]
        f = st(.02, .20, W[:, N_["tronco"]] + W[:, N_["pecho"]]) * (m > .02)
        W[:, bz] += f * co
        W[:, N_["codo_" + l]] -= f * co
    f = st(.0, .06, sum(W[:, N_[k + l]] for k in ("hombro_", "brazo_") for l in "id")) * W[:, N_["cadera"]]
    W[:, N_["tronco"]] += f
    W[:, N_["cadera"]] -= f
    return W


def cuatro(W):
    i = np.argsort(-W, 1)[:, :4]
    w = np.take_along_axis(W, i, 1)
    return i, w / w.sum(1, keepdims=True)


# ---------------------------------------------------------------- la zapatilla izquierda: lona, puntera y suela de goma, cordones
PLANTA = X.curva([(-.066, .000, .0335), (-.030, .000, .0350), (.020, .002, .0350), (.070, .005, .0420), (.115, .003, .0470), (.155, -.004, .0425), (.180, -.009, .0330)], 60)      # z, x, medio ancho
ALTO = np.array([(-.110, .104), (-.070, .104), (-.030, .100), (.010, .098), (.040, .092), (.070, .077), (.100, .063), (.130, .055), (.165, .050), (.220, .042)])
CORDON = [(.040, .094), (.056, .087), (.072, .0785), (.088, .0705), (.104, .0640)]


@njit(cache=True, fastmath=True)
def _calcetin(x, y, z):
    t = min(1., max(0., (y - .060) / .190))
    return math.sqrt(x * x + (y - .060 - .190 * t) ** 2 + (z + .030 - .024 * t) ** 2) - .0375 - .004 * t


@njit(cache=True, fastmath=True)
def _zapato1(x, y, z, PL, AL, CO, fino):
    d2 = 1e9
    for i in range(len(PL)):
        q = math.sqrt((x - PL[i, 1]) ** 2 + (z - PL[i, 0]) ** 2) - PL[i, 2]
        d2 = min(d2, q)
    h = AL[-1, 1]
    for i in range(len(AL) - 1):
        if z <= AL[i + 1, 0]:
            u = min(1., max(0., (z - AL[i, 0]) / (AL[i + 1, 0] - AL[i, 0])))
            h = AL[i, 1] + u * (AL[i + 1, 1] - AL[i, 1])
            break
    sube = 1.1 * max(0., z - .125) ** 2
    y = y - sube
    # la suela
    r = .007
    a, b = d2 - .0055 + r, abs(y - .0155) - .0155 + r
    s = min(max(a, b), 0.) + math.sqrt(max(a, 0.) ** 2 + max(b, 0.) ** 2) - r
    if fino:
        s += .0007 * (abs(y - .021) < .0012)                                 # la raya de la goma
    # la lona: se cierra segun sube, y arriba la corta el empeine, redondeado
    v = d2 + .0025 + .30 * max(0., y - .030)
    if fino:
        v -= .0022 * min(1., max(0., (z - .128) / .003)) * min(1., max(0., (.050 - y) / .003))      # la puntera de goma
    k = .034
    e = max(k - abs(v - (y - h)), 0.) / k
    u = max(max(v, y - h) + e * e * e * k / 6, .014 - y)
    if fino:
        for i in range(len(CO)):
            zz, t = CO[i, 0], min(.021, max(-.021, x - .002))
            q = math.sqrt((x - .002 - t) ** 2 + (y - CO[i, 1] + 6. * t * t) ** 2 + ((z - zz) * .8) ** 2) - .0042
            u = min(u, q)
    e = max(.004 - abs(s - u), 0.) / .004
    s = min(s, u) - e * e * e * .004 / 6
    # el calcetin: sale de la zapatilla y se mete en la pernera
    b = _calcetin(x, y + sube, z)
    if fino:
        b += .0005 * math.cos(math.atan2(x, z + .026) * 34)
    e = max(.005 - abs(s - b), 0.) / .005
    return min(s, b) - e * e * e * .005 / 6


@njit(cache=True, fastmath=True, parallel=True)
def _zapatov(p, PL, AL, CO, fino):
    o = np.empty(len(p))
    for i in prange(len(p)):
        o[i] = _zapato1(p[i, 0], p[i, 1], p[i, 2], PL, AL, CO, fino)
    return o


@njit(cache=True, fastmath=True, parallel=True)
def _varios_c(p):
    o = np.empty(len(p))
    for i in prange(len(p)):
        o[i] = _calcetin(p[i, 0], p[i, 1], p[i, 2])
    return o


def zapato(p, fino=False):
    return _zapatov(np.ascontiguousarray(p, dtype=np.float64), PLANTA, ALTO, np.array(CORDON), bool(fino))


def malla_zapato(h):
    a = [np.arange(*r, h) for r in ((-.075, .080), (-.012, .300), (-.125, .245))]
    g = np.stack(np.meshgrid(*a, indexing="ij"), -1)
    D = zapato(g.reshape(-1, 3)).reshape(g.shape[:3]).astype(np.float32)
    v, q = X.mayor(*X.red(D, *a))
    ar = X.aristas(q)
    gr = np.bincount(ar.ravel(), minlength=len(v)).astype(float)[:, None]
    d = lambda p, _: zapato(p)
    for _ in range(5):
        m = (X.suma(ar[:, 0], v[ar[:, 1]], len(v)) + X.suma(ar[:, 1], v[ar[:, 0]], len(v))) / gr
        n = X.grad(v, d=d, e=6e-4)
        u = m - v
        v = v + .5 * (u - n * np.einsum("ij,ij->i", u, n)[:, None])
        v = v - n * zapato(v)[:, None]
    if np.einsum("ij,ij->i", X.normales(v, q), X.grad(v, d=d, e=6e-4)).mean() < 0:
        q = q[:, ::-1]
    return v, q


def cono(largo, a0, b0, curva, vueltas=7, lados=9, punta=.72):
    """Un cono de tela relleno: a lo largo de +Y, ancho a0 en X y b0 en Z, doblado hacia -Z."""
    v, q = [], []
    for i in range(vueltas + 1):
        t = i / vueltas
        r = (1 - t ** 1.6) ** punta * (1 + .10 * math.sin(math.pi * min(1, t * 1.6)))
        for k in range(lados):
            f = 2 * math.pi * k / lados
            v.append((a0 * r * math.cos(f), largo * t, b0 * r * math.sin(f) - curva * t * t))
    for i in range(vueltas):
        for k in range(lados):
            a, b = i * lados + k, i * lados + (k + 1) % lados
            q.append((a, a + lados, b + lados, b))
    return np.array(v), np.array(q)


DIENTE1 = dict(largo=.050, a0=.0185, b0=.0125, curva=.006)
GARRA1 = dict(largo=.050, a0=.0165, b0=.0155, curva=.016)
PUA1 = dict(largo=.118, a0=.021, b0=.066, curva=.040, vueltas=8, lados=14, punta=.92)      # las puas del lomo: fieltro relleno, cosidas de la coronilla a la cola


def corta(obra, celda=.0155):
    v, q = X.malla(celda, 8)
    q = q[v[q][:, :, 1].mean(1) > .138]                                    # el bajo esta abierto: por ahi sale el pie
    s, i = np.unique(q, return_inverse=True)
    v, q = v[s], i.reshape(q.shape)
    zv, zq = malla_zapato(.0062)
    dv, dq = cono(**DIENTE1)
    gv, gq = cono(**GARRA1)
    pv, pq = cono(**PUA1)
    tv = np.array([(-CARTA[0] / 2, -CARTA[1] / 2, 0), (CARTA[0] / 2, -CARTA[1] / 2, 0), (CARTA[0] / 2, CARTA[1] / 2, 0), (-CARTA[0] / 2, CARTA[1] / 2, 0)], float)
    tq = np.array([(0, 1, 2, 3)])
    P = [(FUNDA, v, q, 1.), (ZAPATO, zv, zq, 1.35), (DIENTE, dv, dq, 1.), (GARRA, gv, gq, 1.), (TARJETA, tv, tq, 2.3), (PUA, pv, pq, 1.2)]
    V, Q, C, n = [], [], [], 0
    for k, (clase, a, b, e) in enumerate(P):
        V.append(a * e + np.array([3. * k, 0, 0]))
        Q.append(b + n)
        C.append(np.full(len(b), clase))
        n += len(a)
    np.savez(os.path.join(obra, "baja.npz"), v=np.concatenate(V), q=np.concatenate(Q), clase=np.concatenate(C), funda_v=v, funda_q=q, zapato_v=zv, zapato_q=zq, angulo=50.)
    print("FOTO malla del juego: funda %d puntos y %d caras, zapatilla %d y %d" % (len(v), len(q), len(zv), len(zq)))


# ---------------------------------------------------------------- colores
def lin(h):
    c = np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)]) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)


VERDE, MANCHA, ESCAMA, PANZA, RAYA = lin("5C9450"), lin("27603A"), lin("174C2A"), lin("DBD5B0"), lin("B3AD80")
LABIO, PALADAR, GARGANTA, LENGUA, BLANCO = lin("7E3225"), lin("A62A3C"), lin("4A0C16"), lin("E2707C"), lin("F2EEDF")
CREMA, OJO, IRIS, NEGRO, PAPEL, ROJO = lin("E3CF8C"), lin("FBE48A"), lin("D8431F"), lin("0C0B0B"), lin("F4F2EA"), lin("C8202A")


@njit(cache=True, fastmath=True, parallel=True)
def _ruido(p, esc, sem):
    """Ruido de valores, de -1 a 1."""
    o = np.empty(len(p))
    for i in prange(len(p)):
        a = [p[i, k] / esc + 100. for k in range(3)]
        b = [math.floor(q) for q in a]
        f = [q - w for q, w in zip(a, b)]
        f = [q * q * (3 - 2 * q) for q in f]
        s = 0.
        for u in range(2):
            for v in range(2):
                for w in range(2):
                    h = math.sin((b[0] + u) * 127.1 + (b[1] + v) * 311.7 + (b[2] + w) * 74.7 + sem * 17.3) * 43758.5453
                    h -= math.floor(h)
                    s += h * (f[0] if u else 1 - f[0]) * (f[1] if v else 1 - f[1]) * (f[2] if w else 1 - f[2])
        o[i] = s * 2 - 1
    return o


def ruido(p, esc, sem=0.):
    return _ruido(np.ascontiguousarray(p, dtype=np.float64), esc, sem)


@njit(cache=True, fastmath=True, parallel=True)
def _dobleces(p, C, M, R, A, W):
    """Las marcas de haber estado doblado en su bolsa: pliegues rectos y finos. Devuelve la pendiente que anaden."""
    o = np.zeros((len(p), 3))
    for i in prange(len(p)):
        for k in range(len(C)):
            dx, dy, dz = p[i, 0] - C[k, 0], p[i, 1] - C[k, 1], p[i, 2] - C[k, 2]
            r2 = (dx * dx + dy * dy + dz * dz) / (R[k] * R[k])
            if r2 >= 1:
                continue
            s = dx * M[k, 0] + dy * M[k, 1] + dz * M[k, 2]
            g = A[k] * math.exp(-abs(s) / W[k]) * (1 - r2) ** 2 * (s / math.sqrt(s * s + 1e-6))
            o[i, 0] += g * M[k, 0]
            o[i, 1] += g * M[k, 1]
            o[i, 2] += g * M[k, 2]
    return o


def letra(nombre, px):
    return ImageFont.truetype(os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", nombre), px)


def dorsal(px=1400, punto=0.):
    """El dorsal de papel, .23 x .185: banda roja arriba y el 80 de Rexy. Devuelve color y tamano. punto: metros por punto de la textura; la imagen se deja a ese tamano, que si no sale dentada."""
    w, h = .23, .185
    im = Image.new("RGB", (px, int(px * h / w)), "#F4F2EA")
    d = ImageDraw.Draw(im)
    H = im.height
    d.rectangle((0, 0, px, int(H * .235)), fill="#B5202B")
    f = letra("ariblk.ttf", int(H * .185))
    f = letra("ariblk.ttf", int(H * .185 * min(1, .90 * px / d.textlength("CARRERA", font=f))))
    d.text((px / 2, H * .115), "CARRERA", fill="#F7F3E8", font=f, anchor="mm")
    f = letra("impact.ttf", int(H * .72))
    d.text((px / 2, H * .620), "80", fill="#14452A", font=f, anchor="mm")
    for x in (.055, .945):                                                  # los cuatro agujeros con su ojal
        for y in (.31, .93):
            r = px * .014
            d.ellipse((x * px - r, y * H - r, x * px + r, y * H + r), fill="#8F8F8A")
            r *= .5
            d.ellipse((x * px - r, y * H - r, x * px + r, y * H + r), fill="#1F5A30")
    return _al_punto(im, w, punto), (w, h)


def _al_punto(im, ancho, punto):
    n = int(round(ancho / punto * 1.15)) if punto else im.width
    return np.asarray(im.resize((n, int(round(n * im.height / im.width))), Image.LANCZOS) if n < im.width else im, float) / 255


def numero(px=900, punto=0.):
    im = Image.new("L", (px, int(px * .8)), 0)
    ImageDraw.Draw(im).text((px / 2, px * .4), "80", fill=255, font=letra("impact.ttf", int(px * .78)), anchor="mm")
    return _al_punto(im, .30, punto)


def coge(im, u, v):
    """Muestra con reparto entre vecinos; fuera, el borde. u y v de 0 a 1, v hacia abajo."""
    h, w = im.shape[:2]
    x, y = np.clip(u * w - .5, 0, w - 1.001), np.clip(v * h - .5, 0, h - 1.001)
    i, j = x.astype(int), y.astype(int)
    a, b = x - i, y - j
    if im.ndim == 3:
        a, b = a[:, None], b[:, None]
    return (im[j, i] * (1 - a) + im[j, i + 1] * a) * (1 - b) + (im[j + 1, i] * (1 - a) + im[j + 1, i + 1] * a) * b


def linea_lomo():
    """La linea del lomo, de la frente a la punta de la cola, y cuanto llevas andado."""
    L = np.concatenate([np.stack([np.zeros(60), np.full(60, 3.), np.linspace(.30, -.02, 60)], 1), np.stack([np.zeros(90), np.linspace(2.12, 1.28, 90), np.full(90, -1.)], 1), np.stack([np.zeros(120), np.full(120, 2.), np.linspace(-.40, -1.50, 120)], 1)])
    haz = np.concatenate([np.tile([0., -1, 0], (60, 1)), np.tile([0., 0, 1], (90, 1)), np.tile([0., -1, 0], (120, 1))])
    for _ in range(90):                                                 # se acerca a la forma desde fuera
        L = L + haz * np.maximum(X.dist(L, 1), 0)[:, None] * .7
    for _ in range(3):                                                  # sin picos en los empalmes, y a pasos iguales
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]
        L = np.stack([np.interp(np.linspace(0, s[-1], 420), s, L[:, k]) for k in range(3)], 1)
        for _ in range(12):
            L[1:-1] = .5 * L[1:-1] + .25 * (L[2:] + L[:-2])
    return L, np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]


class Dibujo:
    """El color de la funda en cada sitio de la forma lisa."""

    def __init__(self, lisa, normal, px=0.):
        r = np.random.default_rng(80)
        # las manchas: sueltas por el lomo, los costados, los muslos y la cola; ninguna en la panza ni en la cara
        x, y, z = np.abs(lisa[:, 0]), lisa[:, 1], lisa[:, 2]
        zc = X.eje(X.T_CUERPO, y)[0]
        vale = (y > .30) & ~((z > zc) & (x < X.ancho_panza(y) + .07) & (y < 1.86)) & (X.dist(lisa, 2) > .035) & (X.dist(lisa, 5) > .05) & ~((z > .16) & (y > 1.88)) & (x > .085)
        c = np.where(vale)[0]
        c = c[r.permutation(len(c))]
        C, Rm = [], []
        for i in c[:9000]:
            m = r.uniform(.020, .062) * (1. if lisa[i, 2] > -.9 else .62)
            if all(np.sum((lisa[i] - a) ** 2) > (m + b + .035) ** 2 for a, b in zip(C, Rm)):
                C.append(lisa[i]), Rm.append(m)
        self.C, self.Rm = np.array(C), np.array(Rm)
        n = normal[cKDTree(lisa).query(self.C)[1]]
        a = np.cross(n, r.normal(size=n.shape))
        a /= np.linalg.norm(a, axis=1, keepdims=True)
        self.A, self.B, self.k = a, np.cross(n, a), r.uniform(.62, .92, len(n))
        self.arbol = cKDTree(self.C)
        # el ojo: la bola que asoma debajo de la ceja
        E = np.array([.160, 2.214, .322])
        d = np.array([.80, .06, .60])
        d /= np.linalg.norm(d)
        de = np.cross([0, 1., 0], d)
        de /= np.linalg.norm(de)
        self.ojo = (E, d, de, np.cross(d, de))
        self.dorsal, self.dorsal_m = dorsal(punto=px)
        self.numero = numero(punto=px)
        # dobleces
        K = 85
        i = r.integers(0, len(lisa), K)
        m = r.normal(size=(K, 3))
        self.dob = (lisa[i].astype(float), m / np.linalg.norm(m, axis=1, keepdims=True), r.uniform(.10, .30, K), r.uniform(.05, .13, K), r.uniform(.005, .011, K))

    def __call__(self, p, n, px):
        """p en la forma lisa; n, su normal; px, metros por punto del dibujo. Devuelve color, paso de luz, aspereza, ventanilla y cuanto se plancha el relieve."""
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax = np.abs(x)
        zc = X.eje(X.T_CUERPO, y)[0]
        cubre = lambda sd: np.clip(.5 - sd / px, 0, 1)[:, None]
        pon = lambda c, col, m: c + (col - c) * m
        ru, r2 = ruido(p, .30, 1), ruido(p, .035, 2)
        c = VERDE * (1 + .07 * ru[:, None])
        luz, rug, plancha = np.full(len(p), .80), .40 + .05 * ruido(p, .10, 3), np.zeros(len(p))
        # ---- manchas
        d, i = self.arbol.query(p, k=3)
        m = np.zeros(len(p))
        for k in range(3):
            j = i[:, k]
            q = p - self.C[j]
            a, b = np.einsum("ij,ij->i", q, self.A[j]), np.einsum("ij,ij->i", q, self.B[j])
            e = np.hypot(np.hypot(a, b / self.k[j]), np.minimum(np.linalg.norm(q, axis=1) * .4, .02))
            m = np.maximum(m, np.clip(.5 - (e - self.Rm[j] * (1 + .13 * r2)) / px, 0, 1))
        c = pon(c, MANCHA, m[:, None])
        # ---- la panza
        zy = y + .30 * ax * ax
        pa = X.ancho_panza(y)
        delante = (z > zc) & (X.dist(p, 2) > .012)
        mp = cubre(ax - pa) * cubre(y - (1.86 - .4 * np.clip(z - .30, 0, 1))) * ((delante & (y > .44)) * 1.)[:, None]
        # por debajo de la cola, tambien clara
        yl, rl = X.lomo_cola(z)
        bajo = cubre(-X.bajo_cola(p)) * (z < -.20)[:, None]
        mp = np.maximum(mp, bajo)
        f = np.where(z < -.24, z + .1 * (y - yl), np.where((X.dist(p, 5) < .012) & (z > .27), z + .012, zy)) / .088      # en la cola y debajo de la quijada, de lado a lado
        fr = np.abs(f - np.round(f)) * .088
        cp = PANZA * (1 + .05 * ru[:, None])
        cp = pon(cp, RAYA, cubre(fr - .0036) * .85)
        cp = cp * (1 - .10 * np.exp(-(fr / .012) ** 2))[:, None]
        c = pon(c, cp, mp)
        # ---- el 80 de los costados
        for lado in (1, -1):
            u, w = .5 - lado * (z + .055) / .30, .5 - (y - 1.075) / .24
            m = coge(self.numero, u, w) * ((u > 0) & (u < 1) & (w > 0) & (w < 1) & (x * lado > .2))
            c = pon(c, BLANCO, m[:, None] * .94)
        # ---- el dorsal, cogido con cuatro imperdibles
        W, Hh = self.dorsal_m
        u, w = .5 + x / W, .5 - (y - 1.045) / Hh
        sd = np.maximum(np.abs(x) - W / 2, np.abs(y - 1.045) - Hh / 2)
        m = np.where(z > zc, np.clip(.5 - sd / px, 0, 1), 0)
        c = c * (1 - .45 * np.exp(-np.clip(sd, 0, 1) / .004) * (m < 1) * (z > zc))[:, None]      # la sombra del papel en la tela
        col = coge(self.dorsal, u, w)
        c = pon(c, np.where(col <= .04045, col / 12.92, ((col + .055) / 1.055) ** 2.4), m[:, None])
        rug, luz, plancha = rug + (.72 - rug) * m, luz + (.30 - luz) * m, np.maximum(plancha, .55 * m)
        # ---- la boca
        bo = X.boca(p)
        db = np.minimum(X.dist(p, 5), X.dist(p, 6))
        en = (db < .03) & (z > .20)
        costilla = .5 + .5 * np.cos(2 * math.pi * (z + .8 * ax * ax) / .036)
        den = PALADAR * (.80 + .20 * costilla[:, None] * (y > 1.90)[:, None])
        den = pon(den, GARGANTA, st(.42, .25, z)[:, None] * .85)
        dl = X._lengua(np.ascontiguousarray(p, dtype=float), X.LENGUA)
        den = pon(den, LENGUA * (1 - .35 * np.exp(-(ax / .004) ** 2) * (z < .54))[:, None], (np.clip(.5 - (dl - .004) / .003, 0, 1))[:, None])
        c = pon(c, den, cubre(bo) * en[:, None])
        rug = np.where(en & (bo < 0), .58, rug)
        c = pon(c, LABIO, cubre(np.abs(bo - .003) - .0085) * en[:, None])
        # ---- la nariz
        q = np.c_[ax, y, z] - (.082, 2.236, .762)
        e = np.sqrt((q[:, 0] / .013) ** 2 + (q[:, 1] / .012) ** 2 + (q[:, 2] / .021) ** 2)
        c = pon(c, LABIO, cubre((e - 1.32) * .013))
        c = pon(c, NEGRO, cubre((e - 1) * .013))
        rug, luz = np.where(e < 1.3, .85, rug), np.where(e < 1.3, .0, luz)
        # ---- el ojo: medio cerrado, de aburrimiento
        E, d0, d1, d2 = self.ojo
        q = np.c_[ax, y, z] - E
        r = np.linalg.norm(q, axis=1)
        q = q / r[:, None]
        a, b, f = q @ d1, q @ d2, q @ d0
        a, b = np.arctan2(a, f), np.arcsin(np.clip(b, -1, 1))
        cerca = (r < .112) & (f > -.1)
        el = lambda A, B, oa=0., ob=0.: (np.hypot((a - oa) / A, (b - ob) / B) - 1) * min(A, B) * .060
        c = pon(c, LABIO, cubre(np.maximum(el(1.06, .80), r - .090)) * cerca[:, None])
        c = pon(c, OJO, cubre(el(.90, .64)) * cerca[:, None])
        dentro = el(.90, .64) < 0
        c = pon(c, IRIS, cubre(el(.40, .40, -.02, -.02)) * (cerca & dentro)[:, None])
        c = pon(c, NEGRO, cubre(el(.21, .27, -.02, -.02)) * (cerca & dentro)[:, None])
        c = pon(c, BLANCO, cubre(el(.075, .075, -.13, .04)) * (cerca & dentro)[:, None])
        parpado = (.11 + .10 * a - b) * .060                                   # negativo por encima: el parpado
        c = pon(c, MANCHA * 1.15, cubre(parpado) * cubre(el(.90, .64)) * cerca[:, None])
        c = pon(c, LABIO, cubre(np.abs(parpado) - .0032) * cubre(el(.92, .66)) * cerca[:, None])
        rug = np.where(cerca & dentro, .24, rug)
        luz = np.where(cerca & (el(1.06, .80) < 0), .35, luz)
        # ---- la ventanilla y su ribete
        ve = X.ventana(p)
        fv = (z > .15) & (y < 1.70)
        c = pon(c, MANCHA * .8, cubre(np.abs(ve - .0075) - .0085) * fv[:, None])
        v = np.clip(.5 - ve / px, 0, 1) * fv
        rug, plancha = np.where(v > .5, .10, rug), np.maximum(plancha, .75 * v)
        # ---- las costuras: dos telas, el hilo y la sombra del fruncido
        dc, cual, nom = X.lejos_costura(p)
        co = np.exp(-(dc / .0034) ** 2)
        c = c * (1 - .42 * co - .10 * np.exp(-(dc / .011) ** 2))[:, None]
        hilo = np.exp(-((dc - .0058) / .0011) ** 2)
        c = c * (1 - .14 * hilo)[:, None]
        luz = luz * (1 - .55 * np.exp(-(dc / .0065) ** 2))
        # ---- el bajo, manchado del suelo mojado
        su = st(.26, .10, y + .03 * r2)
        c = c * (1 - .38 * su * (.6 + .4 * ruido(p, .02, 5)))[:, None]
        return c, luz, np.clip(rug, .08, .95), v, plancha, dc

    def dobleces(self, p):
        return _dobleces(np.ascontiguousarray(p, dtype=np.float64), *self.dob)


def color_zapato(p, px):
    """Lona roja, goma blanca, cordones."""
    x, y, z = p[:, 0], p[:, 1] - 1.1 * np.maximum(0, p[:, 2] - .125) ** 2, p[:, 2]
    c = np.tile(lin("C4262C"), (len(p), 1)) * (1 + .10 * ruido(p, .012, 4))[:, None]
    rug = np.full(len(p), .82)
    m = lambda sd: np.clip(.5 - sd / px, 0, 1)[:, None]
    blanco = lin("E9E6DA")
    lengueta = np.maximum(np.abs(x - .002) - .0135, .030 - z)
    c = c + (lin("8E1A20") - c) * m(np.maximum(lengueta, z - .112)) * (y > .055)[:, None]
    ojal = np.min([np.hypot(np.abs(x - .002) - .0205, z - q) for q, _ in CORDON], 0) - .0026
    c = c + (lin("B9BABA") - c) * m(ojal) * (y > .05)[:, None]
    cordon = np.min([np.hypot(np.hypot(np.maximum(np.abs(x - .002) - .021, 0), (z - q) * .8), np.maximum(h - .004 - 6 * (x - .002) ** 2 - y, 0)) for q, h in CORDON], 0) - .0050
    c = c + (blanco - c) * m(cordon) * (y > .050)[:, None]
    gom = np.minimum(y - .0315, np.maximum(.1285 - z, y - .0475))
    c = c + (blanco - c) * m(gom)
    rug = np.where(gom < 0, .50, rug)
    c = c + (lin("9E1F25") - c) * m(np.abs(y - .0225) - .0016)
    cal = np.array([_calcetin(*q) for q in p]) if len(p) < 50 else _varios_c(np.ascontiguousarray(p, dtype=np.float64))
    k = (np.clip(.5 - (cal - .0012) / .0012, 0, 1) * (p[:, 1] > .092))[:, None]
    c = c + (lin("ECEAE2") - c) * k
    for q in (.128, .141):                                                  # dos rayas rojas, de calcetin de deporte
        c = c + (lin("C4262C") - c) * k * m(np.abs(p[:, 1] - q) - .0035)
    suela = m(y - .004)
    c = c + (lin("6E6A62") - c) * suela
    return c * (1 - .35 * st(.030, .0, y) * (.5 + .5 * ruido(p, .015, 6)))[:, None], rug


# ---------------------------------------------------------------- de la malla a la textura
@njit(cache=True, fastmath=True)
def rellena(uv, tam):
    """Que triangulo cae en cada punto de la textura y con que pesos."""
    cara, a_, b_ = np.full((tam, tam), -1, np.int32), np.zeros((tam, tam), np.float32), np.zeros((tam, tam), np.float32)
    for f in range(len(uv)):
        x0, y0, x1, y1, x2, y2 = uv[f, 0, 0] * tam, uv[f, 0, 1] * tam, uv[f, 1, 0] * tam, uv[f, 1, 1] * tam, uv[f, 2, 0] * tam, uv[f, 2, 1] * tam
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-9:
            continue
        for j in range(max(0, int(min(y0, y1, y2) - .5)), min(tam - 1, int(max(y0, y1, y2) + .5)) + 1):
            for i in range(max(0, int(min(x0, x1, x2) - .5)), min(tam - 1, int(max(x0, x1, x2) + .5)) + 1):
                px, py = i + .5 - x0, j + .5 - y0
                u, v = (px * (y2 - y0) - (x2 - x0) * py) / d, ((x1 - x0) * py - px * (y1 - y0)) / d
                if u >= -1e-4 and v >= -1e-4 and u + v <= 1.0001:
                    cara[j, i], a_[j, i], b_[j, i] = f, u, v
    return cara, a_, b_


def pinta(obra, tam, cara_png):
    import time
    t0 = time.time()
    di = lambda *a: print("  %.0f s:" % (time.time() - t0), *a, flush=True)
    F, B, uv4 = np.load(os.path.join(obra, "forma.npz")), np.load(os.path.join(obra, "baja.npz")), np.load(os.path.join(obra, "uv.npz"))["uv"].astype(float)
    lisa, hin, qa = F["lisa"], F["hinchada"], F["caras"]
    clase, Q = B["clase"], B["q"]
    nh = X.normales(hin, qa)
    ar = X.aristas(qa)
    gr = np.bincount(ar.ravel(), minlength=len(lisa)).astype(float)[:, None]
    alisa = lambda a: .5 * a + .5 * (X.suma(ar[:, 0], a[ar[:, 1]], len(a)) + X.suma(ar[:, 1], a[ar[:, 0]], len(a))) / gr
    s = hin
    hondo = np.zeros(len(hin))
    for k in range(1, 61):                                                  # lo hundido que esta cada punto respecto a su alrededor, a dos tamanos
        s = alisa(s)
        if k in (12, 60):
            hondo = np.maximum(hondo, np.einsum("ij,ij->i", s - hin, nh) * (1. if k == 12 else .55))
    arbol = cKDTree(lisa)
    di("la tela, medida")
    # ---- la malla del juego en su sitio
    fv, fq = B["funda_v"], B["funda_q"]
    d, i = arbol.query(fv, k=20, workers=4)
    w = np.exp(-(d / .0085) ** 2)
    w /= w.sum(1, keepdims=True)
    fp = fv + np.einsum("nk,nkc->nc", w, (hin - lisa)[i])
    # el bajo se mete hacia el tobillo: la goma
    y = fv[:, 1]
    e = st(.162, .138, y)[:, None]
    cx = np.where(fv[:, 0] > 0, 1, -1) * TOBILLO[0]
    rad = np.c_[fp[:, 0] - cx, fp[:, 2] - TOBILLO[2]]
    fp[:, [0, 2]] -= rad * e * .10
    fn = X.normales(fp, fq)
    W = pesos(fv, fq)
    fh, fw = cuatro(W)
    lejos = X.lejos_costura(fv)[0]
    tiembla = st(.0, .05, lejos) * (1 - st(.02, .0, np.abs(y - .145))) * (1 - .6 * (1 - st(.0, .03, X.dist(fv, 2))))
    col_f = np.c_[np.clip(fv[:, 0] / .4 + .5, 0, 1), np.clip((fv[:, 1] - X.VENTANA[0]) / .4 + .5, 0, 1), tiembla, np.ones(len(fv))]
    di("huesos: hasta %.0f %% se queda fuera de los cuatro" % (100 * (1 - np.sort(W, 1)[:, -4:].sum(1)).max()))
    ini = {k: np.where(clase == k)[0][0] for k in range(6)}
    P = dict(pos=[], nor=[], uv=[], hue=[], pes=[], col=[], idx=[])
    n0 = [0]

    def mete(pos, nor, q, uv, hue, pes, col, gira=False):
        """Une las esquinas que comparten punto y sitio en la textura."""
        k = np.c_[q.ravel().astype(np.int64), np.round(uv.reshape(-1, 2) * 65535).astype(np.int64)]
        u, a, b = np.unique(k, axis=0, return_index=True, return_inverse=True)
        v = q.ravel()[a]
        b = b.reshape(-1, 4) + n0[0]
        t = np.concatenate([b[:, [0, 1, 2]], b[:, [0, 2, 3]]])
        # cada cara partida por la diagonal corta
        L = np.linalg.norm(pos[q[:, 0]] - pos[q[:, 2]], axis=1) > np.linalg.norm(pos[q[:, 1]] - pos[q[:, 3]], axis=1)
        t = np.where(np.r_[L, L][:, None], np.concatenate([b[:, [0, 1, 3]], b[:, [1, 2, 3]]]), t)
        if gira:
            t = t[:, ::-1]
        for n, x in (("pos", pos[v]), ("nor", nor[v]), ("uv", uv.reshape(-1, 2)[a]), ("hue", hue[v]), ("pes", pes[v]), ("col", col[v]), ("idx", t)):
            P[n].append(x)
        n0[0] += len(u)

    uvde = lambda k: uv4[clase == k]
    mete(fp, fn, fq, uvde(FUNDA), fh, fw, col_f)
    # ---- las zapatillas
    zv, zq = B["zapato_v"], B["zapato_q"]
    zn = X.normales(zv, zq)
    c, s_ = math.cos(GIRA_PIE), math.sin(GIRA_PIE)
    G = np.array([[c, 0, s_], [0, 1, 0], [-s_, 0, c]])
    for lado in (1, -1):
        M = np.diag([lado, 1., 1.]) @ G
        p = zv @ M.T + np.array([lado * TOBILLO[0], 0, TOBILLO[2]])
        dob = st(.075, .125, zv[:, 2])
        hu = np.tile([N_["pie_" + ("i" if lado > 0 else "d")], N_["punta_" + ("i" if lado > 0 else "d")], 0, 0], (len(p), 1))
        mete(p, zn @ M.T, zq, uvde(ZAPATO), hu, np.c_[1 - dob, dob, 0 * dob, 0 * dob], np.tile([.5, .5, 0., 1.], (len(p), 1)), gira=lado < 0)
    # ---- los dientes, por la raya del labio
    sitio = lambda p: p + np.einsum("nk,nkc->nc", *(lambda d, i: (np.exp(-(d / .008) ** 2) / np.exp(-(d / .008) ** 2).sum(1, keepdims=True), (hin - lisa)[i]))(*arbol.query(p, k=16)))
    dv, dq_ = cono(**DIENTE1)
    dn = X.normales(dv, dq_)
    r = np.random.default_rng(5)
    cuantos = []
    for arriba in (True, False):
        que = 6 if arriba else 5
        z0 = .42 if arriba else .38
        ph = np.linspace(-2.6, 2.6, 900)
        ro = np.full(len(ph), .60)
        for _ in range(60):                                                 # desde fuera hacia dentro, hasta tocar
            z = z0 + ro * np.cos(ph)
            q = np.c_[ro * np.sin(ph), labio(z, arriba), z]
            ro = ro - np.maximum(X.dist(q, que), 0) * .8
        q = np.c_[ro * np.sin(ph), labio(z0 + ro * np.cos(ph), arriba), z0 + ro * np.cos(ph)]
        q = q[(q[:, 2] > (.47 if arriba else .44)) & (np.abs(X.dist(q, que)) < .004)]
        l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
        paso = .0540 if arriba else .0520
        n = int(l[-1] / paso)
        n += (n % 2) if arriba else (1 - n % 2)
        for k in range(n):
            t = (k + .5) / n * l[-1]
            p = np.array([np.interp(t, l, q[:, j]) for j in range(3)])
            a = np.array([np.interp(min(t + .01, l[-1]), l, q[:, j]) for j in range(3)]) - np.array([np.interp(max(t - .01, 0), l, q[:, j]) for j in range(3)])
            a[1] = 0
            a /= np.linalg.norm(a)
            fuera = np.array([a[2], 0, -a[0]]) * (1 if np.dot([a[2], 0, -a[0]], [p[0], 0, p[2] - z0]) > 0 else -1)
            dl = abs(t / l[-1] - .5) * 2                                     # 0 delante, 1 en el rincon
            tam_ = (1.16 if arriba else .92) * (1 + .22 * math.exp(-((dl - .42) / .12) ** 2)) * (1 - .38 * max(0, dl - .55) / .45) * r.uniform(.90, 1.08)
            aba = np.array([0, -1. if arriba else 1., 0])
            eje_ = aba + fuera * (.16 if arriba else .12) + a * r.normal() * .07
            eje_ /= np.linalg.norm(eje_)
            lat = np.cross(eje_, fuera)
            lat /= np.linalg.norm(lat)
            nor = np.cross(lat, eje_)
            nor *= np.sign(nor @ fuera)
            M = np.stack([lat, eje_, nor], 1)
            if np.linalg.det(M) < 0:
                M[:, 0] *= -1
            base = sitio(p[None])[0] - fuera * .007 - eje_ * .008
            mete(dv * tam_ @ M.T + base, dn @ M.T, dq_, uvde(DIENTE), np.tile([N_["cabeza" if arriba else "quijada"], 0, 0, 0], (len(dv), 1)), np.tile([1., 0, 0, 0], (len(dv), 1)), np.tile([.5, .5, 0., 1.], (len(dv), 1)))
        cuantos.append(n)
    # ---- las garras, en la punta de los dedos
    gv, gq = cono(**GARRA1)
    gn = X.normales(gv, gq)
    for D in X.DEDOS:
        C = X.curva(D, 40)
        p, eje_ = C[-1, :3], C[-1, :3] - C[-5, :3]
        eje_ /= np.linalg.norm(eje_)
        lat = np.array([1., 0, 0]) - eje_ * eje_[0]
        lat /= np.linalg.norm(lat)
        M = np.stack([lat, eje_, np.cross(lat, eje_)], 1)
        if (M[:, 2] @ np.array([0, 0, 1.])) < 0:                            # se dobla hacia la palma
            M[:, [0, 2]] *= -1
        for lado in (1, -1):
            E = np.diag([lado, 1., 1.])
            b = sitio(p[None])[0] + eje_ * .006
            mete((gv @ M.T + b) @ E, gn @ M.T @ E, gq, uvde(GARRA), np.tile([N_["mano_" + ("i" if lado > 0 else "d")], 0, 0, 0], (len(gv), 1)), np.tile([1., 0, 0, 0], (len(gv), 1)), np.tile([.5, .5, 0., 1.], (len(gv), 1)), gira=lado < 0)
    # ---- las puas del lomo, de la coronilla a la punta de la cola
    pv, pq = cono(**PUA1)
    pn = X.normales(pv, pq)
    LI, sl = linea_lomo()
    nl = X.grad(LI, 1)
    cerca_f = cKDTree(fv)
    t, cuantas = .335, 0
    while t < sl[-1] - .06:
        e = float(np.interp(t, [.30, .50, .85, 1.25, 1.70, 2.20, 2.70, 3.10], [.52, .62, .84, 1.0, 1.0, .86, .62, .40]))
        k = int(np.searchsorted(sl, t))
        ta, up = LI[min(k + 6, len(LI) - 1)] - LI[max(k - 6, 0)], nl[k]
        ta[0] = up[0] = 0
        up = up / np.linalg.norm(up)
        fr = -(ta - up * (ta @ up))
        fr /= np.linalg.norm(fr)
        M = np.stack([np.cross(up, fr), up, fr], 1)
        b = sitio(LI[k][None])[0] - up * .020 * e
        j = cerca_f.query(LI[k])[1]
        mete(pv * e @ M.T + b, pn @ M.T, pq, uvde(PUA), np.tile(fh[j], (len(pv), 1)), np.tile(fw[j], (len(pv), 1)), np.tile([.5, .5, 0., 1.], (len(pv), 1)))
        t += .148 * e
        cuantas += 1
    di("puas: %d" % cuantas)
    A = {k: np.concatenate(v) for k, v in P.items()}
    di("malla: %d puntos, %d triangulos, dientes %s" % (len(A["pos"]), len(A["idx"]), cuantos))
    # ---------------------------------------------------------------- las texturas
    # los triangulos del dibujo: la funda, una zapatilla, un diente y una garra; los mismos que ha partido `mete`
    T_uv, T_c, T_v, T_p, T_n = [], [], [], [], []
    for k, (v, q, pp, nn) in {FUNDA: (fv, fq, fp, fn), ZAPATO: (zv, zq, zv, zn), DIENTE: (dv, dq_, dv, dn), GARRA: (gv, gq, gv, gn), PUA: (pv, pq, pv, pn)}.items():
        u = uvde(k)
        L = np.linalg.norm(pp[q[:, 0]] - pp[q[:, 2]], axis=1) > np.linalg.norm(pp[q[:, 1]] - pp[q[:, 3]], axis=1)
        for a, b in (((0, 1, 2), (0, 1, 3)), ((0, 2, 3), (1, 2, 3))):
            e = np.where(L[:, None], b, a)
            j = np.take_along_axis(q, e, 1)
            T_uv.append(np.take_along_axis(u, e[:, :, None], 1)), T_v.append(v[j]), T_p.append(pp[j]), T_n.append(nn[j]), T_c.append(np.full(len(q), k))
    T_uv, T_c, T_v, T_p, T_n = (np.concatenate(q) for q in (T_uv, T_c, T_v, T_p, T_n))
    cara, a, b = rellena(T_uv, tam)
    ok = cara >= 0
    f, a, b = cara[ok], a[ok].astype(float), b[ok].astype(float)
    w = np.stack([1 - a - b, a, b], 1)
    di("textura: %.0f %% ocupada" % (100 * ok.mean()))
    n = len(f)
    C, Nt, O = np.zeros((n, 4), np.float32), np.zeros((n, 2), np.float32), np.zeros((n, 3), np.float32)
    k = T_c == FUNDA
    a3 = np.linalg.norm(np.cross(T_v[k, 1] - T_v[k, 0], T_v[k, 2] - T_v[k, 0]), axis=1).sum()
    l1, l2 = T_uv[k, 1] - T_uv[k, 0], T_uv[k, 2] - T_uv[k, 0]
    a2 = np.abs(l1[:, 0] * l2[:, 1] - l1[:, 1] * l2[:, 0]).sum()
    px = math.sqrt(a3 / a2) / tam
    di("cada punto de la textura son %.2f mm" % (px * 1000))
    db = Dibujo(lisa, nh, px)
    # el marco de cada triangulo, el mismo que arma el sombreador con las derivadas
    e1, e2, u1, u2 = T_p[:, 1] - T_p[:, 0], T_p[:, 2] - T_p[:, 0], T_uv[:, 1] - T_uv[:, 0], T_uv[:, 2] - T_uv[:, 0]
    de = u1[:, 0] * u2[:, 1] - u2[:, 0] * u1[:, 1]
    de = np.where(np.abs(de) < 1e-14, 1e-14, de)[:, None]
    Tu, Tv = (e1 * u2[:, 1:2] - e2 * u1[:, 1:2]) / de, (e2 * u1[:, 0:1] - e1 * u2[:, 0:1]) / de
    for i0 in range(0, n, 400000):
        s = slice(i0, i0 + 400000)
        ff, ww = f[s], w[s]
        cl = T_c[ff]
        p = np.einsum("nk,nkc->nc", ww, T_v[ff])
        nb = np.einsum("nk,nkc->nc", ww, T_n[ff])
        nb /= np.linalg.norm(nb, axis=1, keepdims=True)
        N, col, oc, rg, vt = nb.copy(), np.zeros((len(ff), 4)), np.ones(len(ff)), np.full(len(ff), .6), np.zeros(len(ff))
        k = np.where(cl == FUNDA)[0]
        if len(k):
            q = p[k]
            gs = X.grad(q)
            q = q - gs * X.dist(q)[:, None]
            d, i = arbol.query(q, k=7, workers=4)
            u = np.exp(-(d / .0046) ** 2) + 1e-9
            u /= u.sum(1, keepdims=True)
            m = np.einsum("nk,nkc->nc", u, nh[i])
            c, luz, rug, ven, pl, dc = db(q, gs, px)
            g = db.dobleces(q)
            m = m / np.linalg.norm(m, axis=1, keepdims=True)
            m = m - (g - m * np.einsum("ij,ij->i", g, m)[:, None]) * (1 - pl)[:, None]
            m = m + (nb[k] - m) * pl[:, None]
            N[k] = m / np.linalg.norm(m, axis=1, keepdims=True)
            col[k] = np.c_[c, luz]
            h = np.einsum("nk,nk->n", u, hondo[i])
            oc[k] = 1 - .62 * st(.0002, .0070, h) * (1 - .6 * pl)
            rg[k], vt[k] = rug, ven
        k = np.where(cl == ZAPATO)[0]
        if len(k):
            q = p[k]
            gz = lambda q: X.grad(q, d=lambda p, _: zapato(p, True), e=5e-4)
            for _ in range(2):
                q = q - gz(q) * np.clip(zapato(q, True), -.004, .004)[:, None]
            c, rug = color_zapato(q, px / 1.35)
            N[k] = gz(q)
            col[k] = np.c_[c, np.zeros(len(k))]
            rg[k] = rug
            oc[k] = np.clip(.45 + .55 * st(-.001, .012, zapato(q + N[k] * .012, True)), 0, 1)
        for que, lar in ((DIENTE, DIENTE1["largo"]), (GARRA, GARRA1["largo"])):
            k = np.where(cl == que)[0]
            if len(k):
                t = p[k, 1] / lar
                c = BLANCO * (.55 + .45 * st(.05, .40, t))[:, None] * (1 - .10 * np.exp(-(np.abs(p[k, 0]) / .0016) ** 2))[:, None]
                col[k], rg[k], oc[k] = np.c_[c, np.full(len(k), .30)], .55, .55 + .45 * st(.0, .35, t)
        k = np.where(cl == PUA)[0]
        if len(k):
            t = p[k, 1] / PUA1["largo"]
            canto = np.exp(-(np.abs(p[k, 0]) / .0030) ** 2)                 # la costura del canto
            c = CREMA * (.70 + .30 * st(.10, .45, t))[:, None] * (1 - .30 * canto)[:, None] * (1 + .06 * ruido(p[k], .012, 7))[:, None]
            col[k], rg[k], oc[k] = np.c_[c, np.full(len(k), .45)], .78, .45 + .55 * st(.05, .40, t)
        # al marco del triangulo
        tu, tv = Tu[ff], Tv[ff]
        tu = tu - nb * np.einsum("ij,ij->i", nb, tu)[:, None]
        tv = tv - nb * np.einsum("ij,ij->i", nb, tv)[:, None]
        e = 1 / np.sqrt(np.maximum(np.maximum((tu ** 2).sum(1), (tv ** 2).sum(1)), 1e-20))[:, None]
        tu, tv = tu * e, -tv * e
        aa, bb, ab = (tu ** 2).sum(1), (tv ** 2).sum(1), (tu * tv).sum(1)
        ra, rb = (N * tu).sum(1), (N * tv).sum(1)
        dd = np.maximum(aa * bb - ab * ab, 1e-6)
        x, y = (ra * bb - rb * ab) / dd, (rb * aa - ra * ab) / dd
        l = np.maximum(np.hypot(x, y) / .96, 1)
        Nt[s] = np.c_[x / l, y / l]
        C[s], O[s] = col, np.c_[oc, rg, vt]
        di("pintado el %.0f %%" % (100 * min(1, (i0 + 400000) / n)))
    IC, IN, IO = np.zeros((tam, tam, 4), np.float32), np.zeros((tam, tam, 2), np.float32), np.zeros((tam, tam, 3), np.float32)
    IC[ok], IN[ok], IO[ok] = C, Nt, O
    # ---- la cara, en su tarjeta
    u = uvde(TARJETA)[0]
    o_, du, dv_ = u[3], u[2] - u[3], u[0] - u[3]
    cc, a, b = rellena(np.stack([u[[0, 1, 2]], u[[0, 2, 3]]]), tam)
    k = cc >= 0
    jj, ii = np.nonzero(k)
    g = (np.stack([ii, jj], 1) + .5) / tam - o_
    de = du[0] * dv_[1] - du[1] * dv_[0]
    s_, t_ = (g[:, 0] * dv_[1] - g[:, 1] * dv_[0]) / de, (du[0] * g[:, 1] - du[1] * g[:, 0]) / de
    im = np.asarray(Image.open(cara_png).convert("RGBA"), float) / 255
    # la foto mide .36 de lado y los ojos caen .02 por encima de su centro; en la tarjeta, OJOS por encima
    q = coge(im, .5 + (s_ - .5) * CARTA[0] / .36, .5 - .02 / .36 + ((t_ - .5) * CARTA[1] + OJOS) / .36)
    IC[k] = np.c_[np.where(q[:, :3] <= .04045, q[:, :3] / 12.92, ((q[:, :3] + .055) / 1.055) ** 2.4) * q[:, 3:4], q[:, 3]]
    IO[k] = (1, .5, 0)
    ok |= k
    # ---- los bordes: se alargan para que al alejarse no se mezclen con lo vacio
    from scipy.ndimage import distance_transform_edt
    j = distance_transform_edt(~ok, return_distances=False, return_indices=True)
    IC, IN, IO = IC[j[0], j[1]], IN[j[0], j[1]], IO[j[0], j[1]]
    guarda = lambda n, x, m, **o: Image.fromarray(np.round(np.clip(x, 0, 1) * 255).astype(np.uint8), m).save(os.path.join(obra, "dib_" + n), "WEBP", **o)
    guarda("color", np.concatenate([srgb(IC[..., :3]), IC[..., 3:]], 2), "RGBA", quality=93, method=4, exact=True)
    guarda("relieve", np.concatenate([IN * .5 + .5, np.ones(IN.shape[:2] + (1,))], 2), "RGB", quality=94, method=4)
    k = 2 if tam > 2048 else 1                                              # la aspereza y la sombra no piden tanto detalle
    guarda("orm", IO.reshape(tam // k, k, tam // k, k, 3).mean((1, 3)), "RGB", quality=92, method=4)
    Image.fromarray((np.clip(srgb(IC[..., :3]), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(obra, "mira_color.png"))
    Image.fromarray((np.clip(np.concatenate([IN * .5 + .5, IO[..., :1]], 2), 0, 1) * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(obra, "mira_relieve.png"))
    m = len(A["pos"])
    np.savez(os.path.join(obra, "malla.npz"), pos=A["pos"], nor=A["nor"], uv=A["uv"], hue=A["hue"], pes=A["pes"], col=A["col"], mat=np.zeros(m, int), idx=A["idx"], pie=A["pos"], pie_n=A["nor"])
    # el material lleva donde esta la tarjeta de la cara en el dibujo: esquina de arriba a la izquierda, lado derecho, lado de abajo
    mat = dict(nombre="funda", tipo=6, base=[*map(float, o_), float(du[0])], rugoso=float(du[1]), laca=float(dv_[0]), laca_rugosa=float(dv_[1]), metal=0., corte=0., brillo=[0., 0., 0.], color="color", relieve="relieve", orm="orm")
    with open(os.path.join(obra, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(dict(piezas=[dict(nombre="funda", material=0, first=0, count=int(A["idx"].size), cerca=0)], materiales=[mat], huesos=HUESOS, H=REPOSO.tolist(), suelo=0., dibujos=["color", "relieve", "orm"]), f, ensure_ascii=False)
    print("FOTO pintado en %.0f s" % (time.time() - t0))


def labio(z, arriba):
    """La altura donde nacen los dientes."""
    if arriba:
        o = np.argsort(X.T_CABEZA[:, 1])
        return np.interp(z, X.T_CABEZA[o, 1], X.T_CABEZA[o, 0] - .74 * X.T_CABEZA[o, 3])
    o = np.argsort(X.T_QUIJADA[:, 1])
    return np.interp(z, X.T_QUIJADA[o, 1], X.T_QUIJADA[o, 0] + .66 * X.T_QUIJADA[o, 3])


def junta(obra, sal):
    sys.path.insert(0, os.path.join(AQUI, "..", "lib"))
    import pack
    d = np.load(os.path.join(obra, "malla.npz"))
    with open(os.path.join(obra, "meta.json"), encoding="utf-8") as f:
        M = json.load(f)
    ao = np.load(os.path.join(obra, "ao.npy")).astype(float)
    n = len(d["pos"])
    # los huesos de la funda se reparten aqui otra vez: se pueden retocar sin volver a pintar. El orden es el de `mete`
    B, hue, pes = np.load(os.path.join(obra, "baja.npz")), d["hue"].copy(), d["pes"].copy()
    fq, uv = B["funda_q"], np.load(os.path.join(obra, "uv.npz"))["uv"].astype(float)[B["clase"] == FUNDA]
    u, a = np.unique(np.c_[fq.ravel().astype(np.int64), np.round(uv.reshape(-1, 2) * 65535).astype(np.int64)], axis=0, return_index=True)
    fh, fw = cuatro(pesos(B["funda_v"], fq))
    hue[:len(u)], pes[:len(u)] = fh[fq.ravel()[a]], fw[fq.ravel()[a]]
    w = np.round(pes * 255).astype(int)
    w[np.arange(n), w.argmax(1)] += 255 - w.sum(1)
    extra = np.zeros((n, 4), np.uint8)
    en = lambda *q: np.where(np.isin(hue, [M["huesos"].index(k + l) for k in q for l in ("_i", "_d")]), pes, 0).sum(1)
    brazo = np.clip(en("hombro", "brazo", "codo", "mano"), 0, 1)
    cerca = np.exp(-(cKDTree(d["pos"][brazo > .5]).query(d["pos"])[0] / .11) ** 2) * (d["pos"][:, 1] > 1.0)
    ao = ao + (np.maximum(ao, .62 + .38 * ao) - ao) * np.maximum(brazo, cerca)
    extra[:, 0] = np.round(np.clip(ao, 0, 1) * 255)
    vb = pack.interleave(d["pos"].astype("<f4"), pack.snorm(pack.oct_encode(d["nor"]), 16), d["uv"].astype("<f4"), hue.astype(np.uint8), w.astype(np.uint8), pack.unorm(d["col"], 8), extra)
    assert vb.shape[1] == 40, vb.shape
    A = dict(vb=vb, ib=d["idx"].astype(np.uint32).ravel(), H=np.array(M["H"], np.float32), formas=np.zeros((1, 6, 6), np.uint16))
    for k in M["dibujos"]:
        with open(os.path.join(obra, "dib_" + k), "rb") as f:
            A["dib_" + k] = np.frombuffer(f.read(), np.uint8)
    meta = dict(piezas=M["piezas"], materiales=M["materiales"], huesos=M["huesos"], suelo=M["suelo"], movimientos=[], formas=[])
    print("FOTO rex.pack %.1f MB, %d puntos, %d triangulos" % (pack.write_pack(os.path.join(sal, "rex.pack"), meta, A) / 1e6, n, len(d["idx"])))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "corta":
        corta(a[1])
    elif a[0] == "pinta":
        pinta(a[1], int(a[2]), a[3])
    elif a[0] == "junta":
        junta(a[1], a[2])
