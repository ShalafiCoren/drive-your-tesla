/** Control de estabilidad: compara lo que gira el coche con lo que pide el volante. Si la cola se va, frena la rueda delantera de fuera; si el morro se abre, la trasera de dentro; y quita empuje.
 *  `track` 0 … 1 lo va soltando (modo Pista): con 1 no hace nada. Trabaja 120 veces por segundo, como un ABS de verdad. */
import type { Car } from './car.ts';
import { DT, G, type CarParams } from './params.ts';
import { atan2, exp, tan } from './num.ts';
import { slipFor } from './tyre.ts';

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const ESC = {
  /** m/s desde los que trabaja del todo */
  slow: 4, fast: 8,
  /** lo que se deja sin tocar: rad/s de giro de más (y parte de lo que se pide) y de menos; ángulo de deriva trasera, rad */
  over: .085, share: .15, under: .13, slip: .085, /** retraso normal del coche entre volante y giro, s; y la deriva que tiene que haber para creer que la cola se va, rad */ lag: .13, tail: [.03, .07],
  /** par de freno por rad/s de error y por rad de deriva, y tope, N m: rueda delantera de fuera y trasera de dentro */
  front: 9500, drift: 14000, frontMost: 2300, rear: 3600, rearMost: 800,
  /** cuánto empuje quita, por rad/s y por rad */
  cut: 3.2, cutSlip: 6,
};
const EVERY = 4, H = DT * EVERY;

export class Stability {
  /** freno extra por rueda, N m; parte del empuje que quita; 0 … 1 para el testigo */
  readonly brake = new Float64Array(4); cut = 0; work = 0;
  private want = 0; private tick = 0; private light = 0; private of: CarParams | null = null; private char2 = 1000;
  /** Velocidad característica al cuadrado: lo que subvira este coche con sus neumáticos, a un tercio de su agarre. */
  private fit(p: CarParams) { const [a, b] = p.tyre, k = (t: typeof a) => slipFor(.35, t.shape) * t.peakY / (.35 * t.muY); this.of = p; this.char2 = p.wheelbase * G / Math.max(k(a) - k(b), .002); }
  reset() { this.brake.fill(0); this.cut = this.work = this.want = this.tick = this.light = 0; }

  /** track 0 … 1; hand = freno de mano echado: quien lo usa quiere que la cola salga. */
  step(c: Car, track: number, hand: number) {
    if (this.tick++ % EVERY) return; const p = c.p, v = c.speed, b = this.brake, off = clamp(track * 1.25, 0, 1), on = (1 - off) * sst(ESC.slow, ESC.fast, v) * (hand > .2 ? 0 : 1) * (c.air > .03 ? 0 : 1);
    if (on <= 0) { b.fill(0); this.cut += -this.cut * .2; this.light += -this.light * .2; this.work = this.light; this.want = -c.rot[2]; return; }
    if (p !== this.of) this.fit(p); const r = -c.rot[2], V = Math.max(v, 3), grip = Math.max(c.muY * .97, .15) * G, most = grip / V, ask = V * tan(c.steerNow) / (p.wheelbase * (1 + V * V / this.char2)); this.want += (clamp(ask, -most, most) - this.want) * (1 - exp(-H / ESC.lag));
    // deriva del eje trasero: + = el morro mira a la derecha de por donde va
    const side = r < 0 ? -1 : 1, e = r - this.want, tail = atan2(r * (p.cgY - p.yRear) - c.sideSpeed, V), swing = Math.max(0, Math.abs(tail) - ESC.slip * (1 + 1.5 * off)), over = Math.max(0, e * side - ESC.over * (1 + 3 * off) - ESC.share * Math.abs(this.want)) * sst(ESC.tail[0], ESC.tail[1], tail * side), goal = this.want < 0 ? -1 : 1, under = Math.max(0, -e * goal - ESC.under - .05 * Math.abs(this.want));
    b.fill(0); const spin = Math.sign(tail) || side, front = on * Math.min(ESC.front * over + ESC.drift * swing, ESC.frontMost), out = swing > 0 ? spin : side; b[out > 0 ? 0 : 1] = front; b[out > 0 ? 2 : 3] = front * .22;
    if (under > 0 && over === 0 && swing === 0) b[goal > 0 ? 3 : 2] = on * Math.min(ESC.rear * under, ESC.rearMost);
    const cut = on * clamp(ESC.cut * over + ESC.cutSlip * swing + 1.1 * under, 0, 1); this.cut += (cut - this.cut) * (cut > this.cut ? .5 : .12); this.light += (clamp(front / 900 + b[goal > 0 ? 3 : 2] / 900 + this.cut * .6, 0, 1) - this.light) * .25; this.work = this.light;
  }
}
