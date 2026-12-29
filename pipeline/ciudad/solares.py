# -*- coding: utf-8 -*-
"""De las manzanas a los edificios, y donde va cada farola, arbol, semaforo, valla y muro.

    from solares import ciudad;  C = ciudad()
    C['plataformas']   poligonos de acera, isletas y paseo (puntos en sentido antihorario)
    C['fachadas']      lista de planos: p0, p1 (el edificio queda a la izquierda de quien va de p0 a p1), alto, estilo...
    C['edificios']     huella y altura de cada uno
    C['farolas'], C['arboles'], C['semaforos'], C['vallas'], C['muros'], C['postes']
    python -I solares.py MAPA.png
"""
import math
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402
import trazado as T  # noqa: E402

ACERA = T.CURB
AGUA_Z = -1.7
#            nombre        vano  hueco(an, al)  antepecho planta
ESTILOS = [("burgues", 3.05, 1.20, 2.35, .32, 3.55), ("ladrillo", 3.40, 1.75, 1.45, .95, 3.05), ("oficinas", 1.55, 1.43, 2.85, .35, 3.70), ("panel", 3.20, 2.60, 1.60, .85, 3.20), ("paseo", 3.90, 3.10, 2.35, .20, 3.15), ("piedra", 3.60, 1.40, 2.70, .90, 4.20)]


def comercio(e):
    """Las tiendas del bajo de un edificio: cuanta luz (0 = cerrado), que tono y un azar mas. Lo usan la luz calculada y el sombreador."""
    r = np.random.default_rng(e["semilla"] + 7)
    if r.random() < .16 or e["estilo"] == 5:
        return 0., 0., 0.
    return .5 + .8 * float(r.random()), float(r.random()), float(r.random())


def redondea(x0, y0, x1, y1, r):
    """Rectangulo antihorario con esquinas redondas: r = radios (suroeste, sureste, noreste, noroeste), o una lista de puntos ya hecha para esa esquina."""
    out = []
    for i, (cx, cy, a0) in enumerate(((x0, y0, math.pi), (x1, y0, 1.5 * math.pi), (x1, y1, 0.), (x0, y1, .5 * math.pi))):
        q = r[i]
        if not isinstance(q, (int, float)):
            out.extend(q)
            continue
        sx, sy = (1, 1, -1, -1)[i], (1, -1, -1, 1)[i]
        sx, sy = (1, -1, -1, 1)[i], (1, 1, -1, -1)[i]
        mx, my = cx + sx * q, cy + sy * q
        for t in np.linspace(a0, a0 + math.pi / 2, max(2, int(q * 1.6))):
            out.append((mx + q * math.cos(t), my + q * math.sin(t)))
    return out


