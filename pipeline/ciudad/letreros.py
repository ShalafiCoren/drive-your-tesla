# -*- coding: utf-8 -*-
"""Los rotulos de las tiendas: una tira de 1024 x 128 por rotulo, blanca sobre negro, una debajo de otra. La primera es la de la salida.
Las cuatro ultimas tiras llevan las pintadas de las persianas, cuatro en cada una: gris = contorno, blanco = relleno.

    python -I letreros.py SALIDA.png
"""
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

F = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "")
# un oficio por fila, con tres nombres. El orden de las filas es el de los interiores (interiores.py)
OFICIOS = [
    (("FARMACIA", "arialbd"), ("Farmacia Ortega", "trebucbd"), ("FARMACIA 24 H", "bahnschrift")),
    (("Café Marina", "georgiai"), ("CAFETERÍA", "georgiab"), ("Café Central", "segoescb")),
    (("Panadería Levante", "georgiab"), ("Horno San Blas", "palabi"), ("PANADERÍA", "constanb")),
    (("LIBRERÍA", "times"), ("Librería Faro", "georgia"), ("Libros Usados", "constani")),
    (("ÓPTICA CLARA", "bahnschrift"), ("Óptica Miralles", "corbelb"), ("GAFAS", "ariblk")),
    (("Ferretería Soler", "arialbd"), ("FERRETERÍA", "framd"), ("Tornillería Ruiz", "verdanab")),
    (("CINE TEATRO", "impact"), ("Cine Astoria", "georgiaz"), ("SALA RIALTO", "ariblk")),
    (("Hotel Avenida", "palab"), ("HOSTAL MAR", "bahnschrift"), ("Pensión Sol", "georgiai")),
    (("BODEGA", "georgiab"), ("Vinos y Licores", "palai"), ("Tres Barriles", "constanb")),
    (("Floristería", "Gabriola"), ("Flores Carmen", "segoesc"), ("El Jardín", "georgiai")),
    (("RELOJERÍA", "times"), ("Relojes Vidal", "constan"), ("JOYERÍA", "timesbd")),
    (("Pastelería Nieves", "palai"), ("CONFITERÍA", "georgiab"), ("Dulces Amparo", "segoescb")),
    (("SASTRE", "georgia"), ("Sastrería Ruiz", "timesbi"), ("ARREGLOS", "trebucbd")),
    (("HELADOS", "ariblk"), ("La Heladera", "segoeprb"), ("Helados Polo", "comicbd")),
    (("Mercería", "georgiai"), ("LANAS", "corbelb"), ("Hilos y Botones", "constani")),
    (("DISCOS", "impact"), ("Discos Norte", "bahnschrift"), ("VINILOS", "ariblk")),
    (("Bar El Muelle", "constanb"), ("BAR", "impact"), ("Bar Paco", "segoeuib")),
    (("TINTORERÍA", "arialbd"), ("LAVANDERÍA", "verdanab"), ("Lava y Plancha", "trebucbi")),
    (("Antigüedades", "pala"), ("ANTICUARIO", "times"), ("Almoneda", "georgiai")),
    (("JUGUETES", "ariblk"), ("El Caballito", "segoeprb"), ("Juguetes Pipo", "comicbd")),
    (("Taberna 24", "constani"), ("Mesón del Puerto", "palab"), ("TABERNA", "georgiab")),
    (("ZAPATOS", "bahnschrift"), ("Calzados Mora", "corbelb"), ("Zapatería Lola", "georgiaz")),
    (("Papelería", "georgia"), ("La Goma", "comicbd"), ("COPIAS Y PAPEL", "framd")),
]
ROTULOS = [("SALIDA  ·  META", "bahnschrift.ttf")] + [(o[k][0], o[k][1] + ".ttf") for k in range(3) for o in OFICIOS]


PINTADAS = ["KRES", "lince", "MUTE", "VOLT", "trama", "ZORRO", "OXI", "rumbo", "KILO", "NORTE", "eco", "LUNA", "TAXI", "bruma", "PIRA", "SALMON"]


