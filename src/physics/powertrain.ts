/** El tren eléctrico: batería, uno o dos motores con una sola marcha, regeneración, frenos, control de tracción y ABS.
 *
 *  Como en el original, ruedas, neumático y frenos se resuelven juntos en cada paso de 1/480 s. En cada eje hay tres masas que giran (dos ruedas y el rotor, unidos por un diferencial abierto) y varios topes: el par del motor, que
 *  no puede pasar de una velocidad de rueda (control de tracción), y los frenos, que son rozamiento y solo pueden acercar la rueda a la velocidad que toca (cero, o la del ABS). El bucle los resuelve a la vez, así que una rueda bloqueada,
 *  un coche parado en cuesta o una rueda en el aire no necesitan casos aparte y nada se pone a oscilar.
 *
 *  Signos: par, fuerza y velocidad son + hacia delante. */
import type { Settings } from '../types.ts';
import { ACCEL, CAR, DT, G, type AccelSet, type CarParams, type MotorSet } from './params.ts';
import { exp, pow } from './num.ts';

const RPM = 30 / Math.PI, clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const table = (t: number[][], x: number) => { let i = 1; while (i < t.length - 1 && x > t[i][0]) i++; const a = t[i - 1], b = t[i]; return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1); };

/** Regeneración según la carga: con la batería casi llena no cabe más [manual]; el corte en 92 % es de los registros de los dueños (docs). */
const TAKE = [[0, 1], [.92, 1], [.96, .55], [1, .12]];
/** Parada con un pedal: m/s por debajo de los que la frenada se va soltando, y la que queda al llegar a cero; velocidad de «avanzar», m/s. */
const STOP = { soft: 2.9, last: .55, creep: 1.55, still: .10 };
/** Segundos: soltar el par, meter la regeneración, apretar y soltar el freno de estar parado. */
const TIME = { off: .09, regen: .32, clamp: .10, free: .09 };
/** Deslizamiento que dejan las ayudas, en partes del mejor del neumático, más un poco de m/s para poder arrancar. */
const SLIP = { drive: .88, driveMs: .32, regen: .62, regenMs: .20, abs: 1.0, absMs: .12 };
/** Freno que aprieta el control de tracción a la rueda que patina sola (el diferencial es abierto), N m. */
const TC_BRAKE = 1400;
/** Freno de estar parado, N m por rueda. */
const HOLD = 1100;
/** Consumo de prueba para la autonomía: metros que tarda en creerse la conducción de ahora. */
const RANGE_WINDOW = 9000;

export class Powertrain {
  p: CarParams; accel: Settings['accel'] = 'estandar'; stop: Settings['stop'] = 'mantener'; /** 0 = todas las ayudas … 1 = modo Pista */ track = 0;
  /** 1 D, 0 N, −1 R */
  gear = 1;
  /** pedal derecho 0 … 1, y 1 = motor desconectado (en la línea de salida) */
  throttle = 0; clutch = 0;
  /** carga 0 … 1; vatios de la batería (+ gasta); Wh/km de los últimos kilómetros */
  soc = .9; power = 0; use = 150;
  /** par de cada motor, N m en su eje, y su parte del máximo; vueltas, rad/s: delante, detrás */
  readonly torque = new Float64Array(2); readonly share = new Float64Array(2); readonly w = new Float64Array(2);
  /** 0 … 1: regeneración que se usa, freno de estar parado, control de tracción, ABS */
  regen = 0; hold = 0; tc = 0; abs = 0;
  /** frenada que hacen ahora los motores y los discos sin que nadie pise, m/s² */
  pull = 0;
  /** Lo que el coche deja aquí en cada paso, por rueda: velocidad de giro (se cambia), par del suelo, freno de disco con ABS, freno sin ABS (de mano), velocidad del suelo a lo largo, mejor deslizamiento y parte del agarre que ya gasta de lado. */
  readonly wheel = new Float64Array(4); readonly road = new Float64Array(4); readonly brake = new Float64Array(4); readonly lock = new Float64Array(4); readonly vx = new Float64Array(4); readonly peak = new Float64Array(4).fill(.1); readonly side = new Float64Array(4);
  /** par de freno que ha hecho cada rueda, N m */
  readonly braked = new Float64Array(4);

