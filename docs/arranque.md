# Cómo arranca, y cómo se mira que no dé tirones

De 21 s a 10 s la primera vez, y de 14 a 7 las siguientes, con la tarjeta ocupada por otros programas. Con ella libre, unos 8 y 6.

## Qué lo hacía lento

1. **Los 100 MB de la ciudad se leían tres veces**: los piden la ciudad, los coches y la gente, y el cargador los olvidaba al servirlos. Ahora `Loader.adelanta()` los pide de una vez y los guarda hasta `release()`.
2. **Las piezas cargaban en fila.** Ahora van a la vez (`Scene.deGolpe` en `src/app/scene.ts`): ficheros, luz con el coche, ciudad y gente. Lo que se engancha al pintor (coche por fuera, reflejos, agua) sí va en su orden.
3. **Los sombreadores se compilaban en el primer dibujo**, uno detrás de otro. Ahora se encargan mientras llegan los ficheros (`Renderer.adelanta`, `src/render/tubos.ts`, y `conEspejos` en `src/render/parts.ts` para los de los reflejos).

Si algo falla al ir todo junto, la página lo apunta, se recarga sola y carga pieza a pieza (`enFila`), que dice cuál está rota y abre sin ella.

## Herramientas (desde la raíz, con `node`)

| qué | para qué |
|---|---|
| `herramientas/tapan.ts` | en la repetición: postes y carteles pegados a la lente, y si el coche se sale o lo tapa una casa |
| `herramientas/busca_tripode.ts DESDE HASTA S0 S1` | propone sitios para un trípode |
| `herramientas/cortes.ts` | en qué segundo empieza cada toma |
