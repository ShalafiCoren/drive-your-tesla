# -*- coding: utf-8 -*-
"""El cielo del anochecer: el sol se ha puesto hace un rato por el norte-noroeste, al fondo de la avenida.
Radiancia en las mismas unidades que la luz de la ciudad. dir: (..., 3), X este, Y norte, Z arriba.

    from cielo import cielo, mapa
    python -I cielo.py FOTO.png          # el cielo entero, revelado a ojo, para mirarlo
"""
import math
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
import numpy as np  # noqa: E402

SOL = math.radians(-22.)                 # rumbo del resplandor: 0 = norte, negativo = hacia el oeste
ARRIBA, ABAJO = 90., -4.                 # elevaciones que cubre el mapa, grados


def liso(d):
    """Cielo sin nubes."""
    d = np.asarray(d, np.float64)
    e = np.degrees(np.arcsin(np.clip(d[..., 2], -1, 1)))
    h = np.hypot(d[..., 0], d[..., 1]) + 1e-9
    c = (d[..., 0] * math.sin(SOL) + d[..., 1] * math.cos(SOL)) / h          # 1 = hacia el resplandor
    lado = np.clip(.5 + .5 * c, 0, 1)
    e = np.maximum(e, 0.)[..., None]
    lado = lado[..., None]
    cenit = np.array([.0052, .0128, .0400])
    alto = np.array([.0105, .0250, .0620])
    lejos = np.array([.0300, .0325, .0490])                                      # horizonte de espaldas al sol, con la sombra de la Tierra
    rosa = np.array([.105, .058, .050])
    fuego = np.array([.450, .160, .042])
    base = cenit + (alto - cenit) * np.exp(-e / 34.)
    base = base + (lejos - base) * np.exp(-e / 9.) * .75
    g = lado ** 3.2
    base = base + (rosa * (g * np.exp(-((e - 4.) / 7.5) ** 2)) + fuego * (lado ** 7 * np.exp(-e / 4.6)))
    # resplandor de la propia ciudad en la bruma baja
    return base + np.array([.032, .020, .011]) * np.exp(-e / 7.)


def ruido(x, y, n, sem):
    """Ruido de valor periodico en x (periodo n), suave."""
    rng = np.random.default_rng(sem)
    g = rng.random((512, n))
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    u, v = x - xi, y - yi
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    a = g[yi % 512, xi % n]
    b = g[yi % 512, (xi + 1) % n]
    c = g[(yi + 1) % 512, xi % n]
    d = g[(yi + 1) % 512, (xi + 1) % n]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


def nubes(d):
    """Opacidad 0..1 de un techo roto de estratos: se ven largas hacia el horizonte. Plano a la altura 1 visto desde abajo."""
    z = np.maximum(d[..., 2], .015)
    x, y = d[..., 0] / (z + .10), d[..., 1] / (z + .10)
    a = math.radians(24)
    u, v = (x * math.cos(a) - y * math.sin(a)) * .42, (x * math.sin(a) + y * math.cos(a)) * 1.05
    s, amp, f, tot = 0., .5, 1.55, 0.
    for k in range(7):
        s = s + amp * ruido(u * f + 100 + 7.3 * k, v * f + 200 + 3.1 * k, 512, 40 + k)
        tot += amp
        amp *= .54
        f *= 2.03
    s = s / tot
    grande = ruido(u * .5 + 60, v * .5 + 90, 512, 99)
    c = np.clip((s + (grande - .5) * .42 - .485) / .20, 0, 1)
    return c * c * (3 - 2 * c), s


def cielo(d):
    d = np.asarray(d, np.float64)
    base = liso(d)
    a, s = nubes(d)
    e = np.degrees(np.arcsin(np.clip(d[..., 2], 0, 1)))[..., None]
    h = np.hypot(d[..., 0], d[..., 1]) + 1e-9
    lado = np.clip(.5 + .5 * (d[..., 0] * math.sin(SOL) + d[..., 1] * math.cos(SOL)) / h, 0, 1)[..., None]
    # por debajo, las nubes son gris azulado; hacia el sol puesto les queda el canto rosa y naranja; sobre la ciudad, algo de luz calida
    gris = np.array([.0150, .0175, .0260]) + np.array([.020, .013, .008]) * np.exp(-e / 25.)
    canto = (np.array([.270, .108, .062]) * lado ** 5 * np.exp(-e / 20.) + np.array([.062, .038, .040]) * lado ** 2 * np.exp(-e / 32.))
    fino = (a * (1 - a) * 4)[..., None]
    nube = gris + canto * (.35 + .65 * fino)
    k = (a[..., None] * np.clip(e / 7., 0, 1) ** .7) * .88
    return base * (1 - k) + nube * k


def direcciones(w, h):
    az = (np.arange(w) + .5) / w * 2 * math.pi - math.pi                      # u = .5 es el norte (+Y)
    el = np.radians(ARRIBA + (ABAJO - ARRIBA) * (np.arange(h) + .5) / h)
    A, E = np.meshgrid(az, el)
    return np.stack([np.sin(A) * np.cos(E), np.cos(A) * np.cos(E), np.sin(E)], -1)


def mapa(w=2048, h=512, con_nubes=True):
    d = direcciones(w, h)
    return (cielo if con_nubes else liso)(d)


if __name__ == "__main__":
    from PIL import Image
    m = mapa(2048, 512) * 9
    x = np.clip((m * (2.51 * m + .03)) / (m * (2.43 * m + .59) + .14), 0, 1)
    Image.fromarray((x ** (1 / 2.2) * 255).astype(np.uint8)).save(sys.argv[1])
