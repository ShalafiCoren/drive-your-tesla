# -*- coding: utf-8 -*-
"""Lo que hay detras de los cristales: 23 tiendas, 14 cuartos de casa y 6 oficinas, modelados con piezas sencillas y calculados con Cycles.
Cada uno es una foto tomada desde la calle, con el hueco de la ventana justo en el borde de la imagen, y cuanto hay de fondo en cada punto. Con las dos cosas el sombreador de fachadas
les da profundidad de verdad (fachada.wgsl, interior()).

    blender --background --factory-startup --python interiores.py -- CARPETA tienda:1,2,3 casa:0-13 oficina:0-5 [muestras]

Dos fotos por cuarto: el cuarto con lo que esta pegado a las paredes, y los muebles y la gente sueltos con su transparencia. Asi, al mirar de lado, detras de una silla hay pared y no mas silla.
Escribe CARPETA/tienda_01.npy: [2, alto, ancho, 5] = luz lineal, opacidad y fondo en metros. Despues, interiores_junta.py hace las tiras.
Ejes: x a lo largo del cristal, z arriba, y hacia dentro; el cristal esta en y = 0. Luz blanca: el tono de cada local lo pone el sombreador.
"""
import math
import os
import random
import sys

import bpy
import numpy as np

FORMAS = {"tienda": (6.7, 3.35, 5.5, 6.0, 768, 384), "casa": (4.0, 2.75, 4.2, 4.6, 768, 384), "oficina": (9.0, 2.75, 7.5, 8.0, 768, 384)}    # ancho, alto, fondo, distancia de la camara, pixeles

RELLENO = {"tienda": 60., "casa": 22., "oficina": 25.}                              # vatios de la luz de relleno


# ------------------------------------------------------------------ piezas
class Obra:
    """Junta todas las piezas del mismo material en una malla. Aparte van las que estan sueltas en medio del cuarto."""

    def __init__(self, W, H, D):
        self.q, self.W, self.H, self.D = {}, W, H, D

    def suelta(self, V):
        x, y, z = zip(*V)
        return not (max(y) > self.D - .7 or min(x) < .4 or max(x) > self.W - .4 or min(z) > self.H - .5 or max(z) < .03)

    def malla(self, mat, V, F, suave=False):
        v, f, s = self.q.setdefault((mat, self.suelta(V)), ([], [], []))
        n = len(v)
        v.extend(V)
        f.extend(tuple(i + n for i in c) for c in F)
        s.extend([suave] * len(F))

    def caja(self, x, y, z, a, b, c, mat, giro=0., incl=0.):
        """Centro en x, y; z = abajo. a, b, c = ancho, fondo, alto. incl = se tumba hacia el fondo."""
        V = []
        cg, sg, ci, si = math.cos(giro), math.sin(giro), math.cos(incl), math.sin(incl)
        for k in (0, 1):
            for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                px, py, pz = i * a / 2, j * b / 2, k * c
                py, pz = py * ci + pz * si, -py * si + pz * ci
                V.append((x + px * cg - py * sg, y + px * sg + py * cg, z + pz))
        self.malla(mat, V, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])

    def torno(self, x, y, z, perfil, mat, n=20, eje="z", giro=0.):
        """perfil = [(radio, altura)] de abajo arriba. eje y = tumbado hacia dentro; x = a lo largo."""
        V, F = [], []
        for r, h in perfil:
            for k in range(n):
                a = 2 * math.pi * k / n
                p = (r * math.cos(a), r * math.sin(a), h)
                if eje == "y":
                    p = (p[0], p[2], p[1])
                elif eje == "x":
                    p = (p[2], p[0], p[1])
                V.append((x + p[0], y + p[1], z + p[2]))
        for i in range(len(perfil) - 1):
            for k in range(n):
                q = (k + 1) % n
                F.append((i * n + k, i * n + q, (i + 1) * n + q, (i + 1) * n + k))
        F.append(tuple(range(n - 1, -1, -1)))
        F.append(tuple((len(perfil) - 1) * n + k for k in range(n)))
        self.malla(mat, V, F, True)

    def cil(self, x, y, z, r, h, mat, n=20, eje="z"):
        self.torno(x, y, z, [(r, 0), (r, h)], mat, n, eje)

    def bola(self, x, y, z, r, mat, sx=1., sy=1., sz=1., n=16, m=10):
        V, F = [], []
        for i in range(m + 1):
            t = math.pi * i / m
            for k in range(n):
                a = 2 * math.pi * k / n
                V.append((x + r * sx * math.sin(t) * math.cos(a), y + r * sy * math.sin(t) * math.sin(a), z + r * sz * math.cos(t)))
        for i in range(m):
            for k in range(n):
                q = (k + 1) % n
                F.append((i * n + k, (i + 1) * n + k, (i + 1) * n + q, i * n + q))
        self.malla(mat, V, F, True)

    def cierra(self, mats):
        for (k, suelta), (v, f, s) in self.q.items():
            m = bpy.data.meshes.new(k)
            m.from_pydata(v, [], f)
            m.polygons.foreach_set("use_smooth", s)
            m.validate()
            o = bpy.data.objects.new(("S " if suelta else "P ") + k, m)
            bpy.context.scene.collection.objects.link(o)
            m.materials.append(mats(k))


# ------------------------------------------------------------------ materiales: se piden por nombre
COLORES = {
    "blanco": (.72, .71, .69), "hueso": (.62, .56, .46), "crema": (.66, .55, .38), "gris": (.32, .32, .33), "oscuro": (.05, .05, .055), "negro": (.015, .015, .017),
    "rojo": (.45, .035, .03), "granate": (.18, .02, .025), "verde": (.05, .22, .09), "oliva": (.16, .18, .06), "azul": (.04, .10, .32), "marino": (.02, .035, .10), "celeste": (.30, .50, .62), "amarillo": (.70, .46, .05), "naranja": (.62, .20, .03), "rosa": (.70, .32, .36), "menta": (.38, .62, .50), "lila": (.38, .26, .52),
    "pan": (.46, .22, .07), "pan2": (.58, .33, .13), "choco": (.10, .04, .02), "nata": (.80, .76, .66), "fresa": (.60, .10, .10), "pista": (.38, .48, .18), "carton": (.38, .26, .15), "cuero": (.20, .09, .04), "tela": (.34, .30, .26), "piel": (.52, .33, .23), "hoja": (.06, .16, .035), "hoja2": (.12, .24, .05), "tierra": (.06, .04, .03), "jamon": (.30, .10, .06), "corcho": (.42, .28, .15), "barro": (.42, .17, .08),
}


def material(nombre):
    """nombre = tipo:color[:numero]. Tipos: p pintura, b brillante, m metal, w madera, l luz, v cristal, t losas, e espejo, x tela."""
    if nombre in bpy.data.materials:
        return bpy.data.materials[nombre]
    p = nombre.split(":")
    M = bpy.data.materials.new(nombre)
    M.use_nodes = True
    N, L = M.node_tree.nodes, M.node_tree.links
    b = next(n for n in N if n.type == "BSDF_PRINCIPLED")
    c = COLORES.get(p[1], None)
    if c is None:
        c = tuple(int(p[1][i:i + 2], 16) / 255. for i in (0, 2, 4))
        c = tuple(x ** 2.2 for x in c)
    col = (*c, 1)
    b.inputs["Base Color"].default_value = col
    b.inputs["Roughness"].default_value = {"p": .7, "b": .18, "m": .28, "w": .38, "t": .16, "e": .02, "x": .95}.get(p[0], .5)
    if p[0] in "me":
        b.inputs["Metallic"].default_value = 1.
    if p[0] == "l":
        b.inputs["Base Color"].default_value = (0, 0, 0, 1)
        b.inputs["Emission Color"].default_value = col
        b.inputs["Emission Strength"].default_value = float(p[2])
    if p[0] == "v":
        out = next(n for n in N if n.type == "OUTPUT_MATERIAL")
        g, t, mx, fr = N.new("ShaderNodeBsdfGlossy"), N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeMixShader"), N.new("ShaderNodeFresnel")
        g.inputs["Roughness"].default_value = .02
        t.inputs["Color"].default_value = (.93, .97, .95, 1)
        fr.inputs["IOR"].default_value = 1.35
        L.new(fr.outputs[0], mx.inputs[0])
        L.new(t.outputs[0], mx.inputs[1])
        L.new(g.outputs[0], mx.inputs[2])
        L.new(mx.outputs[0], out.inputs["Surface"])
    if p[0] in "wt":
        co = N.new("ShaderNodeNewGeometry")
        mp = N.new("ShaderNodeMapping")
        L.new(co.outputs["Position"], mp.inputs["Vector"])
        if p[0] == "w":
            mp.inputs["Scale"].default_value = (2.2, 14., 14.)
            nz = N.new("ShaderNodeTexNoise")
            nz.inputs["Detail"].default_value = 6.
            nz.inputs["Scale"].default_value = 1.6
            L.new(mp.outputs[0], nz.inputs["Vector"])
            r = N.new("ShaderNodeValToRGB")
            r.color_ramp.elements[0].position = .3
            r.color_ramp.elements[1].position = .72
            r.color_ramp.elements[0].color = (*(x * .55 for x in c), 1)
            r.color_ramp.elements[1].color = (*(min(1, x * 1.35) for x in c), 1)
            L.new(nz.outputs[0], r.inputs[0])
            L.new(r.outputs[0], b.inputs["Base Color"])
        else:
            q = N.new("ShaderNodeTexBrick")
            t = float(p[2]) if len(p) > 2 else .4
            q.offset = 0. if len(p) < 4 else .5
            q.inputs["Scale"].default_value = 1.
            q.inputs["Brick Width"].default_value = t * (1 if len(p) < 4 else float(p[3]))
            q.inputs["Row Height"].default_value = t
            q.inputs["Mortar Size"].default_value = .004
            q.inputs["Color1"].default_value = (*(x * .85 for x in c), 1)
            q.inputs["Color2"].default_value = (*(min(1, x * 1.12) for x in c), 1)
            q.inputs["Mortar"].default_value = (*(x * .45 for x in c), 1)
            L.new(mp.outputs[0], q.inputs["Vector"])
            L.new(q.outputs[0], b.inputs["Base Color"])
    return M


