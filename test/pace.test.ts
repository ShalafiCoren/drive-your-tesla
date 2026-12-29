/**
 * Does the picture stay as fine as the machine allows? A pretended graphics card with a price for every picture, places of the stage that cost more, and other programs that take their share.
 *   node test/pace.test.ts [verbose=1]
 */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { Pace, PRESETS, price, shares, type Cost } from '../src/app/pace.ts';

const verbose = process.argv.includes('verbose=1'), HZ = 1000 / 60; let bad = 0; const check = (ok: boolean, what: string, more = '') => { if (!ok) bad++; console.log(ok ? 'ok   ' : 'WRONG', what, more); };
/** some noise that is the same every time */
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** lo que cuesta cada sitio, 1 = la salida: medido en la ciudad, entre 0,71 y 0,92; con la cámara del menú, algo menos que conduciendo */
const place = (t: number) => .92 - .1 * (1 + Math.sin(t / 9)) * (.5 + .5 * Math.sin(t / 2.3)), OUTSIDE = .85;

/** busy(t) = how much longer a picture takes because of other programs. learned = busy during the measurement. menu = seconds before the start. */
function run(real: Cost, busy: (t: number) => number, seconds: number, { learned = 1, skew = 0, preset = 'high', menu = 3, choose = true, timer = true, lighter = { low: 1, medium: 1, high: 1, ultra: 1 } as Record<string, number>, floja = false, fondo = false } = {}) {
  const P = new Pace(); P.floja = floja; P.fondo = fondo; seed = 7; const carga: number[] = [], ritmos = new Set<number>(); let q = preset; const ORDER = ['low', 'medium', 'high', 'ultra'] as const, fits = { low: () => true, medium: () => P.fits(PRESETS.medium, .5, .85), high: () => P.fits(PRESETS.high, .55), ultra: () => P.fits(PRESETS.ultra, .9, 1.6) };
  P.use(PRESETS[q]); P.learn({ fixed: real.fixed * learned + skew, output: Math.max(.05, real.output * learned - skew * 2), world: real.world * learned + skew }); if (choose) { for (const k of [...ORDER].reverse()) if (fits[k]()) { q = k; break; } P.use(PRESETS[q]); }
  // en la página, un nivel más bajo cuesta menos y se mide otra vez en él (App.warmUp)
  const mide = () => { const k = lighter[q]; if (k !== 1) P.learn({ fixed: real.fixed * learned * k + skew, output: Math.max(.05, real.output * learned - skew * 2), world: real.world * learned + skew }); }; mide(); let sube = 0, espera = 60e3, baja = 0;
  let now = 1000, gpu = 0, shown = now, late = 0, n = 0, sum = 0, sizes = 0, z = P.size, tail = 0, tailN = 0; const sharp: number[] = [];
  for (let t = 0; t < seconds; t += HZ / 1000) {
    now += HZ; if (!P.refresh(now, 0)) continue; const outside = t < menu, c = price({ ...real, fixed: real.fixed * lighter[q] }, P.size, P.scale) * (outside ? OUTSIDE : place(t)) * busy(t) * (.97 + .06 * rnd()); gpu += (c - gpu) * (gpu ? .08 : 1);
    if (t > menu + 5) { carga.push(c / (P.period * P.every)); ritmos.add(P.every); }
    const T = P.period * P.every, took = Math.max(1, Math.ceil(c / HZ - .02)) * HZ, ms = Math.max(took, T); if (took > T + 1) { late++; now += took - T; } P.step(timer ? gpu : 0, ms, now, outside || t < menu + 3, outside ? 'outside' : 'seat');
    if (P.tired) { P.tired = false; if (choose && ORDER.indexOf(q as any) > 0) { q = ORDER[ORDER.indexOf(q as any) - 1]; sube = now + espera; espera *= 3; baja++; P.use(PRESETS[q], true); } }
    if (P.relearn() && choose && now > sube) for (let k = 3; k > ORDER.indexOf(q as any); k--) if (fits[ORDER[k]]()) { q = ORDER[k]; P.use(PRESETS[q], true); break; }
    if (Math.abs(P.size - z) > 1e-3) { sizes++; z = P.size; } n++; if (!outside) { sum += P.size * P.scale; if (t > seconds - 20) { tail += P.size * P.scale; tailN++; } } if (Math.floor(t) > sharp.length - 1) sharp.push(P.size * P.scale); shown = now;
  }
  if (verbose) console.log('       ', P.history.join('\n        ')); return { P, q, late: late / n, sizes, world: tail / tailN, size: P.size, sharp, baja, carga: carga.sort((x, y) => x - y)[Math.floor(carga.length * .95)], ritmos: [...ritmos] };
}

