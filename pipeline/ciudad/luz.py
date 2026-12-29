# -*- coding: utf-8 -*-
"""La luz fija de la ciudad, en el procesador: farolas con sombra de los edificios, escaparates, ventanas y cielo, con rebotes.
Trazador de rayos sobre un mapa de alturas de medio metro (los edificios son cajas de pie). Cuatro hilos.

    python -I luz.py CARPETA_DE_SALIDA [calidad]      # calidad 1 = la buena; .25 = prueba rapida

Escribe luz.pack, todo en irradiancia / pi (multiplicar por el albedo) y RGB9E5:
    suelo    [H, W]         a ras de suelo, meta.suelo = {x0, y0, texel}
    fachada  [h, w]         atlas de fachadas (malla.reparte)
    volumen  [6 nz, ny, nx] seis caras +X -X +Y -Y +Z -Z, una encima de otra; meta.volumen = {x0, y0, paso, z: [...]}
    cielo    [512, 2048]    ver cielo.py
"""
import json
import math
import os
import sys
import time

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
os.environ.setdefault("NUMBA_NUM_THREADS", "4")
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [AQUI, os.path.join(AQUI, "..", "lib")]
os.environ.setdefault("NUMBA_CACHE_DIR", os.path.join(AQUI, "..", "..", "registros", "numba"))
import numpy as np  # noqa: E402
from numba import njit, prange  # noqa: E402
import calle  # noqa: E402
import cielo as K  # noqa: E402
import malla  # noqa: E402
import pack  # noqa: E402
import solares as S  # noqa: E402

X0, Y0, TX = -345., -345., .5
W, H = 1920, 2240
Z = np.array([.15, .8, 1.8, 3.4, 6., 10., 17., 28.])
PASO = 4.
SUELO_ALB = np.array([.075, .072, .070])


def rgb9e5(c):
    c = np.clip(np.asarray(c, np.float64), 0, 65408.)
    m = c.max(-1)
    e = np.maximum(-16, np.floor(np.log2(np.maximum(m, 1e-12)))) + 16
    d = 2. ** (e - 24)
    e = np.where(np.floor(m / d + .5) >= 512, e + 1, e)
    d = 2. ** (e - 24)
    q = np.minimum(np.floor(c / d[..., None] + .5), 511).astype(np.uint32)
    return (e.astype(np.uint32) << 27) | (q[..., 2] << 18) | (q[..., 1] << 9) | q[..., 0]


def alturas(C):
    """Altura del edificio en cada celda y su numero de fachada (-1 = calle)."""
    h = np.zeros((H, W), np.float32)
    q = np.full((H, W), -1, np.int32)
    for i, e in enumerate(C["edificios"]):
        p0, p1, d = e["p0"], e["p1"], e["dentro"]
        pts = np.array([p0, p1, p1 + d * e["fondo"], p0 + d * e["fondo"]])
        a, b = pts.min(0), pts.max(0)
        i0, i1 = int((a[0] - X0) / TX) - 1, int((b[0] - X0) / TX) + 2
        j0, j1 = int((a[1] - Y0) / TX) - 1, int((b[1] - Y0) / TX) + 2
        X, Y = np.meshgrid(X0 + (np.arange(i0, i1) + .5) * TX, Y0 + (np.arange(j0, j1) + .5) * TX)
        m = S.dentro(pts, X.ravel(), Y.ravel()).reshape(X.shape)
        s = h[j0:j1, i0:i1]
        m &= e["alto"] > s
        s[m] = e["alto"]
        q[j0:j1, i0:i1][m] = i
    return h, q


