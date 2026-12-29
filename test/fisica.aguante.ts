/** Lo que la física tiene que aguantar: golpes contra muros y esquinas, bordillos, pianos, media hora de conductor automático, y que dos veces lo mismo dé exactamente lo mismo.
 *
 *    node test/fisica.aguante.ts [nuevo|anterior] [golpes] [uniones] [aparcado] [azar] [bordillos] [suelos] [vueltas] [igual] [minutos=30] */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import { Track } from '../src/world/track.ts';
import { Car, newControls } from '../src/physics/car.ts';
import { Ai, PACE, PASEO, Plan } from '../src/physics/ai.ts';
import { DT, HZ } from '../src/physics/params.ts';
import { VERSIONES, coche, f, lanza, mantiene } from './fisica.lib.ts';
import { ROUND } from '../src/physics/walls.ts';

let bien = 0, mal = 0; const pide = process.argv.slice(2).filter(p => p !== 'nuevo' && p !== 'anterior') /* cuál de los dos coches lo mira fisica.lib.ts */, min = +(pide.find(p => p.startsWith('minutos='))?.slice(8) ?? 30), toca = q => !pide.filter(p => !p.includes('=')).length || pide.includes(q);
const prueba = (ok, que) => { if (ok) bien++; else { mal++; console.log(`  FALLA  ${que}`); } return ok; };

/** Manzana en L con seis curvas de 90° y 16 m de radio, calzada de 10 m, y muros a `lejos` metros del centro por los dos lados. */
const C16 = Math.PI * 8, PASO = C16 / 500, MANZANA = [[180, 0], [C16, 1 / 16], [70, 0], [C16, 1 / 16], [60, 0], [C16, -1 / 16], [80, 0], [C16, 1 / 16], [88, 0], [C16, 1 / 16], [182, 0], [C16, 1 / 16]].map(([m, k]) => [Math.round(m / PASO) * PASO, k]);   // tramos de pasos enteros: así cierra
export function manzana(agua = 0, lejos = 6.4, tipo = 0) {
  const t = Track.linea(MANZANA, { closed: true, ds: PASO }), w = [], n = 200, a = {}, b = {}; for (const lado of [-1, 1]) for (let i = 0; i < n; i++) { const s = i / n * t.length, e = (i + 1) / n * t.length; t.toWorld(s, lado * lejos, a); t.toWorld(e, lado * lejos, b); w.push(lado < 0 ? [a.x, a.y, b.x, b.y, 1.1, tipo] : [b.x, b.y, a.x, a.y, 1.1, tipo]); }
  return Track.linea(MANZANA, { closed: true, ds: PASO, water: agua, walls: w });
}
/** Metros que la carrocería (un rectángulo de esquinas redondas) entra en un muro, la que más; 0 = ninguna. Mira 60 puntos de su contorno, no lo que cree el propio código de choques. */
export function contorno(c) { const p = c.p, R = c.R, o = [], hx = p.halfW - ROUND, y0 = p.tail + ROUND, y1 = p.nose - ROUND; for (let i = 0; i < 60; i++) { const a = i / 60 * 2 * Math.PI, x = Math.sin(a), y = Math.cos(a), X = Math.sign(x) * hx * Math.min(1, Math.abs(x) * 9) + x * ROUND, Y = (y > 0 ? y1 : y0) + y * ROUND - p.cgY; o.push([c.pos[0] + R[0] * X + R[3] * Y, c.pos[1] + R[1] * X + R[4] * Y]); } for (let i = 0; i < 16; i++) for (const lado of [-1, 1]) { const X = lado * p.halfW, Y = y0 + (y1 - y0) * i / 15 - p.cgY; o.push([c.pos[0] + R[0] * X + R[3] * Y, c.pos[1] + R[1] * X + R[4] * Y]); } return o; }
export function metido(c, muros) { let q = 0; for (const [x, y] of contorno(c)) for (const w of muros) { const l = Math.hypot(w.x1 - w.x0, w.y1 - w.y0), ux = (w.x1 - w.x0) / l, uy = (w.y1 - w.y0) / l, t = (x - w.x0) * ux + (y - w.y0) * uy, s = (x - w.x0) * w.nx + (y - w.y0) * w.ny; if (t > 0 && t < l && s < 0 && s > -2.5) q = Math.max(q, Math.min(-s, t, l - t)); } return q; }
const energia = c => .5 * (c.p.bodyMass + 4 * c.p.cornerMass) * (c.vel[0] ** 2 + c.vel[1] ** 2 + c.vel[2] ** 2) + .5 * (c.p.Iyaw * c.rot[2] ** 2 + c.p.Ipitch * c.rot[0] ** 2 + c.p.Iroll * c.rot[1] ** 2);
const sano = c => [...c.pos, ...c.vel, ...c.rot, ...c.spinV].every(Number.isFinite);

