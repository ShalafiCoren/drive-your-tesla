# La gente

2.851 personas en toda la ciudad, hechas con 22 adultos de Microsoft Rocketbox (MIT) con la ropa y el pelo teñidos de otra forma en cada copia. Solo se calculan las que están cerca de la cámara: entre 260 y 390.

| quién | cuántos | dónde |
|---|---|---|
| público | 271 | de pie detrás de las vallas: la acera y la isleta de la salida, la glorieta y el paseo del puerto (`publico` de `ciudad.pack`) |
| andando | 2.244 | vueltas a las manzanas y al paseo, solos o en parejas, con y sin paraguas |
| sentados | 184 | las terrazas: algo menos de la mitad de las `sillas` de `ciudad.pack`, por mesas |
| parados | 152 | mirando un escaparate, esperando en un cruce o charlando |

Página de prueba: `/test/gente.html?x=&y=&z=&az=&el=&fov=&coche=x,y,velocidad&faros=1&t=segundos`. Con `solo=1` quita la ciudad; con `fila=22,.9,0` pone una fila de muestra. `await __paso(t, [x, y, z, velocidad], imagenes, [x, y, z, az, el])` pone el mundo en un segundo dado.

- **De dónde sale**: `pipeline/ciudad/gente_baja.py` baja personas y movimientos. `gente_calle.py` calcula los caminos y los parados. `gente.py` hace lo demás en tres pasos: `personas` y `movimientos` en Blender, `junta` con Python. Sale `gente.pack` (12 MB).
- **Si cambia la calle** (`calle.py`, `malla.py` o `trastos.py`): `gente_calle.py OBRA` (2 minutos) y `gente.py junta OBRA SALIDA` (1 minuto). Si no, la gente atraviesa lo nuevo.
- **Quién es quién** (`src/ciudad/gente.ts`): depende solo de las listas. A cada sitio le toca la persona que tiene su doble más lejos. Nadie lleva el color de quien tiene al lado. Los paraguas que se tocan van a alturas distintas.
- **Los caminos**: 43 vueltas cerradas, dos por manzana en sentidos contrarios, un punto cada medio metro. Guardan 0,23 m con postes, farolas, árboles y tapias, y 0,48 m con sillas y parados. Donde está el público o una tapia cierra la acera, se da media vuelta. Todos los de un camino llevan la misma velocidad media (1,15 a 1,39 m/s) y cada uno se adelanta y se retrasa hasta 1,2 m: así lleva su ritmo, hasta un 12 % más o menos, y nadie alcanza a nadie.
- **Que no patinen**: el paso avanza con los metros andados, no con el tiempo. `gente.py` (`avance`) mide con la malla de cada persona cuánto retrocede la suela que pisa en cada movimiento y le devuelve el vaivén a la cadera.
- **Cómo se mueven** (`wgsl/gente_mueve.wgsl`): la tarjeta calcula 48 huesos por persona, a 15 posturas por segundo (30 al andar). El público empieza a animar con el coche a 60 metros, y hasta a 80 si viene deprisa, cada uno a su distancia; tronco, cuello, cabeza y ojos siguen al coche. Quien anda gira solo cuello y cabeza, y no todos.
- **Repetible**: todo sale de `FrameInput.mundo` y de dónde está el coche. Lo único que dura es a quién no se pinta en una toma.
- **La repetición** (`despeja`): en cada corte a una cámara quieta se calcula quién va a pasar a menos de 5 metros de la lente en los 7 segundos siguientes, y ese no sale en toda la toma. Del público, solo quien esté a menos de 3 metros o tape el coche. Conduciendo no se aparta a nadie.
- **Cómo se pintan** (`wgsl/gente.wgsl`): cuatro niveles, a 9, 24 y 58 metros. El alfa de la lámina dice qué se tiñe. La luz es la de la calle, menos lo que tapan los vecinos. Quien no lleva paraguas tiene mojados el pelo y los hombros. La sombra de los zapatos se pinta aparte, hasta 48 metros.
- **En los reflejos**: niveles bajos, hasta 60 metros en el suelo y hasta 38 en la chapa. Sombra propia no echan.
