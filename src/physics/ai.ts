/** Un conductor hecho de código. Calcula él la trazada y la velocidad para el coche que lleva, y conduce con volante y pedales: para la demostración del menú, para las pruebas y para seguir solo después de la meta.
 *
 *  Trazada: la línea de menos curvatura que cabe entre los bordillos, los muros y los objetos (o el carril derecho, en paseo). Velocidad: cada curva con el agarre que da allí el suelo, y de curva a curva con los frenos y la potencia de esa
 *  versión. Dirección: de la distancia y el rumbo respecto a la línea sale la aceleración de lado que hace falta; las ruedas se ponen en el ángulo de deslizamiento que la da, medido desde donde va de verdad el eje delantero. La misma
 *  regla entra en una curva y salva una cola. */
import { centrePoint, surfacePoint, type Solid, type StagePoint, type Track, type Wall } from '../world/track.ts';
import type { Car, Controls } from './car.ts';
import { newControls } from './car.ts';
import { CAR, DT, G, type CarParams } from './params.ts';
import { atan, atan2, cos, exp, hypot, sin } from './num.ts';
import { Grip, groundGrip, slipFor } from './tyre.ts';
import { Powertrain } from './powertrain.ts';

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, wrap = (a: number) => atan2(sin(a), cos(a));

export interface Pace {
  /** parte del agarre que se atreve a usar de lado, al acelerar y al frenar */
  side: number; push: number; stop: number;
  /** y como mucho estas aceleraciones, m/s² */
  sideMost: number; pushMost: number; stopMost: number;
  /** velocidad máxima, m/s, y si respeta el límite de cada calle */
  top: number; limit: boolean;
  /** true = trazada de carreras, false = por el carril derecho */
  race: boolean;
  /** metros entre el costado del coche y el bordillo o el muro */
  room: number;
  /** suavidad: cuánto puede cambiar la aceleración al apretar y al levantar, m/s³; giro de las ruedas, rad/s, y su retraso, s; segundos en los que redondea cada cambio de velocidad */
  jerk: number; ease: number; hands: number; lag: number; round: number;
}
/** Ritmo de carrera, y ritmo de paseo por la ciudad. */
export const PACE: Pace = { side: .88, push: .88, stop: .78, sideMost: 99, pushMost: 99, stopMost: 99, top: 90, limit: false, race: true, room: .38, jerk: 26, ease: 38, hands: 1.0, lag: .040, round: .12 };
export const PASEO: Pace = { side: .5, push: .6, stop: .5, sideMost: 2.3, pushMost: 1.7, stopMost: 1.9, top: 33, limit: true, race: false, room: .5, jerk: 2.6, ease: 3.2, hands: .50, lag: .10, round: .75 };
/** Cómo sigue la línea: rad/s con los que corrige y amortiguación; segundos que mira por delante; lo que calma el giro de más y lo que contravolantea. */
const HOLD = { quick: 1.9, damp: .95, ahead: .17, calm: .10, free: .09, catch: .8 };

export class Plan {
  /** metros entre puntos; desplazamiento, velocidad, rumbo y curvatura (+ = a la derecha) de la línea */
  readonly ds: number; readonly d: Float64Array; readonly v: Float64Array; readonly head: Float64Array; readonly k: Float64Array;
  readonly track: Track; readonly pace: Pace; readonly stopAt: number; readonly p: CarParams; private n: number;

