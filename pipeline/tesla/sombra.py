"""Ajusta la fórmula cerrada de la sombra del coche en el suelo (beside_shade, src/render/wgsl/outside_light.wgsl) a la sombra trazada en luz.py.

    python -I pipeline/tesla/sombra.py

Escribe los números que van en el sombreador y el error medio. La fórmula es la del original: carrocería = caja sobre el suelo, cada rueda = cilindro que se apoya en él."""
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from scipy.optimize import least_squares

l = np.load(OBRA + "luz.npz")
S, X, Y = l["suelo"], *np.meshgrid(l["sx"], l["sy"])
sat = lambda x: np.clip(x, 0, 1)
suave = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(sat((x - a) / (b - a)))
at = np.arctan


def pared(a, b0, b1, c0, c1):
    k = lambda h: a / np.sqrt(a * a + np.maximum(h, 0) ** 2)
    kx, ky = k(c0), k(c1)
    return (kx * (at(b1 * kx / a) - at(b0 * kx / a)) - ky * (at(b1 * ky / a) - at(b0 * ky / a))) / (2 * np.pi)


def placa(lx, ly, hx, hy, h):
    r = lambda v: 1 / np.sqrt(v * v + h * h)
    return (hx * r(hx) * (at(hy * r(hx)) - at(ly * r(hx))) - lx * r(lx) * (at(hy * r(lx)) - at(ly * r(lx))) + hy * r(hy) * (at(hx * r(hy)) - at(lx * r(hy))) - ly * r(ly) * (at(hx * r(ly)) - at(lx * r(ly)))) / (2 * np.pi)


def sombra(p, X, Y):
    cola, morro, medio, bajo, lado, frente, atras, ancho = p
    x, y = np.abs(X), Y
    c = placa(-medio - x, cola - y, medio - x, morro - y, bajo)
    c = c + np.where(x > medio, pared(np.maximum(x - medio, 0) + .002, cola - y, morro - y, bajo, lado), 0)
    c = c + np.where(y > morro, pared(np.maximum(y - morro, 0) + .002, -medio - x, medio - x, bajo, frente), 0) + np.where(y < cola, pared(np.maximum(cola - y, 0) + .002, -medio - x, medio - x, bajo, atras), 0)
    wx, wy, H = np.abs(x - VIA), np.abs(np.abs(y) - EJE), RADIO
    d2 = wy * wy + H * H
    s = 1.6 * (np.sqrt(d2) - RADIO) + .004
    g = lambda u: u / (1 + u * u) + at(u)
    r = RADIO * H / d2 * (g((wx + ancho) / s) - g((wx - ancho) / s)) / np.pi
    q = pared(np.maximum(wx - ancho, 0) + .002, -.33 - wy, .33 - wy, 0, .6)
    r = np.where(wx > ancho, q + r * (1 - 2 * q), r)
    a, b = sat(c), sat(r)
    borde = suave(5, 6, np.abs(y)) + suave(3.4, 4.4, x)
    return (a + (1 - suave(medio - .02, medio + .08, x)) * b * (1 - a) + suave(medio - .02, medio + .08, x) * np.maximum(b - a, 0)) * (1 - sat(borde))


if __name__ == "__main__":
    k = (np.abs(X) < 4.2) & (np.abs(Y) < 5.8)
    p0 = [-2.3, 2.2, .90, .16, .75, .45, .70, ANCHO]
    r = least_squares(lambda p: (sombra(p, X, Y) - S)[k], p0, bounds=([-2.45, 1.8, .7, .08, .2, .1, .1, .08], [-1.9, 2.35, .95, .35, 1.5, 1.2, 1.4, .16]))
    e = (sombra(r.x, X, Y) - S)[k]
    di("cola %.3f morro %.3f medio %.3f bajo %.3f lado %.3f frente %.3f atras %.3f ancho %.3f" % tuple(r.x))
    di("error medio %.4f, máximo %.3f; con los números de salida %.4f" % (np.sqrt((e ** 2).mean()), np.abs(e).max(), np.sqrt((((sombra(p0, X, Y) - S)[k]) ** 2).mean())))
    for x in (0, .5, .8, .95, 1.2, 1.6, 2.2, 3):
        i = np.argmin(np.abs(l["sx"] - x))
        di("x %.2f" % l["sx"][i], "  ".join("%.2f/%.2f" % (S[j, i], sombra(r.x, X, Y)[j, i]) for j in range(10, 120, 11)))