function golpes() {
  console.log('\nGOLPES: velocidad km/h y ángulo contra el muro; qué queda, cuánto rebota, cuánto se mete la chapa y si luego se va solo');
  const tipos = ['muro', 'valla', 'fachada'];
  for (let i = 0; i < 30; i++) {
    const v = [8, 20, 35, 50, 80, 120, 160, 200, 250, 250][i % 10], ang = [90, 60, 30, 12, 5, 45, 75, 20, 90, 35][(i * 3 + (i / 10 | 0)) % 10], tipo = i % 3, version = VERSIONES[i % 3], a = ang * Math.PI / 180;
    // muro al norte, de 400 m en 40 tramos; el coche llega desde el sur
    const w = []; for (let k = 0; k < 40; k++) w.push([200 - k * 10, 300, 190 - k * 10, 300, 1.2, tipo]); const t = Track.linea([[600, 0]], { width: 900, ds: 1, walls: w.map(q => [q[2], q[3], q[0], q[1], q[4], q[5]]) }), c = coche(version, t), k = newControls(), ev = []; c.events = ev;
    const rumbo = Math.PI / 2 - a, lejos = Math.max(5, v * .06), pie = { gas: 0, brake: 0 }; c.place(300 - lejos * Math.sin(a) - 1, -60 - lejos * Math.cos(a), rumbo, v / 3.6); let peor = 0, toque = 0, e0 = energia(c), sube = 0, vuelta = 0, gira = 0; const n0 = c.rot[2];
    for (let q = 0; q < 3 * HZ; q++) { if (!toque) mantiene(c, k, pie, v / 3.6); else k.throttle = k.brake = 0; c.step(k); if (q % 4 === 0) peor = Math.max(peor, metido(c, t.walls)); const e = energia(c); if (c.body.walls.touching && !toque) toque = q * DT; sube = Math.max(sube, e - e0 - 900); e0 = Math.min(e0, e + 1e-9) === e0 ? e0 : e; vuelta = Math.min(vuelta, c.vel[1]); gira = Math.max(gira, Math.abs(c.rot[2])); if (!sano(c)) break; }
    const queda = Math.hypot(c.vel[0], c.vel[1]) * 3.6, h = ev.filter(e => e.type === 'hit'), s = ev.filter(e => e.type === 'scrape').length; const ok = sano(c) && toque > 0 && peor < (tipo === 1 ? .48 : .16) && c.pos[1] < 300 && -vuelta < 5;
    // y ahora marcha atrás y se va
    k.steer = 0; k.throttle = 0; k.brake = 1; for (let q = 0; q < 6 * HZ && Math.abs(c.speed) > .3; q++) c.step(k); k.brake = 0; c.drive.shift(-1, -1); k.throttle = .6; const y1 = c.pos[1], x1 = c.pos[0]; for (let q = 0; q < 3 * HZ; q++) c.step(k); const sale = Math.hypot(c.pos[0] - x1, c.pos[1] - y1), suelto = !c.body.walls.touching && Math.abs(c.speed) > 1;   // o ya va lejos, o al menos se ha soltado y rueda
    prueba(ok && (sale > 1.5 || suelto), `${v} km/h a ${ang}°`); console.log(`  ${tipos[tipo].padEnd(8)}${version.padEnd(12)}${f(v, 0, 4)} km/h ${f(ang, 0, 3)}°  →  a los 3 s ${f(queda, 0, 3)} km/h · rebote ${f(-vuelta * 3.6, 1, 5)} km/h · gira ${f(gira * 57.3, 0, 4)}°/s · chapa ${f(peor * 100, 1, 5)} cm · golpes ${h.length} (${h.slice(0, 3).map(e => e.strength.toFixed(2)).join(' ')}) roces ${s} · se va ${f(sale, 1, 4)} m`);
  }
}

