/** Banco del sonido: el coche a velocidad fija, sin juego ni física, para medir volumen y bandas de cada capa y desde cada cámara. No suena nada.
 *
 *   node test/audio_banco.ts                     tabla de volúmenes por velocidad, cámara y capa, y el aviso a peatones contra lo medido por la NHTSA
 *   node test/audio_banco.ts dentro              dB(A) dentro del coche contra lo medido por AUTO BILD y el ADAC, y lo que pone cada cosa
 *   node test/audio_banco.ts suelos [x.wav]      goma que desliza, charco, piano, acera y pintura contra la rueda normal
 *   node test/audio_banco.ts salida.wav v=50 cam=chase par=1 solo=motor seg=4 agua=.35 a=80 (barrido de v a `a`)      un caso en fichero */
// @ts-nocheck – corre en Node, y el proyecto no lleva los tipos de Node
import { C } from '../src/audio/controls.ts';
import { BLOCK, FRAME, SR } from '../src/audio/dsp.ts';
import { LOUD } from '../src/audio/road.ts';
import { Synth, MIX } from '../src/audio/synth.ts';
import { FALSO, fila } from './audio_fila.ts';
import { volumen, wav } from './audio_lib.ts';

const RODAR = Object.keys(LOUD), CIUDAD = ['rumble', 'pass', 'sea', 'foam', 'rain', 'drip'], VIENTO = ['gust', 'wind'];
export const base = { ...LOUD };
/** Deja sonar solo una capa: motor (con el aviso), ruedas, viento, ciudad o todo. */
export function solo(capa) { Object.assign(LOUD, base); if (capa === 'ruedas') for (const k of [...CIUDAD, ...VIENTO]) LOUD[k] = -200; if (capa === 'viento') for (const k of RODAR) if (!VIENTO.includes(k)) LOUD[k] = -200; if (capa === 'ciudad') for (const k of RODAR) if (!CIUDAD.includes(k)) LOUD[k] = -200; if (capa === 'seco') for (const k of RODAR) LOUD[k] = -200; }
const listo = new Synth();
/** Hace sonar el coche: o = { v km/h, a (km/h al final), par −1…1, cam, seg, agua mm, solo, marcha, limite, desliza, piso, mar }. */
export function suena(o, S = listo) {
  const q = { ...FALSO, seg: 3, solo: 'todo', antes: .8, ...o }, n = Math.ceil((q.seg + q.antes) * SR / FRAME) * FRAME, L = new Float32Array(n), R = new Float32Array(n), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), x = new Float32Array(C.size), { v: v0, par } = q; solo(q.solo); if (['nomotor', 'ruedas', 'viento', 'ciudad'].includes(q.solo)) q.motor = 0; if (q.solo === 'motor') q.resto = 0;
  let frame = 0, next = 0; const salto = suena.salto = (suena.salto ?? 0) + 1 & 1023;
  for (let i = 0; i < n; i += BLOCK) {
    const t = i / SR - q.antes; if (i / SR >= next) { q.v = q.a === undefined ? v0 : v0 + (q.a - v0) * Math.max(0, t) / q.seg; q.par = typeof par === 'function' ? par(t, q.v) : par; S.post(fila(x, q, salto), q.sucesos?.(t) ?? [], 1e3 * salto + frame / 60); frame++; next = frame / 60; }
    S.render(l, r); L.set(l, i); R.set(r, i);
  }
  solo('todo'); const a = Math.round(q.antes * SR); return { L: L.subarray(a), R: R.subarray(a) };
}
/** dB(A) de cada tercio de octava, con 0 = 94 dB en el aire, tras quitar el mando de volumen de fuera. */
export function bandas(x, centros, peso = pesoA) { const N = 1 << 15, re = new Float64Array(N), out = centros.map(() => 0); let k = 0; for (let o = 0; o + N <= x.length; o += N / 2, k++) { const im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[o + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); fft(re, im); for (let b = 0; b < centros.length; b++) { const lo = Math.ceil(centros[b] * 2 ** (-1 / 6) * N / SR), hi = Math.floor(centros[b] * 2 ** (1 / 6) * N / SR); for (let i = lo; i <= hi; i++) out[b] += 2 * (re[i] ** 2 + im[i] ** 2) * peso(i * SR / N); } } return out.map(e => 94 + 10 * Math.log10(e / k / (N * N) / .375 + 1e-20)); }
const pesoA = f => { const a = 12194 ** 2 * f ** 4 / ((f * f + 20.6 ** 2) * Math.sqrt((f * f + 107.7 ** 2) * (f * f + 737.9 ** 2)) * (f * f + 12194 ** 2)); return a * a * 1.585; };
function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } } for (let s = 2; s <= n; s <<= 1) { const h = s >> 1, a = -2 * Math.PI / s; for (let k = 0; k < h; k++) { const c = Math.cos(a * k), d = Math.sin(a * k); for (let i = k; i < n; i += s) { const j = i + h, p = re[j] * c - im[j] * d, q = re[j] * d + im[j] * c; re[j] = re[i] - p; im[j] = im[i] - q; re[i] += p; im[i] += q; } } } }

