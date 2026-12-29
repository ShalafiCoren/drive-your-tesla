# La física del Tesla Model 3: el de 2024 y el anterior

Cómo se mueve el coche, de dónde sale cada número y cuánto se parece a los ensayos.
Hasta «El Model 3 anterior», todo habla del nuevo, el de 2024.
El motor de partida es el de RallyBench (Matthew Abides, MIT): `physics.md` y `handling.md` cuentan el coche de rally y ya no describen este.

## Qué hay en cada fichero

| fichero | qué hace |
|---|---|
| `params.ts` | los números de los dos coches con sus tres versiones (`GARAJE`; `CARS` es el nuevo), los modos (`ACCEL`, `STEERING`) y las manos (`HANDS`) |
| `car.ts` | cuerpo rígido, cuatro ruedas con muelle, amortiguador y brazos, aire. `Car.use(ajustes)` cambia de coche, de versión y de modo en marcha |
| `tyre.ts` | neumático: seco, película de agua, charco que levanta la rueda, pintura, acera, piano |
| `powertrain.ts` | batería, motores, regeneración, frenos, control de tracción, ABS, freno de estar parado |
| `assist.ts` | control de estabilidad |
| `collide.ts`, `walls.ts` | farolas y objetos; muros, vallas, fachadas y coches aparcados |
| `driver.ts`, `hands.ts` | teclado, mando y volante; el aro que se ve |
| `ai.ts` | conductor automático: trazada, velocidad y ritmo de carrera o de paseo |

Paso fijo de 1/480 s, sin reservar memoria al conducir. La misma entrada da el mismo resultado hasta el último bit.

## Los números y su fuente

### De Tesla y de la homologación

| dato | trasera | Gran Autonomía | Performance | fuente |
|---|---|---|---|---|
| masa en vacío, kg (delante / detrás) | 1.760 (856 / 904) | 1.823 (921 / 902) | 1.851 (932 / 919) | [1] |
| batalla, m | 2,875 | 2,875 | 2,875 | [1] |
| vías delante / detrás, m | 1,584 / 1,584 | 1,584 / 1,584 | 1,582 / 1,560 | [1] |
| largo × ancho × alto, m | 4,720 × 1,848 × 1,442 | igual | 4,724 × 1,848 × 1,430 | [1] |
| voladizos delante / detrás, mm | 868 / 977 | 868 / 977 | 872 / 977 | [1] |
| altura libre, mm | 138 | 138 | 128 | [1] |
| neumáticos | 235/45 R18 | 235/45 R18 | 235/35 R20 y 275/30 R20 | [3] [5] |
| potencia de motores (delante / detrás), kW | – / 192 | 85 / 191 | 98 / 282 | [4] [5] |
| reducción | 9,03 : 1 | 9,03 : 1 | 9,03 : 1 | [2] |
| vueltas máximas del motor | 19.000 | 17.000 / 19.000 | 19.000 | [2] |
| volante, vueltas de tope a tope | 2,14 | 2,14 | 2,14 | [2] |
| diámetro de giro entre bordillos, m | 11,7 | 11,7 | 11,7 | [2] |
| velocidad máxima, km/h | 201 | 201 | 261 | [2] [6] |
| batería útil, kWh | 61,0 | 78,6 | 80,1 | [4] [5] |
| rodadura A, B, C (lbf, lbf/mph, lbf/mph²) | 27,02 · 0,2873 · 0,0122 | 30,98 · 0,1596 · 0,0141 | 39,03 · 0,3014 · 0,0143 | [4] [5] |
| discos delante / detrás, mm | 320 / 335 | 320 / 335 | 355 / 335 | [2] |

Al coche se le suman 80 kg de quien conduce. Las pérdidas por rodar y por aire salen de A, B y C, medidas con 4.250 lb: no hay Cx puesto a mano.
El Cx publicado es 0,219 [7] y la superficie frontal 2,22 m² [8].

### De ensayos

