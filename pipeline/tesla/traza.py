"""Trazador de rayos en el procesador (numba, 4 hilos): árbol de cajas, choque más cercano y reparto de la luz en las 24 direcciones del juego (docs/ARCHITECTURE.md)."""
import os

os.environ.setdefault("NUMBA_NUM_THREADS", "4")

import numba as nb
import numpy as np

J = dict(cache=True, fastmath=True, nogil=True)


@nb.njit(**J)
def _cajas(P, F):
    n = len(F)
    lo, hi = np.empty((n, 3), np.float32), np.empty((n, 3), np.float32)
    for i in range(n):
        for k in range(3):
            a, b, c = P[F[i, 0], k], P[F[i, 1], k], P[F[i, 2], k]
            lo[i, k], hi[i, k] = min(a, b, c), max(a, b, c)
    return lo, hi


@nb.njit(**J)
def _arbol(lo, hi):
    """Árbol por reparto de superficie con 16 casillas. Nodo: caja, hijo izquierdo (el derecho es el siguiente) o primera cara, número de caras (0 = no es hoja)."""
    n = len(lo)
    o = np.arange(n)
    cen = (lo + hi) * np.float32(.5)
    nl, nh, a, c = np.empty((2 * n, 3), np.float32), np.empty((2 * n, 3), np.float32), np.zeros(2 * n, np.int32), np.zeros(2 * n, np.int32)
    usados = 1
    pila = [(0, 0, n)]
    B = 16
    while pila:
        nodo, i0, i1 = pila.pop()
        l, h, cl, ch = np.full(3, np.float32(1e9)), np.full(3, np.float32(-1e9)), np.full(3, np.float32(1e9)), np.full(3, np.float32(-1e9))
        for q in range(i0, i1):
            t = o[q]
            for k in range(3):
                l[k], h[k], cl[k], ch[k] = min(l[k], lo[t, k]), max(h[k], hi[t, k]), min(cl[k], cen[t, k]), max(ch[k], cen[t, k])
        nl[nodo], nh[nodo] = l, h
        m = i1 - i0
        mejor, eje, corte = np.float32(1e30), -1, 0
        if m > 4:
            for k in range(3):
                w = ch[k] - cl[k]
                if w < 1e-7:
                    continue
                bl, bh, bn = np.full((B, 3), np.float32(1e9)), np.full((B, 3), np.float32(-1e9)), np.zeros(B, np.int64)
                e = np.float32(B * .9999) / w
                for q in range(i0, i1):
                    t = o[q]
                    b = int((cen[t, k] - cl[k]) * e)
                    bn[b] += 1
                    for j in range(3):
                        bl[b, j], bh[b, j] = min(bl[b, j], lo[t, j]), max(bh[b, j], hi[t, j])
                der = np.zeros(B, np.float32)
                x, y, s = np.full(3, np.float32(1e9)), np.full(3, np.float32(-1e9)), 0
                for b in range(B - 1, 0, -1):
                    s += bn[b]
                    for j in range(3):
                        x[j], y[j] = min(x[j], bl[b, j]), max(y[j], bh[b, j])
                    d0, d1, d2 = max(y[0] - x[0], 0), max(y[1] - x[1], 0), max(y[2] - x[2], 0)
                    der[b] = s * (d0 * d1 + d1 * d2 + d2 * d0)
                x, y, s = np.full(3, np.float32(1e9)), np.full(3, np.float32(-1e9)), 0
                for b in range(B - 1):
                    s += bn[b]
                    for j in range(3):
                        x[j], y[j] = min(x[j], bl[b, j]), max(y[j], bh[b, j])
                    d0, d1, d2 = max(y[0] - x[0], 0), max(y[1] - x[1], 0), max(y[2] - x[2], 0)
                    g = s * (d0 * d1 + d1 * d2 + d2 * d0) + der[b + 1]
                    if s > 0 and s < m and g < mejor:
                        mejor, eje, corte = g, k, b
        if eje < 0:
            if m > 8:                                                       # todas en el mismo sitio: por la mitad
                mitad = (i0 + i1) // 2
            else:
                a[nodo], c[nodo] = i0, m
                continue
        else:
            e, i, j = np.float32(B * .9999) / (ch[eje] - cl[eje]), i0, i1 - 1
            while i <= j:
                if int((cen[o[i], eje] - cl[eje]) * e) <= corte:
                    i += 1
                else:
                    o[i], o[j] = o[j], o[i]
                    j -= 1
            mitad = i
        a[nodo] = usados
        pila.append((usados, i0, mitad))
        pila.append((usados + 1, mitad, i1))
        usados += 2
    return nl[:usados].copy(), nh[:usados].copy(), a[:usados].copy(), c[:usados].copy(), o


