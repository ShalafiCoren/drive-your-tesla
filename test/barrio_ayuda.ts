/** «Ayuda para no salirse», medida sin tarjeta: tres niños conducen por el barrio, sin ayuda y con ella.
 *
 *    node test/barrio_ayuda.ts [acelera] [tarde] [zigzag] [esquinas] [con] [minutos=5] [base=real] [guarda=fichero.json] [semilla=1]
 *
 *  acelera  solo pisa el acelerador
 *  tarde    quiere ir por las calles, pero ve la curva medio segundo tarde y gira de más, con teclas
 *  zigzag   acelerador a fondo y teclas a un lado y a otro, sin mirar
 *  `con`: solo con ayuda. Se cuenta: metros con alguna rueda fuera de la calzada, golpes, y cuántas veces hay que pulsar R (4 s parado o 6 s fuera). Con niños de verdad no se ha probado: esto son niños de mentira. */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import fs from 'node:fs';
import { abre } from './barrio_suelo.ts';
import { Game } from '../src/game/partida.ts';
import { Piloto, RITMO } from '../src/barrio/piloto.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { f } from './fisica.lib.ts';

const pide = process.argv.slice(2), dato = (k, d) => pide.find(p => p.startsWith(k + '='))?.slice(k.length + 1) ?? d, H = 1 / 60, minutos = +dato('minutos', 5), semilla = +dato('semilla', 1), guarda = dato('guarda', '');
const S = await abre(), azar = s => () => { let t = s = s + 0x6D2B79F5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const orilla = (x, y, h) => Math.max(...[[-.8, 1.45], [.8, 1.45], [-.8, -1.43], [.8, -1.43]].map(([a, b]) => S.borde(x + a * Math.cos(h) + b * Math.sin(h), y - a * Math.sin(h) + b * Math.cos(h))));

export const NINOS = {
  acelera: () => ({ mandos: () => [0, 1] }),
  tarde: J => {
    const p = new Piloto(J.body, S, semilla + 6, { ...RITMO, tope: 11.5, cruce: 9, lado: 3.4, frena: 2.5 }), cola = []; let tecla = 0;
    return { reset: () => p.reset(), mandos: () => { if (p.perdido || Math.abs(p.lado) > 4) p.reset(); if (!p.perdido) p.mira(); cola.push([p.meta, p.v[Math.min(p.i + 6, p.v.length - 1)] ?? 5]); const [a, v] = cola.length > 27 ? cola.shift() : cola[0]; if (!tecla) { if (Math.abs(a) > .07) tecla = Math.sign(a); } else if (a * tecla < .005) tecla = 0; return [tecla, J.car.speed < v + 1.5 ? 1 : 0]; } };
  },
  zigzag: () => { const r = azar(semilla * 77); let t = 0, k = 0, lado = 1; return { mandos: () => { if ((t -= H) <= 0) { if (k) { k = 0; t = r() * .6; } else { k = lado = r() < .8 ? -lado : lado; t = .2 + r() * .7; } } return [k, 1]; } }; },
};

export async function corre(quien, carril, minutos, cada = null) {
  const J = new Game(S, { ...DEFAULT_SETTINGS, tope: 50, golpes: 'flojos', carril }); J.counts = false; const n = NINOS[quien](J); J.input.poll = () => { const [x, g] = n.mandos(), k = J.input.drive; k.steer = x; k.throttle = g; k.brake = 0; J.input.analogSteer = J.input.analogPedals = J.input.wheel = false; }; J.start(0);
  const o = { m: 0, fuera: 0, golpes: 0, fuertes: 0, erres: 0, primera: null, sitios: [], T: [] }; let parado = 0, perdido = 0, ultimo = -9, v = 0; await S.prepara(J.car.x, J.car.y);
  for (let i = 0; i < minutos * 60 / H; i++) {
    J.update(H); const c = J.car, t = i * H, d = Math.abs(c.speed) * H, b = orilla(c.x, c.y, c.heading ?? c.yaw); o.m += d; v += c.speed;
    if (b > .02) { o.fuera += d; o.primera ??= o.m; const u = o.sitios.at(-1); if (u && t - u.t < 2) { u.m += d; u.t = t; u.b = Math.max(u.b, b); } else o.sitios.push({ t, x: c.x, y: c.y, m: d, b, calle: S.calle?.tramo.nombre }); }
    for (const e of J.events) if (e.type === 'hit' && t - ultimo > 1) { ultimo = t; o.golpes++; o.primera ??= o.m; if (e.strength > .15) o.fuertes++; o.sitios.push({ t, x: c.x, y: c.y, m: 0, b, golpe: +e.strength.toFixed(2), que: e.solid >= S.solids.length ? S.walls[e.solid - S.solids.length]?.kind : S.solids[e.solid]?.type ?? 'suelo', v: c.speed, calle: S.calle?.tramo.nombre }); }
    parado = Math.abs(c.speed) < .3 ? parado + H : 0; perdido = b > .3 ? perdido + H : 0; if (parado > 4 || perdido > 6) { o.sitios.push({ t, x: c.x, y: c.y, m: 0, b, erre: parado > 4 ? 'parado' : 'fuera', calle: S.calle?.tramo.nombre }); o.erres++; parado = perdido = 0; J.reset(); n.reset?.(); }
    if (i % 6 === 0) o.T.push([+c.x.toFixed(2), +c.y.toFixed(2), +c.speed.toFixed(2), +b.toFixed(2)]); cada?.(J, t, b); if (i % 30 === 0) await S.prepara(c.x, c.y);
  } o.media = v / (minutos * 60 / H) * 3.6; return o;
}

/** Un niño que quiere entrar en una bocacalle: llega recto a `kmh`, gira la tecla a `antes` metros del cruce y la suelta cuando ya mira hacia la calle nueva. Y otro que en el mismo cruce no toca nada. */
export async function esquinas(carril, kmh, antes, cuantas = 60, solo = null, cada = null) {
  const J = new Game(S, { ...DEFAULT_SETTINGS, tope: Math.max(kmh, 30), golpes: 'flojos', carril }); J.counts = false; let tecla = 0, gas = 1; J.input.poll = () => { const k = J.input.drive; k.steer = tecla; k.throttle = gas; k.brake = 0; J.input.analogSteer = J.input.analogPedals = J.input.wheel = false; }; J.start(0);
  const M = new Piloto(J.body, S).mapa, r = azar(5), gira = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI, C = []; const o = { n: 0, entra: 0, fuera: 0, golpe: 0, recto: 0, rectos: 0, rectoFuera: 0, malas: [] };
  for (let e = 0; e < 2 * M.T.length; e++) { const t = M.T[e >> 1]; if (!M.vale[e] || M.lejos[e] || t.largo < 50) continue; const s = M.salidas(e).filter(q => M.vale[q] && !M.lejos[q] && M.T[q >> 1].largo > 30), h = M.rumbo(e, true), d = s.map(q => gira(M.rumbo(q, false) - h)), i = d.findIndex(a => Math.abs(a) > 1.1 && Math.abs(a) < 2), j = d.findIndex(a => Math.abs(a) < .25); if (i >= 0 && j >= 0) C.push([e, s[i], d[i], s[j]]); }
  for (let i = C.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [C[i], C[j]] = [C[j], C[i]]; }
  for (const [e, q, giro, recta] of C.slice(0, cuantas)) for (const quiere of [true, false]) {
    const t = M.T[e >> 1], p = S.enTramo(t, e & 1 ? 38 : t.largo - 38), h = p.rumbo + (e & 1 ? Math.PI : 0), z = S.alaCalle(p.x, p.y, h), n = S.red.nodos[e & 1 ? t.a : t.b], hq = M.rumbo(q, false); if (solo && !(Math.hypot(n[0] - solo[0], n[1] - solo[1]) < 3 && Math.abs(giro - solo[2]) < .15 && quiere)) continue; if (Math.hypot(z.x - p.x, z.y - p.y) > 9 || Math.cos(z.rumbo - h) < .8) continue; await S.prepara(z.x, z.y); J.put(z.y, z.x, kmh / 3.6, z.rumbo); tecla = 0; gas = 1; let d_ = 0, fase = 0, fuera = 0, golpe = false, tras = 0;
    for (let k = 0; k < 60 * 14 && tras < 3; k++) { J.update(H); cada?.(J, k * H, d_, fase); const c = J.car, y = c.heading ?? c.yaw, d = Math.hypot(n[0] - c.x, n[1] - c.y); if (orilla(c.x, c.y, y) > .02) fuera += c.speed * H; if (J.events.some(v => v.type === 'hit')) golpe = true;
      d_ = d; if (fase === 0 && d < antes) { fase = 1; if (quiere) tecla = Math.sign(giro); } if (fase === 1 && (!quiere || Math.abs(gira(hq - y)) < .4 || k > 60 * 9)) { fase = 2; tecla = 0; } if (fase === 2) tras += H; }
    const c = J.car, b = quiere ? q : recta, tb = M.T[b >> 1], w = S.calleEn(c.x, c.y, 20), ok = w && (w.tramo === tb || w.tramo.nombre === tb.nombre && tb.nombre) && Math.cos((c.heading ?? c.yaw) - (w.rumbo + (Math.cos(M.rumbo(b, false) - w.rumbo) < 0 ? Math.PI : 0))) > .85;
    if (quiere) { o.n++; if (ok) o.entra++; else o.malas.push([Math.round(n[0]), Math.round(n[1]), +giro.toFixed(1), Math.round(c.x), Math.round(c.y)]); o.fuera += fuera > .3 ? 1 : 0; o.golpe += golpe ? 1 : 0; } else { o.rectos++; o.recto += ok ? 1 : 0; o.rectoFuera += fuera > .3 ? 1 : 0; }
  } return o;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('barrio_ayuda.ts')) {
  const quienes = Object.keys(NINOS).filter(q => !pide.some(p => p in NINOS || p === 'esquinas') || pide.includes(q)), todo = {};
  console.log(`${minutos} minutos por niño, a 50 km/h como mucho`);
  for (const q of quienes) for (const con of pide.includes('con') ? [true] : [false, true]) {
    const t0 = performance.now(), o = await corre(q, con, minutos), km = o.m / 1000; todo[q + (con ? ' con' : ' sin')] = o;
    console.log(`  ${q.padEnd(8)} ${con ? 'con ayuda' : 'sin ayuda'}  ${f(km, 2, 5)} km a ${f(o.media, 0, 2)} km/h   fuera ${f(o.fuera, 0, 5)} m = ${f(o.fuera / km, 1, 6)} m/km   salidas ${f(o.sitios.filter(q => q.m > 0).length / km, 1, 5)} por km   golpes ${f(o.golpes / km, 2, 5)} por km (${o.fuertes} fuertes)   R ${f(o.erres / km, 2, 5)} por km   lo primero, a los ${o.primera === null ? '-' : f(o.primera, 0, 0) + ' m'}   ${f(performance.now() - t0, 0, 0)} ms`);
  }
  if (pide.includes('esquinas')) for (const [kmh, antes] of [[20, 8], [30, 10], [40, 13]]) for (const con of [false, true]) { const o = await esquinas(con, kmh, antes); console.log(`  a ${kmh} km/h, girando a ${antes} m del cruce, ${con ? 'con ayuda' : 'sin ayuda'}: entra en la bocacalle ${o.entra} de ${o.n}, sale de la calzada en ${o.fuera}, golpes en ${o.golpe}; sin girar sigue recto ${o.recto} de ${o.rectos}, sale en ${o.rectoFuera}`); if (con) console.log('     no entró:', JSON.stringify(o.malas.slice(0, 12))); }
  if (guarda) fs.writeFileSync(guarda, JSON.stringify(todo));
}