# ------------------------------------------------------------------ muebles
R = random.Random(1)
VIVOS = ["rojo", "azul", "amarillo", "verde", "naranja", "rosa", "celeste", "blanco", "lila", "menta"]
LIBROS = ["granate", "marino", "verde", "crema", "cuero", "oscuro", "naranja", "celeste", "hueso", "rojo", "oliva"]


def sala(O, W, H, D, suelo, pared, techo="p:blanco", fondo=None):
    e = .1
    O.caja(W / 2, D / 2 - .3, -e, W + 1, D + .8, e, suelo)
    O.caja(W / 2, D / 2 - .3, H, W + 1, D + .8, e, techo)
    O.caja(-e / 2, D / 2 - .3, 0, e, D + .6, H, pared)
    O.caja(W + e / 2, D / 2 - .3, 0, e, D + .6, H, pared)
    O.caja(W / 2, D + e / 2, 0, W + 1, e, H, fondo or pared)
    for x in (.006, W - .006):
        O.caja(x, D / 2, 0, .012, D, .10, "p:blanco")
    O.caja(W / 2, D - .006, 0, W, .012, .10, "p:blanco")


def placas(O, W, H, D, nx, ny, a, b, f):
    """Placas de luz en el techo."""
    for i in range(nx):
        for j in range(ny):
            O.caja(W * (i + .5) / nx, .5 + (D - .8) * (j + .5) / ny, H - .012, a, b, .01, "l:ffffff:%g" % f)


def focos(O, W, H, ys, n, f):
    """Carril de focos: el casquillo se ve y la luz sale hacia la mercancia."""
    for y in ys:
        O.caja(W / 2, y, H - .05, W * .9, .035, .03, "p:negro")
        for i in range(n):
            x = W * (.08 + .84 * i / (n - 1))
            O.cil(x, y, H - .22, .035, .16, "p:negro", 12)
            O.cil(x, y, H - .222, .030, .002, "l:ffffff:%g" % f, 12)


def lampara(O, x, y, z, H, f, mat="m:negro", r=.17):
    O.cil(x, y, z + .20, .004, H - z - .2, "p:negro", 6)
    O.torno(x, y, z, [(r, 0), (r * .92, .05), (r * .35, .17), (.03, .21)], mat, 22)
    O.bola(x, y, z + .035, .042, "l:ffffff:%g" % f)


def balda(O, x, y, z, a, b, lleno, mat="w:cuero", mira=0.):
    """Una balda con lo que diga lleno(O, x0, x1, y, z)."""
    O.caja(x, y, z, a, b, .028, mat)
    lleno(O, x - a / 2 + .02, x + a / 2 - .02, y, z + .028)


def cajitas(cols, hs=(.08, .20), ws=(.05, .13), hueco=.06, orden=False, mat="p"):
    def f(O, x0, x1, y, z):
        x = x0
        c, w, h = R.choice(cols), R.uniform(*ws), R.uniform(*hs)
        k = 0
        while x < x1:
            if not orden or k <= 0:
                c, w, h, k = R.choice(cols), R.uniform(*ws), R.uniform(*hs), R.randint(3, 7)
            k -= 1
            if x + w > x1:
                break
            if R.random() > hueco:
                O.caja(x + w / 2, y - .02 + R.uniform(-.02, .02) * (not orden), z, w * .93, .16, h, "%s:%s" % (mat, c))
                if h > .1 and w > .06:
                    O.caja(x + w / 2, y - .101 if orden else y - .115, z + h * .45, w * .6, .004, h * .22, "p:blanco" if c != "blanco" else "p:%s" % R.choice(["azul", "verde", "rojo"]))
            x += w
    return f


def libros(O, x0, x1, y, z):
    x = x0
    while x < x1 - .05:
        w, h, c = R.uniform(.018, .045), R.uniform(.19, .28), R.choice(LIBROS)
        if R.random() < .05:
            x += R.uniform(.05, .16)
            continue
        O.caja(x + w / 2, y + R.uniform(-.015, .015), z, w * .92, .17, h, "p:" + c)
        if R.random() < .5:
            O.caja(x + w / 2, y - .088, z + h * R.uniform(.55, .75), w * .7, .003, .035, "p:crema")
        x += w


def botellas(vino=True):
    def f(O, x0, x1, y, z):
        x = x0 + .04
        while x < x1 - .03:
            c = R.choice(["b:0c1a0c", "b:1a0606", "b:20140a", "b:0c1a0c"] if vino else ["b:20140a", "b:5a2c08", "b:c8b890", "b:0c2a14", "b:8a1010", "b:103060"])
            r = R.uniform(.034, .042)
            h = R.uniform(.92, 1.08)
            O.torno(x, y, z, [(r, 0), (r, .18 * h), (r * .9, .20 * h), (.014, .24 * h), (.014, .30 * h)], c, 12)
            O.torno(x, y, z + .05, [(r + .001, 0), (r + .001, .08)], "p:%s" % R.choice(["crema", "blanco", "granate", "amarillo"]), 12)
            x += 2 * r + R.uniform(.008, .03)
    return f


def tarros(cols, r0=.05, h0=.12):
    def f(O, x0, x1, y, z):
        x = x0 + r0
        while x < x1 - r0:
            O.cil(x, y, z, r0 * .92, h0 * R.uniform(.85, 1.1), "b:" + R.choice(cols), 14)
            x += 2 * r0 + .015
    return f


def panes(O, x0, x1, y, z):
    x = x0 + .12
    while x < x1 - .1:
        c = R.choice(["p:pan", "p:pan2", "p:pan"])
        if R.random() < .5:
            O.bola(x, y, z + .05, .11, c, 1., .8, .55)
            x += .24
        else:
            for k in range(3):
                O.bola(x + k * .05, y, z + .04 + .05 * (k == 1), .055, c, .5, 3.0 * .62, .5)
            x += .22


def zapatos(O, x0, x1, y, z):
    x = x0 + .12
    while x < x1 - .1:
        c = R.choice(["b:cuero", "b:negro", "b:granate", "p:blanco", "p:azul", "b:crema", "p:rojo"])
        tac = R.choice([.01, .012, .05])
        for k in (-.05, .05):
            O.bola(x + k, y - .05, z + .035 + tac * .3, .05, c, .78, 1.7, .62)
            O.bola(x + k, y + .07, z + .055 + tac, .042, c, .85, 1.1, 1.25)
            O.caja(x + k, y + .085, z, .05, .05, tac + .02, "p:negro")
        x += R.uniform(.24, .32)


def gafas(O, x0, x1, y, z):
    x = x0 + .1
    while x < x1 - .08:
        c = R.choice(["b:negro", "b:cuero", "b:rojo", "m:amarillo", "b:marino"])
        for k in (-.032, .032):
            O.torno(x + k, y, z + .05, [(.026, 0), (.028, .004), (.024, .006)], c, 14, "y")
            O.cil(x + k, y - .002, z + .05, .022, .002, "b:oscuro", 14, "y")
        O.caja(x, y, z + .052, .02, .004, .005, c)
        x += .19


def ropa(O, x0, x1, y, z, cols, largo=1.05, alto=1.62):
    """Perchero: barra y prendas de canto."""
    O.cil(x0, y, z + alto, .012, x1 - x0, "m:gris", 8, "x")
    for x in (x0 + .03, x1 - .03):
        O.cil(x, y, z, .014, alto, "m:gris", 8)
    x = x0 + .08
    while x < x1 - .08:
        c, w = R.choice(cols), R.uniform(.035, .07)
        la = largo * R.uniform(.82, 1.05)
        V, F = [], []
        for h, a in ((0, .19), (.10, .22), (.7, .225), (1., .25)):
            for s in (-1, 1):
                for t in (-1, 1):
                    V.append((x + t * w / 2 * (1 - .5 * (h == 0)), y + s * a + R.uniform(-.01, .01), z + alto - .06 - h * la))
        for i in range(3):
            a, b = i * 4, i * 4 + 4
            F += [(a, a + 1, b + 1, b), (a + 3, a + 2, b + 2, b + 3), (a + 1, a + 3, b + 3, b + 1), (a + 2, a, b, b + 2)]
        O.malla("x:" + c, V, F, True)
        x += w + R.uniform(.0, .03)


def maniqui(O, x, y, z, ropa_, falda=False, piel="b:blanco"):
    """Maniqui de escaparate, de pie, con chaqueta y pantalon o con vestido."""
    O.cil(x, y, z, .16, .015, "m:gris", 24)
    a, b = ropa_
    O.torno(x, y, z + 1.52, [(.045, 0), (.05, .06), (.075, .10), (.088, .17), (.080, .24), (.045, .285), (.005, .30)], piel, 16)
    V = [(.115, .82), (.135, .92), (.115, 1.06), (.140, 1.24), (.155, 1.38), (.075, 1.50), (.05, 1.54)]
    n = 24

    def tubo(cx, perf, mat, ex, ey, lean=0.):
        P, F = [], []
        for r, h in perf:
            for k in range(n):
                t = 2 * math.pi * k / n
                P.append((x + cx + lean * (h - perf[0][1]) + r * ex * math.cos(t), y + r * ey * math.sin(t), z + h))
        for i in range(len(perf) - 1):
            for k in range(n):
                q = (k + 1) % n
                F.append((i * n + k, i * n + q, (i + 1) * n + q, (i + 1) * n + k))
        O.malla(mat, P, F, True)
    tubo(0, V, "x:" + a, 1.35, .85)
    if falda:
        tubo(0, [(.26, .42), (.22, .62), (.15, .88), (.125, .98)], "x:" + a, 1.15, .95)
        for s in (-1, 1):
            tubo(s * .08, [(.035, .02), (.045, .25), (.05, .46)], piel, 1, 1)
    else:
        for s in (-1, 1):
            tubo(s * .085, [(.055, .06), (.06, .45), (.085, .82), (.10, .92)], "x:" + b, 1, 1)
            O.bola(x + s * .085, y - .05, z + .04, .06, "b:negro", .8, 1.8, .6)
    for s in (-1, 1):
        tubo(s * .20, [(.038, .80), (.045, 1.05), (.055, 1.30), (.05, 1.42)], "x:" + a, 1, 1, -.05 * s)
        O.bola(x + s * .20, y, z + .76, .04, piel, .8, .9, 1.4)