@nb.njit(**J)
def _prepara(P, F, o):
    T = np.empty((len(F), 9), np.float32)
    for q in range(len(o)):
        a, b, c = F[o[q], 0], F[o[q], 1], F[o[q], 2]
        for k in range(3):
            T[q, k], T[q, 3 + k], T[q, 6 + k] = P[a, k], P[b, k] - P[a, k], P[c, k] - P[a, k]
    return T


class Escena:
    """Triángulos con un número cada uno; toca() devuelve ese número."""

    def __init__(self, P, F):
        P, F = np.ascontiguousarray(P, np.float32), np.ascontiguousarray(F, np.int64)
        self.nl, self.nh, self.a, self.c, self.o = _arbol(*_cajas(P, F))
        self.T = _prepara(P, F, self.o)

    @property
    def datos(self):
        return self.nl, self.nh, self.a, self.c, self.T, self.o


@nb.njit(inline="always", **J)
def _caja(nl, nh, n, ox, oy, oz, ix, iy, iz, lejos):
    a, b = (nl[n, 0] - ox) * ix, (nh[n, 0] - ox) * ix
    t0, t1 = min(a, b), max(a, b)
    a, b = (nl[n, 1] - oy) * iy, (nh[n, 1] - oy) * iy
    t0, t1 = max(t0, min(a, b)), min(t1, max(a, b))
    a, b = (nl[n, 2] - oz) * iz, (nh[n, 2] - oz) * iz
    t0, t1 = max(t0, min(a, b)), min(t1, max(a, b))
    return t0 if t1 >= max(t0, np.float32(0)) and t0 < lejos else np.float32(1e30)


@nb.njit(**J)
def toca(nl, nh, na, nc, T, o, ox, oy, oz, dx, dy, dz, lejos, pila):
    """Choque más cercano: (distancia, triángulo o -1)."""
    f = np.float32
    ix, iy, iz = f(1) / (dx if abs(dx) > 1e-9 else f(1e-9)), f(1) / (dy if abs(dy) > 1e-9 else f(1e-9)), f(1) / (dz if abs(dz) > 1e-9 else f(1e-9))
    s, quien, n = 0, -1, 0
    if _caja(nl, nh, 0, ox, oy, oz, ix, iy, iz, lejos) > 1e29:
        return lejos, -1
    while True:
        if nc[n]:
            for q in range(na[n], na[n] + nc[n]):
                e1x, e1y, e1z, e2x, e2y, e2z = T[q, 3], T[q, 4], T[q, 5], T[q, 6], T[q, 7], T[q, 8]
                px, py, pz = dy * e2z - dz * e2y, dz * e2x - dx * e2z, dx * e2y - dy * e2x
                det = e1x * px + e1y * py + e1z * pz
                if abs(det) < 1e-14:
                    continue
                inv = f(1) / det
                tx, ty, tz = ox - T[q, 0], oy - T[q, 1], oz - T[q, 2]
                u = (tx * px + ty * py + tz * pz) * inv
                if u < 0 or u > 1:
                    continue
                qx, qy, qz = ty * e1z - tz * e1y, tz * e1x - tx * e1z, tx * e1y - ty * e1x
                v = (dx * qx + dy * qy + dz * qz) * inv
                if v < 0 or u + v > 1:
                    continue
                t = (e2x * qx + e2y * qy + e2z * qz) * inv
                if t > 0 and t < lejos:
                    lejos, quien = t, q
        else:
            a = na[n]
            ta, tb = _caja(nl, nh, a, ox, oy, oz, ix, iy, iz, lejos), _caja(nl, nh, a + 1, ox, oy, oz, ix, iy, iz, lejos)
            if ta < 1e29 or tb < 1e29:
                if ta <= tb:
                    if tb < 1e29:
                        pila[s] = a + 1
                        s += 1
                    n = a
                else:
                    if ta < 1e29:
                        pila[s] = a
                        s += 1
                    n = a + 1
                continue
        if s == 0:
            break
        s -= 1
        n = pila[s]
    return lejos, (o[quien] if quien >= 0 else -1)


