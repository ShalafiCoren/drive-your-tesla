/** Cómo responde el coche a unas manos: teclas, mando y volante simulados. Mide lo que se nota al conducir.
 *
 *    node test/fisica.mandos.ts [nuevo|anterior] [trasera|autonomia|performance] [mojado] */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import { newInput, Driver } from '../src/physics/driver.ts';
import { DT, G, HZ } from '../src/physics/params.ts';
import { coche, explanada, f, lanza } from './fisica.lib.ts';

let bien = 0, mal = 0; const prueba = (ok, que) => { if (ok) bien++; else { mal++; console.log(`  FALLA  ${que}`); } return ok; };
const TECLAS = { analogSteer: false, analogPedals: false, help: .5, gearbox: 'auto' }, MANDO = { analogSteer: true, analogPedals: true, help: .5, gearbox: 'auto' }, VOLANTE = { analogSteer: true, analogPedals: true, wheel: true, help: 0, gearbox: 'auto' };
const version = process.argv.slice(2).find(a => ['trasera', 'autonomia', 'performance'].includes(a)) ?? 'performance', agua = process.argv.includes('mojado') ? .0008 : 0, suelo = explanada(agua);

/** Conduce `seg` segundos con lo que diga `mandos(t)`; sin gas ni freno pedidos, mantiene la velocidad v con el pie. Devuelve la cinta. */
export function conduce(c, d, seg, mandos, modo = TECLAS, v = null) {
  const i = newInput(), cinta = [], q = { gas: 0, brake: 0 }; for (let k = 0; k < seg * HZ; k++) { const t = k * DT, m = mandos(t); i.steer = m.steer ?? 0; i.throttle = m.gas ?? 0; i.brake = m.freno ?? 0; i.handbrake = m.mano ?? 0; const o = d.step(i, modo); if (v !== null && m.gas === undefined && m.freno === undefined) { c.drive.pedals(1900 * 2.5 * (v - c.speed) + c.drive.drag(c.speed), Math.max(c.speed, 0), q); o.throttle = q.gas; o.brake = q.brake; } c.step(o); if (k % 8 === 0) cinta.push({ t, x: c.pos[0], y: c.pos[1], v: c.speed, a: c.acc[1], ay: c.acc[0], r: -c.rot[2], yaw: c.yaw, st: c.steerNow * 57.3, aro: c.rim.x, uso: Math.max(c.used[0], c.used[1]), cola: Math.atan2(-c.rot[2] * (c.p.cgY - c.p.yRear) - c.sideSpeed, Math.max(c.speed, 3)) * 57.3, esc: c.esc.work, tc: c.drive.tc, abs: c.drive.abs, pedal: o.throttle, freno: o.brake, bal: c.roll * 57.3 }); } return cinta;
}
const max = (l, g) => l.reduce((m, q) => Math.max(m, g(q)), -Infinity), hasta = (l, g) => l.find(g)?.t ?? NaN;

/** Lo que hace alguien que no juega mucho. En ajustes normales nada de esto puede acabar en trompo. */
const NOVATO = {
  'gas y giro a fondo': t => ({ gas: 1, steer: t < 3 ? 1 : 0 }),
  'zigzag': t => ({ gas: .6, steer: t < 3.2 ? (Math.floor(t / .55) % 2 ? -1 : 1) : 0 }),
  'suelta el gas girando': t => ({ gas: t < 1.4 ? 1 : 0, steer: t < 3 ? 1 : 0 }),
  'frena a fondo girando': t => ({ gas: t < 1.2 ? .5 : 0, freno: t > 1.2 && t < 4 ? 1 : 0, steer: t < 3 ? 1 : 0 }),
  'toques nerviosos': t => ({ gas: .5, steer: t < 3 ? ((t * 6 | 0) % 2 ? 1 : ((t * 2 | 0) % 2 ? -1 : 0)) : 0 }),
  'freno de mano y giro': t => ({ gas: t > 2 ? .5 : 0, steer: t < 2 ? 1 : 0, mano: t > .5 && t < 1.3 ? 1 : 0 }),
};
/** Ángulo mayor entre el morro y la marcha del coche mientras va a más de 15 km/h, y si acaba recto. */
export function novato(version, agua, kmh, mandos, ajustes = {}) { const c = coche(version, explanada(agua), { accel: 'estandar', ...ajustes }), d = new Driver(c); lanza(c, kmh / 3.6); d.reset(); const l = conduce(c, d, 5, mandos); return { cola: max(l.filter(q => q.v > 4), q => Math.abs(q.cola)), giro: Math.abs(l.at(-1).r), esc: max(l, q => q.esc), l }; }