function uniones() {
  console.log('\nUNIONES Y ESQUINAS: rozar un muro de tramos cortos no engancha; una esquina hacia fuera y un rincón tampoco');
  for (const [v, ang] of [[30, 3], [60, 4], [100, 5], [160, 3], [250, 2], [50, 15]]) for (const paso of [2, 7]) {
    const w = []; for (let k = 0; k < 420 / paso; k++) w.push([5, 100 + (k + 1) * paso, 5, 100 + k * paso, 1.1, 0]); const t = Track.linea([[900, 0]], { width: 9, ds: 1, walls: w }), c = coche('performance', t), k = newControls(); c.place(110, 2.2, ang * Math.PI / 180, v / 3.6); let peor = 0, golpe = 0, antes = c.speed, salto = 0, g2 = 0, n = 0; const x0 = c.speed;
    for (let q = 0; q < 2 * HZ; q++) { k.throttle = .2; c.step(k); peor = Math.max(peor, metido(c, t.walls)); if (c.hit > 0) { n++; g2 = Math.max(g2, Math.abs(c.jolt[1])); } golpe = Math.max(golpe, c.hit); }
    const ok = sano(c) && peor < .1 && g2 < .25 + .4 * x0 * Math.sin(ang * Math.PI / 180) && c.speed > x0 * .55 && Math.abs(c.yaw) < .5; prueba(ok, `roce a ${v} km/h y ${ang}°, tramos de ${paso} m`); console.log(`  roce ${f(v, 0, 3)} km/h ${f(ang, 0, 2)}° tramos de ${paso} m: queda ${f(c.speed / x0 * 100, 0, 3)} % de la velocidad · frenazo mayor en un paso ${f(g2, 2, 4)} m/s · chapa ${f(peor * 100, 1, 4)} cm · rumbo final ${f(c.yaw * 57.3, 1, 5)}°`);
  }
  // esquina de un edificio que asoma a la calle (convexa) y rincón (cóncavo)
  for (const [nombre, w] of [['esquina hacia fuera', [[1, 190, 1, 160, 9, 2], [1, 160, 30, 160, 9, 2]]], ['punta de una valla', [[.4, 190, .4, 160, 1, 1]]], ['punta de un muro', [[.7, 190, .7, 160, 1, 0]]], ['rincón', [[3, 160, 3, 100, 2, 0], [-30, 160, 3, 160, 2, 0]]]]) for (const v of [30, 90, 180, 250]) {
    const t = Track.linea([[600, 0]], { width: 200, ds: 1, walls: w }), c = coche('autonomia', t), k = newControls(); c.place(144 - v * .1, nombre === 'rincón' ? 0 : .3, nombre === 'rincón' ? .12 : 0, v / 3.6); let peor = 0, gira = 0; const pie = { gas: 0, brake: 0 }; let toque = false; for (let q = 0; q < 3 * HZ; q++) { if (!toque) mantiene(c, k, pie, v / 3.6); else k.throttle = k.brake = 0; c.step(k); toque ||= c.body.walls.touching > 0; if (q % 4 === 0) peor = Math.max(peor, metido(c, t.walls)); gira = Math.max(gira, Math.abs(c.rot[2])); }
    const ok = sano(c) && toque && peor < (w[0][5] === 1 ? .48 : .20); prueba(ok, `${nombre} a ${v}`); console.log(`  ${nombre} a ${f(v, 0, 3)} km/h: acaba en (${f(c.pos[0], 1, 5)}, ${f(c.pos[1], 1, 5)}) a ${f(Math.hypot(c.vel[0], c.vel[1]) * 3.6, 0, 3)} km/h · chapa ${f(peor * 100, 0, 3)} cm · gira ${f(gira * 57.3, 0, 4)}°/s`);
  }
}