@nb.njit(inline="always", **J)
def base(nx, ny, nz):
    s = np.float32(1) if nz >= 0 else np.float32(-1)
    a = np.float32(-1) / (s + nz)
    b = nx * ny * a
    return 1 + s * nx * nx * a, s * b, -s * nx, b, s + ny * ny * a, -ny


@nb.njit(inline="always", **J)
def coseno(u, v, nx, ny, nz):
    """Dirección al azar alrededor de n, más densa cuanto más de frente."""
    r, f = np.sqrt(u), np.float32(6.2831853) * v
    x, y, z = r * np.cos(f), r * np.sin(f), np.sqrt(max(1 - u, 0))
    ax, ay, az, bx, by, bz = base(nx, ny, nz)
    return ax * x + bx * y + nx * z, ay * x + by * y + ny * z, az * x + bz * y + nz * z


@nb.njit(inline="always", **J)
def lobulos(dx, dy, dz):
    """Las direcciones del juego que comparten d: dos acimuts y dos alturas con sus pesos."""
    az = np.arctan2(dx, dy) * np.float32(1.2732395)                         # en octavos de vuelta
    j = np.floor(az)
    f = az - j
    s = np.sin(np.float32(1.5707963) * f)
    s = s * s
    el = np.arcsin(max(min(dz, 1), -1)) * np.float32(57.29578)
    if el < 8:
        b, t = 0, min(max((el + 25) / 33, 0), 1)
    else:
        b, t = 1, min(max((el - 8) / 37, 0), 1)
    h = np.sin(np.float32(1.5707963) * t)
    j0 = int(j) & 7
    return j0, (j0 + 1) & 7, 1 - s, s, b, 1 - h * h, h * h


@nb.njit(inline="always", **J)
def azar(x):
    x = (x ^ (x >> np.uint64(12))) & np.uint64(0xFFFFFFFFFFFFFFFF)
    x = x ^ (x << np.uint64(25))
    x = x ^ (x >> np.uint64(27))
    return x, np.float32((x * np.uint64(0x2545F4914F6CDD1D)) >> np.uint64(40)) * np.float32(5.9604645e-08)


