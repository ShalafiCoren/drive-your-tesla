# -*- coding: utf-8 -*-
"""El plano de la ciudad: linea central del circuito, calles, manzanas, solares, farolas, arboles, vallas y muros.
Todo lo demas (malla, luz, fisica) sale de aqui. Metros; X este, Y norte.

    from trazado import plano;  P = plano()          # diccionario con todo
    python -I trazado.py MAPA.png                    # dibuja el plano, para mirarlo

El circuito va en el sentido de las agujas del reloj (casi todo curvas a derechas). La circulacion es por la derecha.
"""
import math
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
import numpy as np  # noqa: E402

DS = .25
CURB = .14
SEMILLA = 2024

# ---------------------------------------------------------------- calles
# La avenida tiene dos calzadas: la nuestra (centro x = 0) y la contraria (centro x = -16), con una isleta de 5 m entre las dos.
AV = dict(mia=0., hw=5.5, isleta=(-10.5, -5.5), otra=-16., acera=6.5)
# eje V = de sur a norte (x fija), H = de oeste a este (y fija); p = posicion, hw = media anchura, a..b = desde, hasta
CALLES = {
    "avenida": dict(n="Avenida del Puerto", eje="V", p=0., hw=5.5, a=-330., b=760.),
    "contraria": dict(n="Avenida del Puerto", eje="V", p=-16., hw=5.5, a=-330., b=760.),
    "faro": dict(n="Calle del Faro", eje="V", p=-190., hw=4.8, a=-330., b=760.),
    "seda": dict(n="Calle de la Seda", eje="V", p=180., hw=4.8, a=-330., b=760.),
    "fuente": dict(n="Calle de la Fuente", eje="V", p=380., hw=4.8, a=-330., b=760.),
    "corta": dict(n="Calle Corta", eje="V", p=300., hw=4.6, a=-150., b=-90.),
    "teatro": dict(n="Calle del Teatro", eje="H", p=520., hw=5.0, a=-330., b=560.),
    "estacion": dict(n="Paseo de la Estación", eje="H", p=400., hw=5.0, a=-330., b=545.),
    "olmo": dict(n="Calle del Olmo", eje="H", p=260., hw=4.5, a=-330., b=560.),
    "relojeros": dict(n="Calle de los Relojeros", eje="H", p=110., hw=4.5, a=-330., b=560.),
    "mercado": dict(n="Calle del Mercado", eje="H", p=-90., hw=4.8, a=-330., b=560.),
    "levante": dict(n="Calle de Levante", eje="H", p=-150., hw=4.6, a=-330., b=545.),
}
GLORIETA = dict(x=380., y=400., isla=13.5, eje=19.0, fuera=24.6, entrada=26.)


# ---------------------------------------------------------------- linea central
def arco(cx, cy, r, h0, h1, lado):
    """Arco de radio r alrededor de (cx, cy); h = rumbo (0 = +Y, horario); lado +1 = curva a derechas (el centro queda a la derecha)."""
    n = max(2, int(abs(h1 - h0) * r / DS * 4))
    h = np.linspace(h0, h1, n)
    return np.stack([cx - lado * r * np.cos(h), cy + lado * r * np.sin(h)], 1)