@njit(cache=True, fastmath=True)
def camina(h, ox, oy, oz, dx, dy, dz, lejos):
    """Rayo sobre el mapa de alturas. Devuelve (que, distancia): 0 = nada (cielo), 1 = pared o tejado, 2 = suelo."""
    fx, fy = (ox - X0) / TX, (oy - Y0) / TX
    i, j = int(math.floor(fx)), int(math.floor(fy))
    si, sj = (1 if dx > 0 else -1), (1 if dy > 0 else -1)
    ax, ay = abs(dx), abs(dy)
    tdx = TX / ax if ax > 1e-9 else 1e18
    tdy = TX / ay if ay > 1e-9 else 1e18
    tx = ((i + 1 - fx) if dx > 0 else (fx - i)) * tdx if ax > 1e-9 else 1e18
    ty = ((j + 1 - fy) if dy > 0 else (fy - j)) * tdy if ay > 1e-9 else 1e18
    t = 0.
    tsuelo = -oz / dz if dz < -1e-9 else 1e18
    while t < lejos:
        if i < 0 or j < 0 or i >= W or j >= H:
            return 0, 1e18
        if t > 0:
            a = h[j, i]
            if a > 0:
                z0 = oz + dz * t
                if z0 < a:
                    return 1, t
                t1 = min(tx, ty)
                if oz + dz * t1 < a:
                    return 1, (a - oz) / dz
        if tx < ty:
            t = tx
            tx += tdx
            i += si
        else:
            t = ty
            ty += tdy
            j += sj
        if tsuelo < t:
            return 2, tsuelo
        if dz > 0 and oz + dz * t > 95.:
            return 0, 1e18
    return (2, tsuelo) if tsuelo < 1e17 else (0, 1e18)


@njit(cache=True, fastmath=True)
def forma(tipo, c):
    """Reparto de la luz de la farola: c = coseno con la vertical hacia abajo."""
    if tipo < .5:                                                   # luminaria de calle: nada por encima de 78 grados
        k = min(max((c - .20) / .22, 0.), 1.)
        return k * k * (3 - 2 * k) * (.55 + .75 * (1 - c * c))
    if tipo < 1.5:
        return 1.
    return min(max((c + .75) / .5, 0.), 1.)


@njit(cache=True, fastmath=True)
def directa(h, luces, lista, n, px, py, pz, nx, ny, nz, out):
    """Irradiancia / pi de las farolas de la lista en un punto con su normal (0, 0, 0 = de todas partes, para los seis lados)."""
    for k in range(n):
        L = luces[lista[k]]
        dx, dy, dz = L[0] - px, L[1] - py, L[2] - .06 - pz
        d2 = dx * dx + dy * dy + dz * dz
        if d2 > 2500.:
            continue
        d = math.sqrt(d2)
        dx, dy, dz = dx / d, dy / d, dz / d
        c = dx * nx + dy * ny + dz * nz
        if c <= 0:
            continue
        i = forma(L[3], dz) * L[7] * c / (d2 + .05) / math.pi
        if i < 1e-5:
            continue
        q, t = camina(h, px, py, pz, dx, dy, dz, d - .3)
        if q == 1 and t < d - .3:
            continue
        out[0] += i * L[4]
        out[1] += i * L[5]
        out[2] += i * L[6]


