"""Lo que comparten los pasos del coche: carpetas, medidas, materiales y cómo se reparte el dibujo de la hoja de colores."""
import json
import os
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
os.environ.setdefault("NUMBA_NUM_THREADS", "4")

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__)).replace("\\", "/")
JUEGO = os.path.dirname(os.path.dirname(AQUI))
CASA = JUEGO                                                                  # fuente_coche/ y obra_coche/ van dentro de la carpeta del programa (.gitignore)
COCHE = os.environ.get("COCHE", "")                                         # vacío: el Model 3 de 2024. «anterior»: el de 2017 a 2023. Cada uno tiene su fuente, su obra, sus medidas (coches.py) y su salida
de_este = lambda carpeta: carpeta + (COCHE + "/" if COCHE else "")
FUENTE, OBRA, SALE = de_este(CASA + "/fuente_coche/"), os.environ.get("TESLA_OBRA", de_este(CASA + "/obra_coche/")), os.environ.get("TESLA_SALE", JUEGO + "/public/assets/tesla%s/" % ("_" + COCHE if COCHE else ""))        # con TESLA_SALE se deja en otra carpeta y se mira con ?coche=
os.environ.setdefault("NUMBA_CACHE_DIR", OBRA + "numba")
sys.path.insert(0, JUEGO + "/pipeline/lib")
sys.path.insert(0, AQUI)
from coches import COCHES

ESTE = COCHES[COCHE]

# ---------------------------------------------------------------- medidas (metros, espacio del coche). Las mismas que src/tesla/medidas.ts: si cambia una, cambian las dos
EJE = 1.4375                                                                # mitad de la batalla (2,875)
BUJE = .332                                                                 # altura del buje con el coche quieto
VIA = .79                                                                   # mitad de la vía (1,580)
RADIO, ANCHO = .3353, .1175                                                 # goma: radio y mitad del ancho (235/40 R19)
RUEDAS = {"fl": (-VIA, EJE, BUJE), "fr": (VIA, EJE, BUJE), "rl": (-VIA, -EJE, BUJE), "rr": (VIA, -EJE, BUJE)}
TAMANOS, MANDA = ESTE["tamanos"], ESTE["manda"]                             # radio de la pestaña de la llanta y de la goma; y el tamaño que se dibuja si nadie elige


def de_blend(p, punto=True):
    """Del espacio del .blend (morro a -Y, izquierda +X) al del coche."""
    q = np.asarray(p, float) * [-1, -1, 1]
    return q - [0, .0625, .00766] if punto else q


def a_blend(p, punto=True):
    """Y al revés."""
    return (np.asarray(p, float) + ([0, .0625, .00766] if punto else 0)) * [-1, -1, 1]


