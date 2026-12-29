# El coche

El Tesla Model 3 de 2024 que se conduce: la chapa con el vinilo, los cristales, las luces, el interior, el conductor y los golpes. Página de prueba: `/test/tesla.html?n=3&vel=0`.

## De dónde sale

| paso | fichero (`pipeline/tesla/`) | qué hace |
|---|---|---|
| 1 | `lee_modelo.py` (Blender) | saca el modelo de Tesla a una lista de piezas, en el espacio del juego: X derecha, Y delante, Z arriba, origen en el suelo entre los dos ejes |
| 2 | `piezas.py` | junta la chapa alisada, los cristales, las molduras, las luces, el interior, las ruedas y las matrículas; regula el asiento del conductor |
| 3 | `luz.py` | cuánta luz se quita el coche a sí mismo desde 24 direcciones, por punto y en el procesador (11 minutos; `luz.py 512 dentro` rehace solo el interior en dos y medio) |
| 4 | `niveles.py` y `niveles.mjs` | quita lo que nunca se ve y hace tres niveles de detalle |
| 5 | `empaqueta.py` y `hoja.py` | escribe `public/assets/tesla/exterior.*` |
| aparte | `piloto.py` | sienta al piloto de RallyBench y escribe `public/assets/tesla/driver.*` |
| aparte | `piloto_luz.py` | calcula la luz que le llega al conductor dentro de este coche (5 minutos) y rehace sus ocho hojas de luz |

Todo seguido: `python -I pipeline/tesla/todo.py [modelo | piezas | luz | niveles | empaqueta]`. El conductor va por su cuenta: `todo.py conductor`. Con `COCHE=anterior` los mismos pasos hacen el Model 3 de 2017 a 2023, que está a medias: `registros/coche_anterior.md`. Con la variable `TESLA_SALE` escribe en otra carpeta, y `?coche=tesla/prueba` hace que el juego lea esa. Así se prueba un paquete nuevo sin tocar el bueno.

## La luz

- **No hay hoja de luz: va en los puntos.** Cada punto guarda 24 números con lo que le llega de cada dirección y otros 24 con lo que ve abierto. Los lee `solido()` en `src/render/wgsl/car.wgsl`.
- **Está comprobada contra Cycles.** Se compararon 60.000 puntos en las 24 direcciones. Fuera de los bajos, Cycles da 0,994 veces lo del juego; por direcciones, entre 0,984 y 1,002.
- **Los bajos van más oscuros a propósito.** De la calle mojada solo brilla lo que se ve de refilón, y debajo del coche el asfalto está en sombra. Los números del cálculo hacían brillar los bajos como una lámpara.
- **El conductor hace sombra** en su asiento y en el salpicadero (`obra_coche/piloto/sombra.npz`). La luz que le llega a él está en sus hojas `driver_prt*.avif`. RallyBench las trae hechas para su cabina: la yema del pulgar guardaba la sombra de aquel volante. `piloto_luz.py` la calcula otra vez aquí. Donde las dos cuadran se queda la de RallyBench, que lleva las arrugas de la tela.

## La pintura y el vinilo

`src/tesla/pintura.ts` recibe la plantilla de Tesla con el dibujo y su acabado: brillo, satinado, mate o perla. La amplía a 4096 siguiendo los bordes del dibujo, para que de cerca se vea nítida. Donde la plantilla es transparente se ve la pintura del coche. Las gotas de lluvia de la chapa salen de una cuenta en el sombreador; no van en el dibujo.

## De noche, dentro

La cabina no lleva hojas de color ni de luz. `luz_cabina`, en `car.wgsl`, suma en cada punto:

- la calle que entra por los cristales, desde las 24 direcciones, con las sombras de asientos y montantes;
- las dos farolas más cercanas. `src/tesla/farolas.ts` las busca entre los postes del circuito, y su luz corre por la cabina al pasar;
- la pantalla del centro, según lo que enseña en ese momento;
- la tira azul del salpicadero y de las puertas.

El cuero, la sarga, los pespuntes y los botones del volante se dibujan con cuentas (`detalle`). No pesan nada y de cerca no se emborronan.