def linea_central():
    """Puntos cada DS metros: x, y, rumbo (continuo), longitud."""
    # (x, y, radio) de cada esquina del circuito
    esq = [(0., -90., 15.), (0., 520., 18.), (180., 520., 14.5), (180., 400., 14.), (540., 400., 17.), (540., 300., 170.), (566., 200., 170.), (566., 60., 170.), (540., -40., 170.), (540., -150., 15.), (300., -150., 13.5), (300., -90., 13.5)]
    n, tr, pts = len(esq), [], []
    for i, (x, y, r) in enumerate(esq):
        p0, p1, c = np.array(esq[i - 1][:2]), np.array(esq[(i + 1) % n][:2]), np.array([x, y])
        u, v = (c - p0) / np.linalg.norm(c - p0), (p1 - c) / np.linalg.norm(p1 - c)
        h0, h1 = math.atan2(u[0], u[1]), math.atan2(v[0], v[1])
        g = (h1 - h0 + math.pi) % (2 * math.pi) - math.pi
        t, lado = r * math.tan(abs(g) / 2), 1. if g > 0 else -1.
        a = c - u * t
        cc = a + np.array([u[1], -u[0]]) * lado * r
        tr.append((a, c + v * t, cc, r, h0, h0 + g, lado))
    for i, (a, b, cc, r, h0, h1, lado) in enumerate(tr):
        pts.append(arco(cc[0], cc[1], r, h0, h1, lado))
        s0, s1 = b, tr[(i + 1) % n][0]
        G = GLORIETA
        if abs(b[1] - G["y"]) < 1e-6 and abs(s1[1] - G["y"]) < 1e-6 and b[0] < G["x"] < s1[0]:
            # la glorieta parte en dos la recta: derecha, izquierda alrededor de la isla, derecha
            R, r1, gx, gy, e = G["eje"], G["entrada"], G["x"], G["y"], math.pi / 2
            dx, al = math.sqrt(R * R + 2 * r1 * R), math.acos(r1 / (r1 + R))
            pts.append(np.linspace(s0, [gx - dx, gy], 200)[1:-1])
            pts.append(arco(gx - dx, gy - r1, r1, e, e + al, 1.))
            pts.append(arco(gx, gy, R, e + al, e - al, -1.))
            pts.append(arco(gx + dx, gy - r1, r1, e - al, e, 1.))
            s0 = np.array([gx + dx, gy])
        pts.append(np.linspace(s0, s1, max(3, int(np.linalg.norm(np.asarray(s1) - s0) / DS)))[1:-1])
    p = np.concatenate(pts)
    d = np.linalg.norm(np.diff(np.vstack([p, p[:1]]), axis=0), axis=1)
    p = p[np.r_[True, d[:-1] > 1e-6]]
    cerrada = np.vstack([p, p[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(cerrada, axis=0), axis=1))]
    N = int(round(s[-1] / DS))
    q = np.linspace(0, s[-1], N + 1)
    x, y = np.interp(q, s, cerrada[:, 0]), np.interp(q, s, cerrada[:, 1])
    ex, ey = np.r_[x[-9:-1], x, x[1:9]], np.r_[y[-9:-1], y, y[1:9]]
    h = np.unwrap(np.arctan2(np.gradient(ex), np.gradient(ey)))[8:-8]
    return x, y, h, float(s[-1])


def suave(a, ancho, vuelta=0.):
    """Media movil de campana sobre una serie cerrada (ultimo = primero, mas `vuelta`)."""
    m = ancho // 2
    k = np.hanning(ancho + 2)[1:-1]
    e = np.r_[a[-m - 1:-1] - vuelta, a, a[1:m + 1] + vuelta]
    return np.convolve(e, k / k.sum(), "valid")


# ---------------------------------------------------------------- manzanas y solares
def lado(c):
    return CALLES[c]["p"] - CALLES[c]["hw"], CALLES[c]["p"] + CALLES[c]["hw"]


def manzanas():
    """Rectangulos entre calles y el ancho de acera de cada lado: oeste, sur, este, norte."""
    xs = [(-330., -330.), lado("faro"), (lado("contraria")[0], lado("avenida")[1]), lado("seda"), lado("fuente"), (535.5, 545.)]
    ys = [(-330., -330.), lado("levante"), lado("mercado"), lado("relojeros"), lado("olmo"), lado("estacion"), lado("teatro"), (760., 760.)]
    out = []
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            x0, x1, y0, y1 = xs[i][1], xs[i + 1][0], ys[j][1], ys[j + 1][0]
            ac = [4., 4., 4., 4.]
            if abs(x0 - 5.5) < .1:
                ac[0] = AV["acera"]
            if abs(x1 + 21.5) < .1:
                ac[2] = AV["acera"]
            if i == 4:
                ac[2] = 5.
            trozos = [(x0, x1)]
            if i == 3 and j == 1:                                 # entre Levante y Mercado, la calle Corta parte la manzana
                trozos = [(x0, lado("corta")[0]), (lado("corta")[1], x1)]
            for a, b in trozos:
                out.append(dict(x0=a, y0=y0, x1=b, y1=y1, acera=list(ac), col=i, fila=j))
    return out


