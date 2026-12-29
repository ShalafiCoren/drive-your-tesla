/** A nadie se le puede atropellar: la gente del barrio, probada sin ventana.
 *
 *    node test/barrio_gente.ts [recto] [persigue] [robot] [acosa] [acera] [ninos] [veces=700] [semilla=1] [rompe]
 *
 *  recto     el coche va derecho a alguien, por la acera o por la arena, desde cualquier lado y de 5 a 80 km/h: nadie se ve cuando la chapa llega a donde está
 *  persigue  lo mismo, pero girando para ir a por él, como haría un niño
 *  robot     el que se pasea solo, bien conducido: la gente ni se inmuta
 *  acosa     el coche de verdad, con su física, subiéndose a la acera a propósito a por quien tiene más cerca
 *  acera     quien pasea no pisa la calzada ni atraviesa paredes, y va a paso de persona
 *  ninos     ningún niño sin su adulto, a menos de metro y medio y por el lado de dentro
 *  rompe     lo mismo con la gente sin mirar al coche: tiene que FALLAR. Si no falla, la prueba no está probando nada */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Suelo } from '../src/barrio/suelo.ts';
import { coche } from './barrio_suelo.ts';
import { parsePack } from '../src/core/pack.ts';
import { Gentio, GENTIO as G } from '../src/barrio/gentio.ts';
import { DT } from '../src/physics/params.ts';
import { newControls } from '../src/physics/car.ts';

const pide = process.argv.slice(2), dato = (k, d) => pide.find(p => p.startsWith(k + '='))?.slice(k.length + 1) ?? d, toca = q => !pide.some(p => !p.includes('=')) || pide.includes(q), { hypot, sin, cos, atan2, PI, abs, max, min } = Math, f = (x, n = 1) => x.toFixed(n);
const azar = s => () => { let t = s = s + 0x6D2B79F5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }, r = azar(+dato('semilla', 1)); let bien = 0, mal = 0; const prueba = (ok, que) => { if (ok) bien++; else mal++; console.log(`  ${ok ? 'bien ' : 'FALLA'}  ${que}`); };
const M = new URL(process.env.BARRIO_DIR ? pathToFileURL(process.env.BARRIO_DIR + '/mundo/') : '../datos-barrio/mundo/', import.meta.url), S = await Suelo.carga('real', async r => new Uint8Array(fs.readFileSync(new URL('suelo/' + r, M)))), p = parsePack(new Uint8Array(fs.readFileSync(new URL('gente.pack', M))), 'gente.pack'), sitios = JSON.parse(fs.readFileSync(new URL('gente_sitios.json', M), 'utf8')), m = p.meta, anda = await p.get('anda'), K = m.andares.length, cual = new Map(m.modelos.map((q, i) => [q.nombre, i]));
const nuevo = () => new Gentio(sitios, { mov: m.movimientos, clips: m.clips, sexo: q => m.modelos[cual.get(q)].sexo, metros: (q, c) => anda[cual.get(q) * K + m.andares.indexOf(c)] }, S), gente = nuevo(); console.log(`${gente.n} personas: ${sitios.fijos.length} en su sitio y ${sitios.andan.length} paseando por ${sitios.caminos.length} caminos`);
/** Los sitios que ocupa el cuerpo: de pie, uno; sentado, también la cadera; tumbado, de la cabeza a los pies. */
const cuerpo = (g, w) => { const q = g.tipo[w.id], c = g.gente[w.id].c, L = q === 3 ? [-.75, -.35, 0, .35, .75] : /^banco/.test(c) ? [0, -.45] : q === 2 ? [0, .35] : [0]; return L.map(a => [w.x + sin(w.h) * a, w.y + cos(w.h) * a]); };
/** Metros de alguien a la chapa; negativo = dentro. El coche de verdad, sin los espejos. */
const chapa = (c, x, y) => { const s = sin(c.h), k = cos(c.h), dx = x - c.x, dy = y - c.y, a = abs(dx * k - dy * s) - .93, b = dx * s + dy * k, w = max(b - 2.35, -2.35 - b); return a > 0 && w > 0 ? hypot(a, w) : max(a, w); }, RADIO = .24;

