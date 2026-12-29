# Notas de la copia limpia

Copia de «Conduce tu Tesla» para subirla más adelante a GitHub. Hecha el 29-dic-2026. No se ha publicado nada.

El origen son `rallybench\juego` y `rallybench\herramientas`. La lista de vinilos (`wraps.json`) sale de la raíz de `rallybench`: el dueño decidió que se queda. El original no se ha tocado.

## Qué va

798 ficheros y 331,4 MiB, con este fichero. El mayor es `public/assets/ciudad/luz.pack`, de 40,17 MiB.

| carpeta | ficheros | MiB | qué es |
|---|---:|---:|---|
| raíz | 17 | 0,1 | páginas, configuración, `wraps.json`, `README.md`, `NOTAS.md`, `LICENSE`, `.gitignore` |
| `src` | 284 | 3,0 | el juego |
| `public` | 163 | 323,0 | datos: coche, ciudad, gente, luz, plantas, iconos |
| `pipeline` | 175 | 1,6 | los guiones que hicieron los datos |
| `test` | 98 | 1,8 | pruebas y páginas de prueba |
| `docs` | 37 | 1,7 | guías del original y de esta versión |
| `tools` | 16 | 0,1 | herramientas del original, y el estudio de fotos |
| `herramientas` | 8 | 0,02 | paquetes de datos y análisis de la repetición |

`juego` va a la raíz, para que `npm install` funcione ahí. `herramientas` va dentro, en su carpeta.

## Qué no va, y por qué

| qué | ficheros | MiB | por qué |
|---|---:|---:|---|
| `node_modules` | 3.305 | 100,7 | se instala con `npm install` |
| `__pycache__` | 183 | 6,2 | caché de Python |
| `public/assets/tesla/prueba` | 19 | 41,0 | tres dibujos de vinilos de prueba y una copia del coche |
| `src/ui/carga.webp` | 1 | 0,23 | foto de carga con un vinilo suyo puesto; va otra |
| `public/icons/conduce-32.png` y `-256.png` | 2 | 0,07 | icono con un vinilo suyo; va otro |
| `public/assets/ciudad/carteles.webp` | 1 | 0,21 | ocho carteles con sus vinilos y su nombre pintado; va otro |
| `test/ui_fondos/puerto.jpg` | 1 | 0,36 | fondo de prueba con un vinilo suyo |
| copias `*.ensayo.*` | 10 | 0,17 | copias de ensayo de otros ficheros; no las importa nadie |
| `test/ui_prueba.py` | 1 | 0,01 | prueba atada a su ordenador: su servidor de wraps, sus rutas y sus 200 vinilos |
| `docs/llevar.md` | 1 | 0,01 | guía para subir el juego a su web |
| `vite.original.config.ts` | 1 | 0,00 | nota interna: compila el original en `../original` para compararlo |
| `README.md`, `LICENSE`, `.gitignore` del original | 3 | 0,01 | se reescriben; el README del original va a `docs/rallybench-readme.md` |
| herramientas para subir a su web | 41 | 1,1 | `llevar*` (16, con `llevar_fotos/`), `web_*` (12), `sirve_web`, `solo_codigo`, `fotos_web`, `pide_barrio`, `encoge_barrio`, `encoge_dibujos`, `recorta`, `recorta_tex` |
| herramientas de su lanzador | 7 | 0,1 | `publica`, `publica_prueba`, `estrena`, `version`, `carga`, `partida`, `tirones`: prueban la versión que abre el `.vbs` |
| herramientas atadas a su ordenador | 8 | 0,1 | `sitio` (turno de la tarjeta), `ensayo`, `candidato`, `pon`, `mide_pasadas`, `mide_envios`, `mide_original`, `sirve_original` |
| herramientas de fotos y vídeo | 6 | 0,05 | `foto`, `fotos_coche`, `fotos_juego`, `golpes_hoja`, `graba`, `filos`: piden el turno de la tarjeta y escriben en sus carpetas |
| la azafata | 4 | 10,2 | `azafata.pack`, su esqueleto, `docs/azafata.md` y el interruptor `?salida=ella` (`src/ciudad/salida.ts`): lo decidió el dueño |

Fuera del origen, y por tanto fuera de la copia: fotos y vídeo de su coche, el perfil del navegador, registros, salidas, el servidor de wraps, el lanzador `.vbs` y el barrio.

## Cambios, con su recuento

