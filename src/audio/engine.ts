/** Lo que suena de un coche eléctrico: los engranajes, el motor, el inversor y el altavoz que avisa a los peatones.
 *
 *  Un motor eléctrico silba en múltiplos exactos de su giro (órdenes). El reductor del Model 3 lleva 31 dientes contra 81 y 24 contra 83 (31 y 9,185 por vuelta del motor), y el motor trasero 6 polos y 54 ranuras (6, 12, 18, 36 y 54).
 *  Con par el silbido sube; al regenerar trabajan las otras caras de los dientes y cambia de color. Al subir de velocidad cada orden cruza las resonancias de la carcasa: por eso crece y se apaga por el camino en vez de ser una sirena.
 *  El aviso a peatones es un acorde de mi menor que sube de tono con la velocidad; sus volúmenes son los medidos por la NHTSA en un Model 3. Fuentes en docs/sonido.md. */
import { BLOCK, clamp, clip01, db, FRAME, Partials, Slow, sst } from './dsp.ts';
import { C } from './controls.ts';

/** De dB en el aire (SPL) a volumen de las señales: 94 dB = 1. Toda la mezcla de fuera está en dB medidos a un metro. */
export const spl = (q: number) => db(q - 94);

/** Orden (veces por vuelta del motor) y dB contra el silbido más fuerte: sin par, con todo el par, regenerando a tope. */
const EJE2 = 31 / 81, REAR = [
  // engranajes: primera pareja, con el giro de su eje a los lados, y segunda pareja
  [31, -13, 0, -3], [62, -25, -9, -12], [93, -35, -18, -22], [31 - EJE2, -30, -17, -15], [31 + EJE2, -30, -16, -18],
  [24 * EJE2, -15, -5, -2], [48 * EJE2, -20, -8, -5], [72 * EJE2, -27, -14, -11], [96 * EJE2, -34, -20, -17],
  // motor: polos y ranuras
  [6, -30, -15, -16], [12, -30, -16, -16], [18, -21, -6, -8], [36, -27, -12, -12], [54, -26, -11, -13],
], FRONT = [[31, -15, -2, -5], [62, -28, -13, -14], [24 * EJE2, -17, -7, -4], [48 * EJE2, -22, -10, -7], [72 * EJE2, -30, -17, -14], [4, -34, -18, -20], [36, -30, -14, -16], [44, -31, -16, -17]];
/** Resonancias de carcasa y carrocería: Hz, dB, anchura. Fuera y dentro. */
const OUT = [[430, 4, 160], [760, -5, 200], [1150, 6, 260], [1720, -5, 330], [2350, 5, 520], [3150, -4, 500], [3900, 4, 800], [5600, -4, 900]], IN = [[180, 3, 70], [330, 5, 110], [560, -4, 150], [840, 5, 190], [1250, -4, 260], [1800, 3, 380]];
const body = (f: number, t: number[][], from: number, to: number, fall: number) => { let q = f < from ? -9 * Math.log2(from / Math.max(f, 20)) : f > to ? -fall * Math.log2(f / to) : 0; for (const [f0, g, w] of t) q += g / (1 + ((f - f0) / w) ** 2); return q; };
/** dB a un metro del silbido más fuerte con todo el par y el motor a 6000 rpm; el de delante es más pequeño; lo mismo dentro del coche, ya en el oído. */
const LOUD = { rear: 72, front: 67, inside: 55 };

/** Notas del aviso: Hz con el coche parado, dB a 2 m con el coche parado y a 30 km/h (NHTSA, sin la parte de los neumáticos). */
const CHORD = [[246.9, 30, 34], [493.9, 54, 56], [587.3, 55, 62], [659.3, 57, 64], [784, 45, 59], [987.8, 48, 60], [1318.5, 43, 61], [1568, 37, 61], [1975.5, 38, 61], [2637, 31, 53]];
/** Marcha atrás: mi grave y mi agudo son los del informe; las de en medio, de una grabación. */
const BACK = [[329.6, 62, 63], [493.9, 42, 44], [587.3, 45, 47], [659.3, 48, 50], [784, 42, 44], [987.8, 48, 50], [1318.5, 52, 54]];
/** Cuánto sube de tono por km/h (la norma europea pide un 0,8 % o más; así cuadran las bandas del informe) y m/s entre los que se calla. */
const SHIFT = .0062, OFF = [8.6, 10.2];
/** Portadora del inversor, Hz: flojísima, solo despacio y con par. */
const CARRIER = 8600;

export class Motor {
  /** señales secas de este tramo: grupo trasero, delantero y altavoz del aviso, a un metro; y lo que llega dentro */
  readonly rear = new Float32Array(FRAME); readonly front = new Float32Array(FRAME); readonly horn = new Float32Array(FRAME); readonly inside = new Float32Array(FRAME);
  /** cuál de los dos mundos se oye */ cabin = false; outside = true;
  private r = new Partials(REAR.map((_, i) => 1.2 + .5 * (i % 4)), .72, 21); private f = new Partials(FRONT.map((_, i) => 1.4 + .5 * (i % 3)), .72, 22); private ri = new Partials(REAR.map((_, i) => 1.2 + .5 * (i % 4)), .72, 23); private fi = new Partials(FRONT.map((_, i) => 1.4 + .5 * (i % 3)), .72, 24);
  // cada nota del aviso son dos voces casi iguales: eso le da el aire de coro
  private c = new Partials([...CHORD, ...CHORD].map((_, i) => .35 + .05 * (i % 5)), .80, 25); private b = new Partials([...BACK, ...BACK].map((_, i) => .30 + .05 * (i % 5)), .80, 26); private w = new Partials([14, 14, 14], .4, 27); private slow = new Slow([.45, .38, 2.2, 1.6], 28);
  private tq = [0, 0]; private on = 0; private go = 1; private back = 0; private t = 0;