| dato | valor | fuente |
|---|---|---|
| trasera: 0-50 / 0-100 / 0-130 / 0-160, s | 3,0 / 6,3 / 9,6 / 14,3 | AUTO BILD [9] |
| trasera: 80-120, s | 3,5 | AUTO BILD [9] |
| trasera: 100-0, m | 38,2 frío, 38,5 caliente; 38,7 | AUTO BILD [9], ADAC [10] |
| Gran Autonomía: 0-100, s | 4,48; 4,54 | ArenaEV [11], Bevolt [12] |
| Gran Autonomía: 80-120, s, y según la carga | 2,39; 2,71 / 2,73 / 2,89 / 3,35 al 80 / 50 / 20 / 10 % | Bevolt [12] |
| Gran Autonomía: 400 m, s | 12,71 | Bevolt [12] |
| Gran Autonomía: 100-0, m | 37 | ArenaEV [11] |
| Gran Autonomía: consumo a 110 y 130 km/h | 14,7 y 18,6 kWh/100 km | Bevolt [12] |
| Gran Autonomía en modo relajado: 0-100 y 400 m, s | 7,66 y 15,59 | Bevolt [12] |
| Performance: 0-60 mph, s | 2,8 con el pie de regalo; 3,0 sin él | Car and Driver [13], Edmunds [14] |
| Performance: 0-100 mph y 0-150 mph, s | 6,8 y 18,3 | Car and Driver [13] |
| Performance: 400 m | 11,0 s a 199-201 km/h | Car and Driver [13], Edmunds [14] |
| Performance: 60-0 mph, m | 33,2; 33,5 | Edmunds [14], MotorTrend por copia [20] |
| aceleración lateral, g | trasera de gran autonomía 0,84 | texto de Car and Driver, por copia [15] |
| | Long Range 0,92 con goma de cuatro estaciones (no dice qué tracción) | Edmunds [19] |
| | Performance 0,92 / 0,95 / 0,97 | Car and Driver [13], MotorTrend por copia [20], Edmunds [14] |
| par del conjunto, N m | 420 / 493 / 741 | EV Database [6] |
| regeneración, frenada constante | 0,21 g | [16], y ensayo SAE 2020-01-0883 [17] |
| centro de gravedad, altura | 0,463 m (18,22 pulgadas, Model 3 de 2018 con conductor) | NHTSA [18] |

El «pie de regalo» (rollout) es la costumbre americana de empezar a contar cuando el coche ya ha rodado 30 cm. Vale entre 0,2 y 0,3 s.

### Estimaciones: no hay dato público

| dato | puesto | por qué |
|---|---|---|
| 0-100 real de la Performance | 3,2 s | Edmunds da 3,0 a 96,6 km/h sin pie de regalo; hasta 100 faltan 0,1. Car and Driver da 2,8 con él, unos 3,15. EV Database dice 3,4. No encontré ensayo europeo |
| 100-0 de la Performance | 36 m | 33,4 m desde 96,6 km/h, llevado a 100 |
| momentos de inercia | giro 3.050 a 3.180 kg m² | una reconstrucción de la NTSB [21] da unos 3.321 para un Model 3 anterior; se baja un poco porque esa cifra es una aproximación general |
| muelles | 27 a 45 kN/m por rueda | Tesla no los publica. Se buscan frecuencias de 1,30 y 1,45 Hz (berlina firme) y unos 3° de balanceo por g; la Performance, un 40 % más dura |
| estabilizadoras y amortiguadores | ver `params.ts` | ajustados para ese balanceo y para que el coche no bote. El amortiguador es casi el doble de firme por debajo de 0,11 m/s (`damperLow`, `damperKnee`): sin eso el coche se queda balanceando al bajar de un bordillo |
| centros de balanceo y brazos | 7 y 11 cm; 35 % y 50 % | valores normales en doble triángulo y multibrazo |
| inercia del rotor | 0,036 a 0,046 kg m² | motores de imanes de ese tamaño |
| agarre en mojado | 71 a 76 % del seco a 60 km/h con 1 mm | pruebas de neumáticos del ADAC [22]: de 80 a 0 en mojado, 28 a 37 m según goma. No hay ensayo del coche en mojado |
| potencia máxima de regeneración | 62 / 85 / 90 kW | medidas de dueños [23]; Tesla solo dice que depende de carga y temperatura |
| qué quita «estándar» frente a «insana» | 20 % del par y tope de 300 kW | Tesla no lo dice. En las otras dos versiones no existe «insana» y es igual que estándar |
| modo «relajada» de la trasera y de la Performance | 0-100 en 9,05 y 7,59 s | solo hay ensayo de la Gran Autonomía (7,66 s; aquí 7,41). Las otras dos llevan la misma idea |
| charco: lo que frena a la rueda | 110 (en `car.ts`) | ajustado para que un charco de 6 mm en un solo lado, a 130 km/h, tire del coche 4,5° por segundo y lo aparte 0,6 m |

