# -*- coding: utf-8 -*-
"""Los carteles con luz de las marquesinas: doce, uno debajo de otro, de 320 x 472. Hasta ocho pueden ser coches con wraps (las miniaturas que se le pasen); los demás, de la ciudad.

    python -I carteles.py SALIDA.webp MINI.webp=Nombre ...        # hasta ocho miniaturas del coche (480 x 270 con transparencia)
"""
import math
import os
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

W, H, K = 320, 472, 3                                                # se dibuja al triple y se reduce
F = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "")
FONDOS = [((246, 196, 60), (222, 96, 32), (40, 14, 8)), ((36, 92, 156), (12, 26, 66), (236, 240, 246)), ((232, 226, 212), (196, 184, 160), (26, 24, 22)), ((176, 34, 30), (70, 8, 14), (250, 236, 214)),
          ((40, 130, 118), (10, 44, 52), (238, 246, 236)), ((238, 142, 150), (196, 66, 96), (44, 8, 24)), ((120, 90, 168), (32, 18, 66), (244, 236, 250)), ((210, 214, 220), (120, 130, 144), (18, 20, 26))]


def fuente(n, t):
    try:
        return ImageFont.truetype(F + n, t)
    except OSError:
        return ImageFont.truetype(F + "arialbd.ttf", t)


def cabe(d, texto, n, ancho, t):
    while True:
        f = fuente(n, t)
        a = d.textbbox((0, 0), texto, font=f)
        if a[2] - a[0] <= ancho or t < 12:
            return f, a
        t -= 4


def degradado(a, b, w, h):
    g = Image.linear_gradient("L").resize((w, h))
    return Image.composite(Image.new("RGB", (w, h), b), Image.new("RGB", (w, h), a), g)


def lineas(texto, m):
    out, q = [], ""
    for p in texto.split():
        if q and len(q) + len(p) + 1 > m:
            out.append(q)
            q = p
        else:
            q = (q + " " + p).strip()
    return out + [q]


