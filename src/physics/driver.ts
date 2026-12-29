/** Manos y pies: convierte teclas, palancas o un volante en lo que haría con ellos quien conduce. Va con la física (480 veces por segundo), así que no depende de los fotogramas.
 *
 *  Dirección. Despacio, la tecla es un ángulo: hasta el tope en poco más de medio segundo, para aparcar. En marcha, la tecla pide una parte del agarre de lado de las ruedas delanteras, no un ángulo: a 30 km/h eso es mucho volante y a 120 muy
 *  poco, sin que haya que pensarlo, y a fondo se queda justo por debajo de donde el neumático empieza a chillar. Las ruedas miran solas hacia donde va el eje delantero; si la cola sale, las manos contravolantean y la dejan volver sin latigazo.
 *  Sin tecla y casi alineado con la calle, enderezan un poco. `help` (0 … 1) dice cuánto hay de todo eso. Un volante de verdad va directo.
 *  Pedales. Con teclas, el pie llega enseguida al punto en que el coche rueda solo; de ahí aprieta deprisa al principio, para que el empuje se note al momento, y despacio al final, para poder medirlo; al soltar, regenera. ABS y control de tracción los lleva el coche, no el pie.
 *  Los números están en params.ts (HANDS, STEERING) y la explicación en docs/fisica_tesla.md. */
import type { DriveInput } from '../types.ts';
import type { Car, Controls } from './car.ts';
import { newControls } from './car.ts';
import { DT, G, HANDS, STEERING } from './params.ts';
import { atan2, exp, pow } from './num.ts';
import { slipFor } from './tyre.ts';

export interface DriverMode {
  /** true = el valor viene de una palanca, un volante o un gatillo y pasa más directo */
  analogSteer: boolean; analogPedals: boolean;
  /** steeringHelp de los ajustes */
  help: number;
  /** auto = la tecla de freno con el coche parado da marcha atrás; manual = D, N y R se eligen con las teclas de marcha */
  gearbox: 'auto' | 'manual';
  /** es un volante de verdad (de tope a tope = −1 … 1): su ángulo va directo a las ruedas y no se le añade nada */
  wheel?: boolean;
}
export const newInput = (): DriveInput => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, shiftUp: false, shiftDown: false, reset: false });

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const toward = (x: number, goal: number, step: number) => x < goal ? Math.min(goal, x + step) : Math.max(goal, x - step);
/** m/s: por debajo de la primera la tecla es un ángulo, por encima de la segunda es agarre */
const ANGLE = 3.5, FORCE = 9;
/** segundos parado con el freno pisado hasta que da marcha atrás sin volver a pisarlo */
const WAIT_BACK = .8;

export class Driver {
  readonly out: Controls = newControls(); readonly car: Car;
  private key = 0; private foot = -1; private pedal = 0; private still = 0; private clutch = 0; private down = false;
  /** la tecla de freno da marcha atrás */
  reverse = false;
  /** ángulo de las ruedas al que van las manos */
  goal = 0;

  constructor(car: Car) { this.car = car; }
  reset() { this.goal = this.key = this.pedal = this.still = this.clutch = 0; this.foot = -1; this.reverse = this.down = false; const o = this.out; o.steer = o.throttle = o.brake = o.handbrake = o.clutch = 0; o.rear = 1; }

  /** Ángulo de las ruedas delanteras con el que ruedan sin deslizar: hacia donde va de verdad el eje delantero. */
  freeAngle(): number { const c = this.car, v = c.speed, side = c.sideSpeed - c.rot[2] * (c.p.yFront - c.p.cgY); return atan2(side, Math.max(Math.abs(v), 2.5)) * sst(1.5, 5, v); }