@njit(cache=True)
def cerca(cel, x, y):
    i, j = int((x - X0) // 32), int((y - Y0) // 32)
    if i < 0 or j < 0 or j >= cel.shape[0] or i >= cel.shape[1]:
        return cel[0, 0], 0
    n = 0
    while n < cel.shape[2] and cel[j, i, n] >= 0:
        n += 1
    return cel[j, i], n


@njit(cache=True, parallel=True, fastmath=True)
def suelo_directo(h, luces, cel, paso):
    out = np.zeros((H // paso, W // paso, 3), np.float32)
    for j in prange(H // paso):
        o = np.zeros(3)
        for i in range(W // paso):
            jj, ii = j * paso + paso // 2, i * paso + paso // 2
            x, y = X0 + (i + .5) * TX * paso, Y0 + (j + .5) * TX * paso
            if h[jj, ii] > 0:
                continue
            o[:] = 0
            li, n = cerca(cel, x, y)
            directa(h, luces, li, n, x, y, .02, 0., 0., 1., o)
            out[j, i] = o
    return out


@njit(cache=True, fastmath=True)
def radiancia(h, quien, fach, atlas, suelo, cie, ox, oy, oz, dx, dy, dz, out):
    """Lo que llega por un rayo: cielo, suelo iluminado o fachada iluminada con sus ventanas."""
    q, t = camina(h, ox, oy, oz, dx, dy, dz, 420.)
    if q == 0:
        hh, ww = cie.shape[0], cie.shape[1]
        el = math.degrees(math.asin(min(max(dz, -1.), 1.)))
        v = int((90. - el) / 94. * hh)
        u = int((math.atan2(dx, dy) / (2 * math.pi) + .5) * ww)
        c = cie[min(max(v, 0), hh - 1), u % ww]
        out[0] += c[0]
        out[1] += c[1]
        out[2] += c[2]
        return
    x, y, z = ox + dx * t, oy + dy * t, oz + dz * t
    if q == 2:
        i, j = int((x - X0) / TX), int((y - Y0) / TX)
        if 0 <= i < W and 0 <= j < H:
            c = suelo[j, i]
            out[0] += c[0] * .075
            out[1] += c[1] * .072
            out[2] += c[2] * .070
        return
    i, j = int(math.floor((x + dx * .02 - X0) / TX)), int(math.floor((y + dy * .02 - Y0) / TX))
    if i < 0 or j < 0 or i >= W or j >= H:
        return
    f = quien[j, i]
    if f < 0:
        out[0] += .004
        out[1] += .004
        out[2] += .005
        return
    F = fach[f]
    # F: p0x p0y tx ty(sentido) an alto bajo tex x y texel | escaparate rgb | ventanas rgb | albedo
    ux, uy = F[2], F[3]
    rx, ry = x - F[0], y - F[1]
    u, w = rx * ux + ry * uy, rx * -uy + ry * ux
    if -.8 < w < 1.6 and dx * -uy + dy * ux > 0 and -.5 < u < F[4] + .5:
        a = atlas[min(max(int(F[8] + 1 + z / F[9]), 0), atlas.shape[0] - 1), min(max(int(F[7] + 1 + u / F[9]), 0), atlas.shape[1] - 1)]
        k = F[16]
        if z < F[6]:
            out[0] += a[0] * k * .6 + F[10]
            out[1] += a[1] * k * .6 + F[11]
            out[2] += a[2] * k * .6 + F[12]
        else:
            out[0] += a[0] * k + F[13]
            out[1] += a[1] * k + F[14]
            out[2] += a[2] * k + F[15]
    else:
        out[0] += .006
        out[1] += .006
        out[2] += .007


@njit(cache=True, fastmath=True)
def halton(i, b):
    f, r = 1., 0.
    while i > 0:
        f /= b
        r += f * (i % b)
        i //= b
    return r


@njit(cache=True, fastmath=True)
def recoge(h, quien, fach, atlas, suelo, cie, px, py, pz, nx, ny, nz, n, giro, out):
    """Media de la radiancia sobre la semiesfera, pesada con el coseno = irradiancia / pi."""
    s = 1. if nz >= 0 else -1.
    a = -1. / (s + nz)
    b = nx * ny * a
    tx, ty, tz = 1 + s * nx * nx * a, s * b, -s * nx
    bx, by, bz = b, s + ny * ny * a, -ny
    o = np.zeros(3)
    for k in range(n):
        u, v = (k + .5) / n, halton(k + 1, 2) + giro
        r, f = math.sqrt(u), 2 * math.pi * v
        x, y, z = r * math.cos(f), r * math.sin(f), math.sqrt(1 - u)
        radiancia(h, quien, fach, atlas, suelo, cie, px, py, pz, tx * x + bx * y + nx * z, ty * x + by * y + ny * z, tz * x + bz * y + nz * z, o)
    out[0] += o[0] / n
    out[1] += o[1] / n
    out[2] += o[2] / n


@njit(cache=True, parallel=True, fastmath=True)
def suelo_rebote(h, quien, fach, atlas, suelo, cie, paso, n):
    out = np.zeros((H // paso, W // paso, 3), np.float32)
    for j in prange(H // paso):
        o = np.zeros(3)
        for i in range(W // paso):
            jj, ii = min(j * paso + paso // 2, H - 1), min(i * paso + paso // 2, W - 1)
            if h[jj, ii] > 0:
                out[j, i] = -1
                continue
            o[:] = 0
            recoge(h, quien, fach, atlas, suelo, cie, X0 + (ii + .5) * TX, Y0 + (jj + .5) * TX, .03, 0., 0., 1., n, halton(j * 7919 + i, 3), o)
            out[j, i] = o
    return out


@njit(cache=True, parallel=True, fastmath=True)
def fachadas(h, quien, fach, atlas0, suelo, cie, luces, cel, solo_directa, salto, n):
    """Irradiancia / pi de cada texel del atlas. salto = cada cuantos texeles se recogen los rebotes."""
    out = np.zeros_like(atlas0)
    for f in prange(len(fach)):
        F = fach[f]
        ux, uy, te = F[2], F[3], F[9]
        nx, ny = uy, -ux
        tw, th = int(math.ceil(F[4] / te)) + 2, int(math.ceil(F[5] / te)) + 2
        o = np.zeros(3)
        for b in range(th):
            for a in range(tw):
                if solo_directa == 0 and (a % salto or b % salto) and a != tw - 1 and b != th - 1:
                    continue
                u, z = min(max((a - .5) * te, .2), F[4] - .2), min(max((b - .5) * te, .1), F[5] - .05)
                x, y = F[0] + ux * u + nx * .75, F[1] + uy * u + ny * .75
                o[:] = 0
                if solo_directa:
                    li, m = cerca(cel, x, y)
                    directa(h, luces, li, m, x, y, z, nx, ny, 0., o)
                else:
                    recoge(h, quien, fach, atlas0, suelo, cie, x, y, z, nx, ny, 0., n, halton(f * 131 + a * 17 + b, 3), o)
                out[int(F[8]) + b, int(F[7]) + a] = o
    return out


@njit(cache=True, parallel=True, fastmath=True)
def rellena(atlas, fach, salto):
    """Entre los texeles recogidos cada `salto`, interpola."""
    out = atlas.copy()
    for f in prange(len(fach)):
        F = fach[f]
        te = F[9]
        tw, th = int(math.ceil(F[4] / te)) + 2, int(math.ceil(F[5] / te)) + 2
        x0, y0 = int(F[7]), int(F[8])
        for b in range(th):
            for a in range(tw):
                a0, b0 = a // salto * salto, b // salto * salto
                a1, b1 = min(a0 + salto, tw - 1), min(b0 + salto, th - 1)
                u = (a - a0) / max(a1 - a0, 1)
                v = (b - b0) / max(b1 - b0, 1)
                for c in range(3):
                    out[y0 + b, x0 + a, c] = (atlas[y0 + b0, x0 + a0, c] * (1 - u) + atlas[y0 + b0, x0 + a1, c] * u) * (1 - v) + (atlas[y0 + b1, x0 + a0, c] * (1 - u) + atlas[y0 + b1, x0 + a1, c] * u) * v
    return out


@njit(cache=True, parallel=True, fastmath=True)
def volumen(h, quien, fach, atlas, suelo, cie, luces, cel, alt, nx, ny, n):
    out = np.zeros((6, len(alt), ny, nx, 3), np.float32)
    ejes = np.array([(1., 0., 0.), (-1., 0., 0.), (0., 1., 0.), (0., -1., 0.), (0., 0., 1.), (0., 0., -1.)])
    for j in prange(ny):
        o, r = np.zeros(3), np.zeros(3)
        for i in range(nx):
            x, y = X0 + i * PASO, Y0 + j * PASO
            ii, jj = min(max(int((x - X0) / TX), 0), W - 1), min(max(int((y - Y0) / TX), 0), H - 1)
            for k in range(len(alt)):
                z = alt[k]
                if h[jj, ii] > z:
                    out[:, k, j, i] = -1
                    continue
                g = halton(j * 311 + i * 17 + k, 3)
                peso = np.zeros(6)
                suma = np.zeros((6, 3))
                for q in range(n):                                  # direcciones repartidas por toda la esfera
                    cz = 1 - 2 * (q + .5) / n
                    sz, f = math.sqrt(1 - cz * cz), 2 * math.pi * (halton(q + 1, 2) + g)
                    dx, dy, dz = sz * math.cos(f), sz * math.sin(f), cz
                    r[:] = 0
                    radiancia(h, quien, fach, atlas, suelo, cie, x, y, z, dx, dy, dz, r)
                    for e in range(6):
                        c = dx * ejes[e, 0] + dy * ejes[e, 1] + dz * ejes[e, 2]
                        if c > 0:
                            peso[e] += c
                            for m in range(3):
                                suma[e, m] += r[m] * c
                li, nl = cerca(cel, x, y)
                for e in range(6):
                    o[:] = 0
                    directa(h, luces, li, nl, x, y, z, ejes[e, 0], ejes[e, 1], ejes[e, 2], o)
                    for m in range(3):
                        out[e, k, j, i, m] = suma[e, m] / max(peso[e], 1e-9) + o[m]
    return out


def dilata(a, vueltas=3):
    """Donde vale < 0 (dentro de un edificio) pone la media de los vecinos validos. a: (..., ny, nx, 3)"""
    for _ in range(vueltas):
        m = a[..., 0] >= 0
        if m.all():
            break
        v = np.where(m[..., None], a, 0)
        s, n = np.zeros_like(a), np.zeros(a.shape[:-1])
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                s += np.roll(v, (dy, dx), (-3, -2))
                n += np.roll(m, (dy, dx), (-2, -1))
        k = ~m & (n > 0)
        a = a.copy()
        a[k] = s[k] / n[k][..., None]
    a[a < 0] = 0
    return a


def crece(a, k):
    """Ampliacion bilineal por k."""
    h, w = a.shape[:2]
    y, x = (np.arange(h * k) + .5) / k - .5, (np.arange(w * k) + .5) / k - .5
    y0, x0 = np.clip(np.floor(y).astype(int), 0, h - 2), np.clip(np.floor(x).astype(int), 0, w - 2)
    v, u = np.clip(y - y0, 0, 1)[:, None, None].astype(np.float32), np.clip(x - x0, 0, 1)[None, :, None].astype(np.float32)
    f = a[:, x0] * (1 - u) + a[:, x0 + 1] * u
    return f[y0] * (1 - v) + f[y0 + 1] * v


def main(sal, q=1.):
    t0 = time.time()
    C = S.ciudad()
    M = malla.Malla()
    malla.reparte(C)
    luces = malla.farolas(M, C).astype(np.float64)
    calle.todo(M, C)                                               # carteles, marquesinas, podio y coches aparcados
    luces = np.concatenate([luces, np.array(M.extra, np.float64)])
    h, quien = alturas(C)
    for x, y, _, g, m, *_ in C["aparcados"]:                       # dos cajas por coche: la carroceria y la cabina
        L, A = calle.MEDIDAS[int(m)]
        cg, sg = math.cos(g), math.sin(g)
        for a, b, o, z in ((A / 2, L / 2, 0., .78), (A / 2 - .15, L * .26, -.25, 1.42)):
            r = int(L / TX) + 2
            i, j = int((x - X0) / TX), int((y - Y0) / TX)
            X, Y = np.meshgrid(X0 + (np.arange(i - r, i + r + 1) + .5) * TX - x, Y0 + (np.arange(j - r, j + r + 1) + .5) * TX - y)
            d = (np.abs(X * cg - Y * sg) < a) & (np.abs(X * sg + Y * cg - o) < b)
            v = h[j - r:j + r + 1, i - r:i + r + 1]
            v[d & (v < z)] = z
    aw, ah = C["atlas"]
    fach = np.zeros((len(C["fachadas"]), 17))
    for i, f in enumerate(C["fachadas"]):
        t = (f["p1"] - f["p0"]) / f["an"]
        abierto, tono, _ = S.comercio(f)
        esc = np.array([1., .80, .58]) * (1 - .35 * (tono > .7)) + np.array([0., .08, .30]) * (tono > .7)
        esc = esc * .42 * abierto
        ven = np.array([1., .70, .42]) * (.022 if f["estilo"] != 2 else .045)
        fach[i] = (*f["p0"], *t, f["an"], f["alto"], f["bajo"], f["tx"], f["ty"], f["texel"], *esc, *ven, .34)
    cel = np.full((H * 1 // 64 + 1, W // 64 + 1, 64), -1, np.int64)
    for j in range(cel.shape[0]):
        for i in range(cel.shape[1]):
            cx, cy = X0 + i * 32 + 16, Y0 + j * 32 + 16
            d = np.hypot(luces[:, 0] - cx, luces[:, 1] - cy)
            k = np.argsort(d)[:64]
            k = k[d[k] < 62]
            cel[j, i, :len(k)] = k
    cie = K.mapa(256, 64, False).astype(np.float64) * .92
    vacio = np.zeros((ah, aw, 3), np.float32)
    print("preparado %.1f s" % (time.time() - t0), flush=True)
    sd = suelo_directo(h, luces, cel, 1)
    fd = fachadas(h, quien, fach, vacio, sd, cie, luces, cel, 1, 1, 0)
    print("luz directa %.1f s" % (time.time() - t0), flush=True)
    # dos vueltas de rebotes: la segunda ve lo que ilumino la primera
    suelo, atlas = sd, fd
    for v, (ps, n) in enumerate(((8, 48), (4, int(160 * q) + 16))):
        r = suelo_rebote(h, quien, fach, atlas, suelo, cie, ps, n)
        fr = rellena(fachadas(h, quien, fach, atlas, suelo, cie, luces, cel, 0, 6 if v == 0 else 3, n), fach, 6 if v == 0 else 3)
        r = crece(dilata(r, 6), ps)
        suelo, atlas = np.where(h[..., None] > 0, 0, sd + r).astype(np.float32), (fd + fr).astype(np.float32)
        print("rebote %d, %.1f s, suelo medio %.4f, fachada media %.4f" % (v + 1, time.time() - t0, suelo[h == 0].mean(), atlas.mean()), flush=True)
    nx, ny = int(W * TX / PASO), int(H * TX / PASO)
    vol = dilata(volumen(h, quien, fach, atlas, suelo, cie, luces, cel, Z, nx, ny, int(120 * q) + 24), 4)
    print("volumen %.1f s" % (time.time() - t0), flush=True)
    # los edificios llevan la luz del borde hacia dentro, para que al leer entre texeles no se oscurezca el pie de la fachada
    s2 = dilata(np.where(h[..., None] > 0, -1., suelo), 3)
    meta = dict(suelo=dict(x0=X0, y0=Y0, texel=TX, w=W, h=H), volumen=dict(x0=X0, y0=Y0, paso=PASO, nx=nx, ny=ny, z=[float(z) for z in Z]), cielo=dict(arriba=K.ARRIBA, abajo=K.ABAJO), atlas=[aw, ah], bruma=[.0011, 45., .55])
    vol = np.concatenate([vol, vol.mean(0, keepdims=True)])
    pack.write_pack(os.path.join(sal, "luz.pack"), meta, dict(suelo=rgb9e5(s2), fachada=rgb9e5(atlas), volumen=rgb9e5(vol.reshape(7 * len(Z), ny, nx, 3)), cielo=rgb9e5(K.mapa(2048, 512))))
    np.save(os.path.join(AQUI, "..", "..", "registros", "suelo.npy"), suelo)
    print("hecho en %.1f s" % (time.time() - t0), json.dumps({"suelo_max": float(suelo.max()), "volumen_medio": float(vol.mean())}))
    return suelo, atlas


if __name__ == "__main__":
    s, a = main(sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 1.)
    from PIL import Image

    def rev(x):
        return (np.clip(1 - np.exp(-x * 7), 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)
    reg = os.path.join(AQUI, "..", "..", "registros")
    Image.fromarray(rev(s[::-1])).crop((520, 380, 1920, 1900)).save(os.path.join(reg, "luz_suelo.png"))
    Image.fromarray(rev(a[::-1])).save(os.path.join(reg, "luz_fachada.png"))
