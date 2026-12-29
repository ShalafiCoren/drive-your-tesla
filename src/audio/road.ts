/** Todo lo que no es motor ni choque: las ruedas sobre asfalto húmedo, pintura, piano y acera; charcos, goma que desliza, viento, lluvia, y la ciudad de noche.
 *  Cada cosa va a su sitio: al coche visto desde fuera (eje delantero, eje trasero, carrocería), al habitáculo (lado izquierdo, centro, lado derecho) o directa a los oídos.
 *  Las cifras son decibelios en el aire: fuera, a un metro del coche; dentro, en el oído. De dónde salen, en docs/sonido.md. */
import { BLOCK, clamp, clip01, db, Partials, Rand, Sampler, Slow, type SoundSet, SR, sst, Tape, Voice } from './dsp.ts';
import { C, EV } from './controls.ts';
import { spl } from './engine.ts';
import type { Kit } from './kit.ts';

/** Sitios: tres del habitáculo, las cuatro ruedas y la carrocería vistas desde fuera, y los dos oídos sin pasar por nada. */
export const BUS = { inL: 0, inC: 1, inR: 2, body: 3, earL: 4, earR: 5, cityL: 6, cityR: 7, wheel: 8, /** notas de las ruedas (chirrido, dibujo): salen de un solo sitio, porque una nota que llega de dos se anula consigo misma */ tone: 12, count: 13 } as const;
const DT = BLOCK / SR;
/** Decibelios de cada cosa a 50 km/h (el viento, a 100). Fuera: las dos ruedas de un eje, a un metro. */
export const LOUD = {
  // ---- fuera
  roll: 77, film: 77.5, spray: 86, tread: 63, squeal: 88, tear: 83, kerb: 95, walk: 86, edge: 92, knock: 80, disc: 47, abs: 62, gust: 86,
  // ---- dentro
  boom: 65.5, grain: 48.5, hiss: 43, wind: 62.3, fan: 41, inSqueal: 66, inTear: 66, inKerb: 88, inWalk: 83, inEdge: 82, inKnock: 84, inDisc: 30, inAbs: 70, inSpray: 74, roof: 52, wiper: 46,
  // ---- la ciudad, en el oído
  rumble: 49, pass: 47, sea: 50, foam: 43, rain: 50, drip: 46,
};
/** Lo que el Model 3 anterior suena de más dentro, dB: viento, rodar y golpes del suelo. El ADAC mide 68,1 dB(A) a 130 km/h en el de 2022 y 66,2 en el nuevo. El reparto, el que da Tesla: el nuevo quita un 30 % de viento, un 25 % de golpes y un 20 % de rodar. */
export const ANTES = { wind: 2.4, hit: 1.9, road: 1.5 };
/** Los golpes que suben de la calle por las ruedas. */
const SUELO = new Set(['golpe', 'canto', 'diente', 'baldosa', 'plof', 'china']);
/** m/s a los que se dan esas cifras */
const V50 = 13.9, V100 = 27.8, speed = (v: number, ref: number, power: number) => Math.pow(Math.max(v, .01) / ref, power / 20);

/** Goma que chilla: cada eje tiene su nota, que baila con la carga y con lo que desliza (medido en dos grabaciones: 960 a 1390 Hz, con el doble 4 a 6 dB por debajo). */
class Squeal {
  private p: Partials; private base: number; private y = 0; private f = 0;
  constructor(seed: number, base: number) { this.p = new Partials([26, 34, 48, 60, 80], .30, seed); this.base = base; }
  add(g: number, slide: number, load: number, wave: number, out: Float32Array, at: number) {
    this.y += (g - this.y) * (g > this.y ? .10 : .05); if (this.y < 1e-6) { this.y = 0; return; } const f = this.base * (1 + .10 * wave) * (1 - .05 * clip01(load - 1)) * (1 + .05 * clip01((slide - 2) / 8)); this.f = this.f ? this.f + (f - this.f) * .06 : f; const h = this.f, y = this.y; this.p.next();
    this.p.add(0, h, y, out, at); this.p.add(1, 1.093 * h, .55 * y, out, at); this.p.add(2, 2 * h, .52 * y, out, at); this.p.add(3, 2.186 * h, .30 * y, out, at); this.p.add(4, 3.05 * h, .15 * y, out, at);
  }
}

