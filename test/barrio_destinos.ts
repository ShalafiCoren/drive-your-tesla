/** Ir a un sitio, probado sin ventana.
 *
 *    node test/barrio_destinos.ts [campo] [robot] [nino] [puntos=10] [semilla=1] [base=real] [guarda=fichero.json]
 *
 *  campo   las cuentas: desde cualquier calle, siguiendo por donde dice, se llega, sin contramanos, y con los metros que promete
 *  robot   el piloto va solo a cada sitio desde `puntos` sitios al azar
 *  nino    un niño que no sabe el camino: solo mira la flecha, con la ayuda para no salirse puesta. A veces no le hace caso
 *  Sin suelo/lugares.json, tres sitios inventados. */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import fs from 'node:fs';
import { abre, coche } from './barrio_suelo.ts';
import { Campo, Destinos, DESTINOS, Taxi, Vias } from '../src/barrio/destinos.ts';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { HZ } from '../src/physics/params.ts';
import { f } from './fisica.lib.ts';

const pide = process.argv.slice(2), dato = (k, d) => pide.find(p => p.startsWith(k + '='))?.slice(k.length + 1) ?? d, toca = q => !pide.some(p => !p.includes('=')) || pide.includes(q), puntos = +dato('puntos', 10), semilla = +dato('semilla', 1), solo = dato('sitio', ''), todo = {};
const azar = s => () => { let t = s = s + 0x6D2B79F5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }, gira = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const S = await abre(); let bien = 0, mal = 0; const prueba = (ok, que) => { if (ok) bien++; else mal++; console.log(`  ${ok ? 'bien ' : 'FALLA'}  ${que}`); return ok; };
const T = S.red.tramos, corriente = t => !t.mal && t.nombre && t.largo > 40 && !S.fuera(...t.linea[0]) && !S.fuera(...t.linea.at(-1)) && !/foot|path|track|motorway|trunk|service/.test(t.tipo);
if (!S.destinos) { const r = azar(4), C = T.filter(corriente), L = [0, 1, 2].map(i => { const t = C[Math.floor(r() * C.length)], p = S.enTramo(t, t.largo / 2); return { id: String(i), nombre: ['Sitio uno', 'Sitio dos', 'Carga inventada'][i], tipo: ['tienda', 'colegio', 'supercargador'][i], calle: t.nombre, x: p.x + 4 * Math.cos(p.rumbo), y: p.y - 4 * Math.sin(p.rumbo), rumbo: p.rumbo }; }); S.destinos = new Destinos(S, L); console.log('  sin lugares.json: tres sitios inventados'); }
const D = S.destinos, L = D.lista.filter(l => !solo || l.nombre.includes(solo)); console.log(`${D.lista.length} sitios: ${D.lista.map(l => l.nombre).join(', ')}`);
/** Puntos de salida al azar, en la calzada y en su carril. */
const azarosos = (n, s) => { const r = azar(s), C = T.filter(t => corriente(t)), O = []; while (O.length < n) { const t = C[Math.floor(r() * C.length)], p = S.enTramo(t, r() * t.largo), h = p.rumbo + (t.sentido || r() < .5 ? 0 : Math.PI); O.push({ x: p.x, y: p.y, h, calle: t.nombre }); } return O; };

if (toca('campo')) {
  console.log('Las cuentas'); const t0 = performance.now(), V = Vias.deNinos(S), t1 = performance.now(), R = Vias.deRobot(S), t2 = performance.now(); console.log(`  ${T.length} tramos; ${V.peso.filter(q => q).length} con sentido para el niño y ${R.peso.filter(q => q).length} para el robot; hechas en ${f(t1 - t0, 0, 0)} y ${f(t2 - t1, 0, 0)} ms`);
  for (const l of L) for (const [quien, W] of [['niño', V], ['robot', R]]) {
    
    const a = performance.now(), C = D.hazCampo(l, W), ms = performance.now() - a; if (!C) { prueba(false, `${l.nombre} (${quien}): no hay calle a menos de 90 m`); continue; } let n = 0, no = 0, lejos = 0, peor = 0, contra = 0; const sueltas = new Set();
    for (let e = 0; e < W.peso.length; e++) { if (!W.peso[e] || T[e >> 1].sentido && e & 1) continue; n++; if (C.c[e] > 1e8) { no++; sueltas.add(T[e >> 1].nombre || T[e >> 1].tipo); continue; } let g = e, m = 0, k = 0; while (C.delante(g, 0) < 0 && k++ < 3000) { m += T[g >> 1].largo; const s = C.sig[g]; if (s < 0 || !W.peso[s]) { k = 1e9; break; } g = s; if (T[g >> 1].sentido && g & 1) contra++; } if (k >= 3000) { no++; continue; } m += C.delante(g, 0); lejos = Math.max(lejos, m); peor = Math.max(peor, Math.abs(m - C.m[e])); }
    prueba((quien === 'robot' || no / n < .03) && peor < .5, `${l.nombre} (${quien}): en ${f(ms, 1, 0)} ms; desde ${n - no} de ${n} calles se llega${no ? ` (no desde ${no}: ${[...sueltas].slice(0, 5).join(', ')})` : ''}; la más lejana, a ${f(lejos / 1000, 2, 0)} km; tramos a contramano, ${contra}; las cuentas fallan ${f(peor, 2, 0)} m`);
  }
}