  /** car = el coche que lo va a conducir: de él salen agarre, potencia y ajustes. Sin él, los del coche por defecto. */
  constructor(track: Track, pace: Pace = PACE, stopAt = Infinity, car?: Car) {
    this.track = track; this.pace = pace; this.stopAt = stopAt; const p = this.p = car?.p ?? CAR, closed = track.closed, n = this.n = closed ? Math.max(32, Math.round(track.length / 16) * 16) : Math.floor(track.length) + 1, ds = this.ds = closed ? track.length / n : 1, f = () => new Float64Array(n);
    this.d = f(); this.v = f(); this.head = f(); this.k = f(); const CX = f(), CY = f(), NX = f(), NY = f(), lo = f(), hi = f(), P = centrePoint(), at = (i: number) => closed ? (i % n + n) % n : clamp(i, 0, n - 1), body = p.halfW + pace.room;
    for (let i = 0; i < n; i++) { track.sample(i * ds, P); CX[i] = P.x; CY[i] = P.y; NX[i] = cos(P.heading); NY[i] = -sin(P.heading); lo[i] = Math.min(body - P.edgeL, 0); hi[i] = Math.max(P.edgeR - body, 0); }
    // en paseo, por el centro de su carril; en una curva cerrada se abre un poco, como todo el mundo
    if (!pace.race) { const bend = f(); for (let i = 0; i < n; i++) { track.sample(i * ds, P); bend[i] = Math.abs(P.curvature); } for (let i = 0; i < n; i++) { let k = 0; const w = Math.round(14 / ds); for (let j = -w; j <= w; j++) k = Math.max(k, bend[at(i + j)] * (1 - Math.abs(j) / (w + 1))); const q = clamp((k - 1 / 70) * 26, 0, 1); track.sample(i * ds, P); const lane = clamp(P.edgeR * .5, lo[i], hi[i]); lo[i] = Math.max(lo[i], lane - .25 - 2.4 * q); hi[i] = Math.min(hi[i], lane + .25 + 1.0 * q); } }
    this.keepOff(lo, hi, body, at);
    // ---- la línea: cada punto se mueve de lado hasta que la suma de curvaturas es la menor; primero a saltos grandes, luego fina
    const d = this.d; for (let i = 0; i < n; i++) d[i] = clamp(0, lo[i], hi[i]); const X = f(), Y = f(), place = (i: number) => { X[i] = CX[i] + NX[i] * d[i]; Y[i] = CY[i] + NY[i] * d[i]; }; for (let i = 0; i < n; i++) place(i);
    for (const [m, times] of [[8, 400], [4, 260], [2, 160], [1, 90]]) {
      if (n < m * 6) continue; const short = .0016 * m * m;
      for (let t = 0; t < times; t++) for (let q = 0; q < n; q += m) { const i = t & 1 ? n - m - q : q; if (i < 0 || i >= n) continue; const a = at(i - 2 * m), b = at(i - m), c = at(i + m), e = at(i + 2 * m), gx = X[a] - 4 * X[b] + 6 * X[i] - 4 * X[c] + X[e] + short * (2 * X[i] - X[b] - X[c]), gy = Y[a] - 4 * Y[b] + 6 * Y[i] - 4 * Y[c] + Y[e] + short * (2 * Y[i] - Y[b] - Y[c]); d[i] = clamp(d[i] - 1.25 * (gx * NX[i] + gy * NY[i]) / (6 + 2 * short), lo[i], hi[i]); place(i); }
      if (m > 1) for (let i = 0; i < n; i++) { const r = i % m; if (!r) continue; const a = i - r, b = at(a + m), u = r / m; if (b < a && !closed) continue; d[i] = clamp(d[a] * (1 - u) + d[b] * u, lo[i], hi[i]); place(i); }
    }
    const H = this.head, K = this.k, w = 3; for (let i = 0; i < n; i++) { const a = at(i - 1), b = at(i + 1); H[i] = atan2(X[b] - X[a], Y[b] - Y[a]); } for (let i = 0; i < n; i++) { const a = at(i - w), b = at(i + w); let len = 0; for (let j = -w; j < w; j++) { const u = at(i + j), q = at(i + j + 1); len += hypot(X[q] - X[u], Y[q] - Y[u]); } K[i] = len > 0 ? wrap(H[b] - H[a]) / len : 0; }
    this.speeds(car?.drive ?? new Powertrain(p));
  }

  /** Muros y objetos que estrechan la calle. */
  private keepOff(lo: Float64Array, hi: Float64Array, body: number, at: (i: number) => number) {
    const t = this.track, ds = this.ds, n = this.n, sd: StagePoint = { s: 0, d: 0 }, walls: Wall[] = [], solids: Solid[] = [], P = centrePoint(), stop = (x: number, y: number, r: number, s0: number) => { t.project(x, y, s0, sd); const reach = Math.ceil(2.6 / ds), i0 = Math.round(sd.s / ds); if (Math.abs(sd.d) > 12) return; for (let j = -reach; j <= reach; j++) { const i = at(i0 + j); if (sd.d > 0) hi[i] = Math.min(hi[i], sd.d - r - body); else lo[i] = Math.max(lo[i], sd.d + r + body); } };
    for (let i = 0; i < n; i += 4) { const s = i * ds; t.sample(s, P); for (const w of t.wallsNear(P.x, P.y, 11, walls)) { const l = hypot(w.x1 - w.x0, w.y1 - w.y0), m = Math.max(1, Math.ceil(l)); for (let q = 0; q <= m; q++) { const x = w.x0 + (w.x1 - w.x0) * q / m, y = w.y0 + (w.y1 - w.y0) * q / m; if ((x - P.x) ** 2 + (y - P.y) ** 2 < 144) stop(x, y, 0, s); } } for (const o of t.solidsNear(P.x, P.y, 11, solids)) if (o.kind !== 'bends') stop(o.x, o.y, o.r, s); }
    for (let i = 0; i < n; i++) if (lo[i] > hi[i]) { const m = (lo[i] + hi[i]) / 2; lo[i] = hi[i] = m; }
  }