  private F = 0; private shock = 0; private spill = 0; private cap = new Float64Array(2); private P1 = new Float64Array(4); private P2 = new Float64Array(4); private P3 = new Float64Array(4); private Q = new Float64Array(2); private fill = 0; private mass = 1900; /** masa que hay que frenar o acelerar, con lo que giran ruedas y rotores */ private inertial = 2000;

  constructor(p: CarParams = CAR) { this.p = p; this.fit(p); }
  /** Otra versión del coche; la carga de la batería se queda. */
  fit(p: CarParams) { this.p = p; this.mass = p.bodyMass + 4 * p.cornerMass; let J = 4 * p.wheelInertia; for (const m of p.motors) if (m) J += m.inertia * p.ratio * p.ratio; this.inertial = this.mass + J / (p.tyreR * p.tyreR); this.use = p.use; }
  /** Batería a esta carga y consumo de referencia, como recién salido de casa. */
  charge(soc = .9) { this.soc = clamp(soc, 0, 1); this.use = this.p.use; }
  /** El coche se ha puesto en otro sitio, parado o a la velocidad v. La batería sigue como estaba. */
  reset(v = 0, gear = 1) { this.gear = gear; this.throttle = this.clutch = this.F = this.shock = this.spill = this.power = this.regen = this.tc = this.abs = this.pull = this.fill = 0; this.hold = Math.abs(v) < STOP.still ? 1 : 0; this.wheel.fill(v / this.p.tyreR); for (const a of [this.torque, this.share, this.P1, this.P2, this.P3, this.Q, this.braked]) a.fill(0); this.w.fill(v / this.p.tyreR * this.p.ratio); }

  /** vueltas por minuto del motor trasero */
  get rpm() { return Math.abs(this.w[1]) * RPM; }
  /** nunca: una sola marcha */
  get shifting() { return false; }
  get limiter() { return false; }
  /** kilómetros que quedan */
  get range() { return this.soc * this.p.energy / clamp(this.use, this.p.use * .72, this.p.use * 2.6); }
  /** kW más altos que puede dar y recuperar */
  get powerMax() { let P = 0; for (const m of this.p.motors) if (m) P += m.power; return P / 930; } get regenMax() { return this.p.regenPower / 1000; }

  /** Pone D (1), N (0) o R (−1). Con el coche en marcha no cambia de sentido, como el de verdad por encima de 8 km/h. */
  shift(dir: number, to = clamp(this.gear + dir, -1, 1)): boolean { if (to === this.gear) return false; const v = (this.wheel[2] + this.wheel[3]) * .5 * this.p.tyreR; if (to * v < -2.2) return false; this.gear = to; this.F = 0; return true; }
  /** Un golpe fuerte: el motor se desconecta estos segundos. */
  stun(sec: number) { this.shock = Math.max(this.shock, sec); }

  /** velocidad de la que no pasa, m/s: la pone quien quiera ir con límite */ top = Infinity;