## Lo que mide aquí

`node test/fisica.medidas.ts`. En seco, batería al 90 %, aceleración insana.

| | trasera | real | Gran Autonomía | real | Performance | real |
|---|---|---|---|---|---|---|
| 0-50 km/h, s | 2,99 | 3,0 | – | – | – | – |
| **0-100 km/h, s** | 6,32 | 6,3 | 4,50 | 4,5 | 3,31 | 3,2 |
| 0-160 km/h, s | 14,06 | 14,3 | – | – | 7,00 | 7,0 |
| 0-200 km/h, s | – | – | – | – | 11,12 | 11,0 |
| 80-120 km/h, s | 3,43 | 3,5 | 2,45 | 2,4 | – | – |
| 400 m, s | – | – | 12,77 | 12,7 | 11,31 | 11,2 |
| **velocidad máxima, km/h** | 201 | 201 | 201 | 201 | 262 | 261 |
| **100-0 km/h, m** | 38,3 | 38,4 | 36,8 | 37,0 | 35,7 | 36,0 |
| **lateral en 50 m de radio, g** | 0,85 | 0,85 | 0,87 | 0,88 | 0,95 | 0,95 |
| giro entre bordillos, m | 11,8 | 11,7 | 11,8 | 11,7 | 11,8 | 11,7 |
| suelta a 50 y a 20 km/h, m/s² | 2,06 | 2,06 | 2,06 | 2,06 | 2,06 | 2,06 |
| suelta a 100 km/h, m/s² | 1,45 | – | 1,84 | – | 1,94 | – |
| kWh/100 km a 110 / 130 | – | – | 14,6 / 18,2 | 14,7 / 18,6 | – | – |

**Qué está ajustado.** El agarre del neumático está puesto para que salgan el 100-0 y el lateral. El par y la caída de potencia de la trasera y de la Performance, para que salga su aceleración. La velocidad máxima es un límite de programa. En esas filas, coincidir solo dice que el ajuste está bien hecho.
**Qué sale solo.** El 0-100, el 80-120 y los 400 m de la Gran Autonomía y los 400 m de la Performance: ahí el error es del 0 al 2 %.

El peor de los cuatro en negrita se va un 3,3 %. A 100 km/h la regeneración la limita la potencia que admite la batería, por eso frena menos.

En mojado (0,8 mm de agua): 0-100 en 7,02 / 4,54 / 3,81 s, 100-0 en 53 / 51 / 48 m y lateral de 0,64 / 0,67 / 0,74 g.

## Cómo se conduce

- **Un pedal.** Suelto, regenera; un poco pisado, rueda solo (el punto depende de la velocidad: 4,5 % parado, 14,5 % a 108 km/h); de ahí en adelante, empuja. Con «mantener» se para del todo y los discos lo sujetan. Con «avanzar» se queda a 5,5 km/h.
- **Luz de freno** con el pedal, con el coche sujeto y con una regeneración de más de 1,3 m/s²; se apaga por debajo de 0,7.
- **Batería casi llena** (más del 92 %): no cabe la regeneración y los discos ponen lo que falta, así el pedal se siente igual.
- **Potencia según la carga**, con la curva medida por Bevolt. Con la batería a cero, el coche sigue a paso lento.
- **Control de tracción**: el par del motor no puede llevar las ruedas más allá de su mejor deslizamiento. Si patina una sola, la frena. **Estabilidad**: frena la rueda de fuera delante si la cola se va, y la de dentro detrás si el morro se abre. `track` de 0 a 1 suelta las dos cosas y manda más par detrás. Lo que gira el coche se compara con lo que daría un Model 3 normal con ese volante (velocidad característica, con 0,13 s de retraso), no con un número fijo.
- **Freno de mano**: en la calle hace lo que el botón P con el coche en marcha: frena las cuatro ruedas con ABS y no cruza el coche. En modo Pista bloquea las de atrás.
- **Modo Pista**: con freno de mano y gas la cola sale 33° y el coche se deja recoger. Sin él, ninguna maniobra de quien empieza pasa de 6,2°.
- **Teclado**: por debajo de 12 km/h la tecla es un ángulo, a tope en 0,63 s. En marcha pide una parte del agarre (93 % a fondo, menos por encima de 80 km/h). El pedal de una tecla entra deprisa al principio y despacio al final (`HANDS.kick`, `HANDS.ease`): 20 % del empuje en 0,15 s, 50 % en 0,25 y a fondo en 0,43. Al soltar deja de empujar en 0,13 s y llega a media regeneración en 0,28. **Volante**: `mode.wheel = true` y va directo, de tope a tope.
- **Marcha atrás**: tecla de freno con el coche parado. Con `gearbox: 'manual'`, las teclas de marcha eligen D, N y R.