function aparcado() {
  console.log('\nCOCHE APARCADO: se mueve un poco y vuelve a su sitio al arreglar'); const caja = (x, y, a = 0) => { const p = [[-.92, 2.35], [.92, 2.35], [.92, -2.35], [-.92, -2.35]].map(([u, v]) => [x + u * Math.cos(a) + v * Math.sin(a), y - u * Math.sin(a) + v * Math.cos(a)]); return [[0, 3], [3, 2], [2, 1], [1, 0]].map(([i, j]) => [p[i][0], p[i][1], p[j][0], p[j][1], 1.45, 3]); };
  for (const [v, dx, ang] of [[10, 0, 0], [30, 0, 0], [60, .9, 0], [120, 0, 0], [250, 1.2, 0], [50, 0, 90]]) {
    const t = Track.linea([[600, 0]], { width: 60, ds: 1, walls: caja(dx, 160, ang * Math.PI / 180) }), c = coche('autonomia', t), k = newControls(), pie = { gas: 0, brake: 0 }; c.place(148 - v * .1, 0, 0, v / 3.6); let toque = false, peor = 0; for (let q = 0; q < 4 * HZ; q++) { if (!toque) mantiene(c, k, pie, v / 3.6); else k.throttle = k.brake = 0; c.step(k); toque ||= c.body.walls.touching > 0; }
    const g = c.body.walls.parked[0], m = Math.hypot(g.x, g.y), giro = g.yaw * 57.3; c.body.mend(); const ok = sano(c) && toque && c.body.walls.parked.length === 1 && m < 1.2 && g.x === 0 && g.yaw === 0 && (v < 100 || m > .2); prueba(ok, `aparcado a ${v} km/h`); console.log(`  ${f(v, 0, 3)} km/h${ang ? ' de costado' : dx ? ` descentrado ${dx} m` : ' por detrás'}: lo mueve ${f(m, 2, 4)} m y lo gira ${f(giro, 0, 3)}° · el coche acaba a ${f(Math.hypot(c.vel[0], c.vel[1]) * 3.6, 0, 3)} km/h en (${f(c.pos[0], 1, 4)}, ${f(c.pos[1], 1, 5)})`);
  }
}
/** Mandos al azar (con semilla) por la manzana amurallada: no tiene que salir nunca, ni quedar roto. */
function azar() {
  // un vuelco se admite: la prueba lanza el coche de lado a 230 km/h contra un muro, y el juego lo pone de pie
  console.log('\nAL AZAR por la manzana, con muros a 6,4 m: nunca sale'); let semilla = 7; const r = () => (semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const version of VERSIONES) for (const tipo of [0, 1]) { const t = manzana(.0004, 6.4, tipo), c = coche(version, t, { track: 1 }), k = newControls(); let peor = 0, lejos = 0, golpes = 0, max = 0, quieto = 0, vuelcos = 0; c.events = []; c.place(20, 0, 0, 20);
    for (let q = 0; q < 240 * HZ; q++) { if (q % 240 === 0) { k.steer = (r() - .5) * 1.0 * (r() < .5 ? .15 : 1); const p = r(); k.throttle = p < .75 ? r() * .6 + .4 : 0; k.brake = p > .93 ? r() : 0; k.handbrake = r() > .93 ? 1 : 0; if (r() < .02) c.place(t.lap(c.s), 0, r() * 6, 20 + r() * 50); if (Math.abs(c.speed) < .5) { if (++quieto > 4) { c.place(t.lap(c.s) + 5, 0, (r() - .5) * .3, 15 + r() * 45); quieto = 0; } } else quieto = 0; } c.step(k); if (q % 48 === 0) peor = Math.max(peor, metido(c, t.walls)); lejos = Math.max(lejos, Math.abs(c.d)); max = Math.max(max, c.speed); golpes += c.hit > .6 ? 1 : 0; if (c.events.length > 999) c.events.length = 0; if (!sano(c)) break; if (c.R[8] < .3) { vuelcos++; c.place(t.lap(c.s) + 5, 0, 0, 20); } }
    const ok = sano(c) && lejos < 6.4 && peor < (tipo ? .48 : .2) && vuelcos < 2; prueba(ok, `al azar ${version} ${tipo ? 'valla' : 'muro'}`); console.log(`  ${version.padEnd(12)}${tipo ? 'valla' : 'muro '}: 4 minutos · hasta ${f(max * 3.6, 0, 3)} km/h · golpes ${golpes} · el centro llega a ${f(lejos, 2, 4)} m · chapa ${f(peor * 100, 0, 3)} cm${vuelcos ? ` · vuelcos ${vuelcos}` : ''}`); }
}

