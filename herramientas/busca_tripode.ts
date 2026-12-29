/** Busca sitio para un tripode:  node herramientas/busca_tripode.ts DESDE HASTA S0 S1   (metros de la vuelta; desde la raíz)
 *  El coche se ve siempre (ni casas ni postes delante), nada gordo cerca de la lente y pasa a 5-9 m. */
import { readFileSync } from 'node:fs';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { parsePack } from '../src/core/pack.ts';
const track: any = await Track.from(parsePack(new Uint8Array(readFileSync(new URL('../public/assets/ciudad/circuito.pack', import.meta.url)))) as any), H = 1 / 60, G: any = new Game(track, DEFAULT_SETTINGS); G.counts = false;
const [a, b, s0, s1] = process.argv.slice(2).map(Number), P: number[][] = []; G.start(1); G.auto = true; let k = 0; while (G.hud.phase !== 'finish' && k++ < 12000) { G.update(H); if (k % 6 === 0 && G.car.s >= a && G.car.s <= b) P.push([G.car.x ?? G.car.pos?.[0], G.car.y ?? G.car.pos?.[1], G.car.s]); }
const casas = track.walls.filter((w: any) => w.kind === 'fachada'), sale: any[] = [];
for (let s = s0; s <= s1; s += 1.5) for (const d of [-9, -8, -7, -6.4, -5.8, 5.8, 6.4, 7, 8]) {
  const p = track.toWorld(s, d), c = [p.x, p.y]; let tapado = 0, gordo = 0, cerca = 99, mal = false; for (const w of casas) { const dx = w.x1 - w.x0, dy = w.y1 - w.y0, l2 = dx * dx + dy * dy, u = Math.max(0, Math.min(1, ((c[0] - w.x0) * dx + (c[1] - w.y0) * dy) / l2)); if (Math.hypot(w.x0 + dx * u - c[0], w.y0 + dy * u - c[1]) < 1.2) mal = true; }
  const so = track.solids.filter((o: any) => Math.hypot(o.x - c[0], o.y - c[1]) < 9 && o.top > .7); if (so.some((o: any) => Math.hypot(o.x - c[0], o.y - c[1]) < .8 + o.r)) mal = true; if (mal) continue;
  for (const q of P) { const x = q[0] - c[0], y = q[1] - c[1], L = Math.hypot(x, y); cerca = Math.min(cerca, L); let t = false;
    for (const w of casas) { const ax = w.x0 - c[0], ay = w.y0 - c[1], bx = w.x1 - w.x0, by = w.y1 - w.y0, D = x * by - y * bx; if (Math.abs(D) < 1e-6) continue; const u = (ax * by - ay * bx) / D, r = (ax * y - ay * x) / D; if (u > .02 && u < .97 && r > 0 && r < 1) { t = true; break; } }
    const fov = L < 10 ? 74 : L < 30 ? 60 : 46; for (const o of so) { const ox = o.x - c[0], oy = o.y - c[1], l = Math.hypot(ox, oy), an = Math.abs(Math.atan2(ox * y - oy * x, ox * x + oy * y)) * 57.3, w = (o.type === 'mueble' && o.top > 2.2 ? .65 : o.r) / l * 57.3 * 2; if (l < L && an < fov / 2 + w / 2 && w > .08 * fov) gordo += o.top > 1.25 ? 1 : .3; if (l < L && an < w / 2 + 1.5 && o.top > 1.2) tapado += .5; }
    if (t) tapado++; }
  sale.push({ s, d, tapado: tapado / P.length, gordo: gordo / P.length, cerca }); }
sale.sort((x, y) => (x.tapado * 3 + x.gordo + Math.max(0, 5 - x.cerca) * .2 + Math.max(0, x.cerca - 9) * .05) - (y.tapado * 3 + y.gordo + Math.max(0, 5 - y.cerca) * .2 + Math.max(0, y.cerca - 9) * .05));
console.log(P.length, 'puntos'); for (const q of sale.slice(0, 7)) console.log(`s ${q.s} d ${q.d}  tapado ${(q.tapado * 100).toFixed(0)} %  gordo ${(q.gordo * 100).toFixed(0)} %  pasa a ${q.cerca.toFixed(1)} m`);