/** Un coche lejano que pasa de vez en cuando. */
class Far { left = 0; long = 1; side = 0; to = 0; loud = 0; }

export class Road {
  /** cuál de los dos mundos se oye */ cabin = false; outside = true;
  private r = new Rand(77); private bus: Float32Array[]; private s: Sampler; private K: Record<string, SoundSet> = {}; private tapes: Tape[] = []; private heads = new Map<string, Tape>();
  /** curvas lentas al azar: 0,1 rodadura · 2,3 agua · 4,5 goma · 6,7,8,9 viento · 10,11 rumor · 12,13 mar · 14,15 dentro · 16 limpia */
  private n = new Slow([7, 7, 9, 9, 6, 6, 1.1, 5, 1.1, 5, .16, .13, .21, .33, 5, 5, 9], 91);
  private roll: Voice[]; private film: Voice[]; private spray: Voice[]; private tear: Voice[]; private gust: Voice[]; private boom: Voice[]; private grain: Voice[]; private hiss: Voice[]; private wind: Voice[]; private fan: Voice; private inTear: Voice[]; private inSpray: Voice[]; private disc: Voice; private inDisc: Voice; private rumble: Voice[]; private pass: Voice[]; private sea: Voice[]; private foam: Voice[]; private rain: Voice[]; private roof: Voice; private rub: Voice;
  private tread = [new Partials([55, 95], .1, 61), new Partials([60, 105], .1, 62)]; private squeal = [new Squeal(63, 1010), new Squeal(64, 1180)]; private inSqueal = [new Squeal(65, 1010), new Squeal(66, 1180)];
  private splash = new Float64Array(4); private wet = new Float64Array(4); private tooth = new Float64Array(4); private tile = new Float64Array(4); private line = new Float64Array(4); private pump = 0; private rain0 = 0; private far = [new Far(), new Far()]; private wave = [0, 0]; private swell = [7, 11]; private calm = 0; private thump = 1;

  constructor(kit: Kit, sampler: Sampler) {
    this.s = sampler; const B = this.bus = sampler.bus; for (const k of ['golpe', 'canto', 'diente', 'baldosa', 'china', 'gota', 'plof', 'bomba', 'vuelta']) this.K[k] = sampler.set(k);
    const v = (name: string, start: number, bus: number) => { const k = name + start; let t = this.heads.get(k); if (!t) { t = kit.tape(name, start); this.heads.set(k, t); this.tapes.push(t); } return new Voice(t, B[bus]); }, wheels = [0, 1, 2, 3].map(i => BUS.wheel + i), side = [BUS.inL, BUS.inR], ears = [BUS.earL, BUS.earR], town = [BUS.cityL, BUS.cityR];
    this.roll = wheels.map((b, i) => v('rodar', i * .25, b)); this.film = wheels.map((b, i) => v('agua', i * .25, b)); this.spray = wheels.map((b, i) => v('rociada', i * .24, b)); this.tear = wheels.map((b, i) => v('rasga', i * .23, b)); this.gust = ears.map((b, k) => v('racha', k * .37, b)); this.disc = v('disco', 0, BUS.body);
    this.boom = side.map((b, k) => v('retumba', k * .41, b)); this.grain = side.map((b, k) => v('grano', k * .43, b)); this.hiss = side.map((b, k) => v('silbo', k * .39, b)); this.wind = [v('viento', 0, BUS.earL), v('viento', .33, BUS.earR), v('viento', .66, BUS.earL), v('viento', .66, BUS.earR)]; this.fan = v('clima', 0, BUS.inC); this.inTear = side.map((b, k) => v('grano', .2 + k * .47, b)); this.inSpray = side.map((b, k) => v('techo', k * .5, b)); this.inDisc = v('grano', .81, BUS.inC); this.roof = v('techo', .25, BUS.inC); this.rub = v('goma', 0, BUS.inC);
    this.rumble = town.map((b, k) => v('rumor', k * .5, b)); this.pass = town.map((b, k) => v('lejos', k * .02, b)); this.sea = town.map((b, k) => v('ola', k * .45, b)); this.foam = town.map((b, k) => v('espuma', k * .35, b)); this.rain = town.map((b, k) => v('lluvia', k * .5, b)); this.far[0].left = 4; this.far[1].left = 13;
  }