## El conductor automático

Sale en la demostración y en la repetición. Mira la trazada, calcula una velocidad para cada metro y pisa como una persona.

- El perfil de velocidad pasa dos veces por una ventana suave, más larga cuanto más deprisa se va (`PACE.round`). Así no hay escalones de pedal: primero suelta, luego frena, luego recoge.
- Mira por delante 8 m más 0,3 s de camino, y se aparta de la línea menos de 0,4 m.
- Ritmo de carrera (`PACE`) y de paseo (`PASEO`, con los límites de la calle).

| vuelta con la calle húmeda (0,35 mm) | trasera | Gran Autonomía | Performance |
|---|---|---|---|
| saliendo parado | 1:48,2 | 1:41,8 | 1:36,8 |
| lanzado | 1:43,4 | 1:37,8 | 1:33,5 |

De paseo tarda 4:40. No toca ningún muro.

## El Model 3 anterior (2017–2023)

El de los faros anchos, como era al final: 2021 a 2023. Se elige con `Car.use({ coche: 'anterior', version })`. Si no se dice nada, el coche es el nuevo. Los números están en `GARAJE.anterior` (`params.ts`).
Lo que no sale aquí es igual que en el nuevo.

### De Tesla y de la homologación

| dato | trasera (batería LFP) | Gran Autonomía | Performance | fuente |
|---|---|---|---|---|
| masa en vacío, kg (delante / detrás) | 1.751 (844 / 907) | 1.834 (919 / 915) | 1.834 (919 / 915) | [24], coches hechos en Shanghái |
| batalla y vías, m | 2,875 y 1,580 / 1,580 | igual | igual | [24] |
| largo × ancho × alto, m | 4,694 × 1,850 × 1,443 | igual | igual, 2 mm más baja | [24] [26] |
| voladizos delante / detrás, mm | 841 / 978 | igual | igual | [24] |
| neumáticos | 235/45 R18 | 235/45 R18 | 235/35 R20 en las cuatro | [26] [30] |
| volante, vueltas de tope a tope | 2,00 | 2,00 | 2,00 | [25] |
| diámetro de giro entre bordillos, m | 11,6 | 11,6 | 11,6 | [25] |
| potencia que apunta la EPA, kW | 192 | 276 (2023) | 321 | [27] |
| potencia y par de catálogo | 208 kW, 420 N m | 324 kW, 493 N m | 377 kW, 660 N m | [28] |
| velocidad máxima, km/h | 225 | 233 | 261 | [25] [28] |
| batería útil, kWh | 61 | 79 | 78 | [29] [31] |
| rodadura A, B, C (lbf, lbf/mph, lbf/mph²) | 37,17 · 0,047 · 0,0144 | 34,08 · 0,2413 · 0,0129 | 49,01 · −0,2001 · 0,0200 | [27] |
| discos delante / detrás, mm | 320 / 335 | 320 / 335 | 355 / 335 | [25] |

Para el menú, lo que decía Tesla: 0-100 en 6,1 / 4,4 / 3,3 s y 225 / 233 / 261 km/h [28]; 491 / 602 / 547 km WLTP [37].

### De ensayos