# ---------------------------------------------------------------- materiales: color lineal, rugosidad, metal, laca. Cada uno es un cuadro de la hoja de colores
MATERIALES = {
    "chapa": ((.8, .8, .8), .3, 0, 1), "moldura": ((.0062, .0065, .0072), .34, 0, .55), "goma_junta": ((.018, .018, .019), .72, 0, 0), "plastico": ((.020, .020, .021), .58, 0, 0), "bajos": ((.010, .010, .011), .85, 0, 0),
    "faro_marco": ((.0085, .0087, .0095), .24, 0, .5), "faro_reflector": ((.40, .41, .43), .18, 1, 0), "dia": ((.34, .35, .37), .30, 0, .4), "dia_marco": ((.030, .031, .034), .26, .2, .4),
    "piloto_marco": ((.016, .0022, .0024), .20, 0, .8), "piloto": ((.13, .0045, .0055), .16, 0, .9), "reflex": ((.15, .0040, .0050), .22, 0, .9), "letras": ((.045, .047, .05), .28, .6, .4), "cromo": ((.62, .63, .65), .10, 1, 0), "rejilla": ((.006, .006, .0065), .55, 0, 0),
    "goma": ((.040, .040, .041), .60, 0, 0), "llanta": ((.27, .275, .285), .30, .9, .5), "aspas": ((.62, .625, .64), .25, 1, .6), "tapa": ((.40, .405, .415), .28, 1, .5), "barril": ((.20, .205, .212), .42, .9, 0), "disco": ((.47, .465, .455), .27, 1, 0), "disco_centro": ((.17, .17, .175), .5, .8, 0), "pinza": ((.17, .175, .185), .42, .4, .3), "pinza_roja": ((.42, .012, .010), .34, 0, .8),
    # interior: negro de serie, con su techo claro
    "asiento": ((.044, .044, .046), .62, 0, 0), "asiento_plastico": ((.030, .030, .031), .55, 0, 0), "salpicadero": ((.034, .034, .036), .66, 0, 0), "tela": ((.040, .040, .042), .85, 0, 0), "tela_gris": ((.075, .075, .078), .85, 0, 0), "techo": ((.30, .30, .29), .9, 0, 0), "moqueta": ((.028, .028, .029), .95, 0, 0), "cinturon": ((.030, .030, .032), .75, 0, 0), "aluminio": ((.25, .255, .26), .32, 1, 0), "grafito": ((.10, .10, .104), .35, .6, 0), "cuero": ((.042, .042, .044), .50, 0, 0), "negro": ((.0010, .0010, .0010), .6, 0, 0), "techo_negro": ((.0012, .0012, .0014), .5, 0, 1), "rojo": ((.20, .002, .002), .4, 0, 0),
    "matricula_canto": ((.0075, .0075, .008), .4, 0, .2),
    # cristales: el cuarto número es la parte de luz que dejan pasar (va en el alfa de la hoja)
    "luna_delantera": ((.0012, .0014, .0014), .03, 0, .50), "luna_trasera": ((.0009, .0010, .0010), .03, 0, .30), "parabrisas": ((.0012, .0015, .0015), .03, 0, .62), "techo_cristal": ((.0007, .0007, .0008), .03, 0, .055), "costado": ((.0008, .0008, .0009), .03, 0, .13), "cristal_faro": ((.0010, .0010, .0011), .03, 0, .93), "cristal_piloto": ((.0030, .0006, .0006), .03, 0, .86),
}
MATERIALES.update(ESTE["materiales"])                                       # al final: el sombreador conoce los de arriba por su número
CRISTALES = ("luna_delantera", "luna_trasera", "parabrisas", "techo_cristal", "costado", "cristal_faro", "cristal_piloto")
NOMBRES = list(MATERIALES)
# hoja de colores: 2048 x 1024. Arriba los cuadros de 32 puntos, debajo la matrícula y el flanco de la goma
HOJA = (2048, 1024)
CUADRO = 32
MATRICULA = (8, 136, 1040, 220)                                             # x, y, ancho, alto en puntos: 2 puntos por milímetro
FLANCO = (0, 512, 2048, 256)                                                # una vuelta entera de goma, de la pestaña (arriba) a la banda de rodar
PANTALLA = (1064, 48, 760, 448)                                             # la pantalla del centro
LUNAS = {"parabrisas": (1840, 48, 64, 448), "luneta": (1912, 48, 64, 448)}  # izquierda = borde negro serigrafiado, derecha = cristal; de arriba abajo, de delante atrás


def cuadro(nombre):
    """Centro del cuadro de un material, en coordenadas de la hoja."""
    i = NOMBRES.index(nombre)
    n = HOJA[0] // CUADRO
    return np.array([(i % n + .5) * CUADRO / HOJA[0], (i // n + .5) * CUADRO / HOJA[1]])


def en_hoja(zona, u, v):
    """De 0..1 dentro de una zona a coordenadas de la hoja; no pasa del borde."""
    x, y, w, h = zona
    return np.stack([(x + np.clip(u, 0, 1) * (w - 1) + .5) / HOJA[0], (y + np.clip(v, 0, 1) * (h - 1) + .5) / HOJA[1]], -1)


# ---------------------------------------------------------------- mallas
def normales(P, F):
    g = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-20)


def area(P, F):
    return np.linalg.norm(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]), axis=1) / 2


def compacta(F, *cols):
    """Deja solo los puntos que se usan."""
    u, inv = np.unique(F, return_inverse=True)
    return (inv.reshape(-1, 3).astype(np.int64), *(c[u] for c in cols))


def unitario(N):
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-20)


def firma(z):
    """Huella de los puntos y de lo que deja pasar cada pieza: la luz calculada solo vale mientras no cambie."""
    import hashlib
    h = hashlib.sha1()
    for k in ("V", "N", "F", "G"):
        h.update(np.ascontiguousarray(z[k]).tobytes())
    h.update(json.dumps([[x["clase"], x.get("tint")] for x in json.loads(str(z["grupos"]))]).encode())
    if os.path.exists(OBRA + "piloto/sombra.npz"):                          # el conductor también hace sombra
        h.update(np.load(OBRA + "piloto/sombra.npz")["V"].tobytes())
    return h.hexdigest()


def di(*a):
    print(*a, flush=True)


if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