@nb.njit(parallel=True, cache=True, fastmath=True)
def luz(nl, nh, na, nc, T, o, gris, pasa, P, N, F, ini, caras, eje, vueltas, sube, muestras, rebotes, suelo):
    """Luz que llega a cada punto desde cada una de las 24 direcciones, con rebotes (T), y cuánto se ve del mundo en cada una (S).
    gris: lo clara que es cada cara; pasa: > 0 = cristal que deja pasar esa parte. ini, caras: qué caras tocan cada punto. eje (n, 4): centro de la rueda del punto y 1, o ceros; vueltas: posiciones de la rueda que se promedian; sube: sin usar.
    El suelo brilla como lo ve la sonda del juego, menos lo que el propio coche le tapa."""
    f = np.float32
    n = len(P)
    sal, ve = np.zeros((n, 24), np.float32), np.zeros((n, 24), np.float32)
    pasos = 512
    g1, g2, g3, g4, g5 = f(.8566748838545029), f(.733891856627126), f(.6287067210378087), f(.5385972572236101), f(.46140274277638993)
    for tanda in nb.prange((n + pasos - 1) // pasos):
        pila = np.empty(96, np.int32)
        hecho, cuenta = np.empty(24, np.float32), np.empty(24, np.float32)
        for i in range(tanda * pasos, min(n, (tanda + 1) * pasos)):
            m = ini[i + 1] - ini[i]
            if m == 0:
                continue
            hecho[:], cuenta[:] = 0, 0
            x = np.uint64(i * 2654435761 + 88172645463325252)
            rueda = eje[i, 3] > 0                                           # con fastmath no vale preguntar por nan
            for k in range(muestras):
                u0, u1, u2, u3, u4 = f((.5 + (k + 1) * g1) % 1), f((.5 + (k + 1) * g2) % 1), f((.5 + (k + 1) * g3) % 1), f((.5 + (k + 1) * g4) % 1), f((.5 + (k + 1) * g5) % 1)
                t = caras[ini[i] + min(int(u2 * m), m - 1)]
                a, b, c = F[t, 0], F[t, 1], F[t, 2]
                if a != i:                                                  # el punto i, el primero
                    if b == i:
                        a, b, c = b, c, a
                    else:
                        a, b, c = c, a, b
                if u3 + u4 > 1:
                    u3, u4 = 1 - u3, 1 - u4
                u3, u4 = u3 * f(.6), u4 * f(.6)
                w = 1 - u3 - u4
                px, py, pz = P[a, 0] * w + P[b, 0] * u3 + P[c, 0] * u4, P[a, 1] * w + P[b, 1] * u3 + P[c, 1] * u4, P[a, 2] * w + P[b, 2] * u3 + P[c, 2] * u4
                nx, ny, nz = N[a, 0] * w + N[b, 0] * u3 + N[c, 0] * u4, N[a, 1] * w + N[b, 1] * u3 + N[c, 1] * u4, N[a, 2] * w + N[b, 2] * u3 + N[c, 2] * u4
                l = 1 / max(np.sqrt(nx * nx + ny * ny + nz * nz), f(1e-9))
                nx, ny, nz = nx * l, ny * l, nz * l
                e1x, e1y, e1z, e2x, e2y, e2z = P[b, 0] - P[a, 0], P[b, 1] - P[a, 1], P[b, 2] - P[a, 2], P[c, 0] - P[a, 0], P[c, 1] - P[a, 1], P[c, 2] - P[a, 2]
                gx, gy, gz = e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x
                l = 1 / max(np.sqrt(gx * gx + gy * gy + gz * gz), f(1e-12))
                gx, gy, gz = gx * l, gy * l, gz * l
                if gx * nx + gy * ny + gz * nz < 0:
                    gx, gy, gz = -gx, -gy, -gz
                if rueda:                                                   # una de las posiciones de la rueda, y delante o detrás
                    q = k % (2 * vueltas)
                    an = f(6.2831853) * f(q // 2) / f(vueltas)
                    cs, sn = f(np.cos(an)), f(np.sin(an))
                    y0, z0 = py - eje[i, 1], pz - eje[i, 2]
                    lado = f(1) if (q & 1) == 0 else f(-1)
                    py, pz = eje[i, 1] * lado + y0 * cs - z0 * sn, eje[i, 2] + y0 * sn + z0 * cs
                    ny, nz = ny * cs - nz * sn, ny * sn + nz * cs
                    gy, gz = gy * cs - gz * sn, gy * sn + gz * cs
                dx, dy, dz = coseno(u0, u1, nx, ny, nz)
                cosn = dx * nx + dy * ny + dz * nz
                q = dx * gx + dy * gy + dz * gz
                if q < f(.02):                                              # por debajo de su propia cara: se refleja hacia fuera
                    dx, dy, dz = dx + (f(.04) - 2 * q) * gx, dy + (f(.04) - 2 * q) * gy, dz + (f(.04) - 2 * q) * gz
                    l = 1 / np.sqrt(dx * dx + dy * dy + dz * dz)
                    dx, dy, dz = dx * l, dy * l, dz * l
                ox, oy, oz = px + gx * f(3e-4), py + gy * f(3e-4), pz + gz * f(3e-4)
                j0, j1, a0, a1, b0, h0, h1 = lobulos(dx, dy, dz)
                iw = 1 / max(cosn, f(.08))
                thr, primero, visto = f(1), True, f(0)
                rb = 0
                cristales = 0
                while True:
                    lejos = f(60)
                    al_suelo = dz < -1e-5 and oz > 0
                    if al_suelo:
                        lejos = min(lejos, oz / -dz)
                    dist, q = toca(nl, nh, na, nc, T, o, ox, oy, oz, dx, dy, dz, lejos, pila)
                    if q >= 0 and pasa[q] > 0:                              # cristal: sigue recto, más flojo
                        thr *= pasa[q]
                        ox, oy, oz = ox + dx * (dist + f(4e-4)), oy + dy * (dist + f(4e-4)), oz + dz * (dist + f(4e-4))
                        cristales += 1
                        if cristales > 12:
                            break
                        continue
                    if q < 0:
                        claro = f(1)
                        if al_suelo and lejos < 60:                         # el suelo: brilla en esa dirección lo que el coche le deje
                            sx, sy = ox + dx * lejos, oy + dy * lejos
                            x, r0 = azar(x)
                            x, r1 = azar(x)
                            ex, ey, ez = coseno(r0, r1, f(0), f(0), f(1))
                            dd, qq = toca(nl, nh, na, nc, T, o, sx, sy, f(5e-4), ex, ey, ez, f(60), pila)
                            claro = f(1) if qq < 0 else (f(.7) if pasa[qq] > 0 else f(.06))
                        if primero:                                         # para los reflejos: también el suelo en sombra se ve oscuro en la chapa
                            visto = thr * claro
                        thr *= claro
                        j2, j3, c0, c1, d0, k0, k1 = lobulos(dx, dy, dz)
                        sal[i, d0 * 8 + j2] += thr * c0 * k0
                        sal[i, d0 * 8 + j3] += thr * c1 * k0
                        sal[i, d0 * 8 + 8 + j2] += thr * c0 * k1
                        sal[i, d0 * 8 + 8 + j3] += thr * c1 * k1
                        break
                    primero = False
                    rb += 1
                    thr *= gris[q]
                    if rb > rebotes or thr < f(.004):
                        break
                    # nuevo rumbo desde la cara tocada
                    t = q
                    ox, oy, oz = ox + dx * dist, oy + dy * dist, oz + dz * dist
                    hx, hy, hz = cara_normal(P, F, t)
                    if hx * dx + hy * dy + hz * dz > 0:
                        hx, hy, hz = -hx, -hy, -hz
                    ox, oy, oz = ox + hx * f(3e-4), oy + hy * f(3e-4), oz + hz * f(3e-4)
                    x, r0 = azar(x)
                    x, r1 = azar(x)
                    dx, dy, dz = coseno(r0, r1, hx, hy, hz)
                hecho[b0 * 8 + j0] += visto * iw * a0 * h0
                hecho[b0 * 8 + j1] += visto * iw * a1 * h0
                hecho[b0 * 8 + 8 + j0] += visto * iw * a0 * h1
                hecho[b0 * 8 + 8 + j1] += visto * iw * a1 * h1
                cuenta[b0 * 8 + j0] += iw * a0 * h0
                cuenta[b0 * 8 + j1] += iw * a1 * h0
                cuenta[b0 * 8 + 8 + j0] += iw * a0 * h1
                cuenta[b0 * 8 + 8 + j1] += iw * a1 * h1
            tot, tc = f(0), f(0)
            for q in range(24):
                sal[i, q] /= muestras
                tot += hecho[q]
                tc += cuenta[q]
            media = tot / max(tc, f(1e-9))
            for q in range(24):                                             # donde apenas hay muestras, la media de todas
                ve[i, q] = (hecho[q] + media * f(.004) * tc) / (cuenta[q] + f(.004) * tc)
    return sal, ve


@nb.njit(inline="always", **J)
def cara_normal(P, F, t):
    a, b, c = F[t, 0], F[t, 1], F[t, 2]
    e1x, e1y, e1z, e2x, e2y, e2z = P[b, 0] - P[a, 0], P[b, 1] - P[a, 1], P[b, 2] - P[a, 2], P[c, 0] - P[a, 0], P[c, 1] - P[a, 1], P[c, 2] - P[a, 2]
    gx, gy, gz = e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x
    l = 1 / max(np.sqrt(gx * gx + gy * gy + gz * gz), np.float32(1e-12))
    return gx * l, gy * l, gz * l


@nb.njit(parallel=True, cache=True, fastmath=True)
def suelo_tapado(nl, nh, na, nc, T, o, pasa, X, Y, muestras):
    """Parte del cielo que el coche le quita al suelo en cada punto (X, Y)."""
    f = np.float32
    r = np.zeros(len(X), np.float32)
    for i in nb.prange(len(X)):
        pila = np.empty(96, np.int32)
        s = f(0)
        for k in range(muestras):
            dx, dy, dz = coseno(f((.5 + (k + 1) * .7548776662466927) % 1), f((.5 + (k + 1) * .5698402909980532) % 1), f(0), f(0), f(1))
            d, q = toca(nl, nh, na, nc, T, o, f(X[i]), f(Y[i]), f(2e-4), dx, dy, dz, f(60), pila)
            if q >= 0:
                s += 1 - pasa[q] * f(.5)
        r[i] = s / muestras
    return r