| dato | valor | fuente |
|---|---|---|
| trasera: 0-100, s | 6,3 | RACV [32] |
| trasera: 60-100, s | 2,8 | ADAC [28] |
| trasera: 100-0, m | 34,4 con goma de verano; 37,9 con la de cuatro estaciones | ADAC [28] |
| Gran Autonomía: 0-100, s | 4,5 (2023); 4,8 (2021) | Auto Zeitung [31], auto motor und sport [33] |
| Gran Autonomía: 100-0, m | 36,4 frío, 35,5 caliente; 34,1 | Auto Zeitung [31], ADAC [28] |
| Performance: 0-50 / 100 / 130 / 160 / 180 / 200, s | 1,7 / 3,6 / 5,7 / 8,7 / 11,3 / 14,9 | AUTO BILD [30] |
| Performance: 60-100 y 80-120, s | 1,6 y 2,1 | AUTO BILD [30] |
| Performance: 0-100, s | 3,5; 3,6 | Auto Zeitung [31], auto motor und sport [33] |
| Performance: 100-0, m | 34,3 frío y caliente; 36,0 y 35,2 | AUTO BILD [30], Auto Zeitung [31] |
| Performance: 70-0 mph, m, y lateral, g | 44,8 (35,3 desde 100 km/h); 0,95 y 0,96 | Car and Driver [34] |
| lateral con goma de cuatro estaciones de 18 pulgadas, g | 0,84; 0,85 | Car and Driver [34], Edmunds por copia [35] |
| ruido dentro a 130 km/h, dB(A) | trasera 68,1; el nuevo 66,2 | ADAC [28] [10] |
| nota del ADAC a la suspensión (1 es lo mejor) | 3,2; el nuevo 2,5 | ADAC [28] [10] |

### Estimaciones

| dato | puesto | por qué |
|---|---|---|
| cuánto más seca es la suspensión | muelles un 15 % más duros; en un golpe rápido, un 40 % más de amortiguador | se sabe el sentido, no la cifra. Tesla ablandó los muelles del nuevo y le puso amortiguadores que ceden con los golpes rápidos [36]; el ADAC le subió la nota; para Edmunds, la Performance anterior «castiga» y la nueva no [14] |
| muelles de la Performance anterior | parientes de los de su Gran Autonomía | solo baja 2 mm respecto a ella |
| lateral de la trasera y la Gran Autonomía | 0,90 g | entre la goma de cuatro estaciones y la Performance; no hay ensayo con goma de verano |
| motores de la trasera y la Gran Autonomía | los del nuevo | la EPA les apunta los mismos kilovatios en 2023 y en 2024 |
| caída de potencia de la Performance | 336 kW a 80 km/h y 235 a 200 | ajustada a la curva de AUTO BILD |
| sustentación de la Performance | un 56 % más que la nueva | Tesla dice que la nueva levanta un 36 % menos [36] |
| agarre en mojado, inercias, frenos y regeneración | como en el nuevo | no hay ensayo del coche en mojado |

La Performance anterior solo tiene dos modos de aceleración, relajado y deportivo [25]. Aquí «estándar» e «insana» son el deportivo.

### Lo que mide aquí

`node test/fisica.medidas.ts anterior`. En seco, batería al 90 %.

| | trasera | real | Gran Autonomía | real | Performance | real |
|---|---|---|---|---|---|---|
| 0-50 km/h, s | – | – | – | – | 1,70 | 1,7 |
| **0-100 km/h, s** | 6,31 | 6,3 | 4,53 | 4,5 | 3,67 | 3,6 |
| 60-100 km/h, s | 2,74 | 2,8 | 1,99 | 2,1 (el nuevo) | 1,64 | 1,6 |
| 0-160 km/h, s | – | – | – | – | 8,46 | 8,7 |
| 0-200 km/h, s | – | – | – | – | 14,70 | 14,9 |
| **velocidad máxima, km/h** | 224 | 225 | 233 | 233 | 260 | 261 |
| **100-0 km/h, m** | 34,3 | 34,4 | 34,5 | 35,3 | 34,6 | 35,0 |
| **lateral en 50 m de radio, g** | 0,90 | 0,90 (estimado) | 0,90 | 0,90 (estimado) | 0,96 | 0,955 |
| giro entre bordillos, m | 11,7 | 11,6 | 11,7 | 11,6 | 11,7 | 11,6 |

El peor de los cuatro en negrita se va un 2,2 %.
Con baches suaves a 50 km/h, la carrocería tiembla del 11 al 15 % más que en la misma versión del nuevo; al pisar una tapa hundida, del 11 al 12 %.
El volante es algo más directo: 10,3 vueltas de aro por una de rueda, contra 10,6 [36].
Dentro suena algo más: 2 dB(A) a 130 km/h. De eso se cuida `src/audio` (`ANTES`, en `road.ts`).

## La ayuda para no salirse (solo en el barrio)

Ajustes → «Para los niños» → «Ayuda para no salirse». De fábrica, apagada. Está en `src/barrio/ayuda.ts`; el camino lo saca de la red de calles, como el piloto (`src/barrio/piloto.ts`).