function bordillos() {
  console.log('\nBORDILLOS de 14 cm: carga mayor de una rueda, cuánto sube la carrocería, y si acaba de pie y tranquilo');
  for (const version of VERSIONES) for (const [v, ang] of [[8, 90], [15, 60], [30, 30], [50, 15], [80, 8], [120, 6], [40, 90]]) {
    const t = Track.linea([[900, 0]], { width: 10, ds: 1 }), c = coche(version, t), k = newControls(), a = ang * Math.PI / 180; c.place(100, 5 - 3.2 * Math.sin(a) - .9, a, v / 3.6); let N = 0, z = 0, vz = 0, aire = 0, bal = 0; const v0 = c.speed;
    for (let q = 0; q < 3 * HZ; q++) { k.throttle = v < 20 ? .28 : .10; c.step(k); N = Math.max(N, ...c.load); z = Math.max(z, c.pos[2]); vz = Math.max(vz, Math.abs(c.vel[2])); aire = Math.max(aire, c.air); bal = Math.max(bal, Math.abs(c.roll)); } const ok = sano(c) && c.R[8] > .97 && vz < 4 && aire < .5; prueba(ok, `${version} bordillo a ${v} km/h y ${ang}°`);
    console.log(`  ${version.padEnd(12)}${f(v, 0, 3)} km/h ${f(ang, 0, 2)}°: rueda ${f(N / 1000, 1, 5)} kN · sube ${f((z - c.p.cgZ) * 100, 0, 3)} cm · vertical ${f(vz, 2, 4)} m/s · aire ${f(aire, 2, 4)} s · balanceo ${f(bal * 57.3, 1, 4)}° · queda ${f(c.speed / v0 * 100, 0, 3)} % · acaba en d ${f(c.d, 1, 5)}`);
  }
}