Todos los cambios de texto los hace un guion que comprueba cuántas veces sale cada texto antes de escribir. Fueron 61 cambios en 38 ficheros.

**Su nombre y sus frases.** En el origen había 34 líneas en 24 ficheros: 11 en `juego` y 23 en `herramientas`. En la copia quedan 0.
- 9 líneas en 7 ficheros pasan a una frase sin nombre: `docs/azafata.md`, `src/audio/calle.ts`, `src/ciudad/azafata.ts`, `src/ui/coche.ts`, `src/ui/wraps.ts`, `test/barrio_ayuda.ts` (también llevaba otros nombres propios) y `pipeline/ciudad/carteles.py` (3).
- Las otras 25 se van con los ficheros que no van.
- Su nombre también estaba pintado en `carteles.webp`. `carteles.py` ya no lo pinta.
- Una palabra de un comentario de `src/barrio/wgsl/barrio.wgsl` casaba con un nombre interno. Hablaba de un adorno de hierro: ahora pone «hierro forjado».

**Rutas de su portátil.** En `juego` había 10 líneas con rutas de su carpeta de trabajo o de su perfil, y 6 con otra letra de unidad. Más 9 rutas relativas que salían de la carpeta del programa.
- Pasan a variable con valor por defecto: Blender (`BLENDER`), los movimientos de la azafata (`AZAFATA_MOVIMIENTOS`), el barrio (`BARRIO_DIR`), el servidor de wraps (`WRAPS_SERVIDOR`) y las fuentes de Windows (`WINDIR`, 4 sitios).
- Pasan a la carpeta del programa: `obra_coche/`, `fuente_coche/`, `registros/`, `datos-barrio/`, `obra/`. `.gitignore` las deja fuera de git.
- `pipeline/tesla/piloto.py` y `piloto_luz.py` leían el coche de `../repo`. Lo leen de `public/assets/car`: son 85 ficheros idénticos, comprobado con sha256.
- `herramientas`: 22 importaciones de `../juego/src` pasan a `../src`.
- `wraps.json`: 7 rutas absolutas pasan a `wraps/<grupo>`. La del escritorio, con su usuario y «MIOS», queda como `wraps/de-agosto`. Las notas y los nombres de los vinilos no cambian.
- En la copia quedan 6 líneas con letra de unidad. Son valores por defecto de `WINDIR` y `ProgramFiles`, y un ejemplo de ruta en un comentario de `tools/estudio.mjs`.

**Imágenes con sus vinilos.** Cinco ficheros. Ninguno sale en la copia.
- `carteles.webp`: rehecho con `pipeline/ciudad/carteles.py` sin miniaturas. Son 12 carteles de la ciudad, del mismo tamaño (320 × 5.664).
- `conduce-32.png` y `conduce-256.png`: rehechos con la plantilla de miniaturas del coche, solo la chapa blanca y la misma composición.
- `carga.webp`: es la foto que el propio juego hace de su lienzo al llegar a la portada, sacada de la copia. Coche blanco sin vinilo, 1.600 × 900.
- `puerto.jpg` no va. `test/ui.ts` usa `calle.jpg` como fondo por defecto.
- Las cuatro imágenes nuevas las he mirado una a una.

**`ciudad.pack`, para que ningún fichero pase de 50 MiB.** Medía 100.452.064 bytes. Ahora mide 9.071.368. Lo ha hecho `herramientas/aprieta.mjs`: guarda cada tabla con gzip o con el codificador de meshoptimizer, que el juego ya lee. Las 8 tablas, abiertas como las abre el juego, son idénticas a las de antes por sha256. La cabecera es la misma.

**Vinilos sin su servidor.** `vite.config.ts` levantaba `../servidor/servidor.py`, que no está en el origen. Ahora, si no hay servidor, Vite da él mismo la lista de `wraps.json`. Cada miniatura es el PNG tal cual, como hace el servidor sin sus librerías de imagen. Sin esto, la consola daría un error cada 2,5 segundos.

**Otros.**
- `LICENSE`: el aviso del original entero, y debajo `Copyright (c) 2026 ShalafiCoren`.
- `public/licences.txt`: añadido el aviso MIT de Microsoft Rocketbox y una línea sobre el modelo de Tesla.
- `CREDITS.md`: añadido un apartado de esta versión: Tesla, la letra Special Gothic y la licencia de los cambios.
- `package.json`: nombre `drive-your-tesla`, otra descripción y `npm test`. Quitados `homepage` y `repository`, que apuntaban al original.
- `docs/rallybench-readme.md`: el README del original, con una línea delante y sus 22 enlaces corregidos.
- `docs/menu.md`, `docs/arranque.md`, `tools/estudio.mjs`, `index.html` y `calle.html`: ya no nombran ficheros que no vienen.

