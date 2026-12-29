"""Hoja de colores del coche: un cuadro por material, la matrícula y el flanco de la goma. La usa empaqueta.py.

base = color y, en los cristales, lo que dejan pasar (alfa); orm = laca, rugosidad, metal; nrm = relieve (rg) y hueco (b)."""
from comun import *
from PIL import Image, ImageDraw, ImageFilter, ImageFont

LETRA = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "bahnschrift.ttf")
PLACA = "4680 TSL"                                                          # inventada: la serie T no existe todavía


def srgb(c):
    c = np.clip(np.asarray(c, float), 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


def matricula():
    """Blanca, con la banda azul de las doce estrellas: 520 x 110 mm a 2 puntos por milímetro. Devuelve color y altura de lo estampado."""
    _, _, w, h = MATRICULA
    k = 4                                                                   # se dibuja más grande y se reduce
    W, H = w * k, h * k
    im, al = Image.new("RGB", (W, H), (226, 227, 224)), Image.new("L", (W, H), 0)
    d, a = ImageDraw.Draw(im), ImageDraw.Draw(al)
    mm = 2 * k
    d.rounded_rectangle([1.5 * mm, 1.5 * mm, W - 1.5 * mm, H - 1.5 * mm], 8 * mm, outline=(14, 14, 15), width=int(2.4 * mm))
    a.rounded_rectangle([1.5 * mm, 1.5 * mm, W - 1.5 * mm, H - 1.5 * mm], 8 * mm, outline=255, width=int(2.4 * mm))
    d.rounded_rectangle([3.9 * mm, 3.9 * mm, 44 * mm, H - 3.9 * mm], 5 * mm, fill=(10, 42, 140))
    d.rectangle([30 * mm, 3.9 * mm, 44 * mm, H - 3.9 * mm], fill=(10, 42, 140))
    for i in range(12):                                                     # estrellas
        c, r = np.array([24, 35]) * mm + np.array([np.sin(i * np.pi / 6), -np.cos(i * np.pi / 6)]) * 12.5 * mm, 2.6 * mm
        d.polygon([tuple(c + np.array([np.sin(q * np.pi / 5), -np.cos(q * np.pi / 5)]) * (r if q % 2 == 0 else r * .42)) for q in range(10)], fill=(245, 205, 20))
    f = ImageFont.truetype(LETRA, int(38 * mm))
    try:
        f.set_variation_by_axes([700, 100])
    except Exception:                                                       # sin ejes: la letra normal vale
        pass
    d.text((24 * mm, 83 * mm), "E", font=f, fill=(240, 240, 240), anchor="mm")
    f = ImageFont.truetype(LETRA, int(105 * mm))
    try:
        f.set_variation_by_axes([600, 82])
    except Exception:
        pass
    x = 60 * mm
    for ch in PLACA:
        if ch == " ":
            x += 24 * mm
            continue
        for q in (d, a):
            q.text((x + 27 * mm, H * .515), ch, font=f, fill=(16, 16, 17) if q is d else 255, anchor="mm")
        x += 57 * mm
    al = al.filter(ImageFilter.GaussianBlur(1.0 * mm))
    return np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255, np.asarray(al.resize((w, h), Image.LANCZOS), float) / 255


def pantalla():
    """La pantalla del centro de noche: a la izquierda el coche y la velocidad, a la derecha el plano con la ruta, abajo la barra. Las calles son inventadas."""
    _, _, w, h = PANTALLA
    k = 3
    W, H = w * k, h * k
    im = Image.new("RGB", (W, H), (17, 19, 22))
    d = ImageDraw.Draw(im)
    letra = lambda t: ImageFont.truetype(LETRA, int(t * k))
    izq, abajo = int(W * .335), int(H * .885)
    # plano
    g = np.random.default_rng(7)
    a, cx, cy = -.32, (izq + W) / 2, H * .5
    gira = lambda x, y: (cx + (x * np.cos(a) - y * np.sin(a)) * k, cy + (x * np.sin(a) + y * np.cos(a)) * k)
    xs, ys = np.cumsum(g.uniform(34, 74, 16)) - 420, np.cumsum(g.uniform(30, 60, 16)) - 360
    d.polygon([gira(*p) for p in ((-420, 150), (-120, 118), (60, 170), (420, 128), (420, 420), (-420, 420))], fill=(16, 30, 44))
    d.polygon([gira(*p) for p in ((xs[9] + 5, ys[4] + 5), (xs[11] - 5, ys[4] + 5), (xs[11] - 5, ys[6] - 5), (xs[9] + 5, ys[6] - 5))], fill=(20, 38, 30))
    for x in xs:
        d.line([gira(x, -500), gira(x, 118)], fill=(46, 50, 56), width=int((5 if g.random() < .3 else 2.4) * k))
    for y in ys[ys < 118]:
        d.line([gira(-500, y), gira(500, y)], fill=(46, 50, 56), width=int((6 if g.random() < .3 else 2.4) * k))
    ruta = [gira(*p) for p in ((xs[7], 96), (xs[7], ys[5]), (xs[10], ys[5]), (xs[10], ys[2]), (xs[13], ys[2]), (xs[13], -420))]
    d.line(ruta, fill=(38, 116, 240), width=7 * k, joint="curve")
    x, y = gira(xs[7], 60)
    d.polygon([(x + p * k * np.cos(a) - q * k * np.sin(a), y + p * k * np.sin(a) + q * k * np.cos(a)) for p, q in ((0, -13), (9, 10), (0, 5), (-9, 10))], fill=(236, 60, 60))
    d.rounded_rectangle([izq + 14 * k, 14 * k, izq + 230 * k, 70 * k], 9 * k, fill=(30, 33, 38))
    d.line([(izq + 34 * k, 56 * k), (izq + 34 * k, 36 * k), (izq + 50 * k, 36 * k)], fill=(240, 240, 240), width=4 * k, joint="curve")
    d.polygon([(izq + 48 * k, 28 * k), (izq + 60 * k, 36 * k), (izq + 48 * k, 44 * k)], fill=(240, 240, 240))
    d.text((izq + 74 * k, 30 * k), "200 m", font=letra(19), fill=(245, 245, 245), anchor="lm")
    d.text((izq + 74 * k, 53 * k), "Avenida del Puerto", font=letra(14), fill=(165, 170, 178), anchor="lm")
    # coche visto desde detrás y arriba, en su carril
    d.rectangle([0, 0, izq, abajo], fill=(20, 22, 26))
    for s in (-1, 1):
        d.line([(izq * .5 + s * 34 * k, H * .30), (izq * .5 + s * 92 * k, abajo)], fill=(92, 97, 105), width=3 * k)
    cx, y0, y1 = izq * .5, H * .47, H * .79
    d.polygon([(cx - 36 * k, y1 - 8 * k), (cx - 32 * k, y0 + 34 * k), (cx - 22 * k, y0), (cx + 22 * k, y0), (cx + 32 * k, y0 + 34 * k), (cx + 36 * k, y1 - 8 * k), (cx + 30 * k, y1), (cx - 30 * k, y1)], fill=(206, 208, 212))
    d.polygon([(cx - 24 * k, y0 + 40 * k), (cx - 17 * k, y0 + 8 * k), (cx + 17 * k, y0 + 8 * k), (cx + 24 * k, y0 + 40 * k)], fill=(34, 37, 42))
    for s in (-1, 1):
        d.line([(cx + s * 12 * k, y1 - 38 * k), (cx + s * 34 * k, y1 - 36 * k)], fill=(235, 40, 36), width=4 * k)
    d.text((izq * .5, H * .135), "50", font=letra(62), fill=(246, 246, 246), anchor="mm")
    d.text((izq * .5, H * .235), "km/h", font=letra(14), fill=(160, 165, 172), anchor="mm")
    for i, c in enumerate("PRND"):
        d.text((14 * k + i * 15 * k, 20 * k), c, font=letra(15), fill=(246, 246, 246) if c == "D" else (92, 96, 102), anchor="lm")
    x = izq - 14 * k
    d.text((x - 32 * k, 20 * k), "90 %", font=letra(14), fill=(200, 204, 210), anchor="rm")
    d.rounded_rectangle([x - 27 * k, 14 * k, x - 2 * k, 26 * k], 3 * k, outline=(200, 204, 210), width=int(1.4 * k))
    d.rectangle([x - 25 * k, 16 * k, x - 6 * k, 24 * k], fill=(70, 200, 110))
    # barra
    d.rectangle([0, abajo, W, H], fill=(9, 10, 12))
    y = (abajo + H) / 2
    d.text((W * .20, y), "21,5", font=letra(24), fill=(236, 236, 236), anchor="mm")
    d.text((W * .80, y), "21,5", font=letra(24), fill=(236, 236, 236), anchor="mm")
    for i, c in enumerate(((40, 120, 235), (52, 180, 100), (215, 72, 72), (150, 154, 160), (235, 170, 50))):
        x = W * (.36 + .07 * i)
        d.rounded_rectangle([x - 12 * k, y - 12 * k, x + 12 * k, y + 12 * k], 6 * k, fill=c)
    # el cristal acaba en un borde negro
    b = Image.new("L", (W, H), 0)
    ImageDraw.Draw(b).rounded_rectangle([9 * k, 9 * k, W - 9 * k, H - 9 * k], 7 * k, fill=255)
    im = Image.composite(im, Image.new("RGB", (W, H), (1, 1, 1)), b)
    return np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255


def hojas():
    W, H = HOJA
    base, orm, nrm = np.zeros((H, W, 4)), np.zeros((H, W, 3)), np.zeros((H, W, 3))
    base[..., 3] = 1
    nrm[:] = (.5, .5, 1)
    n = W // CUADRO
    for i, k in enumerate(NOMBRES):
        c, rug, met, laca = MATERIALES[k]
        s = (slice(i // n * CUADRO, (i // n + 1) * CUADRO), slice(i % n * CUADRO, (i % n + 1) * CUADRO))
        base[s] = (*srgb(c), laca if k in CRISTALES else 1)
        orm[s] = (0 if k in CRISTALES else laca, rug, met)
    x, y, w, h = MATRICULA
    c, al = matricula()
    s = (slice(y, y + h), slice(x, x + w))
    base[s][..., :3] = c
    orm[s] = (.35, .42, 0)
    gy, gx = np.gradient(al)                                                # lo estampado sobresale 1 mm
    nrm[s][..., 0] = np.clip(.5 - gx * 2.0, 0, 1)
    nrm[s][..., 1] = np.clip(.5 + gy * 2.0, 0, 1)
    x, y, w, h = PANTALLA
    s = (slice(y, y + h), slice(x, x + w))
    base[s][..., :3] = pantalla()
    orm[s] = (0, .30, 0)
    # lunas con su borde negro. El alfa es lo que dejan pasar; la de atrás es oscura sobre las cabezas y clara donde mira el retrovisor
    for k, (x, y, w, h) in LUNAS.items():
        u, v = np.meshgrid(np.linspace(0, 1, w), np.linspace(0, 1, h))
        pasa = np.full_like(u, MATERIALES["parabrisas"][3]) if k == "parabrisas" else .05 + .27 * np.clip((v - .38) / .30, 0, 1) ** 2 * (3 - 2 * np.clip((v - .38) / .30, 0, 1))
        s = (slice(y, y + h), slice(x, x + w))
        base[s] = np.concatenate([np.broadcast_to(srgb((.0010, .0011, .0012)), (h, w, 3)), (pasa * np.clip(u * 1.08 - .04, 0, 1))[..., None]], -1)
        orm[s] = (0, .03, 0)
    return base, orm, nrm


def guarda(carpeta, nombre):
    for k, a in zip(("base", "orm", "nrm"), hojas()):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
        im.save("%s%s_%s.avif" % (carpeta, nombre, k), quality=94, subsampling="4:4:4", speed=6)
        di("hoja", k, im.size, im.mode, os.path.getsize("%s%s_%s.avif" % (carpeta, nombre, k)) // 1024, "KB")
        q = np.asarray(Image.open("%s%s_%s.avif" % (carpeta, nombre, k)).convert(im.mode), float)
        i = np.array([cuadro(m) for m in NOMBRES]) * [HOJA[0], HOJA[1]]
        e = np.abs(q[i[:, 1].astype(int), i[:, 0].astype(int)] - np.asarray(im, float)[i[:, 1].astype(int), i[:, 0].astype(int)])
        di("   error en los cuadros: %.1f de 255 como mucho" % e.max())
