"""Todos los pasos del coche, uno detrás de otro.

    python -I pipeline/tesla/todo.py [desde]      desde = modelo | piezas | luz | niveles | empaqueta (sin nada: piezas)
    python -I pipeline/tesla/todo.py conductor    el conductor: piloto.py lo sienta y piloto_luz.py le da la luz de este coche (5 minutos)

modelo      lee_modelo.py en Blender (solo si cambia fuente_coche/Poppyseed.gltf; la variable BLENDER dice dónde está Blender)
piezas      piezas.py: une chapa, cristales, molduras, luces, interior, ruedas y matrículas
luz         luz.py: 24 direcciones por punto, 11 minutos con 4 hilos (dos y medio si solo cambia lo de dentro: luz.py dentro). Solo se repite si han cambiado los puntos o los cristales
niveles     niveles.py: quita lo oculto y simplifica
empaqueta   empaqueta.py: public/assets/tesla/exterior.*"""
import subprocess
import sys
import time

sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from comun import *

PASOS = ["modelo", "piezas", "luz", "niveles", "empaqueta"]
desde = sys.argv[1] if len(sys.argv) > 1 else "piezas"
for k in ["piloto", "piloto_luz"] if desde == "conductor" else PASOS[PASOS.index(desde):]:
    t = time.time()
    if k == "modelo":
        a = [os.environ.get("BLENDER", "blender"), "-b", "-t", "4", "--factory-startup", "--python-exit-code", "1", "--python", AQUI + "/lee_modelo.py", "--", FUENTE + ESTE["gltf"], OBRA + "modelo.npz"]
    else:
        a = [sys.executable, "-I", AQUI + "/" + k + ".py"]
    if k == "luz" and os.path.exists(OBRA + "luz.npz") and "de" in (l := np.load(OBRA + "luz.npz")) and str(l["de"]) == firma(np.load(OBRA + "piezas.npz")):
        di("luz        vale la que hay: ni los puntos ni los cristales han cambiado")
        continue
    with open(OBRA + k + ".log", "w", encoding="utf-8") as f:
        r = subprocess.run(a, stdout=f, stderr=subprocess.STDOUT, creationflags=0x4000)
    if r.returncode:
        di("FALLA", k, "- fin de", OBRA + k + ".log\n", open(OBRA + k + ".log", encoding="utf-8", errors="replace").read()[-1500:])
        sys.exit(1)
    di("%-10s %.0f s" % (k, time.time() - t), open(OBRA + k + ".log", encoding="utf-8", errors="replace").read().strip().splitlines()[-1][:200])
