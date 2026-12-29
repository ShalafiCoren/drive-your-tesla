"""Conductor: sienta al piloto de RallyBench (Matthew Abides, MIT) en el Tesla, con las manos en su volante.

    python -I pipeline/tesla/piloto.py [geo | color | todo]

Lee ../repo/public/assets/car/driver*, deja public/assets/tesla/driver.pack y sus hojas. Cambia tres cosas:
  sitio    el plano, el centro y el radio de su aro caen en los del Model 3: un giro de 1,8 grados, un 1,3 % más grande y 20 cm más adelante. Se mueven con él las 23 posturas del volante y el esqueleto que usa src/render/body.ts
  asientos se quitan los dos de rally que venían en el mismo paquete: son las caras de `body` que no cuelgan de ningún hueso
  color    mono, casco y cinturones en negro, gris y blanco, sin marcas (guarda_color)"""
import shutil
import subprocess
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from pack import oct_encode, read_pack, write_pack

DE, HASTA = JUEGO + "/public/assets/car/", SALE
QUE = sys.argv[1] if len(sys.argv) > 1 else "todo"
os.makedirs(OBRA + "piloto", exist_ok=True)

# ---------------------------------------------------------------- los dos volantes: centro del plano del aro, eje (hacia delante) y radio de fuera
ARO_RALLY = np.array([-.365, .15, .868]), np.array([0, .9335804, -.3583679]), .1769
ARO_TESLA = np.array([-.37509, .4326, .85161]) - .0866 * np.array([0, .94413, -.32958]), np.array([0, .94413, -.32958]), .1792


def encaje():
    (a, e, r), (b, f, q) = ARO_RALLY, ARO_TESLA
    g = np.arctan2(-e[2], e[1]) - np.arctan2(-f[2], f[1])
    c, s = np.cos(g), np.sin(g)
    return a, b, q / r, np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


A, B, S, R = encaje()
sitio = lambda p: B + S * (np.asarray(p, float) - A) @ R.T
rumbo = lambda v: np.asarray(v, float) @ R.T


def abre_oct(e):
    n = np.concatenate([e, 1 - np.abs(e).sum(-1, keepdims=True)], -1)
    t = np.maximum(-n[..., 2:], 0)
    n[..., :2] += np.where(n[..., :2] >= 0, -t, t)
    return n / (np.linalg.norm(n, axis=-1, keepdims=True) + 1e-12)


def gira_oct(e, tope):
    """Direcciones guardadas en octaedro (enteros con signo) giradas con el cuerpo."""
    t = np.iinfo(e.dtype)
    return np.round(np.clip(oct_encode(rumbo(abre_oct(np.maximum(e.astype(np.float64) / tope, -1)))), -1, 1) * tope).astype(t.dtype)


def tapa_agujeros(f, q, uv, paso, nombre):
    """Al casco de RallyBench le falta alguna cara: tres aristas sueltas que cierran un triángulo. Allí no se ve; aquí, de noche y desde atrás, es una mancha negra. Se ponen con los puntos de las caras de alrededor."""
    s = np.unique(q[:, :3], axis=0, return_inverse=True)[1].ravel()
    e = np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2)
    hay = {(s[a], s[b]): (a, b) for a, b in e if s[a] != s[b]}
    sigue = {}
    for (a, b) in hay:
        if (b, a) not in hay:
            sigue.setdefault(b, []).append(a)                              # el sentido que falta
    caras = {tuple(sorted(x)) for x in s[f].tolist()}
    de = {}
    for v in np.unique(f):
        de.setdefault(s[v], []).append(v)
    mas = {}
    for a in sigue:
        for b in sigue[a]:
            for c in sigue.get(b, []):
                t = tuple(sorted((a, b, c)))
                if len(set(t)) == 3 and a in sigue.get(c, []) and t not in caras and t not in mas:
                    ib_, ia = hay[(b, a)]
                    x = [ia, ib_, min(de[c], key=lambda v: np.abs(uv[v] - uv[ia]).sum())]
                    p = q[x, :3].astype(float) * paso
                    if np.linalg.norm(np.cross(p[1] - p[0], p[2] - p[0])) * 5e5 > .3 and np.ptp(uv[x], 0).max() < 1400:
                        mas[t] = x
    if mas:
        di(nombre, "caras que faltaban:", len(mas))
    return np.concatenate([f, np.array(list(mas.values()), f.dtype)]) if mas else f