## Pruebas

**1. Verificador.** `verifica.py` sale con 1 y 21 avisos. No hay nombres, rutas, nombres internos ni claves.
- 17 líneas de texto y la cabecera de `gente.pack`: todas son el campo de código de la gente que el dueño decidió dejar. Son 20 coincidencias de esa palabra, todas dudosas y 0 claras.
- `track.pack`: 4 caracteres dentro de una tira legible de 8, en el byte 4.973.032. Es una palabra dudosa, no clara.
- Dos «correo» dentro de datos comprimidos: `driver_ind0.avif`, en el byte 243.676, y `scatter.pack`, en el byte 5.075.676. Cada uno es una tira de 8 caracteres legibles con una arroba y un punto.
- `cuenta.py`: 31 ficheros con alguna palabra. Solo dos claras, una en `cabin_prt5.avif` y otra en `track.pack`.

**Las dos palabras claras.** Cada una casa 4 caracteres. Están dentro de una tira legible de exactamente 4 caracteres, 4 letras, con bytes no legibles a los dos lados. Lo he medido con la misma lectura de `cuenta.py`: los primeros 2.000.000 bytes como UTF-8 y `ambiguas.separa()`. Luego amplié la coincidencia por los dos lados mientras hubiera ASCII legible. El texto no se ha impreso ni abierto. Los dos ficheros son idénticos a los de RallyBench original (sha256 `b1a8504b9a9423c7…` y `5dfbf8d0fa63f7ac…`). Los dos «correo» también son del original.

**2. Pruebas del juego, dos veces seguidas sobre la copia, y una vez sobre una copia sin tocar del original.** Las tres pasadas dan lo mismo.

| prueba | copia, 1.ª | copia, 2.ª | original | qué dice |
|---|---|---|---|---|
| `pace.test` | 0 | 0 | 0 | all fine |
| `body.test` | 0 | 0 | 0 | all right |
| `partida` | 0 | 0 | 0 | todo bien |
| `fisica.aguante` | 0 | 0 | 0 | 130 bien, 0 mal |
| `audio_prueba` | 0 | 0 | 0 | 60 de 60 bien |
| `tsc --noEmit` | 2 | 2 | 2 | 37 errores, todos en páginas de prueba del original |
| `physics.test`, `damage.test` | 1 | 1 | 1 | falta `src/game/game.ts` |
| `scores.test` | 1 | 1 | 1 | falta `functions/api/scores.ts` |
| `crash.test` | 1 | 1 | 1 | falta `test/audio_crash.ts` |
| `track.test` | 1 | 1 | 1 | `track.ts` ya no exporta `runPoint` |

Los seis fallos vienen del original: esta versión cambió el código y no estas pruebas. `npm test` corre las cinco que pasan: sale con 0 en 56,8 s. `npx vite build` compila en 0,5 s.

**3. El juego abre.** Chrome sin ventana con Playwright, sobre la copia de prueba, con Vite en un puerto libre de 127.0.0.1. Antes, `turno.py cabe 2000` salió con 0. Hice dos pasadas; esta es la última.
- Carrera (`index.html`): lista a los 5,2 s. El juego guardó la foto de su lienzo a los 8,6 s, y solo la guarda si el lienzo no sale negro. La captura tiene 141.948 colores distintos.
- Carrera: 0 errores de consola, 0 errores de página y 0 respuestas de 400 o más. Hay 1 aviso, de Chrome: «powerPreference» no se usa en Windows.
- Paseo por el barrio (`calle.html`): dice «El juego no ha podido arrancar. Falta una parte del juego». Hay 7 respuestas 404 de `/barrio/…`: faltan los datos del barrio.
- Chrome lanzó 5 procesos y no quedó ninguno. Vite se cerró por su PID con su árbol. Al acabar quedaban 0 procesos míos.

**4. Tamaño.** 798 ficheros y 331,4 MiB. Ninguno llega a 50 MiB.

**5. Limpieza.** 0 `__pycache__`, 0 `.pyc`, 0 copias de ensayo, 0 `node_modules`, 0 `.git`, 0 registros, 0 claves.

