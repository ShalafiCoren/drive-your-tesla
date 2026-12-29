"""Paso 2: junta el modelo de Tesla, la chapa alisada y las ruedas en una sola lista de piezas con los nombres del juego.

    python -I pipeline/tesla/piezas.py

Lee obra_coche/modelo.npz (lee_modelo.py, por modelo.py), fuente_coche/chapa.npz y ruedas.npz. Deja obra_coche/piezas.npz: V, N, W (plantilla del vinilo), M (hoja de colores), F y G (grupo de cada triángulo), y la tabla de grupos en JSON.
Un grupo = lo que se dibuja junto: nodo, clase de dibujo, nombre y cuánto se puede simplificar."""
import sys

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

import alisa
from modelo import GIROS, INDICE, busca, islas, trozo

chapa, ruedas = np.load(FUENTE + "chapa.npz"), np.load(FUENTE + "ruedas.npz")

grupos, lote = {}, {k: [] for k in "VNWMFG"}
cuantos = 0


def mete(P, N, F, nodo, clase, nombre, mat, W=None, M=None, fino="moldura", **x):
    """Añade una pieza a su grupo. `fino`: con qué cuidado se simplifica (niveles.mjs)."""
    global cuantos
    if not len(F):
        return
    F, P, N, *r = compacta(np.asarray(F), np.asarray(P, float), np.asarray(N, float), *([W] if W is not None else []), *([M] if M is not None else []))
    W = r.pop(0) if W is not None else np.zeros((len(P), 2))
    M = r.pop(0) if M is not None else np.tile(cuadro(mat), (len(P), 1))
    k = (nodo, clase, nombre)
    if k not in grupos:
        grupos[k] = dict(id=len(grupos), nodo=nodo, clase=clase, nombre=nombre, fino=fino, **x)
    g = grupos[k]["id"]
    for q, a in zip("VNWMFG", (P, unitario(N), W, M, F + cuantos, np.full(len(F), g))):
        lote[q].append(a)
    cuantos += len(P)


NODO = {}
for x in INDICE:
    n = x["nodo"]
    lado = {"L": "l", "R": "r"}
    if n.startswith(("Door", "Window_", "Mirror_")):
        q = n.split("_")[1]
        NODO[n] = "door_f" + lado[q] if n.startswith("Mirror_") else "door_%s%s" % ({"F": "f", "R": "r"}[q[1]], lado[q[0]])
    elif n.startswith("Hood"):
        NODO[n] = "bonnet"
    elif n in ("Trunk", "Lights_Trunk", "Lights_Glass_Trunk", "Lights_Trunk_Glass", "Trunk_Card", "Plate_US"):
        NODO[n] = "boot"
    else:
        NODO[n] = "body"

# ---------------------------------------------------------------- la chapa: los triángulos finos de chapa.npz, cada uno en el nodo del que salió
for mat in ("Paint", "PaintRough"):
    ks = busca(mat=mat)
    cen = np.concatenate([trozo(i)[0][trozo(i)[4]].mean(1) for i in ks])
    de = np.concatenate([np.full(len(trozo(i)[4]), i) for i in ks])
    P, N, F = de_blend(chapa[mat + "_p"]), de_blend(chapa[mat + "_n"], False), chapa[mat + "_f"].astype(np.int64)
    W = chapa[mat + "_v"].astype(float) * [1, -1] + [0, 1]
    n0 = len(F) // 16                                                       # cada triángulo del modelo se partió en 16, siempre en el mismo orden
    i0 = np.arange(n0)                                                      # sus tres esquinas de siempre: el primer punto del hijo 0, el segundo del 1 y el tercero del 2, dos veces
    c0 = (P[F[i0, 0]] + P[F[i0 + 5 * n0, 1]] + P[F[i0 + 10 * n0, 2]]) / 3
    d, j = cKDTree(cen).query(c0)
    assert d.max() < 1e-3, d.max()
    sube = np.linalg.norm(P[F].mean(1).reshape(16, n0, 3).mean(0) - c0, axis=1)
    di(mat, 'curva añadida al partir: p99 %.2f mm, máximo %.1f mm' % (np.percentile(sube, 99) * 1e3, sube.max() * 1e3))
    nodo = np.array([NODO[INDICE[i]["nodo"]] for i in de])[j]
    nodo = np.tile(nodo, 16)
    for n in np.unique(nodo):
        mete(P, N, F[nodo == n], n, "paint", "chapa", "chapa", W=W, fino="chapa")
    di(mat, "a", np.round(d.max() * 1000, 2), "mm como mucho:", {n: int((nodo == n).sum()) for n in np.unique(nodo)})