if (process.argv[1]?.endsWith('fisica.mandos.ts')) {
  console.log(`${version}, ${agua ? 'mojado' : 'seco'}\n\nTECLA DE GIRO a fondo 1,5 s y suelta:  km/h | en 0,1 s  en 0,25 s  estable (g)  radio | g de más al entrar | al soltar: tarda, g hacia el otro lado | goma (1 = tope) cola balanceo esc`);
  for (const kmh of [15, 30, 50, 80, 120, 180]) {
    const v = kmh / 3.6, c = coche(version, suelo), d = new Driver(c); lanza(c, v); d.reset(); const l = conduce(c, d, 4, t => ({ steer: t < 1.5 ? 1 : 0 }), TECLAS, v), fijo = l.filter(q => q.t > 1.1 && q.t < 1.5), ay = fijo.reduce((s, q) => s + q.ay, 0) / fijo.length, r = fijo.reduce((s, q) => s + q.r, 0) / fijo.length, V = fijo.reduce((s, q) => s + q.v, 0) / fijo.length, tras = l.filter(q => q.t > 1.5), vuelta = Math.max(0, -Math.min(...tras.map(q => q.ay))), fin = tras.filter(q => q.t > 3.5).reduce((s, q, i, a) => s + q.ay / a.length, 0), quieto = tras.findLast(q => Math.abs(q.ay - fin) > Math.max(.08 * Math.abs(ay), .05 * G))?.t - 1.5, pico = max(l.filter(q => q.t < 1.5), q => q.ay);     // a 15 km/h una parte de la fuerza es la que pone el coche a girar: por eso se admite más
    const en = s => l[Math.round(s * 60)].ay / G; console.log(`  ${f(kmh, 0, 4)} | ${f(en(.1), 2, 5)} g  ${f(en(.25), 2, 5)} g   ${f(ay / G, 2, 5)} g  ${f(V / r, 0, 5)} m | ${f((pico / ay - 1) * 100, 0, 4)} % | ${f(quieto, 2, 5)} s  ${f(vuelta / ay * 100, 0, 4)} % | ${f(max(l, q => q.uso), 2, 5)} ${f(max(l, q => Math.abs(q.cola)), 1, 5)}° ${f(max(l, q => Math.abs(q.bal)), 1, 4)}° ${f(max(l, q => q.esc), 2, 4)}`);
    prueba(vuelta < Math.max(.15 * ay, .18 * G) && quieto < 1.0 && pico / ay < (kmh < 20 ? 1.4 : 1.3) && max(l, q => Math.abs(q.cola)) < 9, `giro a ${kmh} km/h`);
  }
  console.log('\nTOQUE CORTO de 0,12 s (corregir un poco):  km/h | g máxima  cambia el rumbo  se mueve de lado en 1 s');
  for (const kmh of [30, 50, 80, 120]) { const v = kmh / 3.6, c = coche(version, suelo), d = new Driver(c); lanza(c, v); d.reset(); const l = conduce(c, d, 1.2, t => ({ steer: t < .12 ? 1 : 0 }), TECLAS, v); console.log(`  ${f(kmh, 0, 4)} | ${f(max(l, q => q.ay) / G, 2, 5)} g   ${f(l.at(-1).yaw * 57.3, 1, 5)}°   ${f(l.at(-1).x - l[0].x, 2, 5)} m`); }
  { const c = coche(version, suelo), d = new Driver(c); c.place(3000, 0); d.reset(); const l = conduce(c, d, 3, t => ({ steer: 1 })), t = hasta(l, q => q.st > c.p.steerMax * 57.3 * .97); console.log(`\nAPARCAR: volante de recto a tope en ${f(t, 2, 4)} s, parado`); prueba(t < 1.1, 'tope en menos de 1,1 s'); }
  { const c = coche(version, suelo), d = new Driver(c); c.place(100, 0); d.reset(); const l = conduce(c, d, 22, t => ({ gas: t < 3 ? 1 : 0 })), y3 = l.find(q => q.t >= 3), para = l.find(q => q.t > 3 && q.v < .02); console.log(`\nUN PEDAL: tecla 3 s → ${f(y3.v * 3.6, 0, 3)} km/h; al soltar, frena ${f(-Math.min(...l.filter(q => q.t > 3).map(q => q.a)), 2, 4)} m/s² como mucho y se para en ${f(para?.t - 3, 1, 3)} s y ${f(para?.y - y3.y, 1, 4)} m; a los 22 s v = ${l.at(-1).v.toFixed(4)} m/s, luz de freno ${f(c.lamp, 1, 3)}`); prueba(Math.abs(l.at(-1).v) < .001, 'queda quieto');
    const b = conduce(c, d, 2.5, t => ({ freno: 1 })), g = c.drive.gear; console.log(`MARCHA ATRÁS: tecla de freno 2,5 s parado → ${f(b.at(-1).v * 3.6, 1, 5)} km/h, marcha ${g}`); prueba(b.at(-1).v < -1 && g === -1, 'marcha atrás'); const h = conduce(c, d, 3, t => ({ gas: 1 })); console.log(`  y con la de gas 3 s → ${f(h.at(-1).v * 3.6, 1, 5)} km/h, marcha ${c.drive.gear}`); prueba(h.at(-1).v > 5 && c.drive.gear === 1, 'vuelve a D'); }
  { const c = coche(version, suelo), d = new Driver(c); lanza(c, 100 / 3.6); d.reset(); const l = conduce(c, d, 6, t => ({ freno: 1, steer: t > .3 && t < 2.2 ? .6 : 0 })), p = l.find(q => q.v < .1); console.log(`\nFRENAR GIRANDO desde 100: para en ${f(p?.t, 2, 4)} s, se aparta ${f(p?.x - l[0].x, 1, 4)} m, cola ${f(max(l.filter(q => q.v > 3), q => Math.abs(q.cola)), 1, 4)}°, ABS ${f(max(l, q => q.abs), 2, 4)}`); }
  { const c = coche(version, suelo, { track: 1 }), d = new Driver(c); lanza(c, 60 / 3.6); d.reset(); const l = conduce(c, d, 7, t => ({ steer: t < 1 ? 1 : t < 4 ? .35 : 0, gas: t < 4 ? 1 : .3, mano: t > .35 && t < .75 ? 1 : 0 })); console.log(`\nMODO PISTA con freno de mano y gas: cola hasta ${f(max(l, q => Math.abs(q.cola)), 0, 3)}°, a los 3,5 s ${f(Math.abs(l.find(q => q.t > 3.5).cola), 0, 3)}°; acaba con ${f(Math.abs(l.at(-1).cola), 1, 4)}° y giro ${f(l.at(-1).r, 2, 5)} rad/s`); }
  { for (const [n, m] of [['mando', MANDO], ['volante', VOLANTE]]) { const v = 50 / 3.6, c = coche(version, suelo), d = new Driver(c); lanza(c, v); d.reset(); const l = conduce(c, d, 2, t => ({ steer: n === 'volante' ? .15 : .5 }), m, v); console.log(`${n.toUpperCase()} a 50 km/h con ${n === 'volante' ? '58° de aro' : 'media palanca'}: ${f(l.at(-1).ay / G, 2, 4)} g, ruedas a ${f(l.at(-1).st, 1, 4)}°`); } }
  console.log('\nNOVATO: ángulo mayor de la cola (grados) a 30, 50, 80, 120 y 160 km/h; con más de 14 se empieza a notar que se va');
  for (const [nombre, m] of Object.entries(NOVATO)) for (const [suelo, a] of [['seco', 0], ['húmedo', .00035], ['mojado', .001]]) { const r = [30, 50, 80, 120, 160].map(k => novato(version, a, k, m)); prueba(r.every(q => q.cola < 14 && q.giro < .12), `${nombre} en ${suelo}`); console.log(`  ${nombre.padEnd(24)}${suelo.padEnd(8)}${r.map(q => f(q.cola, 1, 6)).join('')}   giro al final ${f(Math.max(...r.map(q => q.giro)), 2, 4)}`); }
  console.log(`\n${bien} bien, ${mal} mal`); process.exitCode = mal ? 1 : 0;
}