def pintada(t, i):
    """Una pintada de 256 x 128: letras gordas que se pisan, con su contorno y sus goterones; las que van en minusculas son firmas de un solo trazo."""
    r, k = random.Random(i * 7 + 3), 4
    W, H = 256 * k, 128 * k
    im = Image.new("L", (W, H), 0)
    if t.islower():
        f = ImageFont.truetype(F + ("segoescb.ttf" if i % 2 else "Inkfree.ttf"), 330)
        q = Image.new("L", (W * 2, H * 2), 0)
        d = ImageDraw.Draw(q)
        d.text((W, H), t, font=f, fill=255, anchor="mm", stroke_width=9)
        a = d.textbbox((W, H), t, font=f, anchor="mm")
        for y, l in ((a[3] + 26, 1.0), (a[3] + 52, .55)):
            d.line([(W - (a[2] - a[0]) * .5 * l, y + 14), (W + (a[2] - a[0]) * .55 * l, y - 26)], fill=255, width=20)
        q = q.rotate(r.uniform(4, 11), resample=Image.BICUBIC)
        b = q.getbbox()
        q = q.crop(b)
        s = min((W - 40) / q.width, (H - 40) / q.height)
        q = q.resize((int(q.width * s), int(q.height * s)), Image.LANCZOS).point(lambda v: v * 96 // 255)
        im.paste(q, ((W - q.width) // 2, (H - q.height) // 2))
        return im.resize((256, 128), Image.LANCZOS)
    letras, x = [], 0
    for c in t:
        f = ImageFont.truetype(F + "ariblk.ttf", 380)
        q = Image.new("L", (620, 640), 0)
        ImageDraw.Draw(q).text((310, 320), c, font=f, fill=255, anchor="mm", stroke_width=16)
        q = q.filter(ImageFilter.GaussianBlur(17)).point(lambda v: 255 if v > 118 else 0).filter(ImageFilter.GaussianBlur(3))           # esquinas redondas
        q = q.transform(q.size, Image.AFFINE, (1, r.uniform(-.16, .16), 0, 0, r.uniform(.86, 1.1), 0), resample=Image.BICUBIC).rotate(r.uniform(-13, 13), resample=Image.BICUBIC)
        q = q.crop(q.getbbox())
        letras.append((q, x, r.randint(-34, 34)))
        x += int(q.width * .80)
    ancho = x + 160
    P = Image.new("L", (ancho + 160, 900), 0)
    cu = Image.new("L", P.size, 0)
    for q, x, y in letras:
        cu.paste(255, (80 + x, 250 + y), q)
    P.paste(96, (0, 0), cu.filter(ImageFilter.MaxFilter(45)).filter(ImageFilter.GaussianBlur(4)))
    for q, x, y in letras:
        z = Image.new("L", P.size, 0)
        z.paste(q, (80 + x, 250 + y))
        P.paste(96, (0, 0), z.filter(ImageFilter.MaxFilter(23)))
        P.paste(255, (0, 0), z)
        d = ImageDraw.Draw(P)
        for _ in range(r.randint(0, 2)):                                     # goterones
            gx, l = 80 + x + r.randint(30, max(31, q.width - 30)), r.randint(50, 190)
            gy = 250 + y + q.height - 8
            d.line([(gx, gy - 30), (gx, gy + l)], fill=96, width=13)
            d.ellipse([gx - 9, gy + l - 9, gx + 9, gy + l + 9], fill=96)
    P = P.crop(P.getbbox())
    s = min((W - 24) / P.width, (H - 24) / P.height)
    P = P.resize((int(P.width * s), int(P.height * s)), Image.LANCZOS)
    im.paste(P, ((W - P.width) // 2, (H - P.height) // 2))
    return im.resize((256, 128), Image.LANCZOS)


def main(sal):
    im = Image.new("L", (1024, 128 * (len(ROTULOS) + 4)), 0)
    for i, t in enumerate(PINTADAS):
        im.paste(pintada(t, i), (i % 4 * 256, (len(ROTULOS) + i // 4) * 128))
    d = ImageDraw.Draw(im)
    for i, (t, f) in enumerate(ROTULOS):
        ruta = F + f
        if not os.path.exists(ruta):
            ruta = F + "arialbd.ttf"
        n = 104
        while True:
            q = ImageFont.truetype(ruta, n)
            a = d.textbbox((0, 0), t, font=q)
            if a[2] - a[0] < 900 and a[3] - a[1] < 100:
                break
            n -= 2
        d.text((512 - (a[0] + a[2]) / 2, i * 128 + 64 - (a[1] + a[3]) / 2), t, font=q, fill=255)
    im.save(sal)
    print(len(ROTULOS), "rotulos y", len(PINTADAS), "pintadas", im.size)


if __name__ == "__main__":
    main(sys.argv[1])