- Suma al volante de quien conduce. Si no toca nada, lleva el coche por su carril: en un cruce sigue recto y en una curva la toma sola. Si gira hacia una calle cercana, frena y le mete en ella.
- Antes de cada paso mira quince arcos posibles. Si el del niño acaba en una casa, un bordillo o un coche aparcado, tira hacia el hueco más parecido y frena suave, 4 m/s² como mucho.
- Con ella puesta, el volante a fondo da una curva de 5,6 m de radio, no menos.
- Marcha atrás y a menos de 5 km/h no hace nada. Al salirse de la calzada ayuda a volver dos segundos; después, solo si la calle está a menos de 6 m y el coche va hacia ella.
- Tras un susto va a 27 km/h como mucho unos segundos. Si el niño insiste entre 2,4 y 4 s, le deja salir.

Medido el 23-dic-2026 con el mapa de las 10:34 y tres niños simulados, 12 minutos cada uno, con tope de 50 km/h: `node test/barrio_ayuda.ts minutos=12 base=real`. Con niños de verdad no se ha probado.

| niño | ayuda | km | m fuera por km | golpes por km | tecla R por km |
|---|---|---|---|---|---|
| solo acelera | no | 6,9 | 418 | 6,1 | 9,5 |
| solo acelera | sí | 5,8 | 0 | 0 | 0 |
| gira tarde y de más | no | 3,1 | 454 | 48,7 | 17,2 |
| gira tarde y de más | sí | 4,9 | 62 | 1,2 | 0,2 |
| zigzag sin mirar | no | 3,3 | 467 | 41,0 | 24,6 |
| zigzag sin mirar | sí | 4,5 | 129 | 2,7 | 3,1 |

Entrar en una bocacalle pulsando 10 m antes, a 30 km/h: 49 de 56 con ayuda y sin ella. Se sale de la calzada en 11 con ayuda y en 31 sin ella (`node test/barrio_ayuda.ts esquinas base=real`). Rehacer el camino cuesta 1,5 ms de mediana y 9 ms como mucho, hasta cuatro veces por segundo mientras se gira.

## Choques

El coche es, visto desde arriba, un rectángulo de esquinas redondas (48 cm). Los muros son segmentos con una cara buena.

- Todos los contactos se resuelven a la vez con impulsos acumulados. En la unión de dos tramos no hay pico, así que no engancha.
- Un muro de más de 65 cm también para a un coche que vaya por el aire: del circuito no se sale.
- La valla cede hasta 30 cm y roba más velocidad. Un coche aparcado (cuatro muros `coche` unidos) se mueve hasta 70 cm: `car.body.walls.parked[i]` da cuánto (`x`, `y`, `yaw`), y `walls.owner[wall.index]` dice de qué coche es cada muro. `body.mend()` lo devuelve a su sitio.
- En los avisos (`onTouch`, `CarEvent.solid`), el muro `i` se llama `track.solids.length + i`.

## Lo que cambia para quien usa la física

- `Car.use(ajustes)`, `car.drive.charge(0…1)` (la batería no se recarga al colocar el coche), `car.drive.powerMax` y `regenMax` en kW.
- `Car.use({ coche })` elige entre `'nuevo'` y `'anterior'`. En `car.p` están sus medidas: vías (`half`), rueda (`tyreR`), morro (`nose`), cola (`tail`) y media anchura (`halfW`).
- `CarState.steerWheel` va ahora de −385 a +385 grados (±360 en el anterior). `gear`: −1 R, 0 N, 1 D. `rpm` es el motor trasero. `boost`, `limiter`, `shifting` y `shifter` quedan a cero.
- `Car.used[i]` es lo que antes era `Car.use[i]`.
- `new Plan(track, PACE | PASEO, stopAt, car)`: con el coche como cuarto dato calcula para su versión. `Ai.reset()` rehace el plan si ha cambiado.
- `controls.clutch = 1` desconecta los motores.
- `Driver` admite `mode.wheel` para un volante de verdad.

## Pruebas

| | |
|---|---|
| `node test/fisica.medidas.ts [nuevo\|anterior] [versión] [seco\|mojado]` | las tablas de arriba |
| `node test/fisica.aguante.ts [nuevo\|anterior] [golpes] [uniones] [aparcado] [azar] [bordillos] [suelos] [vueltas] [igual] [minutos=30]` | golpes, uniones, bordillos, piano, charco, pintura y comodidad, conducción al azar, vueltas y repetibilidad: 130 comprobaciones |
| `node test/fisica.mandos.ts [nuevo\|anterior] [versión] [mojado]` | teclado, mando, volante, un pedal, marcha atrás y las torpezas de quien empieza: 28 comprobaciones |