/** Los volúmenes de verdad, sin la mano del volumen: 0 = 94 dB en el aire; dentro van 30 dB por debajo para que no los toque el compresor. Después hay que devolver MIX a su sitio. */
export const crudo = () => Object.assign(MIX, { level: 0, wheels: 0, motor: 0, city: 0, calm: 0, stands: 0, close: 0, far: 0, fast: 0, gale: 0, inside: -30, motorIn: 0, echo: 0 });
/** Cuánto asoma el motor: para cada nota suya, su nivel menos el del ruido de su banda crítica (dB). Desde unos −4 se oye; a partir de +6 se oye claro. Devuelve la más clara, su frecuencia y cuántas pasan de −4. */
export function asoma(o) {
  const N = 1 << 15, espectro = q => { const t = suena({ seg: 1.5, ...q }), p = new Float64Array(N / 2); let k = 0; for (let at = 0; at + N <= t.L.length; at += N / 4, k++) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = .5 * (t.L[at + i] + t.R[at + i]) * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); fft(re, im); for (let i = 0; i < N / 2; i++) p[i] += re[i] ** 2 + im[i] ** 2; } return p.map(q => q / k); };
  const m = espectro({ ...o, solo: 'motor' }), r = espectro({ ...o, par: 0, solo: 'nomotor' }), d = SR / N, suma = (p, a, b) => { let e = 0; for (let i = Math.max(1, Math.round(a / d)); i <= b / d; i++) e += p[i]; return e; }; let mejor = -99, donde = 0, cuantas = 0;
  for (let i = Math.round(150 / d); i < 9000 / d; i++) if (m[i] > m[i - 1] && m[i] >= m[i + 1] && m[i] > 8 * suma(m, (i - 24) * d, (i - 12) * d) / 12) { const f = i * d, w = 24.7 + .108 * f, x = 10 * Math.log10(suma(m, f - 5, f + 5) / (suma(r, f - w / 2, f + w / 2) + 1e-20)); if (x > -4) cuantas++; if (x > mejor) { mejor = x; donde = f; } } return [mejor, donde, cuantas];
}

