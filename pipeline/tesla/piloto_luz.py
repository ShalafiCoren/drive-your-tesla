"""La luz del conductor, sentado en el Tesla. Detrás de piloto.py y de luz.py.

    python -I pipeline/tesla/piloto_luz.py [muestras 256] [mira] [junta]          mira = solo cuenta lo que cambiaría; junta = con la luz ya calculada, solo hace las hojas

El piloto de RallyBench trae su luz hecha (ocho hojas, 24 direcciones), pero es la de su cabina: la yema del pulgar guarda la sombra de aquel volante, los hombros la de aquel asiento, y los dedos el sol de aquel parabrisas.
Aquí se calcula otra vez cuánta le llega a cada punto con las lunas, el asiento y el volante del Model 3, y se corrige la hoja donde no cuadra. Donde cuadra se queda la suya, que lleva las arrugas."""
import shutil
import sys
import time

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
import numba as nb
from PIL import Image
from scipy import ndimage as nd
from pack import read_pack

import traza

DE = JUEGO + "/public/assets/car/"
MUESTRAS = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 256
CLARO = {"gloves": .45, "head": .35, "cloth": .12, "body": .12, "lead": .06}

# ---------------------------------------------------------------- el coche, como en luz.py: lo que tapa y lo que deja pasar
z = np.load(OBRA + "piezas.npz")
V, M, F, G, T_ = z["V"].astype(np.float32), z["M"], z["F"], z["G"], json.loads(str(z["grupos"]))
fuera = np.array([x.get("rueda", "18,19") in ("18", "20") for x in T_])
usa = ~fuera[G]
claro = {tuple(np.round(cuadro(k), 5)): float(np.dot(c[0], (.2126, .7152, .0722))) * (1 if not c[2] else .8) + .03 for k, c in MATERIALES.items()}
gris = np.array([claro.get(tuple(np.round(M[f[0]], 5)), .05) for f in F[usa]], np.float32)
LUNAS = {"parabrisas": .62, "luna_delantera": .50, "luna_trasera": .34, "costado": .24, "luneta": .12, "techo": .12}
pasa = np.array([LUNAS.get(x["nombre"], x["tint"][0] if x["clase"] == "glass" else 0) for x in T_], np.float32)[G[usa]]

# ---------------------------------------------------------------- el conductor, con todo su detalle
m, a = read_pack(OBRA + "piloto/tesla.pack")
vb, ib = a["vb"].reshape(-1, 20), a["ib"].ravel().astype(np.int64)
q = np.ascontiguousarray(vb[:, :8]).view("<u2").reshape(-1, 4)
uv = np.ascontiguousarray(vb[:, 16:20]).view("<u2").reshape(-1, 2) / 65535
e = np.ascontiguousarray(vb[:, 8:12]).view("<i2").reshape(-1, 2) / 32767.
N = np.concatenate([e, 1 - np.abs(e).sum(-1, keepdims=True)], -1)
t = np.maximum(-N[:, 2:], 0)
N[:, :2] += np.where(N[:, :2] >= 0, -t, t)
N = (N / np.linalg.norm(N, axis=1, keepdims=True)).astype(np.float32)
P, caras, tono, clase = np.zeros((len(vb), 3), np.float32), [], [], []
for x in m["nodes"]:
    for d in x["draws"]:
        if d["lod"] == 0:
            f = ib[d["first"]:d["first"] + d["count"]].reshape(-1, 3)
            v = np.unique(f)
            P[v] = np.array(x["lo"]) + np.array(x["size"]) * q[v, :3] / 65535
            caras.append(f)
            tono.append(np.full(len(f), CLARO[x["name"]], np.float32))
            clase += [(x["name"], d["kind"])] * len(f)
