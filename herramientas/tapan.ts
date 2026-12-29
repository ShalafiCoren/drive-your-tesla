/** Que postes, arboles o muebles pasan pegados a la camara en la repeticion y la presentacion:  node herramientas/tapan.ts   (desde la raíz)
 *  Cuenta lo que ocupa mas del 9 % del ancho de la imagen y esta por delante del coche. */
import { readFileSync } from 'node:fs';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { parsePack } from '../src/core/pack.ts';
const lee = (n: string) => parsePack(new Uint8Array(readFileSync(new URL('../public/assets/ciudad/' + n, import.meta.url))));
const track: any = await Track.from(lee('circuito.pack') as any), H = 1 / 60, G: any = new Game(track, DEFAULT_SETTINGS); G.counts = false;
const vistos = new Map<string, { t0: number; t1: number; n: number; max: number }>();
const mira = (fase: string, t: number) => {
  const V = G.view, W = V.matrix, e = [W[12], W[13], W[14]], R = [W[0], W[1], W[2]], F = [-W[8], -W[9], -W[10]], U = [W[4], W[5], W[6]], tY = Math.tan(V.fov * Math.PI / 360), tX = tY * 16 / 9, c = V.car, lejos = Math.hypot(c[12] - e[0], c[13] - e[1], c[14] - e[2]);
  if (V.mode === 'cockpit' || V.shot === 'cabin') return;
  { const q = [c[12] - e[0], c[13] - e[1], c[14] + .7 - e[2]], w = q[0] * F[0] + q[1] * F[1] + q[2] * F[2], x = (q[0] * R[0] + q[1] * R[1] + q[2] * R[2]) / w / tX, y = (q[0] * U[0] + q[1] * U[1] + q[2] * U[2]) / w / tY; const cuenta = (k: string, a: number) => { const v = vistos.get(k) ?? { t0: t, t1: t, n: 0, max: 0 }; v.t1 = t; v.n++; v.max = Math.max(v.max, a); vistos.set(k, v); };
    if (V.shot !== 'azafata' && V.mode !== 'chase') { if (w < 0 || Math.abs(x) > 1 || Math.abs(y) > 1) cuenta(`${fase} ${V.shot} EL COCHE NO SALE`, 1); const alto = 4.72 / Math.max(w, .1) / tX / 2; if (alto > 1.02) cuenta(`${fase} ${V.shot} EL COCHE NO CABE`, alto);
      // vallas, muretes y coches aparcados: tapan si pasan por encima de la linea que va de la lente a los bajos del coche
      for (const m of track.walls) { if (m.kind === 'fachada') continue; const ax = m.x0 - e[0], ay = m.y0 - e[1], bx = m.x1 - m.x0, by = m.y1 - m.y0, D = q[0] * by - q[1] * bx; if (Math.abs(D) < 1e-6) continue; const u = (ax * by - ay * bx) / D, r = (ax * q[1] - ay * q[0]) / D; if (u > .01 && u < .9 && r > 0 && r < 1 && m.top + .02 > e[2] + (c[14] + .35 - e[2]) * u) { cuenta(`${fase} ${V.shot} VALLA DELANTE (${m.kind}, alto ${m.top.toFixed(2)})`, 1); break; } }
      for (const m of track.walls) { if (m.kind !== 'fachada') continue; const ax = m.x0 - e[0], ay = m.y0 - e[1], bx = m.x1 - m.x0, by = m.y1 - m.y0, D = q[0] * by - q[1] * bx; if (Math.abs(D) < 1e-6) continue; const u = (ax * by - ay * bx) / D, r = (ax * q[1] - ay * q[0]) / D; if (u > .02 && u < .96 && r > 0 && r < 1) { cuenta(`${fase} ${V.shot} LO TAPA UNA CASA`, 1); break; } } } }
  for (const o of track.solids) {
    const d = [o.x - e[0], o.y - e[1]], l = Math.hypot(d[0], d[1]); if (l > 7 || l > lejos) continue; const ancho = o.type === 'mueble' && o.top > 2.2 ? .65 : o.r; let alto = -9;
    for (let z = .1; z <= Math.min(o.top, 4); z += .15) { const q = [d[0], d[1], z + .14 - e[2]], w = q[0] * F[0] + q[1] * F[1] + q[2] * F[2]; if (w < .05) continue; const x = (q[0] * R[0] + q[1] * R[1] + q[2] * R[2]) / w / tX, y = (q[0] * U[0] + q[1] * U[1] + q[2] * U[2]) / w / tY, a = ancho / w / tX; if (Math.abs(y) < 1 && Math.abs(x) < 1 + a * .6 && a > .09) alto = Math.max(alto, a); }
    if (alto > 0) { const k = `${fase} ${V.shot} ${o.type} (${o.x.toFixed(1)}, ${o.y.toFixed(1)}) alto ${o.top.toFixed(1)}`, v = vistos.get(k) ?? { t0: t, t1: t, n: 0, max: 0 }; v.t1 = t; v.n++; v.max = Math.max(v.max, alto); vistos.set(k, v); }
  }
};
G.start(1); let k = 0; for (; k < 530; k++) { G.update(H); mira('salida', k * H); } G.auto = true; while (G.hud.phase !== 'finish' && k++ < 12000) G.update(H); for (let j = 0; j < 200; j++) G.update(H); G.replay(); G.watch = 'trackside'; G.update(H);
for (k = 0; k < 9000 && G.phase === 'replay'; k++) { G.update(H); mira('repeticion', G.playT); }
for (const [n, v] of vistos) console.log(`${v.t0.toFixed(2)}-${v.t1.toFixed(2)} s  ${v.n} fotogramas  hasta ${(v.max * 100).toFixed(0)} % del ancho  ${n}`); console.log('mirado');
