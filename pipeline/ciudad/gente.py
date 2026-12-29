# -*- coding: utf-8 -*-
"""El publico: personas y movimientos de Microsoft Rocketbox (MIT), puestos al dia para el juego. Lo pinta src/ciudad/gente.ts.

    python -I gente_baja.py OBRA                                                             # 1. lo que se baja, en OBRA/fuente
    blender --background --factory-startup --python gente.py -- personas OBRA [NOMBRE ...]    # 2. un .npz por persona: malla a cuatro niveles, pesos y oclusion
    blender --background --factory-startup --python gente.py -- movimientos OBRA [CLIP ...]   # 3. un .npz por movimiento: giro de cada hueso en el mundo
    python -I gente.py junta OBRA SALIDA                                                     # 4. bucles, laminas y gente.pack

Espacio de cada persona: metros, mira a +Y, Z arriba, X su derecha, pies en z = 0. Los huesos de personas y movimientos llevan los mismos ejes (X a lo largo del hueso): el giro en el mundo se copia y el sitio se rehace con las medidas de cada una.
"""
import json
import math
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
import numpy as np  # noqa: E402

DEDOS = [l + " Finger" + d for l in "LR" for d in ("0", "01", "1", "11", "2", "21", "3", "31", "4", "41")]
CUERPO = ["Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head"] + [l + " " + q for l in "LR" for q in ("Clavicle", "UpperArm", "Forearm", "Hand")] + DEDOS + [l + " " + q for l in "LR" for q in ("Thigh", "Calf", "Foot")]
CARA = ["MJaw", "LMouthCorner", "RMouthCorner", "LEyeBlinkTop", "REyeBlinkTop", "LEye", "REye"]        # se mueven con la cabeza y un poco por su cuenta
HUESOS = CUERPO + CARA
PADRE = {"Spine": "Pelvis", "Spine1": "Spine", "Spine2": "Spine1", "Neck": "Spine2", "Head": "Neck"}
for _l in "LR":
    PADRE.update({_l + " Clavicle": "Spine2", _l + " UpperArm": _l + " Clavicle", _l + " Forearm": _l + " UpperArm", _l + " Hand": _l + " Forearm", _l + " Thigh": "Pelvis", _l + " Calf": _l + " Thigh", _l + " Foot": _l + " Calf"})
    for _d in "01234":
        PADRE.update({_l + " Finger" + _d: _l + " Hand", _l + " Finger" + _d + "1": _l + " Finger" + _d})
for _c in CARA:
    PADRE[_c] = "Head"
# lo demas de la cara va a la cabeza, menos lo que cuelga de la mandibula
JUNTA = {"MBottomLip": "MJaw", "MTongue": "MJaw", "LMouthBottom": "MJaw", "RMouthBottom": "MJaw"}
CLASE = {"body": 0, "head": 1, "opacity": 2}
NIVELES = [None, 3000, 850, 260]                                               # triangulos de cada nivel; el primero es la malla entera
VUELTA = np.diag([-1., -1., 1.])                                               # los .fbx miran a -Y


def carga(ruta):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=ruta, automatic_bone_orientation=False, ignore_leaf_bones=True, use_anim=True)
    return next(o for o in bpy.data.objects if o.type == "ARMATURE")


def ejes(m):
    """Matriz de Blender -> giro sin escala y sitio, mirando a +Y."""
    m = np.array(m)
    r = m[:3, :3] / np.linalg.norm(m[:3, :3], axis=0)
    return VUELTA @ r, VUELTA @ m[:3, 3]