C = np.concatenate(caras)
visera = np.array([k == "visor" for _, k in clase])
Ve, Fe = np.concatenate([V, P]), np.concatenate([F[usa], C + len(V)])
gris, pasa = np.concatenate([gris, *tono]), np.concatenate([pasa, np.where(visera, .3, 0).astype(np.float32)])
n = len(P)
o = np.argsort(C.ravel(), kind="stable")
toca_a = (o // 3).astype(np.int64)
ini = np.zeros(n + 1, np.int64)
np.add.at(ini, C.ravel() + 1, 1)
ini = np.cumsum(ini)
esc = traza.Escena(Ve, Fe)


def corre(muestras):
    """traza.luz quiere los puntos delante: los del conductor, y detrás la escena entera."""
    k = len(Ve)
    todos = np.concatenate([P, Ve]).astype(np.float32)
    nn = np.concatenate([N, np.zeros((k, 3), np.float32)])
    i2 = np.concatenate([ini, np.full(k, ini[-1], np.int64)])
    ff = np.concatenate([Fe + n, C]).astype(np.int64)
    return traza.luz(*esc.datos, gris, pasa, todos, nn, ff, i2, toca_a + len(Fe), np.zeros((n + k, 4), np.float32), 5, np.zeros(1, np.float32), muestras, 3, np.float32(.08))[0][:n]


t = time.time()
if "junta" in sys.argv:
    L = np.load(OBRA + "piloto/luz.npz")["L"]
else:
    corre(1)
    L = corre(MUESTRAS)
    di("luz de", int((np.diff(ini) > 0).sum()), "puntos del conductor en %.0f s" % (time.time() - t))
# alisada entre los puntos que están en el mismo sitio y sus vecinos
s = np.unique(np.concatenate([np.round(P / 1e-4), np.round(N * 4)], 1).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
k = np.bincount(s)
junta = lambda A: np.stack([np.bincount(s, A[:, c], len(k)) for c in range(24)], 1) / k[:, None]
from scipy.sparse import coo_matrix, diags
w = s[C]
ar = np.concatenate([w[:, [0, 1]], w[:, [1, 2]], w[:, [2, 0]]])
A = coo_matrix((np.ones(len(ar) * 2, np.float32), (np.r_[ar[:, 0], ar[:, 1]], np.r_[ar[:, 1], ar[:, 0]])), (len(k),) * 2).tocsr()
A = diags(1 / (np.asarray(A.sum(1)).ravel() + 2)) @ (A + diags(np.full(len(k), 2.0)))
x = junta(L)
if "junta" not in sys.argv:
    for _ in range(2):
        x = A @ x
L = np.maximum(x[s], 0).astype(np.float32)

# ---------------------------------------------------------------- a la hoja: para cada punto, de qué cara es y con qué pesos
LADO = 2048


@nb.njit(cache=True)
def pinta(uv, C, lado, borde):
    quien, pesos = np.full((lado, lado), -1, np.int32), np.zeros((lado, lado, 2), np.float32)
    lejos = np.full((lado, lado), 1e9, np.float32)
    for f in range(len(C)):
        x0, y0, x1, y1, x2, y2 = uv[C[f, 0], 0] * lado - .5, uv[C[f, 0], 1] * lado - .5, uv[C[f, 1], 0] * lado - .5, uv[C[f, 1], 1] * lado - .5, uv[C[f, 2], 0] * lado - .5, uv[C[f, 2], 1] * lado - .5
        D = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(D) < 1e-9:
            continue
        for y in range(max(int(np.floor(min(y0, y1, y2) - borde)), 0), min(int(np.ceil(max(y0, y1, y2) + borde)), lado - 1) + 1):
            for x in range(max(int(np.floor(min(x0, x1, x2) - borde)), 0), min(int(np.ceil(max(x0, x1, x2) + borde)), lado - 1) + 1):
                a = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) / D
                b = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) / D
                c = 1 - a - b
                a2, b2, c2 = max(a, 0), max(b, 0), max(c, 0)
                l = a2 + b2 + c2
                a2, b2, c2 = a2 / l, b2 / l, c2 / l
                d = np.hypot(a2 * x0 + b2 * x1 + c2 * x2 - x, a2 * y0 + b2 * y1 + c2 * y2 - y)
                if d < lejos[y, x] and d <= borde:
                    lejos[y, x], quien[y, x], pesos[y, x, 0], pesos[y, x, 1] = d, f, a2, b2
    return quien, pesos