const MAC: Cost = { fixed: 4.63, output: 10.56, world: 5.12 }, SLOW: Cost = { fixed: 9, output: 26, world: 15 }, FAST: Cost = { fixed: 1.6, output: 3.4, world: 1.8 }, free = () => 1, say = (r: any) => `preset ${r.q}, size ${r.size.toFixed(2)}, world ${r.world.toFixed(2)}, ${r.sizes} changes of the size, ${(r.late * 100).toFixed(1)} % late, every ${r.P.every}`;
const calm = run(MAC, free, 100); check(calm.q === 'high' && calm.sizes <= 1 && calm.late < .03, 'a free machine: the size stays as it was measured, or grows once after the start line, the dearest place', say(calm));
{ const r = run(MAC, t => t < 15 ? 1.9 : 1, 100, { learned: 1.9 }); check(r.world > calm.world * .9 && r.q === calm.q, 'busy while loading, free after 15 s: the same sharpness in the end', say(r)); const back = r.sharp.findIndex((x, i) => i > 15 && x > calm.world * .85); check(back > 0 && back < 32, 'and it does not take long', `${back - 15} s`); check(r.sizes <= 4 && r.late < .08, 'without pumping', say(r)); }
{ const r = run(MAC, t => t < 15 ? 1.9 : 1, 100, { learned: 1.9, skew: 5 }); check(r.size ** 2 * r.world / r.size > calm.size * calm.world * .75, 'the same when the measurement also got the shares wrong', say(r)); check(r.sizes <= 4 && r.late < .1, 'without pumping', say(r)); }
{ const r = run(MAC, t => t > 20 && t < 32 ? 2.2 : 1, 100); check(r.world > calm.world * .85, 'another program for 12 s in the middle of the drive', say(r)); check(r.sizes <= 6 && r.baja <= 1, 'down in two steps and up again in a few: no more than one preset', say(r)); }
{ const r = run(MAC, t => t % 30 < 12 ? 2.1 : 1, 300); check(r.sizes <= 22 && r.late < .05 && r.world > calm.world * .4, 'a program that comes and goes every 30 s for five minutes: at most once down and up each time; it grows shy and stays a little coarse', say(r)); }
{ const r = run(MAC, () => 1.9, 120, { learned: 1.9 }); const s = run({ fixed: MAC.fixed * 1.9, output: MAC.output * 1.9, world: MAC.world * 1.9 }, free, 120); check(Math.abs(r.world - s.world) < .03 && r.sizes <= 3, 'busy all the time: like a slower machine', say(r)); }
{ const r = run(SLOW, free, 120); check(r.sizes <= 3, 'a slow machine stays calm', say(r)); }
{ const r = run(FAST, free, 60); check(r.q === 'ultra' && r.world > .97 && r.sizes <= 1, 'a fast machine draws everything', say(r)); }
{ const r = run(FAST, t => t < 10 ? 6 : 1, 90, { learned: 6 }); check(r.q === 'ultra' && r.world > .95, 'a fast one that was very busy', say(r)); }
{ const r = run(MAC, t => 1 + Math.min(.45, t / 400), 240); check(r.sizes <= 4 && r.late < .06, 'a laptop that gets hot', say(r)); }
{ const blind = { timer: false }, s = run(MAC, free, 240, blind); check(s.late < .02 && s.world > calm.world * .85, 'a browser without a timer, free', say(s)); const r = run(MAC, t => t < 15 ? 1.9 : 1, 240, { learned: 1.9, ...blind }); check(r.world > calm.world * .7 && r.P.every === 1 && r.late < .04, 'the same browser, busy while loading', say(r));
  const w = run(SLOW, free, 240, blind); check(w.late < .04 && w.world > .4, 'the same browser on a slow machine: nothing becomes coarse for the sake of the rate', say(w)); }
