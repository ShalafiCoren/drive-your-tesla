/** Los coches que circulan por la avenida, probados sin ventana.
 *
 *    node test/barrio_trafico.ts [solos] [parado] [lento] [cruza] [choca] [cinta] [base=real] [semilla=1]
 *
 *  solos   diez minutos ellos solos: no se tocan, no se saltan un rojo, caben en la calzada y van a lo que deben
 *  parado  el coche del niño quieto en su carril: llegan, se paran detrás sin tocarlo, y siguen cuando se quita
 *  lento   el niño va por la avenida a 20 km/h: lo siguen sin tocarlo
 *  cruza   el niño cruza la avenida cien veces a distintas velocidades: cuántas veces le dan
 *  choca   el niño les da de lado y por detrás: qué pasa, y si vuelven a su carril
 *  cinta   la repetición enseña lo mismo que pasó
 *  robot   el que se pasea solo, entre ellos: no los toca
 *  ayuda   un niño que solo acelera, con la ayuda para no salirse, entre ellos */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import { abre, coche } from './barrio_suelo.ts';
import { fase, TRAFICO } from '../src/barrio/trafico.ts';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { f } from './fisica.lib.ts';

const pide = process.argv.slice(2), dato = (k, d) => pide.find(p => p.startsWith(k + '='))?.slice(k.length + 1) ?? d, toca = q => !pide.some(p => !p.includes('=')) || pide.includes(q), semilla = +dato('semilla', 1);
const azar = s => () => { let t = s = s + 0x6D2B79F5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }, gira = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI, r = azar(semilla), DT = 1 / 60, { sin, cos, hypot, atan2, abs, min, max } = Math;
let bien = 0, mal = 0; const prueba = (ok, que) => { if (ok) bien++; else mal++; console.log(`  ${ok ? 'bien ' : 'FALLA'}  ${que}`); };
const S = await abre(), T = S.trafico, via = T.via, L = T.largo; if (!T) { console.log('no hay suelo/trafico.json'); process.exit(1); }
const car = coche(S), quieto = { ...car.control }, pon = (x, y, h, v = 0) => { car.place(y, x, h, v); }, lejos = () => pon(187, -700, 0), en = s => { const i = Math.floor(s / via.metro) % via.x.length, j = (i + 3) % via.x.length; return { x: via.x[i], y: via.y[i], h: atan2(via.x[j] - via.x[i], via.y[j] - via.y[i]), z: via.z[i] }; };
/** Metros entre las chapas de dos coches vistos desde arriba (0 = se tocan): esquinas de uno contra lados del otro. */
const caja = (x, y, h, a, b, m) => [[m, -b], [m, a], [-m, a], [-m, -b]].map(([l, u]) => [x + cos(h) * l + sin(h) * u, y - sin(h) * l + cos(h) * u]), hueco = (A, B) => { let d = 1e9; const dentro = (p, Q) => Q.every((q, i) => { const e = Q[(i + 1) % 4]; return (e[0] - q[0]) * (p[1] - q[1]) - (e[1] - q[1]) * (p[0] - q[0]) >= 0; }); for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) { if (dentro(p, Q)) return 0; for (let i = 0; i < 4; i++) { const q = Q[i], e = Q[(i + 1) % 4], ex = e[0] - q[0], ey = e[1] - q[1], t = min(1, max(0, ((p[0] - q[0]) * ex + (p[1] - q[1]) * ey) / (ex * ex + ey * ey))); d = min(d, hypot(q[0] + ex * t - p[0], q[1] + ey * t - p[1])); } } return d; };
const vivo = c => caja(c.x, c.y, c.h, c.morro, c.cola, c.medio), nino = () => caja(car.pos[0], car.pos[1], car.yaw, car.p.nose - car.p.cgY, car.p.cgY - car.p.tail, car.p.halfW), km = v => f(v * 3.6, 0, 0);
console.log(`${T.coches.length} coches en un circuito de ${f(L, 0, 0)} m; semáforos: ${via.paradas.length}`);
let mundo = 0; const pasa = (dt = DT) => { mundo += dt; T.sigue(car, dt, mundo); };

