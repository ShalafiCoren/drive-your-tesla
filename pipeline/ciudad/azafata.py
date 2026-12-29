# -*- coding: utf-8 -*-
"""La azafata de la salida: de su GLB ligero (vestuario\\taller\\ligera.py) a azafata.pack. Tres pasos, porque la oclusion la calcula Blender:

    python -I azafata.py lee LIGERA.glb CLIP.json OBRA            # OBRA\\malla.npz, OBRA\\meta.json y sus dibujos; la postura de pie sale del clip (node)
    blender --background --factory-startup --python azafata.py -- OBRA         # OBRA\\ao.npy
    python -I azafata.py junta OBRA CARPETA_DE_SALIDA CLIPS       # azafata.pack, con los movimientos de CLIPS (nombre=ruta, ...)

Vertice de 40 bytes: sitio f32x3 | normal oct snorm16x2 | uv f32x2 | huesos u8x4 | pesos unorm8x4 | color unorm8x4 (el pelo) | oclusion y material u8x4.
Ejes del avatar: Y arriba, +Z delante, +X su izquierda; metros. El suelo queda en y = meta.suelo (negativo: lo que alza el tacon).
"""
import json
import math
import os
import struct
import subprocess
import sys

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
PIEL, PELO, OJO, TELA, DIENTE, PESTANA = range(6)
FORMAS = ("eyeBlinkLeft", "eyeBlinkRight", "mouthSmileLeft", "mouthSmileRight", "browInnerUp", "jawOpen")
# lo que manda cada material: tipo y si solo se pinta de cerca
TIPOS = {"piel_cuerpo": (PIEL, 0), "piel_cara": (PIEL, 0), "piel_oreja": (PIEL, 0), "dientes": (DIENTE, 1), "lengua": (DIENTE, 1), "ojo": (OJO, 0), "pestanas": (PESTANA, 1)}
FUERA = ("cornea",)                                                      # el brillo del ojo lo pone su sombreador
NODE = """
import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const [, , raiz, clip, t] = process.argv, { Clip, Cuerpo } = await import(pathToFileURL(raiz + '/clip.mjs').href), j = JSON.parse(fs.readFileSync(clip, 'utf8')), e = JSON.parse(fs.readFileSync(raiz + '/esqueleto.json', 'utf8'));
const c = new Clip(j), b = Cuerpo.deJson(e, j.cuerpo), { giros, cadera } = c.en(Number(t)), { R, X } = b.coloca(giros, cadera); console.log(JSON.stringify({ huesos: b.huesos, H: b.H, R, X, suelo: b.suelo }));
"""


def glb(p):
    with open(p, "rb") as f:
        f.read(12)
        n, _ = struct.unpack("<II", f.read(8))
        j = json.loads(f.read(n))
        f.read(8)
        b = f.read()
    return j, b