def dentro(poly, x, y):
    """¿Puntos dentro del poligono? x, y = vectores."""
    p = np.asarray(poly)
    x, y = np.atleast_1d(x), np.atleast_1d(y)
    r = np.zeros(len(x), bool)
    a, b = p, np.roll(p, -1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        c = (y0 > y) != (y1 > y)
        if c.any():
            r[c] ^= x[c] < (x1 - x0) * (y[c] - y0) / (y1 - y0) + x0
    return r


def borde(P, s, lado):
    """Puntos del borde de la calzada: lado +1 derecha, -1 izquierda."""
    L = P["L"]
    s = np.mod(s, L)
    f = lambda a: np.interp(s, P["s"], a)  # noqa: E731
    h = np.interp(s, P["s"], P["h"])
    e = f(P["edgeR"] if lado > 0 else P["edgeL"]) * lado
    return np.stack([f(P["x"]) + np.cos(h) * e, f(P["y"]) - np.sin(h) * e], 1)


def esquinas_interiores(P):
    """Tramos del circuito que redondean una esquina de manzana: (s0, s1, lado interior)."""
    k = P["k"]
    c = np.abs(k) > 1 / 60
    out, i = [], 0
    while i < len(k):
        if c[i]:
            j = i
            while j + 1 < len(k) and c[j + 1] and (k[j + 1] > 0) == (k[i] > 0):
                j += 1
            if abs(np.trapezoid(k[i:j + 1], dx=P["ds"])) > math.radians(70) and np.abs(k[i:j + 1]).max() < 1 / 11.:
                out.append((P["s"][i] - 4., P["s"][j] + 4., 1. if k[i] > 0 else -1.))
            i = j
        i += 1
    return out


def ciudad():
    P = T.plano()
    rng = np.random.default_rng(T.SEMILLA)
    G = T.GLORIETA
    esq = [(a, b, l, borde(P, np.arange(a, b, .8), l)) for a, b, l in esquinas_interiores(P)]
    plat, edif, fach = [], [], []

    # ---- manzanas: acera con las esquinas que pide el circuito, y edificios alrededor
    for m in P["manzanas"]:
        x0, y0, x1, y1 = m["x0"], m["y0"], m["x1"], m["y1"]
        r, cha = [5., 5., 5., 5.], [4.5, 4.5, 4.5, 4.5]
        for q, (cx, cy) in enumerate(((x0, y0), (x1, y0), (x1, y1), (x0, y1))):
            # esquina que rodea el circuito
            for a, b, l, pts in esq:
                d = np.hypot(pts[:, 0] - cx, pts[:, 1] - cy)
                if d.min() < 9 and dentro([(x0 - .3, y0 - .3), (x1 + .3, y0 - .3), (x1 + .3, y1 + .3), (x0 - .3, y1 + .3)], pts[len(pts) // 2, 0], pts[len(pts) // 2, 1])[0]:
                    p = [tuple(v) for v in pts if x0 - .02 <= v[0] <= x1 + .02 and y0 - .02 <= v[1] <= y1 + .02]
                    # sentido antihorario: la esquina q se recorre saliendo del lado q - 1
                    ini = ((x0, y0 + 20), (x0 + 0, y0), (x1, y0), (x1, y1))[0]
                    del ini
                    v0 = np.array(p[0]) - np.array([cx, cy])
                    vieneprimero = (abs(v0[0]) < abs(v0[1])) if q in (0, 2) else (abs(v0[1]) < abs(v0[0]))
                    r[q] = p if vieneprimero else p[::-1]
                    cha[q] = 9.5
            # esquina que da a la glorieta
            if math.hypot(cx - G["x"], cy - G["y"]) < 9:
                R = G["fuera"]
                a0 = math.atan2(cy - G["y"], cx - G["x"])
                # del corte con un lado al corte con el otro, a lo largo del circulo de fuera
                ax, ay = math.sqrt(R * R - (cy - G["y"]) ** 2), math.sqrt(R * R - (cx - G["x"]) ** 2)
                t0, t1 = math.atan2(cy - G["y"], math.copysign(ax, cx - G["x"])), math.atan2(math.copysign(ay, cy - G["y"]), cx - G["x"])
                dt = (t1 - t0 + math.pi) % (2 * math.pi) - math.pi
                p = [(G["x"] + R * math.cos(t0 + dt * u), G["y"] + R * math.sin(t0 + dt * u)) for u in np.linspace(0, 1, 26)]
                del a0
                # por el sur pasa el circuito: alli manda el borde de la calzada (la entrada y la salida se abren)
                if cy < G["y"]:
                    sg = P["s"][(P["cual"] == 4)]
                    b = borde(P, np.arange(sg[0] - 14, sg[-1] + 14, .8), 1.)
                    p = [tuple(v) for v in b if (v[0] <= x1 + .02 if cx < G["x"] else v[0] >= x0 - .02) and v[1] <= y1 + .02]
                    p = p[::-1]
                else:
                    p = p if q in (1, 3) and False else p
                w0 = np.array(p[0])
                # orden antihorario alrededor de la manzana
                orden = {0: abs(w0[0] - x0) < abs(w0[1] - y0), 1: abs(w0[1] - y0) < abs(w0[0] - x1), 2: abs(w0[0] - x1) < abs(w0[1] - y1), 3: abs(w0[1] - y1) < abs(w0[0] - x0)}[q]
                r[q] = p if orden else p[::-1]
                cha[q] = 22.
        poly = redondea(x0, y0, x1, y1, r)
        plat.append(dict(tipo="acera", pts=np.array(poly)))
        a = m["acera"]
        _edificios(m, (x0 + a[0], y0 + a[1], x1 - a[2], y1 - a[3]), cha, rng, edif, fach)

    # ---- isleta de la avenida, partida en los cruces
    xi0, xi1 = T.AV["isleta"]
    cortes = [T.lado(c) for c in ("levante", "mercado", "relojeros", "olmo", "estacion", "teatro")]
    y = -330.
    for a, b in [*cortes, (760., 760.)]:
        y0, y1 = y + 3.5, a - 3.5
        if y1 - y0 > 8:
            plat.append(dict(tipo="isleta", pts=np.array(redondea(xi0, y0, xi1, y1, [2.4] * 4))))
        y = b
    # ---- centro de la glorieta
    t = np.linspace(0, 2 * math.pi, 72, endpoint=False)
    plat.append(dict(tipo="glorieta", pts=np.stack([G["x"] + G["isla"] * np.cos(t), G["y"] + G["isla"] * np.sin(t)], 1)))
    # ---- paseo maritimo: entre la calzada y el agua, y la acera de tierra donde la calle se separa de las manzanas
    sp = P["s"][P["cual"] == 5]
    q = np.arange(sp[0] - 6, sp[-1] + 6, 2.)
    b = borde(P, q, -1.)
    n = np.gradient(b, axis=0)
    n = np.stack([-n[:, 1], n[:, 0]], 1) / np.linalg.norm(n, axis=1)[:, None]                         # hacia la izquierda del coche: el agua
    fuera = b + n * 8.5
    plat.append(dict(tipo="paseo", pts=np.vstack([b, fuera[::-1]])[::1], agua=fuera))
    b = borde(P, q, 1.)
    plat.append(dict(tipo="jardin", borde=b))

    # las tiendas van en serie alrededor de la manzana (cinco oficios mas alla cada vez, de 23): dos vecinas nunca son la misma
    q = 0
    for f in fach:
        f["tiendas"] = q % 23
        q += 5 * max(1, int(round(f["an"] / 6.4)))
    C = dict(P=P, plataformas=plat, edificios=edif, fachadas=fach)
    _bordes(C)
    _mobiliario(C, rng)
    return C


def _edificios(m, caja, cha, rng, edif, fach):
    x0, y0, x1, y1 = caja
    av, paseo = m["col"] in (1, 2), m["col"] == 4
    alto_medio = 8 if av else 7 if paseo else 6
    # vertices de la fachada, antihorario: cada esquina con su chaflan
    V = [(x0, y0 + cha[0]), (x0 + cha[0], y0), (x1 - cha[1], y0), (x1, y0 + cha[1]), (x1, y1 - cha[2]), (x1 - cha[2], y1), (x0 + cha[3], y1), (x0, y1 - cha[3])]
    FONDO = min(15., (y1 - y0) / 2 - 1, (x1 - x0) / 2 - 1)
    for i in range(8):
        a, b = np.array(V[i]), np.array(V[(i + 1) % 8])
        w = float(np.linalg.norm(b - a))
        if w < 1:
            continue
        u = (b - a) / w
        dentro_ = np.array([-u[1], u[0]])                          # hacia dentro de la manzana
        chaflan = i % 2 == 0
        # solares de 12 a 24 m; el chaflan es un edificio de esquina
        cortes = [0.]
        if chaflan and w < 30:
            cortes.append(w)
        else:
            while cortes[-1] < w - 1:
                q = float(rng.uniform(12, 24))
                cortes.append(w if cortes[-1] + q > w - 10 else cortes[-1] + q)
        for k in range(len(cortes) - 1):
            p0, p1 = a + u * cortes[k], a + u * cortes[k + 1]
            an = cortes[k + 1] - cortes[k]
            r = rng.random()
            est = (0 if r < .44 else 1 if r < .62 else 2 if r < .78 else 3 if r < .92 else 5) if av else (4 if r < .45 else 0 if r < .65 else 3 if r < .85 else 2) if paseo else (0 if r < .5 else 1 if r < .78 else 3 if r < .92 else 2)
            nom, vano, hw, hh, ant, planta = ESTILOS[est]
            pisos = max(3, int(round(rng.normal(alto_medio, 1.3))))
            if est == 2 and av and rng.random() < .35:
                pisos += int(rng.integers(5, 12))
            bajo = float(rng.uniform(4.2, 5.0))
            alto = bajo + pisos * planta + (1.1 if est != 2 else 1.6)
            nv = max(1, int(round(an / vano)))
            e = dict(p0=p0, p1=p1, dentro=dentro_, fondo=FONDO, alto=alto, estilo=est, pisos=pisos, bajo=bajo, planta=planta, vanos=nv, semilla=int(rng.integers(0, 65536)), chaflan=chaflan, an=an)
            edif.append(e)
            fach.append(e)


def _bordes(C):
    """A cada lado del circuito y cada 2 m: ¿hay acera (plataforma) o asfalto abierto? Donde esta abierto va una valla."""
    P = C["P"]
    polis = [np.asarray(p["pts"]) for p in C["plataformas"] if "pts" in p]
    cajas = [(p[:, 0].min(), p[:, 1].min(), p[:, 0].max(), p[:, 1].max()) for p in polis]
    s = np.arange(0, P["L"], 1.)
    C["abierto"] = {}
    for l in (-1., 1.):
        b = borde(P, s, l)
        h = np.interp(s, P["s"], P["h"])
        q = b + np.stack([np.cos(h), -np.sin(h)], 1) * l * .7
        libre = np.ones(len(s), bool)
        for p, c in zip(polis, cajas):
            m = (q[:, 0] > c[0]) & (q[:, 0] < c[2]) & (q[:, 1] > c[1]) & (q[:, 1] < c[3])
            if m.any():
                i = np.flatnonzero(m)
                libre[i[dentro(p, q[i, 0], q[i, 1])]] = False
        # en el paseo, la acera de tierra la hace la pieza "jardin"
        if l > 0:
            libre[np.interp(s, P["s"], P["cual"]).round().astype(int) == 5] = False
        C["abierto"][l] = libre


def _mobiliario(C, rng):
    P = C["P"]
    L = P["L"]
    far, arb, sem, val, mur, pos = [], [], [], [], [], []

    def en(s, d):
        h = np.interp(s % L, P["s"], P["h"])
        x, y = np.interp(s % L, P["s"], P["x"]), np.interp(s % L, P["s"], P["y"])
        return x + math.cos(h) * d, y - math.sin(h) * d, h
    cruces_h = [T.lado(c) for c in ("levante", "mercado", "relojeros", "olmo", "estacion", "teatro")]

    def libre_y(y, m):
        return all(not (a - m < y < b + m) for a, b in cruces_h)
    # ---- avenida: farolas dobles en la isleta, arboles entre ellas y en las aceras
    for y in np.arange(-310, 740, 30.):
        if libre_y(y, 5) and not 50 < y < 70:
            far.append(dict(x=-8., y=y, z=ACERA, alto=10., brazos=[(1., 0., 2.9), (-1., 0., 2.9)], tipo="avenida"))
    for y in np.arange(-310, 740, 10.):
        if libre_y(y, 6) and not 44 < y < 78 and abs((y + 310) % 30) > 4:
            arb.append(dict(x=-8. + rng.normal(0, .1), y=y + rng.normal(0, .4), z=ACERA, alto=rng.uniform(5.5, 7.5), tipo="platano"))
    for x, lado_ in ((5.5 + 1.1, 1), (-21.5 - 1.1, -1)):
        for i, y in enumerate(np.arange(-316, 740, 9.)):
            if not libre_y(y, 8):
                continue
            if i % 3 == 0:
                far.append(dict(x=x, y=y, z=ACERA, alto=4.6, brazos=[(0., 0., 0.)], tipo="peatonal"))
            elif not (lado_ > 0 and 48 < y < 72):
                arb.append(dict(x=x, y=y + rng.normal(0, .4), z=ACERA, alto=rng.uniform(5.5, 8.), tipo="platano"))
    # ---- calles: farola de un brazo cada 24 m, a un lado y a otro
    for c, q in T.CALLES.items():
        if c in ("avenida", "contraria"):
            continue
        V = q["eje"] == "V"
        cr = [T.lado(k) for k, z in T.CALLES.items() if z["eje"] != q["eje"]]
        if V:
            cr += [(400 - 27, 400 + 27)] if c == "fuente" else []
        else:
            cr += [(-21.5, 5.5)] + ([(380 - 40, 380 + 40)] if c == "estacion" else [])
        for i, t in enumerate(np.arange(q["a"] + 12, q["b"] - 4, 24.)):
            if any(a - 7 < t < b + 7 for a, b in cr) or (c in ("teatro", "olmo", "relojeros", "mercado", "estacion", "levante") and t > 532):
                continue
            l = 1. if i % 2 else -1.
            e = q["p"] + l * (q["hw"] + .75)
            far.append(dict(x=e if V else t, y=t if V else e, z=ACERA, alto=7.6, brazos=[((-l, 0., 1.7) if V else (0., -l, 1.7))], tipo="calle"))
    # ---- glorieta: seis farolas en la acera de fuera
    for a in (20, 70, 110, 160, 215, 250, 290, 325):
        t = math.radians(a)
        far.append(dict(x=380 + 26.2 * math.cos(t), y=400 + 26.2 * math.sin(t), z=ACERA, alto=8., brazos=[(-math.cos(t), -math.sin(t), 1.9)], tipo="calle"))
    # ---- paseo maritimo: globos y palmeras del lado del agua, farola de calle enfrente
    sp = P["s"][P["cual"] == 5]
    for i, s in enumerate(np.arange(sp[0] + 8, sp[-1] - 4, 11.)):
        x, y, h = en(s, -(np.interp(s, P["s"], P["edgeL"]) + 1.3))
        if i % 2 == 0:
            far.append(dict(x=x, y=y, z=ACERA, alto=5.4, brazos=[(math.sin(h), math.cos(h), .55), (-math.sin(h), -math.cos(h), .55)], tipo="globos"))
        else:
            arb.append(dict(x=x, y=y, z=ACERA, alto=rng.uniform(8, 11), tipo="palmera"))
        x, y, h = en(s, -(np.interp(s, P["s"], P["edgeL"]) + 5.6))
        if i % 2 == 0:
            arb.append(dict(x=x, y=y, z=ACERA, alto=rng.uniform(8, 11), tipo="palmera"))
    for s in np.arange(sp[0] + 14, sp[-1] - 6, 26.):
        x, y, h = en(s, np.interp(s, P["s"], P["edgeR"]) + .8)
        far.append(dict(x=x, y=y, z=ACERA, alto=7.6, brazos=[(-math.cos(h), math.sin(h), 1.7)], tipo="calle"))
    # ---- vallas donde el borde esta abierto, a 25 cm de la calzada
    paso = 2.
    for l, ab in C["abierto"].items():
        n = len(ab)
        i0 = int(np.flatnonzero(~ab)[0])
        run = None
        for k in range(n + 1):
            i = (i0 + k) % n
            a = ab[i] and k < n
            if a and run is None:
                run = k
            if not a and run is not None:
                s0, s1 = i0 + run - 1.5, i0 + k + .5
                m = max(1, int(round((s1 - s0) / paso)))
                q = borde(P, np.linspace(s0, s1, m + 1), l)
                hh = np.interp(np.mod(np.linspace(s0, s1, m + 1), L), P["s"], P["h"])
                q = q + np.stack([np.cos(hh), -np.sin(hh)], 1) * l * .28
                for j in range(m):
                    val.append(dict(p0=q[j], p1=q[j + 1], lado=l, i=j, s=(s0 + (j + .5) * (s1 - s0) / m) % L))
                run = None
    # ---- muros de la fisica: el lado libre queda a la derecha de quien va de p0 a p1
    for v in val:
        a, b = (v["p0"], v["p1"]) if v["lado"] < 0 else (v["p1"], v["p0"])
        mur.append((*a, *b, 1.05, 1))
    linea = np.stack([P["x"], P["y"]], 1)[::12]
    for e in C["edificios"]:
        c = (e["p0"] + e["p1"]) / 2
        if np.min(np.hypot(linea[:, 0] - c[0], linea[:, 1] - c[1])) < 34:
            mur.append((*e["p1"], *e["p0"], 20., 2))
    # borde del agua: pretil
    ag = [p for p in C["plataformas"] if p["tipo"] == "paseo"][0]["agua"]
    for a, b in zip(ag[:-1:2], ag[2::2]):
        mur.append((*a, *b, 1.1, 0))
    for f in far:
        pos.append((f["x"], f["y"], .11 if f["alto"] > 6 else .07, f["alto"], 0))
    for a in arb:
        pos.append((a["x"], a["y"], .17, a["alto"], 1))
    C.update(farolas=far, arboles=arb, semaforos=sem, vallas=val, muros=mur, postes=pos)


if __name__ == "__main__":
    from PIL import Image, ImageDraw
    C = ciudad()
    P = C["P"]
    esc, x0, y1 = 2.2, -80., 545.
    im = Image.new("RGB", (int(720 * esc), int(740 * esc)), (38, 40, 46))
    d = ImageDraw.Draw(im)

    def q(p):
        return ((p[0] - x0) * esc, (y1 - p[1]) * esc)
    for p in C["plataformas"]:
        if "pts" in p:
            d.polygon([q(v) for v in p["pts"]], fill={"acera": (92, 92, 98), "isleta": (70, 96, 70), "glorieta": (70, 96, 70), "paseo": (120, 104, 84)}[p["tipo"]])
    for e in C["edificios"]:
        a, b, n = e["p0"], e["p1"], e["dentro"] * e["fondo"]
        d.polygon([q(a), q(b), q(b + n), q(a + n)], fill=((150, 140, 120), (150, 110, 95), (110, 130, 150), (140, 140, 145), (165, 160, 150), (125, 120, 105))[e["estilo"]], outline=(60, 55, 50))
    for l in (-1., 1.):
        d.line([q(v) for v in borde(P, np.arange(0, P["L"], 1.), l)], fill=(230, 230, 230), width=1)
    for v in C["vallas"]:
        d.line([q(v["p0"]), q(v["p1"])], fill=(255, 60, 60), width=3)
    for f in C["farolas"]:
        a = q((f["x"], f["y"]))
        d.ellipse([a[0] - 2, a[1] - 2, a[0] + 2, a[1] + 2], fill=(255, 220, 120))
    for f in C["arboles"]:
        a = q((f["x"], f["y"]))
        d.ellipse([a[0] - 3, a[1] - 3, a[0] + 3, a[1] + 3], outline=(110, 200, 110))
    im.save(sys.argv[1])
    print({k: len(v) for k, v in C.items() if isinstance(v, list)})