  /** Una de las versiones de un golpe corto: dentro con volumen a, fuera con volumen b. */
  private play(name: string, inside: number, a: number, car: number, b: number, late = 0) { const q = this.K[name], i = this.r.int(q.count); if (this.cabin && a > 1e-6) this.s.play(q, i, inside, SUELO.has(name) ? a * this.thump : a, late); if (this.outside && b > 1e-6) this.s.play(q, i, car, b, late); }

  event(type: number, s: number, side: number, wheel: number) {
    const i = wheel >= 0 ? wheel & 3 : side < 0 ? 0 : 1, car = BUS.wheel + i, place = i & 1 ? BUS.inR : BUS.inL, r = this.r, L = LOUD;
    if (type === EV.splash) { const e = Math.pow(clip01(s), .7); this.play('plof', place, e * spl(L.inKnock - 4), car, e * spl(L.spray + 6)); this.splash[i] = Math.max(this.splash[i], e); }
    else if (type === EV.knock || type === EV.bang) { const e = Math.pow(type === EV.bang ? .3 + 2.2 * s : s, 1.1); this.play('golpe', place, e * spl(L.inKnock), BUS.body, e * spl(L.knock)); if (type === EV.bang) this.play('canto', place, .6 * e * spl(L.inKnock), car, .7 * e * spl(L.knock)); }
    else if (type === EV.edge) { const e = s * r.range(.8, 1.15); this.play('canto', place, e * spl(L.inEdge), car, e * spl(L.edge)); }
    else if (type === EV.land) { const e = Math.min(.35 + .9 * s, 1.3); this.play('golpe', BUS.inC, e * spl(L.inKnock + 6), BUS.body, e * spl(L.knock + 8)); this.play('canto', BUS.inC, e * spl(L.inKnock), BUS.body, e * spl(L.knock + 2)); }
    else if (type === EV.flip) this.play('vuelta', BUS.inC, s * spl(L.wiper + 9), BUS.body, 0);
  }