# ---------------------------------------------------------------- cristales: la hoja de fuera, alisada igual que la chapa
def al_borde(P, F):
    """Distancia de cada punto al borde de su cristal, en metros."""
    u, q = np.unique(np.round(P, 5), axis=0, return_inverse=True)
    f = q.ravel()[F]
    a = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
    a, n = np.unique(a, axis=0, return_counts=True)
    a = a[n == 1]
    k = np.linspace(0, 1, 5)[:, None, None]
    return cKDTree((u[a[:, 0]] * (1 - k) + u[a[:, 1]] * k).reshape(-1, 3)).query(P)[0]


def cristal(ks, nodo, nombre, tinte, fuera, cual=None, luna=None, negro=.03):
    P, N, _, _, F = [np.concatenate(a) if j < 4 else a for j, a in enumerate(zip(*[trozo(i) for i in ks]))]
    s = np.cumsum([0] + [len(trozo(i)[0]) for i in ks])
    F = np.concatenate([f + s[i] for i, f in enumerate(F)])
    g = normales(P, F)
    F = F[((g * fuera(P[F].mean(1))).sum(1) > .15) & ((g * N[F].mean(1)).sum(1) > 0)]
    if cual is not None:
        F = F[cual(P[F].mean(1))]
    F, P, N = compacta(F, P, N)
    U = np.zeros((len(P), 2))
    dato = np.arange(len(P))
    P, N, U, _, F = alisa.parte(P, N, U, U, F, False)
    N, mov = alisa.alisa(P, N, F, dato)
    P, N, U, _, F = alisa.parte(P, N, U, U, F, False)
    di("cristal", nodo, nombre, len(F), "las normales giran p99 %.2f grados" % np.percentile(mov, 99))
    if tinte == "techo_negro":                                              # desde fuera no se ve nada a través: sólido, y así escribe su profundidad
        mete(P, N, F, nodo, "opaque", nombre, tinte, fino="cristal")
        return
    M = None
    if luna:
        d = al_borde(P, F)
        y = P[:, 1]
        M = en_hoja(LUNAS[luna], np.clip((d - negro) / .03, 0, 1), (y.max() - y) / np.ptp(y))
    mete(P, N, F, nodo, "glass", nombre, tinte, M=M, fino="cristal", tint=[MATERIALES[tinte][3]] * 3)


afuera = lambda c: unitario(c * [1, 0, .35] - [0, 0, .25])
arriba = lambda c: np.tile([0, 0, 1.], (len(c), 1))
for q in ("LF", "RF"):
    cristal(busca("Window_" + q, ESTE["lunas"]), NODO["Window_" + q], "luna_delantera", "luna_delantera", afuera)
for q in ("LR", "RR"):
    cristal(busca("Window_" + q, ESTE["lunas"]), NODO["Window_" + q], "luna_trasera", "luna_trasera", afuera)
cristal(busca("Windows_Top", "Glass_Fade"), "body", "parabrisas", "parabrisas", arriba, luna="parabrisas")
cristal(busca("Windows_Top", "Glass_Tinted_Fade"), "body", "techo", "techo_negro", arriba, cual=lambda c: c[:, 1] > -.6325)
cristal(busca("Windows_Top", "Glass_Tinted_Fade"), "body", "luneta", "techo_cristal", arriba, cual=lambda c: c[:, 1] <= -.6325, luna="luneta", negro=.035)
cristal(busca("Windows_Top", "Glass_Tinted"), "body", "costado", "costado", afuera)