  /** Velocidad en cada punto: la de la curva, y de ahí hacia atrás con los frenos y hacia delante con los motores. Lo que se lleva la curva falta para frenar y acelerar. */
  private speeds(drive: Powertrain) {
    const t = this.track, p = this.p, Q = this.pace, n = this.n, ds = this.ds, v = this.v, K = this.k, g = new Grip(), sf = surfacePoint(), water = new Float64Array(n), kind = new Float64Array(n), side = new Float64Array(n), mass = p.bodyMass + 4 * p.cornerMass, two = p.motors[0] ? .84 : .62;
    const grip = (i: number, u: number) => { groundGrip(p.tyre[0], water[i], kind[i], u, g); side[i] = Math.min(Q.side * g.muY * G * .97, Q.sideMost); };
    for (let i = 0; i < n; i++) {
      // el peor suelo bajo las dos ruedas de cada lado
      let w = 0, k = 0; for (const e of [-.8, .8]) { t.surface(i * ds, this.d[i] + e, sf); w = Math.max(w, sf.water); if (sf.kind === 1 && sf.water > .0002) k = 1; } water[i] = w; kind[i] = k;
      let u = 20; for (let q = 0; q < 6; q++) { grip(i, u); u = Math.min(Math.sqrt(side[i] / Math.max(Math.abs(K[i]), 1e-5)), Q.top); } if (Q.limit) { const st = t.street(i * ds); u = Math.min(u, (st ? st.limit : 50) / 3.6 * .97); } v[i] = i * ds > this.stopAt ? 0 : Math.min(u, p.vmax * .995);
    }
    const left = (i: number, u: number) => Math.sqrt(Math.max(.05, 1 - Math.min(1, (u * u * K[i] / (side[i] / Q.side * .98)) ** 2))), closed = t.closed, turns = closed ? 2 * n : n;
    for (let q = turns - 2; q >= 0; q--) { const i = q % n, j = (q + 1) % n, u = v[j]; grip(j, u); const a = Math.min(Q.stop * g.muX * G * left(j, u), Q.stopMost) + p.drag * u * u / mass; v[i] = Math.min(v[i], Math.sqrt(u * u + 2 * a * ds)); }
    for (let q = 1; q < turns; q++) { const i = q % n, j = (q - 1) % n, u = v[j]; grip(j, u); const a = Math.min(Q.push * two * g.muX * G * left(j, u), Q.pushMost, (drive.most(u) - drive.drag(u)) / mass); v[i] = Math.min(v[i], Math.max(Math.sqrt(Math.max(u * u + 2 * a * ds, 0)), 1.2)); }
    // nadie pasa de gas a freno de golpe: se redondea cada cambio sin pasar nunca de la velocidad calculada
    if (this.stopAt === Infinity) for (let pass = 0; pass < 2; pass++) { const low = new Float64Array(n), at = (i: number) => closed ? (i % n + n) % n : clamp(i, 0, n - 1), wide = Float64Array.from(v, x => 1 + x * Q.round * (pass ? .6 : 1) / ds); for (let i = 0; i < n; i++) { const w = Math.ceil(wide[i]); let m = 1e9; for (let j = -w; j <= w; j++) m = Math.min(m, v[at(i + j)]); low[i] = m; } for (let i = 0; i < n; i++) { const w = wide[i], e = Math.ceil(w); let m = 0, sum = 0; for (let j = -e; j <= e; j++) { const q = 1 - (j / (w + 1)) ** 2; if (q > 0) { m += low[at(i + j)] * q; sum += q; } } v[i] = Math.min(v[i], m / sum); } }
  }

  private at(a: Float64Array, s: number) { const n = this.n; if (this.track.closed) { const f = this.track.lap(s) / this.ds, i = Math.min(f | 0, n - 1), u = f - i; return a[i] + (a[i + 1 < n ? i + 1 : 0] - a[i]) * u; } const f = clamp(s / this.ds, 0, n - 1.0001), i = f | 0; return a[i] + (a[i + 1] - a[i]) * (f - i); }
  offset(s: number) { return this.at(this.d, s); } speed(s: number) { return this.at(this.v, s); } curve(s: number) { return this.at(this.k, s); }
  /** Rumbo de la línea, −π … π. */
  heading(s: number) { const n = this.n, f = (this.track.closed ? this.track.lap(s) : clamp(s, 0, (n - 1.0001) * this.ds)) / this.ds, i = Math.min(f | 0, n - 1), a = this.head[i], b = this.head[i + 1 < n ? i + 1 : this.track.closed ? 0 : i]; return wrap(a + wrap(b - a) * (f - i)); }
}