  /** Un bloque, `at` muestras dentro del tramo. x = la fila de mandos al final del bloque. */
  block(x: Float64Array, at: number) {
    const n = this.n.v, v = Math.max(x[C.speed], 0), inn = this.cabin, out = this.outside, L = LOUD, r = this.r, old = x[C.anterior] > .5, more = old ? db(ANTES.road) : 1; this.thump = old ? db(ANTES.hit) : 1; this.n.next(); let sideL = 0, sideR = 0, wetL = 0, wetR = 0, bump = 0;
    const pRoll = speed(v, V50, 31) * sst(.15, 1.5, v), pFilm = speed(v, V50, 37) * sst(.3, 2.5, v), pBoom = speed(v, V50, 17) * sst(.2, 2, v), pGrain = speed(v, V50, 19) * sst(.2, 2, v), pHiss = speed(v, V50, 26) * sst(.3, 2.5, v);
    for (let a = 0; a < 2; a++) {
      let roll = 0, spray = 0, tear = 0, cry = 0, slide = 0, load = 0;
      for (let i = 2 * a; i < 2 * a + 2; i++) {
        const c = x[C.touch + i], ld = Math.min(x[C.load + i], 2.4), mm = x[C.water + i], lim = x[C.limit + i], sl = x[C.slide + i], kerb = x[C.kerb + i], walk = x[C.walk + i], raya = x[C.paint + i], q = Math.pow(Math.max(ld, 0), .5) * c; this.wet[i] += (mm - this.wet[i]) * .06; const w = this.wet[i];
        const rolls = q * (1 + .5 * kerb + .35 * walk - .25 * raya), wets = c * Math.min(Math.pow(w / .35, .45), 2.2) * (1 + .15 * raya) * (1 - .5 * walk) * (w > .004 ? 1 : w / .004); roll += rolls;
        // charco: lo que la rueda echa contra su paso, y lo que aún escurre después
        const deep = sst(1.1, 5.5, w) * c; this.splash[i] = Math.max(this.splash[i] * Math.exp(-DT / .16), deep); const sp = this.splash[i] * Math.min(1.4, speed(v, V50, 30)); spray += sp;
        // goma al límite: en seco chilla; una película de agua la engrasa y solo rasga
        const dry = 1 - .90 * sst(.02, .25, w), e = lim * Math.min(1, .35 + sl / 4) * Math.pow(Math.max(ld, 0), .7), tears = e * (1 - .55 * dry) * Math.min(1.5, .4 + sl / 6); cry += e * dry; tear += tears; slide = Math.max(slide, sl * lim); load += .5 * ld;
        // fuera, cada rueda en su sitio: dos ruidos distintos suman 3 dB, de ahí el 0,707
        if (out) { this.roll[i].to(at, .707 * rolls * pRoll * spl(L.roll) * (1 + .10 * n[a])); this.film[i].to(at, .707 * wets * pFilm * spl(L.film) * (1 + .12 * n[2 + a])); this.spray[i].to(at, .707 * sp * spl(L.spray)); this.tear[i].to(at, .707 * tears * spl(L.tear) * (1 + .22 * n[4 + a])); }
        if (inn) { const p = q * (1 + .12 * n[14 + (i & 1)]), z = Math.min(wets, 2); if (i & 1) { sideR += p; wetR += z; } else { sideL += p; wetL += z; } } bump += x[C.shake + i];
        // ---- piano: un diente cada medio metro; acera: una baldosa cada 40 cm
        const place = i & 1 ? BUS.inR : BUS.inL, car = BUS.wheel + i; if (kerb > .5 && v > .4) { this.tooth[i] += v * DT / .5; while (this.tooth[i] >= 1) { this.tooth[i] -= 1; const g = Math.pow(ld, .6) * r.range(.75, 1.15) * Math.min(1.25, .45 + v / 24); this.play('diente', place, g * spl(L.inKerb), car, g * spl(L.kerb), this.tooth[i] / Math.max(v / .5, 1e-3) * -SR + BLOCK); } }
        if (walk > .5 && v > .4) { this.tile[i] += v * DT / .4; while (this.tile[i] >= 1) { this.tile[i] -= 1; const g = Math.pow(ld, .6) * r.range(.5, 1.1) * Math.min(1.2, .4 + v / 20); this.play('baldosa', place, g * spl(L.inWalk), car, g * spl(L.walk), r.next() * BLOCK); } }
        // ---- la pintura de la calzada levanta dos o tres milímetros: un toque al subir y otro al bajar
        const on = raya > .5 ? 1 : 0; if (on !== this.line[i]) { this.line[i] = on; if (v > 1.5 && c > .5) { const g = Math.min(1, .25 + v / 30) * r.range(.7, 1.1); this.play('canto', place, g * spl(L.inEdge - 9), car, g * spl(L.edge - 11)); } }
        // ---- arenilla suelta contra los bajos, muy de vez en cuando
        if (c > .5) for (let k = r.poisson(DT * v * (.05 + .5 * walk)); k > 0; k--) { const g = Math.min((Math.pow(1 - r.next(), -.55) - 1) * .3 + .05, 1.2) * Math.min(1, v / 25); this.play('china', place, g * spl(56), car, g * spl(80), r.next() * BLOCK); }
      }
      if (out) {
        // los tacos del dibujo: una nota ancha que sube con la velocidad
        const f = v / .0285, P = this.tread[a], h = this.bus[BUS.tone], z = roll * .5 * pRoll * spl(L.tread) * sst(120, 400, f); P.next(); if (f < 9000) { P.add(0, f, z, h, at); P.add(1, 2 * f, .4 * z, h, at); }
        this.squeal[a].add(cry * .5 * spl(L.squeal), slide, load, n[4 + a], h, at);
      }
      if (inn) { this.inSqueal[a].add(cry * .5 * spl(L.inSqueal), slide, load, n[4 + a], this.bus[BUS.inC], at); this.inTear[a].to(at, tear * .5 * spl(L.inTear) * (1 + .2 * n[4 + a])); this.inSpray[a].to(at, spray * .5 * spl(L.inSpray)); }
    }
    // ---- dentro: lo que sube por las ruedas, el silbo del agua, el climatizador
    if (inn) {
      const b = pBoom * spl(L.boom) * more, g = pGrain * spl(L.grain) * more, h = pHiss * spl(L.hiss) * more, rough = 1 + .8 * Math.min(bump * .25, 1); this.boom[0].to(at, .5 * sideL * b * rough); this.boom[1].to(at, .5 * sideR * b * rough); this.grain[0].to(at, .5 * sideL * g); this.grain[1].to(at, .5 * sideR * g); this.hiss[0].to(at, .5 * wetL * h); this.hiss[1].to(at, .5 * wetR * h); this.fan.to(at, spl(L.fan));
      this.inDisc.to(at, x[C.disc] * spl(L.inDisc));
    }
    if (out) this.disc.to(at, x[C.disc] * spl(L.disc));
    // ---- ABS: la bomba da golpes seguidos
    if (x[C.abs] > .12 && v > .8) { this.pump += DT * 17 * (1 + .2 * n[4]); if (this.pump >= 1) { this.pump -= 1; const g = (.5 + .5 * x[C.abs]) * r.range(.8, 1.1); this.play('bomba', BUS.inC, g * spl(L.inAbs), BUS.body, g * spl(L.abs)); } } else this.pump = .9;
    // ---- viento: dentro, desde 60 km/h y por los pilares; fuera, solo si el micrófono va con el coche
    const gale = speed(v, V100, 60) * sst(13, 23, v);
    if (inn) { const g = gale * spl(L.wind) * (old ? db(ANTES.wind) : 1); this.wind[0].to(at, .62 * g * Math.exp(.16 * n[6] + .07 * n[7])); this.wind[1].to(at, .62 * g * Math.exp(.16 * n[8] + .07 * n[9])); this.wind[2].to(at, .55 * g * Math.exp(.12 * n[7])); this.wind[3].to(at, .55 * g * Math.exp(.12 * n[7])); this.gust[0].to(at, 0); this.gust[1].to(at, 0); }
    else { const d = Math.hypot(x[C.lx], x[C.ly]), g = x[C.still] > .5 ? 0 : speed(v, V100, 44) * sst(8, 20, v) * spl(L.gust) / Math.pow((d + 2.6) / 1.3, 1.15); this.gust[0].to(at, g * Math.exp(.28 * n[6] + .12 * n[7])); this.gust[1].to(at, g * Math.exp(.28 * n[8] + .12 * n[9])); }
    this.town(x, at, v, inn, out); for (const t of this.tapes) t.skip();
  }