# ------------------------------------------------------------------ dentro de Blender: las personas
def personas(obra, *solo):
    import bpy
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree
    f = os.path.join(obra, "fuente")
    sale = os.path.join(obra, "obra")
    os.makedirs(sale, exist_ok=True)
    todos = sorted(q[:-4] for q in os.listdir(f) if q.endswith(".fbx") and not q.startswith("mov_"))
    k = np.arange(48) + .5
    th, ph = np.arccos(np.sqrt(1 - k / 48)), math.pi * (1 + 5 ** .5) * k
    H = np.stack([np.cos(ph) * np.sin(th), np.sin(ph) * np.sin(th), np.cos(th)], 1)
    for nom in solo or todos:
        a = carga(os.path.join(f, nom + ".fbx"))
        W = a.matrix_world
        R0, P0 = np.zeros((len(HUESOS), 3, 3)), np.zeros((len(HUESOS), 3))
        pre = next(b.name for b in a.data.bones if b.name.endswith(" Pelvis"))[:-6]                # "Bip01 "; los niños, "Bip02 "
        for i, h in enumerate(HUESOS):
            R0[i], P0[i] = ejes(W @ a.data.bones[pre + h].matrix_local)
        o = max((q for q in bpy.data.objects if q.type == "MESH"), key=lambda q: len(q.data.polygons))
        me = o.data
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        o.parent = None
        gr = {g.index: g.name.replace(pre, "") for g in o.vertex_groups}
        a_hueso = {}
        for i, n in gr.items():
            n = JUNTA.get(n, n)
            a_hueso[i] = HUESOS.index(n) if n in HUESOS else HUESOS.index("Head")
        clases = []
        for m in me.materials:
            c = m.name.lower().split(".")[0].rsplit("_", 1)[-1]
            clases.append(CLASE.get(c, 0) if "glasses" not in m.name.lower() else -1)
        if -1 in clases:                                                      # las gafas llevan otra lamina: fuera
            import bmesh
            b = bmesh.new()
            b.from_mesh(me)
            bmesh.ops.delete(b, geom=[f for f in b.faces if clases[f.material_index] < 0], context="FACES")
            b.to_mesh(me)
            b.free()
        Wo = np.array(o.matrix_world)
        # el mundo dentro de la malla, para que aligerar y medir vayan en metros
        v = np.empty(len(me.vertices) * 3, "f4")
        me.vertices.foreach_get("co", v)
        v = (v.reshape(-1, 3).astype(float) @ Wo[:3, :3].T + Wo[:3, 3]) @ VUELTA.T
        cn = np.empty(len(me.loops) * 3, "f4")
        me.corner_normals.foreach_get("vector", cn)
        cn = cn.reshape(-1, 3).astype(float) @ np.linalg.inv(Wo[:3, :3]) @ VUELTA.T
        cn /= np.maximum(np.linalg.norm(cn, axis=1, keepdims=True), 1e-9)
        me.vertices.foreach_set("co", v.astype("f4").ravel())
        o.matrix_world.identity()
        o.matrix_basis.identity()
        me.update()

        def lee(m, normales):
            """Triangulos sueltos: sitio, normal, uv, clase y los cuatro pesos de cada esquina."""
            m.calc_loop_triangles()
            nt = len(m.loop_triangles)
            tl, tm, lv = np.empty(nt * 3, "i4"), np.empty(nt, "i4"), np.empty(len(m.loops), "i4")
            m.loop_triangles.foreach_get("loops", tl)
            m.loop_triangles.foreach_get("material_index", tm)
            m.loops.foreach_get("vertex_index", lv)
            p = np.empty(len(m.vertices) * 3, "f4")
            m.vertices.foreach_get("co", p)
            uv = np.empty(len(m.loops) * 2, "f4")
            m.uv_layers[0].data.foreach_get("uv", uv)
            if normales is None:
                q = np.empty(len(m.loops) * 3, "f4")
                m.corner_normals.foreach_get("vector", q)
                normales = q.reshape(-1, 3)
            pes = np.zeros((len(m.vertices), len(HUESOS)))
            for q in m.vertices:
                for g in q.groups:
                    pes[q.index, a_hueso[g.group]] += g.weight
            ix = np.argsort(-pes, 1)[:, :4]
            w = np.take_along_axis(pes, ix, 1)
            w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
            vi = lv[tl]
            fila = np.concatenate([vi[:, None], np.round(normales[tl], 2), np.round(uv.reshape(-1, 2)[tl], 5), np.array(clases)[np.repeat(tm, 3)][:, None]], 1)
            _, prim, inv = np.unique(fila, axis=0, return_index=True, return_inverse=True)
            vv = vi[prim]
            return dict(p=p.reshape(-1, 3)[vv], n=normales[tl][prim], uv=uv.reshape(-1, 2)[tl][prim], c=np.array(clases)[np.repeat(tm, 3)][prim], h=ix[vv], w=w[vv], f=inv.reshape(-1, 3))
        niv = [lee(me, cn)]
        # la cara y las manos se aligeran menos
        g = o.vertex_groups.new(name="fino")
        cab, man = HUESOS.index("Head"), [HUESOS.index(q) for q in DEDOS]
        for q in me.vertices:
            s = sum(e.weight for e in q.groups if e.group in a_hueso and (a_hueso[e.group] >= len(CUERPO) or a_hueso[e.group] == cab))
            t = sum(e.weight for e in q.groups if e.group in a_hueso and a_hueso[e.group] in man)
            g.add([q.index], min(1., .15 + .55 * s + .25 * t), "REPLACE")
        a_hueso[g.index] = 0
        for i, tope in enumerate(NIVELES[1:]):
            m = o.modifiers.new("d", "DECIMATE")
            m.ratio = tope / len(niv[0]["f"])
            m.use_collapse_triangulate = True
            m.vertex_group, m.vertex_group_factor, m.invert_vertex_group = "fino", (.7, .4, .0)[i], True
            r = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()), preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get())
            o.modifiers.remove(m)
            for q in r.vertices:                                              # el grupo de ayuda no es un hueso
                pass
            r.polygons.foreach_set("use_smooth", [True] * len(r.polygons))
            gi = g.index
            a_hueso[gi] = len(HUESOS) - 1
            # se quita su peso leyendo aparte
            for q in r.vertices:
                for e in q.groups:
                    if e.group == gi:
                        e.weight = 0
            niv.append(lee(r, None))
        # oclusion: media de 48 rayos cortos sobre la malla entera, con el suelo puesto
        z = niv[0]
        fo = z["f"][z["c"][z["f"][:, 0]] != 2]                                 # las laminas de pelo no tapan del todo: fuera
        vs = np.concatenate([z["p"], [(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)]])
        n = len(z["p"])
        bv = BVHTree.FromPolygons([Vector(q) for q in vs], np.concatenate([fo, [(n, n + 1, n + 2), (n, n + 2, n + 3)]]).tolist())
        fila = np.concatenate([np.round(z["p"], 4), np.round(z["n"], 1)], 1)
        u, prim, inv = np.unique(fila, axis=0, return_index=True, return_inverse=True)
        ao = np.empty(len(u))
        for m, j in enumerate(prim):
            nn = z["n"][j]
            t = np.cross(nn, (0, 0, 1) if abs(nn[2]) < .9 else (1, 0, 0))
            t /= np.linalg.norm(t)
            D = H[:, :1] * t + H[:, 1:2] * np.cross(nn, t) + H[:, 2:] * nn
            q = Vector(z["p"][j] + nn * .004)
            s = 0.
            for d in D:
                h = bv.ray_cast(q, Vector(d), .55)
                s += 1. if h[0] is None else min(1., h[3] / .55) ** 1.5
            ao[m] = s / len(D)
        z["a"] = ao[inv.ravel()]
        kd = KDTree(len(z["p"]))
        for j, q in enumerate(z["p"]):
            kd.insert(q, j)
        kd.balance()
        for q in niv[1:]:
            q["a"] = np.array([np.mean([z["a"][e[1]] for e in kd.find_n(Vector(x), 3)]) for x in q["p"]])
        d = {"%s%d" % (kk, i): vv for i, q in enumerate(niv) for kk, vv in q.items()}
        np.savez(os.path.join(sale, nom + ".npz"), R0=R0, P0=P0, **d)
        print("FOTO", nom, "triangulos", [len(q["f"]) for q in niv], "puntos", [len(q["p"]) for q in niv], "clases", np.bincount(z["c"][z["f"][:, 0]], minlength=3).tolist(), "alto %.3f" % z["p"][:, 2].max(), "suelo %.3f" % z["p"][:, 2].min(), "uv", np.round([z["uv"].min(), z["uv"].max()], 3).tolist(), flush=True)


# ------------------------------------------------------------------ dentro de Blender: los movimientos
def movimientos(obra, *solo):
    import bpy
    f = os.path.join(obra, "fuente")
    sale = os.path.join(obra, "obra")
    os.makedirs(sale, exist_ok=True)
    for q in sorted(os.listdir(f)):
        if not q.startswith("mov_") or solo and q[4:-4] not in solo:
            continue
        a = carga(os.path.join(f, q))
        s = bpy.context.scene
        acc = next(x for x in bpy.data.actions if x.name.startswith("Bip01|"))
        lo, hi = (int(round(x)) for x in acc.frame_range)
        W, pb = a.matrix_world.copy(), [a.pose.bones["Bip01 " + h] for h in CUERPO]
        R, P = [], []
        for t in range(lo, hi + 1, 1 if "_walk_" in q else 2):                  # 15 posturas por segundo; andando, 30
            s.frame_set(t)
            e = [ejes(W @ b.matrix) for b in pb]
            R.append([x[0] for x in e])
            P.append([x[1] for x in e])
        np.savez_compressed(os.path.join(sale, q[:-4] + ".npz"), R=np.array(R, "f4"), P=np.array(P, "f4"))
        print("FOTO", q, len(R), "posturas, %.1f s" % (len(R) / 15), flush=True)


# ------------------------------------------------------------------ fuera de Blender: poner a una persona en una postura
I = {h: i for i, h in enumerate(HUESOS)}


def lee_persona(obra, nom):
    d = np.load(os.path.join(obra, "obra", nom + ".npz"))
    q = {k: d[k] for k in d.files}
    R0, P0 = q["R0"], q["P0"]
    q["off"] = np.array([np.zeros(3) if h not in PADRE else R0[I[PADRE[h]]].T @ (P0[I[h]] - P0[I[PADRE[h]]]) for h in HUESOS])
    q["cara"] = np.array([R0[I["Head"]].T @ R0[I[h]] for h in CARA])           # giro de cada hueso de la cara respecto a la cabeza
    return q


def coloca(per, R, pelvis):
    """R = giros en el mundo de los huesos del cuerpo (n, 3, 3); devuelve giros y sitios de todos los huesos."""
    R = np.concatenate([R, np.einsum("ij,kjl->kil", R[I["Head"]], per["cara"])])
    X = np.zeros((len(HUESOS), 3))
    X[0] = pelvis
    for i, h in enumerate(HUESOS[1:], 1):
        p = I[PADRE[h]]
        X[i] = X[p] + R[p] @ per["off"][i]
    return R, X