  // ---------------------------------------------------------------- lo que puede dar
  private get set(): AccelSet { return ACCEL[this.p.coche][this.p.version][this.accel]; }
  /** Par máximo de un motor a w rad/s: constante hasta la velocidad base, luego potencia constante, y al final cae. La esquina es algo redonda. */
  private limit(m: MotorSet, w: number): number { const q = Math.abs(w), top = this.p.vmax / this.p.tyreR * this.p.ratio, P = m.power * (1 - m.drop * clamp((q - m.from) / (top - m.from), 0, 1.4)); let x = m.torque * q / P; x *= x; x *= x; x *= x; x *= x; return m.torque / Math.sqrt(Math.sqrt(Math.sqrt(Math.sqrt(1 + x)))); }
  /** Fuerza que cada eje puede empujar a v m/s, N, con estos ajustes y esta batería. */
  private able(v: number) {
    const p = this.p, s = this.set, w = v / p.tyreR * p.ratio, k = p.ratio * p.efficiency / p.tyreR; let sum = 0, P = 0; for (let a = 0; a < 2; a++) { const m = p.motors[a]; this.cap[a] = m ? Math.min(this.limit(m, w), m.torque * s.share) * k : 0; sum += this.cap[a]; if (m) P += m.power; }
    const most = Math.min(s.power, P * table(p.give, this.soc)) * p.efficiency / Math.max(Math.abs(v), .1), end = v >= 0 ? clamp((Math.min(p.vmax, this.top) + .35 - v) / .9, 0, 1) : 1, f = Math.min(1, most / Math.max(sum, 1)) * end; this.cap[0] *= f; this.cap[1] *= f;
  }
  /** Lo más que empujan ahora los motores a v m/s, N. */
  most(v: number) { this.able(v); return this.cap[0] + this.cap[1]; }
  /** Resistencia al avance en llano, N. */
  drag(v: number) { const p = this.p, q = Math.abs(v); return this.mass * G * (p.roll + p.rollV * q) + p.drag * v * v; }
  /** Fuerza de los motores al soltar del todo, N: la que falta para la frenada objetivo, hasta donde llegan batería y motores. */
  private coast(v: number): number {
    const p = this.p; if (v <= 0) return 0; const hold = this.stop === 'mantener', a = hold ? (v < STOP.soft ? STOP.last + (p.regenPull - STOP.last) * v / STOP.soft : p.regenPull * (1 - .06 * clamp((v - 14) / 20, 0, 1))) : p.regenPull * sst(STOP.creep, STOP.creep + 3.2, v), want = Math.max(0, this.inertial * a - this.drag(v)), can = Math.min(want, p.regenPower / .93 / Math.max(v, 1));
    const now = Math.min(want, p.regenPower * table(TAKE, this.soc) / .93 / Math.max(v, 1)); this.fill = can - now; return now;
  }
  /** Punto del pedal en el que el coche rueda solo: ni empuja ni frena. */
  neutral(v: number) { return .045 + .10 * clamp(Math.abs(v) / 30, 0, 1); }
  /** Al revés: pedales que dan la fuerza F (N, + = empuja) a v m/s. Para el conductor automático. */
  pedals(F: number, v: number, out: { gas: number; brake: number }) {
    const n = this.neutral(v); this.able(v); const most = this.cap[0] + this.cap[1]; out.brake = 0;
    if (F >= 0) { out.gas = n + (1 - n) * pow(clamp(F / Math.max(most, 1), 0, 1), 1 / this.set.curve); return; } const r = this.coast(v); if (-F <= r) { out.gas = n * (1 + F / Math.max(r, 1)); return; }
    out.gas = 0; const p = this.p; out.brake = clamp((-F - r) * p.tyreR / (2 * (p.brakeFront + p.brakeRear)), 0, 1);
  }

