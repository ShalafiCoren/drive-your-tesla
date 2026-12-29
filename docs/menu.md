# La interfaz, los wraps y el lanzador

`docs/ui.md` describe la interfaz del juego original, que ya no existe. La de este juego es esta.

## Qué hay

| dónde | qué |
|---|---|
| `src/ui/interfaz.ts` | la clase `UI`: qué página toca, teclado, mando, avisos y lo que lleva puesto el coche |
| `src/ui/paginas.ts` | portada, pausa, tiempos, ajustes, controles, carga y averías |
| `src/ui/galeria.ts` | la galería de wraps y la tira que se abre conduciendo |
| `src/ui/marcador.ts` | lo que se ve al conducir |
| `src/ui/repeticion.ts` | la barra de la repetición |
| `src/ui/ajustes.ts` | qué ajustes hay, qué valores valen y dónde se guardan |
| `src/ui/coche.ts` | versiones, colores y ruedas, con sus números |
| `src/ui/foto.ts` | la foto del coche que se ve mientras carga |
| `src/ui/foco.ts`, `piezas.ts`, `dibujos.ts`, `vinilo.ts`, `mapa.ts`, `textos.ts`, `wraps.ts` | piezas |
| `src/ui/dash*.ts` | la pantalla de dentro del coche, del original |
| `test/ui.html?p=portada` | todas las pantallas con datos inventados (lista de nombres en `test/ui.ts`) |
| `test/ui_prueba.py` | casi 90 comprobaciones con teclado, ratón y un mando simulado |

## Cómo se usa desde el juego

```ts
const ui = new UI(document.body, loadSettings(), {
  start(vueltas), restart, resume, menu, replay, settings(s), fullscreen,      // 0 vueltas = paseo
  wrap(imagen, acabado), pintura(color), ruedas(tamaño), girar(x, y),          // el coche
  saltar(t), ritmo(r), camara(), acabar(),                                     // la repetición
});
ui.setTrack(x, y, largo, 0, calles); ui.loading(.4, 'La ciudad'); ui.ready();
// en cada imagen
juego.input.enabled = !ui.modal; ui.update(hud, ritmo, pelicula);
```

`ui.modal` es cierto cuando hay una página abierta: el juego no debe leer teclas. La tira de wraps no es una página, el coche sigue. Mientras está abierta, `ui.usaCruceta` dice que la cruceta del mando es suya.

El marcador se calla cuando estorba:

- en las tomas de la salida, hasta que quedan `CUENTA − 2` segundos (`src/game/reglas.ts`). Al repetir la salida no hay tomas y no se esconde;
- las teclas de conducir salen abajo a la izquierda en las cuatro primeras salidas (`conduce.salidas`) y siempre que el coche lleve cuatro segundos parado;
- con `hud.dentro` (la cámara va dentro del coche): la velocidad, el límite, la marcha y la batería ya están en la pantalla del coche.

`wrap(imagen, acabado)` recibe un `ImageBitmap` de 1024 × 1024 o `null`. Se llama también en marcha, y otra vez si cambia el PNG en el disco.

## Diseño

Una pantalla de 1920 × 1080 mide 19,2 × 10,8 rem; `medida()` lo ajusta a la ventana. Cada material significa una sola cosa:

- pintura de calle sobre asfalto: textos y paneles;
- vinilo: lo que está puesto. La palabra elegida lleva el dibujo del coche;
- señales: el límite, la calle, prohibido y las luces de salida. Al pasarse del límite crece la señal, como en el coche de verdad;
- testigos: blanco la potencia, verde lo que se recupera, ámbar las ayudas.

La letra es Special Gothic (licencia OFL, en `src/ui/fuentes`). No se pide nada a internet.

Dos trampas ya pisadas:

- `font: … ` seguido de `font-stretch: 84%` se rompe al compilar. Se escribe `font-variation-settings: 'wdth' 84`.
- Nada de lienzos (`canvas`) al construir la interfaz: Chrome se queda esperando a la tarjeta y no pinta nada durante uno o más segundos. Las texturas son ficheros.

## Wraps

En desarrollo, `vite.config.ts` lee las carpetas de `wraps.json` y las vuelve a mirar cada vez que la galería pregunta. Para añadir un wrap basta dejar el PNG en `wraps/mis-wraps`: sale en unos segundos, sin recargar. Un PNG que no mide 1024 × 1024 o no tiene transparencia sale tachado y dice por qué.

`notas` y `nombres`, en el mismo fichero, dan el orden y los nombres. Las miniaturas son el coche pintado con ese PNG; se guardan en `servidor/cache`. Si existe `minis/<id>.webp`, manda esa.

## Lanzador y versiones

- `Conduce tu Tesla.vbs` llama a `servidor/lanza.py`: servidor en `127.0.0.1:8884` (o el siguiente libre), Chrome con perfil propio en `perfil` y la tarjeta NVIDIA. Al cerrar la ventana no queda nada.
- El panel corre como administrador y lo que abre hereda esos permisos. Chrome, al verse así, se cierra y se vuelve a abrir él solo, y el lanzador lo tomaba por «han cerrado la ventana»: a los 8 segundos se apagaba todo. Por eso `lanza.py` suelta antes esos permisos (`sin_permisos`). Lo comprueba `servidor/prueba_permisos.py`, desde una sesión de administrador.
- Si Chrome siguiera vivo sin ninguna página del juego abierta, se cierra todo al minuto.
- Los tiempos y los ajustes los guarda ese perfil de Chrome, y van con el puerto.
- `herramientas/publica.py` compila, prueba y pone la versión nueva; `--pon VERSION` vuelve a una anterior.
- `herramientas/partida.py` juega una partida entera con teclas y deja fotos y medidas en `registros/partida`.
- Pruebas: `servidor/prueba_servidor.py`, `servidor/prueba_lanzador.py`, `test/ui_prueba.py`. Cada una explica al principio cómo se lanza.
- Registros: `registros/lanzador.log` y `registros/publica/ultima.log`.