def piel(per, nivel, R, X, cuales=None):
    """Puntos y normales de un nivel con el esqueleto en R, X."""
    p, n, h, w = (per["%s%d" % (k, nivel)] for k in "pnhw")
    if cuales is not None:
        p, n, h, w = p[cuales], n[cuales], h[cuales], w[cuales]
    M = np.einsum("bij,bkj->bik", R, per["R0"])
    T = X - np.einsum("bij,bj->bi", M, per["P0"])
    q = np.einsum("vk,vkij,vj->vi", w, M[h], p) + np.einsum("vk,vki->vi", w, T[h])
    m = np.einsum("vk,vkij,vj->vi", w, M[h], n)
    return q, m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)


# ------------------------------------------------------------------ que color se puede cambiar
GRUPO = [0 if h in ("Pelvis", "Spine", "Spine1", "Spine2", "Neck") or "Clavicle" in h or "UpperArm" in h else 1 if "Forearm" in h else 2 if "Hand" in h or "Finger" in h else 3 if "Thigh" in h else 4 if "Calf" in h else 5 if "Foot" in h else 0 for h in HUESOS]
# donde se le ve la piel fuera de la cara y las manos: piernas, escote, brazos
PIEL = {"Female_Adult_02": "p", "Female_Adult_11": "pe", "Female_Adult_15": "pe", "Female_Adult_04": "e", "Female_Adult_07": "e", "Female_Adult_09": "e", "Male_Adult_06": "b", "Male_Adult_08": "b"}
ARRIBA, ABAJO, CALZADO, MANO, CABEZA, PELO = range(6)
SIN_PELO = ("Female_Adult_06", "Male_Adult_03", "Male_Adult_12", "Male_Adult_13", "Male_Adult_14", "Male_Adult_17", "Male_Adult_18")   # calvos, gorro, capucha o pelo que no se tine


def lineal(a):
    c = np.asarray(a, float) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def lab(rgb):
    x = lineal(rgb) @ np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]]).T / [.9505, 1, 1.089]
    f = np.where(x > .008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def islas(per, nivel):
    """A que trozo suelto de la textura pertenece cada punto."""
    uv, c, f = (per[k + str(nivel)] for k in ("uv", "c", "f"))
    _, u = np.unique(np.concatenate([np.round(uv, 4), c[:, None]], 1), axis=0, return_inverse=True)
    u = u.ravel()
    p = list(range(u.max() + 1))

    def raiz(x):
        while p[x] != x:
            p[x] = p[p[x]]
            x = p[x]
        return x
    for a, b, d in u[f].tolist():
        a, b, d = raiz(a), raiz(b), raiz(d)
        p[a] = p[b] = p[d] = min(a, b, d)
    return np.array([raiz(i) for i in range(len(p))])[u]


def zonas(per, nivel, nom):
    """De que parte es cada punto: por isla de la textura, segun los huesos que mas la mueven."""
    c, h, w = (per[k + str(nivel)] for k in ("c", "h", "w"))
    n, g, isla = len(c), np.array(GRUPO), islas(per, nivel)
    tot = np.zeros((n, 6))
    for k in range(4):
        np.add.at(tot, (isla, g[h[:, k]]), w[:, k])
    t = tot[isla]
    s = t.sum(1)
    z = np.where(t[:, 5] > .5 * s, CALZADO, np.where(t[:, 2] > .6 * s, MANO, np.where(t[:, 3] + t[:, 4] > t[:, 0] + t[:, 1], ABAJO, ARRIBA)))
    if nom == "Female_Adult_06":                                              # tunica y pantalon del mismo pano
        z = np.where(z == ABAJO, ARRIBA, z)
    return np.where(c == 1, CABEZA, np.where(c == 2, PELO, z))


def extiende(m, falta):
    """Lo que falta coge el valor de lo mas cercano: sin esto se ven costuras."""
    from scipy.ndimage import distance_transform_edt
    ix = distance_transform_edt(falta, return_distances=False, return_indices=True)
    return m[tuple(ix)]


def tono_piel(a, m):
    """Las pieles de Rocketbox son mas naranjas que una de verdad, y con farolas calidas se nota. Cuanto hay que multiplicar cada color para quedar cerca de las dos pieles de la carta de Macbeth.
    a = la cabeza, m = cuanto es pelo."""
    N = a.shape[0]
    c = np.median(lineal(a[int(.36 * N):int(.47 * N), int(.44 * N):int(.56 * N)]).reshape(-1, 3), 0)
    L = c @ [.2126, .7152, .0722]
    t = np.clip((L - .10) / .25, 0, 1)
    r, b = 1.69 + (1.54 - 1.69) * t, .57 + (.64 - .57) * t
    q = np.array([r, (1 - .2126 * r - .0722 * b) / .7152, b])
    return (q / (c / L)) ** .85 * max(1., (.078 / L) ** .9)                    # y a pleno sol, una piel muy oscura sin cara no se entiende


def multiplica(a, k, m):
    """Colores sRGB de 8 bits por k (tres numeros, en luz) donde diga m."""
    c = lineal(a) * (1 + (np.asarray(k) - 1) * m[..., None])
    return np.clip(np.round(np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - .055) * 255), 0, 255).astype(np.uint8)


def mascara_cuerpo(ruta, nom, per):
    from PIL import Image, ImageDraw, ImageFilter
    N = 1024
    a = np.asarray(Image.open(ruta).convert("RGB"))
    L = lab(a)
    uv, c, f, p = per["uv0"], per["c0"], per["f0"], per["p0"]
    z, g, hm = zonas(per, 0, nom), np.array(GRUPO), per["h0"][:, 0]
    im = [Image.new("L", (N, N), 255), Image.new("L", (N, N), 255), Image.new("L", (N, N), 0), Image.new("L", (N, N), 0)]
    brazo = np.array(["UpperArm" in h or "Forearm" in h for h in HUESOS])
    d = [ImageDraw.Draw(q) for q in im]
    for t in f[c[f[:, 0]] == 0]:
        q = [(float(uv[i, 0] * N), float((1 - uv[i, 1]) * N)) for i in t]
        m = p[t].mean(0)
        for e, v in zip(d, (z[t[0]], np.bincount(g[hm[t]], minlength=6).argmax(), abs(m[0]) < .13 and m[2] > 1.12 and m[1] > -.02, brazo[hm[t]].sum() > 1)):
            e.polygon(q, fill=int(v), outline=int(v))
    zi, gi, ei, bi = (np.asarray(q) for q in im)
    ref = np.median(L[zi == MANO], 0)
    parece, cfg = np.linalg.norm((L - ref) * [.55, 1, 1], axis=2) < 17, PIEL.get(nom, "")
    piel_ = (zi == CALZADO) | (zi == MANO)
    if "p" in cfg:
        piel_ |= parece & ((gi == 3) | (gi == 4))
    if "b" in cfg:
        piel_ |= parece & (gi == 1)
    if "e" in cfg:
        piel_ |= parece & (ei == 1)
    if "a" in cfg:
        piel_ |= parece & (bi == 1)
    if nom == "Male_Child_02":                                               # su pantalon corto es del color de su piel: se separa por el sitio que ocupa
        piel_[(np.arange(N) < .236 * N)[:, None] & (zi == ABAJO)] = False
    m, medias, lin, r = np.zeros((N, N)), [[0, 0, 0], [0, 0, 0]], lineal(a), np.random.default_rng(1)
    for zona in (ARRIBA, ABAJO):                                              # de cada prenda se tine su color principal: los adornos y la camiseta de debajo se quedan
        s = (zi == zona) & ~piel_
        X = L[s] * [.45, 1, 1]
        if len(X) < 500:
            continue
        Y = X[r.integers(0, len(X), 12000)]
        K = [Y[0]]
        for _ in range(3):
            q = np.min([((Y - k) ** 2).sum(1) for k in K], 0)
            K.append(Y[r.choice(len(Y), p=q / q.sum())])
        K = np.array(K)
        for _ in range(14):
            q = ((Y[:, None] - K) ** 2).sum(2).argmin(1)
            K = np.array([Y[q == k].mean(0) if (q == k).any() else K[k] for k in range(4)])
        ig = np.linalg.norm(K - K[np.bincount(q, minlength=4).argmax()], axis=1) < 15
        mm = np.zeros((N, N), bool)
        mm[s] = ig[((X[:, None] - K) ** 2).sum(2).argmin(1)]
        m += mm
        medias[zona] = lin[mm].mean(0).round(4).tolist()
    m = extiende((m * 255).astype(np.uint8), zi == 255)
    m = np.asarray(Image.fromarray(m).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1))) / 255.
    return a, m, medias, extiende((piel_ & (zi != CALZADO)).astype(np.uint8), zi == 255).astype(float)


