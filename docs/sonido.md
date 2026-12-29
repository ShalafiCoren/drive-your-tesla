# El sonido del coche

Un Tesla Model 3 por una ciudad húmeda, de noche. Todo se calcula en vivo; solo los golpes son grabaciones.

**Nadie lo ha oído todavía.** Está comprobado con medidas y espectrogramas. Las medidas dicen que cumple los números; no dicen si gusta.

El motor de partida es el de RallyBench (Matthew Abides, MIT). `audio.md` y `sounds.md` cuentan el coche de rally; de `sounds.md` sigue valiendo la lista de grabaciones y sus autores (todas CC0).

## Qué hay en cada fichero

| fichero | qué hace |
|---|---|
| `src/app/sound.ts` | une el juego y el sonido: oídos, señales, pausa y volúmenes |
| `src/audio/index.ts` | `GameAudio`: arranca el hilo de sonido y le manda una fila de números por imagen |
| `src/audio/controls.ts` | del estado del coche a esa fila: qué pisa cada rueda, contra qué choca, fachadas, mar |
| `src/audio/signals.ts` | cuándo toca cada señal y qué suena más bajo |
| `src/audio/synth.ts` | el sintetizador: reloj, mezcla, habitáculo, limitador. Aquí está `MIX`, la mano del volumen |
| `src/audio/engine.ts` | engranajes, motores, inversor y aviso a peatones |
| `src/audio/road.ts` | ruedas, agua, goma, piano, acera, viento y ciudad. Aquí está `LOUD`, en decibelios de verdad |
| `src/audio/crash.ts`, `clips.ts` | golpes, roces y piezas; lectura de las grabaciones |
| `src/audio/space.ts` | el coche oído desde la calle: distancia, dirección, Doppler, reflejo en el suelo y eco de las fachadas |
| `src/audio/calle.ts` | en la página: dónde están el público, las terrazas, los coches de la otra calzada y la bandera, y cuánto llega a cada oído |
| `src/audio/vecinos.ts` | en el hilo de sonido: los hace sonar con ese volumen, lado y tono. Aquí están `AIRE` (decibelios de verdad) y `MANDO` (la mano del volumen) |
| `src/audio/voces.ts` | las voces, las palmas, el silbido, el cubierto y la tela, calculados al arrancar (0,3 s) |
| `src/audio/kit.ts` | ruidos, golpes cortos y respuesta del habitáculo, calculados al arrancar (0,8 s) |
| `src/audio/dsp.ts`, `simd.ts`, `worklet.ts` | filtros, convolución, limitador; el hilo de sonido |

Datos: `public/assets/audio/crash.pack`, y de `ciudad.pack` las listas `publico` y `sillas`. `audio.pack` ya no se usa.

## Qué suena

- **Motor.** Cada silbido es un múltiplo exacto del giro: 31 y 9,185 por los engranajes, y 6, 12, 18, 36 y 54 por los polos y las ranuras. Sube con la velocidad. Con par suena más; al regenerar cambia de color, porque trabajan las otras caras de los dientes. Cada múltiplo cruza las resonancias de la carcasa y por eso crece y se apaga por el camino.
- **Inversor.** Una línea a 8,6 kHz, floja, solo por debajo de 25 km/h y con par.
- **Aviso a peatones.** Un acorde de mi menor hacia delante. Sube 0,6 % de tono por km/h, crece hasta los 30 y se calla entre 31 y 37. Marcha atrás: un mi grave que late. Si el coche se queda quieto con la marcha atrás puesta, vuelve al acorde de delante a los 0,5 s.
- **Ruedas.** Las cuatro por separado, cada una en su sitio; con la cámara detrás se abren un poco más de lo que están. Rodadura y siseo del agua van aparte. El siseo depende de los milímetros de agua de cada rueda. Los charcos pegan en el paso de rueda. La goma chilla solo si desliza; con agua, 10 veces menos, y rasga en vez de chillar.
- **Suelos.** Piano: un golpe cada 50 cm. Acera: baldosas de 40 cm. Pintura: un toque al subir y otro al bajar.
- **Viento.** Desde 50 km/h poco a poco. Dentro entra por los pilares.
- **Golpes.** Muro, fachada, valla de plástico (hueca y casi sin chapa), coche aparcado, farola, árbol y mueble, en tres fuerzas. Desde 23 km/h perdidos se rompe un faro y desde 32 se suelta plástico. El roce es un bucle.
- **Ciudad.** Rumor lejano, un coche que pasa a varias calles cada 5 a 16 s, gotas de las cornisas, y el mar en el Paseo Marítimo, por el lado que toca (se oye un poco desde la Avenida del Puerto).
- **Público.** Cuatro corros, 273 personas, cada una en su sitio. Conversan; se animan cuando el coche se acerca, a la distancia a la que se animan en la imagen, y con el verde y la meta. Con el coche despacio se distinguen gritos y silbidos sueltos. Las voces son calculadas: una garganta y una boca que va de vocal en vocal; 16 hablan, 28 gritan y 46 aplauden a la vez. Los graves y agudos son los de la voz alzada y el grito publicados [7].
- **Coches de la otra calzada.** Los 24 que se ven, con su distancia, su lado y su Doppler: rueda, agua, salpicones y un motor debajo. Suenan cuatro a la vez, los más cercanos.
- **Terrazas.** Conversación y algún cubierto donde hay gente sentada. Se oyen por debajo de 16 km/h y se apagan del todo a 43.
- **Bandera.** Un chasquido de tela justo en verde.
- **Señales.** Las notas del acorde del coche. Un toque por semáforo rojo, otro más largo al apagarse, y sector, vuelta, mejor vuelta y llegada.