def lector(j, b):
    TI = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
    NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

    def lee(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        dt, nc = np.dtype(TI[a["componentType"]]), NC[a["type"]]
        o, paso = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", 0) or dt.itemsize * nc
        q = np.ndarray((a["count"], nc), dt, b, o, (paso, dt.itemsize)).copy()
        if a.get("normalized"):
            q = q.astype(np.float64) / np.iinfo(dt).max
        return q

    def delta(i):                                                        # las expresiones vienen sin los puntos que no se mueven
        a = j["accessors"][i]
        if "sparse" not in a:
            return lee(i).astype(np.float64)
        q = np.zeros((a["count"], 3)) if "bufferView" not in a else lee(i).astype(np.float64)
        e = a["sparse"]
        for k, n in (("indices", 1), ("values", 3)):
            v = j["bufferViews"][e[k]["bufferView"]]
            dt = np.dtype(TI[e["indices"]["componentType"] if n == 1 else a["componentType"]])
            e[k + "_"] = np.frombuffer(b, dt, e["count"] * n, v.get("byteOffset", 0) + e[k].get("byteOffset", 0)).reshape(-1, n)
        q[e["indices_"][:, 0]] = e["values_"]
        return q
    lee.delta = delta
    return lee


def giro(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def lee(ent, clip, obra, t=.6):
    os.makedirs(obra, exist_ok=True)
    j, b = glb(ent)
    rd = lector(j, b)
    g = os.path.join(obra, "postura.mjs")
    with open(g, "w", encoding="utf-8") as f:
        f.write(NODE)
    raiz = os.environ.get("AZAFATA_MOVIMIENTOS", os.path.join(AQUI, "..", "..", "obra", "movimientos"))
    po = json.loads(subprocess.run(["node", g, raiz, clip, str(t)], capture_output=True, text=True, encoding="utf-8", check=True, creationflags=0x08000000).stdout)
    H, X = np.array(po["H"]), np.array(po["X"])
    M = np.array([giro(q) for q in po["R"]])
    pos, nor, uv, hue, pes, col, mat, idx, exp = [], [], [], [], [], [], [], [], []
    piezas, mats, nv = [], [], 0
    orden = {n: i for i, n in enumerate(po["huesos"])}
    for nodo in j["nodes"]:
        if nodo.get("mesh") is None:
            continue
        me, sk = j["meshes"][nodo["mesh"]], j["skins"][nodo["skin"]]
        tabla = np.array([orden[j["nodes"][k]["name"].replace("mixamorig:", "")] for k in sk["joints"]])
        for q in me["primitives"]:
            mt = j["materials"][q["material"]]
            if mt["name"] in FUERA:
                continue
            at = q["attributes"]
            p = rd(at["POSITION"]).astype(np.float64)
            f = rd(q["indices"]).astype(np.int64).reshape(-1, 3)
            if nodo["name"].endswith("cinturilla"):                     # la cosida el 22-dic traia un trozo en cada antebrazo: a esa altura estan las manos
                f = f[np.abs(p[f].mean(1)[:, 0]) < .19]
            jo, w = tabla[rd(at["JOINTS_0"]).astype(int)], rd(at["WEIGHTS_0"]).astype(np.float64)
            w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
            if "falda" in mt["name"]:                                   # al agacharse, el muslo salia por delante: la tela de delante sube con los muslos y la de atras cuelga de la cadera
                baja = np.clip((1.10 - p[:, 1]) / (1.10 - p[:, 1].min()), 0, 1) ** .8
                f1 = np.clip((p[:, 2] + .02) / .16, 0, 1)
                f1 = f1 * f1 * (3 - 2 * f1)
                iz = np.clip((p[:, 0] + .09) / .18, 0, 1)
                iz = iz * iz * (3 - 2 * iz)
                k = baja * (.14 + .81 * f1)
                jo = np.tile(np.array([orden["Hips"], orden["LeftUpLeg"], orden["RightUpLeg"], orden["Spine"]]), (len(p), 1))
                w = np.c_[1 - k, k * iz, k * (1 - iz), 0 * k]
            c = rd(at["COLOR_0"]).astype(np.float64) if "COLOR_0" in at else np.ones((len(p), 4))
            c = np.c_[c, np.ones(len(c))][:, :4]
            u = rd(at["TEXCOORD_0"]).astype(np.float64) if "TEXCOORD_0" in at else np.zeros((len(p), 2))
            pbr, ext = mt.get("pbrMetallicRoughness", {}), mt.get("extensions", {})
            tipo, cerca = TIPOS.get(mt["name"], (PELO if mt["name"].startswith("pelo_") else TELA, 0))

            def dibujo(x):
                return None if x is None else j["images"][j["textures"][x["index"]]["source"]]["name"]
            cc = ext.get("KHR_materials_clearcoat", {})
            k = len(mats)
            mats.append(dict(nombre=mt["name"], tipo=tipo, base=(pbr.get("baseColorFactor") or [1, 1, 1, 1])[:3], rugoso=pbr.get("roughnessFactor", 1.), metal=pbr.get("metallicFactor", 1.) if "metallicRoughnessTexture" in pbr else 0.,
                             laca=cc.get("clearcoatFactor", 0.), laca_rugosa=cc.get("clearcoatRoughnessFactor", .1), brillo=ext.get("KHR_materials_sheen", {}).get("sheenColorFactor", [0, 0, 0]), corte=mt.get("alphaCutoff", 0.) if mt.get("alphaMode") == "MASK" else 0.,
                             color=dibujo(pbr.get("baseColorTexture")), relieve=dibujo(mt.get("normalTexture")), orm=dibujo(pbr.get("metallicRoughnessTexture"))))
            piezas.append(dict(nombre=nodo["name"], material=k, first=sum(len(x) for x in idx) * 3, count=f.size, cerca=cerca))
            pos.append(p), nor.append(rd(at["NORMAL"]).astype(np.float64)), uv.append(u), hue.append(jo), pes.append(w), col.append(c), mat.append(np.full(len(p), k)), idx.append(f + nv)
            e = np.zeros((len(p), len(FORMAS), 6), np.float32)
            nombres = (me.get("extras") or {}).get("targetNames") or []
            for t, n in zip(q.get("targets", []), nombres):
                if n in FORMAS:
                    e[:, FORMAS.index(n), :3] = rd.delta(t["POSITION"])
                    if "NORMAL" in t:
                        e[:, FORMAS.index(n), 3:] = rd.delta(t["NORMAL"])
            exp.append(e)
            nv += len(p)
    pos, nor, uv, hue, pes, col, mat, idx, exp = map(np.concatenate, (pos, nor, uv, hue, pes, col, mat, idx, exp))
    # las pestanas no traen expresiones: cada punto se mueve como el punto de la cara que tiene mas cerca
    tipo = np.array([m["tipo"] for m in mats])[mat]
    pe, ca = np.where(tipo == PESTANA)[0], np.where(np.array([m["nombre"] == "piel_cara" for m in mats])[mat])[0]
    if len(pe) and not exp[pe].any():
        for k in range(0, len(pe), 400):
            i = pe[k:k + 400]
            exp[i, :, :3] = exp[ca[((pos[i, None] - pos[None, ca]) ** 2).sum(2).argmin(1)], :, :3]
    # en la postura: para la oclusion
    q = np.zeros_like(pos)
    m = np.zeros_like(nor)
    for k in range(4):
        i, w = hue[:, k], pes[:, k:k + 1]
        q += w * (np.einsum("nij,nj->ni", M[i], pos - H[i]) + X[i])
        m += w * np.einsum("nij,nj->ni", M[i], nor)
    m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)
    np.savez(os.path.join(obra, "malla.npz"), exp=exp, pos=pos, nor=nor, uv=uv, hue=hue, pes=pes, col=col, mat=mat, idx=idx, pie=q, pie_n=m)
    for im in j["images"]:
        v = j["bufferViews"][im["bufferView"]]
        with open(os.path.join(obra, "dib_" + im["name"]), "wb") as f:
            f.write(b[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])
    with open(os.path.join(obra, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(dict(piezas=piezas, materiales=mats, huesos=po["huesos"], H=po["H"], suelo=po["suelo"], dibujos=[im["name"] for im in j["images"]]), f, ensure_ascii=False)
    print("puntos", len(pos), "triangulos", len(idx), "materiales", len(mats), "de los pies a la cabeza %.3f m, suelo en la postura %.4f" % (np.ptp(q[:, 1]), q[:, 1].min()))


def oclusion(obra):
    """Media de 56 rayos por punto, con el suelo puesto y la cara buena hacia fuera. El pelo se ve a si mismo solo a medias: son laminas."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    d = np.load(os.path.join(obra, "malla.npz"))
    with open(os.path.join(obra, "meta.json"), encoding="utf-8") as f:
        M = json.load(f)
    p, n, mat, idx = d["pie"], d["pie_n"], d["mat"], d["idx"]
    tipo = np.array([m["tipo"] for m in M["materiales"]])
    macizo = ~np.isin(tipo[mat[idx[:, 0]]], (PELO, PESTANA))
    pelo = tipo[mat[idx[:, 0]]] == PELO
    s = 4.
    v = np.concatenate([p, [(-s, 0, -s), (s, 0, -s), (s, 0, s), (-s, 0, s)]])
    k = len(p)
    arbol = BVHTree.FromPolygons([Vector(q) for q in v], np.concatenate([idx[macizo], [(k, k + 1, k + 2), (k, k + 2, k + 3)]]).tolist())
    melena = BVHTree.FromPolygons([Vector(q) for q in p], idx[pelo].tolist())
    N = 56
    i = np.arange(N) + .5
    th, ph = np.arccos(np.sqrt(1 - i / N)), math.pi * (1 + 5 ** .5) * i
    L = np.stack([np.cos(ph) * np.sin(th), np.sin(ph) * np.sin(th), np.cos(th)], 1)
    _, uno, vuelta = np.unique(np.round(np.c_[p, n * .2], 4), axis=0, return_index=True, return_inverse=True)
    ao = np.empty(len(uno))
    es_pelo, es_tela = tipo[mat] == PELO, tipo[mat] == TELA
    for a, m in enumerate(uno):
        nn = n[m]
        t = np.cross(nn, (0, 1, 0) if abs(nn[1]) < .9 else (1, 0, 0))
        t /= np.linalg.norm(t)
        D = L[:, :1] * t + L[:, 1:2] * np.cross(nn, t) + L[:, 2:] * nn
        o = Vector(p[m] + nn * (.008 if es_tela[m] else .0025))             # la ropa lleva forro y capas a pocos milimetros: desde mas cerca se tapaba a si misma y salia negra
        r = 0.
        for q in D:
            q = Vector(q)
            if arbol.ray_cast(o, q, 1.6)[0] is not None:
                continue
            r += .45 if melena.ray_cast(o + q * .004, q, .5)[0] is not None else 1.
        ao[a] = r / N
        if es_pelo[m]:
            ao[a] = min(1., ao[a] * 1.25)
    ao = ao[vuelta.ravel()]
    np.save(os.path.join(obra, "ao.npy"), ao.astype("f4"))
    print("FOTO oclusion media %.3f, minima %.3f" % (ao.mean(), ao.min()))


def junta(obra, sal, clips):
    sys.path.insert(0, os.path.join(AQUI, "..", "lib"))
    import pack
    d = np.load(os.path.join(obra, "malla.npz"))
    with open(os.path.join(obra, "meta.json"), encoding="utf-8") as f:
        M = json.load(f)
    ao = np.load(os.path.join(obra, "ao.npy")).astype(float)
    n = len(d["pos"])
    # la sombra de la ropa, sin manchas: se reparte con los puntos de alrededor que miran al mismo lado, y nunca baja de un tercio
    from scipy.spatial import cKDTree
    tela = np.where(np.array([m["tipo"] for m in M["materiales"]])[d["mat"]] == TELA)[0]
    P, Q = d["pie"][tela], d["pie_n"][tela]
    dis, vec = cKDTree(P).query(P, k=48, distance_upper_bound=.03, workers=4)
    ok = vec < len(P)
    vec = np.where(ok, vec, 0)
    pesa = ok * np.exp(-np.where(ok, dis, 0) ** 2 / (2 * .012 ** 2)) * np.clip(np.einsum("ij,ikj->ik", Q, Q[vec]) - .35, 0, 1)
    pesa[:, 0] += 1e-6
    v = ao[tela]
    for _ in range(3):
        v = (pesa * v[vec]).sum(1) / pesa.sum(1)
    ao[tela] = .34 + .66 * v
    w = np.round(d["pes"] * 255).astype(int)
    w[np.arange(n), w.argmax(1)] += 255 - w.sum(1)                        # que sumen uno justo
    extra = np.zeros((n, 4), np.uint8)
    extra[:, 0], extra[:, 1] = np.round(np.clip(ao, 0, 1) * 255), d["mat"]
    mueve = np.where(np.abs(d["exp"]).max((1, 2)) > 1e-5)[0]              # solo los puntos que se mueven: su numero va en los dos ultimos bytes, 0 = ninguno
    num = np.zeros(n, int)
    num[mueve] = np.arange(len(mueve)) + 1
    assert len(mueve) < 65535
    extra[:, 2], extra[:, 3] = num & 255, num >> 8
    vb = pack.interleave(d["pos"].astype("<f4"), pack.snorm(pack.oct_encode(d["nor"]), 16), d["uv"].astype("<f4"), d["hue"].astype(np.uint8), w.astype(np.uint8), pack.unorm(d["col"], 8), extra)
    assert vb.shape[1] == 40, vb.shape
    A = dict(vb=vb, ib=d["idx"].astype(np.uint32).ravel(), H=np.array(M["H"], np.float32), formas=d["exp"][mueve].astype(np.float16).view(np.uint16))
    print("puntos de la cara que se mueven:", len(mueve))
    for k in M["dibujos"]:
        with open(os.path.join(obra, "dib_" + k), "rb") as f:
            A["dib_" + k] = np.frombuffer(f.read(), np.uint8)
    mov = {}
    for x in clips.split(","):
        k, r = x.split("=", 1)
        with open(r, encoding="utf-8") as f:
            c = json.load(f)
        mov[k] = r
        A["mov_" + k] = np.frombuffer(json.dumps(c, separators=(",", ":")).encode("utf-8"), np.uint8)
    meta = dict(piezas=M["piezas"], materiales=M["materiales"], huesos=M["huesos"], suelo=M["suelo"], movimientos=list(mov), formas=list(FORMAS))
    print("azafata.pack %.1f MB" % (pack.write_pack(os.path.join(sal, "azafata.pack"), meta, A) / 1e6), "movimientos", mov)


if __name__ == "__main__":
    if "--" in sys.argv:
        oclusion(sys.argv[sys.argv.index("--") + 1])
    elif sys.argv[1] == "lee":
        lee(*sys.argv[2:5])
    else:
        junta(*sys.argv[2:5])