def entera(m, x, y):
    """La mancha del pelo sin agujeros (las mechas claras de una rubia se parecen a la piel) y sin islas sueltas (la sombra de la barbilla, los agujeros de la nariz, un collar)."""
    from scipy import ndimage as nd
    N = m.shape[0]
    k = max(1, N // 170)
    ojos = (np.abs(np.abs(x - .5) - .065) < .048) & (np.abs(y - .283) < .026)  # en todas las caras caen en el mismo sitio
    cara = (np.abs(x - .5) < .155) & (y > .225) & (y < .50)                    # aqui no se tapan agujeros: el flequillo se juntaria con las cejas
    q = (m > .4) & ~ojos
    c = nd.binary_closing(np.pad(q, 8 * k, mode="edge"), iterations=5 * k)[8 * k:-8 * k, 8 * k:-8 * k]
    q = np.where(cara, q, c)
    q = nd.binary_opening(np.pad(q, 8 * k, mode="edge"), iterations=2 * k)[8 * k:-8 * k, 8 * k:-8 * k]
    v, _ = nd.label(q)
    s = np.unique(v[((y < .10) | ((y > .15) & (y < .42) & ((x < .05) | (x > .95))) | ((y > .66) & (x > .40))) & q])
    q = np.isin(v, s[s > 0])
    d = nd.gaussian_filter(q.astype(float), k)
    return np.maximum(m * nd.binary_dilation(q, iterations=2 * k), d) * ~ojos


def mascara_cabeza(f, nom):
    """Pelo de la cabeza (o el panuelo): lo que se parece mas a sus mechones que a su cara."""
    from PIL import Image, ImageFilter
    a = np.asarray(Image.open(f + "_head.png").convert("RGB"))
    N = a.shape[0]
    m, media = np.zeros((N, N)), [0, 0, 0]
    y, x = np.mgrid[0:N, 0:N] / N
    ojo = ((x < .118) & (y > .60)) | ((x < .19) & (y > .765)) | ((x < .345) & (y > .86))           # la boca por dentro y el globo del ojo. El mono y el panuelo llegan hasta su borde
    L = lab(a)
    if nom == "Female_Adult_06":
        m = ((L[..., 0] > 50) & (np.hypot(L[..., 1], L[..., 2]) < 16) & ~ojo).astype(float)
    elif nom not in SIN_PELO and os.path.exists(f + "_opacity.png"):
        o = np.asarray(Image.open(f + "_opacity.png"))
        pelo = np.median(lab(o[..., :3][o[..., 3] > 200]), 0)
        cara = np.median(L[int(.36 * N):int(.47 * N), int(.44 * N):int(.56 * N)].reshape(-1, 3), 0)
        dp, dc = np.linalg.norm((L - pelo) * [.8, 1, 1], axis=2), np.linalg.norm((L - cara) * [.8, 1, 1], axis=2)
        t = np.clip((dc / (dp + dc + 1e-6) - .46) / .16, 0, 1)
        boca = (np.abs(x - .5) < .07) & (np.abs(y - .405) < .03)
        m = t * t * (3 - 2 * t) * ~ojo * ~boca
        m = entera(m, x, y) * ~ojo * ~boca
    if m.max() > 0:
        media = lineal(a)[m > .8].mean(0).round(4).tolist()
        m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1))) / 255.
    return a, m, media


def sin_marcas(nom, a):
    """Dos prendas de Rocketbox llevan un logotipo inventado: fuera. a = lamina del cuerpo, 1024."""
    if nom == "Male_Adult_17":                                                # letras claras sobre la franja negra
        q = a[508:530, 534:574]
        q[(q[..., 0] > 26)] = (20, 20, 21)
    if nom == "Male_Adult_06":                                                # un triangulo bordado en el bajo
        q = a[828:848, 611:632]
        k = q[..., 1] > 55
        q[k] = np.median(q[~k], 0)
    return a


def laminas(f, nom, per):
    """Una lamina de 1024 x 1536: el cuerpo arriba, la cabeza abajo a la izquierda y los mechones abajo a la derecha. Y otra de relieve, a la mitad."""
    from PIL import Image
    import io
    b = os.path.join(f, nom)
    A = np.zeros((1536, 1024, 4), np.uint8)
    B = np.full((768, 512, 3), (128, 128, 255), np.uint8)
    a, m, medias, pi = mascara_cuerpo(b + "_body.png", nom, per)
    ca, mc, pelo = mascara_cabeza(b, nom)
    a = sin_marcas(nom, a.copy())
    k = tono_piel(ca, mc)
    A[:1024, :, :3], A[:1024, :, 3] = multiplica(a, k, pi), np.round(64 + 191 * m)                 # nunca cero: el alfa solo dice que se tine
    y, x = np.mgrid[0:512, 0:512] / 512
    A[1024:, :512, :3], A[1024:, :512, 3] = multiplica(ca, k, (1 - mc) * ~((x < .36) & (y > .60))), np.round(64 + 191 * mc)
    if os.path.exists(b + "_opacity.png"):
        o = np.asarray(Image.open(b + "_opacity.png").convert("RGBA"))
        A[1024:, 512:, :3], A[1024:, 512:, 3] = extiende(o[..., :3], o[..., 3] < 100), o[..., 3]
    for k, (y, x, n) in {"body": (0, 0, 512), "head": (512, 0, 256)}.items():
        if os.path.exists("%s_%s_normal.png" % (b, k)):
            B[y:y + n, x:x + n] = np.asarray(Image.open("%s_%s_normal.png" % (b, k)).convert("RGB"))
    sale = []
    for q, calidad in ((Image.fromarray(A, "RGBA"), 84), (Image.fromarray(B, "RGB"), 86)):
        t = io.BytesIO()
        q.save(t, "WEBP", quality=calidad, method=5, exact=True, alpha_quality=90)
        sale.append(np.frombuffer(t.getvalue(), np.uint8))
    return sale, dict(arriba=medias[0], abajo=medias[1], pelo=pelo)