Conduciendo al azar durante minutos se admite un vuelco: sale lanzado de lado a 230 km/h contra un muro. En ese caso la prueba pone el coche en pie y sigue.

| suelo | qué pasa |
|---|---|
| piano | sacude como mucho 0,03 g |
| paso de peatones mojado | 50-0 pasa de 11,1 a 12,7 m |
| baches de la calle a 50 km/h | 0,06 a 0,075 g |
| bajar de un bordillo | asentado en 1,6 s |

Las pruebas viejas (`physics.*`, `feel*`, `crash`, `body`) son del coche de rally y de su etapa: ya no arrancan.

## Fuentes

1. Manual del Model 3 (2024 en adelante), dimensiones y pesos: https://www.tesla.cn/ownersmanual/model3/en_cn/GUID-56562137-FC31-4110-A13C-9A9FC6657BF0.html
2. Manual, subsistemas: https://www.tesla.cn/ownersmanual/model3/en_cn/GUID-E414862C-CFA1-4A0B-9548-BE21C32CAA58.html
3. Manual, ruedas y neumáticos: https://www.tesla.cn/ownersmanual/model3/en_cn/GUID-FDDB10EF-FFA9-46EB-B8CC-03614AE92B6B.html · frenado y regeneración: https://www.tesla.cn/ownersmanual/model3/en_cn/GUID-3DFFB071-C0F6-474D-8A45-17BE1A006365.html
4. EPA, homologación de la trasera 2024: https://dis.epa.gov/otaqpub/display_file.jsp?docid=59808&flag=1
5. EPA, homologación de la Gran Autonomía y la Performance 2024: https://dis.epa.gov/otaqpub/display_file.jsp?docid=60566&flag=1
6. EV Database: https://ev-database.org/imp/car/3740/Tesla-Model-3-RWD · https://ev-database.org/imp/car/3331/Tesla-Model-3-Long-Range-AWD · https://ev-database.org/car/3841/Tesla-Model-3-Performance
7. https://insideevs.com/news/684644/new-model-3-is-tesla-most-aerodynamic-car-ever-cd-0-219/
8. https://thedriven.io/2023/09/07/ev-range-on-australian-highways-why-model-3-beats-all-other-electric-cars-on-efficiency
9. AUTO BILD: https://www.autobild.de/artikel/tesla-model-3-test-28669529.html · trasera de gran autonomía: https://www.autobild.de/artikel/bmw-i4-edrive40-mercedes-cla-250-tesla-model-3-rwd-test-28487757.html
10. ADAC: https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/tesla/tesla-model-3-test/ · ficha de la Performance: https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/tesla/model-3/1generation-facelift/334783
11. ArenaEV: https://www.arenaev.com/2024_tesla_model_3_long_range_review-news-3760.php
12. Bevolt, superprueba: https://www.bevolt.com/fr-fr/automobile/essais-et-tests/supertests-electrique/227417-essai-tesla-model-3-grande-autonomie-les-consommations-et-autonomies-mesurees-de-notre-supertest/
13. Car and Driver: https://autos.yahoo.com/2024-tesla-model-3-performance-200000618.html · https://autos.yahoo.com/highland-tesla-model-3-performance-200000182.html
14. Edmunds: https://www.edmunds.com/car-news/2024-tesla-model-3-performance-full-rating.html
15. https://invoice-pricing.com/cars/news/newest-tesla-model-3-is-much-quieter-than-previous-versions-and-has-greater-highway-range/
16. https://www.propertycasualty360.com/2020/08/25/putting-on-the-brakes-regenerative-braking-in-accident-reconstruction/
17. https://trid.trb.org/view/1701905
18. NHTSA, 8-ago-2018 (leído a través del extracto del buscador): https://downloads.regulations.gov/NHTSA-2001-9663-0419/attachment_1.pdf
19. Edmunds, prueba de larga duración: https://www.edmunds.com/tesla/model-3/2024/long-term-road-test/ · https://www.edmunds.com/car-news/2024-tesla-model-3-video-comparison-long-term-update.html
20. Copia del ensayo de MotorTrend de la Performance de 2026: https://wigoostore.com/blogs/news/the-2026-model-3-performance-is-a-2-8-second-bargain-with-a-265-mile-reality-check
21. NTSB, especificaciones para reconstruir un accidente: https://data.ntsb.gov/Docket/Document/docBLOB?ID=14402004&FileExtension=pdf&FileName=%2101+-+Reconstruction+Group+Attachment+-+Vehicle+Specifications+Tesla+Model+3-Rel.pdf
22. ADAC, neumáticos de verano: https://de.tyrereviews.com/Tyre-Tests/2024-ADAC-Summer-Tyre-Test.htm · https://de.tyrereviews.com/Tyre-Tests/2025-ADAC-Summer-Tyre-Test.htm
23. https://evkx.net/models/tesla/model_3/model_3/ · https://evkx.net/models/tesla/model_3/model_3_performance/ · https://teslamotorsclub.com/tmc/threads/max-regen-kw.205243/