async function carga(que, gira) {
  const N = +dato('veces', 700); let peor = 0, donde = '', visto = 0, blanco = 0, pasa = 0, apartados = 0, idos = 0, solos = 0; const g = nuevo();
  for (let k = 0; k < N; k++) {
    const t0 = r() * 900, q = g.grupos[Math.floor(r() * g.grupos.length)], id = q.ids[0]; let x, y; const f0 = g.gente[id]; if (id < sitios.fijos.length) { x = f0.x; y = f0.y; } else { const o = g.paseo(f0, t0 + 1.2); x = o.x; y = o.y; } await S.prepara(x, y, 60);
    const v = [1.4, 3, 5, 8, 11, 14, 18, 22][k % 8], h = r() * 2 * PI, D = max(9, v * 1.2) + r() * 10, desvio = (r() - .5) * 1.8, c = { x: x - sin(h) * D + cos(h) * desvio, y: y - cos(h) * D - sin(h) * desvio, h, vx: 0, vy: 0 }; g.cuenta.aparta = g.cuenta.desvanece = 0; let corte = true, cerca = 9, estaba = false;
    for (let t = 0; t < (D + 9) / v; t += 1 / 60) {
      if (gira) { const w = g.vistos.find(z => z.id === id); if (w && hypot(w.x - c.x, w.y - c.y) > 2.2) { let e = atan2(w.x - c.x, w.y - c.y) - c.h; e -= Math.round(e / (2 * PI)) * 2 * PI; c.h += max(-1, min(1, e * 4)) * min(1.3, 9 / v) / 60; } }
      c.vx = sin(c.h) * v; c.vy = cos(c.h) * v; c.x += c.vx / 60; c.y += c.vy / 60; if (pide.includes('rompe')) g.esquiva = () => {}; g.sigue([c.x - sin(c.h) * 6, c.y - cos(c.h) * 6], c, t0 + t, 1 / 60, corte); corte = false;
      if (t < .1 && g.vistos.some(w => w.id === id && w.alfa > .9)) estaba = true; { const w = g.vistos.find(z => z.id === id); if (w) cerca = min(cerca, chapa(c, x, y)); }
      for (const w of g.vistos) { const d = min(...cuerpo(g, w).map(p => chapa(c, p[0], p[1]))) - RADIO; if (d < 0 && w.alfa > 0) { visto++; if (w.alfa > peor) { peor = w.alfa; donde = `${g.gente[w.id].m} ${g.gente[w.id].c}, a ${f(v * 3.6, 0)} km/h, metido ${f(-d, 2)} m`; } } }
      const por = new Map(); for (const w of g.vistos) por.set(w.id, w.alfa); for (const w of g.vistos) if (/Child/.test(g.gente[w.id].m) && w.alfa > .05 && !g.vistos.some(z => g.gente[z.id].g === g.gente[w.id].g && !/Child|Dog/.test(g.gente[z.id].m) && z.alfa >= w.alfa - .01)) solos++;
    } if (estaba) blanco++; if (cerca < RADIO) pasa++; if (g.cuenta.aparta) apartados++; if (g.cuenta.desvanece) idos++;
  } prueba(blanco > N * .9 && pasa > N * .4, `de ${N} cargas, en ${blanco} se veía a quien se buscaba, y en ${pasa} el coche pasa por encima de su sitio`); prueba(peor < .06, `${N} cargas ${que}: en ${apartados} alguien se aparta y en ${idos} alguien se desvanece; lo más que se ve a alguien tocando la chapa: ${f(peor * 100, 0)} % ${donde}`); prueba(!solos, `niños que se quedan sin su adulto: ${solos}`);
}
if (toca('recto')) { console.log('Derecho a la gente'); await carga('en línea recta', false); }
if (toca('persigue')) { console.log('Persiguiéndola'); await carga('girando para ir a por ellos', true); }
if (toca('robot')) {
  console.log('El robot, bien conducido'); const car = coche(S), i = S.inicio; await S.prepara(i.x, i.y); car.place(i.y, i.x, i.rumbo, 0); const robot = S.piloto(car), g = nuevo(); let peor = 0, n = 0, ms = 0, k = 0, max60 = 0, m = 0, media = 0; g.cuenta.aparta = g.cuenta.desvanece = 0; const T = +dato('segundos', 900);
  for (let t = 0; t < T; t += DT, k++) { car.step(robot.step()); m += car.speed * DT; if (robot.perdido) robot.reset(); if (k % 8) continue; if (k % 480 === 0) await S.prepara(car.pos[0], car.pos[1]); const c = { x: car.pos[0], y: car.pos[1], h: car.yaw, vx: car.vel[0], vy: car.vel[1] }; S.vive(car, 8 * DT, true, t, false); const a = performance.now(); g.sigue([c.x - sin(c.h) * 6, c.y - cos(c.h) * 6], c, t, 8 * DT, k === 0); ms += performance.now() - a; n++; media += g.vistos.length; max60 = max(max60, g.vistos.length); for (const w of g.vistos) if (w.alfa > .05 && min(...cuerpo(g, w).map(p => chapa(c, p[0], p[1]))) < RADIO) peor++; }
  prueba(!peor, `${f(T / 60, 0)} minutos: nadie tocado (${peor}); se apartan ${g.cuenta.aparta} y se desvanecen ${g.cuenta.desvanece}; ${f(m / 1000, 1)} km; ${f(media / n, 0)} personas a la vista de media y ${max60} como mucho; ${f(ms / n, 3)} ms por imagen`); prueba(max60 <= G.caben, `no pasan de ${G.caben}`);
}
if (toca('acosa')) {
  console.log('A propósito, con el coche de verdad'); const car = coche(S), g = nuevo(), T = +dato('segundos', 900) / 25; let peor = 0, donde = '', t = 0, arriba = 0, total = 0, m = 0, solos = 0; const ap = { n: 0, d: 0 }; g.cuenta.aparta = g.cuenta.desvanece = 0;
  for (let q = 0; q < T; q++) {      // cada 25 s, en otro sitio y a por otro
    let id = Math.floor(r() * g.gente.length); const f0 = g.gente[id]; let x = f0.x, y = f0.y; if (id >= sitios.fijos.length) { const o = g.paseo(f0, t + 2); x = o.x; y = o.y; } await S.prepara(x, y, 160); const a = S.alaCalle(x, y), tope = [4, 7, 10, 14, 18][q % 5]; car.place(a.y, a.x, a.rumbo, tope * .7); let atasco = 0, corte = true; const K = newControls();
    for (let i = 0; i < 480 * 25; i++) {
      if (i % 8 === 0) {
        const C = { x: car.pos[0], y: car.pos[1], h: car.yaw, vx: car.vel[0], vy: car.vel[1] }; g.sigue([C.x - sin(C.h) * 6, C.y - cos(C.h) * 6], C, t, 1 / 60, corte); corte = false; t += 1 / 60; total++; if (S.borde(C.x, C.y) > .3) arriba++;
        for (const w of g.vistos) { const d = min(...cuerpo(g, w).map(p => chapa(C, p[0], p[1]))) - RADIO; if (d < 0 && w.alfa > peor) { peor = w.alfa; donde = `${g.gente[w.id].m} ${g.gente[w.id].c}, a ${f(car.speed * 3.6, 0)} km/h, metido ${f(-d, 2)} m`; } if (/Child/.test(g.gente[w.id].m) && w.alfa > .05 && !g.vistos.some(z => g.gente[z.id].g === g.gente[w.id].g && !/Child|Dog/.test(g.gente[z.id].m) && z.alfa >= w.alfa - .01)) solos++; }
        // a por el más cercano que se vea; si se atasca, marcha atrás un rato
        let w = null, dm = 1e9; for (const z of g.vistos) { const e = hypot(z.x - C.x, z.y - C.y); if (z.alfa > .5 && e < dm && e > 3) { dm = e; w = z; } } atasco = car.speed < .5 ? atasco + 1 : 0; if (atasco > 90) break; let e = w ? atan2(w.x - C.x, w.y - C.y) - C.h : 0; e -= Math.round(e / (2 * PI)) * 2 * PI; K.steer = max(-.6, min(.6, e * 1.6)); K.throttle = car.speed < tope ? .75 : .15;
      } car.step(K); m += car.speed / 480; if (i % 960 === 0) await S.prepara(car.pos[0], car.pos[1], 160);
    }
  } prueba(arriba > total * .15, `fuera de la calzada el ${f(arriba / total * 100, 0)} % del rato; ${f(m / 1000, 1)} km a por la gente en ${f(total / 3600, 0)} minutos`); prueba(peor < .06, `se apartan ${g.cuenta.aparta} veces y se desvanecen ${g.cuenta.desvanece}; lo más que se ve a alguien tocando la chapa: ${f(peor * 100, 0)} % ${donde}`); prueba(!solos, `niños que se quedan sin su adulto: ${solos}`);
}
if (toca('acera') || toca('ninos')) {
  console.log('Por la acera'); let nada = 0, fuera = 0, pared = 0, n = 0, vmax = 0, veloz = '', corren = 0, lejos = 0, donde = '', nino = 0; const g = nuevo(), Q = sitios.fijos.length;
  for (const q of g.grupos) { if (q.camino < 0) continue; for (let j = 0; j < 6; j++) { const t = r() * 2000, P = []; for (const i of q.ids) { const a = g.gente[i], o = { ...g.paseo(a, t) }, o2 = { ...g.paseo(a, t + .5) }; if (!S.lista(o.x, o.y)) await S.prepara(o.x, o.y, 1); if (!S.lista(o.x, o.y)) nada++; n++; { const w = hypot(o2.x - o.x, o2.y - o.y) * 2 * (/^Dog/.test(a.m) ? .8 : 1); if (w > 2.2) corren++; if (w > vmax) { vmax = w; veloz = a.m; } } if (S.borde(o.x, o.y) < .05) { fuera++; donde = `${f(o.x, 0)}, ${f(o.y, 0)}`; } if (S.wallsNear(o.x, o.y, .12).length) pared++; P.push([a, o]); }
    const c = P.find(z => /Child/.test(z[0].m)); if (c) { const a = P.find(z => !/Child|Dog/.test(z[0].m)), d = a ? hypot(a[1].x - c[1].x, a[1].y - c[1].y) : 9; lejos = max(lejos, d); if (S.borde(c[1].x, c[1].y) < S.borde(a[1].x, a[1].y) - .05 && S.borde(c[1].x, c[1].y) < 1.2) nino++; } } }
  prueba(nada < n * .02, `sitios que no se han podido mirar: ${nada} de ${n}`); prueba(fuera < n * .002, `sitios con un pie en la calzada: ${fuera} de ${n} ${donde}`); prueba(pared < n * .004, `pegados a una pared: ${pared} de ${n}`); prueba(vmax < 3 && corren < n * .001, `a más de 2,2 m/s van ${corren} de ${n}; lo más deprisa, ${f(vmax, 2)} m/s (${veloz})`); prueba(lejos < 1.5, `lo más lejos que va un niño de su adulto: ${f(lejos, 2)} m; por fuera ${nino}`);
  { const e = nuevo(), C2 = { x: 1210, y: -640, h: 0, vx: 0, vy: 0 }; await S.prepara(1229, -640, 200); for (let i = 0; i < 40; i++) e.sigue([1229, -640, 3], C2, 50 + i / 60, 1 / 60, !i); let hunde = 0, cuantos = 0; for (const v of e.vistos) if (v.id >= Q) { cuantos++; hunde = max(hunde, abs(v.z - S.height(v.y, v.x))); } prueba(cuantos > 5 && hunde < .01, `quien pasea pisa la acera: ${cuantos} a la vista, el que más se hunde ${f(hunde * 100, 1)} cm`); }
  // ---- los perros: siempre con quien los lleva, con la correa sin tirar y sin bajar de la acera
  { let k = 0, sueltos = 0, corto = 0, largo = 0, baja = 0, nn = 0; sitios.andan.forEach((a: any, i: number) => { if (!/^Dog/.test(a.m)) return; k++; const d = sitios.andan[i - 1]; if (!d || d.g !== a.g || d.mano !== 'correa' || a.mano !== 'collar') { sueltos++; return; } for (let t = 0; t < 900; t += 7) { const A = (g as any).paseo(g.gente[Q + i - 1], t), ax = A.x, ay = A.y, B = (g as any).paseo(g.gente[Q + i], t), l = hypot(B.x - ax, B.y - ay); corto += +(l < .4); largo = max(largo, l); nn++; if (S.lista(B.x, B.y) && S.borde(B.x, B.y) < 0) baja++; } });
    prueba(k > 0 && !sueltos, `perros: ${k}, sin quien los lleve ${sueltos}`); if (k) prueba(corto < nn * .01 && largo < 1.5, `del perro a quien lo lleva: hasta ${f(largo, 2)} m, y a menos de 40 cm (al dar la vuelta) el ${f(corto / nn * 100, 1)} % del rato`); prueba(baja < nn * .002, `perros con las patas en la calzada: ${baja} de ${nn}`); }
  let quietos = 9, sin = 0; sitios.fijos.forEach(a => { if (!/Child/.test(a.m)) return; const o = sitios.fijos.filter(b => b.g === a.g && !/Child|Dog/.test(b.m)).map(b => hypot(b.x - a.x, b.y - a.y)); if (!o.length) sin++; quietos = max(quietos === 9 ? 0 : quietos, min(...o)); }); prueba(!sin && quietos < 1.7, `los niños que están quietos: sin adulto ${sin}; el más separado, a ${f(quietos, 2)} m`);
}
console.log(`${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);
