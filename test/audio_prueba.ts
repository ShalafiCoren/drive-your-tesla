/** Lo que el sonido tiene que cumplir, comprobado con números. No suena nada, y no dice si gusta: eso lo dice un oído.
 *
 *   node test/audio_prueba.ts [volumen] [aviso] [motor] [ruedas] [golpes] [señales] [calle] [junto]      todo, un minuto
 *   … rompe=agua|motor|dentro|golpes|gente|coches|anterior      estropea algo a propósito: entonces tiene que fallar */
// @ts-nocheck – corre en Node, y el proyecto no lleva los tipos de Node
import fs from 'node:fs';
import path from 'node:path';
import { Calle, CALLE, ocupadas, Trafico } from '../src/audio/calle.ts';
import { BEEPS, C, EV, MADE } from '../src/audio/controls.ts';
import { SOUNDS } from '../src/audio/crash.ts';
import { Biquad, BLOCK, design, SR } from '../src/audio/dsp.ts';
import { ANTES } from '../src/audio/road.ts';
import { Signals } from '../src/audio/signals.ts';
import { MIX, Synth } from '../src/audio/synth.ts';
import { MANDO } from '../src/audio/vecinos.ts';
import { FV, voces } from '../src/audio/voces.ts';
import { asoma, bandas, base, crudo, suena } from './audio_banco.ts';
import { FALSO, fila, giro } from './audio_fila.ts';
import { escalera, roce } from './audio_golpes.ts';
import { circuito, partida } from './audio_juego.ts';
import { barrio, CLIPS, volumen } from './audio_lib.ts';

const pide = process.argv.slice(2).filter(a => !a.includes('=')), toca = q => !pide.length || pide.includes(q), rompe = process.argv.find(a => a.startsWith('rompe='))?.slice(6);
if (rompe === 'agua') base.film = 30; if (rompe === 'motor') MIX.motor = -30; if (rompe === 'dentro') MIX.inside = 6; if (rompe === 'golpes') MIX.crash = -30; if (rompe === 'gente') MANDO.gente = -45; if (rompe === 'coches') MANDO.coches = -45; if (rompe === 'anterior') ANTES.wind = ANTES.road = 0;
let bien = 0, mal = 0; const prueba = (ok, que, nota = '') => { if (ok) bien++; else mal++; console.log(`  ${ok ? 'bien ' : 'FALLA'}  ${que}  ${nota}`); return ok; }, V = o => { const t = suena({ seg: 1.6, ...o }); return volumen(t.L, t.R); }, f = x => x.toFixed(1), TOPE = 10 ** (-1.5 / 20) + 1e-4;
const banda = (o, centros) => { const t = suena({ seg: 2, ...o }); return bandas(t.L, centros); };

