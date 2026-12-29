"""Lo que es de cada coche y no del camino. comun.py coge el que diga COCHE; los pasos son los mismos para los dos.

    (nada)           Model 3 de 2024
    COCHE=anterior   Model 3 de 2017 a 2023, el de los faros anchos. Con las molduras negras de 2021 en adelante: la consola del modelo de Tesla es la de ese año

Metros, en el espacio del coche (X derecha, Y delante, Z arriba). Las luces llevan un punto de su isla en el lado derecho; el izquierdo es su espejo."""

NUEVO = dict(
    gltf="Poppyseed.gltf",
    # llanta de cada tamaño: radio de fuera de la pestaña y de la goma. `manda` es la que se dibuja si nadie elige, y con la que se cuece la luz
    tamanos={"18": (.2460, .3343), "19": (.2585, .3353), "20": (.2715, .3363)}, manda="19",
    # pinzas: con qué tamaños va cada color
    pinzas=((("18", "19"), "pinza", ""), (("20",), "pinza_roja", "_20")),
    materiales={},
    lunas=("Glass",), luz="Light", luz_por_sitio=False,
    luces={
        "Faro_1": ((.6217, 1.9815, .6758), ("lamp", "faro", "faro_reflector", "head")), "Faro_2": ((.76, 1.8349, .6944), ("lamp", "faro", "faro_reflector", "head")),
        "Dia": ((.5756, 2.0944, .6343), ("lamp", "dia", "dia", "dia")), "Dia_marco": ((.6255, 2.0647, .6501), ("opaque", "molduras_luz", "dia_marco", None)),
        "Piloto_ancho": ((.7487, -2.1205, .8602), ("lamp", "piloto_ancho", "piloto", "ancho")), "Piloto_fino": ((.7092, -2.1382, .8755), ("lamp", "piloto_fino", "piloto", "rear")),
        "Piloto_bajo": ((.6451, -2.1897, .8366), ("lamp", "piloto_bajo", "piloto", "brake")), "Reflex": ((.7783, -2.0221, .8992), ("lamp", "reflex", "reflex", "indicator"))},
    dentro={
        "Rubber": "goma_junta", "Plastic_Black": "salpicadero", "Plastic_Red": "rojo", "Seatbelts": "cinturon", "Chrome": "cromo", "Mirror_Fade": "cromo", "Plastic_Black_Fade": "plastico", "Fabric_Grey_Dark": "tela_gris", "Plastic_Graphite": "grafito", "Zero_Black": "negro", "Carpet_Black": "moqueta",
        "Fabric_Charcoal": "moqueta", "Fabric_Black": "tela", "Fabric_Grey_Dark_Fade": "techo", "Plastic_Graphite_Fade": "grafito", "Decor": "tela", "LED_Strip": "negro", "Material_20": "salpicadero", "Aluminum": "aluminio", "Aluminum_Dark": "plastico", "InteriorSeats": "asiento", "Plastic_Black_Seats": "asiento_plastico",
        "InteriorSeats2": "plastico", "Decor2": "tela", "Grille": "rejilla", "Metal_Anodized": "aluminio", "Silver": "grafito", "Black_Anodized": "plastico", "Leather": "cuero"},
    # matrículas: cuánto sobresale la cara en el centro, cuánto se curva hacia los lados, cuánto se tumba y a qué altura va
    placas=dict(delante=(2.3115, -.31, 0, .425), detras=(-2.3205, .10, .28, .752)),
    freno_alto=(-1.235, -1.250),                                             # el modelo no trae la tercera luz de freno: una tira de 30 cm en lo alto de la luneta, entre estas dos y
)

ANTERIOR = dict(
    NUEVO, gltf="Model3_High.gltf",
    # 18 = la de serie con su tapa aerodinámica, 18s = la misma sin tapa, 19 = la deportiva
    tamanos={"18": (.2460, .3343), "18s": (.2460, .3343), "19": (.2585, .3353)}, manda="18",
    pinzas=((None, "pinza", ""),),
    materiales={"madera": ((.200, .122, .068), .46, 0, .15), "faro_ala": ((.30, .31, .325), .34, .5, .3), "tapa_aero": ((.050, .051, .054), .42, .3, .25), "llanta_gris": ((.085, .087, .092), .36, .8, .4)},
    lunas=("Glass", "Glass_Interior"), luz="Lights2", luz_por_sitio=True,
    luces={
        "Faro_caja": ((.6312, 1.8809, .6308), ("opaque", "molduras_luz", "faro_marco", None)), "Faro_lentes": ((.7644, 1.7347, .7269), ("lamp", "faro", "faro_reflector", "head")), "Faro_ala": ((.6396, 1.9126, .7079), ("opaque", "molduras_luz", "faro_ala", None)), "Dia": ((.6214, 2.0113, .6465), ("lamp", "dia", "dia", "dia")),
        "Niebla": ((.6487, 2.0214, .4052), ("opaque", "molduras_luz", "faro_marco", None)), "Piloto": ((.6326, -2.1866, .8309), ("lamp", "piloto_ancho", "piloto", "rear")), "Piloto_porton": ((.4891, -2.2318, .8681), ("lamp", "piloto_fino", "piloto", "rear")), "Reflex": ((.7857, -1.9793, .9047), ("lamp", "reflex", "reflex", "indicator")),
        "Freno_alto": ((.0476, -1.9769, 1.1399), ("lamp", "freno_alto", "piloto", "tercera")), "Catadioptrico": ((.5836, -2.2546, .4089), ("opaque", "catadioptrico", "reflex", None)), "Repetidor": ((.8919, 1.0029, .7441), ("opaque", "molduras_luz", "faro_marco", None))},
    dentro={
        "Rubber": "goma_junta", "Rubber2": "goma_junta", "Plastic_Red": "rojo", "Seatbelts": "cinturon", "Chrome": "cromo", "Chrome_Fade": "cromo", "PlasticBlackFade": "plastico", "Zero_Black": "negro", "Material_24": "moqueta", "Carpet_Old_Parts": "moqueta", "Grille": "rejilla", "Grille2": "rejilla",
        "Aluminum": "aluminio", "Aluminum2": "aluminio", "InteriorSeats": "asiento", "Plastic_Black_Seats": "asiento_plastico", "Plastic_White": "techo", "Plastic_White_Fade": "techo", "Plastic_Grey": "tela_gris", "Suede": "tela", "Suede2": "tela", "Decor": "madera", "Material_1": "plastico", "Material_8": "plastico",
        "Leather": "salpicadero", "Leather2": "salpicadero", "Steering_Wheel_Standard/Leather2": "cuero"},
    placas=dict(delante=(2.2810, -.33, 0, .425), detras=(-2.3215, .10, .28, .752)),
    freno_alto=None,
)

COCHES = {"": NUEVO, "anterior": ANTERIOR}
