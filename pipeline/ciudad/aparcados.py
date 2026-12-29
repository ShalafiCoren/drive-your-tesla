# -*- coding: utf-8 -*-
"""Los coches aparcados: otros Tesla del taller de wraps, sin interior, aligerados a tres niveles y con la oclusion de cada punto.

    blender --background --factory-startup --python aparcados.py -- CARPETA_DE_LOS_GLTF OBRA           # un .npz por modelo
    python -I aparcados.py OBRA CARPETA_DE_SALIDA                                                         # los junta en aparcados.pack

Espacio del coche: X derecha, Y delante, Z arriba, origen en el suelo a mitad de ejes. Clases: 0 chapa, 1 cristal, 2 plastico negro, 3 metal, 4 goma, 5 llanta, 6 piloto, 7 faro, 8 matricula.
"""
import json
import math
import os
import sys

import numpy as np

MODELOS = [("y", "ModelY_High.gltf"), ("tres", "Model3_High.gltf"), ("cyber", "Cybertruck.gltf")]
FUERA = ("interior", "seat", "steering", "console", "dashboard", "doorcard", "frunk", "trunk_card", "screen", "decor", "handle_int", "display", "pedal", "mirror_int", "speaker", "belt", "visor", "ground", "shadow", "plate", "chargeport", "truck_bed", "floor")
CHAPA, CRISTAL, NEGRO, METAL, GOMA, LLANTA, PILOTO, FARO, PLACA = range(9)
NIVELES = [(28, 11000), (14, 3000), (9, 700)]


def clase(mat, nodo, coche):
    m, n = mat.lower(), nodo.lower()
    if coche == "cyber":
        if "stainless" in m:
            return CHAPA
        if "glass" in m or "window" in n:
            return CRISTAL
        if "light" in m or "light" in n:
            return FARO
        return NEGRO
    if "glass_lights" in m or "light" in n or m.startswith("light"):
        return PILOTO if "trunk" in n or "rear" in n else FARO
    if "glass" in m or "window" in n:
        return CRISTAL
    if m.startswith("paint") or m.startswith("exterior") and n.startswith(("hood", "trunk")):    # capo y maletero llevan el material de los plasticos
        return CHAPA
    if "chrome" in m or "alum" in m or "metal" in m:
        return METAL
    return NEGRO


