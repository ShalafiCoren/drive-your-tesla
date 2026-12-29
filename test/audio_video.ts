/** El sonido de un video hecho con herramientas/graba.py: juega el mismo guion en Node, fotograma a fotograma, y escribe lo que se oiria. No suena nada.
 *
 *   node test/audio_video.ts GUION.json SALIDA.wav
 *
 * Funciona porque la simulacion es exacta: los mismos pasos de 1/60 dan la misma vuelta. De cada toma se ejecuta su js (con __app.game de verdad y lo demas de mentira) y sus fotogramas sin grabar sirven para que el sintetizador llegue ya en marcha. */
// @ts-nocheck – corre en Node, y el proyecto no lleva los tipos de Node
import fs from 'node:fs';
import path from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { horaDe } from '../src/audio/calle.ts';
import { BEEPS, Controls, Ears } from '../src/audio/controls.ts';
import { BLOCK, SR } from '../src/audio/dsp.ts';
import { BEHIND, heardFrom, Signals } from '../src/audio/signals.ts';
import { Synth } from '../src/audio/synth.ts';
import { barrio, CLIPS, volumen, wav } from './audio_lib.ts';

const [, , guion, sale] = process.argv, g = JSON.parse(fs.readFileSync(guion, 'utf8')), assets = path.join(import.meta.dirname, '../public/assets/'), track = await Track.from(parsePack(new Uint8Array(fs.readFileSync(assets + 'ciudad/circuito.pack')))), game = new Game(track, { ...DEFAULT_SETTINGS }); game.counts = false;
globalThis.__app = { game, settings: { ...DEFAULT_SETTINGS }, p: {} }; globalThis.__wrap = async () => {}; globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
const DT = 1 / 60, partes = [], CALIENTA = Math.round(.35 * SR);
for (const t of g.tomas) {
  if (t.js) await (0, eval)('(async()=>{' + t.js + '})()');
  // cada toma estrena sintetizador: nada de lo anterior cuelga en la siguiente
  const synth = new Synth({ clips: CLIPS }), M = new Controls(), ears = new Ears(), pitidos = new Signals(), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), sin = t.sin ?? 0, total = Math.ceil((sin + t.n) * DT * SR / BLOCK) * BLOCK + BLOCK * 8, L = new Float32Array(total), R = new Float32Array(total); M.use(track); M.gente(await barrio()); M.volumes = [.8, 1, 1]; let k = 0, time = 0, held = false;
  for (let i = 0; i < total; i += BLOCK) {
    while (k < sin + t.n && k * DT <= i / SR) {
      k++; game.update(DT); const c = game.car, v = game.view, hud = game.hud, stop = hud.phase === 'pause' || game.flow === 0, mode = heardFrom(v), beeps = pitidos.next(game.salida, hud);
      if (!stop) { if (v.cut) ears.look(mode, v.matrix, c, 0); M.volumes[0] = .8 * (BEHIND[hud.phase] ?? 1); horaDe(game, k * DT, M.hora); M.update(c, game.events, game.weather, ears.look(mode, v.matrix, c, DT), DT, null); time += DT * M.rate; if (M.still !== held) { held = M.still; synth.pause(held); } if (!held) synth.post(M.row, M.events, time); M.events.length = 0; for (const b of beeps) synth.beep(BEEPS[b]); }
    }
    synth.render(l, r); L.set(l, i); R.set(r, i);
  }
  const de = Math.round(sin * DT * SR), n = Math.round(t.n * DT * SR); partes.push({ L, R, de, n }); console.log(`toma ${partes.length}: ${(t.n * DT).toFixed(2)} s, ${game.view.shot}, ${(game.car.speed * 3.6).toFixed(0)} km/h, ${volumen(L, R, sin * DT, (sin + t.n) * DT).toFixed(1)} LUFS`);
}
// juntas con un cruce de 60 ms: la toma que entra empieza un poco antes, la que sale acaba un poco despues
const N = partes.reduce((s, p) => s + p.n, 0), L = new Float32Array(N), R = new Float32Array(N), X = Math.round(.03 * SR); let at = 0;
partes.forEach((p, j) => {
  const a = j ? -X : 0, b = p.n + (j < partes.length - 1 ? X : 0); for (let i = a; i < b; i++) { const e = i < X && j ? Math.sin((i + X) / (2 * X) * Math.PI / 2) : i >= p.n - X && j < partes.length - 1 ? Math.cos((i - p.n + X) / (2 * X) * Math.PI / 2) : 1, q = p.de + i, o = at + i; if (q < 0 || q >= p.L.length || o < 0 || o >= N) continue; L[o] += p.L[q] * e; R[o] += p.R[q] * e; } at += p.n;
});
const antes = volumen(L, R), k = 10 ** ((-17 - antes) / 20); let pico = 0; for (let i = 0; i < N; i++) { const fin = Math.min(1, (N - i) / (.5 * SR)), ini = Math.min(1, i / (.2 * SR)); L[i] = Math.tanh(L[i] * k * fin * ini * .95) ; R[i] = Math.tanh(R[i] * k * fin * ini * .95); pico = Math.max(pico, Math.abs(L[i]), Math.abs(R[i])); }
wav(sale, L, R, 16); console.log(`${path.basename(sale)}: ${(N / SR).toFixed(2)} s, de ${antes.toFixed(1)} a ${volumen(L, R).toFixed(1)} LUFS, pico ${pico.toFixed(2)}`);