# ---------------------------------------------------------------- molduras y demás piezas negras de fuera
LISTA = {"Exterior": "moldura", "Exterior_Fade": "moldura", "ExteriorFade": "moldura", "Mirror": "espejo", "Rubber": "goma_junta", "Chargeport": "plastico"}
FUERA = {"Body", "Bumper_F_Base", "Bumper_R_Base", "ChargeCap", "ChargeCap_Right", "Chargeport1", "Door_LF", "Door_LR", "Door_RF", "Door_RR", "Hood", "Mirror_L", "Mirror_R", "Trunk", "Trunk_Bracket1", "Trunk_Bracket2", "Windows_Top",
         "Charge_Cap", "Charge_Cap_Right", "Chargeport_1", "Door_LF_Mirror", "Door_RF_Mirror", "Lights_Glass"}
for i in busca(FUERA, list(LISTA)):
    x = INDICE[i]
    P, N, _, _, F = trozo(i)
    n, mat = NODO[x["nodo"]], x["material"]
    if x["nodo"].endswith("_Mirror"):                                       # el cristal del retrovisor viene con su carcasa: es el plano grande que mira hacia atrás
        k = (normales(P, F) * [-.419 * np.sign(P[:, 0].mean()), -.907, .040]).sum(1) > .998
        assert .015 < area(P, F[k]).sum() < .025, area(P, F[k]).sum()
        mete(P, N, F[k], n, "mirror", "espejo", "cromo", fino="moldura")
        F = F[~k]
    if x["nodo"] in ("Hood", "Trunk") and COCHE:                            # aquí el capó trae también lo de debajo, que no se ve: del morro y de la cola solo se coge la T
        F = F[P[F].mean(1) @ [0, 1, 1] > 2.76 if x["nodo"] == "Hood" else P[F].mean(1)[:, 2] > .85]
    if mat == "Mirror":
        mete(P, N, F, n, "mirror", "espejo", "cromo", fino="moldura")
    elif x["nodo"] in ("Hood", "Trunk"):                                    # la T del morro y las letras de atrás
        mete(P, N, F, n, "opaque", "letras", "letras", fino="letras")
    elif mat in ("Exterior_Fade", "ExteriorFade"):
        mete(P, N, F, n, "opaque", "franja", "negro", fino="moldura")
    else:
        mete(P, N, F, n, "opaque", "molduras", LISTA[mat], fino="moldura")

# ---------------------------------------------------------------- faros y pilotos: su material, separado por islas. Cuál es cada una lo dicen los puntos de coches.py
sueltas = []
for i in busca(mat=ESTE["luz"]):
    P, N, _, _, F = trozo(i)
    c = islas(P, F, ESTE["luz_por_sitio"])
    for k in np.unique(c)[np.argsort([F[c == k].min() for k in np.unique(c)])]:
        sueltas.append((i, P, N, F[c == k], P[F[c == k]].mean(1)))
quien = {}
for k, (p, _) in ESTE["luces"].items():
    for lado in (1, -1):
        q = np.array(p) * [lado, 1, 1]
        d = [np.linalg.norm(x[4] - q, axis=1).min() if j not in quien else 9 for j, x in enumerate(sueltas)]
        j = int(np.argmin(d))
        if d[j] > .06 and COCHE:                                            # la que va en el centro no tiene pareja
            continue
        quien[j] = k
        di("  %-13s %+d a %.4f m, %d caras, nodo %s" % (k, lado, d[j], len(sueltas[j][3]), INDICE[sueltas[j][0]]["nodo"]))