if (process.argv[1]?.endsWith('audio_banco.ts')) {
  const f = (x, d = 1, n = 7) => (x < -70 ? '–' : x.toFixed(d)).padStart(n);
  if (process.argv[2] === 'dentro') {
    const guarda = { ...MIX }; crudo(); const T = [25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000], db = o => bandas(suena({ cam: 'cockpit', agua: 0, par: .12, seg: 2.5, ...o }).L, T), total = b => 30 + 10 * Math.log10(b.reduce((s, q) => s + 10 ** (q / 10), 0));
    console.log('dB(A) dentro, en seco      50    100    130   200 km/h     medido: AUTO BILD 57, 63, 67; ADAC 65,9 a 130; Car and Driver (copia) 67 a 113'); for (const solo of ['todo', 'ruedas', 'viento', 'motor']) console.log('  ' + solo.padEnd(20) + [50, 100, 130, 200].map(v => f(total(db({ v, solo })))).join('')); console.log('  todo, en mojado     ' + [50, 100, 130, 200].map(v => f(total(db({ v, agua: .35 })))).join(''));
    console.log('  el anterior, en seco' + [50, 100, 130, 200].map(v => f(total(db({ v, anterior: true })))).join('') + '     medido: ADAC 68,1 a 130; AUTO BILD 54, 62, 67; auto motor und sport 69 a 100 y 73 a 130');
    const fuera = o => 10 * Math.log10(bandas(suena({ cam: 'lado7m', par: 0, solo: 'ruedas', seg: 2.5, ...o }).L, T).reduce((s, q) => s + 10 ** (q / 10), 0)); console.log('\ndB(A) fuera, a 7,5 m, sin acelerar   30     50     80    130 km/h     etiqueta de estos neumáticos: 69 a 71 a 80 km/h en seco'); console.log('  en seco                    ' + [30, 50, 80, 130].map(v => f(fuera({ v, agua: 0 }))).join('')); console.log('  en mojado                  ' + [30, 50, 80, 130].map(v => f(fuera({ v }))).join(''));
    console.log('\ntercios de octava, dB sin ponderar contra 1 kHz: a 50 y a 130'); console.log('       ' + T.map(q => String(Math.round(q)).padStart(6)).join('')); for (const v of [50, 130]) { const A = db({ v, par: 0 }).map((q, i) => q - 10 * Math.log10(pesoA(T[i]))); console.log(String(v).padStart(6) + ' ' + A.map(q => (q - A[16]).toFixed(0).padStart(6)).join('')); } Object.assign(MIX, guarda); process.exit();
  }
  if (process.argv[2] === 'suelos') {
    const casos = { 'mojado, rueda normal': {}, 'desliza un poco': { limite: .5, desliza: 1 }, 'desliza': { limite: 1, desliza: 3 }, 'cruzado': { limite: 1, desliza: 8 }, 'en seco, rueda normal': { agua: 0 }, 'en seco, desliza un poco': { agua: 0, limite: .5, desliza: 1 }, 'en seco, desliza': { agua: 0, limite: 1, desliza: 3 }, 'en seco, cruzado': { agua: 0, limite: 1, desliza: 8 }, 'charco de 6 mm': { agua: 6 }, 'piano': { piso: 'piano' }, 'acera': { piso: 'acera' }, 'pintura': { piso: 'pintura' } }, L = [], R = [];
    console.log('LUFS                       ' + ['chase', 'cockpit'].map(c => [30, 60, 100].map(v => `${c} ${v}`.padStart(12)).join('')).join('')); for (const [k, o] of Object.entries(casos)) console.log(`  ${k.padEnd(25)}` + ['chase', 'cockpit'].map(cam => [30, 60, 100].map(v => { const t = suena({ v, par: 0, cam, seg: 2, ...o }); if (v === 60 && cam === 'chase') { L.push(...t.L); R.push(...t.R); } return f(volumen(t.L, t.R), 1, 12); }).join('')).join('')); if (process.argv[3]) wav(process.argv[3], new Float32Array(L), new Float32Array(R)); process.exit();
  }
  if (process.argv[2]) { const o = Object.fromEntries(process.argv.slice(3).map(a => { const [k, v] = a.split('='); return [k, isNaN(Number(v)) ? v : Number(v)]; })), t = suena(o); wav(process.argv[2], t.L, t.R); console.log(process.argv[2], 'LUFS', volumen(t.L, t.R).toFixed(1)); process.exit(); }
  for (const cam of ['chase', 'ras', 'bonnet', 'acera', 'cockpit']) { console.log(`\n${cam}: LUFS a velocidad fija      0     10     20     30     50     70     90    130    200 km/h`); for (const [capa, par] of [['todo', .12], ['todo', 1], ['motor', .12], ['motor', 1], ['motor', -1], ['ruedas', 0], ['viento', 0], ['ciudad', 0]]) console.log(`  ${capa.padEnd(8)}${(par === 0 ? '' : 'par ' + par).padEnd(9)}      ${[0, 10, 20, 30, 50, 70, 90, 130, 200].map(v => { const t = suena({ v, par: v ? par : 0, cam, solo: capa, seg: 1.6 }); return f(volumen(t.L, t.R)); }).join('')}`); }
  console.log('\n¿SE OYE EL MOTOR? la nota más clara contra el ruido de su banda, dB (Hz, cuántas se oyen); desde −4 se oye, desde +6 claro');
  for (const cam of ['chase', 'cockpit']) for (const [k, par] of [['a fondo', 1], ['a media', .4], ['de paseo', .12], ['regenera', -1]]) console.log(`  ${cam.padEnd(8)}${k.padEnd(9)} ${[20, 35, 50, 80, 120, 180].map(v => { const [x, f, n] = asoma({ v, par, cam }); return `${v}: ${x.toFixed(0).padStart(3)} (${f.toFixed(0).padStart(4)}, ${n})`; }).join('   ')}`);
  // ---- el aviso contra el informe de la NHTSA: dB(A) por tercio de octava a 2 m del costado
  const B = [315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000], REAL = { 'parado': [0, 1, [null, 34, 45.4, 48.2, 40, 43.2, 39.1, 32.9, 34.8, 29.8, 17.6, 21.4, null], 52.1], '11 km/h': [11, 1, [35.9, 39.2, 45.4, 54, 45.3, 49.9, 48.6, 44.5, 46.6, 38.3, 33.6, 34.2, 33.3], 57.7], '21 km/h': [21, 1, [39.5, 44.5, 51.1, 57.5, 54.6, 53.7, 55.9, 55.1, 54.4, 46.4, 40.2, 38.3, 34.5], 63.7], '31 km/h': [31, 1, [47.9, 47.8, 52.1, 58.3, 62.1, 57.3, 61.1, 63.2, 62.5, 54.3, 48.1, 46.2, 40.2], 69.3], 'atrás': [0, -1, [51.1, 31.8, 33, 38, 33, 32.1, 47.6, 29, 15, null, null, null, null], 53.2] };
  console.log('\nAVISO A PEATONES a 2 m del costado, dB(A) por tercio de octava, suelo seco; arriba lo medido en un Model 3 (NHTSA), debajo esto'); console.log('                ' + B.map(b => String(b).padStart(6)).join('') + '   total'); const mando = MIX.level, quita = o => { const t = suena(o); return t; };
  for (const [k, [v, m, real, total]] of Object.entries(REAL)) { const guarda = { ...MIX }; crudo(); const t = quita({ v, marcha: m, cam: 'lado2m', agua: 0, par: v ? .05 : 0, seg: 4, solo: 'todo' }); Object.assign(MIX, guarda); const y = new Float32Array(t.L.length); for (let i = 0; i < y.length; i++) y[i] = t.L[i]; const b = bandas(y, B), todo = 10 * Math.log10(b.reduce((s, q) => s + 10 ** (q / 10), 0)); console.log(`  ${k.padEnd(9)} real ${real.map(q => q === null ? '     –' : q.toFixed(1).padStart(6)).join('')}  ${total.toFixed(1).padStart(6)}\n            aquí ${b.map(q => q.toFixed(1).padStart(6)).join('')}  ${todo.toFixed(1).padStart(6)}`); }
}