if (toca('solos')) {
  console.log('Diez minutos solos'); lejos(); let choca = 0, junta = 1e9, rojo = 0, fuera = 0, vm = 0, n = 0, va = 0, am = 0, para = 0; const antes = T.coches.map(c => c.s), t0 = performance.now();
  for (let k = 0; k < 36000; k++) {
    pasa(); if (k % 6) { T.coches.forEach((c, i) => { for (const [q, g] of via.paradas) { const a = antes[i] + c.morro, b = c.s + c.morro, s = q * via.metro; if (a < s && b >= s && b - a < 5 && fase(g, T.hora) === 2 && c.v > .5) rojo++; } antes[i] = c.s; }); continue; }
    T.coches.forEach((c, i) => { antes[i] = c.s; vm = max(vm, c.v); va += c.v; n++; am = min(am, c.a); if (c.v < .1) para++; for (let j = i + 1; j < T.coches.length; j++) { const o = T.coches[j]; if (hypot(o.x - c.x, o.y - c.y) < 12) { const d = hueco(vivo(c), vivo(o)); junta = min(junta, d); if (!d) choca++; } } });
  }
  const ms = (performance.now() - t0) / 36000; let roza = 0, donde = ''; const mia = T.coches[0].muros[0].index; await S.prepara(0, -140); for (let s = 0; s < L; s += 2) { const p = en(s); await S.prepara(p.x, p.y, 1); for (const m of [-.95, .95]) if (S.borde(p.x + cos(p.h) * m, p.y - sin(p.h) * m) > 0) fuera++;
    for (const w of S.wallsNear(p.x, p.y, 1.1)) if (w.index < mia) { roza++; donde = `${w.kind} en (${f(p.x, 0, 0)}, ${f(p.y, 0, 0)})`; } for (const o of S.solidsNear(p.x, p.y, 1.1)) { roza++; donde = `${o.kind} en (${f(p.x, 0, 0)}, ${f(p.y, 0, 0)})`; } }
  prueba(!choca, `no se tocan; lo más cerca que pasan dos: ${f(junta, 1, 0)} m`); prueba(!rojo, `rojos saltados: ${rojo}`); prueba(!fuera, `sitios con una rueda fuera de la calzada: ${fuera}`); prueba(!roza, `sitios donde rozan algo quieto: ${roza} ${donde}`); prueba(vm < 41 / 3.6 && va / n > 5, `van a ${km(va / n)} km/h de media y ${km(vm)} como mucho; parados, el ${f(100 * para / n, 0, 0)} % del rato; la frenada más fuerte, ${f(-am, 1, 0)} m/s²`); console.log(`         cuesta ${f(ms * 1000, 0, 0)} µs por imagen`);
}
if (toca('parado')) {
  console.log('El niño, quieto en su carril'); for (const s of [300, 900, 1500, 2100]) { const p = en(s); T.coches.forEach((c, i) => { c.s = (s - 60 - 90 * i + 2 * L) % L; c.v = 11; c.ox = c.oy = c.oh = 0; c.susto = -1; }); pon(p.x, p.y, p.h); let d = 1e9; for (let k = 0; k < 60 * 25; k++) { pasa(); if (k % 5 === 0) for (const c of T.coches) d = min(d, hueco(vivo(c), nino())); } const P = T.coches[0].v; lejos(); for (let k = 0; k < 600; k++) pasa(); prueba(d > .5 && P < .1 && (T.coches[0].v > 4 || fase(0, T.hora)), `a los ${s} m: el primero se para a ${f(d, 1, 0)} m, y al quitarse el niño sigue a ${km(T.coches[0].v)} km/h`); }
}
if (toca('lento')) {
  console.log('El niño, por delante y despacio'); for (const v of [6, 20, 32]) { let s = 1200, d = 1e9; T.coches.forEach((c, i) => { c.s = (s - 40 - 70 * i + 2 * L) % L; c.v = 11; c.ox = c.oy = c.oh = 0; c.susto = -1; }); for (let k = 0; k < 60 * 60; k++) { s = (s + v / 3.6 * DT) % L; const p = en(s); pon(p.x, p.y, p.h, v / 3.6); car.rot[2] = -gira(en(s + 1.5).h - en(s - 1.5 + L).h) / 3 * v / 3.6; pasa(); if (k % 5 === 0) for (const c of T.coches) d = min(d, hueco(vivo(c), nino())); } prueba(d > .8, `a ${v} km/h: el de detrás no se acerca a menos de ${f(d, 1, 0)} m`); }
  // y los que vienen de frente no se asustan
  let sustos = 0, cruces = 0; { let s = 200; const P = via.x.length, junto = new Set(); T.coches.forEach((c, i) => { c.s = (s + 60 + (i + .5) * (L - 120) / T.coches.length) % L; c.v = 10; }); for (let k = 0; k < 60 * 240; k++) { const v = min(11, via.v[Math.floor(s / via.metro) % P]); s = (s + v * DT) % L; const p = en(s); pon(p.x, p.y, p.h, v); car.rot[2] = -gira(en(s + 1.5).h - en(s - 1.5 + L).h) / 3 * v; pasa(); for (const c of T.coches) { if (abs(gira(c.h - p.h)) < 2 || hypot(c.x - p.x, c.y - p.y) > 45) { junto.delete(c); continue; } if (!junto.has(c)) { junto.add(c); cruces++; } if (c.a < -3 && !junto.has(c.g)) { junto.add(c.g); sustos++; } } } } prueba(sustos <= 1, `se cruza ${cruces} veces con uno de frente, y frenan fuerte ${sustos}`); lejos();
}
if (toca('cruza')) {
  console.log('El niño cruza la avenida por delante'); for (const v of [10, 20, 30]) { let da = 0, el = 0; for (let q = 0; q < 100; q++) { const s = r() * L, p = en(s), c = T.coches[0], h = p.h + (r() < .5 ? 1 : -1) * Math.PI / 2, u = v / 3.6; T.coches.forEach((o, i) => { o.s = (s - 25 - r() * 60 - (i ? 200 * i : 0) + 2 * L) % L; o.v = 10; o.susto = -1; o.ox = o.oy = o.oh = 0; }); let toca = false; for (let k = 0; k < 60 * 14 && !toca; k++) { const e = -22 + u * k * DT; if (e > 14) break; pon(p.x + sin(h) * e, p.y + cos(h) * e, h, u); pasa(); if (k % 3 === 0) { const d = hueco(vivo(c), nino()); if (!d) { toca = true; if (hueco(caja(c.x + sin(c.h) * c.morro, c.y + cos(c.h) * c.morro, c.h, .3, .3, c.medio), nino()) > 0) el++; } } } if (toca) da++; } prueba(da - el <= 4, `a ${v} km/h, sin mirar: le dan ${da - el} de 100 veces, y ${el} es él quien da a uno de lado`); } lejos();
}
if (toca('choca')) {
  console.log('El niño les da'); for (const [que, lado, v] of [['por detrás a 50', 0, 50], ['de lado a 30', 1, 30], ['de frente a 40', 2, 40]]) {
    const c = T.coches[0], s = 700; T.coches.forEach((o, i) => { o.s = (s - 300 * i + 2 * L) % L; o.v = 11; o.susto = -1; o.ox = o.oy = o.oh = 0; }); const p = en(s + (lado === 1 ? 11 : lado === 2 ? 24 : -9)); await S.prepara(p.x, p.y); const h = p.h + (lado === 1 ? -Math.PI / 2 : lado === 2 ? Math.PI : 0), u = v / 3.6; pon(p.x - (lado === 1 ? sin(h) * 9 : 0), p.y - (lado === 1 ? cos(h) * 9 : 0), h, u); T.sigue(car, 0, mundo); let toque = -1, quita = 0, v0 = 0, peor = 0, metido = 1e9, a = { ...quieto, throttle: 0, brake: 0, steer: 0 };
    for (let k = 0; k < 60 * 40; k++) { if (toque < 0 && k < 240) { car.vel[0] = sin(car.yaw) * u; car.vel[1] = cos(car.yaw) * u; } const antes = hypot(car.vel[0], car.vel[1]); for (let i = 0; i < 8; i++) car.step(a); const ahora = hypot(car.vel[0], car.vel[1]); quita = max(quita, antes - ahora); mundo += DT; const g = c.g.moved; T.sigue(car, DT, mundo); if (g && toque < 0) { toque = k * DT; v0 = antes; } if (toque >= 0) { a.brake = 1; peor = max(peor, hypot(c.ox, c.oy)); } if (k * DT > toque + 6 && toque >= 0 && k * DT < toque + 6.1) lejos(); }
    prueba(toque >= 0 && c.susto < 0 && hypot(c.ox, c.oy) < .3 && c.v > 3, `${que} km/h: ${toque < 0 ? 'no llega a darle' : `se tocan a los ${f(toque, 1, 0)} s, el niño pierde ${km(quita)} de ${km(v0)} km/h de golpe, el otro se aparta ${f(peor, 1, 0)} m`} y al final va a ${km(c.v)} km/h por su carril`);
  } lejos();
}
if (toca('cinta')) {
  console.log('La repetición'); lejos(); mundo = 0; for (let k = 0; k < 60 * 5; k++) pasa(); const A = []; for (let k = 0; k < 60 * 60; k++) { pasa(); if (k % 30 === 0) A.push([mundo, ...T.coches.flatMap(c => [c.x, c.y])]); } const vivo0 = T.coches.map(c => c.s), hora = T.hora; let peor = 0; for (const [t, ...q] of A) { T.sigue(car, DT, t, true); T.coches.forEach((c, i) => { peor = max(peor, hypot(c.x - q[2 * i], c.y - q[2 * i + 1])); }); } prueba(peor < .5, `lo que más se separa de lo que pasó: ${f(peor, 2, 0)} m`); T.sigue(car, 0, mundo); prueba(T.coches.every((c, i) => abs(c.s - vivo0[i]) < 1e-6) && T.hora === hora, 'al salir de la repetición, cada uno está donde estaba');
}
/** Los pone en fila detrás y delante de un punto del circuito, andando. */
const entre = s => T.coches.forEach((c, i) => { c.s = (s + [28, -24, 75, -60, 420, -300][i % 6] + 2 * L) % L; c.v = 9; c.susto = -1; c.ox = c.oy = c.oh = 0; }), suyos = T.coches[0].muros[0].index;
if (toca('robot')) {
  let toques = 0, m = 0, n = 0, para = 0; const donde = []; for (let q = 0; q < 14; q++) {
    const s = (q + .5) * L / 14, p = en(s); await S.prepara(p.x, p.y); pon(p.x, p.y, p.h, 8); entre(s); const z = S.piloto(car); car.events = []; let ult = -9; for (let i = 0; i < 480 * 75; i++) { car.step(z.step()); if (i % 8 === 0) pasa(8 / 480); for (const e of car.events) if (e.type === 'hit' && e.solid - S.solids.length >= suyos && i / 480 > ult + 2) { ult = i / 480; toques++; donde.push(`a los ${f(i / 480, 0, 0)} s del ${q} en (${f(car.pos[0], 0, 0)}, ${f(car.pos[1], 0, 0)}) a ${km(car.speed)} km/h`); } car.events.length = 0; m += car.speed / 480; if (car.speed < .3) para += 1 / 480; n += 1 / 480; if (z.perdido) z.reset(); if (i % 480 === 0) await S.prepara(car.pos[0], car.pos[1]); }
  } prueba(!toques, `el que se pasea solo: ${f(m / 1000, 1, 0)} km entre ellos, parado ${f(para, 0, 0)} de ${f(n, 0, 0)} s, los toca ${toques} veces ${donde.slice(0, 4).join('; ')}`);
}
if (toca('ayuda')) {
  for (const tope of [30, 50]) { const J = new Game(S, { ...DEFAULT_SETTINGS, tope, golpes: 'flojos', carril: true }); J.counts = false; J.input.poll = () => { const k = J.input.drive; k.steer = 0; k.throttle = 1; k.brake = 0; J.input.analogSteer = J.input.analogPedals = J.input.wheel = false; }; J.start(0); let toques = 0, m = 0; const donde = [];
    for (let q = 0; q < 14; q++) { const s = (q + .5) * L / 14, p = en(s); await S.prepara(p.x, p.y); J.put(p.y, p.x, 8, p.h); J.update(DT); entre(s); let ult = -9, fuera = 0; for (let i = 0; i < 60 * 60; i++) { J.update(DT); for (const e of J.events) if (e.type === 'hit' && e.solid - S.solids.length >= suyos && i / 60 > ult + 2) { ult = i / 60; toques++; donde.push(`a los ${f(i / 60, 0, 0)} s del ${q} en (${f(J.car.x, 0, 0)}, ${f(J.car.y, 0, 0)}) a ${km(J.car.speed)} km/h`); } m += J.car.speed / 60; if (i % 60 === 0) await S.prepara(J.car.x, J.car.y); } }
    prueba(toques <= 3, `con la ayuda, solo acelerando, hasta ${tope} km/h: ${f(m / 1000, 1, 0)} km, los toca ${toques} veces ${donde.slice(0, 5).join('; ')}`); }
}
console.log(`${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);
