"""Paso 4: quita lo que no se ve desde fuera y hace los tres niveles de detalle.

    python -I pipeline/tesla/niveles.py

Lee obra_coche/piezas.npz y luz.npz, deja obra_coche/niveles.npz (caras de cada nivel, por grupo) usando meshoptimizer (niveles.mjs). Los puntos no se mueven: cada nivel elige entre los que hay, así que valen la misma luz y las mismas coordenadas."""
import subprocess
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from pack import read_pack, write_pack

z, l = np.load(OBRA + "piezas.npz"), np.load(OBRA + "luz.npz")
V, N, W, M, F, G, T_ = z["V"], z["N"], z["W"], z["M"], z["F"], z["G"], json.loads(str(z["grupos"]))
T, S = l["T"], l["S"]

# ---------------------------------------------------------------- lo que no recibe ni un rayo de fuera no se ve desde fuera
ve = S.max(1)
k = ve[F].max(1) > .002
# lo que tapa el conductor sentado se queda: él se mueve y desde dentro se ve
m = V[F].mean(1)
k |= np.array([x["nombre"].startswith("dentro") for x in T_])[G] & (m[:, 0] < .15) & (np.abs(m[:, 1]) < .75)
di("caras ocultas: %.1f %% de %d" % (100 * (1 - k.mean()), len(F)))
F, G = F[k], G[k]

# ---------------------------------------------------------------- cuánto se puede mover cada cosa. Por nivel: error en metros, y qué cambio de normal (rad), de plantilla y de luz vale lo mismo
CUIDADO = {
    #            cerca: error, normal, plantilla, luz   | más de 14 m                | lejos
    "chapa":     ((.00012, .0055, .00025, .25), (.0016, .045, .0020, .5), (.007, .16, .008, 1)),
    "cristal":   ((.00012, .0055, 1, .5), (.0016, .045, 1, 1), (.007, .16, 1, 2)),
    "moldura":   ((.00020, .030, 1, .15), (.0022, .14, 1, .4), (.009, .4, 1, 1)),
    "letras":    ((.00008, .03, 1, .3), (.0010, .15, 1, .5), (.006, .5, 1, 1)),
    "luz":       ((.00012, .020, 1, .2), (.0014, .10, 1, .4), (.005, .3, 1, 1)),
    "dentro":    ((.0008, .06, 1, .06), (.0060, .25, 1, .15), (.025, .7, 1, .4)),
    "goma":      ((.0006, .10, .006, .15), (.0040, .35, .03, .3), (.012, .8, .1, 1)),
    "llanta":    ((.00025, .035, 1, .15), (.0022, .15, 1, .3), (.008, .4, 1, 1)),
    "disco":     ((.0006, .08, 1, .15), (.0040, .25, 1, .4), (.012, .7, 1, 1)),
    "matricula": ((.0001, .01, .0002, 1), (.001, .05, .001, 1), (.004, .1, .003, 1)),
}
# cada cuántos metros se queda un punto en el nivel de cerca, para que la chapa se pueda doblar en un golpe
MALLA = {"chapa": .055, "cristal": .08, "moldura": .065, "luz": .08, "dentro": .12}
luz = np.stack([T.sum(1), T[:, :8].sum(1), T[:, 16:].sum(1), S.mean(1)], 1)
atr = np.concatenate([N, W, M, luz], 1).astype(np.float32)
o = np.argsort(G, kind="stable")
F, G = F[o], G[o]
grupos, p = [], 0
for x in T_:
    c = int((G == x["id"]).sum())
    pasos = [[e, *[1 / n] * 3, *[1 / w] * 2, *([1 / w] * 2 if x["fino"] in ("goma", "matricula") else [1 / b] * 2 if x["fino"] == "cristal" else [0, 0]), *[1 / q] * 4] for (e, n, w, q), b in zip(CUIDADO[x["fino"]], (.004, .012, .05))]       # b: el borde negro de las lunas
    grupos.append(dict(first=p * 3, count=c * 3, pasos=pasos, malla=0 if x["nodo"].startswith(("wheel", "hub", "rim")) or x["nodo"] == "body" and x["nombre"].startswith("dentro") else MALLA.get(x["fino"], 0)))
    p += c
write_pack(OBRA + "entra.pack", dict(grupos=grupos, atributos=atr.shape[1]), dict(pos=V.astype(np.float32), atr=atr, idx=F.astype(np.uint32)))
subprocess.run(["node", AQUI + "/niveles.mjs", OBRA + "entra.pack", OBRA + "sale.pack"], check=True, cwd=JUEGO, creationflags=0x4000)
_, a = read_pack(OBRA + "sale.pack")
sal, tot = {}, np.zeros((3, 4), int)
for n in range(3):
    c = a["cuantos%d" % n] // 3
    sal["F%d" % n], sal["G%d" % n] = a["lod%d" % n].reshape(-1, 3), np.repeat(np.arange(len(T_)), c)
    for x, q in zip(T_, c):
        j = 3 if MANDA not in x.get("rueda", MANDA).split(",") else 1 if x["nodo"].startswith(("wheel", "hub")) else 2 if x["nombre"].startswith("dentro") else 0
        tot[n, j] += q * (2 if x["nodo"].startswith("wheel_f") else 1)
for x in T_:
    di("%3d %-9s %-7s %-18s %7d -> %s" % (x["id"], x["nodo"], x["clase"], x["nombre"], (G == x["id"]).sum(), [int(a["cuantos%d" % n][x["id"]] // 3) for n in range(3)]))
for n in range(3):
    di("nivel %d: carrocería %d, cuatro ruedas %d, interior %d, total %d" % (n, *tot[n, :3], tot[n, :3].sum()))
np.savez(OBRA + "niveles.npz", **sal)
