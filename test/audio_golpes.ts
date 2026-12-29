/** Golpes sin juego: el coche rueda y pierde velocidad de golpe contra cada cosa. No suena nada.
 *
 *   node test/audio_golpes.ts                    tabla: volumen de cada golpe por cosa y fuerza, fuera y dentro, y qué parte del conjunto es del golpe
 *   node test/audio_golpes.ts salida.wav contra=wall cam=chase [v=8]      una escalera de fuerzas (o una sola) en fichero */
// @ts-nocheck – corre en Node, y el proyecto no lleva los tipos de Node
import { EV, MADE } from '../src/audio/controls.ts';
import { Synth } from '../src/audio/synth.ts';
import { CLIPS, volumen, wav } from './audio_lib.ts';
import { suena } from './audio_banco.ts';

const S = new Synth({ clips: CLIPS }), PASOS = [1, 3, 6, 10, 16, 25];
/** Un golpe por paso, cada 2,2 s, con el coche a 40 km/h; el sonido no sabe de física, así que sigue rodando. */
export function escalera(contra, cam, pasos = PASOS, cada = 2.2, v = 40) { const cola = pasos.map((q, i) => [.3 + i * cada, EV.hit, q / 9, i & 1 ? .6 : -.6, MADE[contra]]); return suena({ v, par: 0, cam, seg: .3 + pasos.length * cada, sucesos: t => { const r = []; while (cola.length && cola[0][0] <= t) r.push(...cola.shift().slice(1)); return r; } }, S); }
export function roce(contra, cam, v = 40) { let toca = 0; return suena({ v, par: 0, cam, seg: 2, sucesos: t => t > toca ? (toca += .08, [EV.scrape, .8, 1, MADE[contra]]) : [] }, S); }
if (process.argv[1]?.endsWith('audio_golpes.ts')) {
  const o = Object.fromEntries(process.argv.slice(3).map(a => a.split('='))); if (process.argv[2]) { const t = o.roce ? roce(o.contra, o.cam ?? 'chase', Number(o.v ?? 40)) : escalera(o.contra ?? 'wall', o.cam ?? 'chase', o.v ? [Number(o.v)] : PASOS); wav(process.argv[2], t.L, t.R); process.exit(); }
  const f = x => x.toFixed(1).padStart(7);
  for (const cam of ['chase', 'cockpit']) { const nada = suena({ v: 40, par: 0, cam, seg: 2 }, S); console.log(`\n${cam}, el coche solo a 40 km/h: ${volumen(nada.L, nada.R).toFixed(1)} LUFS. Los 0,4 s más fuertes de cada golpe, por m/s perdidos\n             ${PASOS.map(p => String(p).padStart(7)).join('')}   roce a 40`);
    for (const c of ['wall', 'house', 'barrier', 'car', 'lamp', 'tree', 'thing', 'thin', 'soft', 'road']) { const t = escalera(c, cam), r = roce(c, cam); console.log(`  ${c.padEnd(10)} ${PASOS.map((_, i) => f(volumen(t.L, t.R, .25 + i * 2.2, .3 + (i + 1) * 2.2 - .1, .4))).join('')}   ${f(volumen(r.L, r.R, .5, 2))}`); } }
  console.log('\nsonidos que tuvieron que acabar para dejar sitio:', S.crash.cut);
}
