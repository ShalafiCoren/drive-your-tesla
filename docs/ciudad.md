# La ciudad

Página de prueba: `/test/ciudad.html?x=&y=&z=&az=&el=&fov=` (metros y grados; `sin=azafata` quita una pieza). Se rehace con `registros/rehaz.sh` (malla, árboles y luz: unos 5 minutos de procesador).

## De dónde sale

| paso | fichero | qué hace |
|---|---|---|
| 1 | `pipeline/ciudad/trazado.py` | el plano: calles, línea central del circuito (2.386 m), glorieta, paseo marítimo |
| 2 | `pipeline/ciudad/solares.py` | manzanas, edificios con su estilo, farolas, árboles, vallas; qué oficio va en cada local |
| 3 | `pipeline/ciudad/calle.py` | balcones, toldos, banderolas, marquesinas, bancos, papeleras, semáforos, podio, palmeras, coches aparcados |
| 3b | `pipeline/ciudad/trastos.py` | lo que se le cuelga a una casa con los años (bajantes, aires, macetas, antenas, chimeneas), las terrazas de los bares, las flores, los libros y los arriates de la glorieta |
| 4 | `pipeline/ciudad/malla.py` | junta todo en `ciudad.pack` (1,7 millones de puntos en trozos) y `circuito.pack` (lo que usan la física y las cámaras) |
| 5 | `pipeline/ciudad/luz.py` | la luz: farolas, tiendas, ventanas, cielo del anochecer y dos rebotes, en el procesador (3 min) |
| aparte | `letreros.py`, `carteles.py`, `interiores.py`, `aparcados.py`, `arboles.py` | letreros (23 oficios, tres nombres cada uno), carteles con los wraps, cuartos y tiendas calculados con Cycles, otros Tesla, árboles |

## Lo que hace el sombreador

- **Fachadas** (`wgsl/fachada.wgsl`): un plano por edificio. Ventanas hundidas, persianas, cortinas y, detrás del cristal, un cuarto con fondo de verdad: foto calculada con Cycles más la distancia de cada punto. Las tiendas tienen puerta, nombre en vinilo y horario.
- **Tiendas vecinas**: van en serie alrededor de la manzana, cinco oficios más allá cada vez, de 23. Dos puertas seguidas nunca son la misma tienda.
- **Suelo mojado** (`calzada.wgsl`, `acera.wgsl`, `suelo_comun.wgsl`): el de RallyBench, con espejo de la calle y rugosidad del asfalto. Un foco entero dentro de un charco diminuto se recorta: parecía un píxel roto.
- **Coches aparcados** (`aparcados.wgsl`): tres modelos a tres niveles. Lo que reflejan no es la calle de verdad, es una que cuadra: ventanas, tiendas, farolas y cielo por encima de los tejados.
- **Tráfico**: 24 coches más de la misma lista, por la calzada de al lado, con las luces puestas, su sombra y el haz en el suelo. Van con `f.mundo`, el reloj de la calle, para que la repetición los vea donde estaban.
- **Portales** (`zaguan()` en `fachada.wgsl`): un pasillo con damero, buzones y escalera detrás de la reja, sin una sola cara de más.
- **Luz de alrededor** (`ambiente.wgsl`): un volumen con seis lados por punto. Lo leen el coche, la mascota, los árboles y la niebla.

## Cuidado con

- Si cambia el suelo, una fachada o un coche aparcado, hay que rehacer la luz: guarda sus sombras.
- Los sitios de los aparcados salen de un azar con semilla. Quien añada un sorteo en medio los mueve todos.
- El agua del espejo solo vale en el plano de la calzada; el paseo va 15 cm más alto y se nota si se mira muy de cerca.
