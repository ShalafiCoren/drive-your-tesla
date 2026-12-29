# -*- coding: utf-8 -*-
"""El corte de la funda para los dibujos: cada trozo de malla de OBRA\\baja.npz, aplanado y colocado en un cuadrado. Lo hace Blender (proyeccion por zonas, que apenas estira).

    blender --background --factory-startup --python rex_uv.py -- OBRA

baja.npz: v (puntos) y q (caras de cuatro lados; un triangulo repite el ultimo). Deja uv.npz: uv, una por esquina de cada cara.
"""
import math
import os
import sys

import bpy
import numpy as np

obra = sys.argv[sys.argv.index("--") + 1]
D = np.load(os.path.join(obra, "baja.npz"))
v, q = D["v"], D["q"]
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
tri = q[:, 2] == q[:, 3]
caras = [list(map(int, f[:3] if t else f)) for f, t in zip(q, tri)]
me = bpy.data.meshes.new("m")
me.from_pydata(v.tolist(), [], caras)
ob = bpy.data.objects.new("m", me)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(float(D["angulo"]) if "angulo" in D.files else 52), island_margin=.0, area_weight=.3, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=.0035, shape_method="CONCAVE")
bpy.ops.object.mode_set(mode="OBJECT")
n = len(me.loops)
u = np.empty(n * 2, np.float32)
me.uv_layers.active.data.foreach_get("uv", u)
u = u.reshape(-1, 2)
sale = np.empty((len(q), 4, 2), np.float32)
ini = np.empty(len(q), np.int32)
me.polygons.foreach_get("loop_start", ini)
for k in range(4):
    sale[:, k] = u[ini + np.where(tri, np.minimum(k, 2), k)]
a = np.abs(np.cross(sale[:, 2] - sale[:, 0], sale[:, 3] - sale[:, 1])).sum() / 2 + np.abs(np.cross(sale[tri, 1] - sale[tri, 0], sale[tri, 2] - sale[tri, 0])).sum() / 2
np.savez(os.path.join(obra, "uv.npz"), uv=sale)
print("FOTO corte: %d caras, ocupa %.0f %% del cuadrado, de %.3f a %.3f" % (len(q), 100 * a, sale.min(), sale.max()))
