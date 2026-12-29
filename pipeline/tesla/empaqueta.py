"""Paso 5: el conjunto «exterior» del juego.

    python -I pipeline/tesla/empaqueta.py

Lee obra_coche/piezas.npz, luz.npz y niveles.npz; deja public/assets/tesla/exterior.pack y sus tres hojas (exterior_base, _orm, _nrm). El formato es el de assets/car (docs/car_outside.md) con dos tiras más:
  uv1   unorm16x2 por punto: sitio en la plantilla del vinilo (0..1, v hacia abajo, como la imagen)
  luz   36 bytes por punto: 24 de luz que llega desde cada dirección, sqrt(T / .34) * 255, y 24 medios bytes con lo que se ve del mundo hacia cada una (0..15)"""
import subprocess
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from pack import interleave, oct_encode, snorm, unorm, write_pack

import hoja

z, l, q = np.load(OBRA + "piezas.npz"), np.load(OBRA + "luz.npz"), np.load(OBRA + "niveles.npz")
V, N, W, M, T_, GIROS = z["V"], z["N"], z["W"], z["M"], json.loads(str(z["grupos"])), json.loads(str(z["giros"]))
T, S = l["T"], l["S"]
LUZ_MAX = .34
caras, grupo = [q["F%d" % k].astype(np.int64) for k in range(3)], [q["G%d" % k] for k in range(3)]

# ---------------------------------------------------------------- orden de los puntos: primero la chapa, luego lo demás, cada nodo junto
gv = np.full(len(V), -1)
for k in range(3):
    gv[caras[k].ravel()] = np.repeat(grupo[k], 3)
nodo = np.array([x["nodo"] for x in T_])
clave = np.array([(0 if x["clase"] == "paint" else 1) * 1000 + x["id"] for x in T_])
usado = np.nonzero(gv >= 0)[0]
primero = np.full(len(V), 1 << 40)
f0 = caras[0].ravel()
primero[f0[::-1]] = np.arange(len(f0))[::-1]                                # dentro de cada grupo, en el orden en que se dibujan
orden = usado[np.lexsort((primero[usado], clave[gv[usado]]))]
nuevo = np.full(len(V), -1)
nuevo[orden] = np.arange(len(orden))
V, N, W, M, T, S, gv = V[orden], N[orden], W[orden], M[orden], T[orden], S[orden], gv[orden]
caras = [nuevo[f] for f in caras]
n = len(V)

# ---------------------------------------------------------------- nodos
NODOS = ["body", "door_fl", "door_fr", "door_rl", "door_rr", "bonnet", "boot", "rim", "hub_fl", "hub_fr", "hub_rl", "hub_rr", "wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"]
DE = {"wheel_rl": "wheel_fl", "wheel_rr": "wheel_fr"}                       # las ruedas de atrás usan los puntos de las de delante, 2,875 m más allá
PIVOTE = {"door_fl": "Door_LF", "door_fr": "Door_RF", "door_rl": "Door_LR", "door_rr": "Door_RR", "bonnet": "Hood", "boot": "Trunk"}
pos, nodos, indices, puesto = np.zeros((n, 4), np.uint16), [], [], 0
for k in NODOS:
    s = nodo[gv] == DE.get(k, k)
    lo, hi = V[s].min(0), V[s].max(0)
    tam = np.maximum(hi - lo, 1e-4)
    if k not in DE:
        pos[s, :3] = unorm((V[s] - lo) / tam, 16)
    d = dict(name=k, parent=None, lo=(lo - ([0, 2 * EJE, 0] if k in DE else [0, 0, 0])).round(6).tolist(), size=tam.round(6).tolist(), draws=[])
    if k[:3] in ("hub", "whe"):
        d["pivot"] = list(RUEDAS[k[-2:]])
    if k in PIVOTE:
        g = GIROS[PIVOTE[k] + "_Spatial"]
        d["pivot"] = np.round(g["punto"], 5).tolist()
    if k == "rim":                                                          # gira alrededor de su tercer eje, que mira al conductor
        g = GIROS["Steering_Wheel_Spatial"]
        e = -np.array(g["ejes"][0])
        x = unitario((np.array([1., 0, 0]) - e * e[0])[None])[0]
        d["pivot"], d["axes"] = np.round(g["punto"], 5).tolist(), [x.round(6).tolist(), np.cross(e, x).round(6).tolist(), e.round(6).tolist()]
    nodos.append(d)
di("volante:", nodos[7]["pivot"], nodos[7]["axes"][2])

