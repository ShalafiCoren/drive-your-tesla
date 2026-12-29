"""El modelo de Tesla ya leído (OBRA/modelo.npz, de lee_modelo.py), trozo a trozo. Lo usan chapa.py, piezas.py y traspaso.py.

Un trozo = un material de un nodo. En el coche de 2017 a 2023 el capó, el portón y las puertas de atrás llevan el nombre de material de las molduras («Exterior»): aquí se les cambia por «Paint», isla a isla, mirando cuánto ocupan en la plantilla del vinilo.
La chapa mal llamada ocupa entre 2,2 y 4,9 por ciento del lienzo y las molduras 0,03 o menos (tools/wrap/coches3d/chapa.js). En el de 2024 no hay ninguna."""
from comun import *
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

m = np.load(OBRA + "modelo.npz")
INDICE, GIROS = json.loads(str(m["indice"])), json.loads(str(m["giros"]))
CARAS = {}                                                                  # trozos partidos: número -> (el trozo del que sale, qué caras)


def trozo(i):
    """Puntos, normales, las dos plantillas (v hacia abajo) y caras."""
    de, f = CARAS.get(i, (i, None))
    q = [m["%d_%s" % (de, k)].astype(float if k != "f" else np.int64) for k in "pnuvf"]
    if f is not None:
        q[4], q[0], q[1], q[2], q[3] = compacta(q[4][f], *q[:4])
    return q


def busca(nodo=None, mat=None):
    return [i for i, x in enumerate(INDICE) if (nodo is None or x["nodo"] in ([nodo] if isinstance(nodo, str) else nodo)) and (mat is None or x["material"] in ([mat] if isinstance(mat, str) else mat))]


def ocupa(W, F):
    """Parte del lienzo que cubre cada cara en la plantilla; 0 si se sale."""
    t = W[F]
    a = np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1])) / 2
    return np.where(((t >= 0) & (t <= 1)).all((1, 2)), a, 0)


def islas(P, F, por_sitio=True):
    """Número de trozo suelto de cada cara. Se juntan por el sitio, porque la plantilla parte los puntos; o solo por el punto."""
    s = F if not por_sitio else np.unique(np.round(P / 1e-4).astype(np.int64), axis=0, return_inverse=True)[1].ravel()[F]
    return connected_components(coo_matrix((np.ones(len(s) * 2), (s[:, [0, 1]].ravel(), s[:, [1, 2]].ravel())), (s.max() + 1,) * 2), directed=False)[1][s[:, 0]]


for i in busca(mat=("Exterior", "ExteriorFade")):
    P, _, _, W, F = trozo(i)
    a = ocupa(W, F)
    if a.sum() < .01:
        continue
    c = islas(P, F)
    n = c.max() + 1
    lo, hi = np.full((n, 3), 9.), np.full((n, 3), -9.)
    np.minimum.at(lo, np.repeat(c, 3), P[F.ravel()])
    np.maximum.at(hi, np.repeat(c, 3), P[F.ravel()])
    es = ((np.bincount(c, a > 1e-9) > .15 * np.bincount(c)) & ((hi - lo).max(1) > .35))[c]      # las islas que están en la plantilla, con su doblez y su revés. El tirador de la puerta también tiene sitio en ella, pero es una pieza negra de 20 cm
    x = INDICE[i]
    for mat, f in (("Paint", es), (x["material"], ~es)):
        if f.any():
            CARAS[len(INDICE)] = (i, f)
            INDICE.append(dict(x, material=mat, tri=int(f.sum())))
    INDICE[i] = dict(x, material="repartido", nodo="")
    di("%s: %d caras de chapa que venían como %s, y %d de lo demás" % (x["nodo"], es.sum(), x["material"], (~es).sum()))