def coche(mini, nombre, k):
    w, h = W * K, H * K
    a, b, tinta = FONDOS[k % len(FONDOS)]
    im = degradado(a, b, w, h)
    d = ImageDraw.Draw(im)
    if k % 2 == 0:                                                   # circulo detras del coche
        r = int(w * .40)
        cx, cy = w // 2, int(h * .52)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=tuple(int(x * .5 + y * .5) for x, y in zip(a, (255, 255, 255))) if k % 4 == 0 else tuple(int(x * .72) for x in a))
    else:                                                            # rayas al bies
        for i in range(-4, 9):
            x = int(i * w * .22)
            d.polygon([(x, h), (x + int(w * .11), h), (x + int(w * .11) + int(h * .42), 0), (x + int(h * .42), 0)], fill=tuple(int(x_ * .80) for x_ in a))
    c = Image.open(mini).convert("RGBA")
    c = c.crop(c.getbbox())
    e = w * .94 / c.width
    c = c.resize((int(c.width * e), int(c.height * e)), Image.LANCZOS)
    x, y = (w - c.width) // 2, int(h * .54) - c.height // 2
    s = Image.new("L", (w, h), 0)
    s.paste(c.getchannel("A").resize((c.width, c.height // 5)), (x, y + int(c.height * .84)))
    im = Image.composite(Image.new("RGB", (w, h), (0, 0, 0)), im, s.filter(ImageFilter.GaussianBlur(16)).point(lambda v: int(v * .55)))
    im.paste(c, (x, y), c)
    d = ImageDraw.Draw(im)
    y = int(h * .055)
    ls = lineas(nombre.upper(), 13)
    f, _ = cabe(d, max(ls, key=len), "bahnschrift.ttf", int(w * .86), 190 if len(ls) < 3 else 150)
    for t in ls[:4]:
        q = d.textbbox((0, 0), t, font=f)
        d.text((int(w * .07) - q[0], y - q[1]), t, font=f, fill=tinta)
        y += int((q[3] - q[1]) * 1.24)
    f = fuente("bahnschrift.ttf", 62)
    d.text((int(w * .07), int(h * .885)), "Model 3", font=f, fill=tinta)
    return im


def ciudad(k):
    w, h = W * K, H * K
    r = random.Random(k * 7 + 3)
    if k == 0:                                                       # noche de cine
        im = degradado((14, 18, 40), (60, 14, 48), w, h)
        d = ImageDraw.Draw(im)
        haz = Image.new("L", (w, h), 0)
        ImageDraw.Draw(haz).polygon([(int(w * .20), int(h * .72)), (int(w * 1.1), int(h * .10)), (int(w * 1.1), int(h * .52))], fill=190)
        im = Image.composite(Image.new("RGB", (w, h), (255, 232, 170)), im, haz.filter(ImageFilter.GaussianBlur(20)))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((int(w * .06), int(h * .66), int(w * .26), int(h * .78)), 20, fill=(235, 60, 50))
        for x in (.10, .20):
            d.ellipse((int(w * x) - 60, int(h * .60) - 60, int(w * x) + 60, int(h * .60) + 60), fill=(235, 60, 50))
        t, pie, col = ["NOCHE", "DE CINE"], "Teatro del Puerto, 21 h", (255, 244, 220)
    elif k == 1:                                                     # museo del puerto
        im = degradado((238, 232, 214), (226, 200, 160), w, h)
        d = ImageDraw.Draw(im)
        d.ellipse((int(w * .30), int(h * .30), int(w * .86), int(h * .30) + int(w * .56)), fill=(230, 76, 44))
        for i in range(7):
            y = int(h * (.56 + i * .055))
            pts = [(x, y + int(26 * math.sin(x / 90 + i * 1.3))) for x in range(0, w + 30, 30)]
            d.polygon(pts + [(w, h), (0, h)], fill=(18 + i * 7, 60 + i * 12, 104 + i * 11))
        t, pie, col = ["MUSEO", "DEL MAR"], "Abierto hasta medianoche", (20, 34, 60)
    elif k == 2:                                                     # la gran vuelta
        im = Image.new("RGB", (w, h), (240, 240, 238))
        d = ImageDraw.Draw(im)
        n = 8
        for i in range(n):
            for j in range(5):
                if (i + j) % 2:
                    d.rectangle((i * w // n, int(h * .60) + j * w // n, (i + 1) * w // n, int(h * .60) + (j + 1) * w // n), fill=(16, 16, 18))
        d.polygon([(0, int(h * .60)), (w, int(h * .44)), (w, int(h * .60))], fill=(214, 30, 36))
        t, pie, col = ["VUELTA", "NOCTURNA"], "2.386 metros de ciudad", (16, 16, 18)
    else:                                                            # helados
        im = degradado((255, 212, 200), (250, 150, 160), w, h)
        d = ImageDraw.Draw(im)
        d.polygon([(int(w * .32), int(h * .56)), (int(w * .68), int(h * .56)), (int(w * .50), int(h * .92))], fill=(222, 160, 84))
        for x, y, c in ((.40, .50, (120, 70, 44)), (.60, .50, (252, 246, 228)), (.50, .40, (232, 70, 96))):
            d.ellipse((int(w * x) - 150, int(h * y) - 150, int(w * x) + 150, int(h * y) + 150), fill=c)
        t, pie, col = ["HELADOS", "NIEVES"], "Paseo Marítimo", (120, 24, 52)
    d = ImageDraw.Draw(im)
    y = int(h * .06)
    f, _ = cabe(d, max(t, key=len), "ariblk.ttf", int(w * .86), 200)
    for q in t:
        a = d.textbbox((0, 0), q, font=f)
        d.text((int(w * .07) - a[0], y - a[1]), q, font=f, fill=col)
        y += int((a[3] - a[1]) * 1.20)
    f = fuente("bahnschrift.ttf", 58)
    a = d.textbbox((0, 0), pie, font=f)
    if k in (1, 2):
        col = (246, 240, 226) if k == 1 else (214, 30, 36)
    d.text((int(w * .07), int(h * (.40 if k == 2 else .93)) - a[3]), pie, font=f, fill=col)
    del r
    return im


def main(sal, minis):
    L = [coche(m, n, i) for i, (m, n) in enumerate(minis[:8])]
    L += [ciudad(k) for k in range(4)]
    while len(L) < 12:
        L.append(ciudad(len(L) % 4))
    o = Image.new("RGB", (W, H * len(L)))
    for i, q in enumerate(L):
        q = q.resize((W, H), Image.LANCZOS)
        marco = Image.new("L", (W, H), 0)
        ImageDraw.Draw(marco).rectangle((4, 4, W - 5, H - 5), fill=255)
        o.paste(Image.composite(q, ImageChops.multiply(q, Image.new("RGB", (W, H), (150, 150, 150))), marco), (0, i * H))
    o.save(sal, "WEBP", quality=92, method=6)
    print(len(L), "carteles", o.size)


if __name__ == "__main__":
    main(sys.argv[1], [tuple(q.split("=", 1)) for q in sys.argv[2:]])
