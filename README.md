# Drive your Tesla

**A Tesla Model 3 in a wet city at dusk, in your browser.** WebGPU, no game engine.

![A white Tesla Model 3 parked at the start of a street circuit at dusk, next to an inflatable dinosaur with a chequered flag](src/ui/carga.webp)

This is a modified version of [RallyBench (Trollvei 84)](https://github.com/matthewthedude/rallybench) by [Matthew Abides](https://x.com/matthewabides), MIT licence. From the original come the renderer, the way the light is computed, the water and much of the physics. This version has another car, another city, another physics and other sounds. The interface is in Spanish.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer and a browser with WebGPU (a recent Chrome or Edge).

```sh
npm install
npm run dev
```

Then open <http://localhost:5199/>. Nothing is sent outside your computer.

## Two modes

| Mode | Page | What it is |
| --- | --- | --- |
| Race («Carrera») | `index.html` | A 2,386 m street circuit at night in the rain, with people behind the barriers, traffic and a replay. From the menu you choose a free drive («Paseo») or laps against the clock. |
| Neighbourhood drive («Paseo por el barrio») | `calle.html` | A free drive by day through a real neighbourhood. Its map data is **not** in this repository: it is in [drive-your-neighborhood](https://github.com/ShalafiCoren/drive-your-neighborhood). Put it in `datos-barrio/` or point the variable `BARRIO_DIR` at it. Without it, this page says that a part of the game is missing. |

## Wraps

A wrap is a 1024 × 1024 PNG with transparency, drawn on Tesla's wrap template for the Model 3. The folders where the game looks for them are listed in `wraps.json`, relative to this folder. Create `wraps/mis-wraps/`, drop a PNG there, and it shows up in the gallery a few seconds later. No drawings come with this repository, and `.gitignore` keeps the `wraps/` folder out of git.

During development `vite.config.ts` serves the wraps itself. If you have a separate wraps server, set `WRAPS_SERVIDOR` to its script and Vite starts it instead.

## Tests and build

```sh
npm test               # pace, body, partida, fisica.aguante, audio_prueba: all pass
npm run build          # type check of src/, then builds the game into dist/
npm run typecheck      # the whole project with its tests: 37 errors, all in old test pages
npm run check-release  # looks for private data in dist/ before you publish a build
```

Some tests and test pages of the original no longer match this version: `physics.test.ts`, `track.test.ts`, `scores.test.ts`, `crash.test.ts` and `damage.test.ts` import files that this version removed. `npm run build` checks only `src/` (`tsconfig.build.json`), so they do not stop it.

`npm run check-release` looks for names, paths and addresses that should not go public. Here it reports 4 finds in `public/assets/ciudad/luz.pack`. They are bytes of a light table that happen to look like drive paths (`E:\`, `G:\`), and the file is the same as in the original game.

`pipeline/` holds the scripts that made the data in `public/assets` (Python, NumPy, Pillow and Blender). Some need source files that are not here, such as Tesla's model in `fuente_coche/`. `herramientas/` holds small tools for the data packs and for the replay.

## What is not included, and why

- The neighbourhood map data: it is a separate project, [drive-your-neighborhood](https://github.com/ShalafiCoren/drive-your-neighborhood).
- The wrap drawings: they belong to their author. Only the list of folders (`wraps.json`) is here.
- Photos and videos of the author's own car.
- The wraps server, the desktop launcher and the tools that put the game on a website: they only work on the author's computer.
- Tesla's source model, which `pipeline/tesla` reads to rebuild the car.

## Licences

- Code: MIT, see [LICENSE](LICENSE). Copyright (c) 2026 @matthewabides for the original, and Copyright (c) 2026 ShalafiCoren for the code changes.
- Assets of the original game: Creative Commons Attribution 4.0, "Trollvei 84 by @matthewabides". Details in [CREDITS.md](CREDITS.md).
- New assets of this version, such as the city and the mascot in `public/assets/ciudad`: Creative Commons Attribution 4.0, "Drive your Tesla by ShalafiCoren".
- Third parties: the people come from the Microsoft Rocketbox Avatar Library (MIT, notice in [public/licences.txt](public/licences.txt)); meshoptimizer (MIT); scans from Poly Haven (CC0); crash recordings from Freesound (CC0); the Special Gothic typeface (SIL Open Font License 1.1, [src/ui/fuentes/OFL.txt](src/ui/fuentes/OFL.txt)).
- The 3D model of the Tesla Model 3 (`public/assets/tesla` and the parked cars in `public/assets/ciudad/aparcados.pack`) belongs to Tesla, Inc. and is not covered by the licence of this repository.

## En español

**Conduce tu Tesla**: un Tesla Model 3 por una ciudad mojada al anochecer, en el navegador. Es una versión modificada de RallyBench, de Matthew Abides, con licencia MIT.

Para arrancarlo hace falta Node.js 22.18 o más nuevo. Se escribe `npm install` y después `npm run dev`, y se abre <http://localhost:5199/>.

Tiene dos modos. «Carrera» es `index.html`: un circuito urbano de noche, con paseo libre o vueltas contra el reloj. «Paseo por el barrio» es `calle.html`: necesita los datos del mapa, que están en el repositorio [drive-your-neighborhood](https://github.com/ShalafiCoren/drive-your-neighborhood).

Los vinilos se dejan en las carpetas de `wraps.json`. Los dibujos no vienen. El modelo del coche es de Tesla, Inc. y no está bajo la licencia de este repositorio.

El código lleva licencia MIT. Los recursos llevan CC BY 4.0: los del original y los nuevos, como la ciudad y la mascota.