export class Ai {
  readonly out: Controls = newControls(); readonly car: Car; plan: Plan;
  private aim = { x: 0, y: 0, z: 0 }; private acc = 0; private foot = { gas: 0, brake: 0 }; private made: string;
  constructor(car: Car, plan: Plan) { this.car = car; this.plan = plan; this.made = plan.p === car.p ? this.what() : ''; }
  private what() { const c = this.car; return `${c.p.coche} ${c.p.version} ${c.drive.accel}`; }
  /** Al salir. Si el coche ha cambiado (cuál, versión o aceleración) desde que se hizo el plan, lo vuelve a calcular. */
  reset() { const w = this.what(); if (w !== this.made) { const L = this.plan; this.plan = new Plan(L.track, L.pace, L.stopAt, this.car); this.made = w; } this.acc = 0; const o = this.out; o.steer = o.throttle = o.brake = o.handbrake = o.clutch = 0; o.rear = 1; }

  /** Olvida lo que hacían los pies (esperando en la salida). */
  hold() { this.acc = this.plan.pace.race ? 4 : 0; }

  step(): Controls {
    const c = this.car, o = this.out, p = c.p, L = this.plan, D = c.drive, Q = L.pace, v = Math.max(c.speed, 0), vx = c.vel[0], vy = c.vel[1], V = hypot(vx, vy), H = HOLD, calm = clamp((V - 1.5) / 3, 0, 1);
    if (D.gear !== 1) D.shift(1, 1);
    // ---- dirección: cuánto hay que acelerar de lado para volver a la línea y seguirla; despacio, con menos prisa
    const u = Math.max(V, 2.5), quick = Math.min(H.quick, u * .26) * (Q.race ? 1 : .8), course = V > 1.5 ? atan2(vx, vy) : c.yaw, off = clamp(L.offset(c.s) - c.d, -1.6, 1.6) * Math.min(1, u / 7), bend = L.curve(c.s + V * (H.ahead + Q.lag * .7)), lean = wrap(L.heading(c.s) - course), most = c.muY * G * .97, want = clamp(V * V * bend + 2 * H.damp * quick * u * sin(lean) + quick * quick * off, -most, most);
    const side = c.sideSpeed - c.rot[2] * (p.yFront - p.cgY), free = atan2(side, Math.max(v, 2.5)) * calm, slip = slipFor(clamp(want / most, -.975, .975), p.tyre[0].shape) * c.bestY, r = -c.rot[2], tail = V > 5 ? atan2(r * (p.cgY - p.yRear) - c.sideSpeed, Math.max(v, 3)) : 0, much = Math.sign(tail) * Math.max(0, Math.abs(tail) - H.free);
    // muy despacio, geometría a secas: hacia un punto de la línea
    const far = 8 + V * .3; c.track.toWorld(c.s + far, L.offset(c.s + far), this.aim); const to = wrap(atan2(this.aim.x - c.pos[0], this.aim.y - c.pos[1]) - c.yaw), slow = atan(2 * p.wheelbase * sin(to) / far), fast = free + slip - calm * (H.calm * (r - want / u) + H.catch * much);
    const goal = clamp(slow + (fast - slow) * calm, -p.steerMax, p.steerMax), hands = Q.hands * (1 + 2 * clamp((Math.abs(tail) - .10) / .1, 0, 1)); o.steer += clamp((goal - o.steer) * (1 - exp(-DT / Q.lag)), -hands * DT, hands * DT);
    // ---- velocidad: la aceleración que pide el plan, con sus tirones limitados, y de ahí los pedales
    const at = c.s + v * (Q.race ? .13 : .30), now = L.speed(at), back = L.speed(at - 4), next = L.speed(at + 4), acc = (next * next - back * back) / 16, mass = p.bodyMass + 4 * p.cornerMass, need = clamp((now - v) * (Q.race ? 2.4 : 1.0) + acc, Q.race ? -12 : -Q.stopMost * 1.4, Q.race ? 12 : Q.pushMost * 1.1), can = D.most(v) / mass;
    this.acc += clamp(need - this.acc, -Q.ease * DT, Q.jerk * DT); this.acc = Math.min(this.acc, can + .3); D.pedals(mass * this.acc + D.drag(v) + mass * G * c.road.slope, v, this.foot); let gas = this.foot.gas, brake = this.foot.brake;
    if (now < .3 && v < 1.5) { gas = 0; brake = .5; } gas = Math.min(gas, 1 - .8 * clamp((Math.abs(tail) - .10) / .15, 0, 1)); o.throttle = gas; o.brake = brake < .004 ? 0 : brake; o.rear = 1; o.handbrake = 0; o.clutch = Math.max(0, o.clutch - DT / .08); return o;
  }
}
export type { StagePoint };