def geometria():
    subprocess.run(["node", AQUI + "/abre.mjs", DE + "driver.pack", OBRA + "piloto/driver.pack"], check=True, cwd=JUEGO)
    m, a = read_pack(OBRA + "piloto/driver.pack")
    vb, ib = a["vb"].reshape(-1, 20).copy(), a["ib"].ravel().astype(np.uint32)
    q = np.ascontiguousarray(vb[:, :8]).view("<u2").reshape(-1, 4)
    hueso = q[:, 3] >> 13
    nodos, caras, p = [], [], 0
    Q = np.zeros((len(vb), 3), np.float32)
    for n in m["nodes"]:
        usa = []
        for d in n["draws"]:
            f = ib[d["first"]:d["first"] + d["count"]].reshape(-1, 3)
            if n["name"] == "body":
                f = f[(hueso[f] > 0).any(1)]                                # sin hueso: los asientos de rally y lo que cuelga de ellos
            if n["name"] == "head" and d["lod"] == 0:
                f = tapa_agujeros(f, q, np.ascontiguousarray(vb[:, 16:20]).view("<u2").reshape(-1, 2).astype(int), np.array(n["size"]) / 65535, d["name"])
            if len(f):
                usa.append((d, f))
        v = np.unique(np.concatenate([f.ravel() for _, f in usa]))
        P = sitio(np.array(n["lo"]) + np.array(n["size"]) * q[v, :3] / 65535)
        lo, si = P.min(0), np.ptp(P, 0)
        Q[v] = P
        q[v, :3] = np.round((P - lo) / si * 65535)
        draws = []
        for d, f in usa:
            draws.append(dict(d, first=p, count=f.size))
            caras.append(f.ravel())
            p += f.size
        x = dict(n, lo=lo.round(6).tolist(), size=si.round(6).tolist(), draws=draws)
        if n["name"] == "head":
            x["pivot"] = sitio(n["pivot"]).round(6).tolist()
        nodos.append(x)
    vb[:, :8] = q.view(np.uint8).reshape(-1, 8)
    vb[:, 8:12] = gira_oct(np.ascontiguousarray(vb[:, 8:12]).view("<i2").reshape(-1, 2), 32767).view(np.uint8).reshape(-1, 4)
    vb[:, 12:14] = gira_oct(np.ascontiguousarray(vb[:, 12:14]).view("i1").reshape(-1, 2), 127).view(np.uint8).reshape(-1, 2)
    # las posturas son diferencias con la de reposo: solo giran y crecen
    k = m["morph"]["scale"]
    mp = a["morph_pos"].reshape(-1, 4).copy()
    mp[:, :3] = np.round(S * rumbo(mp[:, :3])).astype(np.int16)
    mn = gira_oct(a["morph_nrm"].reshape(-1, 2), 127)
    # ---- esqueleto (el derecho; body.ts hace el izquierdo en el espejo, así que el centro es un plano de x)
    b = json.loads(json.dumps(m["body"]))
    pt, vec = lambda x: sitio(x).round(6).tolist(), lambda x: (S * rumbo(x)).round(6).tolist()
    mat = lambda r: (R @ np.array(r).reshape(3, 3)).round(7).ravel().tolist()
    b["centre"] = round(float(sitio([b["centre"], 0, 0])[0]), 6)
    for x in ("shoulder", "pelvis", "neck"):
        b[x] = pt(b[x])
    b["upper"], b["fore"] = round(b["upper"] * S, 6), round(b["fore"] * S, 6)
    b["wheel"] = dict(at=pt(b["wheel"]["at"]), axis=ARO_TESLA[1].tolist())
    b["rim"] = [mat(r[:9]) + pt(r[9:12]) + [r[12]] + vec(r[13:16]) for r in b["rim"]]
    for t in b["tools"].values():
        t.update(R=mat(t["R"]), W=pt(t["W"]), shift=vec(t["shift"]), pivot=pt(t["pivot"]))
    for l in b["legs"].values():
        for x in l:
            l[x] = pt(l[x])
    meta = {x: y for x, y in m.items() if x not in ("indScale", "fillScale", "triangles")}         # la luz de sol y las lámparas de aquella cabina no están en esta ciudad: no se cargan
    meta.update(nodes=nodos, body=b)
    idx = np.concatenate(caras)
    # fuera los puntos que ya no usa nadie, sin tocar los de las posturas, que van por número
    mo = m["morph"]
    vale = np.zeros(len(vb), bool)
    vale[idx] = True
    vale[mo["first"]:mo["first"] + mo["count"]] = True
    nuevo = np.cumsum(vale) - 1
    assert (nuevo[mo["first"]:mo["first"] + mo["count"]] == np.arange(mo["first"], mo["first"] + mo["count"])).all()
    write_pack(OBRA + "piloto/tesla.pack", meta, dict(vb=vb[vale], ib=nuevo[idx].astype(np.uint32), morph_pos=mp, morph_nrm=mn), hints=dict(vb="vertex", ib="index", morph_pos="vertex"))
    subprocess.run(["node", JUEGO + "/pipeline/lib/squeeze.mjs", OBRA + "piloto/tesla.pack", HASTA + "driver.pack"], check=True, cwd=JUEGO, creationflags=0x4000)
    for l in (0, 1):
        di("piloto, nivel", l, sum(d["count"] for n in nodos for d in n["draws"] if d["lod"] == l) // 3, "triángulos")
    # su silueta sencilla, para que luz.py cuente la sombra que hace en el asiento y en el salpicadero
    lejos = np.concatenate([ib_ for n in nodos for d, ib_ in ((d, idx[d["first"]:d["first"] + d["count"]]) for d in n["draws"]) if d["lod"] == 1]).reshape(-1, 3)
    u, inv = np.unique(lejos, return_inverse=True)
    np.savez(OBRA + "piloto/sombra.npz", V=Q[u].astype(np.float32), F=inv.reshape(-1, 3).astype(np.int32))
    di("puntos", vale.sum(), "de", len(vb), " casco: de", Q[Q[:, 2] > 1.05][:, 1].min().round(3), "a", Q[:, 2].max().round(3))


def hojas():
    for x in ["nrm", "orm"] + ["prt%d" % k for k in range(8)]:
        shutil.copyfile(DE + "driver_%s.avif" % x, HASTA + "driver_%s.avif" % x)
    guarda_color()


def tela(lado, de=("cloth", "body", "lead")):
    """Qué parte de la hoja es de esas piezas: sin decir nada, mono, cinturones y botas (todo menos casco y guantes)."""
    from PIL import Image, ImageDraw
    from scipy import ndimage as nd
    m, a = read_pack(OBRA + "piloto/driver.pack")
    vb, ib = a["vb"].reshape(-1, 20), a["ib"].ravel()
    uv = np.ascontiguousarray(vb[:, 16:20]).view("<u2").reshape(-1, 2) / 65535 * lado
    im = Image.new("L", (lado, lado))
    d = ImageDraw.Draw(im)
    for n in m["nodes"]:
        if n["name"] in de:
            for x in n["draws"]:
                if x["lod"] == 0:
                    for t in uv[ib[x["first"]:x["first"] + x["count"]]].reshape(-1, 6).tolist():
                        d.polygon(t, fill=255, outline=255)
    return nd.binary_dilation(np.asarray(im) > 0, iterations=4)


def guarda_color():
    """Quita las letras del casco y del mono, y pasa todo a negro, gris y blanco: casco blanco y grafito, cinturones y ribetes grises. Trabaja por manchas: una letra es una mancha pequeña rodeada de un solo color."""
    from PIL import Image
    from scipy import ndimage as nd
    a = np.asarray(Image.open(DE + "driver_base.avif").convert("RGB")).astype(np.float32)
    alto = a.shape[0]

    def clases():
        r, g, b = a[..., 0], a[..., 1], a[..., 2]
        rojo = (r > 85) & (r - g > 38) & (r - b > 38)
        return rojo, (a.min(-1) > 135) & ~rojo, (a.max(-1) < 105) & ~rojo

    def borra(mancha, fondo, tope, parte):
        """Rellena las manchas de hasta `tope` puntos cuyo borde es casi todo `fondo` con el color medio de ese borde."""
        L, n = nd.label(mancha, np.ones((3, 3)))
        areas = np.bincount(L.ravel())
        quita = 0
        for i, c in enumerate(nd.find_objects(L), 1):
            if c is None or areas[i] > tope or areas[i] < 6:
                continue
            y0, y1, x0, x1 = max(c[0].start - 9, 0), min(c[0].stop + 9, alto), max(c[1].start - 9, 0), min(c[1].stop + 9, alto)
            m = L[y0:y1, x0:x1] == i
            cerca = nd.binary_dilation(m, iterations=3)
            anillo = nd.binary_dilation(cerca, iterations=4) & ~cerca
            f = fondo[y0:y1, x0:x1][anillo]
            if len(f) and f.mean() > parte:
                t = a[y0:y1, x0:x1]
                t[cerca] = t[anillo & fondo[y0:y1, x0:x1]].mean(0)
                quita += 1
        return quita

    total, antes = [], a.copy()
    for tope in (400, 5200):                                                # primero las letras pequeñas; las grandes las tienen al lado
        rojo, blanco, negro = clases()
        total += [borra(blanco, rojo, tope, .80), borra(negro, blanco, tope, .80)]
        rojo, blanco, negro = clases()
        total += [borra(rojo, blanco, min(tope, 900), .85), borra(blanco, negro, min(tope, 900), .92)]
    # los guantes no llevan letras, pero sus trozos pequeños de cuero claro, sueltos en la hoja, parecían letras blancas y se borraban: el índice salía con un lado gris
    k = tela(alto, ("gloves",)) & (a.max(-1) < 105) & (antes.min(-1) > 100)
    a[k] = antes[k]
    di("guantes: devueltos", int(k.sum()), "puntos de cuero claro")
    # sin color: el rojo pasa a grafito y lo demás a su gris, un punto frío. Los parches de colores del mono, al gris de la tela
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    gris = a @ np.array([.30, .59, .11], np.float32)
    es = np.clip((r - np.maximum(g, b) - 18) / 40, 0, 1)
    vivo = np.clip((a.max(-1) - a.min(-1) - 45) / 30, 0, 1) * (1 - es)
    gris = gris * (1 - es) + (58 + .16 * r) * es
    gris = gris * (1 - vivo) + 74 * vivo
    # la tela, más oscura y con los ribetes apagados: blancos sobre el mono parecía una camisa de cuadros
    t = tela(alto)
    gris = np.where(t, 56 + .40 * (gris - 80), gris)
    # las que quedan junto a un borde, a mano: caja en la hoja (de 0 a 1400) y con qué se tapa (un gris, o el tono claro u oscuro que manda en ella)
    for x0, y0, x1, y1, con in ((0, 886, 92, 906, 30), (454, 969, 542, 988, 30), (0, 1085, 57, 1113, 74), (1354, 489, 1372, 513, "oscuro"), (1360, 513, 1370, 524, "oscuro"), (1160, 606, 1169, 617, "oscuro"), (1250, 662, 1255, 669, "oscuro"), (210, 479, 225, 488, "claro"), (1234, 490, 1243, 498, "claro"), (1325, 570, 1331, 578, "claro"), (596, 736, 614, 758, "claro"), (36, 826, 54, 888, "claro"), (668, 586, 686, 596, "claro")):
        t = gris[round(y0 * alto / 1400):round(y1 * alto / 1400), round(x0 * alto / 1400):round(x1 * alto / 1400)]
        if con == "oscuro":
            t[t > 100] = np.median(t[t < 100])
        elif con == "claro":
            t[t < 205] = np.median(t[t > 205])
        else:
            t[:] = con
    a = np.clip(gris[..., None] * np.array([.985, 1.0, 1.025], np.float32), 0, 255)
    Image.fromarray(np.round(a).astype(np.uint8)).save(HASTA + "driver_base.avif", quality=82, subsampling="4:4:4", speed=7)
    Image.fromarray(np.round(a).astype(np.uint8)).resize((1400, 1400), Image.LANCZOS).save(OBRA + "piloto/base.png")
    di("color: manchas quitadas", total)


def apunta():
    """La lista `conjuntos` de exterior.pack dice qué ficheros hay: así el juego no pide lo que no existe."""
    f = HASTA + "exterior.pack"
    d = open(f, "rb").read()
    n = int.from_bytes(d[4:8], "little")
    h = json.loads(d[8:8 + n])
    c = h["meta"]["conjuntos"]
    if "driver" in c:
        return
    c.append("driver")
    j = json.dumps(h, separators=(",", ":"), ensure_ascii=False).encode()
    j += b" " * ((8 - (8 + len(j)) % 8) % 8)
    open(f, "wb").write(d[:4] + len(j).to_bytes(4, "little") + j + d[8 + n:])
    di("apuntado en exterior.pack:", c)


if QUE in ("geo", "todo"):
    geometria()
if QUE in ("color", "todo"):
    hojas()
apunta()