for j, (i, P, N, F, _) in enumerate(sueltas):
    n = NODO[INDICE[i]["nodo"]]
    if j in quien:
        clase, nombre, mat, luz = ESTE["luces"][quien[j]][1]
        mete(P, N, F, n, clase, nombre, mat, fino="luz", **({"light": luz} if luz else {}))
    elif P[F].mean((0, 1))[1] < -2.2 and P[F].mean((0, 1))[2] < .45:         # los dos catadióptricos del paragolpes
        mete(P, N, F, n, "opaque", "catadioptrico", "reflex", fino="luz")
    else:
        mete(P, N, F, n, "opaque", "molduras_luz", "faro_marco" if P[F].mean((0, 1))[1] > 0 else "piloto_marco", fino="luz")
for i in busca(mat="Glass_Lights"):                                         # los cristales de faros y pilotos: solo la cara de fuera
    P, N, _, _, F = trozo(i)
    F = F[(normales(P, F) * unitario(P[F].mean(1) * [1, 1, 0] + [0, 0, .3])).sum(1) > 0]
    for delante in (True, False):
        k = (P[F].mean(1)[:, 1] > 0) == delante
        mete(P, N, F[k], NODO[INDICE[i]["nodo"]], "glass", "cristal_faro" if delante else "cristal_piloto", "cristal_faro" if delante else "cristal_piloto", fino="luz", tint=[MATERIALES["cristal_faro" if delante else "cristal_piloto"][3]] * 3)

# ---------------------------------------------------------------- lo de dentro, para verlo por los cristales
DENTRO = ESTE["dentro"]
AUTO = {"Interior_Body", "Dashboard", "Dashboard_Decor", "Center_Console", "Seat_R_Color", "Seat_Bottom_LF", "Seat_Bottom_RF", "Seat_Bottom_LF_Color", "Seat_Bottom_RF_Color", "Seat_Top_LF", "Seat_Top_RF", "Seat_Top_LF_Color", "Seat_Top_RF_Color", "Stalk", "Screen_Front", "Screen_Rear", "Steering_Wheel_Standard"} | {x["nodo"] for x in INDICE if x["nodo"].startswith("Doorcard")}
def asiento_del_conductor(P, N, F, respaldo):
    """Regula el asiento a quien se sienta en él (piloto.py), como en el coche de verdad: 10 cm más bajo, el respaldo más derecho y pegado a su espalda, y el reposacabezas detrás del casco."""
    P, N = P.copy(), N.copy()
    P[:, 2] -= .10
    if respaldo:
        n = len(P)
        c = connected_components(coo_matrix((np.ones(len(F) * 2), (F[:, [0, 1]].ravel(), F[:, [1, 2]].ravel())), (n, n)), directed=False)[1]
        abajo = np.full(c.max() + 1, 9.0)
        np.minimum.at(abajo, c, P[:, 2])
        cabeza = abajo[c] > .90                                             # son dos trozos, la almohadilla (.931) y la tapa de atrás (.975): los dos van detrás del casco
        k = .199
        P[:, 1] += np.where(cabeza, -.058, -.07 + k * (P[:, 2] - .343))
        N[~cabeza, 2] -= k * N[~cabeza, 1]
        N = unitario(N)
        di("asiento del conductor: %d puntos, %d del reposacabezas" % (n, cabeza.sum()))
    return P, N