  /** El coche se ha puesto en otro sitio. */
  snap(x: ArrayLike<number>) { this.tq[0] = x[C.torqueF]; this.tq[1] = x[C.torqueR]; }

  /** Una serie de órdenes: giro en vueltas por segundo, par −1 … 1. */
  private orders(P: Partials, T: number[][], turns: number, torque: number, level: number, res: number[][], inside: boolean, y: Float32Array, at: number) {
    const n = Math.abs(turns), load = Math.min(Math.abs(torque), 1), a = Math.pow(load, .6), k = torque >= 0 ? 2 : 3, up = level - (inside ? 5 * (1 - sst(.04, .5, load)) : 0) + 13 * Math.log10(Math.max(n, .5) / 100) - 9 * sst(170, 300, n), fade = sst(1.2, 7, n); P.next();
    for (let i = 0; i < T.length; i++) { const f = T[i][0] * n; if (f < 35 || f > 15000 || fade === 0) { P.add(i, Math.min(f, 15000), 0, y, at); continue; } const q = T[i][1] + (T[i][k] - T[i][1]) * a + up + (inside ? body(f, res, 160, 900, 7.5) : body(f, res, 320, 4600, 10)); P.add(i, f, fade * 1.414 * spl(q), y, at); }
  }

  /** Un bloque; `at` = 0 o BLOCK, la mitad del tramo. x = la fila de mandos al final del bloque. */
  block(x: Float64Array, at: number) {
    const end = at + BLOCK, v = x[C.speed], S = this.slow; S.next(); this.t += BLOCK / 48000; this.rear.fill(0, at, end); this.front.fill(0, at, end); this.horn.fill(0, at, end); this.inside.fill(0, at, end);
    // el par llega al oído con la inercia de la carcasa, 25 ms
    this.tq[0] += (x[C.torqueF] - this.tq[0]) * .10; this.tq[1] += (x[C.torqueR] - this.tq[1]) * .10; const [tf, tr] = this.tq;
    if (this.outside) { this.orders(this.r, REAR, x[C.turnsR], tr, LOUD.rear, OUT, false, this.rear, at); if (x[C.turnsF] > 0) this.orders(this.f, FRONT, x[C.turnsF], tf, LOUD.front, OUT, false, this.front, at); }
    if (this.cabin) { this.orders(this.ri, REAR, x[C.turnsR], tr, LOUD.inside, IN, true, this.inside, at); if (x[C.turnsF] > 0) this.orders(this.fi, FRONT, x[C.turnsF], tf, LOUD.inside - 3, IN, true, this.inside, at); }
    // ---- inversor
    { const a = (.12 * sst(.1, .8, v) + .88 * Math.max(Math.abs(tf), Math.abs(tr))) * (1 - sst(2.5, 7, v)), e = 3 * x[C.turnsR], y = this.outside ? this.rear : this.inside, g = 1.414 * spl(this.outside ? 47 : 26); this.w.next(); this.w.add(0, CARRIER, a * g, y, at); this.w.add(1, CARRIER - 2 * e - 40, .6 * a * g, y, at); this.w.add(2, CARRIER + 2 * e + 40, .6 * a * g, y, at); }
    // ---- aviso a peatones
    const kmh = v * 3.6, want = x[C.warn] * (1 - sst(OFF[0], OFF[1], v)), rev = x[C.gear] < -.5 ? 1 : 0; this.on += (want - this.on) * (want > this.on ? .012 : .008); this.back += (rev - this.back) * .02; if (this.on < 1e-4 && want === 0) this.on = 0; if (this.on === 0) return;
    const m = 1 + SHIFT * kmh, u = clip01(kmh / 30), n = CHORD.length, y = this.horn, s = S.v, fw = (1 - this.back) * this.on, bw = this.back * this.on, near = db(5.7) * 1.414 * .72;
    this.c.next(); if (fw > .001 || this.go > .001) for (let i = 0; i < n; i++) { const [f, a, b] = CHORD[i], g = fw * near * spl(a + (b - a) * u) * (1 + .14 * s[i & 1] + .05 * s[2 + (i & 1)]); this.c.add(i, f * m, g, y, at); this.c.add(n + i, f * m * 1.0021 + .25, .62 * g, y, at); } this.go = fw;
    this.b.next(); if (bw > .001) { const q = BACK.length; for (let i = 0; i < q; i++) { const [f, a, b] = BACK[i], beat = 1 + .55 * Math.sin(2 * Math.PI * (.52 * this.t + (i & 1 ? .5 : 0) + .07 * i)), g = bw * near * spl(a + (b - a) * u) * beat; this.b.add(i, f * (1 + .4 * SHIFT * kmh), g, y, at); this.b.add(q + i, f * (1 + .4 * SHIFT * kmh) * 1.0018 + .2, .6 * g, y, at); } }
  }
  /** Lo fuerte que está sonando el aviso, 0 … 1 (para la mezcla de dentro). */
  get warning() { return clamp(this.on, 0, 1); }
}