TRAMOS = [("Avenida del Puerto", 50), ("Calle del Teatro", 50), ("Calle de la Seda", 30), ("Paseo de la Estación", 50), ("Glorieta de la Fuente", 30), ("Paseo Marítimo", 30), ("Calle de Levante", 30), ("Calle Corta", 30), ("Calle del Mercado", 30)]


def que_calle(a, b):
    if a < 14 and -78 < b < 508:
        return 0
    if b > 506:
        return 1
    if math.hypot(a - GLORIETA["x"], b - GLORIETA["y"]) < 42:
        return 4
    if a < 192 and b > 390:
        return 2
    if b > 384 and a < 530:
        return 3
    if a > 515 and b > -138:
        return 5
    if b < -138:
        return 6
    if a > 288:
        return 7
    return 8


def plano():
    x, y, h, L = linea_central()
    n = len(x)
    # s = 0 en la linea de salida: en la avenida, en y = 60, para que la vuelta se cuente desde ahi
    i0 = int(np.argmin(np.where(np.abs(x) < .5, np.abs(y - 60.), 1e9)))
    vuelta = 2 * math.pi
    x, y, h = np.r_[x[i0:-1], x[:i0 + 1]], np.r_[y[i0:-1], y[:i0 + 1]], np.r_[h[i0:-1], h[:i0 + 1] + vuelta]
    h = h - round(h[0] / vuelta) * vuelta
    ds = L / (n - 1)
    k = suave(np.gradient(np.r_[h[-2] - vuelta, h, h[1] + vuelta], ds)[1:-1], 17)
    s = np.arange(n) * ds
    ancho = np.empty(n)
    cual = np.empty(n, int)
    for i, (a, b) in enumerate(zip(x, y)):
        cual[i] = que_calle(a, b)
        ancho[i] = (5.5, 5.0, 4.8, 5.0, 5.5, 4.5, 4.6, 4.6, 4.8)[cual[i]]
    e = suave(ancho, 81)
    tramos, i0 = [], 0
    for i in range(1, n + 1):
        if i == n or cual[i] != cual[i0]:
            t = TRAMOS[cual[i0]]
            tramos.append(dict(name=t[0], limit=t[1], s0=float(s[i0]), s1=float(s[min(i, n - 1)])))
            i0 = i
    if tramos[0]["name"] == tramos[-1]["name"]:
        tramos[0]["s0"] = tramos.pop()["s0"]
    return dict(x=x, y=y, h=h, k=k, s=s, L=L, ds=ds, edgeL=e.copy(), edgeR=e.copy(), cual=cual, tramos=tramos, manzanas=manzanas())


if __name__ == "__main__":
    from PIL import Image, ImageDraw
    P = plano()
    esc, x0, y1 = 1.4, -340., 770.
    im = Image.new("RGB", (int(1000 * esc), int(1110 * esc)), (38, 40, 46))
    d = ImageDraw.Draw(im)

    def q(a, b):
        return (a - x0) * esc, (y1 - b) * esc
    for m in P["manzanas"]:
        a = m["acera"]
        d.rectangle([*q(m["x0"], m["y1"]), *q(m["x1"], m["y0"])], fill=(92, 92, 98))
        d.rectangle([*q(m["x0"] + a[0], m["y1"] - a[3]), *q(m["x1"] - a[2], m["y0"] + a[1])], fill=(150, 140, 120))
    pts = [q(a, b) for a, b in zip(P["x"], P["y"])]
    d.line(pts, fill=(255, 120, 60), width=5)
    d.ellipse([pts[0][0] - 7, pts[0][1] - 7, pts[0][0] + 7, pts[0][1] + 7], fill=(255, 255, 255))
    for i in range(0, len(pts), 400):
        d.text((pts[i][0] + 8, pts[i][1] - 6), str(int(P["s"][i])), fill=(255, 255, 0))
    im.save(sys.argv[1])
    print("vuelta de %.1f m, giro %.1f grados, radio minimo %.1f m" % (P["L"], math.degrees(P["h"][-1] - P["h"][0]), 1 / np.abs(P["k"]).max()))
    for t in P["tramos"]:
        print("%7.1f %7.1f  %s (%d)" % (t["s0"], t["s1"], t["name"], t["limit"]))
