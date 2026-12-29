"""Paso 3: la luz que el coche se quita a sí mismo, por punto y calculada en el procesador.

    python -I pipeline/tesla/luz.py [muestras 512] [dentro]          dentro = rehace solo los puntos del interior (1 minuto)

Lee obra_coche/piezas.npz, deja obra_coche/luz.npz:
  T (n, 24)  luz que llega desde cada una de las 24 direcciones del juego, con rebotes. Suma 1 en un punto al aire libre
  S (n, 24)  cuánto se ve del mundo hacia cada dirección, para los reflejos
  suelo      parte del cielo que el coche le quita al asfalto, en una rejilla: con ella se ajusta beside_shade
El suelo cuenta como lo ve la sonda (lobes 0-23, con lo de debajo del horizonte), menos lo que tapa el propio coche. Comparado con Cycles (obra_coche/cycles, 60.000 puntos, las 24 direcciones, 23-dic-2026): fuera de los bajos, Cycles da 0,994 veces esto."""
import sys
import time

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from scipy.sparse import coo_matrix, diags

import traza

MUESTRAS = int(sys.argv[1]) if len(sys.argv) > 1 else 512
SOLO_DENTRO = "dentro" in sys.argv[2:]
z = np.load(OBRA + "piezas.npz")
V, N, M, F, G, T_ = z["V"].astype(np.float32), z["N"].astype(np.float32), z["M"], z["F"], z["G"], json.loads(str(z["grupos"]))
n = len(V)

# ---------------------------------------------------------------- lo que estorba: todo menos los otros tamaños de rueda, con las de atrás incluidas
fuera = np.array([MANDA not in x.get("rueda", MANDA).split(",") for x in T_])
usa = ~fuera[G]
claro = {tuple(np.round(cuadro(k), 5)): float(np.dot(c[0], (.2126, .7152, .0722))) * (1 if not c[2] else .8) + .03 for k, c in MATERIALES.items()}
gm = np.array([claro.get(tuple(np.round(M[f[0]], 5)), .05) for f in F[usa]], np.float32)
cristal = np.array([x["tint"][0] if x["clase"] == "glass" else 0 for x in T_], np.float32)[G[usa]]
gm[np.array([x["clase"] == "paint" for x in T_])[G[usa]]] = .42
Fe, Ve = F[usa], V
delante = np.array([x["nodo"].startswith("wheel_f") for x in T_])[G[usa]]
atras = Fe[delante]                                                         # las ruedas de atrás son las de delante, 2,875 m más allá
u, inv = np.unique(atras, return_inverse=True)
Ve = np.concatenate([V, V[u] - np.array([0, 2 * EJE, 0], np.float32)])
Fe = np.concatenate([Fe, inv.reshape(-1, 3) + n])
gris, pasa = np.concatenate([gm, gm[delante]]), np.concatenate([cristal, cristal[delante]])
if os.path.exists(OBRA + "piloto/sombra.npz"):                              # el conductor, sentado (piloto.py): no recibe luz de aquí, pero se la quita al asiento y al salpicadero
    c = np.load(OBRA + "piloto/sombra.npz")
    Fe, Ve = np.concatenate([Fe, c["F"] + len(Ve)]), np.concatenate([Ve, c["V"]])
    gris, pasa = np.concatenate([gris, np.full(len(c["F"]), .10, np.float32)]), np.concatenate([pasa, np.zeros(len(c["F"]), np.float32)])
t = time.time()
esc = traza.Escena(Ve, Fe)
di("árbol de", len(Fe), "triángulos en %.1f s" % (time.time() - t))