if (toca('volumen')) {
console.log('VOLUMEN');
{ const KMH = [20, 50, 90, 130, 200], fuera = KMH.map(v => V({ v })), dentro = KMH.map(v => V({ v, cam: 'cockpit' })); prueba(fuera.every((q, i) => !i || q > fuera[i - 1] + 1.5), 'fuera, más deprisa suena más', fuera.map(f).join(' ')); prueba(dentro.every((q, i) => !i || q > dentro[i - 1] + .7), 'dentro, también', dentro.map(f).join(' ')); prueba(KMH.every((_, i) => dentro[i] < fuera[i] - 2.5), 'dentro siempre se oye menos que fuera'); prueba(fuera[1] > -29 && fuera[1] < -22 && fuera[4] < -11, 'a 50 cómodo, a 200 sin gritar'); }
{ const guarda = { ...MIX }, T = [31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000]; crudo(); for (const [v, real] of [[50, 57], [100, 63], [130, 66.5]]) { const q = 30 + 10 * Math.log10(banda({ v, cam: 'cockpit', agua: 0 }, T).reduce((s, b) => s + 10 ** (b / 10), 0)); prueba(Math.abs(q - real) < 1.5, `dentro a ${v} km/h, como en los ensayos`, `${f(q)} dB(A), medido ${real}`); } Object.assign(MIX, guarda); }
{ const guarda = { ...MIX }, T = [31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000], da = anterior => 10 * Math.log10(banda({ v: 130, cam: 'cockpit', agua: 0, seg: 6, anterior }, T).reduce((s, b) => s + 10 ** (b / 10), 0)); crudo(); const mas = da(true) - da(false); Object.assign(MIX, guarda); prueba(Math.abs(mas - 1.9) < .8, 'el Model 3 anterior, dentro a 130, suena algo más, como mide el ADAC', `+${f(mas)} dB(A), medido 1,9`);
  const fuera = anterior => suena({ v: 90, seg: 1, anterior }, new Synth()).L, a = fuera(false), b = fuera(true); prueba(a.every((q, i) => q === b[i]), 'y por fuera, los dos igual'); }
{ const q = await partida({ from: 'menu', seconds: 6 }); const v = volumen(q.L, q.R, 1, 6); prueba(v < -26 && v > -40, 'en el menú se oye la calle, sin molestar', f(v)); }

}
if (toca('aviso')) {
console.log('AVISO A PEATONES, contra lo medido por la NHTSA en un Model 3 a 2 m');
{ const guarda = { ...MIX }; crudo(); const B = [315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000];
  for (const [que, v, marcha, real] of [['parado', 0, 1, 52.1], ['a 11 km/h', 11, 1, 57.7], ['a 21 km/h', 21, 1, 63.7], ['a 31 km/h', 31, 1, 69.3], ['marcha atrás', 0, -1, 53.2]]) { const q = 10 * Math.log10(banda({ v, marcha, cam: 'lado2m', agua: 0, par: v ? .05 : 0, seg: 4 }, B).reduce((s, b) => s + 10 ** (b / 10), 0)); prueba(Math.abs(q - real) < 2.5, que, `${f(q)} dB(A), medido ${real}`); } Object.assign(MIX, guarda); }
{ const S = new Synth(), x = new Float32Array(C.size), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), corre = v => { for (let k = 0; k < 90; k++) { S.post(fila(x, { ...FALSO, v }, 1), [], corre.t = (corre.t ?? 0) + 1 / 60); for (let b = 0; b < 6; b++) S.render(l, r); } return S.motor.warning; }; prueba(corre(25) > .9 && corre(40) < .02 && corre(20) > .9, 'suena por debajo de 30 km/h, se calla por encima y vuelve'); }

}
if (toca('motor')) {
console.log('MOTOR');
for (const v of [50, 100]) { const h = 31 * giro(v / 3.6), t = suena({ v, par: 1, solo: 'motor', seg: 2 }), nota = q => { let a = 0, b = 0; for (let i = 0; i < SR; i++) { a += t.L[i] * Math.cos(2 * Math.PI * q * i / SR); b += t.L[i] * Math.sin(2 * Math.PI * q * i / SR); } return 20 * Math.log10(Math.hypot(a, b) / SR + 1e-12); }, pico = Math.max(...[-2, -1, 0, 1, 2].map(d => nota(h + d))); prueba(pico > nota(h * 1.03) + 15 && pico > nota(h * .97) + 15, `a ${v} km/h, 31 silbidos por vuelta`, `${h.toFixed(0)} Hz`); }
for (const cam of ['chase', 'cockpit']) { const [a, b, c] = [.12, 1, -1].map(par => V({ v: 60, par, cam, solo: 'motor' })); prueba(b > a + 5 && c > a + 4, `${cam === 'chase' ? 'fuera' : 'dentro'}, con el par sube y al regenerar también`, `${f(a)}, a fondo ${f(b)}, regenera ${f(c)}`); }
prueba([20, 35, 50, 80, 120].every(v => asoma({ v, par: 1, cam: 'chase' })[0] > 0), 'a fondo se oye por encima de las ruedas, de 20 a 120 km/h');

}
if (toca('ruedas')) {
console.log('RUEDAS');
{ const a = banda({ v: 60, par: 0, solo: 'ruedas' }, [2000, 4000]), b = banda({ v: 60, par: 0, solo: 'ruedas', agua: 0 }, [2000, 4000]); prueba(a[0] > b[0] + 4 && a[1] > b[1] + 6, 'el agua sisea de 2 a 4 kHz', a.map((q, i) => '+' + f(q - b[i])).join(' ')); }
{ const d = { v: 45, par: 0, limite: 1, desliza: 6, solo: 'ruedas' }, chilla = agua => banda({ ...d, agua }, [1250])[0] - banda({ ...d, agua, limite: 0, desliza: 0 }, [1250])[0], seco = chilla(0), mojado = chilla(.35); prueba(seco > 12 && mojado < seco - 5, 'la goma chilla en seco y en mojado no', `+${f(seco)} y +${f(mojado)} dB a 1250 Hz`); prueba(V({ ...d, desliza: 0, limite: .3 }) < V({ ...d, limite: 0, desliza: 0 }) + 1, 'sin deslizar no chilla'); }
{ const t = suena({ v: 50, par: 0, solo: 'ruedas', seg: 3 }), n = t.L.length, a = new Float32Array(n), b = new Float32Array(n); new Biquad(design.hp2(700)).run(t.L, a, n); new Biquad(design.hp2(700)).run(t.R, b, n); let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; } const q = ab / Math.sqrt(aa * bb); prueba(q > .25 && q < .85, 'detrás del coche se oye ancho, y no se anula en unos altavoces', `parecido entre oídos ${q.toFixed(2)}`); }
for (const cam of ['chase', 'cockpit']) { const n = V({ v: 60, par: 0, cam }); prueba(V({ v: 60, par: 0, cam, agua: 6 }) > n + 3 && V({ v: 60, par: 0, cam, piso: 'piano' }) > n + 2, `${cam === 'chase' ? 'fuera' : 'dentro'}, se notan el charco y el piano`); }

}
if (toca('golpes')) {
console.log('GOLPES');
{ const hay = Object.keys(CLIPS.at); prueba(SOUNDS.every(n => hay.includes(n)), 'todas las grabaciones que se usan están en crash.pack', `${SOUNDS.length} de ${hay.length}`); }
for (const c of Object.keys(MADE).filter(k => k !== 'soft' && k !== 'thin')) { const t = escalera(c, 'chase', [1, 3, 8, 20]), v = [0, 1, 2, 3].map(i => volumen(t.L, t.R, .25 + i * 2.2, .3 + (i + 1) * 2.2 - .1, .4)), solo = V({ v: 40, par: 0 }); prueba(v.every((q, i) => !i || q > v[i - 1] + .8) && v[0] > solo + 1, c, v.map(f).join(' ')); }
{ const t = roce('wall', 'chase'); prueba(volumen(t.L, t.R, .5, 2) > V({ v: 40, par: 0 }) + 5, 'el roce se oye'); }

}
if (toca('señales')) {
console.log('SEÑALES');
{ const q = await partida({ from: 'salida', seconds: 9 }), p = q.log.pitidos; prueba(p.length === 6 && p.slice(0, 5).every((x, i) => x[1] === 'count' && Math.abs(x[0] - p[0][0] - i) < .05) && p[5][1] === 'go' && Math.abs(p[5][0] - p[4][0] - 1) < .05, 'cinco semáforos, uno por segundo, y la salida', p.map(x => x.join(' ')).join(', ')); }
{ const S = new Signals(), hud = { phase: 'drive', splits: [], lastLap: null, bestLap: null }, da = (o, salida = [0, 0]) => S.next(salida, Object.assign(hud, o)).join(); const r = [da({}), da({ splits: [1] }), da({}), da({ splits: [1, 2] }), da({ splits: [], lastLap: 100, bestLap: 100 }), da({ splits: [1] }), da({ phase: 'pause' }), da({ phase: 'drive' }), da({ splits: [], lastLap: 98, bestLap: 98 }), da({ lastLap: 99 }), da({ phase: 'finish', lastLap: 97, bestLap: 97 }), da({})]; prueba(r.join(' ') === ' split  split lap split   best lap finish ', 'sector, vuelta, mejor vuelta y llegada, una vez cada una', r.join(' ')); }

}
if (toca('calle')) {
console.log('LA CALLE');
const T = await circuito(), B = await barrio(), lee = f => fs.readFileSync(path.join(import.meta.dirname, '../src/ciudad', f), 'utf8'), dB = q => 20 * Math.log10(q + 1e-9);
/** Un coche que va por el circuito de s0 a s1, con los oídos seis metros detrás: lo que dice calle.ts en cada imagen. */
const pasea = (K, s0, s1, v, o = {}) => { const h = { mundo: o.mundo ?? 40, verde: null, meta: false }, car = { x: 0, y: 0, z: 0, vx: 0, vy: 0, s: 0 }, F = [], ev = []; for (let s = s0, k = 0; s < s1; s += v / 60, k++) { const p = T.sample((s + T.length) % T.length), a = Math.sin(p.heading), b = Math.cos(p.heading); Object.assign(car, { x: p.x, y: p.y, s: (s + T.length) % T.length, vx: v * a, vy: v * b }); h.mundo += 1 / 60; ev.length = 0; K.mira(p.x - 6 * a, p.y - 6 * b, 2, b, -a, car, h, 1 / 60, !k, !k, false, ev); F.push({ s, o: [...K.out], ev: [...ev] }); } return F; };
{ // los sitios y las cuentas son los de la imagen: se ejecuta su propio texto
  const W = new Trafico(), src = lee('aparcados.ts'), consts = src.match(/const TRAFICO = [^;]+;/)?.[0], azar = src.match(/const az = [^;]+;[^;]+; \}, de = \[[^\]]+\]/)?.[0], vez = src.match(/const c = i % 2, [\s\S]*?S\[o \+ 2\]/)?.[0], sitio = src.match(/NORTE - \([^;]*?% LARGO/)?.[0]; let peor = 1e9;
  if (consts && azar && vez && sitio) { const f = new Function('mundo', `${consts} ${azar.replace(/: number/g, '')}; const viaje = [], S = [], q0 = 0; for (let i = 0; i < TRAFICO; i++) { ${vez.replace('this.viaje', 'viaje').replace(/S\[o \+ 2\]$/, '')} } const f = { mundo }; return viaje.map((q, i) => [S[i * 8], ${sitio}]);`); peor = 0; for (const t of [0, 17.3, 95, 400]) f(t).forEach(([x, y], i) => { peor = Math.max(peor, Math.hypot(x - W.x[i], y - W.y(i, t))); }); } prueba(peor < 1e-6, 'los coches suenan donde se pintan', peor < 1e8 ? `error ${peor.toExponential(0)} m` : 'ha cambiado la cuenta de aparcados.ts');
  const g = lee('gente.ts'), w = lee('wgsl/gente_mueve.wgsl'); prueba(g.includes('azar(mesa[i], 61) < .56 && azar(i, 62) < .86') && g.includes('Math.hypot(cx(i) - cx(j), cy(i) - cy(j)) > .55') && w.includes('60 + min(viene * .7, 20.0)') && w.includes('desde - 27 * h1 - 18 - viene * .45'), 'se sienta y se anima la misma gente que en la imagen'); }