def mostrador(O, x, y, a, b, h, mat, tapa="w:cuero"):
    O.caja(x, y, 0, a, b, h - .05, mat)
    O.caja(x, y, h - .05, a + .06, b + .06, .05, tapa)


def vitrina(O, x, y, a, b, lleno, h=1.25, mat="p:blanco"):
    """Mostrador de cristal con tres baldas y luz dentro."""
    O.caja(x, y, 0, a, b, .35, mat)
    for z in (.36, .66, .92):
        O.caja(x, y, z, a - .04, b - .06, .012, "v:blanco")
        lleno(O, x - a / 2 + .06, x + a / 2 - .06, y - .06, z + .012)
    O.caja(x, y - b / 2, .35, a, .008, h - .35, "v:blanco")
    O.caja(x, y, h, a, b, .012, "v:blanco")
    O.caja(x, y - b / 2 + .05, h - .03, a * .96, .03, .012, "l:ffffff:14")
    for s in (-1, 1):
        O.caja(x + s * a / 2, y, .35, .02, b, h - .35, "m:gris")


def estante(O, x, y, a, h, n, lleno, mat="w:cuero", b=.30, espalda=True, z0=.12):
    if espalda:
        O.caja(x, y + b / 2 + .01, 0, a, .02, h, mat)
    for s in (-1, 1):
        O.caja(x + s * a / 2, y, 0, .03, b, h, mat)
    for i in range(n):
        balda(O, x, y, z0 + (h - z0 - .05) * i / n, a - .03, b, lleno if callable(lleno) else R.choice(lleno), mat)
    O.caja(x, y, h - .03, a, b, .03, mat)


def silla(O, x, y, giro, mat="w:cuero"):
    c, s = math.cos(giro), math.sin(giro)
    for i, j in ((-.18, -.18), (.18, -.18), (.18, .18), (-.18, .18)):
        O.cil(x + i * c - j * s, y + i * s + j * c, 0, .016, .45, mat, 8)
    O.caja(x, y, .44, .42, .42, .035, mat, giro)
    O.caja(x - .2 * s, y + .2 * c, .46, .40, .03, .42, mat, giro)


def mesa(O, x, y, r=.36, mat="w:cuero", cosas=True):
    O.cil(x, y, 0, .22, .02, "m:oscuro", 20)
    O.cil(x, y, 0, .03, .72, "m:oscuro", 10)
    O.cil(x, y, .72, r, .03, mat, 28)
    if cosas:
        for k in range(2):
            a = R.uniform(0, 6)
            O.torno(x + .17 * math.cos(a), y + .17 * math.sin(a), .75, [(.02, 0), (.038, .06), (.036, .06)], "b:blanco", 14)
        O.cil(x, y, .75, .025, .10, "b:naranja", 10)


def taburete(O, x, y, mat="w:cuero"):
    O.cil(x, y, 0, .19, .02, "m:gris", 20)
    O.cil(x, y, 0, .022, .74, "m:gris", 10)
    O.cil(x, y, .74, .17, .05, mat, 20)
    O.torno(x, y, .30, [(.15, 0), (.16, .012), (.15, .024)], "m:gris", 20)


def planta(O, x, y, z, h, hojas=26, flor=None, maceta="p:barro", r=.13):
    O.torno(x, y, z, [(r * .7, 0), (r, r * 1.7), (r * .92, r * 1.7)], maceta, 16)
    z0 = z + r * 1.6
    for k in range(hojas):
        a, t, q = R.uniform(0, 6.283), R.uniform(.25, 1.), R.uniform(.35, 1.)
        ex, ey, ez = x + math.cos(a) * h * .42 * q, y + math.sin(a) * h * .42 * q, z0 + h * t
        O.malla("p:" + R.choice(["hoja", "hoja2"]), [(x, y, z0), ((x + ex) / 2 - math.sin(a) * .05 * h, (y + ey) / 2 + math.cos(a) * .05 * h, z0 + h * t * .7), (ex, ey, ez), ((x + ex) / 2 + math.sin(a) * .05 * h, (y + ey) / 2 - math.cos(a) * .05 * h, z0 + h * t * .66)], [(0, 1, 2, 3)])
        if flor and R.random() < .55:
            O.bola(ex, ey, ez, R.uniform(.018, .034), "p:" + (flor if isinstance(flor, str) else R.choice(flor)), n=8, m=5)


def cuadro(O, x, y, z, a, h, mat=None, marco="p:negro", eje="y", luz=False):
    b = .03
    if eje == "y":
        O.caja(x, y, z, a, b, h, marco)
        O.caja(x, y - b / 2 - .002, z + .03, a - .06, .004, h - .06, ("l:%s:1.6" % mat) if luz else "p:" + mat)
        if not luz:
            for k in range(3):
                q = R.choice(list(COLORES))
                O.caja(x + R.uniform(-.2, .2) * a, y - b / 2 - .005 - .001 * k, z + h * R.uniform(.15, .5), a * R.uniform(.15, .5), .003, h * R.uniform(.1, .35), "p:" + q)
    else:
        O.caja(x, y, z, b, a, h, marco)
        O.caja(x + (b / 2 + .002) * (1 if x < 3 else -1), y, z + .03, .004, a - .06, h - .06, "p:" + mat)


def sofa(O, x, y, a, mat, giro=0.):
    c, s = math.cos(giro), math.sin(giro)

    def q(dx, dy, z, w, b, h):
        O.caja(x + dx * c - dy * s, y + dx * s + dy * c, z, w, b, h, mat, giro)
    q(0, 0, .08, a, .85, .32)
    q(0, .34, .38, a, .22, .42)
    for k in (-1, 1):
        q(k * (a / 2 - .09), 0, .08, .18, .85, .52)
    n = max(1, int(a / .7))
    for i in range(n):
        q((i - (n - 1) / 2) * (a - .4) / n, -.06, .40, (a - .42) / n, .62, .12)


def persona(O, x, y, giro, cols, z=0.):
    """Alguien dentro, visto de lejos: cuerpo con ropa, brazos y pelo."""
    a, b, pelo = cols
    c, s = math.cos(giro), math.sin(giro)
    n = 18

    def tubo(cx, cy, perf, mat, ex=1., ey=1.):
        P, F = [], []
        for r, h in perf:
            for k in range(n):
                t = 2 * math.pi * k / n
                px, py = cx + r * ex * math.cos(t), cy + r * ey * math.sin(t)
                P.append((x + px * c - py * s, y + px * s + py * c, z + h))
        for i in range(len(perf) - 1):
            for k in range(n):
                q = (k + 1) % n
                F.append((i * n + k, i * n + q, (i + 1) * n + q, (i + 1) * n + k))
        O.malla(mat, P, F, True)
    for k in (-1, 1):
        tubo(k * .09, .02 * k, [(.05, .05), (.065, .45), (.09, .85)], "x:" + b)
        tubo(k * .09, -.04, [(.05, 0), (.055, .05), (.045, .09)], "p:negro", .8, 1.9)
        tubo(k * .215, -.03, [(.03, .78), (.042, 1.05), (.055, 1.32), (.04, 1.42)], "x:" + a)
        tubo(k * .215, -.05, [(.0, .68), (.035, .72), (.028, .80)], "p:piel")
    tubo(0, 0, [(.13, .82), (.14, .95), (.13, 1.08), (.155, 1.30), (.13, 1.42), (.06, 1.48)], "x:" + a, 1.25, .78)
    tubo(0, 0, [(.045, 1.45), (.05, 1.53), (.078, 1.57), (.088, 1.66), (.07, 1.73)], "p:piel", .92, 1.05)
    tubo(0, .015, [(.092, 1.62), (.100, 1.70), (.085, 1.78), (.02, 1.815)], "p:" + pelo, .95, 1.05)


GENTE = [("marino", "oscuro", "choco"), ("rojo", "marino", "negro"), ("hueso", "tela", "cuero"), ("verde", "marino", "choco"), ("negro", "gris", "crema"), ("celeste", "oscuro", "negro"), ("granate", "negro", "cuero"), ("blanco", "marino", "negro")]


def gente(O, sitios, p=.75):
    for x, y in sitios:
        if R.random() < p:
            persona(O, x, y, R.uniform(0, 6.28), R.choice(GENTE))


