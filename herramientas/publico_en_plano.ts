/** En que momentos de la repeticion se ve al publico:  node herramientas/publico_en_plano.ts   (desde la raíz) */
import { readFileSync } from 'node:fs';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { parsePack } from '../src/core/pack.ts';
const lee = (n: string) => parsePack(new Uint8Array(readFileSync(new URL('../public/assets/ciudad/' + n, import.meta.url))));
const track = await Track.from(lee('circuito.pack')), H = 1 / 60, G = new Game(track, DEFAULT_SETTINGS); G.counts = false; const P: Float32Array = await (lee('ciudad.pack') as any).get('publico');
G.start(1); G.auto = true; let k = 0; while (G.hud.phase !== 'finish' && k++ < 12000) G.update(H); for (let j = 0; j < 200; j++) G.update(H); G.replay(); let antes = '', fila = '';
G.update(H); for (k = 0; k < 9000 && G.phase === 'replay'; k++) { G.update(H); const n = G.view.shot; if (n !== antes) { if (fila) console.log(fila); antes = n; fila = `${n} desde ${G.playT.toFixed(2)}: `; }
  if (k % 30 === 0) { const V: any = G.view, W = V.matrix, e = [W[12], W[13], W[14]], f = [-W[8], -W[9], -W[10]], l = Math.hypot(f[0], f[1], f[2]); let m = 0, d = 0; for (let i = 0; i < P.length; i += 8) { const q = [P[i] - e[0], P[i + 1] - e[1], P[i + 2] + 1.4 - e[2]], z = (q[0] * f[0] + q[1] * f[1] + q[2] * f[2]) / l, r = Math.hypot(...q), an = Math.acos(z / r) * 57.3; if (an < V.fov * .8 && r < 70) { m++; d += r; } } if (m > 3) fila += ` ${G.playT.toFixed(1)}s ${m}p a ${(d / m).toFixed(0)}m,`; } }
console.log(fila);