/** Lo que hay en el suelo: piano con dientes, charco de un lado, los dos lados, pintura mojada, y los baches al bajar un bordillo. */
function suelos() {
  const mide = (c, k, pie, v, seg, cada) => { let n = 0, z2 = 0, pico = 0, min = 1e9, max = 0, lado = 0; for (let q = 0; q < seg * HZ; q++) { mantiene(c, k, pie, v); c.step(k); if (cada) cada(q); const a = c.acc[2]; z2 += a * a; n++; pico = Math.max(pico, Math.abs(a)); min = Math.min(min, ...c.load); max = Math.max(max, ...c.load); lado = Math.max(lado, Math.abs(c.acc[0])); } return { z: Math.sqrt(z2 / n), pico, min, max, lado }; };
  console.log('\nPIANO (3,5 cm con dientes de 1,2 cm cada medio metro) con las ruedas derechas encima, 3 s'); for (const version of ['autonomia', 'performance']) for (const kmh of [30, 60, 100, 150]) {
    const t = Track.linea([[2000, 0]], { width: 12, ds: 1 }); t.PR.fill(1.2); const c = coche(version, t), k = newControls(), pie = { gas: 0, brake: 0 }, v = kmh / 3.6; c.events = []; c.place(50, 4.7, 0, v); mide(c, k, pie, v, 1); const m = mide(c, k, pie, v, 3); prueba(sano(c) && m.pico < 12 && !c.events.some(e => e.type === 'bang') && Math.abs(c.yaw) < .06, `piano ${version} a ${kmh}`);
    console.log(`  ${version.padEnd(12)}${f(kmh, 0, 4)} km/h: vibra ${f(m.z / 9.81, 2, 4)} g de media y ${f(m.pico / 9.81, 2, 4)} g de pico · ruedas de ${f(m.min / 1000, 1, 4)} a ${f(m.max / 1000, 1, 4)} kN · se desvía ${f(c.d - 4.7, 2, 5)} m`); }
  console.log('\nCHARCO de 12 m a 80 y 130 km/h, volante quieto: 6 mm solo a la derecha, y a los dos lados'); for (const version of VERSIONES) for (const kmh of [80, 130]) for (const dos of [0, 1]) {
    const t = Track.linea([[2000, 0]], { width: 40, ds: 1, water: .0004 }), base = t.surface.bind(t); t.surface = (s, d, o) => { const r = base(s, d, o); if (s > 200 && s < 212 && (dos || d > 0)) r.water = .006; return r; }; const c = coche(version, t), k = newControls(), pie = { gas: 0, brake: 0 }, v = kmh / 3.6; c.events = []; c.place(130, 0, 0, v); let guiño = 0, frena = 0; const m = mide(c, k, pie, v, 3.2, () => { guiño = Math.max(guiño, Math.abs(c.rot[2])); frena = Math.min(frena, c.acc[1]); });
    prueba(sano(c) && Math.abs(c.yaw) < .12, `charco ${version} a ${kmh}`); console.log(`  ${version.padEnd(12)}${f(kmh, 0, 4)} km/h ${dos ? 'los dos lados' : 'un lado      '}: tira ${f(guiño * 57.3, 1, 4)}°/s · acaba girado ${f(c.yaw * 57.3, 1, 4)}° y a ${f(c.d, 2, 5)} m · frena ${f(-frena / 9.81, 2, 4)} g · salpica ${c.events.filter(e => e.type === 'splash').length}`); }
  console.log('\nPASO DE CEBRA mojado: frenada a fondo desde 50 con franjas de pintura de 0,5 m cada metro, contra asfalto igual de mojado'); for (const version of VERSIONES) { const r = []; for (const raya of [0, 1]) { const t = Track.linea([[600, 0]], { width: 40, ds: 1, water: .0005 }), base = t.surface.bind(t); t.surface = (s, d, o) => { const q = base(s, d, o); if (raya && s % 1 < .5) q.kind = 1; return q; }; const c = coche(version, t), k = newControls(); c.place(50, 0, 0, 50 / 3.6); k.brake = 1; while (c.speed > .05) c.step(k); r.push(c.pos[1] - 50); } prueba(r[1] > r[0], `pintura ${version}`); console.log(`  ${version.padEnd(12)}${f(r[0], 1, 5)} m y con franjas ${f(r[1], 1, 5)} m`); }
  console.log('\nCOMODIDAD en ciudad: baches suaves de 1 cm cada 3 a 9 m a 50 km/h, y bajar un bordillo a 15 km/h'); for (const version of VERSIONES) { const t = Track.linea([[2000, 0]], { width: 40, ds: 1 }), base = t.height.bind(t); t.height = (s, d) => base(s, d) + .005 * Math.sin(s * 2 * Math.PI / 3.1 + d) + .005 * Math.sin(s * 2 * Math.PI / 8.7 - d * .7); const c = coche(version, t), k = newControls(), pie = { gas: 0, brake: 0 }; c.place(50, 0, 0, 50 / 3.6); mide(c, k, pie, 50 / 3.6, 1); const m = mide(c, k, pie, 50 / 3.6, 5);
    const u = Track.linea([[900, 0]], { width: 40, ds: 1 }), e = coche(version, u), k2 = newControls(); e.place(100, 21.9, -Math.PI / 2, 15 / 3.6); let quieto = 0; const h = []; for (let q = 0; q < 3 * HZ; q++) { mantiene(e, k2, pie, 15 / 3.6); e.step(k2); h.push(Math.abs(e.rot[0])); if (h.at(-1) > .05) quieto = q; } prueba(m.z < 1.2 && quieto / HZ < 2.2, `comodidad ${version}`); console.log(`  ${version.padEnd(12)}vertical ${f(m.z / 9.81, 3, 5)} g de media, ${f(m.pico / 9.81, 2, 4)} de pico · bajando un bordillo acaba de bajar a los 1,1 s y deja de cabecear a los ${f(quieto / HZ, 2, 4)} s`); }
}