quien, pesos = pinta(uv, C, LADO, 1.5)
yy, xx = np.nonzero(quien >= 0)
f, w = C[quien[yy, xx]], pesos[yy, xx]
nueva = L[f[:, 0]] * w[:, :1] + L[f[:, 1]] * w[:, 1:2] + L[f[:, 2]] * (1 - w.sum(1, keepdims=True))
esc_v = np.array(m["prtScale"], np.float32).reshape(8, 3)
hojas = np.stack([np.asarray(Image.open(DE + "driver_prt%d.avif" % k).convert("RGB")) for k in range(8)]).astype(np.float32) / 255
vieja = (hojas[:, yy, xx] ** 2 * esc_v[:, None]).transpose(1, 0, 2).reshape(len(yy), 24)
de = np.array([k for k, _ in clase])[quien[yy, xx]]
sv, sn = vieja.sum(1), nueva.sum(1)
for k in CLARO:
    i = de == k
    di("%-7s puntos %7d  vieja p10 %.3f p50 %.3f p90 %.3f   nueva p10 %.3f p50 %.3f p90 %.3f" % (k, i.sum(), *np.percentile(sv[i], [10, 50, 90]), *np.percentile(sn[i], [10, 50, 90])))
np.savez(OBRA + "piloto/luz.npz", L=L, yy=yy.astype(np.int16), xx=xx.astype(np.int16), sv=sv, sn=sn)
if "mira" in sys.argv:
    sys.exit(0)

# ---------------------------------------------------------------- se junta: de dónde viene la luz lo dice la cuenta nueva; las arrugas, la suya, sin dejar que se aparte mucho de lo que toca aquí
medida = np.clip(sv, .55 * sn, 1.7 * sn + .004)
mezcla = nueva * (medida / np.maximum(sn, 1e-6))[:, None]
# cuero blanco: se alumbra a sí mismo más de lo que dan tres rebotes. Sin eso, la yema del pulgar, que mira al regazo, parece un aro hueco
GUANTE = .15
mezcla += np.where(de == "gloves", np.maximum(GUANTE - medida, 0) * .75, 0)[:, None] / 24
di("puntos que suben a más del doble: %.1f %%   que bajan a menos de la mitad: %.1f %%" % ((medida > 2 * sv).mean() * 100, (medida < .5 * sv).mean() * 100))
nueva_escala = np.maximum(np.percentile(mezcla[::7], 99.9, axis=0) * 1.15, 1e-4)
salen = hojas * np.sqrt(esc_v / nueva_escala.reshape(8, 3))[:, None, None]    # lo que no toca nadie, igual que estaba
for k in range(8):
    salen[k][yy, xx] = np.sqrt(mezcla[:, k * 3:k * 3 + 3] / nueva_escala[k * 3:k * 3 + 3])
salen = np.clip(salen, 0, 1)
for k in range(8):
    Image.fromarray(np.round(salen[k] * 255).astype(np.uint8)).save(SALE + "driver_prt%d.avif" % k, quality=84, subsampling="4:4:4", speed=7)
# las escalas, en los dos paquetes del conductor: el que se carga y el abierto
f = SALE + "driver.pack"
d = open(f, "rb").read()
l = int.from_bytes(d[4:8], "little")
h = json.loads(d[8:8 + l])
h["meta"]["prtScale"] = [round(float(x), 6) for x in nueva_escala]
j = json.dumps(h, separators=(",", ":"), ensure_ascii=False).encode()
j += b" " * ((8 - (8 + len(j)) % 8) % 8)
resto = d[8 + l:]
assert (8 + l) % 8 == (8 + len(j)) % 8 or not resto, "el cuerpo del paquete tiene que empezar en múltiplo de 8"
open(f + ".nuevo", "wb").write(d[:4] + len(j).to_bytes(4, "little") + j + resto)
os.replace(f + ".nuevo", f)
di("escalas", h["meta"]["prtScale"])