def rueda(R, A, lado, n=28):
    """Goma y llanta de cinco radios, eje en X, centro en el origen. lado = +1 la cara buena mira a +X. Con n < 12, solo goma y un disco."""
    V, F, M = [], [], []

    def torno(perf, n, mat):
        o = len(V)
        for x, r in perf:
            for k in range(n):
                t = 2 * math.pi * k / n
                V.append((x * lado, r * math.cos(t), r * math.sin(t)))
        for i in range(len(perf) - 1):
            for k in range(n):
                q = (k + 1) % n
                a, b, c, d = o + i * n + k, o + i * n + q, o + (i + 1) * n + q, o + (i + 1) * n + k
                F.extend([(a, b, c), (a, c, d)] if lado > 0 else [(a, c, b), (a, d, c)])
                M.extend([mat, mat])
    h, rl = A / 2, R * .69
    if n < 12:
        torno([(-h, R), (h, R), (h, rl)], n, GOMA)
        torno([(h, rl), (h * .8, .01)], n, LLANTA)
        return np.array(V), np.array(F), np.array(M)
    torno([(-h, rl), (-h, R * .93), (-h * .75, R), (h * .75, R), (h, R * .93), (h * .92, rl)], n, GOMA)
    torno([(h * .92, rl), (h * .70, rl * .97), (h * .1, rl * .95)], n, LLANTA)
    torno([(h * .1, rl * .95), (h * .05, .02)], n, NEGRO)
    for k in range(10):
        t = 2 * math.pi * (k // 2) / 5 + (.13 if k % 2 else -.13)
        c, s = math.cos(t), math.sin(t)
        o = len(V)
        for x, r, w in ((h * .62, .05, .045), (h * .80, rl * .96, .026), (h * .30, .05, .045), (h * .45, rl * .96, .026)):
            for q in (-1, 1):
                V.append((x * lado, r * c - q * w * s, r * s + q * w * c))
        for a, b, c_, d in ((0, 1, 3, 2), (4, 0, 2, 6), (1, 5, 7, 3)):
            for f in ((a, b, c_), (a, c_, d)):
                F.append(tuple(o + i for i in (f if lado > 0 else f[::-1])))
                M.append(LLANTA)
    torno([(h * .62, .042), (h * .67, .036), (h * .67, .002)], max(8, n // 3), LLANTA)
    return np.array(V), np.array(F), np.array(M)


# ------------------------------------------------------------------ dentro de Blender
def blender(de, obra):
    import bpy
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    os.makedirs(obra, exist_ok=True)
    for nom, fich in MODELOS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        with open(os.path.join(de, fich), encoding="utf-8") as f:
            j = json.load(f)
        j.pop("animations", None)                                              # con ellas las puertas salen entreabiertas
        for b in j["buffers"]:
            b["uri"] = os.path.relpath(os.path.join(de, b["uri"]), obra).replace("\\", "/")
        quieto = os.path.join(obra, nom + "_quieto.gltf")
        with open(quieto, "w", encoding="utf-8") as f:
            json.dump(j, f)
        bpy.ops.import_scene.gltf(filepath=quieto, merge_vertices=False)
        P, F, C, nv = [], [], [], 0
        for o in bpy.data.objects:
            if o.type != "MESH":
                continue
            ruta, q = [], o
            while q:
                ruta.append(q.name.lower())
                q = q.parent
            if any(x in r for r in ruta for x in FUERA):
                continue
            me = o.data
            me.calc_loop_triangles()
            v = np.empty(len(me.vertices) * 3, "f4")
            me.vertices.foreach_get("co", v)
            W = np.array(o.matrix_world)
            v = v.reshape(-1, 3).astype(float) @ W[:3, :3].T + W[:3, 3]
            t = np.empty(len(me.loop_triangles) * 3, "i4")
            me.loop_triangles.foreach_get("vertices", t)
            t = t.reshape(-1, 3)
            if np.linalg.det(W[:3, :3]) < 0:
                t = t[:, ::-1]
            m = np.empty(len(me.loop_triangles), "i4")
            me.loop_triangles.foreach_get("material_index", m)
            nombres = [q.name if q else "" for q in me.materials] or [""]
            P.append(v)
            F.append(t + nv)
            c = np.array([clase(nombres[min(i, len(nombres) - 1)], o.name, nom) for i in m])
            if nom == "tres" and o.name.lower().startswith(("door_lr", "door_rr")):    # en este modelo la chapa de las puertas de atras lleva el material del plastico negro
                c[m == 0] = CHAPA
            C.append(c)
            nv += len(v)
        P, F, C = np.concatenate(P), np.concatenate(F), np.concatenate(C)
        P = np.stack([-P[:, 1], P[:, 0], P[:, 2]], 1) if np.ptp(P[:, 0]) > np.ptp(P[:, 1]) else P
        # suelda y quita lo que no se ve desde fuera
        me = bpy.data.meshes.new("todo")
        me.from_pydata(P.tolist(), [], F.tolist())
        for i in range(9):
            me.materials.append(bpy.data.materials.new("c%d" % i))
        me.polygons.foreach_set("material_index", C.astype("i4"))
        ob = bpy.data.objects.new("todo", me)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        w = ob.modifiers.new("w", "WELD")
        w.merge_threshold = .0012
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        v = np.empty(len(me.vertices) * 3, "f4")
        me.vertices.foreach_get("co", v)
        v = v.reshape(-1, 3).astype(float)
        me.calc_loop_triangles()
        t = np.empty(len(me.loop_triangles) * 3, "i4")
        me.loop_triangles.foreach_get("vertices", t)
        t = t.reshape(-1, 3)
        c = np.empty(len(me.loop_triangles), "i4")
        me.loop_triangles.foreach_get("material_index", c)
        # ejes: donde los pasos de rueda; largo y centro por la caja
        lo, hi = np.percentile(v, .02, 0), np.percentile(v, 99.98, 0)
        L, An, Al = hi[1] - lo[1], hi[0] - lo[0], hi[2] - lo[2]
        bat, R, via = {"y": (2.891, .352, .818), "tres": (2.875, .334, .790), "cyber": (3.635, .445, .86)}[nom]
        # el voladizo de delante es mas corto que el de atras: con eso se situa el centro entre ejes
        dela = {"y": .885, "tres": .841, "cyber": .93}[nom]
        # el morro mira a +Y si el capo es mas bajo que la cola
        zd, zt = v[v[:, 1] > hi[1] - L * .08][:, 2].max(), v[v[:, 1] < lo[1] + L * .08][:, 2].max()
        if zd > zt:
            v[:, :2] *= -1
            lo, hi = np.percentile(v, .02, 0), np.percentile(v, 99.98, 0)
        v -= [(lo[0] + hi[0]) / 2, hi[1] - dela - bat / 2, 0]
        print("FOTO", nom, "caja %.2f x %.2f x %.2f" % (L, An, Al), "triangulos", len(t), np.bincount(c, minlength=9).tolist(), flush=True)
        bv = BVHTree.FromPolygons([Vector(q) for q in v], t.tolist())
        # visto desde fuera: rayos desde muchas direcciones; lo que ninguno toca, sobra
        rng = np.random.default_rng(3)
        visto = np.zeros(len(t), bool)
        for a in range(40):
            az, el = 2 * math.pi * a / 40 * 7, math.radians((2, 8, 18, 35, 60)[a % 5])
            d = np.array([math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)])
            e = np.array([-math.sin(az), math.cos(az), 0])
            u = np.cross(d, e)
            q = rng.uniform(-3.2, 3.2, (9000, 2))
            for x, y in q:
                h = bv.ray_cast(Vector(np.array([0, 0, .8]) + d * 8 + e * x + u * y * .5), Vector(-d))
                if h[2] is not None:
                    visto[h[2]] = True
        # y sus vecinos, para no dejar agujeros
        for _ in range(2):
            vv = np.zeros(len(v), bool)
            vv[t[visto].ravel()] = True
            visto |= vv[t].all(1) | (vv[t].sum(1) >= 2)
        t, c = t[visto], c[visto]
        print("FOTO   por fuera", len(t), flush=True)
        niveles = []
        for lados, tope in NIVELES:
            me = bpy.data.meshes.new("n")
            tt, cc = t, c
            if tope < 5000:                                                    # de lejos se sueldan las juntas y se van las piezas menudas
                paso = .012 if tope > 1000 else .03
                r_ = np.round(v / paso).astype(np.int64)
                _, prim, a_ = np.unique(r_, axis=0, return_index=True, return_inverse=True)
                tt = prim[a_.ravel()][t]
                k = (tt[:, 0] != tt[:, 1]) & (tt[:, 1] != tt[:, 2]) & (tt[:, 2] != tt[:, 0])
                tt, cc = tt[k], cc[k]
                _, k = np.unique(np.sort(tt, 1), axis=0, return_index=True)
                tt, cc = tt[k], cc[k]
            u, inv = np.unique(tt, return_inverse=True)
            me.from_pydata(v[u].tolist(), [], inv.reshape(-1, 3).tolist())
            for i in range(9):
                me.materials.append(bpy.data.materials["c%d" % i])
            me.polygons.foreach_set("material_index", cc.astype("i4"))
            o = bpy.data.objects.new("n", me)
            bpy.context.scene.collection.objects.link(o)
            if len(tt) > tope:
                m = o.modifiers.new("d", "DECIMATE")
                m.ratio = tope / len(tt)
                m.use_collapse_triangulate = True
            dg = bpy.context.evaluated_depsgraph_get()
            r = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            r.polygons.foreach_set("use_smooth", [True] * len(r.polygons))
            r.set_sharp_from_angle(angle=math.radians(32))
            r.calc_loop_triangles()
            p = np.empty(len(r.vertices) * 3, "f4")
            r.vertices.foreach_get("co", p)
            cn = np.empty(len(r.loops) * 3, "f4")
            r.corner_normals.foreach_get("vector", cn)
            tl, tm, lv = np.empty(len(r.loop_triangles) * 3, "i4"), np.empty(len(r.loop_triangles), "i4"), np.empty(len(r.loops), "i4")
            r.loop_triangles.foreach_get("loops", tl)
            r.loop_triangles.foreach_get("material_index", tm)
            r.loops.foreach_get("vertex_index", lv)
            pos = p.reshape(-1, 3)[lv[tl]]
            nor = cn.reshape(-1, 3)[tl]
            cla = np.repeat(tm, 3)
            for sy in (1, -1):
                for sx in (1, -1):
                    rv, rf, rm = rueda(R, .245 if nom != "cyber" else .285, sx, lados)
                    rv = rv + [sx * via, sy * bat / 2, R]
                    q = rv[rf].reshape(-1, 3)
                    g = np.cross(rv[rf[:, 1]] - rv[rf[:, 0]], rv[rf[:, 2]] - rv[rf[:, 0]])
                    g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
                    pos, nor, cla = np.concatenate([pos, q]), np.concatenate([nor, np.repeat(g, 3, 0)]), np.concatenate([cla, np.repeat(rm, 3)])
            niveles.append((pos, nor, cla))
        # oclusion: media de 40 rayos sobre el hemisferio, con el suelo puesto
        vs = np.concatenate([v, [(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)]])
        n = len(v)
        bv = BVHTree.FromPolygons([Vector(q) for q in vs], np.concatenate([t, [(n, n + 1, n + 2), (n, n + 2, n + 3)]]).tolist())
        k = np.arange(40) + .5
        th, ph = np.arccos(np.sqrt(1 - k / 40)), math.pi * (1 + 5 ** .5) * k
        H = np.stack([np.cos(ph) * np.sin(th), np.sin(ph) * np.sin(th), np.cos(th)], 1)
        sale = {}
        for i, (pos, nor, cla) in enumerate(niveles):
            fila = np.concatenate([np.round(pos, 4), np.round(nor, 2), cla[:, None]], 1)
            u, ix = np.unique(fila, axis=0, return_inverse=True)
            ao = np.empty(len(u))
            for m, q in enumerate(u):
                nn = q[3:6] / max(np.linalg.norm(q[3:6]), 1e-6)
                a = np.cross(nn, (0, 0, 1) if abs(nn[2]) < .9 else (1, 0, 0))
                a /= np.linalg.norm(a)
                b = np.cross(nn, a)
                D = H[:, :1] * a + H[:, 1:2] * b + H[:, 2:] * nn
                o = Vector(q[:3] + nn * .012)
                ao[m] = np.mean([bv.ray_cast(o, Vector(d), 2.2)[0] is None for d in D[:: (1 if i == 0 else 2)]])
            sale.update({"p%d" % i: u[:, :3], "n%d" % i: u[:, 3:6], "c%d" % i: u[:, 6], "a%d" % i: ao, "f%d" % i: ix.reshape(-1, 3)})
        sale["medidas"] = np.array([L, An, Al, bat, dela])
        np.savez(os.path.join(obra, nom + ".npz"), **sale)
        print("FOTO   niveles", [len(sale["f%d" % i]) for i in range(3)], "puntos", [len(sale["p%d" % i]) for i in range(3)], flush=True)


# ------------------------------------------------------------------ fuera: el paquete
def junta(obra, sal):
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
    import pack
    vb, ib, meta, nv, ni = [], [], [], 0, 0
    for nom, _ in MODELOS:
        d = np.load(os.path.join(obra, nom + ".npz"))
        nn = []
        for i in range(3):
            p, n, c, a, f = d["p%d" % i], d["n%d" % i], d["c%d" % i], d["a%d" % i], d["f%d" % i]
            b = np.zeros((len(p), 20), np.uint8)
            b[:, 0:12] = p.astype("<f4").view(np.uint8).reshape(-1, 12)
            b[:, 12:16] = pack.snorm(pack.oct_encode(n), 16).view(np.uint8).reshape(-1, 4)
            b[:, 16] = c.astype(np.uint8)
            b[:, 17] = np.clip(np.round(np.clip(a, 0, 1) ** .8 * 255), 0, 255)
            vb.append(b)
            ib.append((f + nv).astype(np.uint32).ravel())
            nn.append([ni, int(f.size)])
            nv += len(p)
            ni += f.size
        m = d["medidas"]
        meta.append(dict(nombre=nom, largo=float(m[0]), ancho=float(m[1]), alto=float(m[2]), batalla=float(m[3]), delante=float(m[4]), niveles=nn))
    t = pack.write_pack(os.path.join(sal, "aparcados.pack"), dict(modelos=meta), dict(vb=np.concatenate(vb), ib=np.concatenate(ib)))
    print("aparcados.pack %.1f MB" % (t / 1e6), json.dumps(meta))


if __name__ == "__main__":
    if "--" in sys.argv:
        blender(*sys.argv[sys.argv.index("--") + 1:][:2])
    else:
        junta(sys.argv[1], sys.argv[2])
