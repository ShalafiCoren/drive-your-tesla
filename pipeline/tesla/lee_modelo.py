"""Paso 1 (Blender): saca el modelo de Tesla a un .npz, pieza a pieza, ya en el espacio del coche del juego (X derecha, Y delante, Z arriba, origen en el suelo a mitad de los ejes).

    blender -b -t 4 --factory-startup --python-exit-code 1 --python pipeline/tesla/lee_modelo.py -- FUENTE/Poppyseed.gltf OBRA/modelo.npz

Cada trozo = un material de un nodo: <i>_p puntos, <i>_n normales, <i>_u y <i>_v las dos plantillas (v = 0 arriba, como en glTF), <i>_f triángulos. `indice` (JSON) dice de qué nodo y material es cada uno, y `giros` dónde giran puertas, capó y maletero."""
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ent, sal = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
# Blender abre el fichero en el fotograma 1 y las animaciones ya habrían entreabierto capó, puertas y maletero: se lee una copia sin ellas
with open(ent, encoding="utf-8") as f:
    j = json.load(f)
j.pop("animations", None)
for b in j["buffers"]:
    b["uri"] = os.path.relpath(os.path.join(os.path.dirname(ent), b["uri"]), os.path.dirname(sal)).replace("\\", "/")
quieto = os.path.join(os.path.dirname(sal), "modelo_quieto.gltf")
with open(quieto, "w", encoding="utf-8") as f:
    json.dump(j, f)
bpy.ops.import_scene.gltf(filepath=quieto, merge_vertices=False, import_shading="NORMALS")
raiz = bpy.data.objects["ROOT"]
R = np.array(raiz.matrix_world.inverted())
CENTRO = .0625                                                              # mitad de los ejes en la x del modelo: (1,500 - 1,375) / 2


def al_coche(p, punto=True):
    """De los ejes de Blender (x delante, -z, y) a los del coche (z, x, y)."""
    q = np.stack([-p[:, 1], p[:, 0], p[:, 2]], 1)
    return q - [0, CENTRO, 0] if punto else q


sale, indice = {}, []
for o in sorted((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: o.name):
    M = R @ np.array(o.matrix_world)
    me = o.data
    me.calc_loop_triangles()
    n = len(me.vertices)
    co = np.empty(n * 3, "f4")
    me.vertices.foreach_get("co", co)
    P = al_coche(co.reshape(-1, 3).astype(float) @ M[:3, :3].T + M[:3, 3])
    nl = len(me.loops)
    cn = np.empty(nl * 3, "f4")
    me.corner_normals.foreach_get("vector", cn)
    N = al_coche(cn.reshape(-1, 3).astype(float) @ np.linalg.inv(M[:3, :3]), False)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    uv = []
    for k in range(2):
        a = np.zeros(nl * 2, "f4")
        if k < len(me.uv_layers):
            me.uv_layers[k].data.foreach_get("uv", a)
        a = a.reshape(-1, 2).astype(float)
        a[:, 1] = 1 - a[:, 1]
        uv.append(a)
    nt = len(me.loop_triangles)
    tl, tm = np.empty(nt * 3, "i4"), np.empty(nt, "i4")
    me.loop_triangles.foreach_get("loops", tl)
    me.loop_triangles.foreach_get("material_index", tm)
    lv = np.empty(nl, "i4")
    me.loops.foreach_get("vertex_index", lv)
    tl = tl.reshape(-1, 3)
    if np.linalg.det(M[:3, :3]) < 0:                                      # piezas en espejo: se da la vuelta al triángulo
        tl = tl[:, ::-1]
    ruta, q = [], o
    while q:
        ruta.append(q.name)
        q = q.parent
    for m in np.unique(tm):
        L = tl[tm == m]
        fila = np.concatenate([P[lv[L.ravel()]], N[L.ravel()], uv[0][L.ravel()], uv[1][L.ravel()]], 1).astype("f4")
        u, inv = np.unique(np.round(fila, 6), axis=0, return_inverse=True)
        i = len(indice)
        F = inv.reshape(-1, 3)
        F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0])]
        for k, a, b in (("p", 0, 3), ("n", 3, 6), ("u", 6, 8), ("v", 8, 10)):
            sale["%d_%s" % (i, k)] = u[:, a:b].astype("f4")
        sale["%d_f" % i] = F.astype("i4")
        mat = me.materials[m]
        indice.append(dict(nodo=o.name, ruta=ruta, material=mat.name if mat else "", tri=len(F), lo=u[:, :3].min(0).round(4).tolist(), hi=u[:, :3].max(0).round(4).tolist()))
giros = {}
for k in ("Door_LF_Spatial", "Door_RF_Spatial", "Door_LR_Spatial", "Door_RR_Spatial", "Hood_Spatial", "Trunk_Spatial", "Trunk_Bracket_Main_Spatial", "Door_LF_Mirror_Spatial", "Door_RF_Mirror_Spatial", "Steering_Wheel_Spatial", "Wheel_LF_Spatial", "Wheel_RF_Spatial", "Wheel_LR_Spatial", "Wheel_RR_Spatial", "Charge_Cap_Spatial"):
    o = bpy.data.objects.get(k)
    if not o:
        continue
    M = R @ np.array(o.matrix_world)
    d = dict(punto=al_coche(M[:3, 3][None])[0].round(5).tolist(), ejes=[al_coche((M[:3, :3] @ np.eye(3)[a])[None], False)[0].round(5).tolist() for a in range(3)])
    giros[k] = d
sale["indice"], sale["giros"] = json.dumps(indice), json.dumps(giros)
np.savez_compressed(sal, **sale)
print("trozos", len(indice), "triángulos", sum(x["tri"] for x in indice))
for i, x in enumerate(indice):
    print(i, x["nodo"], "|", x["material"], x["tri"], x["lo"], x["hi"])
print(json.dumps(giros, indent=0))
