# -*- coding: utf-8 -*-
"""El publico, paso 1: baja las personas y los movimientos de cada sexo de Microsoft Rocketbox (MIT, github.com/microsoft/Microsoft-Rocketbox).
    python -I gente_baja.py OBRA
Las texturas llegan en TGA de 12 MB: se reducen al vuelo y solo se guarda la version pequena. Vuelve a bajar solo lo que falte o tenga otro tamano."""
import concurrent.futures as cf
import io
import json
import os
import sys
import urllib.request

from PIL import Image

QUIEN = ["Female_Adult_02", "Female_Adult_04", "Female_Adult_05", "Female_Adult_06", "Female_Adult_07", "Female_Adult_09", "Female_Adult_11", "Female_Adult_14", "Female_Adult_15",
         "Male_Adult_02", "Male_Adult_03", "Male_Adult_04", "Male_Adult_05", "Male_Adult_06", "Male_Adult_07", "Male_Adult_08", "Male_Adult_10", "Male_Adult_12", "Male_Adult_13", "Male_Adult_14", "Male_Adult_17", "Male_Adult_18"]
QUE = ["cheer_01", "cheer_03", "cheer_05", "claphands_01", "umbrella_idle_01", "umbrella_idle_02", "take_picture", "wave_01", "idle_neutral_03", "idle_look_around_01", "cell_phone_textmessage", "cheer_02", "cheer_04", "claphands_02", "wave_02", "idle_waiting_01", "gestic_talk_neutral_01", "gestic_listen_excited_01",
       "walk_neutral", "walk_neutral_01", "walk_neutral_02", "walk_neutral_03", "walk_stroll_01", "walk_stroll_02", "walk_slow_01", "walk_cool_01",
       "sit_chair_idle_neutral_01", "sit_chair_idle_neutral_02", "sit_chair_idle_relaxed_01", "sit_chair_idle_look_around", "sit_chair_gestic_thoughtful", "sit_table_idle_neutral_01", "sit_table_idle_neutral_02", "sit_table_idle_relaxed_01", "sit_table_idle_look_around", "sit_table_gestic_thoughtful"]
LADO = {"body_color": 1024, "head_color": 512, "opacity_color": 512, "body_normal": 512, "head_normal": 256}
BASE = "https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/"


def trae(p):
    for v in range(4):
        try:
            r = urllib.request.Request(BASE + p, headers={"User-Agent": "Mozilla/5.0"})
            return urllib.request.urlopen(r, timeout=120).read()
        except OSError:
            if v == 3:
                raise


def main(obra):
    arbol = {p: s for p, s in json.load(open(os.path.join(obra, "arbol.json")))}
    d = os.path.join(obra, "fuente")
    os.makedirs(d, exist_ok=True)
    tareas = []
    for q in QUIEN:
        base = "Assets/Avatars/Adults/%s/" % q
        tareas.append((base + "Export/%s.fbx" % q, os.path.join(d, q + ".fbx"), 0))
        for p in arbol:
            if p.startswith(base + "Textures/") and p.endswith((".tga", ".TGA")):
                que = "_".join(p.rsplit(".", 1)[0].lower().rsplit("_", 2)[1:])
                if que in LADO:
                    tareas.append((p, os.path.join(d, "%s_%s.png" % (q, que.replace("_color", ""))), LADO[que]))
    for g in "fm":
        for m in QUE:
            for q in ("static", "xy", "xyz"):                                  # los de andar estan aparte, con su avance
                p = "Assets/Animations/all_animations_max_motextr_%s/%s_%s.max.fbx" % (q, g, m)
                if p in arbol:                                                 # no todos estan para los dos sexos
                    tareas.append((p, os.path.join(d, "mov_%s_%s.fbx" % (g, m)), 0))
                    break

    def uno(t):
        p, a, lado = t
        if os.path.exists(a):
            if not lado:
                return 0
            with Image.open(a) as im:
                if im.size == (lado, lado):
                    return 0
        b = trae(p)
        if lado:
            im = Image.open(io.BytesIO(b))
            im = im.convert("RGBA" if "opacity" in p.lower() else "RGB").resize((lado, lado), Image.LANCZOS)
            im.save(a + ".nuevo", "PNG")
            os.replace(a + ".nuevo", a)
        else:
            assert len(b) == arbol[p], (p, len(b), arbol[p])
            with open(a, "wb") as f:
                f.write(b)
        return len(b)
    with cf.ThreadPoolExecutor(6) as x:
        n = sum(x.map(uno, tareas))
    print(len(tareas), "ficheros, %.0f MB bajados" % (n / 1e6))


if __name__ == "__main__":
    main(sys.argv[1])