**6. Sin la azafata, 29-dic.** `npm test` sale con 0 dos veces seguidas, en 63 y 69 s. `npm run build` sale con 0. La carrera queda lista a los 5,5 s, con 0 errores de consola, 0 errores de página y 0 respuestas de 400 o más. La salida la da la mascota. `npm run check-release` da los mismos 4 avisos falsos de `luz.pack`.

La copia de prueba está en el scratchpad de la sesión, con `node_modules`, junto con una copia del original para el control. Son unos 1.100 MiB y se pueden borrar.

## Dudas que te toca decidir

1. **El mapa del barrio no está en el origen.** El repaso contó «4.958 coordenadas en 4 ficheros», pero eran pares de números de la lluvia y del circuito de RallyBench. Ninguno cae en coordenadas de España salvo 1 por azar. El barrio de verdad vive en `tu-barrio`, y el juego lo leía de ahí. En la copia, el paseo por el barrio no tiene datos. ¿Se añaden los datos del barrio o se deja solo la carrera?
2. **Fotos a pie de calle (KartaView y otras).** En la copia hay 0 ficheros que salgan de ellas. Comparé por sha256 cada fichero de `tu-barrio` que mide lo mismo que uno de la copia: 668 ficheros. Hay 54 parejas idénticas, todas de `tu-barrio/listo/v*`. Son 27 recursos del juego que el barrio copia en sus versiones publicadas: coche, texturas, letras e iconos. Las fotos están en `tu-barrio/miradas` (4.487 ficheros, 894,1 MiB) y `tu-barrio/bajado` (5.612 ficheros, 1.940,7 MiB). El mundo del barrio está en `tu-barrio/mundo` (3.933 ficheros, 785,5 MiB). Allí 12 guiones leen lo mirado en las fotos. Por sus cabeceras, sacan fichas, formas y colores. Las texturas de tapias y tejados las calcula `haz_materiales.py`. No lo he comprobado fichero a fichero, porque nada de eso va en la copia. La carrera funciona sin ellas. El paseo por el barrio necesita la carpeta del barrio entera, con fotos o sin ellas.
3. **Resuelto: la azafata no va.** Era un avatar del dueño, y su marca del 29-dic dice «Quitarla». Salen `azafata.pack` (10.697.616 bytes), su esqueleto, `docs/azafata.md` y el interruptor `?salida=ella`. La salida la da siempre la mascota. Se queda el código que la pintaba (`src/ciudad/azafata.ts`, `azafata.wgsl`, `azafata/*.mjs` y `pipeline/ciudad/azafata.py`): la mascota está hecha encima (`Rex extends Azafata`), y `azafata.py` hornea su oclusión. Sin el esqueleto solo valen paquetes sin movimientos, como el de la mascota.
4. **Resuelto: licencia de lo nuevo.** Marca del dueño: CC BY 4.0, como el original. El código sigue con MIT. Los recursos nuevos, como la ciudad y la mascota de `public/assets/ciudad`, llevan CC BY 4.0, «Drive your Tesla by ShalafiCoren». Lo dicen `README.md`, `CREDITS.md` y `public/licences.txt`. El modelo del Tesla, la gente de Rocketbox y la letra siguen con sus condiciones.
5. **Resuelto: las 62 herramientas no van.** Marca del dueño: «No». Las seis de fotos y vídeo se quedan fuera con las demás.
6. **Resuelto: los seis fallos heredados.** Los 37 errores de `tsc` están todos en `test/`. `npm run build` revisa ahora solo `src/` (`tsconfig.build.json`) y sale con 0. Las cinco pruebas que importan ficheros quitados se quedan, y el README lo dice. El revisor de la versión, `check_release.mjs`, sale de `build` y pasa a `npm run check-release`. Da 4 «rutas» en `luz.pack`, que son bytes de una tabla de luz; el fichero es el mismo que en el original.
7. **Resuelto: la dirección del repositorio.** `package.json` lleva `homepage` y `repository` de `ShalafiCoren/drive-your-tesla`.
8. **Resuelto: el aviso de Rocketbox.** Comparado con su `LICENSE.md` por la API de GitHub: el texto es el mismo, y la línea del copyright es «Copyright (c) 2020 Microsoft». Corregida en `public/licences.txt`.
9. **Resuelto: este fichero va,** como en los demás repositorios de la tanda. Se quitaron dos datos personales del dueño.
10. Dos sombreadores provisionales que ya no usa nadie: `src/barrio/wgsl/provisional_ambiente.wgsl` y `provisional_sol.wgsl`. Se quedan como estaban.