# ------------------------------------------------------------------ las 23 tiendas, en el orden de letreros.py
def tienda(O, k, W, H, D):
    LUZ = 7.
    if k == 1:                                                                     # farmacia
        sala(O, W, H, D, "t:blanco:.6", "p:blanco")
        placas(O, W, H, D, 4, 3, .9, .3, 7)
        for i in range(5):
            estante(O, .75 + i * 1.3, D - .2, 1.26, 2.35, 7, cajitas(["blanco", "blanco", "celeste", "verde", "rosa", "azul", "amarillo"], (.07, .14), (.05, .1), .04, True), "p:blanco")
        for s in (0, 1):
            for j in range(2):
                yy = 1.5 + j * 1.35
                for z in (.3, .7, 1.1, 1.5, 1.9):
                    x = .17 if s == 0 else W - .17
                    O.caja(x, yy, z, .28, 1.2, .025, "v:blanco")
                    for q in range(9):
                        O.caja(x, yy - .52 + q * .13, z + .025, .12, .09, R.uniform(.09, .2), "p:" + R.choice(["blanco", "celeste", "menta", "rosa", "crema"]))
        mostrador(O, W * .5, D - 1.5, 3.2, .55, 1.02, "p:blanco", "p:menta")
        O.caja(W * .5, D - 1.79, .35, 2.9, .01, .12, "l:20d060:2.2")
        for a, b in ((.62, .2), (.2, .62)):
            O.caja(W * .5, D - .40, 2.5 + .31 - b / 2, a, .06, b, "l:18d850:6")
        gente(O, ((W * .42, D - 1.0), (W * .66, D - 2.3)), .9)
        O.caja(W * .22, .75, 0, .9, .5, .75, "p:blanco")
        cajitas(["celeste", "menta", "blanco"], (.15, .3), (.1, .2))(O, W * .22 - .4, W * .22 + .4, .75, .75)
    elif k in (2, 17, 21):                                                          # cafe, bar, taberna
        s = {2: ("t:hueso:.3", "p:menta", "w:cuero"), 17: ("w:3a2212", "p:marino", "w:2a160a"), 21: ("t:barro:.25", "p:crema", "w:3a1c0c")}[k]
        sala(O, W, H, D, s[0], s[1], "p:hueso" if k != 17 else "p:oscuro")
        if k == 21:
            O.caja(W / 2, D - .02, 0, W, .03, 1.25, "t:azul:.15")
            O.caja(.02, D / 2, 0, .03, D, 1.25, "t:azul:.15")
        mostrador(O, W * .52, D - 1.45, W * .78, .60, 1.12, s[2], "b:hueso" if k == 2 else "w:5a3010")
        for i in range(3):
            balda(O, W * .5, D - .16, 1.35 + i * .42, W * .82, .24, botellas(False) if i or k != 2 else tarros(["blanco", "celeste", "blanco"], .045, .08), s[2])
            O.caja(W * .5, D - .05, 1.33 + i * .42, W * .82, .02, .012, "l:ffffff:%g" % (9 if k == 17 else 5))
        if k == 2:
            O.caja(W * .72, D - 1.45, 1.12, .75, .45, .42, "m:gris")
            O.caja(W * .72, D - 1.68, 1.2, .6, .03, .14, "p:negro")
            cuadro(O, W * .22, D - .04, 1.5, 1.3, .95, "negro", "w:cuero")
        if k == 21:
            for i in range(9):
                O.torno(W * .16 + i * .52, D - 1.35, 2.05, [(.02, 0), (.05, .08), (.11, .30), (.13, .42), (.09, .60), (.03, .82), (.03, .88)], "b:jamon", 14)
            for i in range(2):
                O.torno(.55 + i * .9, .95, 0, [(.24, 0), (.31, .25), (.32, .42), (.31, .62), (.24, .86)], "w:cuero", 24)
        n = 6
        for i in range(n):
            taburete(O, W * (.2 + .62 * i / (n - 1)), D - 2.05, "b:granate" if k == 17 else s[2])
        for i in range(5):
            lampara(O, W * (.16 + .17 * i), D - 1.6, 2.15, H, 260, R.choice(["m:cuero", "m:negro"]) if k != 2 else "b:amarillo")
        for x, y in ((1.2, 1.35), (3.2, 1.15), (5.4, 1.4)):
            if k == 21 and x < 2:
                continue
            mesa(O, x, y, mat=s[2])
            silla(O, x - .55, y + .05, 1.6, s[2])
            silla(O, x + .55, y - .02, -1.6, s[2])
            lampara(O, x, y, 1.95, H, 190, "m:cuero" if k != 2 else "b:amarillo")
        gente(O, ((W * .5, D - .85), (W * .3, D - 2.45), (W * .66, D - 2.4), (2.2, 2.0)), .8)
        if k == 17:
            O.caja(W * .88, D - .3, 2.2, 1.1, .05, .62, "p:negro")
            O.caja(W * .88, D - .33, 2.23, 1.04, .01, .56, "l:3a78c8:3")
    elif k == 3 or k == 12:                                                          # panaderia, pasteleria
        rosa = k == 12
        sala(O, W, H, D, "t:hueso:.3" if not rosa else "t:rosa:.3", "p:crema" if not rosa else "p:rosa")
        for i in range(4):
            estante(O, 1.0 + i * 1.6, D - .22, 1.5, 2.3, 5, panes if not rosa else [tarros(["rosa", "nata", "menta", "celeste"], .07, .14), cajitas(["rosa", "blanco", "menta"], (.1, .2), (.12, .25))], "w:7a4a1e" if not rosa else "p:blanco", .34)

        def dulces(O, x0, x1, y, z):
            x = x0 + .07
            while x < x1 - .05:
                c = R.choice(["choco", "nata", "fresa", "pista", "pan2", "amarillo"])
                if R.random() < .3 and x < x1 - .25:
                    O.cil(x + .08, y, z, .12, .09, "b:" + c, 22)
                    for q in range(8):
                        O.bola(x + .08 + .09 * math.cos(q * .785), y + .09 * math.sin(q * .785), z + .1, .016, "b:fresa" if c != "fresa" else "b:nata", n=8, m=6)
                    x += .28
                else:
                    O.cil(x, y, z, .038, .05, "b:" + c, 12)
                    O.bola(x, y, z + .06, .026, "b:" + R.choice(["nata", "fresa", "choco"]), n=8, m=6)
                    x += .10
        for i in range(2):
            vitrina(O, W * (.29 + .42 * i), D - 1.75, 2.5, .7, dulces if rosa or i else panes, mat="w:7a4a1e" if not rosa else "p:blanco")
        for i in range(5):
            lampara(O, W * (.14 + .18 * i), D - 1.8, 2.2, H, 230, "m:cuero" if not rosa else "b:blanco")
        for i in range(3):
            O.caja(1.1 + i * 2.2, .7, 0, 1.2, .6, .62, "w:7a4a1e" if not rosa else "p:blanco")
            (panes if not rosa else dulces)(O, .55 + i * 2.2, 1.65 + i * 2.2, .7, .62)
        gente(O, ((W * .5, D - 1.0), (W * .35, D - 2.9)), .95)
    elif k == 4 or k == 23:                                                         # libreria, papeleria
        lib = k == 4
        sala(O, W, H, D, "w:5a3818", "p:hueso")
        for i in range(5):
            estante(O, .72 + i * 1.32, D - .18, 1.3, 2.75, 8, libros if lib else [cajitas(VIVOS, (.1, .24), (.03, .08), .03, True), tarros(VIVOS, .04, .11), libros], "w:3a2010" if lib else "p:blanco")
        for s in (0, 1):
            for z in range(7):
                x, zz = (.15, .15 + z * .37) if s == 0 else (W - .15, .15 + z * .37)
                O.caja(x, 2.6, zz, .26, 3.6, .025, "w:3a2010" if lib else "p:blanco")
                y = .9
                while y < 4.3:
                    w, h = R.uniform(.02, .05), R.uniform(.2, .29)
                    O.caja(x, y, zz + .025, .18, w * .92, h, "p:" + R.choice(LIBROS if lib else VIVOS))
                    y += w
        for x, y in ((1.7, 1.2), (4.6, 1.3), (3.2, 2.8)):
            O.caja(x, y, 0, 1.5, .8, .72, "w:5a3010")
            for i in range(9):
                O.caja(x - .6 + (i % 5) * .30, y - .2 + (i // 5) * .4, .72, .20, .27, R.uniform(.03, .22), "p:" + R.choice(LIBROS if lib else VIVOS), R.uniform(-.1, .1))
            for i in range(3):
                O.caja(x - .5 + i * .5, y - .3, .74, .19, .03, .26, "p:" + R.choice(VIVOS), 0, .2)
        if not lib:
            for x in (2.1, 5.2):
                O.cil(x, .7, .72, .06, .03, "m:amarillo", 16)
                O.bola(x, .7, .72 + .22, .15, "b:azul")
        focos(O, W, H, (.9, 3.6), 9, 420)
        gente(O, ((2.6, 2.1), (5.5, 2.6), (3.6, 3.9)), .7)
    elif k == 5:                                                                    # optica
        sala(O, W, H, D, "b:blanco", "p:blanco")
        placas(O, W, H, D, 3, 2, 1.4, .25, 7)
        for s in (0, 1, 2):
            for z in range(6):
                zz = .75 + z * .28
                if s == 2:
                    balda(O, W / 2, D - .1, zz, W * .82, .16, gafas, "v:blanco")
                    O.caja(W / 2, D - .02, zz - .02, W * .82, .015, .014, "l:ffffff:7")
                else:
                    x = .1 if s == 0 else W - .1
                    O.caja(x, 2.7, zz, .16, 3.2, .012, "v:blanco")
                    for q in range(15):
                        O.caja(x, 1.25 + q * .2, zz + .03, .03, .13, .035, R.choice(["b:negro", "b:cuero", "b:rojo"]))
        for x in (1.7, 4.9):
            O.caja(x, 2.7, .70, 1.2, .6, .04, "p:blanco")
            O.caja(x, 2.7, 0, .1, .5, .7, "m:gris")
            silla(O, x, 2.15, 3.14, "b:celeste")
            O.caja(x + .35, 2.75, .74, .28, .02, .34, "e:blanco", .3)
        cuadro(O, W * .5, 1.05, .9, 1.5, 1.7, "celeste", "m:gris")
        for x in (.9, 5.8):
            for q in range(3):
                O.caja(x, .6, 0, .34, .34, .55 + q * .0, "p:blanco")
            gafas(O, x - .2, x + .25, .6, .56)
        gente(O, ((2.4, 3.4), (4.2, 3.6)), .9)
    elif k == 6:                                                                    # ferreteria
        sala(O, W, H, D, "p:gris", "p:hueso")
        placas(O, W, H, D, 2, 3, 1.5, .16, 11)
        cols = ["rojo", "azul", "amarillo", "carton", "carton", "gris", "naranja", "verde"]
        for i in range(5):
            estante(O, .72 + i * 1.32, D - .25, 1.3, 2.7, 7, [cajitas(cols, (.12, .28), (.08, .2)), tarros(["rojo", "azul", "gris", "amarillo", "blanco"], .06, .15)], "m:azul", .42)
        for x in (1.75, 4.95):
            for z in range(5):
                O.caja(x, 2.55, .15 + z * .42, .5, 2.2, .025, "m:gris")
                for q in range(8):
                    O.caja(x, 1.6 + q * .27, .175 + z * .42, .4, .22, R.uniform(.12, .32), "p:" + R.choice(cols))
        O.caja(W * .5, D - 1.35, 0, 2.2, .5, 1.0, "w:cuero")
        for i in range(26):
            x, z = .5 + (i % 13) * .45, 2.05 + (i // 13) * .5
            O.cil(x, .55, z, .012, .30, R.choice(["w:7a4a1e", "b:rojo", "b:amarillo"]), 8)
            O.caja(x, .55, z + .28, .13, .035, .05, "m:gris")
        O.caja(W / 2, .6, 0, W * .8, .5, .5, "p:oscuro")
        for i in range(12):
            O.caja(.9 + i * .43, .6, .5, .3, .3, R.uniform(.15, .45), "p:" + R.choice(cols))
        gente(O, ((3.3, D - .95), (3.4, 2.2)), .9)
    elif k == 7:                                                                    # cine
        sala(O, W, H, D, "x:granate", "p:granate", "p:oscuro")
        for i in range(34):
            O.cil(W * (.16 + .68 * i / 33), D - .25 + .05 * math.sin(i * 1.9), 0, .07, H - .1, "x:rojo", 10)
        O.caja(W / 2, D - .5, 2.75, W * .75, .1, .4, "m:amarillo")
        for i in range(26):
            O.bola(W * (.14 + .72 * i / 25), D - .57, 2.95, .022, "l:ffffff:40", n=8, m=6)
        for s in (0, 1):
            for j in range(3):
                x = .04 if s == 0 else W - .04
                O.caja(x, 1.3 + j * 1.35, .9, .05, .95, 1.4, "p:negro")
                c = R.choice(["c03020", "2050a0", "d09020", "308060", "702080"])
                O.caja(x + (.03 if s == 0 else -.03), 1.3 + j * 1.35, .97, .006, .82, 1.26, "l:%s:2.4" % c)
                O.caja(x + (.035 if s == 0 else -.035), 1.3 + j * 1.35, 1.15, .006, .4, .5, "p:" + R.choice(["crema", "negro", "rosa"]))
        O.caja(W * .5, D - 1.7, 0, 1.7, 1.0, 1.05, "p:negro")
        O.caja(W * .5, D - 1.7, 1.05, 1.7, 1.0, 1.05, "v:blanco")
        O.caja(W * .5, D - 1.7, 2.1, 1.85, 1.15, .22, "m:amarillo")
        O.caja(W * .5, D - 1.7, 2.09, 1.5, .8, .01, "l:ffffff:14")
        persona(O, W * .5, D - 1.6, 3.1, GENTE[1])
        for x in (1.4, 5.3):
            O.caja(x, 2.2, 0, 1.0, .5, 1.1, "b:rojo")
            O.caja(x, 2.2, 1.1, .8, .45, .7, "v:blanco")
            for q in range(120):
                O.bola(x + R.uniform(-.34, .34), 2.2 + R.uniform(-.17, .17), 1.12 + R.uniform(0, .28), .022, "p:nata", n=6, m=4)
            O.caja(x, 2.2, 1.78, .82, .47, .05, "l:ffffff:8")
        for i in range(5):
            O.cil(1.9 + i * .75, 1.4, 0, .025, .95, "m:amarillo", 12)
            O.bola(1.9 + i * .75, 1.4, .98, .045, "m:amarillo")
        placas(O, W, H, D, 5, 2, .18, .18, 30)
        gente(O, ((2.5, 1.9), (4.2, 1.7)), .8)
    elif k == 8:                                                                    # hotel
        sala(O, W, H, D, "t:hueso:.8", "w:4a2a12")
        O.caja(W * .5, 2.2, .002, 3.6, 2.4, .012, "x:granate")
        mostrador(O, W * .5, D - 1.1, 3.4, .65, 1.1, "b:negro", "b:hueso")
        O.caja(W * .5, D - 1.45, .12, 3.2, .015, .02, "l:ffffff:14")
        for i in range(3):
            cuadro(O, W * (.32 + .18 * i), D - .03, 1.7, .55, .55, R.choice(["crema", "celeste", "oliva"]), "m:amarillo")
        O.caja(W * .5, D - .05, 2.65, 3.2, .04, .04, "l:ffffff:16")
        for q in range(3):
            O.torno(W * .5, 2.3, 2.45 + q * .16, [(.55 - q * .14, 0), (.58 - q * .14, .02), (.55 - q * .14, .04)], "m:amarillo", 36)
            for i in range(16 - q * 4):
                a = 6.283 * i / (16 - q * 4)
                O.bola(W * .5 + (.56 - q * .14) * math.cos(a), 2.3 + (.56 - q * .14) * math.sin(a), 2.52 + q * .16, .03, "l:ffffff:55", n=8, m=6)
        for x, g, c in ((1.2, 1.2, "verde"), (5.5, -1.2, "verde"), (1.3, .6, "verde")):
            sofa(O, x, 1.35 if x != 1.3 else 3.0, .95, "x:" + c, g)
        O.cil(1.95, 1.9, 0, .3, .42, "b:negro", 24)
        for x in (.45, W - .45):
            planta(O, x, D - .7, 0, 1.5, 46, r=.22, maceta="b:negro")
            planta(O, x, .8, 0, 1.2, 40, r=.2, maceta="b:negro")
        placas(O, W, H, D, 6, 3, .12, .12, 42)
        gente(O, ((W * .43, D - .6), (W * .6, D - 1.9)), 1.)
    elif k == 9:                                                                    # bodega
        sala(O, W, H, D, "t:barro:.3", "t:hueso:.12:2", "w:3a2010")
        for i in range(4):
            x0 = .2 + i * 1.6
            for r in range(8):
                for c in range(9):
                    x, z = x0 + .1 + c * .165 + (.08 if r % 2 else 0), .35 + r * .27
                    O.torno(x, D - .42, z, [(.012, -.08), (.014, .02), (.038, .08), (.038, .3)], R.choice(["b:0c1a0c", "b:1a0606", "b:20140a"]), 10, "y")
                    O.cil(x, D - .505, z, .016, .03, "b:" + R.choice(["granate", "amarillo", "negro"]), 8, "y")
                O.caja(x0 + .75, D - .3, .20 + r * .27, 1.55, .36, .02, "w:3a2010")
            O.caja(x0 - .04, D - .3, 0, .05, .4, 2.55, "w:3a2010")
        for x, y in ((.7, 1.0), (1.5, 1.15), (5.9, 1.0), (5.2, 1.3)):
            O.torno(x, y, 0, [(.24, 0), (.31, .25), (.325, .43), (.31, .62), (.24, .86)], "w:7a4a1e", 26)
            for z in (.12, .30, .56, .74):
                O.torno(x, y, z, [(.305 if .2 < z < .7 else .28, 0), (.31 if .2 < z < .7 else .285, .02), (.305 if .2 < z < .7 else .28, .04)], "m:gris", 26)
            botellas()(O, x - .2, x + .2, y, .86)
        O.caja(W * .5, 2.6, 0, 2.6, .7, .9, "w:5a3010")
        botellas()(O, W * .5 - 1.1, W * .5 + .2, 2.6, .9)
        for i in range(8):
            O.torno(W * .5 + .35 + (i % 4) * .13, 2.5 + (i // 4) * .16, .9, [(.03, 0), (.004, .01), (.004, .09), (.035, .14), (.03, .2)], "v:blanco", 12)
        for i in range(4):
            lampara(O, W * (.2 + .2 * i), 2.6, 2.1, H, 230, "m:cuero")
        focos(O, W, H, (D - 1.2,), 9, 360)
        gente(O, ((3.3, 3.4),), 1.)
    elif k == 10:                                                                   # floristeria
        sala(O, W, H, D, "t:gris:.4", "p:menta")
        flores = ["rojo", "rosa", "amarillo", "blanco", "lila", "naranja"]
        for f, (y, z, n) in enumerate(((.6, 0, 11), (.95, .35, 11), (1.3, .7, 10))):
            O.caja(W / 2, y, 0, W * .93, .36, max(z, .02), "w:7a4a1e")
            for i in range(n):
                c = R.choice(flores)
                planta(O, W * (.07 + .86 * i / (n - 1)), y, z, R.uniform(.35, .55), 26, c, "m:gris", .10)
        for i in range(4):
            estante(O, .95 + i * 1.6, D - .25, 1.5, 2.2, 3, lambda O, a, b, y, z: [planta(O, a + .15 + q * .3, y, z, R.uniform(.25, .42), 18, R.choice([None] + flores), R.choice(["p:barro", "p:blanco"]), .08) for q in range(5)], "w:7a4a1e", .4)
        mostrador(O, W * .7, D - 1.7, 2.0, .6, .95, "w:5a3010")
        for i in range(7):
            planta(O, W * (.1 + .8 * i / 6), 2.4 + .5 * (i % 2), 2.1, .5, 24, None, "p:barro", .11)
        focos(O, W, H, (1.6, 3.6), 8, 480)
        gente(O, ((W * .72, D - 1.1), (3.0, 2.9)), 1.)
    elif k == 11:                                                                   # relojeria
        sala(O, W, H, D, "w:3a2010", "p:marino")
        for i in range(16):
            x, z, r = .7 + (i % 8) * .75 + R.uniform(-.1, .1), 1.45 + (i // 8) * .72 + R.uniform(-.1, .1), R.uniform(.14, .27)
            O.cil(x, D - .06, z, r, .05, R.choice(["m:amarillo", "w:cuero", "b:negro", "m:gris"]), 32, "y")
            O.cil(x, D - .066, z, r * .88, .01, "p:nata", 32, "y")
            for a, l_ in ((R.uniform(0, 6), .55), (R.uniform(0, 6), .75)):
                O.caja(x + math.sin(a) * r * l_ * .4, D - .072, z + math.cos(a) * r * l_ * .4 - .008, .012 + abs(math.sin(a)) * r * l_ * .8, .004, .012 + abs(math.cos(a)) * r * l_ * .8, "p:negro")

        def relojes(O, x0, x1, y, z):
            x = x0 + .06
            while x < x1:
                O.bola(x, y, z + .045, .035, "x:granate", 1.2, .8, 1.)
                O.torno(x, y - .035, z + .05, [(.02, 0), (.022, .006), (.018, .01)], R.choice(["m:amarillo", "m:gris"]), 16, "y")
                x += .12
        for i in range(3):
            vitrina(O, W * (.2 + .3 * i), 2.7, 1.7, .55, relojes, 1.1, "w:3a2010")
        for i in range(5):
            O.caja(.8 + i * 1.28, .6, 0, .9, .45, .7 + .15 * (i % 2), "x:marino")
            relojes(O, .45 + i * 1.28, 1.15 + i * 1.28, .6, .7 + .15 * (i % 2))
        for x in (.45, W - .45):
            O.caja(x, D - .6, 0, .5, .35, 2.1, "w:5a3010")
            O.cil(x, D - .79, 1.75, .17, .01, "p:nata", 28, "y")
        focos(O, W, H, (.9, 2.9, 4.4), 8, 340)
        gente(O, ((3.4, 3.4),), 1.)
    elif k in (13, 18, 22):                                                         # sastre, tintoreria, zapatos
        if k == 13:
            sala(O, W, H, D, "w:4a2a12", "p:hueso")
            osc = ["oscuro", "marino", "gris", "negro", "cuero", "tela"]
            ropa(O, .5, 3.0, D - .5, 0, osc)
            ropa(O, 3.6, 6.2, D - .5, 0, osc)
            for z in (1.95, 2.3, 2.65):
                balda(O, W / 2, D - .2, z, W * .9, .34, lambda O, a, b, y, zz: [O.cil(a + .1 + q * .19, y - .15, zz + .08, .075, .34, "x:" + R.choice(osc + ["granate", "oliva"]), 14, "y") for q in range(29)], "w:3a2010")
            for x, c in ((1.1, ("marino", "marino")), (2.2, ("gris", "gris")), (4.6, ("cuero", "tela")), (5.7, ("negro", "negro"))):
                O.caja(x, .8, 0, .8, .7, .22, "w:5a3010")
                maniqui(O, x, .8, .22, c)
            O.caja(W * .5, 2.7, 0, 2.0, .9, .88, "w:5a3010")
            for q in range(5):
                O.caja(W * .5 - .7 + q * .33, 2.7, .88, .3, .5, R.uniform(.05, .18), "x:" + R.choice(osc))
            O.caja(.05, 2.6, .2, .04, 1.0, 2.1, "e:blanco")
        elif k == 18:
            sala(O, W, H, D, "t:blanco:.4", "p:celeste")
            placas(O, W, H, D, 3, 3, 1.2, .2, 8)
            for y in (D - .5, D - 1.25):
                ropa(O, .4, W - .4, y, .25, ["blanco", "blanco", "celeste", "marino", "negro", "rosa", "crema"], 1.15, 2.1)
            for i in range(3):
                x = 1.0 + i * .85
                O.caja(x, 2.1, 0, .78, .7, 1.05, "p:blanco")
                O.torno(x, 1.76, .5, [(.20, -.03), (.23, 0), (.23, .02)], "m:gris", 28, "y")
                O.cil(x, 1.735, .5, .18, .01, "b:oscuro", 28, "y")
            mostrador(O, W * .7, 1.9, 2.3, .6, 1.02, "p:azul", "p:blanco")
            O.caja(W * .7, 1.9, 1.02, .4, .3, .28, "p:negro")
        else:
            sala(O, W, H, D, "x:gris", "p:blanco")
            for z in range(6):
                balda(O, W / 2, D - .18, .45 + z * .38, W * .9, .3, zapatos, "p:blanco")
                O.caja(W / 2, D - .03, .43 + z * .38, W * .9, .02, .012, "l:ffffff:6")
            for x in (1.4, 3.35, 5.3):
                O.caja(x, .75, 0, 1.4, .55, .45, "p:blanco")
                zapatos(O, x - .65, x + .7, .75, .45)
                O.caja(x, 1.15, 0, 1.4, .3, .85, "p:blanco")
                zapatos(O, x - .65, x + .7, 1.15, .85)
            for x in (2.3, 4.6):
                O.caja(x, 2.8, .3, 1.3, .5, .14, "b:granate")
                O.caja(x, 2.8, 0, 1.1, .4, .3, "m:gris")
        if k != 18:
            focos(O, W, H, (.9, 2.6, 4.2), 9, 380)
        gente(O, ((W * .7, 2.45 if k == 18 else 3.4), (3.0, 3.1)), .8)
    elif k == 14:                                                                   # helados
        sala(O, W, H, D, "t:menta:.3", "t:blanco:.12:2")
        O.caja(W / 2, D - .03, 2.0, W, .04, 1.4, "p:rosa")
        mostrador(O, W * .5, D - 1.7, 4.6, .8, .95, "p:rosa", "p:blanco")
        sab = ["choco", "nata", "fresa", "pista", "amarillo", "menta", "naranja", "lila", "celeste", "pan2"]
        for i in range(20):
            x, y = W * .5 - 2.05 + (i % 10) * .455, D - 1.85 + (i // 10) * .32
            O.caja(x, y, .96, .40, .27, .06, "m:gris")
            for q in range(4):
                O.bola(x + R.uniform(-.1, .1), y + R.uniform(-.05, .05), 1.02, .11, "b:" + sab[i % 10], 1., .8, .6)
        O.caja(W * .5, D - 2.12, .95, 4.6, .01, .42, "v:blanco")
        O.caja(W * .5, D - 2.05, 1.36, 4.6, .03, .02, "l:ffffff:12")
        for i in range(3):
            cuadro(O, W * (.26 + .24 * i), D - .08, 2.12, 1.2, .72, R.choice(["ff90a0", "80d8c0", "ffd070"]), "p:blanco", luz=True)
        for x in (1.1, 2.7, 5.4):
            mesa(O, x, 1.2, mat="p:blanco")
            silla(O, x - .5, 1.25, 1.6, "p:menta")
            silla(O, x + .5, 1.2, -1.6, "p:rosa")
        O.torno(.55, .55, 0, [(.02, 0), (.16, .75), (.18, .78)], "p:pan2", 18)
        for z, r, c in ((.88, .21, "fresa"), (1.14, .18, "nata"), (1.36, .14, "choco")):
            O.bola(.55, .55, z, r, "b:" + c)
        placas(O, W, H, D, 5, 3, .35, .35, 11)
        gente(O, ((W * .45, D - .9), (W * .6, D - 2.7), (3.6, 1.7)), .85)
    elif k == 15:                                                                   # merceria
        sala(O, W, H, D, "w:5a3818", "p:crema")
        for i in range(16):
            for z in range(7):
                O.caja(.35 + i * .4, D - .2, .1 + z * .19, .37, .35, .17, "w:7a4a1e")
                O.bola(.35 + i * .4, D - .39, .185 + z * .19, .014, "m:amarillo", n=8, m=6)
        for z in range(5):
            balda(O, W / 2, D - .2, 1.5 + z * .3, W * .94, .2, tarros(VIVOS + ["granate", "marino", "crema", "hueso"], .028, .07) if z % 2 else (lambda O, a, b, y, zz: [O.cil(a + .06 + q * .125, y - .08, zz + .055, .052, .12, "x:" + R.choice(VIVOS + ["granate", "marino"]), 14, "y") for q in range(48)]), "w:5a3010")
        mostrador(O, W * .5, D - 1.5, 3.6, .6, .98, "w:7a4a1e")
        for i in range(10):
            O.cil(W * .5 - 1.5 + i * .33, D - 1.5, .98 + .0, .09, .05, "x:" + R.choice(VIVOS), 18)
        for x, c in ((1.0, ("rosa", "blanco")), (5.6, ("celeste", "blanco"))):
            maniqui(O, x, .85, 0, c, True)
        for i in range(24):
            O.bola(2.0 + R.uniform(0, 2.7), .75 + R.uniform(-.2, .25), .62 + R.uniform(0, .18), .075, "x:" + R.choice(VIVOS))
        O.caja(3.35, .78, 0, 3.0, .7, .56, "w:5a3010")
        focos(O, W, H, (1.0, 3.6), 9, 430)
        gente(O, ((3.2, D - .95), (4.4, 2.6)), .9)
    elif k == 16:                                                                   # discos
        sala(O, W, H, D, "w:3a2212", "p:oscuro", "p:negro")
        cub = ["rojo", "azul", "amarillo", "negro", "blanco", "naranja", "lila", "verde", "rosa", "crema"]
        for i in range(17):
            for z in range(4):
                c = R.choice(cub)
                O.caja(.35 + i * .375, D - .03, 1.25 + z * .37, .33, .03, .33, "b:" + c)
                O.cil(.35 + i * .375 + R.uniform(-.05, .05), D - .048, 1.41 + z * .37 + R.uniform(-.05, .05), R.uniform(.05, .11), .004, "b:" + R.choice(cub), 20, "y")
        for x in (1.5, 3.35, 5.2):
            for y in (1.5, 3.1):
                O.caja(x, y, 0, 1.6, .75, .72, "w:5a3010")
                for q in range(4):
                    for j in range(16):
                        O.caja(x - .6 + q * .4, y - .28 + j * .037, .72, .32, .006, .28, "b:" + R.choice(cub), 0, .22)
        O.caja(W * .5, D - .2, 2.85, 2.6, .03, .05, "l:ff2060:16")
        O.caja(W * .5, D - .2, 2.98, 2.6, .03, .03, "l:20a0ff:12")
        focos(O, W, H, (1.0, 2.6, 4.1), 8, 340)
        for x in (.5, 6.2):
            O.caja(x, .7, 0, .5, .45, 1.1, "b:negro")
            for z, r in ((.35, .17), (.75, .12)):
                O.torno(x, .47, z, [(r, 0), (r, .01), (r * .3, .05)], "p:gris", 24, "y")
        gente(O, ((2.4, 2.3), (4.4, 2.2), (5.9, 3.7)), .85)
    elif k == 19:                                                                   # antiguedades
        sala(O, W, H, D, "w:4a2a12", "p:oliva")
        for i in range(12):
            a, h = R.uniform(.4, .8), R.uniform(.4, .75)
            cuadro(O, .55 + (i % 6) * 1.1, D - .03, 1.2 + (i // 6) * .92, a, h, R.choice(["oliva", "cuero", "celeste", "crema", "granate"]), "m:amarillo")
        for x, y in ((.9, D - .6), (5.7, D - .6)):
            O.caja(x, y, 0, 1.3, .5, 1.0, "w:3a1c0c")
            O.torno(x - .3, y, 1.0, [(.05, 0), (.13, .15), (.10, .32), (.05, .40), (.07, .45)], "b:azul", 20)
            O.torno(x + .3, y, 1.0, [(.06, 0), (.03, .1), (.02, .35)], "m:amarillo", 14)
            O.torno(x + .3, y, 1.32, [(.18, 0), (.10, .22)], "l:ffd9a0:5", 20)
        for x, y, g in ((1.6, 1.3, .5), (2.7, 1.9, -.4), (4.6, 1.5, .3), (5.6, 1.2, -.7), (3.7, 2.7, 0)):
            silla(O, x, y, g, "w:5a2a10")
        mesa(O, 3.3, 1.0, .5, "w:5a2a10", False)
        O.torno(3.3, 1.0, .75, [(.07, 0), (.15, .12), (.12, .3), (.05, .38), (.08, .42)], "b:blanco", 22)
        for x in (.7, 4.3):
            O.cil(x, .8, 0, .15, .02, "m:amarillo", 20)
            O.cil(x, .8, 0, .014, 1.5, "m:amarillo", 8)
            O.torno(x, .8, 1.42, [(.24, 0), (.13, .28)], "l:ffd9a0:5", 22)
        O.caja(6.2, 2.6, 0, .4, 1.2, 2.0, "w:3a1c0c")
        O.caja(5.98, 2.6, .3, .02, 1.0, 1.6, "e:blanco")
        focos(O, W, H, (D - 1.3,), 7, 260)
        placas(O, W, H, D, 3, 2, .15, .15, 26)
        gente(O, ((4.7, 3.3),), 1.)
    elif k == 20:                                                                   # juguetes
        sala(O, W, H, D, "p:azul", "p:amarillo")
        placas(O, W, H, D, 4, 3, .6, .6, 5.5)
        for i in range(5):
            estante(O, .72 + i * 1.32, D - .2, 1.3, 2.5, 6, [cajitas(VIVOS, (.15, .3), (.1, .26)), cajitas(VIVOS, (.2, .32), (.14, .3))], "p:blanco", .36)

        def oso(x, y, z, r, c):
            O.bola(x, y, z + r, r, "x:" + c, 1., .85, 1.05)
            O.bola(x, y - r * .1, z + r * 2.45, r * .72, "x:" + c)
            for s in (-1, 1):
                O.bola(x + s * r * .55, y, z + r * 3.05, r * .26, "x:" + c)
                O.bola(x + s * r * .95, y - r * .2, z + r * 1.4, r * .34, "x:" + c, 1.5, 1., 1.)
                O.bola(x + s * r * .6, y - r * .7, z + r * .3, r * .38, "x:" + c, 1., 1.6, 1.)
                O.bola(x + s * r * .25, y - r * .75, z + r * 2.6, r * .07, "b:negro", n=8, m=6)
            O.bola(x, y - r * .72, z + r * 2.3, r * .28, "x:hueso")
        for x, r, c in ((.8, .26, "cuero"), (1.7, .15, "crema"), (5.7, .24, "rosa"), (4.8, .15, "celeste"), (3.3, .20, "pan2")):
            O.caja(x, .8, 0, .9, .7, .4, "p:" + R.choice(["rojo", "blanco", "verde"]))
            oso(x, .8, .4, r, c)
        for i in range(12):
            O.bola(2.3 + R.uniform(0, 2.2), 1.6 + R.uniform(0, .6), R.uniform(.12, .5), .12, "b:" + R.choice(VIVOS))
        for x in (1.7, 4.9):
            O.caja(x, 2.7, 0, 1.5, .8, .7, "p:blanco")
            for q in range(14):
                O.caja(x - .6 + (q % 7) * .2, 2.55 + (q // 7) * .3, .7, .17, .2, R.uniform(.08, .3), "b:" + R.choice(VIVOS))
        gente(O, ((3.3, 3.5), (2.6, 2.5)), .9)


# ------------------------------------------------------------------ casas y oficinas
def casa(O, k, W, H, D):
    par = ["hueso", "crema", "blanco", "menta", "celeste", "rosa", "barro", "oliva", "gris", "hueso", "crema", "blanco", "marino", "hueso"][k % 14]
    sala(O, W, H, D, "w:%s" % R.choice(["5a3818", "7a4a1e", "3a2212"]), "p:" + par)
    t = k % 7
    if t in (0, 3, 5):                                                              # salon
        sofa(O, W * .5, D - .7, 2.0, "x:" + R.choice(["tela", "marino", "granate", "oliva", "gris"]))
        for i in range(R.choice([1, 3])):
            cuadro(O, W * (.32 + .18 * i), D - .03, 1.45, .55, .6, R.choice(["celeste", "crema", "naranja"]))
        estante(O, W - .55, D - .2, .9, 2.0, 6, libros, "w:5a3010")
        O.cil(.45, D - .5, 0, .014, 1.55, "m:negro", 8)
        O.torno(.45, D - .5, 1.45, [(.22, 0), (.14, .26)], "l:ffffff:7", 22)
        planta(O, .5, 1.0, 0, 1.1, 34, r=.17)
        if t == 3:
            O.caja(W * .5, .9, 0, 1.4, .4, .45, "w:3a2010")
            O.caja(W * .5, .9, .45, 1.2, .04, .7, "p:negro")
        lampara(O, W * .5, 2.0, 1.95, H, 420, R.choice(["b:blanco", "m:cuero", "b:amarillo"]), .24)
        gente(O, ((1.2, 2.4), (2.9, 2.2)), .35)
    elif t in (1, 6):                                                               # cocina
        O.caja(W * .5, D - .3, 0, W * .95, .6, .88, "p:blanco" if t == 1 else "p:verde")
        O.caja(W * .5, D - .3, .88, W * .96, .62, .04, "b:gris")
        O.caja(W * .5, D - .02, .92, W, .03, .55, "t:blanco:.12:2")
        for i in range(5):
            if i != 2:
                O.caja(W * (.12 + .19 * i), D - .18, 1.5, .72, .34, .75, "p:blanco" if t == 1 else "p:verde")
        O.caja(W * .5, D - .25, 1.5, .7, .45, .35, "m:gris")
        O.caja(W * .5, D - .3, 1.47, 2.8, .04, .015, "l:ffffff:16")
        O.caja(.42, D - .4, 0, .65, .65, 1.9, "p:blanco")
        tarros(VIVOS, .05, .14)(O, W * .62, W * .9, D - .25, .92)
        mesa(O, W * .5, 1.6, .5, "w:7a4a1e")
        silla(O, W * .5 - .7, 1.6, 1.6)
        silla(O, W * .5 + .7, 1.6, -1.6)
        lampara(O, W * .5, 1.6, 1.75, H, 400, R.choice(["b:rojo", "b:blanco", "b:menta"]), .24)
        gente(O, ((2.6, D - 1.0),), .6)
    elif t == 2:                                                                    # dormitorio
        O.caja(W * .5, D - 1.05, .1, 1.6, 2.0, .35, "x:blanco")
        O.caja(W * .5, D - 1.3, .45, 1.62, 1.5, .08, "x:" + R.choice(["azul", "rosa", "menta"]))
        O.caja(W * .5, D - .05, 0, 1.7, .08, 1.15, "w:5a3010")
        for s in (-1, 1):
            O.caja(W * .5 + s * .38, D - .28, .45, .6, .35, .14, "x:blanco")
            O.caja(W * .5 + s * 1.15, D - .25, 0, .45, .4, .5, "w:5a3010")
            O.torno(W * .5 + s * 1.15, D - .25, .72, [(.15, 0), (.09, .2)], "l:ffffff:18", 18)
            O.cil(W * .5 + s * 1.15, D - .25, .5, .02, .24, "m:gris", 8)
        cuadro(O, W * .5, D - .03, 1.6, 1.2, .6, "celeste")
        O.caja(W - .35, 1.6, 0, .6, 1.8, 2.2, "p:blanco")
        O.cil(W * .5, 1.8, H - .1, .22, .08, "l:ffffff:7", 26)
    else:                                                                           # despacho con estanterias, comedor
        for i in range(3):
            estante(O, .7 + i * 1.3, D - .18, 1.25, 2.4, 7, libros, "w:3a2010")
        O.caja(W * .5, 2.2, .72, 1.7, .8, .04, "w:7a4a1e")
        for s in (-1, 1):
            O.caja(W * .5 + s * .75, 2.2, 0, .06, .7, .72, "w:7a4a1e")
        silla(O, W * .5, 2.8, 0)
        O.caja(W * .5, 2.3, .90, .6, .03, .36, "p:negro")
        O.caja(W * .5, 2.32, .92, .56, .01, .32, "l:a0c8ff:2")
        O.cil(W * .5 - .6, 2.2, .76, .012, .4, "m:negro", 8)
        O.torno(W * .5 - .6, 2.2, 1.12, [(.12, 0), (.05, .12)], "l:ffffff:22", 18)
        lampara(O, W * .5, 1.7, 2.0, H, 380, "b:blanco", .24)
        planta(O, W - .4, .9, 0, 1.2, 36, r=.18)
        gente(O, ((W * .5, 3.05),), .6)


def oficina(O, k, W, H, D):
    sala(O, W, H, D, "x:" + ["gris", "marino", "tela", "gris", "oscuro", "tela"][k % 6], "p:blanco", "t:blanco:.6")
    for i in range(6):
        for j in range(3):
            O.caja(W * (i + .5) / 6, .9 + j * 2.35, H - .008, .28 if k % 2 else .6, 1.3 if k % 2 else .6, .006, "l:ffffff:%g" % (9 if k % 2 else 9))
    col = ["azul", "verde", "naranja", "granate", "celeste", "amarillo"][k % 6]
    O.caja(W * .5, D - .02, 0, W * .3, .03, H, "p:" + col)
    if k % 3 == 2:                                                                  # sala de reuniones
        O.caja(W * .5, 3.2, .70, 4.2, 1.3, .05, "w:7a4a1e")
        O.caja(W * .5, 3.2, 0, 1.4, .5, .7, "p:negro")
        for i in range(6):
            for s in (-1, 1):
                silla(O, W * .5 - 1.75 + i * .7, 3.2 + s * .95, 0 if s > 0 else math.pi, "b:negro")
        O.caja(W * .5, D - .08, 1.0, 1.9, .05, 1.08, "p:negro")
        O.caja(W * .5, D - .11, 1.04, 1.82, .01, 1.0, "l:6090d0:2.2")
        gente(O, ((3.4, D - .9), (5.8, 2.0), (4.0, 4.6)), .8)
    else:
        for y in (1.3, 3.2, 5.1):
            for i in range(5):
                x = .95 + i * 1.78
                if R.random() < .08:
                    continue
                O.caja(x, y, .70, 1.5, .72, .03, "p:blanco")
                for s in (-1, 1):
                    O.caja(x + s * .7, y, 0, .04, .6, .7, "m:gris")
                O.caja(x, y + .32, .73, 1.5, .03, .40, "x:" + col if k % 2 else "x:gris")
                for q in range(R.choice([1, 2])):
                    O.caja(x - .25 + q * .55, y + .12, .88, .52, .025, .32, "p:negro")
                    O.caja(x - .25 + q * .55, y + .105, .895, .49, .006, .29, "l:%s:%g" % (R.choice(["a0c8ff", "ffffff", "80a0c0"]), R.uniform(.5, 1.6)))
                    O.caja(x - .25 + q * .55, y + .13, .73, .06, .06, .18, "p:negro")
                O.caja(x + R.uniform(-.1, .1), y - .55, .42, .46, .46, .07, "x:oscuro")
                O.caja(x + R.uniform(-.1, .1), y - .78, .50, .44, .05, .55, "x:oscuro")
                O.cil(x, y - .55, .05, .03, .38, "m:gris", 8)
                if R.random() < .3:
                    persona(O, x, y - .5, math.pi, R.choice(GENTE), -.38)
        for x in (.4, W - .4):
            planta(O, x, .7, 0, 1.2, 34, r=.18, maceta="p:blanco")
        estante(O, W * .82, D - .22, 2.4, 1.3, 3, libros, "p:blanco")
        estante(O, W * .18, D - .22, 2.4, 1.3, 3, libros, "p:blanco")


# ------------------------------------------------------------------ la foto
def una(clase, k, sal, muestras):
    global R
    R = random.Random(k * 101 + {"tienda": 7, "casa": 5000, "oficina": 9000}[clase])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    S = bpy.context.scene
    W, H, D, d, px, py = FORMAS[clase]
    O = Obra(W, H, D)
    {"tienda": tienda, "casa": casa, "oficina": oficina}[clase](O, k, W, H, D)
    O.cierra(material)
    cam = bpy.data.cameras.new("c")
    cam.type, cam.sensor_fit = "PERSP", "HORIZONTAL"
    cam.angle = 2 * math.atan(W / 2 / d)
    cam.clip_start = d - .02
    co = bpy.data.objects.new("c", cam)
    co.location, co.rotation_euler = (W / 2, -d, H / 2), (math.pi / 2, 0, 0)
    S.collection.objects.link(co)
    S.camera = co
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.02, .025, .04, 1)
    S.world = w
    S.render.engine = "CYCLES"
    C = S.cycles
    P = bpy.context.preferences.addons["cycles"].preferences
    try:
        P.compute_device_type = "OPTIX"
        P.get_devices()
        for q in P.devices:
            q.use = q.type == "OPTIX"
        hay = any(q.use for q in P.devices)
    except TypeError:
        hay = False
    C.device, C.samples, C.use_denoising, C.denoiser = ("GPU" if hay else "CPU"), muestras, True, "OPENIMAGEDENOISE"
    C.max_bounces, C.diffuse_bounces, C.glossy_bounces, C.transparent_max_bounces, C.sample_clamp_indirect = 7, 5, 3, 12, 6.
    C.caustics_reflective = C.caustics_refractive = False
    S.render.threads_mode, S.render.threads = "FIXED", 4
    S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = px, py, 100
    pa = (H / py) / (W / px)
    S.render.pixel_aspect_x, S.render.pixel_aspect_y = max(1., 1 / pa), max(1., pa)
    # relleno junto al cristal: sin el, lo que mira a la calle queda negro. No se ve en la foto
    ld = bpy.data.lights.new("r", "AREA")
    ld.shape, ld.size, ld.size_y, ld.energy = "RECTANGLE", W * .9, .5, RELLENO[clase]
    lo = bpy.data.objects.new("r", ld)
    lo.location, lo.rotation_euler = (W / 2, .15, H - .06), (math.radians(52), 0, 0)
    lo.visible_camera = lo.visible_glossy = False
    S.collection.objects.link(lo)
    S.view_settings.view_transform = "Raw"
    V = S.view_layers[0]
    V.use_pass_position, V.pass_alpha_threshold = True, .5
    S.use_nodes = True
    T = S.node_tree
    for n in list(T.nodes):
        T.nodes.remove(n)
    rl = T.nodes.new("CompositorNodeRLayers")
    fo = T.nodes.new("CompositorNodeOutputFile")
    tmp = os.path.join(sal, "_tmp")
    os.makedirs(tmp, exist_ok=True)
    fo.base_path = tmp
    fo.format.file_format, fo.format.color_mode, fo.format.color_depth = "OPEN_EXR", "RGBA", "32"
    fo.file_slots.clear()
    fo.file_slots.new("luz")
    fo.file_slots.new("sitio")
    T.links.new(rl.outputs["Image"], fo.inputs["luz"])
    T.links.new(rl.outputs["Position"], fo.inputs["sitio"])
    S.frame_set(1)

    def lee(n):
        im = bpy.data.images.load(os.path.join(tmp, n + "0001.exr"), check_existing=False)
        a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
        im.pixels.foreach_get(a)
        return a.reshape(im.size[1], im.size[0], 4)[::-1]
    capas = []
    for capa in (0, 1):
        for o in S.objects:
            if o.type == "MESH":
                o.visible_camera = o.name.startswith("S ") == (capa == 1)
        S.render.film_transparent = capa == 1
        bpy.ops.render.render(write_still=False)
        luz, pos = lee("luz"), lee("sitio")
        op = np.clip(luz[..., 3:4], 0, 1) if capa else np.ones_like(luz[..., 3:4])
        c = luz[..., :3] / np.maximum(op, 1e-3)
        y = np.clip(pos[..., 1:2], 0, D)
        y[(op < .5) | ((pos[..., 1:2] == 0) & (pos[..., :1] == 0))] = D
        capas.append(np.concatenate([c, op, y], -1))
    a = np.stack(capas).astype(np.float32)
    np.save(os.path.join(sal, "%s_%02d.npy" % (clase, k)), a)
    print("INTERIOR", clase, k, "luz media %.3f, sueltos %.0f %%, fondo medio %.2f" % (a[0, ..., :3].mean(), 100 * a[1, ..., 3].mean(), a[0, ..., 4].mean()), flush=True)


def lista(t):
    out = []
    for q in t.split(","):
        a, _, b = q.partition("-")
        out += list(range(int(a), int(b or a) + 1))
    return out


if __name__ == "__main__":
    A = sys.argv[sys.argv.index("--") + 1:]
    sal, muestras = A[0], int(A[-1]) if A[-1].isdigit() else 96
    os.makedirs(sal, exist_ok=True)
    for q in A[1:]:
        if ":" in q:
            clase, n = q.split(":")
            for k in lista(n):
                una(clase, k, sal, muestras)