if (toca('robot')) {
  console.log(`El robot, a cada sitio desde ${puntos} puntos al azar`); let llegan = 0, van = 0; const malos = [], P = todo.robot = [];
  for (const l of L) {
    let ok = 0, km = 0, t = 0; const t0 = performance.now(); for (const p of azarosos(puntos, semilla * 1000 + D.lista.indexOf(l))) {
      van++; const c = coche(S); await S.prepara(p.x, p.y); const q = S.alaCalle(p.x, p.y, p.h); await S.prepara(q.x, q.y); c.place(q.y, q.x, q.rumbo, 0); D.quita(); D.sigue(c, 1 / 60, true); if (!D.elige(l.id)) { malos.push(`${l.nombre}: no se puede elegir`); break; }
      const z = new Taxi(c, S), viaje = { sitio: l.nombre, de: [q.x, q.y], t: 0, m: 0, fin: '', T: [] }; let i = 0, quieto = 0; const tope = 60 * 20 * HZ; for (; i < tope; i++) { c.step(z.step()); if (i % 8 === 0) { S.vive(c, 8 / HZ, true, i / HZ, false); if (D.llegada) { viaje.fin = 'llega'; break; } if (z.rendido) { viaje.fin = 'perdido'; break; } quieto = Math.abs(c.speed) < .2 ? quieto + 8 / HZ : 0; if (quieto > 15) { viaje.fin = 'parado'; break; } } if (i % 240 === 0) { S.sigue(c.pos[0], c.pos[1], c.vel[0], c.vel[1]); await S.prepara(c.pos[0], c.pos[1]); viaje.T.push([Math.round(c.pos[0]), Math.round(c.pos[1])]); } }
      viaje.fin ||= 'tarda más de 20 min'; viaje.t = i / HZ; viaje.m = z.metros; P.push(viaje); if (viaje.fin === 'llega') { ok++; llegan++; km += z.metros / 1000; t += viaje.t; } else malos.push(`${l.nombre}, ${viaje.fin} a los ${f(viaje.t, 0, 0)} s en (${f(c.pos[0], 0, 0)}, ${f(c.pos[1], 0, 0)}), saliendo de (${f(q.x, 0, 0)}, ${f(q.y, 0, 0)}) con ${f(D.actual?.metros ?? 0, 0, 0)} m por delante`);
    } console.log(`    ${l.nombre.padEnd(34)} ${ok} de ${puntos}   ${f(km / Math.max(ok, 1), 2, 5)} km y ${f(t / Math.max(ok, 1) / 60, 1, 4)} min de media   ${f(performance.now() - t0, 0, 0)} ms`);
  } prueba(llegan >= van * .97, `llega ${llegan} de ${van} veces`); for (const m of malos) console.log('      ' + m);
}

