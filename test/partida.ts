/** Una partida entera sin navegador: el ordenador da las vueltas y se comprueba lo que ve quien juega.
 *    node test/partida.ts            sale con codigo 1 si algo no va */
import { readFileSync } from 'node:fs';
import { Game } from '../src/game/partida.ts';
import { SHOTS, shotFor } from '../src/game/cameras.ts';
import { DEFAULT_SETTINGS, type HudState } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { parsePack } from '../src/core/pack.ts';

const raiz = new URL('../public/assets/ciudad/circuito.pack', import.meta.url), track = await Track.from(parsePack(new Uint8Array(readFileSync(raiz)))), L = track.length, H = 1 / 60;
let mal = 0; const dice = (bien: boolean, que: string) => { console.log((bien ? '  bien  ' : '  MAL   ') + que); if (!bien) mal++; };
const G = new Game(track, DEFAULT_SETTINGS); G.counts = false;
dice(G.phase === 'menu' && Math.abs(G.car.speed) < .01, 'en el menu el coche espera parado');
for (let i = 0; i < 120; i++) G.update(H);
dice(Math.hypot(G.car.vx, G.car.vy) < .02, `dos segundos despues sigue quieto (${G.car.speed.toFixed(3)} m/s)`);
G.start(2); G.auto = true; const s0 = G.car.s, luces = new Set<number>(); let t = 0, verde = -1, lejos = 0, golpes = 0, top = 0, fuera = 0, dentro = 0, minZ = 9; const vueltas: number[] = [], pasos: HudState['splits'][] = [], fases = new Set<string>(); let ultima: number | null = null, sectores = 0;
while (G.phase !== 'finish' && t < 600) {
  G.update(H); t += H; fases.add(G.phase); luces.add(G.salida[0]); if (G.salida[1] && verde < 0) verde = t; const c = G.car, h = G.hud; lejos = Math.max(lejos, Math.abs(c.d)); top = Math.max(top, c.speed); for (const e of G.events) if (e.type === 'hit') golpes++; if (h.offRoad) fuera += H; sectores = Math.max(sectores, h.splits.length);
  if (h.lastLap !== null && h.lastLap !== ultima) { ultima = h.lastLap; vueltas.push(ultima); }
  const V = G.view.matrix, z = V[14] - track.height(c.s, c.d); minZ = Math.min(minZ, z); if (G.phase === 'drive' && Math.hypot(V[12] - c.x, V[13] - c.y) > 16) dentro++;
}
dice(verde > 8.4 && verde < 9.4, `se pone verde a los ${verde.toFixed(2)} s`);
dice([0, 1, 2, 3, 4, 5].every(k => luces.has(k)), `los rojos se encienden de uno en uno (${[...luces].join(' ')})`);
dice(G.phase === 'finish', `acaba en ${t.toFixed(0)} s`); dice(vueltas.length === 2, `cuenta dos vueltas: ${vueltas.map(v => v.toFixed(2)).join(' y ')}`); dice(sectores === 2, `dos tiempos de paso por vuelta (${sectores})`);
dice(lejos < 9, `no se sale: lo mas lejos del centro, ${lejos.toFixed(1)} m; ${fuera.toFixed(1)} s con ruedas fuera; ${golpes} golpes; punta ${(top * 3.6).toFixed(0)} km/h`);
dice(minZ > .12, `la camara no se hunde (${minZ.toFixed(2)} m)`); dice(dentro === 0, `la camara no se queda atras (${dentro})`);
const R = G.hud.result; dice(!!R && Math.abs(R.time - vueltas[0] - vueltas[1]) < .1, `resultado ${R?.time.toFixed(2)} s`);
for (let i = 0; i < 60 * 14; i++) G.update(H); dice(Math.abs(G.car.speed) < .6 && G.phase === 'finish', `frena solo y se para (${G.car.speed.toFixed(2)} m/s a ${(G.car.s - 2 * L).toFixed(0)} m)`);
G.replay(); dice(G.phase === 'replay', 'empieza la repeticion'); let cortes = 0, planos = new Set<string>(), malos = 0, q = 0; while (G.phase === 'replay' && q < 60 * 600) { G.update(H); q++; if (G.view.cut) cortes++; planos.add(String(G.view.shot)); const V = G.view.matrix; if (V[14] < track.height(G.car.s, G.car.d) + .1 || !Number.isFinite(V[12])) malos++; }
dice((G.phase as string) === 'finish' && q > 600, `la repeticion acaba sola a los ${(q / 60).toFixed(0)} s, ${cortes} cortes, ${planos.size} planos distintos`); dice(malos === 0, `camara buena en toda la repeticion (${malos})`);
for (let s = 0; s < L; s += 5) if (!shotFor(SHOTS, s, L)) { dice(false, `sin plano en ${s}`); break; }
G.toMenu(); G.update(H); dice(G.phase === 'menu' && Math.abs(G.car.s - s0) < .1, 'vuelve al menu');
G.start(0); G.update(H); dice(G.phase === 'drive' && G.hud.laps === 0, 'paseo libre: sin cuenta atras'); G.input.drive.throttle = 1; 
console.log(mal ? `${mal} cosas mal` : 'todo bien'); process.exit(mal ? 1 : 0);