# ---------------------------------------------------------------- qué caras tocan cada punto
o = np.argsort(F.ravel(), kind="stable")
caras = (o // 3).astype(np.int64)
ini = np.zeros(n + 1, np.int64)
np.add.at(ini, F.ravel() + 1, 1)
ini = np.cumsum(ini)
gv = np.zeros(n, int)
gv[F.ravel()] = np.repeat(G, 3)
eje = np.zeros((n, 4), np.float32)
for i, x in enumerate(T_):
    if x["nodo"].startswith("wheel_"):
        eje[gv == i] = (*RUEDAS[x["nodo"][-2:]], 1)
quien = ~fuera[gv]
# solo los puntos que hacen falta
sel = np.nonzero(quien)[0]
ini2 = np.zeros(n + 1, np.int64)
for_ = np.diff(ini) * quien
ini2[1:] = np.cumsum(for_)
caras2 = caras[np.repeat(quien, np.diff(ini))]


# las caras de la escena van con los puntos de la escena; las del punto, con F: se pasan las dos en una sola lista
def corre(muestras, pasa=pasa, quien=quien):
    t = time.time()
    ini2 = np.concatenate([[0], np.cumsum(np.diff(ini) * quien)]).astype(np.int64)
    caras2 = caras[np.repeat(quien, np.diff(ini))]
    P = Ve.astype(np.float32)
    k = len(Ve)
    Q = np.concatenate([N, np.zeros((k - n, 3))]).astype(np.float32)               # los de más solo estorban: nadie pregunta por su normal
    i2 = np.concatenate([ini2, np.full(k - n, ini2[-1], np.int64)])
    e2 = np.concatenate([eje, np.zeros((k - n, 4), np.float32)])
    # las caras que tocan cada punto se numeran detrás de las de la escena
    FF = np.concatenate([Fe, F]).astype(np.int64)
    r = traza.luz(*esc.datos, gris, pasa, P, Q, FF, i2, caras2 + len(Fe), e2, 5, np.zeros(1, np.float32), muestras, 3, np.float32(.08))
    di("luz de", quien.sum(), "puntos con", muestras, "muestras en %.1f s" % (time.time() - t))
    return r[0][:n], r[1][:n]


corre(1)
if SOLO_DENTRO:
    v = np.load(OBRA + "luz.npz")
    assert len(v["T"]) == n, "hay más o menos puntos que antes: hace falta la luz entera"     # si algo de dentro se ha movido de sitio, vale: la chapa casi no se entera
    T, S = v["T"], v["S"]
else:
    T, S = corre(MUESTRAS)
# ---------------------------------------------------------------- lo de dentro, aparte. El techo delantero es de cristal, aunque desde fuera se dibuje como una chapa negra, y de noche las lunas oscuras dejan ver más de lo que dice su ficha.
# S va aquí sin tinte: qué huecos ve cada punto. El sombreador le pone el tinte, y con ella sabe por dónde le entra cada farola (barrido, en car.wgsl)
DE_DENTRO = {"parabrisas": .62, "luna_delantera": .50, "luna_trasera": .34, "costado": .24, "luneta": .12, "techo": .12}
cual = np.array([DE_DENTRO.get(x["nombre"], 0) for x in T_], np.float32)[G[usa]]
cual = np.concatenate([cual, cual[delante], np.zeros(len(Fe) - len(cual) - delante.sum(), np.float32)]).astype(pasa.dtype)
den = np.array([x["nombre"].startswith("dentro") for x in T_])[gv]
Td = corre(256, np.where(cual > 0, cual, pasa).astype(pasa.dtype), den)[0]
Sd = corre(192, np.where(cual > 0, 1, pasa).astype(pasa.dtype), den)[1]
if not SOLO_DENTRO:
    T, S = np.where(den[:, None], Td, T), np.where(den[:, None], Sd, S)
for i, x in enumerate(T_):                                                  # los otros tamaños de rueda copian al que manda
    if fuera[i]:
        parte = x["nombre"].split("_")[0]
        q = next((j for j, y in enumerate(T_) if y["nodo"] == x["nodo"] and y["nombre"] in (parte, parte + "_" + MANDA) and not fuera[j]), None)
        a, b = np.nonzero(gv == i)[0], np.nonzero(gv == q)[0]
        assert len(a) == len(b), (x, len(a), len(b))
        T[a], S[a] = T[b], S[b]

# ---------------------------------------------------------------- un poco de alisado entre vecinos de la misma superficie: quita el grano sin mover las sombras
_, w = np.unique(np.concatenate([np.round(V / 1e-4), np.round(N * 6), gv[:, None]], 1).astype(np.int64), axis=0, return_inverse=True)
w = w.ravel()
m = w.max() + 1
c = np.bincount(w, minlength=m)[:, None]
junta = lambda A: np.stack([np.bincount(w, A[:, k], m) for k in range(A.shape[1])], 1) / c
E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
d = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1)
p = np.exp(-(d / .02) ** 2) * np.clip((N[E[:, 0]] * N[E[:, 1]]).sum(1), 0, 1) ** 16
A = coo_matrix((np.r_[p, p], (np.r_[w[E[:, 0]], w[E[:, 1]]], np.r_[w[E[:, 1]], w[E[:, 0]]])), (m, m)).tocsr()
A = diags(1 / (np.asarray(A.sum(1)).ravel() + 1.5)) @ (A + diags(np.full(m, 1.5)))
if SOLO_DENTRO:
    T1, S1, T, S = T, S, np.where(den[:, None], Td, 0), np.where(den[:, None], Sd, 0)
a, b = junta(T), junta(S)
for _ in range(2):
    a, b = A @ a, A @ b
T, S = np.maximum(a[w], 0).astype(np.float32), np.clip(b[w], 0, 1).astype(np.float32)
# ---------------------------------------------------------------- lo que mira al suelo recibe menos: de la calle mojada solo brilla lo que se ve de refilón, y justo debajo el asfalto está oscuro
baja = np.clip((-N[:, 2] - .25) / .5, 0, 1) * np.clip((.45 - V[:, 2]) / .12, 0, 1) * (eje[:, 3] == 0)
T *= (1 - .65 * baja * baja * (3 - 2 * baja))[:, None]
if SOLO_DENTRO:
    T, S = np.where(den[:, None], T, T1), np.where(den[:, None], S, S1)
ao = T.sum(1)
for i, x in enumerate(T_):
    k = gv == i
    x["luz"] = float(ao[k].mean())
di("luz media por grupo:", {x["nodo"] + "/" + x["nombre"]: round(x["luz"], 3) for x in T_ if not fuera[x["id"]]})

if SOLO_DENTRO:
    np.savez(OBRA + "luz.npz", T=T, S=S, suelo=v["suelo"], sx=v["sx"], sy=v["sy"], de=v["de"])
    sys.exit()
# ---------------------------------------------------------------- sombra en el suelo
x, y = np.meshgrid(np.linspace(-4.4, 4.4, 89), np.linspace(-6, 6, 121))
s = traza.suelo_tapado(*esc.datos, pasa, x.ravel(), y.ravel(), 1024).reshape(x.shape)
di("suelo: tapado como mucho", s.max(), "a 1 m del costado", s[60, np.argmin(np.abs(x[0] - 1.95))])
np.savez(OBRA + "luz.npz", T=T, S=S, suelo=s, sx=x[0], sy=y[:, 0], de=firma(z))