Del Model 3 anterior:

24. Manual 2017–2023, dimensiones y pesos: https://www.tesla.cn/ownersmanual/2017_2023_model3/en_cn/GUID-56562137-FC31-4110-A13C-9A9FC6657BF0.html
25. Manual 2017–2023, subsistemas: https://www.tesla.cn/ownersmanual/2017_2023_model3/en_cn/GUID-E414862C-CFA1-4A0B-9548-BE21C32CAA58.html · modos de aceleración (extracto del buscador): https://www.tesla.com/ownersmanual/2017_2023_model3/en_us/GUID-8EAFF5D8-7209-45ED-A7E0-508FFA60C530.html
26. Manual 2017–2023, ruedas y neumáticos: https://www.tesla.cn/ownersmanual/2017_2023_model3/en_cn/GUID-FDDB10EF-FFA9-46EB-B8CC-03614AE92B6B.html
27. EPA, coches ensayados en 2021, 2022 y 2023: https://www.epa.gov/node/156159
28. ADAC, trasera de 2022 (con los datos de catálogo de las tres): https://assets.adac.de/image/upload/Autodatenbank/Autotest/at6207-tesla-model-3/tesla-model-3.pdf · Gran Autonomía de 2019: https://assets.adac.de/image/upload/Autodatenbank/Autotest/Tesla_Model_3_Long_Range_AWD_ybki8e.pdf
29. Green NCAP, 2022: https://www.greenncap.com/assessments/tesla-model-3-2022-0099/
30. AUTO BILD, Performance, 26-ago-2023: https://www.autobild.de/artikel/bmw-i4-model-3-nio-et5-elektroautos-im-test-22910299.html
31. Auto Zeitung, Performance de 2022: https://www.autozeitung.de/bmw-i4-tesla-model-3-vergleichstest-201418.html · Gran Autonomía de 2023: https://www.autozeitung.de/bmw-i4-hyundai-ioniq-6-mercedes-eqe-nio-et5-tesla-model-3-vergleichstest-204475.html
32. RACV, trasera de 2022: https://www.racv.com.au/royalauto/transport/reviews/tesla-model-3-rwd-review-2022.html
33. auto motor und sport, Performance de 2022: https://www.auto-motor-und-sport.de/test/kosten-realverbrauch-tesla-model-3-performance/technische-daten/
34. Car and Driver: https://autos.yahoo.com/2018-tesla-model-3-performance-165000366.html · https://autos.yahoo.com/tested-2019-tesla-model-3-190200890.html
35. https://insideevs.com/news/337715/watch-tesla-model-3-get-track-tested-with-18-19-inch-wheels/
36. Lo que cambió en el nuevo: https://notateslaapp.com/news/1679/2024-tesla-model-3-highland-chassis-upgrades · https://www.cars.com/articles/2024-tesla-model-3-review-my-how-youve-improved-483077 · https://www.tesla.com/blog/introducing-new-model-3-performance (los dos últimos, por el extracto del buscador)
37. https://carwiki.de/tesla-model-3-reichweite/ (extracto del buscador)

Potencia según la carga en la Performance: https://teslamotorsclub.com/tmc/threads/2024-highland-tesla-model-3-performance-deep-dive.329843/
Car and Driver, Edmunds, el manual y la NHTSA se leyeron en parte por copias o por el extracto del buscador, porque sus páginas no dejan entrar a un programa.