  step(inp: DriveInput, m: DriverMode): Controls {
    const c = this.car, o = this.out, p = c.p, v = c.speed, av = Math.abs(v), help = 1 - pow(1 - clamp(m.help, 0, 1), 1.5), D = c.drive, H = HANDS, S = STEERING[c.steering], x = clamp(inp.steer, -1, 1), V = Math.max(av, 2.5);
    // ---- dirección
    if (m.wheel) { const goal = this.goal = x * p.steerMax; o.steer += (goal - o.steer) * (1 - exp(-DT / H.wheelLag)); this.key = x; }
    else {
      // cuánto está pisada la tecla en las manos de quien conduce, k
      if (m.analogSteer) this.key += (Math.sign(x) * pow(Math.abs(x), H.stick * S.curve) - this.key) * (1 - exp(-DT / H.stickLag));
      else this.key = toward(this.key, x, DT / ((x === 0 ? H.release : x * this.key < 0 ? H.over : H.press + (H.pressFast - H.press) * sst(8, 30, av)) * S.time));
      const k = m.analogSteer ? this.key : Math.sign(this.key) * pow(Math.abs(this.key), H.curve), off = 1 - Math.abs(k), r = -c.rot[2], free = this.freeAngle(), best = c.bestY, shape = p.tyre[0].shape, mu = Math.max(c.muY, .2), share = Math.min(H.share * S.share, .985) * (1 - H.shareFast * sst(22, 60, v));
      // la cola: ángulo de deriva del eje trasero, + = el morro mira a la derecha de por donde va
      const tail = v > 3 ? atan2(r * (p.cgY - p.yRear) - c.sideSpeed, V) : 0, room = H.catchFrom + H.catchFree * (1 - help) + H.dare * Math.max(0, k * Math.sign(tail)), much = Math.sign(tail) * Math.max(0, Math.abs(tail) - room);
      // tecla suelta o contra la cola: las ruedas traseras la devuelven solas, con tanta fuerza que se iría al otro lado; el eje delantero aguanta y la deja volver justo hasta quedar recta
      const way = Math.sign(tail), home = sst(.09, .18, -tail * Math.sign(k)) * (1 - off) + sst(.09, .18, Math.abs(tail)) * off, back = way * clamp(H.hold * sst(0, best, Math.abs(tail)) + way * (k * .9 * G / V - tail / H.back - r) * H.meet, -1 + (1 - H.push) * off, 1);
      // sin tecla y casi alineado con la calle: endereza un poco, sin llevar el coche a ningún sitio
      const street = c.track.libre ? c.track.libre.guia(c.yaw) : c.road.heading, lean = c.yaw - street, turn = lean - Math.round(lean / (2 * Math.PI)) * 2 * Math.PI, lane = v > 3 && street === street ? help * off * off * sst(6, 14, v) * (1 - sst(H.laneFrom * .5, H.laneFrom, Math.abs(turn))) * clamp(-turn * V / H.laneTime / G * 2 + V * V * c.road.curvature / G * .5, -H.lane, H.lane) : 0;
      // agarre que se pide, y el giro que le corresponde: las manos quitan lo que el coche gire de más y añaden lo que le falte, así entra sin vaivén y sale recto
      const want = clamp(k * share + lane / mu, -.985, .985), hold = (H.calm + H.calmHelp * help) * (1 + H.calmFast * sst(20, 55, v)) / Math.max(mu, .5) * (want * mu * G / V - r), ask = clamp(slipFor(want, shape) * best + hold, -best, best) * (1 - home) + slipFor(back * share, shape) * best * home;
      const grip = free + ask - (1 - home) * (H.catch + H.catchHelp * help) * much, calm = sst(ANGLE, FORCE, v), goal = v < 0 ? k * p.steerMax : clamp(k * p.steerMax * (1 - calm) + grip * calm, -p.steerMax, p.steerMax);
      this.goal = goal;
      // las manos giran el aro a un ritmo humano al maniobrar; deprisa y para salvar una cola, más
      const rate = H.turn * 360 / p.steerWheelMax * p.steerMax / S.time, most = (rate + (H.rate - rate) * sst(5, 11, av)) * DT; o.steer += clamp((goal - o.steer) * (1 - exp(-DT / H.lag)), -most, most);
    }

    // ---- pedales; con caja automática, la tecla de freno da marcha atrás cuando el coche está parado
    let gas = clamp(inp.throttle, 0, 1), brake = clamp(inp.brake, 0, 1);
    if (m.gearbox === 'auto') {
      this.still = av < .25 ? this.still + DT : 0; const pressed = brake > .1 && !this.down; this.down = brake > .1;
      if (!this.reverse && this.still > .10 && brake > .1 && gas < .1 && (pressed || this.still > WAIT_BACK) && inp.handbrake < .5 && inp.clutch < .5) this.reverse = true; else if (this.reverse && gas > .1 && v > -1.2) this.reverse = false;
      if (this.reverse) { const g = gas; gas = brake; brake = g; } const want = this.reverse ? -1 : 1; if (D.gear !== want) D.shift(want, want);
    } else { this.reverse = false; if (inp.shiftUp) D.shift(1); else if (inp.shiftDown) D.shift(-1); }
    if (m.analogPedals) { o.throttle = gas; this.pedal = brake; this.foot = gas * 2 - 1; }
    else {
      // −1 = pie fuera (regenera), 0 = rueda solo, 1 = a fondo
      const u = this.foot, goal = gas * 2 - 1; this.foot = goal > u ? toward(u, goal, DT / (u < 0 ? H.gasIn : H.gas) * (u < 0 ? 1 : H.kick - (H.kick - H.ease) * Math.min(u, 1))) : toward(u, goal, DT / (u > 0 ? H.gasOut : H.gasEnd)); const n = D.neutral(av), f = this.foot; o.throttle = f < 0 ? n * (1 + f) : n + (1 - n) * f;
      this.pedal = toward(this.pedal, brake, DT / (brake > this.pedal ? this.pedal < .12 ? H.brakeIn * 8 : H.brake : H.brakeOff));
    }
    o.brake = this.pedal; o.rear = 1; o.handbrake = inp.handbrake;
    // en la salida el motor está desconectado; al soltar, entra enseguida
    const hold = inp.clutch > .5; this.clutch = hold ? 1 : toward(this.clutch, 0, DT / .08); o.clutch = Math.max(this.clutch, inp.clutch); return o;
  }
}