  /** La ciudad de noche: rumor lejano, algún coche que pasa a varias calles, el mar en el paseo, gotas que caen. Con el coche deprisa se tapa sola. */
  private town(x: Float64Array, at: number, v: number, inn: boolean, out: boolean) {
    const n = this.n.v, r = this.r, L = LOUD, q = this.rain0 += (x[C.rain] - this.rain0) * .01, hush = inn && !out ? spl(94 - 15) : 1, t = x[C.traffic]; this.calm += ((v < 3 ? 1 : 0) - this.calm) * .001;
    for (let k = 0; k < 2; k++) this.rumble[k].to(at, hush * t * spl(L.rumble) * (1 + .22 * n[10 + k]));
    // coches lejanos
    let l = 0, m = 0; for (const f of this.far) { f.left -= DT; if (f.left <= 0) { if (f.to === 0) { f.to = 1; f.long = f.left = r.range(5, 9); f.side = r.next() < .5 ? -1 : 1; f.loud = r.range(.3, 1) * t; } else { f.to = 0; f.left = r.range(5, 16); } } if (f.to) { const u = 1 - f.left / f.long, e = Math.pow(Math.sin(Math.PI * u), 2) * f.loud, p = f.side * (1 - 2 * u) * .8; l += e * Math.sqrt(.5 - .5 * p); m += e * Math.sqrt(.5 + .5 * p); } }
    this.pass[0].to(at, hush * l * spl(L.pass)); this.pass[1].to(at, hush * m * spl(L.pass));
    // el mar: cada ola crece, rompe y se retira; dos series que no van a la vez
    const sea = x[C.sea]; let swell = 0, foam = 0; for (let k = 0; k < 2; k++) { this.wave[k] += DT / this.swell[k]; if (this.wave[k] >= 1) { this.wave[k] -= 1; this.swell[k] = r.range(6.5, 11.5); } const u = this.wave[k], up = sst(0, .42, u) * (1 - sst(.42, .80, u)), back = sst(.36, .48, u) * Math.pow(1 - sst(.44, 1, u), 1.3); swell += .55 * up; foam += (k ? .6 : .8) * back; }
    const pan = clamp(x[C.seaSide] * (x[C.rx] * x[C.alongC] - x[C.ry] * x[C.alongS]), -1, 1), a = Math.sqrt(.5 - .38 * pan), b = Math.sqrt(.5 + .38 * pan), g = 1.3 * sea * hush, s = (.35 + swell) * spl(L.sea) * (1 + .15 * n[12]), e = (.12 + foam) * spl(L.foam); this.sea[0].to(at, g * a * s); this.sea[1].to(at, g * b * s); this.foam[0].to(at, g * a * e); this.foam[1].to(at, g * b * e);
    // lluvia, por si algún día llueve, y gotas sueltas de cornisas y árboles
    for (let k = 0; k < 2; k++) this.rain[k].to(at, q > .001 ? hush * q * spl(L.rain) : 0); if (inn) { this.roof.to(at, q > .001 ? Math.sqrt(q) * spl(L.roof) : 0); this.rub.to(at, x[C.wiper] > .01 ? Math.pow(x[C.wiper], 1.2) * spl(L.wiper) * (1 + .1 * n[16]) : 0); for (let k = r.poisson(140 * q * DT); k > 0; k--) this.play('gota', BUS.inC, r.lognormal(-.6, .6) * spl(L.roof), 0, 0, r.next() * BLOCK); }
    if (out) for (let k = r.poisson((.9 * this.calm + 40 * q) * DT * (1 - .8 * sea)); k > 0; k--) { const g2 = Math.min(r.lognormal(-1, .7), 1.6) * spl(L.drip), p = r.range(-.9, .9), set = this.K.gota, i = r.int(set.count), late = r.next() * BLOCK; this.s.play(set, i, BUS.cityL, g2 * Math.sqrt(1 - p), late); this.s.play(set, i, BUS.cityR, g2 * Math.sqrt(1 + p), late); }
  }
}