# ------------------------------------------------------------------ los movimientos, en bucle
# nombre: movimiento de Rocketbox, desde y hasta que postura se busca (15 por segundo), cuantas posturas dura, cuanto pesa que este animado
MOVIMIENTOS = {
    "quieto": {g: ("idle_neutral_03", 0, 999, 80, 120, 0) for g in "fm"},
    "mira": {g: ("idle_look_around_01", 0, 999, 60, 69, 0) for g in "fm"},
    "espera": {"f": ("idle_waiting_01", 0, 999, 95, 140, .3), "m": ("idle_waiting_01", 0, 999, 95, 140, .3)},
    "charla": {g: ("gestic_talk_neutral_01", 0, 999, 90, 130, .3) for g in "fm"},
    "escucha": {g: ("gestic_listen_excited_01", 0, 999, 90, 130, .3) for g in "fm"},
    "movil": {g: ("cell_phone_textmessage", 40, 270, 80, 120, 0) for g in "fm"},
    "foto_baja": {"f": ("take_picture", 84, 112, 14, 26, 0), "m": ("take_picture", 78, 108, 14, 28, 0)},
    "foto": {"f": ("take_picture", 34, 82, 24, 46, 0), "m": ("take_picture", 28, 58, 18, 30, 0)},
    "paraguas_a": {g: ("umbrella_idle_01", 0, 999, 90, 125, 0) for g in "fm"},
    "paraguas_b": {g: ("umbrella_idle_02", 0, 999, 90, 125, 0) for g in "fm"},
    "bandera": {g: ("=umbrella_idle_01", 0, 999, 90, 125, 0) for g in "fm"},   # el signo = es en espejo
    # andar: el movimiento entero es un ciclo (dos pasos), a 30 posturas por segundo
    # (elegidos midiendo cuanto resbala el pie plano: de 0,5 a 2,5 cm)
    "anda_a": {"f": ("walk_neutral_01", 0, 0, 0, 0, 0), "m": ("walk_cool_01", 0, 0, 0, 0, 0)},
    "anda_b": {"f": ("walk_neutral_02", 0, 0, 0, 0, 0), "m": ("walk_neutral_01", 0, 0, 0, 0, 0)},
    "anda_c": {"f": ("walk_cool_01", 0, 0, 0, 0, 0), "m": ("walk_neutral_02", 0, 0, 0, 0, 0)},
    "anda_d": {"f": ("walk_neutral", 0, 0, 0, 0, 0), "m": ("walk_cool_01", 0, 0, 0, 0, 0)},
    # sentados: el asiento de Rocketbox esta a 0,455 m, como las sillas de las terrazas
    "silla_a": {g: ("sit_chair_idle_neutral_01", 0, 999, 80, 120, 0) for g in "fm"},
    "silla_b": {"f": ("sit_chair_idle_relaxed_01", 0, 999, 80, 120, 0), "m": ("sit_chair_idle_neutral_02", 0, 999, 80, 120, 0)},
    "silla_c": {g: ("sit_chair_idle_look_around", 0, 999, 45, 90, 0) for g in "fm"},
    "mesa_a": {g: ("sit_table_idle_neutral_01", 0, 999, 80, 120, 0) for g in "fm"},
    "mesa_b": {g: ("sit_table_idle_relaxed_01", 0, 999, 80, 120, 0) for g in "fm"},
    "mesa_c": {"f": ("sit_table_idle_look_around", 0, 999, 45, 60, 0), "m": ("sit_table_gestic_thoughtful", 0, 999, 80, 120, 0)},
    "anima_a": {"f": ("cheer_01", 10, 150, 70, 115, 1), "m": ("cheer_01", 90, 330, 75, 125, 1)},
    "anima_b": {g: ("cheer_03", 0, 999, 40, 62, 1) for g in "fm"},
    "anima_c": {g: ("cheer_05", 0, 999, 60, 96, 1) for g in "fm"},
    "anima_d": {"f": ("cheer_02", 10, 270, 75, 125, 1), "m": ("cheer_04", 0, 999, 60, 96, 1)},
    "aplaude_a": {"f": ("claphands_01", 20, 220, 75, 110, 0), "m": ("claphands_01", 9, 82, 45, 66, 0)},
    "aplaude_b": {"f": ("claphands_02", 14, 290, 75, 110, 0), "m": ("claphands_02", 12, 196, 75, 110, 0)},
    "saluda_a": {"f": ("wave_01", 0, 70, 38, 60, 1), "m": ("wave_01", 0, 999, 30, 42, 1)},
    "saluda_b": {"f": ("wave_02", 4, 100, 45, 80, 1), "m": ("wave_02", 0, 999, 50, 88, 1)},
}


def cuat(R):
    """Matrices de giro -> cuaterniones x, y, z, w."""
    R = np.asarray(R, float)
    m = R.reshape(-1, 3, 3)
    q = np.empty((len(m), 4))
    t = np.stack([m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], m[:, 1, 1] - m[:, 0, 0] - m[:, 2, 2], m[:, 2, 2] - m[:, 0, 0] - m[:, 1, 1], m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]], 1)
    k = t.argmax(1)
    v = np.sqrt(np.maximum(t[np.arange(len(m)), k] + 1, 1e-12)) * .5
    e = .25 / v
    a = {0: (v, (m[:, 1, 0] + m[:, 0, 1]) * e, (m[:, 0, 2] + m[:, 2, 0]) * e, (m[:, 2, 1] - m[:, 1, 2]) * e), 1: ((m[:, 1, 0] + m[:, 0, 1]) * e, v, (m[:, 2, 1] + m[:, 1, 2]) * e, (m[:, 0, 2] - m[:, 2, 0]) * e),
         2: ((m[:, 0, 2] + m[:, 2, 0]) * e, (m[:, 2, 1] + m[:, 1, 2]) * e, v, (m[:, 1, 0] - m[:, 0, 1]) * e), 3: ((m[:, 2, 1] - m[:, 1, 2]) * e, (m[:, 0, 2] - m[:, 2, 0]) * e, (m[:, 1, 0] - m[:, 0, 1]) * e, v)}
    for j in range(4):
        s = k == j
        q[s] = np.stack(a[j], 1)[s]
    return (q / np.linalg.norm(q, axis=1, keepdims=True)).reshape(*R.shape[:-2], 4)


def matriz(q):
    x, y, z, w = np.moveaxis(np.asarray(q, float), -1, 0)
    return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(*x.shape, 3, 3)