if (toca('nino')) {
  // No sabe el camino. Mira la flecha: si se dobla y está cerca, gira hacia ese lado hasta mirar hacia donde apunta; si no, solo acelera y corrige cuando la flecha se le va a un lado. Una de cada ocho esquinas no le hace caso.
  console.log(`Un niño que solo mira la flecha, desde ${puntos} puntos al azar`); let llegan = 0, van = 0, erres = 0, metros = 0, golpes = 0; const malos = [], P = todo.nino = [], despiste = +dato('despiste', .125);
  for (const l of L) { let ok = 0, t = 0, m = 0; const t0 = performance.now(); for (const p of azarosos(puntos, semilla * 7000 + D.lista.indexOf(l))) {
    van++; const J = new Game(S, { ...DEFAULT_SETTINGS, tope: 30, golpes: 'flojos', carril: true }), r = azar(van * 31 + semilla); J.counts = false; let tecla = 0, gas = 1, freno = 0; J.input.poll = () => { const k = J.input.drive; k.steer = tecla; k.throttle = gas; k.brake = freno; J.input.analogSteer = J.input.analogPedals = J.input.wheel = false; }; J.start(0);
    await S.prepara(p.x, p.y); const q = S.alaCalle(p.x, p.y, p.h); await S.prepara(q.x, q.y); J.put(q.y, q.x, 0, q.rumbo); D.quita(); J.update(1 / 60); D.elige(l.id); const viaje = { sitio: l.nombre, de: [q.x, q.y], T: [], fin: '', erres: 0 }; let quieto = 0, gir = 0, mal_ = 0, atras = 0, caso = true, antes = 0, andado = 0;
    for (let i = 0; i < 60 * 60 * 20; i++) {
      J.update(1 / 60); const c = J.car, F = D.flecha, h = c.yaw, b = gira(Math.atan2(F.x - c.x, F.y - c.y) - h), d = Math.hypot(F.x - c.x, F.y - c.y), punta = gira(F.a + F.dobla - h), v = c.speed; andado += Math.abs(v) / 60; if (J.events.some(e => e.type === 'hit' && e.strength > .1)) golpes++;
      if (D.llegada) { viaje.fin = 'llega'; break; } const doblada = Math.abs(F.dobla) > .5; if (doblada && !antes) caso = r() > despiste; antes = doblada ? 60 : Math.max(0, antes - 1);
      if (atras > 0) { atras -= 1 / 60; tecla = -gir; gas = 0; freno = 1; }                                     // para atrás un momento, con el volante al revés: la vuelta en varias veces
      else if (doblada && caso && (d < 13 || Math.abs(F.dobla) > 2.6) && Math.abs(punta) > .35) { gir = Math.sign(F.dobla); tecla = gir; gas = v < 3.5 ? .7 : 0; freno = v > 5 ? .5 : 0; }
      else if (Math.abs(b) > .3 || Math.abs(punta) > .5 && !doblada) { gir = Math.sign(Math.abs(b) > .3 ? b : punta); tecla = caso ? gir * .6 : 0; gas = v < 4 ? .7 : 0; freno = v > 6 ? .4 : 0; }
      else { tecla = 0; const cerca = F.baja > .5 ? Math.max(0, d - 6) * .35 : doblada && d < 28 && caso ? 5 : 8.3; gas = v < cerca ? .8 : 0; freno = v > cerca + 1 ? .5 : 0; }
      quieto = Math.abs(v) < .25 ? quieto + 1 / 60 : 0; if (quieto > 1.2 && atras <= 0) { if (++mal_ % 4) { atras = 1.6; if (!gir) gir = r() < .5 ? 1 : -1; } else { J.reset(); viaje.erres++; erres++; } quieto = 0; }
      if (i % 30 === 0) { await S.prepara(c.x, c.y); viaje.T.push([Math.round(c.x), Math.round(c.y), +v.toFixed(1), +F.dobla.toFixed(1), Math.round(D.actual?.metros ?? 0)]); }
    } viaje.fin ||= 'no llega en 20 min'; metros += andado; P.push(viaje); if (viaje.fin === 'llega') { ok++; llegan++; t += viaje.T.length / 2; m += andado; } else malos.push(`${l.nombre}, ${viaje.fin}, en (${f(J.car.x, 0, 0)}, ${f(J.car.y, 0, 0)}), saliendo de (${f(q.x, 0, 0)}, ${f(q.y, 0, 0)})`);
  } console.log(`    ${l.nombre.padEnd(34)} ${ok} de ${puntos}   ${f(m / Math.max(ok, 1) / 1000, 2, 5)} km y ${f(t / Math.max(ok, 1) / 60, 1, 4)} min de media   ${f(performance.now() - t0, 0, 0)} ms`); }
  prueba(llegan >= van * .9, `llega ${llegan} de ${van} veces, en ${f(metros / 1000, 1, 0)} km; ${erres} veces la tecla R, ${golpes} golpes`); for (const m of malos) console.log('      ' + m);
}
if (dato('guarda')) fs.writeFileSync(dato('guarda'), JSON.stringify(todo)); console.log(`${bien} bien, ${mal} mal`); process.exitCode = mal ? 1 : 0;