const K = new Calle(B, T); prueba(K.publico.length === 4 && K.publico.reduce((s, q) => s + q.n, 0) === B.publico.length / 8, 'cuatro corros de público, y no falta nadie', `${K.publico.map(q => `${q.n} en el metro ${q.s.toFixed(0)}`).join(', ')}; sentados ${ocupadas(B.sillas).length} de ${B.sillas.length / 4}`);
for (const [s, lado] of [[1215, 'izquierda'], [949, 'derecha']]) { const F = pasea(new Calle(B, T), s - 130, s + 110, 27.8), en = d => F.reduce((a, b) => Math.abs(b.s - s - d) < Math.abs(a.s - s - d) ? b : a).o, v = o => dB(Math.hypot(o[2], o[3])), lejos = en(-100), cerca = en(6), mas = dB(cerca[2] / cerca[3]); prueba(v(cerca) > v(lejos) + 15 && v(cerca) > v(en(105)) + 10, `a 100 km/h, el público del metro ${s} sube al llegar y se queda atrás`, `${f(v(lejos))}, ${f(v(cerca))} y ${f(v(en(105)))} dB`); prueba((lado === 'izquierda' ? mas : -mas) > 3 && en(-45)[6] > 1.05 && en(75)[6] < .95, `  y llega por la ${lado}, con el tono alto al venir y bajo al irse`, `${f(Math.abs(mas))} dB, ${en(-45)[6].toFixed(3)} y ${en(75)[6].toFixed(3)}`); }
{ const F = pasea(new Calle(B, T), 60, 260, 27.8), sube = Math.max(...F.map(q => Math.max(q.o[9], q.o[12], q.o[15], q.o[18]))), baja = Math.min(...F.map(q => Math.min(q.o[9], q.o[12], q.o[15], q.o[18]))); prueba(sube > 1.10 && baja < .91, 'los coches de frente: tono alto al venir y bajo al irse', `${sube.toFixed(3)} y ${baja.toFixed(3)}`); }
{ const V = voces(), mide = (y, c) => bandas(y, c.map(q => q * SR / FV), () => 1), dif = (y, ref) => { const c = ref.map(q => q[0]), tercios = c.flatMap(q => [q / 2 ** (1 / 3), q, q * 2 ** (1 / 3)]), m = mide(y, tercios), o = c.map((_, i) => 10 * Math.log10([0, 1, 2].reduce((s, k) => s + 10 ** (m[3 * i + k] / 10), 0))), z = o[c.indexOf(500)]; return Math.max(...o.map((q, i) => Math.abs(q - z - ref[i][1]))); }; const a = dif(V.murmullo, [[250, -4.2], [500, 0], [1000, -3.3], [2000, -8.8], [4000, -14.4]]), b = dif(V.vitor, [[250, -9.7], [500, 0], [1000, 5.1], [2000, 1.1], [4000, -5.8]]); prueba(a < 2 && b < 2, 'el murmullo y el vítor tienen los graves y agudos de la voz publicada', `se van ${f(a)} y ${f(b)} dB como mucho`); }
const par = async o => { const a = await partida(o), b = await partida({ ...o, calle: '0' }); return { a, b, solo: (t0, t1) => volumen(a.L.map((q, i) => q - b.L[i]), a.R.map((q, i) => q - b.R[i]), t0, t1), sin: (t0, t1) => volumen(b.L, b.R, t0, t1) }; };
{ const q = await par({ from: 'salida', auto: 1, seconds: 13, cam: 'chase' }), verde = q.a.log.pitidos.find(p => p[1] === 'go')[0], antes = q.solo(3.2, verde - 1.5), luego = q.solo(verde + .5, verde + 3.5); prueba(antes > q.sin(3.2, verde - 1.5) - 8 && antes < q.sin(3.2, verde - 1.5) + 4 && luego > antes + 7, 'en la salida se oye un murmullo, y al ponerse en verde, un vítor', `${f(antes)} y ${f(luego)} LUFS; lo demás, ${f(q.sin(3.2, verde - 1.5))} y ${f(q.sin(verde + .5, verde + 3.5))}`); const b = q.a.log.sucesos.filter(e => e[1] === CALLE.bandera); prueba(b.length === 1 && Math.abs(b[0][0] - verde) < .1, 'la bandera suena una vez, al bajar', b.map(e => `${e[0]} s`).join()); prueba(q.a.salto < q.b.salto * 1.6 && q.a.rotas === 0 && q.a.pico <= TOPE, 'sin chasquidos ni saturar'); }
{ const q = await par({ from: 2262, lento: 100, seconds: 7, cam: 'chase' }), c = q.solo(3, 7), n = q.sin(3, 7); prueba(c > n - 6 && c < n + 2, 'a 100 junto al público, tanto como el coche y no más', `${f(c)} y ${f(n)} LUFS`); }
{ const q = await par({ from: 200, lento: 1, seconds: 18, cam: 'chase' }), W = Array.from({ length: 16 }, (_, i) => q.solo(i + 1, i + 2)), n = q.sin(2, 18), a = Math.max(...W), b = Math.min(...W); prueba(a > n + 3 && a < n + 14 && a > b + 8, 'con el coche parado se oye pasar a los de la otra calzada', `de ${f(b)} a ${f(a)} LUFS; lo demás, ${f(n)}`); }
{ const uno = async v => { const q = await par({ from: 415, lento: v, seconds: 4, cam: 'chase' }); return Math.max(...q.a.log.gente.map(g => dB(Math.hypot(g[0], g[1])))); }, lento = await uno(15), rapido = await uno(60); prueba(lento > rapido + 12, 'la terraza se oye a 15 km/h, y a 60 no', `${f(lento)} y ${f(rapido)} dB`); }
}
if (toca('junto')) {
console.log('TODO JUNTO');
{ const q = await partida({ contra: 'muro,valla,coche,farola,arbol,mueble,fachada', v: 60, seconds: 28, keys: 'ArrowUp:0-28' }); prueba(q.rotas === 0 && q.pico <= TOPE, 'siete choques seguidos sin muestras rotas ni saturar', `pico ${f(20 * Math.log10(q.pico))} dB`); }
{ const o = { from: 300, auto: 1, seconds: 12 }, a = await partida(o), b = await partida(o), c = await partida({ ...o, jitter: .009 }); prueba(a.L.every((x, i) => x === b.L[i]), 'dos veces lo mismo suena igual, muestra a muestra'); prueba(c.salto < 1.4 * a.salto, 'con las imágenes a trompicones no hay chasquidos', `${a.salto.toFixed(3)} y ${c.salto.toFixed(3)}`); prueba(a.carga < 12, 'gasta poco', `${f(a.carga)} % de un núcleo`); }
{ const q = await partida({ from: 300, auto: 1, seconds: 6, keys: 'KeyP:3-3.1' }); prueba(volumen(q.L, q.R, 3.3, 6) < -80 && volumen(q.L, q.R, 1, 3) > -35, 'en la pausa, silencio'); }
{ const q = await partida({ from: 0, auto: 1, seconds: 34, replay: 14 }); prueba(q.rotas === 0 && q.pico <= TOPE && volumen(q.L, q.R, 15, 27) > -40, 'la repetición suena', f(volumen(q.L, q.R, 15, 27))); }
}
console.log(`\n${bien} de ${bien + mal} bien. Nadie lo ha oído: esto solo dice que cumple los números.`); if (mal) process.exitCode = 1;