for i in busca(AUTO):
    x = INDICE[i]
    P, N, _, _, F = trozo(i)
    if x["nodo"].startswith("Seat_") and "_LF" in x["nodo"]:
        P, N = asiento_del_conductor(P, N, F, "Top" in x["nodo"])
    n = "rim" if x["nodo"] == "Steering_Wheel_Standard" else NODO[x["nodo"]]
    if x["material"] == "Front_Screen":                                     # mira al conductor: u crece hacia la derecha del coche, v hacia abajo
        k = np.stack([P[:, 0], -P[:, 2]], 1)
        di("pantalla del centro", np.round([P.min(0), P.max(0)], 3).tolist())
        mete(P, N, F, n, "lamp", "dentro_pantalla", None, M=en_hoja(PANTALLA, *((k - k.min(0)) / np.ptp(k, 0)).T), fino="dentro", light="pantalla")
    elif x["material"] in ("Mirror_Fade", "MirrorFade"):                    # el retrovisor de dentro
        mete(P, N, F, n, "mirror", "dentro_espejo", "cromo", fino="luz", light="pantalla")
    elif x["material"] == "LED_Strip":                                      # la tira de luz que rodea el interior
        mete(P, N, F, n, "lamp", "dentro_tira", "negro", fino="luz", light="ambiente")
    elif x["material"] == "Rear_Screen":
        mete(P, N, F, n, "opaque", "dentro_pantalla", "negro", fino="dentro")
    elif x["material"] in DENTRO:                                           # «pieza/material» manda sobre «material»
        mete(P, N, F, n, "opaque", "dentro", DENTRO.get(x["nodo"] + "/" + x["material"], DENTRO[x["material"]]), fino="dentro")
    else:
        di("sin material:", x["nodo"], x["material"], x["tri"])

# ---------------------------------------------------------------- tercera luz de freno, detrás de la luneta, si el modelo no la trae
if ESTE["freno_alto"]:
    L = np.concatenate([a for a, g in zip(lote["V"], lote["G"]) if g[0] == grupos[("body", "glass", "luneta")]["id"]])
    L = L[np.abs(L[:, 0]) < .03]
    alto = lambda y: np.interp(y, np.sort(L[:, 1]), L[np.argsort(L[:, 1]), 2])
    P = np.array([[x, y, alto(y) - .022] for y in ESTE["freno_alto"] for x in np.linspace(-.15, .15, 9)])
    F = np.array([t for i in range(8) for t in ((i, i + 9, i + 10), (i, i + 10, i + 1))])
    if normales(P, F)[:, 2].mean() < 0:
        F = F[:, ::-1]
    mete(P, np.repeat(normales(P, F)[:1], len(P), 0), F, "body", "lamp", "freno_alto", "piloto", fino="luz", light="tercera")


# ---------------------------------------------------------------- ruedas: una por lado, la misma delante y detrás. La goma se estira entre la pestaña y el suelo para cada tamaño
def rueda(q, tam):
    """Partes que giran, centradas en el buje y mirando a +X, ya a la medida real."""
    rl, rg = TAMANOS[tam]
    L0, G0 = .2642, .3447                                                   # pestaña y goma del modelo del que salen
    sal = {}
    for parte in ("goma", "llanta", "aspas", "tapa", "barril", "disco"):
        P, N, F = ruedas["%s_%s_p" % (q, parte)].astype(float), ruedas["%s_%s_n" % (q, parte)].astype(float), ruedas["%s_%s_f" % (q, parte)].astype(np.int64)
        r = np.hypot(P[:, 1], P[:, 2])
        if parte == "disco":
            k = np.full(len(r), RADIO / G0)
        else:                                                               # de 0 a la pestaña crece todo por igual; de la pestaña al suelo, el flanco se reparte
            k = np.where(r < L0, rl / L0, (rl + (np.minimum(r, G0 + .002) - L0) * (rg - rl) / (G0 - L0)) / np.maximum(r, 1e-6))
        P = P * np.stack([np.full(len(r), ANCHO / .147), k, k], 1)
        g = np.zeros_like(P)                                                # las normales de verdad salen de la malla estirada
        n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
        sal[parte] = [P, unitario(N * [.147 / ANCHO, 1, 1]), F]
    return sal


for lado, q, giro in (("l", "di", [-1, -1, 1]), ("r", "di", [1, 1, 1])):    # las dos salen de la misma: la izquierda, girada media vuelta
    c = np.array(RUEDAS["f" + lado])
    for tam in TAMANOS:
        for parte, (P, N, F) in rueda(q, tam).items():
            if parte == "disco" and tam != MANDA:
                continue
            mat = parte
            nombre = "goma" if parte == "goma" else "disco" if parte == "disco" else "llanta"
            x = {} if parte == "disco" else {"rueda": tam}
            M = np.where((np.hypot(P[:, 1], P[:, 2]) < .098)[:, None], cuadro("disco_centro"), cuadro("disco")) if parte == "disco" else None       # el plato del centro, más oscuro que la pista
            mete(P * giro + c, N * giro, F, "wheel_f" + lado, "opaque", nombre + ("" if parte == "disco" else "_" + tam), mat, M=M, fino={"goma": "goma", "disco": "disco"}.get(parte, "llanta"), **x)