## Por dentro

- **La pantalla** (`src/tesla/pantalla.ts`) funciona: velocidad, límite, marcha, carril y plano con el próximo giro.
- **El retrovisor** refleja la calle de verdad, tomada desde el propio coche. Abre dos veces y media más que uno plano, para que quepa la luneta.
- **El limpiaparabrisas** pasa cada 7 segundos si hay agua en el cristal. El modelo no trae escobillas y en el coche real se esconden bajo el capó: se dibujan en el propio cristal (`limpia` en `car.wgsl`).

## El conductor

Es el piloto de RallyBench, con su casco en blanco y grafito y el mono en gris oscuro. `piloto.py` hace que el centro y el plano de su volante caigan en los del Tesla. Lleva 23 posturas de giro y huesos que lo mecen en las curvas. Las dos manos no sueltan nunca el volante.

- Al casco le faltaban caras que en RallyBench no se ven. `piloto.py` las cierra (`tapa_agujeros`).
- El mono es casi negro y detrás del parabrisas se perdía. Cuando la cámara está fuera del coche, `piloto` lo aclara para que se adivinen hombros y brazos.
- En recta y con la cámara baja, el salpicadero tapa las manos: van a las nueve y cuarto, como en el coche real.

El volante del Tesla gira 385 grados hacia cada lado (2,14 vueltas de tope a tope) y las posturas llegan a 110. Por eso el aro y las manos giran juntos, y cada vez menos: 30 grados se ven como 25, y 90 como 57. La física no cambia.

## Las ruedas

`rueda`, en `car.wgsl`, sombrea la llanta torneada, el disco, la pinza y el flanco de la goma. `banda_de_rodar` dibuja los cuatro canales y los tacos. El dibujo gira con la rueda.

## La carga

Compilar los sombreadores era lo más lento de la primera carga. `src/render/tubos.ts` los encarga todos a la vez mientras llegan los ficheros. Si uno no está listo cuando hace falta, se hace en el momento. Con eso, la espera antes de la primera imagen bajó de 4,4-7,1 segundos a 0,8.

## Lo que cuesta

Medido el 23 de diciembre de 2026 con la tarjeta libre, a 1920 x 1080: 3,55 ms por imagen desde dentro y 3,29 desde fuera. Es la imagen entera, con la ciudad y la gente.

## Los golpes

`src/tesla/golpes.ts` y `wgsl/golpes.wgsl` doblan los puntos de la chapa en la tarjeta, solo cuando algo da contra el coche. El vinilo se dobla con ella. Los cristales de los lados se rompen en granos y caen; el parabrisas se raja y aguanta. No se caen piezas.

## Cuidado con

- `driver.pack` y las ocho `driver_prt*.avif` van siempre juntos: las escalas de la luz están en el paquete. Si se ejecuta `piloto.py`, hay que ejecutar después `piloto_luz.py`.
- El alfa de la imagen dice qué parte del coche es cada punto. El 0,74 es la pantalla del centro: `taa.wgsl` no le mezcla las imágenes de antes, o las cifras de la velocidad se pisan al cambiar.
- El reposacabezas del conductor son dos piezas sueltas en el modelo. `piezas.py` las mueve juntas (`cabeza`). Si se separan, queda un cuerno junto a la ventanilla.
- `exterior.pack` lleva la lista de conjuntos que hay que cargar. Si `driver` está en la lista y faltan sus ficheros, el coche no sale.
- Si cambian los puntos, los cristales o el conductor, hay que rehacer la luz. `todo.py` se da cuenta solo.
- La carcasa, los bajos y el interior comparten la malla con los golpes: una cara más larga que 6 o 7 cm se dobla mal y deja un escalón.
- Las medidas viven en `src/tesla/medidas.ts` y en `pipeline/tesla/comun.py`. Los sombreadores llevan su copia de unas pocas; `comprueba` avisa si se separan.

El piloto y el motor de dibujo son de Matthew Abides (RallyBench, licencia MIT): ver `LICENSE` y `CREDITS.md`. El modelo del coche es de Tesla.