# ---------------------------------------------------------------- qué se dibuja. Delante de los tamaños de rueda va r18_, r19_ o r20_, y dentro_ en lo de dentro: así se apagan por nombre
HEROE = {("bonnet", "chapa"), ("bonnet", "letras"), ("body", "chapa"), ("door_fl", "chapa"), ("door_fr", "chapa"), ("door_fl", "molduras"), ("door_fr", "molduras"), ("door_fl", "espejo"), ("door_fr", "espejo"), ("body", "molduras")}
sitio = {}
for lod in range(3):
    for x in T_:
        f = caras[lod][grupo[lod] == x["id"]]
        if not len(f):
            continue
        sitio[lod, x["id"]] = (puesto, len(f) * 3)
        indices.append(f.ravel())
        puesto += len(f) * 3
for d in nodos:
    for lod in range(3):
        for x in T_:
            if x["nodo"] != DE.get(d["name"], d["name"]) or (lod, x["id"]) not in sitio:
                continue
            a, c = sitio[lod, x["id"]]
            base = x["nombre"]
            for tam in TAMANOS:
                base = base.removesuffix("_" + tam)
            for tam in x.get("rueda", "").split(","):
                e = dict(kind=x["clase"], first=a, count=c, lod=lod, name=("r%s_" % tam if tam else "") + base, hero=int((x["nodo"], x["nombre"]) in HEROE))
                if "light" in x:
                    e["light"] = x["light"]
                elif x["clase"] == "opaque" and x["nombre"].startswith("dentro"):       # recibe la luz de la pantalla y de la tira (luz_cabina, en car.wgsl)
                    e["light"] = "cabina"
                elif x["nombre"].startswith(("goma_1", "goma_2", "llanta", "disco", "pinza")):     # se sombrea aparte (rueda, en car.wgsl)
                    e["light"] = "rueda"
                if "tint" in x:
                    e["tint"] = [round(t, 3) for t in x["tint"]]
                d["draws"].append(e)

# ---------------------------------------------------------------- puntos
eje = np.where(np.abs(N[:, 2:3]) < .9, [[0, 0, 1.]], [[0, 1., 0]])
tan = unitario(np.cross(eje, N))                                            # hacia la derecha de quien mira la cara: así va el dibujo de la matrícula
ao = np.clip(T.sum(1), 0, 1)
vb = interleave(pos, snorm(oct_encode(N), 16), np.concatenate([snorm(oct_encode(tan), 8), np.full((n, 1), 127, np.int8), np.round(ao * 127).astype(np.int8)[:, None]], 1), unorm(M, 16))
t8 = np.round(np.sqrt(np.clip(T / LUZ_MAX, 0, 1)) * 255).astype(np.uint8)
s4 = np.round(np.clip(S, 0, 1) * 15).astype(np.uint8)
luz = np.concatenate([t8, s4[:, 0::2] | s4[:, 1::2] << 4], 1)
di("luz por punto: la mayor", T.max().round(3), "recortada en %.3f %%" % (100 * (T > LUZ_MAX).mean()))
ib = np.concatenate(indices).astype(np.uint32)
meta = dict(nodes=nodos, plain=True, luz=dict(max=LUZ_MAX, bytes=36), chapa=int((clave[gv] < 1000).sum()), ruedas=list(TAMANOS), conjuntos=["exterior"] + [k for k in ("cabin", "driver", "wheel", "hurt", "traspaso") if os.path.exists(SALE + k + ".pack")], hecho="pipeline/tesla")       # conjuntos: el juego solo pide lo que hay
os.makedirs(SALE, exist_ok=True)
write_pack(OBRA + "exterior.pack", meta, dict(vb=vb, ib=ib, uv1=unorm(W, 16), luz=luz), hints=dict(vb="vertex", ib="index", uv1="vertex", luz="vertex"))
subprocess.run(["node", JUEGO + "/pipeline/lib/squeeze.mjs", OBRA + "exterior.pack", SALE + "exterior.pack"], check=True, cwd=JUEGO, creationflags=0x4000)
hoja.guarda(SALE, "exterior")
for lod in range(3):
    c = sum(x["count"] for d in nodos for x in d["draws"] if x["lod"] == lod and not x["name"].startswith(tuple("r%s_" % t for t in TAMANOS if t != MANDA))) // 3
    di("nivel %d: %d triángulos con las cuatro ruedas de %s" % (lod, c, MANDA))
di(n, "puntos,", len(ib) // 3, "caras guardadas; error de posición como mucho %.3f mm" % (1000 * max(max(d["size"]) for d in nodos) / 65535 / 2))