for k, c in RUEDAS.items():                                                 # lo que no gira: pinza
    q = {"f": "d", "r": "t"}[k[0]] + "i"
    P, N, F = ruedas[q + "_pinza_p"].astype(float), ruedas[q + "_pinza_n"].astype(float), ruedas[q + "_pinza_f"].astype(np.int64)
    s = RADIO / .3447
    P = P * [ANCHO / .147, s, s]
    giro = [-1, -1, 1] if k[1] == "l" else [1, 1, 1]
    if k[1] == "r":                                                         # la pinza no se gira media vuelta: es un espejo, para que siga del mismo lado del eje
        P, N, F, giro = P * [1, -1, 1], N * [1, -1, 1], F[:, ::-1], [1, 1, 1]
    for tams, mat, cola in ESTE["pinzas"]:
        mete(P * giro + np.array(c), N * giro, F, "hub_" + k, "opaque", "pinza" + cola, mat, fino="disco", **({"rueda": ",".join(tams)} if tams else {}))


# ---------------------------------------------------------------- matrículas: 520 x 110 mm con su marco negro, curvadas como el paragolpes
def matricula(nodo, nombre, delante):
    """La cara mira a +Y delante y a -Y detrás. u crece hacia la derecha de quien la mira."""
    w, h, marco, fondo = .52, .11, .007, .016 if delante else .022
    us = np.concatenate([[-w / 2 - marco], np.linspace(-w / 2, w / 2, 25), [w / 2 + marco]])
    vs = np.array([-h / 2 - marco, -h / 2, h / 2, h / 2 + marco])
    s = -1 if delante else 1                                                # la derecha de quien mira
    y, curva, tumba, z = ESTE["placas"]["delante" if delante else "detras"]
    pone = lambda u, v: (s * u, y + curva * u * u + tumba * v, z + v)
    U, Vv = np.meshgrid(us, vs)
    P = np.stack([np.broadcast_to(np.asarray(k, float), U.shape) for k in pone(U, Vv)], -1).reshape(-1, 3)
    n = len(us)
    i = np.arange((len(vs) - 1) * n).reshape(-1, n)[:, :-1].ravel()
    F = np.concatenate([np.stack([i, i + 1, i + n + 1], 1), np.stack([i, i + n + 1, i + n], 1)])
    fuera = np.array([0, 1. if delante else -1., 0])
    if (normales(P, F) @ fuera).mean() < 0:
        F = F[:, ::-1]
    N = np.zeros_like(P)
    for k in range(3):
        np.add.at(N, F[:, k], np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]))
    N = unitario(N)
    c = np.stack([U.ravel(), Vv.ravel()], 1)
    dentro = (np.abs(c[F].mean(1)) < [w / 2, h / 2]).all(1)
    M = en_hoja(MATRICULA, c[:, 0] / w + .5, .5 - c[:, 1] / h)
    mete(P, N, F[dentro], nodo, "opaque", nombre, None, M=M, fino="matricula")
    mete(P, N, F[~dentro], nodo, "opaque", nombre, "matricula_canto", fino="matricula")
    borde = np.concatenate([np.arange(n), np.arange(1, len(vs)) * n + n - 1, (len(vs) - 1) * n + np.arange(n - 2, -1, -1), np.arange(len(vs) - 2, 0, -1) * n])
    A, B = P[borde], P[np.roll(borde, -1)]
    q = np.stack([A, B, B - fuera * fondo, A - fuera * fondo], 1).reshape(-1, 3)
    k = np.arange(len(borde)) * 4
    F = np.concatenate([np.stack([k, k + 1, k + 2], 1), np.stack([k, k + 2, k + 3], 1)])
    g = np.repeat(normales(q, F[: len(k)]), 4, 0)
    if (g * (q - P.mean(0)) * [1, 0, 1]).sum(1).mean() < 0:
        F, g = F[:, ::-1], -g
    mete(q, g, F, nodo, "opaque", nombre, "matricula_canto", fino="matricula")