def bucle(obra, g, nombre):
    """Un trozo que cierra: los dos fotogramas que mas se parecen, y el final fundido con lo que venia antes del principio (o el principio con lo que seguia al final)."""
    clip, a0, b0, corto, largo, vida = MOVIMIENTOS[nombre][g]
    d = np.load(os.path.join(obra, "obra", "mov_%s_%s.npz" % (g, clip.lstrip("="))))
    P, R = d["P"].astype(float), d["R"].astype(float)
    if clip[0] == "=":                                                        # izquierda por derecha: los ejes de un lado son los del otro con la Z cambiada (medido: 0,0 grados)
        otro = [CUERPO.index({"L": "R", "R": "L"}[h[0]] + h[1:]) if h[1] == " " else k for k, h in enumerate(CUERPO)]
        P, R = P[:, otro] * [-1, 1, 1], np.diag([-1., 1, 1]) @ R[:, otro] @ np.diag([1., 1, -1])
    Q = cuat(R)
    N = len(P)
    if nombre.startswith("anda"):                                             # la ultima postura es la primera; el avance lo pone `avance`
        q, p = Q[:-1].copy(), P[:-1, 0].copy()
        for t in range(1, N - 1):
            s = np.sign((q[t] * q[t - 1]).sum(-1, keepdims=True))
            q[t] *= np.where(s == 0, 1, s)
        p[:, :2] = 0
        print("  %s %-10s de %-26s %d posturas de ciclo" % (g, nombre, clip, N - 1))
        return q, p
    b0 = min(b0, N - 1)
    w = np.array([.15 if h in DEDOS else 2. if h in ("Head", "L Hand", "R Hand", "L Foot", "R Foot") else 1. for h in CUERPO])
    w = np.sqrt(w / w.sum())[:, None]
    V = np.gradient(P, axis=0)
    A = np.concatenate([(P * w).reshape(N, -1), (V * w * 3).reshape(N, -1)], 1)
    man = P[:, [CUERPO.index("L Hand"), CUERPO.index("R Hand")]]
    alto = man[..., 2].max(1)
    mejor = None
    for L in range(corto, min(largo, b0 - a0) + 1):
        for a in range(a0, b0 - L + 1):
            c = np.linalg.norm(A[a] - A[a + L]) - vida * .35 * (alto[a:a + L].mean() - .9) - .0002 * L
            if mejor is None or c < mejor[0]:
                mejor = (c, a, L, float(np.linalg.norm(A[a] - A[a + L])))
    _, a, L, cierre = mejor
    n = min(11, L // 3)
    antes, despues = a >= n, a + L + n <= N
    ix = np.arange(a, a + L)
    p, q = P[ix, 0].copy(), Q[ix].copy()
    if antes or despues:
        k = np.arange(n)
        u = (k + 1) / (n + 1)
        u = u * u * (3 - 2 * u)
        if antes:
            de, a_, uu = L - n + k, a - n + k, u
        else:
            de, a_, uu = k, a + L + k, 1 - u
        s = np.sign((q[de] * Q[a_]).sum(-1, keepdims=True))
        q[de] += (Q[a_] * s - q[de]) * uu[:, None, None]
        p[de] += (P[a_, 0] - p[de]) * uu[:, None]
    else:                                                                     # el trozo es el movimiento entero: el final se acerca a la primera postura
        k = np.arange(n)
        u = (k + 1) / (n + 1)
        u = u * u * (3 - 2 * u)
        de = L - n + k
        s = np.sign((q[de] * q[:1]).sum(-1, keepdims=True))
        q[de] += (q[:1] * s - q[de]) * u[:, None, None]
        p[de] += (p[:1] - p[de]) * u[:, None]
    q /= np.linalg.norm(q, axis=-1, keepdims=True)
    for t in range(1, L):                                                     # signo seguido
        s = np.sign((q[t] * q[t - 1]).sum(-1, keepdims=True))
        q[t] *= np.where(s == 0, 1, s)
    pies = P[ix][:, [CUERPO.index("L Foot"), CUERPO.index("R Foot")], :2].mean((0, 1))
    p[:, :2] -= p[:, :2].mean(0) if nombre[:5] in ("silla", "mesa_") else pies                      # cada uno en su sitio; sentado, la cadera en el centro del asiento
    print("  %s %-10s de %-26s %3d + %3d (%.1f s), cierre %.3f, mano %.2f%s" % (g, nombre, clip, a, L, L / 15, cierre, alto[ix].mean(), "" if antes or despues else "  (entero)"))
    return q, p


def avance(per, R, p):
    """Lo que anda una persona en un ciclo sin que le patinen los pies: en cada postura, lo que retrocede el punto del zapato que pisa. Devuelve metros por ciclo y el vaiven de la cadera respecto a ir siempre igual (n, 2)."""
    cu = np.nonzero(np.isin(per["h1"][:, 0], [I["L Foot"], I["R Foot"]]) & (per["w1"][:, 0] > .5))[0]
    z = []
    for t in range(len(R)):
        r, x = coloca(per, R[t], p[t])
        z.append(piel(per, 1, r, x, cu)[0])
    z = np.array(z + z[:1])                                                   # posturas, puntos, 3
    n = len(R)
    c = np.zeros((n + 1, 2))
    for t in range(n):
        a = z[t, :, 2] + z[t + 1, :, 2]
        w = np.exp(-(a - a.min()) / .012)                                     # los puntos mas bajos, y no uno solo
        c[t + 1] = c[t] - (w[:, None] * (z[t + 1] - z[t])[:, :2]).sum(0) / w.sum()
    v = c[:-1] - np.arange(n)[:, None] / n * c[-1]
    f = np.fft.rfft(v, axis=0)
    f[5:] = 0
    v = np.fft.irfft(f, n, axis=0)
    return float(c[-1, 1]), v - v.mean(0), z


# ------------------------------------------------------------------ cosas en la mano: paraguas, movil, banderin
TELA, METAL, NEGRO, PANTALLA, BANDERA, DESTELLO = 3, 4, 5, 6, 7, 8             # clases que siguen a cuerpo, cabeza y mechones
COSA = len(HUESOS)                                                             # el hueso 47 es lo que lleva en la mano


class Malla:
    def __init__(self):
        self.p, self.n, self.uv, self.c, self.e, self.f = [], [], [], [], [], []

    def pon(self, p, n, uv, c, e, f):
        o = len(self.p)
        self.p += [tuple(q) for q in p]
        self.n += [tuple(q) for q in n]
        self.uv += [tuple(q) for q in uv]
        self.c += [c] * len(p)
        self.e += list(e) if hasattr(e, "__len__") else [e] * len(p)
        self.f += [tuple(o + i for i in t) for t in f]

    def tubo(self, eje, r, lados, c, e, tapa=True):
        """Tubo por una lista de puntos; r = radio de cada uno."""
        eje = np.asarray(eje, float)
        d = np.gradient(eje, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        u = np.cross(d[0], (0, 1, 0) if abs(d[0][1]) < .9 else (1, 0, 0))
        P, N = [], []
        for i, q in enumerate(eje):
            u = u - d[i] * (u @ d[i])
            u /= np.linalg.norm(u)
            v = np.cross(d[i], u)
            for k in range(lados):
                t = 2 * math.pi * k / lados
                m = u * math.cos(t) + v * math.sin(t)
                P.append(q + m * r[i])
                N.append(m)
        F = []
        for i in range(len(eje) - 1):
            for k in range(lados):
                a, b = i * lados + k, i * lados + (k + 1) % lados
                F += [(a, b, b + lados), (a, b + lados, a + lados)]
        ee = np.repeat(e, lados) if hasattr(e, "__len__") else e
        self.pon(P, N, [(0, 0)] * len(P), c, ee, F)
        if tapa:
            for i, s in ((0, -1), (len(eje) - 1, 1)):
                q = [P[i * lados + k] for k in range(lados)]
                self.pon(q, [d[i] * s] * lados, [(0, 0)] * lados, c, (e[i] if hasattr(e, "__len__") else e), [(0, k, k + 1) for k in range(1, lados - 1)])


def paraguas(nivel):
    """Mango en el origen, varilla hacia +Z. e = 1: lo que sube si a alguien le toca el paraguas mas alto."""
    M = Malla()
    R, H, alto, a = .53, .175, .74, math.radians(58)                          # radio, hondo de la copa, del puno al borde
    nu, nv = ((5, 7), (2, 3), (1, 2))[nivel]
    perfil = lambda s: (R * math.sin(a * s) / math.sin(a), alto + H * (math.cos(a * s) - math.cos(a)) / (1 - math.cos(a)))  # noqa: E731

    def punto(k, u, s):
        """panel k, u = 0..1 de una varilla a la otra, s = 0..1 del pico al borde"""
        r, z = perfil(s)
        t0, t1 = 2 * math.pi * k / 8, 2 * math.pi * (k + 1) / 8
        q = (1 - u) * np.array([math.cos(t0), math.sin(t0)]) + u * np.array([math.cos(t1), math.sin(t1)])
        x = 4 * u * (1 - u)
        return np.array([*(q * r * (1 - .045 * x * s ** 3)), z + .010 * x * s * (1 - s * .6)])          # el borde entra un poco y la tela se abomba
    for k in range(8):
        P, N, U, F = [], [], [], []
        for j in range(nv + 1):
            for i in range(nu + 1):
                u, s = i / nu, j / nv
                p = punto(k, u, s)
                du = punto(k, min(u + .02, 1), max(s, .02)) - punto(k, max(u - .02, 0), max(s, .02))
                ds = punto(k, u, min(s + .02, 1)) - punto(k, u, max(s - .02, 0))
                n = np.cross(ds, du)
                n = n if n[2] > 0 else -n
                P.append(p)
                N.append(n / np.linalg.norm(n))
                U.append(((k + u) / 8, s))
        for j in range(nv):
            for i in range(nu):
                o = j * (nu + 1) + i
                F += [(o, o + nu + 1, o + nu + 2), (o, o + nu + 2, o + 1)] if j else [(o, o + nu + 1, o + nu + 2)]
        M.pon(P, N, U, TELA, 1, F)
    if nivel == 2:
        M.tubo([(0, 0, -.06), (0, 0, alto + H)], (.007, .007), 3, METAL, (0, 1), False)
        return M
    M.tubo([(0, 0, .055), (0, 0, alto + H - .002), (0, 0, alto + H + .004), (0, 0, alto + H + .055)], (.0052, .0052, .0045, .0025), 8 if nivel == 0 else 4, METAL, (0, 1, 1, 1))
    curva = [(0, 0, .06), (0, 0, -.03), (0, 0, -.085)] + [(.034 * (1 - math.cos(t)), 0, -.085 - .034 * math.sin(t)) for t in np.linspace(.4, math.pi, 6 if nivel == 0 else 3)]
    M.tubo(curva, [.0125] * (len(curva) - 1) + [.0105], 8 if nivel == 0 else 4, NEGRO, 0)
    if nivel == 0:
        corre = alto - .10                                                    # la corredera y las ocho varillas con su tirante
        M.tubo([(0, 0, corre - .03), (0, 0, corre + .012)], (.011, .011), 8, NEGRO, 1)
        for k in range(8):
            t = 2 * math.pi * k / 8
            q = [np.array([math.cos(t) * perfil(s)[0], math.sin(t) * perfil(s)[0], perfil(s)[1] - .005]) for s in np.linspace(.03, 1.02, 7)]
            M.tubo(q, [.0017] * 7, 3, METAL, 1, False)
            M.tubo([(math.cos(t) * .010, math.sin(t) * .010, corre), q[3]], (.0016, .0016), 3, METAL, 1, False)
    return M


def movil():
    """De pie en el plano XZ: X a lo ancho, Z a lo alto, la pantalla mira a +Y."""
    M = Malla()
    x, y, z, b = .0365, .0040, .0765, .009
    borde = [(sx * (x - b) + b * math.cos(t), sz * (z - b) + b * math.sin(t)) for (sx, sz, t0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for t in np.radians([t0 + 5, t0 + 45, t0 + 85])]
    n = len(borde)
    P = [(q[0], s * y, q[1]) for s in (1, -1) for q in borde]
    m = [np.array([q[0] / x, 0, q[1] / z]) for q in borde]
    M.pon(P, [q / np.linalg.norm(q) for q in m] * 2, [(0, 0)] * len(P), NEGRO, 0, [t for k in range(n) for t in ((k, (k + 1) % n, n + (k + 1) % n), (k, n + (k + 1) % n, n + k))])
    for s in (1, -1):
        M.pon([(q[0], s * y, q[1]) for q in borde], [(0, s, 0)] * n, [(0, 0)] * n, NEGRO, 0, [(0, k, k + 1) for k in range(1, n - 1)])
    q = [(-.034, y + .0004, -.073), (.034, y + .0004, -.073), (.034, y + .0004, .073), (-.034, y + .0004, .073)]
    M.pon(q, [(0, 1, 0)] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], PANTALLA, 0, [(0, 1, 2), (0, 2, 3)])
    q = [(-.030, -y - .0016, .045), (-.008, -y - .0016, .045), (-.008, -y - .0016, .070), (-.030, -y - .0016, .070)]
    M.pon(q, [(0, -1, 0)] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], NEGRO, 0, [(0, 1, 2), (0, 2, 3)])
    q = [(-.001, -y - .0010, .060), (.006, -y - .0010, .060), (.006, -y - .0010, .067), (-.001, -y - .0010, .067)]
    M.pon(q, [(0, -1, 0)] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], DESTELLO, 0, [(0, 1, 2), (0, 2, 3)])
    return M