export function rueda(version, ritmo, agua, minutos, ajustes = {}) {
  const t = manzana(agua), c = coche(version, t, { accel: 'insana', ...ajustes }), t0 = Date.now(), L = new Plan(t, ritmo, Infinity, c), plan = Date.now() - t0, ai = new Ai(c, L), ev = []; c.events = ev; c.place(20, L.offset(20), 0, 0); ai.reset(); let n = 0, max = 0, lado = 0, fuera = 0, err = 0, donde = 0, atras = 0, v2 = c.s, vuelta = [], t1 = 0, laps = 0; const N = minutos * 60 * HZ, r0 = Date.now();
  for (let i = 0; i < N; i++) { c.step(ai.step()); if (c.body.walls.touching) n++; max = Math.max(max, c.speed); lado = Math.max(lado, Math.abs(c.acc[0])); { const e = Math.abs(c.d - L.offset(c.s)); if (e > err) { err = e; donde = c.s; } } for (let w = 0; w < 4; w++) if (Math.abs(c.wd[w]) > 5) { fuera++; break; } if (c.s < v2 - .5) atras++; v2 = Math.max(v2, c.s); const q = Math.floor((c.s - 20) / t.length); if (q > laps) { laps = q; vuelta.push(i * DT - t1); t1 = i * DT; } if (!sano(c)) break; if (ev.length > 5000) ev.length = 0; }
  return { c, L, plan, toca: n, max, lado, fuera: fuera * DT, err, donde: t.lap(donde), atras, laps, vuelta, real: (Date.now() - r0) / 1000, seg: minutos * 60 };
}
function vueltas() {
  console.log(`\nCONDUCTOR AUTOMÁTICO en la manzana de 811 m con seis curvas de 16 m de radio (${min} minutos la primera, 3 las demás)`); let q = 0;
  for (const [ritmo, nombre] of [[PACE, 'carrera'], [PASEO, 'paseo']]) for (const version of VERSIONES) for (const agua of [0, .0008]) {
    const r = rueda(version, ritmo, agua, q++ ? Math.min(3, min) : min), v = r.vuelta.slice(1), m = v.reduce((a, b) => a + b, 0) / v.length; const ok = sano(r.c) && r.toca === 0 && r.laps > 0 && !r.atras; prueba(ok, `${version} ${nombre} ${agua ? 'mojado' : 'seco'}: toca ${r.toca} pasos, ${r.laps} vueltas`);
    console.log(`  ${nombre.padEnd(8)}${version.padEnd(12)}${agua ? 'mojado' : 'seco  '} ${f(r.laps, 0, 3)} vueltas de ${f(m, 2, 6)} s (±${f(Math.max(...v) - Math.min(...v), 2, 4)}) · punta ${f(r.max * 3.6, 0, 3)} km/h · lado ${f(r.lado / 9.81, 2, 4)} g · se aparta ${f(r.err, 2, 4)} m de su línea (en s ${f(r.donde, 0, 3)}) · rueda en la acera ${f(r.fuera, 1, 4)} s · muros ${r.toca} · batería ${f(r.c.drive.soc * 100, 1, 4)} % · plan ${r.plan} ms · ${f(r.seg / r.real, 0, 4)} veces el tiempo real`);
  }
}
function igual() {
  console.log('\nDOS VECES LO MISMO'); const huella = () => { const r = rueda('performance', PACE, .0004, 1.5, { track: .6 }), c = r.c, b = Buffer.from(new Float64Array([...c.pos, ...c.vel, ...c.rot, ...c.q, ...c.spinV, ...c.heave, c.drive.soc, c.s, c.d]).buffer); return b.toString('hex'); }, a = huella(), b = huella(); prueba(a === b, 'dos conducciones iguales no dan lo mismo'); console.log(`  90 s de conducción, ${a === b ? 'iguales hasta el último bit' : 'DISTINTAS'}`);
}

if (process.argv[1]?.endsWith('fisica.aguante.ts')) { if (toca('golpes')) golpes(); if (toca('uniones')) uniones(); if (toca('aparcado')) aparcado(); if (toca('azar')) azar(); if (toca('bordillos')) bordillos(); if (toca('suelos')) suelos(); if (toca('igual')) igual(); if (toca('vueltas')) vueltas(); console.log(`\n${bien} bien, ${mal} mal`); process.exitCode = mal ? 1 : 0; }