matricula("body", "matricula_delante", True)
matricula("boot", "matricula_detras", False)

# ---------------------------------------------------------------- puntos para doblarse
def parte_largas(V, N, W, M, F, G, cuales, largo):
    """Parte por la mitad las aristas de más de `largo` metros de esos grupos, y todas las caras que las comparten, hasta que no queda ninguna.
    Sin puntos en medio, una moldura no puede seguir a la chapa cuando un golpe la dobla (src/tesla/golpes.ts). Los puntos nuevos caen en la misma recta: con el coche entero no se nota."""
    for _ in range(8):
        k = np.isin(G, cuales)
        f, g = F[k], G[k]
        u, cual = np.unique(np.sort(np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2), 1), axis=0, return_inverse=True)      # aristas 01, 12 y 20 de cada cara
        larga = np.linalg.norm(V[u[:, 0]] - V[u[:, 1]], axis=1) > largo
        if not larga.any():
            break
        a, b = u[larga].T
        nuevo = np.full(len(u), -1)
        nuevo[larga] = len(V) + np.arange(len(a))
        m = nuevo[cual.reshape(-1, 3)]
        V, N, W, M = np.concatenate([V, (V[a] + V[b]) / 2]), np.concatenate([N, unitario(N[a] + N[b])]), np.concatenate([W, (W[a] + W[b]) / 2]), np.concatenate([M, (M[a] + M[b]) / 2])
        # se gira cada cara para que las aristas partidas sean las primeras
        cuantas = (m >= 0).sum(1)
        gira = np.where(cuantas == 1, (m >= 0).argmax(1), np.where(cuantas == 2, ((m < 0).argmax(1) + 1) % 3, 0))
        o = (gira[:, None] + np.arange(3)) % 3
        f, m = np.take_along_axis(f, o, 1), np.take_along_axis(m, o, 1)
        (p, q, r), (x, y, w) = f.T, m.T
        trozos = {0: [(p, q, r)], 1: [(p, x, r), (x, q, r)], 2: [(x, q, y), (p, x, y), (p, y, r)], 3: [(p, x, w), (x, q, y), (w, y, r), (x, y, w)]}
        nf, ng = [F[~k]], [G[~k]]
        for c, t in trozos.items():
            e = cuantas == c
            for cara in t:
                nf.append(np.stack([v[e] for v in cara], 1))
                ng.append(g[e])
        F, G = np.concatenate(nf), np.concatenate(ng)
    return V, N, W, M, F, G