// lo que se pide: a 60 siempre que se pueda, aunque sea más basto; y que el nivel baje en marcha, no solo al arrancar
const NIVEL = { low: .62, medium: .8, high: 1, ultra: 1.1 }, INTEL: Cost = { fixed: 10.5, output: 24, world: 13 };
{ const r = run(INTEL, free, 120, { lighter: NIVEL }); check(r.P.every === 1 && r.late < .05 && r.size >= .4, 'una gráfica integrada: a 60', say(r)); }
{ const r = run({ fixed: 20, output: 50, world: 30 }, free, 120, { lighter: NIVEL }); check(r.q === 'low' && r.P.every === 2 && r.late < .05, 'una el doble de lenta: a 30, sin tirones', say(r)); }
{ const r = run(MAC, t => t > 20 ? 2.6 : 1, 150, { lighter: NIVEL }); check(r.q === 'low' && r.baja >= 1 && r.P.every === 1 && r.late < .08, 'a los 20 s otro programa se queda con más de media tarjeta: baja de nivel en marcha', say(r) + `, ha bajado ${r.baja}`); }
{ const r = run(MAC, t => t % 60 < 25 ? 2.6 : 1, 600, { lighter: NIVEL }); check(r.baja <= 6, 'ese programa va y viene diez veces: no baja y sube con él', say(r) + `, ha bajado ${r.baja}`); }
// una tarjeta que va justa, y que además suele dibujar la pantalla del ordenador: sale por lo más bajo, y con más de un 80 % de trabajo no se le pide más ritmo
const UHD: Cost = { fixed: 30, output: 73.5, world: 30.6 }, conCarga = (r: any) => say(r) + `, carga ${(r.carga * 100).toFixed(0)} %, ritmos ${r.ritmos}`;
{ const r = run(UHD, free, 120, { floja: true, preset: 'low', choose: false }); check(r.P.every >= 2 && r.late < .03 && r.carga < .84, 'la UHD que se colgó: a 20 o a 30 con aire de sobra', conCarga(r)); }
{ const r = run(UHD, t => t % 40 < 12 ? 1.7 : 1, 400, { floja: true, preset: 'low', choose: false }); check(r.late < .15 && r.ritmos.every((e: number) => e <= 4), 'la misma con otro programa que va y viene: menos imágenes, y no más de 66 ms entre dos', conCarga(r)); }
{ const r = run(INTEL, free, 120, { floja: true, preset: 'low', choose: false }); check(r.P.every === 1 && r.carga < .84 && r.late < .03, 'una integrada de las nuevas: a 60 con aire de sobra', conCarga(r)); }
{ const r = run(INTEL, free, 120, { floja: true, fondo: true, preset: 'low', choose: false }); check(r.ritmos.every((e: number) => e >= 2) && r.carga < .84, 'la que ya se ha parado: nunca más de 30 por segundo', conCarga(r)); }
for (const [a, b, c] of [[13.45, 11.6, 5.48], [26, 24, 23], [22, 25, 9], [30, 14, 13.5], [12, 12, 12]]) { const s = shares(a, b, c, .75, .2625, .6), sum = price(s, .75, 1); check(s.fixed > 0 && s.output > 0 && s.world > 0 && s.world / s.output < 1.3 && s.world / s.output > .15 && Math.abs(price(s, .75, .6) - b) < .01 && s.fixed < b * .8, `shares of ${a}, ${b}, ${c}`, `fixed ${s.fixed.toFixed(2)}, output ${s.output.toFixed(2)}, world ${s.world.toFixed(2)}, together ${sum.toFixed(1)}`); }
{ const P = new Pace(); P.use(PRESETS.low); P.learn({ fixed: 5.2, output: 20.8, world: 25.5 }); const antes = [P.every, P.size]; P.every = 2; P.load = 2.6; P.olvida(); check(P.every === antes[0] && P.size === antes[1] && P.load === 1, 'acaba de subir lo que llegaba tarde: vuelve a las imágenes de antes', `cada ${P.every}, tamaño ${P.size}`); }
console.log(bad ? `${bad} WRONG` : 'all fine'); process.exit(bad ? 1 : 0);