def banderin(nivel):
    """Palo por +Z desde el puno, tela hacia +X. El aire la mueve en el sombreador: e = distancia al palo."""
    M = Malla()
    M.tubo([(0, 0, -.09), (0, 0, .72)], (.0050, .0035), 6 if nivel == 0 else 3, METAL, 0)
    nx, nz = (12, 8) if nivel == 0 else (3, 1)
    P = [(.004 + .34 * i / nx, 0, .455 + .255 * j / nz) for j in range(nz + 1) for i in range(nx + 1)]
    M.pon(P, [(0, 1, 0)] * len(P), [(i / nx, j / nz) for j in range(nz + 1) for i in range(nx + 1)], BANDERA, [i / nx for j in range(nz + 1) for i in range(nx + 1)],
          [t for j in range(nz) for i in range(nx) for o in (j * (nx + 1) + i,) for t in ((o, o + 1, o + nx + 2), (o, o + nx + 2, o + nx + 1))])
    return M


# ------------------------------------------------------------------ el paquete
def junta(obra, sal):
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
    import pack
    f = os.path.join(obra, "fuente")
    noms = sorted(q[:-4] for q in os.listdir(os.path.join(obra, "obra")) if "_Adult_" in q)
    vb, ib, modelos, reposo, blobs, nv, ni = [], [], [], [], {}, 0, 0

    def mete(p, n, uv, h, w, a, z, c, tri):
        nonlocal nv, ni
        b = np.zeros((len(p), 32), np.uint8)
        b[:, 0:12] = np.asarray(p, "<f4").view(np.uint8).reshape(-1, 12)
        b[:, 12:16] = pack.snorm(pack.oct_encode(n), 16).view(np.uint8).reshape(-1, 4)
        b[:, 16:20] = pack.unorm(uv, 16).view(np.uint8).reshape(-1, 4)
        b[:, 20:24] = h
        q = np.floor(w * 255 + .5).astype(int)                                # que sumen 255 justos
        q[:, 0] += 255 - q.sum(1)
        b[:, 24:28] = np.clip(q, 0, 255)
        b[:, 28] = np.clip(np.round(np.clip(a, 0, 1) * 255), 0, 255)
        b[:, 29], b[:, 30] = z, c
        vb.append(b)
        tri = np.asarray(tri, np.uint16)
        k = np.asarray(c)[tri[:, 0]] == 2                                     # primero lo macizo y luego los mechones
        ib.append(np.concatenate([tri[~k], tri[k]]).ravel())
        r = [ni, int((~k).sum() * 3), int(k.sum() * 3), nv]
        nv += len(p)
        ni += tri.size
        return r
    pers = {}
    for nom in noms:
        per = pers[nom] = lee_persona(obra, nom)
        niv = []
        for i in range(len(NIVELES)):
            p, n, uv, h, w, a, c, tri = (per[k + str(i)] for k in ("p", "n", "uv", "h", "w", "a", "c", "f"))
            uv = np.stack([np.clip(uv[:, 0], 0, 1), 1 - np.clip(uv[:, 1], 0, 1)], 1)
            z = zonas(per, i, nom)
            ojo = (c == 1) & np.isin(h[:, 0], [I[q] for q in CARA if "Eye" in q and "Blink" not in q]) & (w[:, 0] > .5)
            boca = (c == 1) & ~ojo & (uv[:, 1] > .615) & (uv[:, 0] < .205)      # la oclusion se midio con la boca cerrada: dentro seria negra del todo
            if nom == "Female_Adult_06":                                      # aqui el panuelo llega hasta el borde de la boca
                boca &= (uv[:, 0] < .118) | (uv[:, 0] < .19) & (uv[:, 1] > .765)
            z[ojo], z[boca] = 10, 11
            a = np.where(boca, np.maximum(a, .55), np.where(ojo, np.maximum(a, .5), a))
            if i == 0:
                print("  ", nom, "ojos", ojo.sum(), "boca", boca.sum())
            uv = np.where(c[:, None] == 0, uv * [1, 2 / 3], np.where(c[:, None] == 1, uv * [.5, 1 / 3] + [0, 2 / 3], uv * [.5, 1 / 3] + [.5, 2 / 3]))
            niv.append(mete(p, n, uv, h, w, a, z, c, tri))
        (blobs["c_" + nom], blobs["n_" + nom]), medias = laminas(f, nom, per)
        q0 = cuat(per["R0"])
        reposo.append(np.concatenate([q0, per["P0"], np.zeros((len(HUESOS), 1)), per["off"], np.zeros((len(HUESOS), 1))], 1))
        modelos.append(dict(nombre=nom, sexo=nom[0].lower(), alto=float(per["p0"][:, 2].max()), niveles=niv, **medias))
        print("  ", nom, [q[1] // 3 + q[2] // 3 for q in niv], "lamina %d KB, relieve %d KB" % (len(blobs["c_" + nom]) // 1024, len(blobs["n_" + nom]) // 1024), medias, flush=True)
    cosas = {}
    for k, ms in (("paraguas", [paraguas(0), paraguas(1), paraguas(2)]), ("movil", [movil()]), ("banderin", [banderin(0), banderin(1)])):
        cosas[k] = []
        for M in ms:
            n = len(M.p)
            cosas[k].append(mete(np.array(M.p), np.array(M.n, float), np.array(M.uv, float), np.array([[COSA, 0, 0, 0]] * n), np.array([[1., 0, 0, 0]] * n), np.array(M.e, float), np.full(n, 9), np.array(M.c), np.array(M.f)))
        print("  ", k, [q[1] // 3 for q in cosas[k]])
    # movimientos: 40 giros y la cadera por postura, en enteros de 16 bits
    Q, info = [], []
    n = 0
    pie = [CUERPO.index("L Foot"), CUERPO.index("R Foot")]
    suelo = np.zeros((len(noms), 2 * len(MOVIMIENTOS)), "f4")
    anda = np.zeros((len(noms), len(MOVIMIENTOS)), "f4")                      # metros por ciclo
    for g in "fm":
        for m, nombre in enumerate(MOVIMIENTOS):
            q, p = bucle(obra, g, nombre)
            R = matriz(q)
            if nombre.startswith("anda"):
                e = [(i, avance(pers[nom], R, p)) for i, nom in enumerate(noms) if nom[0].lower() == g]
                p[:, :2] += np.mean([x[1] for _, x in e], 0)
                patina = []
                for i, (av, _, z) in e:
                    anda[i, m] = av
                    b = z[:-1] + np.concatenate([p[:, :2] + np.arange(len(p))[:, None] / len(p) * [0, av], np.zeros((len(p), 1))], 1)[:, None]
                    k = z[:-1, :, 2].argmin(1)
                    d = [np.hypot(*(b[t + 1, k[t], :2] - b[t, k[t], :2])) for t in range(len(p) - 1)]
                    patina.append(np.mean(d) * 30)
                print("      avanza de %.2f a %.2f m por ciclo (%.2f m/s); el punto que pisa se mueve %.3f m/s de media" % (min(x[1][0] for x in e), max(x[1][0] for x in e), np.mean([x[1][0] for x in e]) / len(p) * 30, np.mean(patina)))
            Q.append(np.concatenate([q, np.concatenate([p / 2, np.zeros((len(p), 1))], 1)[:, None]], 1))
            info.append([n, len(q)])
            n += len(q)
            for i, nom in enumerate(noms):                                    # cuanto hay que subir o bajar a cada persona para que pise
                if nom[0].lower() != g or nombre[:5] in ("silla", "mesa_"):
                    continue
                per = pers[nom]
                cu = np.nonzero(np.isin(per["h1"][:, 0], [I["L Foot"], I["R Foot"]]) & (per["w1"][:, 0] > .5))[0]
                z = []
                for t in range(0, len(q), max(1, len(q) // 12)):
                    r, x = coloca(per, R[t], p[t])
                    z.append(piel(per, 1, r, x, cu)[0][:, 2].min())
                suelo[i, len(info) - 1] = -np.median(z)
    print("   pisan con", np.round(suelo[suelo != 0].min(), 3), "a", np.round(suelo.max(), 3), "m de ajuste")
    # el puno cerrado de cada sexo, en ejes de la mano: con el se agarra el paraguas (izquierda) y el banderin (derecha, en espejo)
    puno = []
    S = np.diag([1., 1., -1.])
    for g in "fm":
        d = np.load(os.path.join(obra, "obra", "mov_%s_umbrella_idle_01.npz" % g))
        t = len(d["R"]) // 2
        loc = [d["R"][t, CUERPO.index("L Hand")].T.astype(float) @ d["R"][t, CUERPO.index("L Finger" + k)] for k in ("0", "01", "1", "11", "2", "21", "3", "31", "4", "41")]
        puno.append(cuat(np.array(loc + [S @ q @ S for q in loc])))
    K = np.load(os.path.join(obra, "obra", "caminos.npz"))
    arr = dict(vb=np.concatenate(vb), ib=np.concatenate(ib), reposo=np.array(reposo, "f4"), clips=np.round(np.clip(np.concatenate(Q), -1, 1) * 32767).astype(np.int16), suelo=suelo, anda=anda, caminos=K["xyk"], parados=K["parados"], puno=np.array(puno, "f4"), **blobs)
    meta = dict(modelos=modelos, cosas=cosas, movimientos=list(MOVIMIENTOS), clips=info, porSegundo=15, huesos=HUESOS, padres=[-1 if h not in PADRE else I[PADRE[h]] for h in HUESOS], lamina=[1024, 1536],
                caminos=[dict(de=int(a), n=int(b - a), largo=float(l)) for a, b, l in zip(K["de"][:-1], K["de"][1:], K["largo"])], pared=K["pared"].tolist())
    import gzip                                                               # las laminas ya vienen comprimidas: solo se aprieta lo demas
    a = os.path.join(sal, "gente.pack")
    t = pack.write_pack(a, meta, arr, gz=True)                               # escribe aparte y cambia de golpe
    print("gente.pack %.1f MB: puntos %d, triangulos %d, posturas %d (%.1f MB)" % (t / 1e6, nv, ni // 3, n, arr["clips"].nbytes / 1e6), gzip.__name__ and "")


if __name__ == "__main__":
    if "--" in sys.argv:
        x = sys.argv[sys.argv.index("--") + 1:]
        {"personas": personas, "movimientos": movimientos}[x[0]](*x[1:])
    elif sys.argv[1] == "junta":
        junta(*sys.argv[2:4])
