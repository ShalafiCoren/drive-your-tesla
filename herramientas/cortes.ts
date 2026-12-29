/** Los cortes de la repeticion de una vuelta, con su segundo:  node herramientas/cortes.ts   (desde la raíz) */
import { readFileSync } from 'node:fs';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { parsePack } from '../src/core/pack.ts';
const track = await Track.from(parsePack(new Uint8Array(readFileSync(new URL('../public/assets/ciudad/circuito.pack', import.meta.url))))), H = 1 / 60, G = new Game(track, DEFAULT_SETTINGS); G.counts = false;
G.start(1); G.auto = true; let k = 0; while (G.hud.phase !== 'finish' && k++ < 12000) G.update(H); for (let j = 0; j < 200; j++) G.update(H); console.log('fase', G.phase, G.hud.lapTime); G.replay(); console.log('tras', G.phase); let antes = '', t0 = 0, out: string[] = [];
G.update(H); for (k = 0; k < 9000 && G.phase === 'replay'; k++) { G.update(H); const n = G.view.shot; if (n !== antes) { if (antes) out.push(`${antes} ${t0.toFixed(2)}-${G.playT.toFixed(2)}`); antes = n; t0 = G.playT; } }
console.log(k, G.hud.phase, G.playT, out.join(' | '));