Detrás del menú todo va 10 dB más bajo, y en la llegada, 6. En la pausa, silencio.

## Contra lo medido en coches de verdad

| | aquí | medido | fuente |
|---|---|---|---|
| dentro a 50 km/h, en seco | 56,8 dB(A) | 57 | [1] |
| dentro a 100 km/h | 63,0 dB(A) | 63 | [1] |
| dentro a 130 km/h | 66,8 dB(A) | 67 y 65,9 | [1] [2] |
| dentro a 130 km/h, en el Model 3 anterior | 2,0 dB(A) más | 1,9 más (68,1 contra 66,2) | ADAC, en `fisica_tesla.md` [28] y [10] |
| rodando a 80 km/h, a 7,5 m, en seco | 69,8 dB(A) | 71 en la etiqueta del neumático | [3] |
| aviso, parado en D, a 2 m | 52 dB(A) | 52,1 | [4] |
| aviso a 11 / 21 / 31 km/h | 58 / 64 / 68 dB(A) | 57,7 / 63,7 / 69,3 | [4] |
| aviso marcha atrás | 53 dB(A) | 53,2 | [4] |

El aviso late, así que baila medio decibelio de una medida a otra. En mojado, por fuera suben 4 dB a 80 km/h. Los niveles se han puesto para que salgan esas cifras: coincidir dice que el ajuste está bien hecho.

### De dónde sale cada cosa

| dato | fuente |
|---|---|
| dientes 31/81 y 24/83, iguales delante y detrás | [5] |
| motor trasero de 6 polos y 54 ranuras | [6] |
| volumen y tercios de octava del aviso, en un Model 3 de 2022 | [4] |
| notas del aviso y su balanceo | grabaciones 745146 y 635454 de Freesound, solo para medir |
| color de las ruedas en mojado | grabaciones 647278, 462862 y 795866 de Freesound, solo para medir |
| color del interior | grabación 867738 de Freesound (interior de un Model 3), solo para medir |
| chirrido: 960 a 1.390 Hz, con el doble 4 a 6 dB por debajo | grabaciones 71737 y 76805 de Freesound, solo para medir |

Ninguna de esas grabaciones está en el juego.

### Estimado, sin dato público

- Volumen del silbido del motor, fuera y dentro, y las resonancias de la carcasa.
- Ranuras del motor delantero (36, y 4 polos).
- La portadora del inversor.
- El aviso de un coche de 2024: el informe es de uno de 2022.
- El nivel del siseo en mojado, del piano y de la acera.
- La gente: 65 dB a un metro quien conversa, 80 quien anima, 74 quien aplaude. Un coche a 45 km/h sobre mojado, 70 dB a 7,5 m.

## Lo que se ha torcido a propósito

En un Model 3 de verdad el motor casi no se oye. Aquí asoma más (`MIX.motor`, `MIX.motorIn`) y las ruedas tapan menos (`MIX.wheels`). Por encima de 50 km/h las ruedas y el viento suben solo una parte de lo real (`fast`, `gale`): si no, a 200 km/h habría que bajar el volumen.

La gente va 12 dB por debajo de lo real, para que no tape al coche; las terrazas, 7 dB por encima de lo que les toca, para que se oigan. Dentro, el cristal quita menos de lo que quita el de verdad (`MANDO`).

Volumen final, LUFS, con el volumen del juego en 80 %:

| km/h | 0 | 20 | 50 | 90 | 130 | 200 |
|---|---|---|---|---|---|---|
| detrás del coche | −36 | −32 | −26 | −20 | −17 | −13 |
| en el capó | −35 | −29 | −26 | −16 | −13 | −12 |
| dentro | −50 | −37 | −31 | −29 | −28 | −25 |

La ciudad sola: −42. Un golpe contra un muro, por m/s perdidos (1, 3, 6, 10, 16 y 25): −26, −20, −16, −13, −11 y −11. Pico máximo: −1,5 dB.

La calle, detrás del coche, frente a todo lo demás:

| | la calle | lo demás |
|---|---|---|
| parado en la salida | −35 | −35 |
| los tres segundos después del verde | −22 | −23 |
| a 100 km/h junto al público | −22 | −20 |
| a 15 km/h por una terraza | −39 | −34 |
| lo mismo a 100, desde dentro | −36 | −29 |

## Si algo no gusta

| se nota que… | se toca |
|---|---|
| el motor se oye poco o demasiado | `MIX.motor` fuera, `MIX.motorIn` dentro |
| la calle mojada cansa | `LOUD.film` (siseo), `LOUD.spray` (charcos) |
| dentro va muy bajo | `MIX.inside` |
| el aviso molesta | `CHORD` en `engine.ts`; dentro, `MIX.horn` |
| los golpes asustan o no llenan | `MIX.crash` fuera, `MIX.crashIn` dentro |
| la ciudad o el mar | `MIX.city`; `LOUD.rumble`, `LOUD.pass`, `LOUD.sea` |
| el viento | `LOUD.gust` fuera, `LOUD.wind` dentro |
| lo que el Model 3 anterior suena de más por dentro | `ANTES` en `road.ts`: viento, golpes y rodar. El reparto sale de lo que Tesla dice que quitó en el nuevo |
| el público y las terrazas | `MANDO.gente` en `vecinos.ts`; dentro, `MANDO.genteDentro`; solo los gritos, `AIRE.vitor` |
| los coches de la otra calzada | `MANDO.coches`; dentro, `MANDO.cochesDentro` |
| las señales | `NOTES` en `synth.ts` |

Todo en decibelios: 3 más se nota, 10 más es el doble de fuerte.

**Página de escucha:** `/test/audio.html`. Los 27 sonidos por separado, con cuatro marcas para cada uno y un botón que copia las marcas. No suena nada hasta pulsar.

## Pruebas

Ninguna hace ruido.

| | |
|---|---|
| `node test/audio_prueba.ts` | 60 comprobaciones, un minuto y medio. Con `rompe=agua` y parecidos tiene que fallar |
| `node test/audio_banco.ts [dentro\|suelos]` | tablas de volumen por velocidad, cámara y capa; el aviso y el interior contra lo medido; si el motor asoma |
| `node test/audio_golpes.ts` | volumen de cada golpe por cosa y fuerza |
| `node test/audio_juego.ts salida.wav from=salida keys=ArrowUp:6.6-14` | la partida de verdad a un fichero. `calle=0` quita la gente y los coches; `lento=15` conduce a esa velocidad |
| `node test/audio_video.ts guion.json salida.wav` | el sonido de un vídeo grabado, con la calle |

Lo que gasta: entre el 2 y el 5 % de un núcleo en el hilo de sonido y 0,06 ms por imagen en la página. La calle, con todo sonando a la vez, es entre un 4 y un 10 % de lo del hilo.

## Fuentes

1. AUTO BILD, ensayo del Model 3 básico: https://www.autobild.de/artikel/tesla-model-3-test-28669529.html
2. ADAC: https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/tesla/tesla-model-3-test/
3. Michelin Pilot Sport 4 235/45 R18 98Y, ficha de una tienda: https://www.reifen.com/en-de/23545-r18-98y-michelin-pilot-sport-4-3528701492032
4. NHTSA, ensayo FMVSS 141 de un Model 3 de 2022: https://static.nhtsa.gov/odi/ctr/9999/TRTR-647687-2021-001.pdf
5. https://insideevs.com/news/518692/tesla-model-3y-drive-units/
6. Universidad de Swansea: https://cronfa.swansea.ac.uk/Record/cronfa62229/Download/62229__26157__c6f0b4fc21cf4def8c6613af2e1d7cbc.pdf
7. ANSI S3.5-1997, voz normal, alzada, fuerte y a gritos por octavas, leída en el código de MoSQITo: https://raw.githubusercontent.com/Eomys/MoSQITo/master/mosqito/sq_metrics/speech_intelligibility/sii_ansi/_speech_data.py