  // ---------------------------------------------------------------- un paso
  /** foot = pedal derecho, clutch = 1 motor suelto, v = velocidad del coche a lo largo, cut = parte del empuje que quita el control de estabilidad, press = pedal del freno. */
  step(foot: number, clutch: number, v: number, cut: number, press: number) {
    const p = this.p, dt = DT, R = p.tyreR, k = p.ratio, dir = this.gear, W = this.wheel, S = this.set, T2 = this.track * this.track; this.throttle += (foot - this.throttle) * (1 - exp(-dt / .010)); this.clutch = clutch; this.shock -= dt;
    const on = dir !== 0 && clutch < .5 && this.shock <= 0, vd = v * (dir || 1), n = this.neutral(vd), gas = this.throttle > n + .004, x = clamp((this.throttle - n) / (1 - n), 0, 1);
    // ---- fuerza que se pide, en el sentido de la marcha
    let want = 0; this.fill = 0; this.able(Math.max(vd, 0)); let most = this.cap[0] + this.cap[1];
    if (on) {
      if (dir < 0) { const f = .42 * clamp((p.vmaxReverse - vd) / 1.2, 0, 1); this.cap[0] *= f; this.cap[1] *= f; most *= f; }
      if (gas) { want = most * pow(x, S.curve) * (1 - cut) * (1 - sst(.04, .35, press) * (1 - T2)); if (vd > this.top + .4) want = -Math.min(this.coast(vd), (vd - this.top - .4) * this.mass) /* se pasa del límite: retiene */; } else { want = -this.coast(vd) * (1 - this.throttle / n); this.fill *= 1 - this.throttle / n; if (this.stop === 'avanzar' && press < .02 && vd < STOP.creep) want = clamp((STOP.creep - vd) * this.mass * 1.1, 0, this.mass * .8) * (1 - x); }
    }
    // el par sube y baja con su rampa: sin tirón al entrar, al soltar ni al pasar de empujar a frenar
    { const big = Math.max(most, this.mass * 3), rate = want > this.F ? (this.F < 0 ? this.mass * p.regenPull / .14 : big / S.rise) : this.F > 0 ? Math.max(big, this.F) / TIME.off : this.mass * p.regenPull / TIME.regen; this.F += clamp(want - this.F, -rate * dt, rate * dt); }
    // ---- parado: los discos sujetan el coche hasta que se pisa
    const rest = !gas && Math.abs(v) < STOP.still && (dir === 0 ? press > .02 : this.stop === 'mantener' || press > .02); this.hold = clamp(this.hold + (rest ? dt / TIME.clamp : gas || Math.abs(v) > .6 ? -dt / TIME.free : 0), 0, 1); const held = this.hold * HOLD, F = this.F * dir;
    // ---- reparto: poco pedal, solo detrás (gasta menos); a fondo, cada motor lo suyo; en Pista, más detrás
    let f0 = 0; if (p.motors[0]) { const all = most + 1; f0 = this.F > 0 ? this.cap[0] / all * sst(.03, .42, this.F / all) : .34; if (this.F > 0) { f0 = Math.max(f0, 1 - this.cap[1] / this.F); f0 += (Math.max(f0, .52) - f0) * this.spill; f0 *= 1 - .62 * this.track; f0 = Math.min(f0, this.cap[0] / Math.max(this.F, 1)); } }

    // ---- cada eje: dos ruedas y un rotor
    let mech = 0, loss = 0, asked = 0, given = 0, slack = 0, demand = 0, used = 0;
    for (let a = 0; a < 2; a++) {
      const L = 2 * a, M = L + 1, m = p.motors[a], Jw = p.wheelInertia, Jr = m ? m.inertia * k * k : 0, det = Jw * (Jw + Jr / 2), A = (Jw + Jr / 4) / det, B = -(Jr / 4) / det, K = 1 / (Jw + Jr / 2), rd = this.road; let wl = W[L] + dt * (A * rd[L] + B * rd[M]), wr = W[M] + dt * (A * rd[M] + B * rd[L]);
      // lo que piden los pedales a este eje, por rueda (impulso, N m s)
      let q0 = m ? F * (a ? 1 - f0 : f0) * R / 2 * dt : 0; if (a && this.lock[L] + this.lock[M] > 200) q0 = 0; const push = q0 >= 0 ? 1 : -1, brakes = q0 * v < 0 && this.F <= 0;
      // hasta qué velocidad de rueda deja empujar o retener el control de tracción
      let lim = 0, hiL = 0, hiR = 0; for (let i = L; i <= M; i++) { const u = this.vx[i], room = Math.sqrt(Math.max(.10, 1 - Math.min(this.side[i], 1) ** 2)), s = brakes ? SLIP.regen * this.peak[i] * room : SLIP.drive * this.peak[i] * room * (1 + T2) + .85 * T2, ms = brakes ? SLIP.regenMs : SLIP.driveMs + 2.5 * T2; let w = (u + push * (Math.abs(u) * s + ms)) / R; if (brakes) w = push < 0 ? Math.max(0, w) : Math.min(0, w); lim += w / 2; if (i === L) hiL = w; else hiR = w; }
      const ab = (i: number) => { const u = this.vx[i], room = Math.sqrt(Math.max(.16, 1 - .75 * Math.min(this.side[i], 1) ** 2)), w = Math.max(0, Math.abs(u) * (1 - SLIP.abs * this.peak[i] * room) - SLIP.absMs) / R; return u < 0 ? -w : w; }, tL = ab(L), tR = ab(M);
      const share = a ? .4 : .6, extra = this.fill * share * R / 2 * (on ? 1 : 0), bL = (this.brake[L] + extra) * dt, bR = (this.brake[M] + extra) * dt, hL = (this.lock[L] + held) * dt, hR = (this.lock[M] + held) * dt, tc = m && !brakes && q0 !== 0 ? TC_BRAKE * (1 - .7 * T2) * dt : 0;
      // un freno solo quita giro: lleva la rueda hacia cero y el ABS lo suelta al llegar a `goal`
      const brake = (P: number, w: number, goal: number, b: number) => { const w0 = w + P * A; return clamp((w0 - clamp(w0, Math.min(goal, 0), Math.max(goal, 0))) / A, -b, b); };
      let Q = 0, a1 = this.P1[L], b1 = this.P1[M], a2 = this.P2[L], b2 = this.P2[M], a3 = this.P3[L], b3 = this.P3[M]; a1 = clamp(a1, -bL, bL); b1 = clamp(b1, -bR, bR); a2 = clamp(a2, -hL, hL); b2 = clamp(b2, -hR, hR); a3 = clamp(a3, -tc, tc); b3 = clamp(b3, -tc, tc); { const x1 = a1 + a2 + a3, y1 = b1 + b2 + b3; wl -= x1 * A + y1 * B; wr -= y1 * A + x1 * B; }
      for (let it = 0; it < 6; it++) {
        if (q0 !== 0) { const base = (wl + wr) / 2 - Q * K, q = push > 0 ? Math.min(q0, Math.max((lim - base) / K, 0)) : Math.max(q0, Math.min((lim - base) / K, 0)), d = q - Q; wl += d * K; wr += d * K; Q = q; }
        let y = brake(a1, wl, tL, bL), d = y - a1; a1 = y; wl -= d * A; wr -= d * B; y = brake(b1, wr, tR, bR); d = y - b1; b1 = y; wr -= d * A; wl -= d * B;
        if (hL > 0) { y = clamp(a2 + wl / A, -hL, hL); d = y - a2; a2 = y; wl -= d * A; wr -= d * B; } if (hR > 0) { y = clamp(b2 + wr / A, -hR, hR); d = y - b2; b2 = y; wr -= d * A; wl -= d * B; }
        if (tc > 0) { y = a3 + (wl - hiL) / A; y = push > 0 ? clamp(y, 0, tc) : clamp(y, -tc, 0); d = y - a3; a3 = y; wl -= d * A; wr -= d * B; y = b3 + (wr - hiR) / A; y = push > 0 ? clamp(y, 0, tc) : clamp(y, -tc, 0); d = y - b3; b3 = y; wr -= d * A; wl -= d * B; }
      }
      W[L] = wl; W[M] = wr; this.P1[L] = a1; this.P1[M] = b1; this.P2[L] = a2; this.P2[M] = b2; this.P3[L] = a3; this.P3[M] = b3; this.braked[L] = (a1 + a2 + a3) / dt; this.braked[M] = (b1 + b2 + b3) / dt;
      asked += Math.abs(q0); given += Math.abs(Q); if (a && q0 !== 0 && !brakes) slack = 1 - Q / q0; for (let i = L; i <= M; i++) { const b = i === L ? bL : bR, y = Math.abs(i === L ? a1 : b1); if (b > 60 * dt && Math.abs(this.vx[i]) > 1.2) { demand += b; used += Math.max(y, 0); } }
      // ---- lo que cuesta en la batería
      const wm = this.w[a] = (wl + wr) / 2 * k; if (m) { const Tw = 2 * Q / dt, T = Tw * wm >= 0 ? Tw / (k * p.efficiency) : Tw * p.efficiency / k, c = Math.abs(wm); this.torque[a] = T; this.share[a] = T / m.torque; const P = T * wm; mech += P; loss += .13 * m.power / (m.torque * m.torque) * T * T + (Math.abs(T) > .5 || a ? .30 * c + .00022 * c * c + 45 : 15) + .008 * Math.abs(P); } else { this.torque[a] = this.share[a] = 0; }
    }
    this.spill += (clamp(slack * 1.6, 0, 1) - this.spill) * (1 - exp(-dt / .05)); const ease = 1 - exp(-dt / .03), cutBy = asked > 1e-6 && this.F > 0 ? 1 - given / asked : 0; this.tc += (clamp(cutBy * 1.3 + (this.P3[0] + this.P3[1] + this.P3[2] + this.P3[3]) / dt / 900, 0, 1) - this.tc) * ease; this.abs += ((demand > 0 ? clamp((1 - used / demand) * 1.5, 0, 1) : 0) - this.abs) * ease;
    const P = this.power = mech + loss + p.aux; this.regen += (clamp(-mech / p.regenPower, 0, 1) - this.regen) * ease; this.pull = this.F < 0 ? (-this.F + this.fill) / this.mass : 0;
    // ---- carga y autonomía: el consumo se va creyendo lo que pasa en los últimos kilómetros
    const wh = P * dt / 3600, dx = Math.abs(v) * dt; this.soc = clamp(this.soc - wh / p.energy, 0, 1); this.use = Math.max(0, this.use * (1 - dx / RANGE_WINDOW) + wh / RANGE_WINDOW * 1000);
  }
}