def redondea(V, N, W, M, F, G, cuales):
    """Parte en cuatro las caras de `cuales` (una marca por cara) y lleva cada punto nuevo a la curva que piden las normales de sus extremos: los asientos y el volante dejan de tener esquinas en el contorno.
    En una arista viva, o junto a una cara que no se parte, el punto nuevo se queda en la recta: no se abren rendijas."""
    P = np.unique(np.round(V / 2e-5).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    f = F[cuales]
    e = np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2)                      # aristas 01, 12 y 20 de cada cara
    u, cual = np.unique(np.sort(e, 1), axis=0, return_inverse=True)
    todas = np.stack([F, np.roll(F, -1, 1)], 2).reshape(-1, 2)
    todas = np.where((P[todas[:, :1]] > P[todas[:, 1:]]), todas[:, ::-1], todas)
    sitio, de = np.unique(P[todas], axis=0, return_inverse=True)
    de = de.ravel()
    dura = np.zeros(len(sitio), bool)
    dura[de[np.repeat(~cuales, 3)]] = True
    for lado in (0, 1):
        n = N[todas[:, lado]]
        media = np.stack([np.bincount(de, n[:, k], len(sitio)) for k in range(3)], 1) / np.bincount(de, minlength=len(sitio))[:, None]
        dura |= np.linalg.norm(media, axis=1) < .9995                           # las caras de los dos lados no están de acuerdo: arista viva
    clave = lambda q: q[:, 0].astype(np.int64) * (P.max() + 1) + q[:, 1]
    o = np.where((P[u[:, :1]] > P[u[:, 1:]]), u[:, ::-1], u)
    blanda = ~dura[np.searchsorted(clave(sitio), clave(P[o]))]
    a, b = u.T
    m = (V[a] + V[b]) / 2
    curva = lambda k: -((m - V[k]) * N[k]).sum(1, keepdims=True) * N[k]
    nuevo = m + np.where(blanda[:, None], .25 * (curva(a) + curva(b)), 0)
    i = len(V) + cual.reshape(-1, 3)
    (p, q, r), (x, y, w) = f.T, i.T
    di("redondeadas %d caras; el punto que más se mueve, %.2f mm; aristas vivas %.1f %%" % (cuales.sum(), 1000 * np.linalg.norm(nuevo - m, axis=1).max(), 100 * (~blanda).mean()))
    return (np.concatenate([V, nuevo]), np.concatenate([N, unitario(N[a] + N[b])]), np.concatenate([W, (W[a] + W[b]) / 2]), np.concatenate([M, (M[a] + M[b]) / 2]),
            np.concatenate([F[~cuales], *[np.stack(t, 1) for t in ((p, x, w), (x, q, y), (w, y, r), (x, y, w))]]), np.concatenate([G[~cuales], *[G[cuales]] * 4]))


# ---------------------------------------------------------------- a disco
V, N, W, M = [np.concatenate(lote[k]) for k in "VNWM"]
F, G = np.concatenate(lote["F"]), np.concatenate(lote["G"])
antes = len(F), area(V, F).sum()
quietas = ("wheel", "hub", "rim")
V, N, W, M, F, G = parte_largas(V, N, W, M, F, G, [x["id"] for x in grupos.values() if x["fino"] in ("moldura", "cristal", "luz") and not x["nodo"].startswith(quietas) and not x["nombre"].startswith("dentro")], .07)
V, N, W, M, F, G = parte_largas(V, N, W, M, F, G, [x["id"] for x in grupos.values() if x["nombre"] == "dentro" and x["nodo"].startswith("door")], .10)
c, k = V[F].mean(1), np.floor(M[F[:, 0]] * (64, 32)).astype(int) @ (1, 64)
V, N, W, M, F, G = redondea(V, N, W, M, F, G, np.isin(G, [x["id"] for x in grupos.values() if x["nombre"] == "dentro"]) & ((np.isin(k, (24, 25)) & (c[:, 1] > -.80) & (np.abs(c[:, 0]) > .10)) | (k == 34)))
di("caras partidas para que las molduras se doblen: de %d a %d; el área cambia %.6f %%" % (antes[0], len(F), 100 * abs(area(V, F).sum() / antes[1] - 1)))
g = normales(V, F)
mal = (g * N[F].mean(1)).sum(1) < 0
T = sorted(grupos.values(), key=lambda x: x["id"])
for x in T:
    k = G == x["id"]
    x["tri"] = int(k.sum())
    di("%3d %-9s %-7s %-18s %7d triángulos, al revés %5.2f %%, área %.3f m2" % (x["id"], x["nodo"], x["clase"], x["nombre"], k.sum(), 100 * mal[k].mean(), area(V, F[k]).sum()))
np.savez(OBRA + "piezas.npz", V=V, N=N, W=W, M=M, F=F, G=G, grupos=json.dumps(T, ensure_ascii=False), giros=json.dumps(GIROS))
di("total", len(F), "triángulos,", len(V), "puntos; caja", V.min(0).round(3), V.max(0).round(3))
