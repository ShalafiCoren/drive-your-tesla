/** Todo el sonido del juego en una clase sin Web Audio: corre en el hilo de sonido (worklet.ts) y en Node (test/audio_juego.ts) con el mismo resultado.
 *
 *   post(fila, sucesos, tiempo)   estado del coche de una imagen (controls.ts), con su hora en el reloj de las imágenes
 *   render(izquierda, derecha)    las 128 muestras siguientes
 *
 * Dentro: cada cosa entra por su lado del habitáculo, que la apaga y la redondea. Fuera: space.ts. Un cambio de cámara tarda 80 ms.
 * Las imágenes llegan a saltos y el sonido no puede: las filas se leen con una imagen de retraso, en un reloj propio y en línea recta de una a otra.
 * El reloj, la cámara lenta y el cierre de la mezcla son del Synth de RallyBench (Matthew Abides, MIT). */
import { Biquad, BLOCK, clamp, Compressor, db, design, FRAME, Limiter, Matrix, Sampler, SR, sst } from './dsp.ts';
import { Motor } from './engine.ts';
import { BUS, Road } from './road.ts';
import { Crash } from './crash.ts';
import { Space, SRC, type Street } from './space.ts';
import { Kit, type SoundData } from './kit.ts';
import { C, EV, MADE, STEPS } from './controls.ts';
import { ANCHO } from './calle.ts';
import { Vecinos } from './vecinos.ts';
import { ID } from '../damage/types.ts';

const DT = BLOCK / SR, ROWS = 4, TAPE = 1024, MASK = TAPE - 1, F = () => new Float32Array(FRAME);
/** Columnas que siguen un momento por su cuenta cuando la imagen siguiente se retrasa. */
const RUN_ON = [C.turnsR, C.turnsF, C.speed, C.lx, C.ly, C.lz]; const LISTENER = [C.lx, C.ly, C.lz, C.rx, C.ry, ...Array.from({ length: ANCHO }, (_, i) => C.gente + i)];
/** La mano en el mando de volumen. Fuera, dB: `level` a 10 m; más cerca devuelve una parte (`close`) de lo que gana, y a un coche que se sigue de lejos lo acerca (`far`); con la cámara plantada, al irse se apaga como debe.
 *  Despacio se abre un poco (`calm`): el oído también lo hace, y así se oye el silbido del motor. Dentro, `inside` es todo el habitáculo. `glass` = lo que dejan pasar de la calle los cristales dobles; `horn` = el aviso a peatones.
 *  Las cifras de engine.ts y road.ts son las de verdad; aquí se tuercen para jugar: las ruedas tapan menos (`wheels`) y el motor asoma más (`motor`, `motorIn`), que en un Tesla de verdad casi no se oye. Por encima de 50 km/h las ruedas y el viento suben solo una parte de lo que suben de verdad (`fast`, `gale`): de 50 a 200 son 20 dB. */
export const MIX = { level: 3.5, close: .60, far: .32, stands: .04, calm: 6, wheels: -7, motor: .5, city: 3, fast: .50, gale: .30, inside: -10.5, motorIn: 10.5, glass: 9.5, horn: -12.5, echo: .62, crash: 6, crashIn: -7 };
/** Decibelios que se quitan a esta velocidad, si algo sube con 31 dB por década y solo se deja una parte. */
const tame = (v: number, part: number) => v > 13.9 ? -part * 31 * Math.log10(v / 13.9) : 0;
const loss = (r: number) => 8.4 * Math.log10(r * r + .81), L10 = loss(10);

const cubic = (a: number, b: number, c: number, e: number, f: number) => b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));

/** Señales: notas con (Hz, empieza s, dura s, fuerza). Son las del acorde del coche: mi, sol, si. En el orden de BEEPS. */
const NOTES: number[][][] = [
  /* un semáforo rojo más */ [[659.3, 0, .11, .9], [329.6, 0, .11, .35]],
  /* se apagan: salida */ [[987.8, 0, .55, .70], [1318.5, 0, .55, .42], [493.9, 0, .55, .34]],
  /* sector */ [[987.8, 0, .07, .45]],
  /* vuelta */ [[659.3, 0, .10, .75], [987.8, .11, .24, .75]],
  /* mejor vuelta */ [[659.3, 0, .10, .75], [784, .10, .10, .75], [987.8, .20, .10, .8], [1318.5, .30, .42, .85]],
  /* llegada */ [[493.9, 0, .15, .7], [659.3, .15, .15, .75], [784, .30, .15, .8], [987.8, .45, .60, .85], [1318.5, .45, .60, .5]],
  /* ¡has llegado! */ [[784, 0, .10, .65], [987.8, .11, .10, .7], [1174.7, .22, .10, .7], [1568, .33, .16, .72], [1174.7, .52, .10, .6], [1568, .63, .55, .7], [1975.5, .63, .55, .36], [784, .63, .55, .32]],
  /* sitio elegido */ [[784, 0, .08, .55], [1174.7, .09, .16, .6]],
  /* sin sitio */ [[987.8, 0, .08, .45], [659.3, .09, .14, .45]],
];
class Tones {
  private f = new Float64Array(12); private wait = new Float64Array(12); private left = new Float64Array(12); private p = new Float64Array(12); private g = new Float64Array(12); private a = new Float64Array(12); private next = 0; private open = 1; busy = 0;
  play(kind: number) { for (const [f, t, d, a] of NOTES[kind] ?? NOTES[0]) { const i = this.next = (this.next + 1) % 12; this.f[i] = f / SR; this.wait[i] = t * SR; this.left[i] = d * SR; this.p[i] = 0; this.g[i] = 0; this.a[i] = a * .085; this.busy = 2 * SR; } }
  /** Suma un tramo. En la pausa las notas se apagan en 30 ms y se olvidan. */
  add(l: Float32Array, r: Float32Array, vol: number, paused: boolean) {
    if (this.busy <= 0) { this.open = 1; return; } this.busy -= FRAME; const m0 = this.open, m1 = this.open = paused ? Math.max(0, m0 - FRAME / (.030 * SR)) : 1, dm = (m1 - m0) / FRAME; if (m1 === 0) { this.busy = 0; this.left.fill(-1e9); }
    for (let i = 0; i < 12; i++) { let left = this.left[i]; if (left <= -9600) continue; let wait = this.wait[i], p = this.p[i], g = this.g[i]; const f = this.f[i], a = this.a[i] * vol; for (let j = 0; j < FRAME; j++) { if (wait-- > 0) continue; left--; g += ((left > 0 ? 1 : 0) - g) * (left > 0 ? .004 : .0007); p += f; if (p >= 1) p -= 1; const s = Math.sin(2 * Math.PI * p), y = (s + .16 * Math.sin(4 * Math.PI * p) + .06 * s * s * s) * g * a * (m0 + dm * j); l[j] += y; r[j] += y; } this.left[i] = left; this.wait[i] = wait; this.p[i] = p; this.g[i] = g; }
  }
}

/** Cuánto del empujón de un choque se siente en el asiento. */
const DEEP = .7;

export class Synth {
  readonly kit: Kit; readonly motor: Motor; readonly road: Road; readonly space: Space; readonly crash: Crash; readonly vecinos: Vecinos; private sampler: Sampler; private bus: Float32Array[]; private tones = new Tones();
  // ---- el habitáculo: tres entradas (izquierda, centro, derecha), dos oídos
  private room: Matrix; private cl = F(); private cr = F(); private t = F(); private hornLow = new Biquad(design.lp2(1500)); private glass = [new Biquad(design.lp2(620)), new Biquad(design.lp2(620))]; private boxComp = new Compressor(-20, 1.7, .012, .20, 8);
  // ---- fuera, suma, cierre
  private ol = F(); private or = F(); private L = F(); private R = F(); private hp = [new Biquad(design.hp2(26)), new Biquad(design.hp2(26))]; private low = new Biquad(design.lp2(110)); private glue = new Compressor(-15, 1.8, .020, .25, 8); private limiter = new Limiter(db(-1.5)); private street: Street = { left: 14, right: 14, open: 0, turn: 0, gone: 0 };
  /** 1 = en el coche … 0 = fuera; volumen de todo (inicio, pausa, salto) */ private inside = 1; private level = 0; private first = true; private jump = -1; private volume = [1, 1, 1]; private volWas = [1, 1, 1]; private paused = false;
  // ---- reloj de las imágenes
  private rows = Array.from({ length: ROWS }, () => ({ t: -1e9, x: new Float64Array(C.size) })); private clock = 0; private age = 1e9; private gap = 1 / 60; private x = new Float64Array(C.size); private p0 = new Float64Array(5); private p1 = new Float64Array(5); private queue = new Float64Array(4 * 64); private queued = 0; private shot = -1;

  constructor(d: SoundData = {}, warm = true) {
    const kit = this.kit = new Kit(), s = this.sampler = new Sampler(kit.sounds(), Array.from({ length: BUS.count }, F), 256); this.bus = s.bus; this.motor = new Motor(); this.road = new Road(kit, s); this.vecinos = new Vecinos(kit, s); this.space = new Space(kit); this.crash = new Crash(); if (d.clips) this.crash.give(d.clips);
    const Q = this.room = new Matrix(FRAME, 3, 2, 1e-3); for (let k = 0; k < 3; k++) { const h = kit.cabin(k); Q.route(k, 0, h[0]); Q.route(k, 1, h[1]); } if (warm) this.warm();
  }

  /** Lo hace sonar todo una vez antes de que se oiga: los primeros segundos no pueden tocarle a un código sin calentar. */
  private warm() {
    const row = new Float32Array(C.size), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK); row[C.master] = row[C.engine] = row[C.effects] = 1; row[C.ly] = -6; row[C.rx] = 1; row[C.lz] = 2; row[C.gear] = row[C.warn] = row[C.alongC] = 1; row[C.rain] = .5; row[C.wiper] = .5; row[C.sea] = .5; row[C.wallL] = row[C.wallR] = 12; row.fill(.05, C.gente, C.size); row[C.gente + 6] = 1; for (let i = 0; i < 4; i++) { row[C.load + i] = row[C.touch + i] = 1; row[C.shake + i] = .2; row[C.water + i] = .4; row[C.limit + i] = .5; row[C.slide + i] = 2; row[C.kerb + i] = i & 1; row[C.walk + i] = i & 1 ? 0 : 1; }
    for (let k = 0; k < 120; k++) { row[C.turnsR] = row[C.turnsF] = 20 + k; row[C.speed] = 4 + .1 * k; row[C.torqueR] = row[C.torqueF] = k % 40 < 25 ? 1 : -.4; row[C.inside] = k % 30 < 15 ? 1 : 0; this.post(row, k % 10 ? [] : [EV.knock, .6, 0, k & 3, EV.splash, .5, 0, 1], k / 60); for (let b = 0; b < 6; b++) this.render(l, r); }
    // los choques aparte: no puede quedar nada suyo en los filtros de los demás
    for (let k = 0; k < 160; k++) { if (k % 40 === 0) for (const [type, what] of [[EV.crunch, MADE.wall], [EV.scrape, MADE.wall], [EV.shatter, ID.doorL], [EV.torn, ID.bumperF]]) this.crash.event(type, .8, 0, what); this.crash.frame(this.x); }
    this.first = true; this.level = 0; this.age = 1e9; this.queued = 0; for (const q of this.rows) q.t = -1e9; this.clear(true, true); this.limiter.reset(); this.tapeL.fill(0); this.tapeR.fill(0); this.made = this.head = 0; this.speed = 1;
  }
  private clear(cabin: boolean, outside: boolean) {
    if (cabin) { this.room.clear(); this.boxComp.reset(); this.hornLow.reset(); for (const b of this.glass) b.reset(); } if (outside) this.space.clear();
    if (cabin && outside) { this.sampler.clear(); this.crash.clear(); this.glue.reset(); this.low.reset(); for (const b of this.hp) b.reset(); }
  }

  /** Estado del coche a la hora `time`; sucesos: tipo, fuerza, lado, rueda, … */
  post(row: ArrayLike<number>, events: ArrayLike<number>, time: number) {
    const R = this.rows, last = R[ROWS - 1], q = R.shift()!; R.push(q); const d = time - last.t; if (this.first || d > .25 || d <= 0) { for (const o of R) { o.t = time - .02; for (let i = 0; i < C.size; i++) o.x[i] = row[i]; } this.clock = time - .02; } else this.gap += (d - this.gap) * .06;
    q.t = time; for (let i = 0; i < C.size; i++) q.x[i] = row[i]; this.age = 0; if (this.first) { this.first = false; this.x.set(q.x); this.jump = q.x[C.jump]; this.inside = q.x[C.inside]; this.motor.snap(q.x); for (let i = 0; i < 3; i++) this.volume[i] = this.volWas[i] = this.gainOf(i); }
    for (let i = 0; i < events.length; i++) { if (this.queued >= this.queue.length) break; this.queue[this.queued++] = events[i]; }
  }
  private gainOf(i: number) { const v = clamp(this.x[C.master + i], 0, 1.2); return i ? v * v : (v / .8) ** 2; }
  beep(kind: number) { if (!this.paused) this.tones.play(kind); }
  pause(on: boolean) { this.paused = on; }

  /** Mandos al final del bloque siguiente. */
  private step() {
    const R = this.rows, last = R[ROWS - 1], x = this.x; this.age += DT; const want = last.t + this.age - this.gap * 1.15 - .004, err = want - this.clock; this.clock = Math.abs(err) > .12 ? want : this.clock + DT + err * DT / .35;
    let k = ROWS - 2; while (k > 0 && R[k].t > this.clock) k--; const a = R[k], b = R[k + 1], u = b.t > a.t ? (this.clock - a.t) / (b.t - a.t) : 1, w = clamp(u, 0, 1), near = w > .5 ? b.x : a.x;
    if (near[C.jump] !== this.jump) return false; const A = a.x, B = b.x, whole = A[C.jump] === B[C.jump]; for (let i = 0; i < C.size; i++) x[i] = whole ? A[i] + (B[i] - A[i]) * w : near[i]; if (whole && u > 1) { const e = Math.min(u, 1.7); for (const i of RUN_ON) x[i] = A[i] + (B[i] - A[i]) * e; }
    for (const i of STEPS) x[i] = near[i]; if (A[C.shot] !== B[C.shot]) for (const i of LISTENER) x[i] = near[i]; return true;
  }

  // ---- el sonido terminado y el cabezal que lo lee; números de muestras desde el principio
  private tapeL = new Float32Array(TAPE); private tapeR = new Float32Array(TAPE); private made = 0; private head = 0; private speed = 1;
  private make() { this.frame(); const o = this.made & MASK; this.tapeL.set(this.L, o); this.tapeR.set(this.R, o); this.made += FRAME; }

  /** Las 128 muestras siguientes. A velocidad normal, una copia; en cámara lenta el cabezal va más despacio y todo se hace grave a la vez, como una cinta frenada. */
  render(l: Float32Array, r: Float32Array) {
    const A = this.tapeL, B = this.tapeR, q = this.x[C.rate], to = q > 0 ? clamp(q, .2, 1) : 1, from = this.speed; let p = this.head;
    if (from === 1 && to === 1) { while (this.made - p < BLOCK) this.make(); for (let i = 0; i < BLOCK; i++) { const k = (p + i) & MASK; l[i] = A[k]; r[i] = B[k]; } this.head = p + BLOCK; return; }
    // de vuelta a la velocidad normal: un bloque que acaba justo en una muestra
    const land = to === 1 && from > .985, a = land ? 1 + (Math.ceil(p) - p) / BLOCK : from, d = land ? 0 : (to - from) / BLOCK; while (this.made < p + 1.01 * BLOCK + 4) this.make(); let s = a;
    for (let i = 0; i < BLOCK; i++) { const k = Math.floor(p), f = p - k, h = (k - 1) & MASK, j = k & MASK, m = (k + 1) & MASK, n = (k + 2) & MASK; l[i] = cubic(A[h], A[j], A[m], A[n], f); r[i] = cubic(B[h], B[j], B[m], B[n], f); p += s; s += d; } this.head = land ? Math.round(p) : p; this.speed = to;
  }

  private frame() {
    const L = this.L, R = this.R, E = this.motor, W = this.road, N = this.vecinos, x = this.x, B = this.bus; L.fill(0); R.fill(0); const silent = this.first || this.paused || this.age > .35, level0 = this.level;
    if ((silent && level0 <= 0) || this.first) { this.age += 2 * DT; this.queued = this.first ? 0 : this.queued; if (this.tones.busy > 0) { this.tones.add(L, R, this.volume[0], this.paused); this.finish(L, R); } return; }
    // ---- cuál de los dos mundos se oye
    const goal = x[C.inside]; if (goal > .5 && this.inside === 0) this.clear(true, false); if (goal < .5 && this.inside === 1) this.clear(false, true); const in0 = this.inside, move = FRAME / (.080 * SR), in1 = this.inside = goal > .5 ? Math.min(1, in0 + move) : Math.max(0, in0 - move), cabin = in0 > 0 || in1 > 0, outside = in0 < 1 || in1 < 1; E.cabin = W.cabin = cabin; E.outside = W.outside = outside; N.dentro = !outside;
    // ---- sucesos
    for (let i = 0; i + 3 < this.queued; i += 4) { const q = this.queue, k = q[i], s = q[i + 1]; W.event(k, s, q[i + 2], q[i + 3]); N.event(k, s, q[i + 2], q[i + 3]); this.crash.event(k, s, q[i + 2], q[i + 3]); } this.queued = 0;
    // ---- fuentes
    for (const b of B) b.fill(0); let moved = false;
    for (let at = 0; at < FRAME; at += BLOCK) { if (!this.step()) moved = true; E.block(x, at); W.block(x, at); N.block(x, at); this.sampler.run(at); const p = at ? this.p1 : this.p0; for (let i = 0; i < 5; i++) p[i] = x[C.lx + i]; }
    const K = this.crash, hurt = K.frame(x), vol = this.volume, was = this.volWas; for (let i = 0; i < 3; i++) { was[i] = vol[i]; vol[i] += (this.gainOf(i) - vol[i]) * .15; }
    // motor y calle se apartan un momento cuando hay un choque: e, f; el choque: c
    const e0 = was[1] * K.duck0, de = (vol[1] * K.duck1 - e0) / FRAME, f0 = was[2] * K.duck0, df = (vol[2] * K.duck1 - f0) / FRAME, c0 = was[2], dc = (vol[2] - c0) / FRAME;
    if (cabin) {
      const { cl, cr, t } = this, Q = this.room, I = K.inside; Q.feed(0, B[BUS.inL]); Q.feed(2, B[BUS.inR]); for (let i = 0; i < FRAME; i++) t[i] = B[BUS.inC][i]; Q.feed(1, t); Q.collect(0, cl); Q.collect(1, cr); const q0 = db(tame(x[C.speed], MIX.gale)); for (let i = 0; i < FRAME; i++) { const f = (f0 + df * i) * q0; cl[i] = (cl[i] + B[BUS.earL][i]) * f; cr[i] = (cr[i] + B[BUS.earR][i]) * f; }
      // el motor y el aviso, por el suelo y el cristal; la ciudad, detrás del cristal doble
      this.hornLow.run(E.horn, t, FRAME); const h = db(MIX.horn), g = db(MIX.glass), k = db(MIX.motorIn); for (let i = 0; i < FRAME; i++) { const y = (E.inside[i] * k + t[i] * h) * (e0 + de * i); cl[i] += y; cr[i] += y; } for (let c = 0; c < 2; c++) { this.glass[c].run(B[BUS.cityL + c], t, FRAME); const y = c ? cr : cl; for (let i = 0; i < FRAME; i++) y[i] += t[i] * g * (f0 + df * i); }
      const m0 = Math.sin(Math.PI / 2 * in0) * db(MIX.inside), dm = (Math.sin(Math.PI / 2 * in1) * db(MIX.inside) - m0) / FRAME; for (let i = 0; i < FRAME; i++) { const m = m0 + dm * i; cl[i] *= m; cr[i] *= m; } this.boxComp.run(cl, cr, FRAME);
      if (hurt) { const u = in0 * in0 * db(MIX.crashIn); for (let i = 0; i < FRAME; i++) { const c = (c0 + dc * i) * u, z = DEEP * I.deep[i]; cl[i] += (I.left[i] + z) * c; cr[i] += (I.right[i] + z) * c; } } for (let i = 0; i < FRAME; i++) { L[i] += cl[i]; R[i] += cr[i]; }
    }
    if (outside) {
      const { ol, or } = this, S = this.space.src; ol.fill(0); or.fill(0); const sM = S[SRC.rearMotor], sF = S[SRC.frontMotor], sH = S[SRC.horn], s = S[SRC.body], kM = db(MIX.motor + 3 * sst(9, 24, x[C.speed])), kW = db(MIX.wheels + tame(x[C.speed], MIX.fast)); for (let i = 0; i < FRAME; i++) { const e = e0 + de * i, f = f0 + df * i; sM[i] = E.rear[i] * e * kM; sF[i] = E.front[i] * e * kM; sH[i] = E.horn[i] * e; s[i] = (B[BUS.body][i] + B[BUS.tone][i] * kW) * f; } for (let k = 0; k < 4; k++) { const y = S[SRC.wheel + k], q = B[BUS.wheel + k]; for (let i = 0; i < FRAME; i++) y[i] = q[i] * (f0 + df * i) * kW; } if (hurt) { const g = db(MIX.crash); for (let i = 0; i < FRAME; i++) s[i] += K.body[i] * g * (c0 + dc * i); }
      const p = this.p1, q = this.street, d = Math.max(1, Math.hypot(p[0], p[1], p[2] - .4)), over = loss(d) - L10, stands = x[C.still] > .5; q.left = x[C.wallL]; q.right = x[C.wallR]; q.open = x[C.open]; q.turn = Math.atan2(x[C.alongS], x[C.alongC]); q.gone = (q.gone + x[C.speed] * Math.cos(q.turn) * 2 * DT) % 5200;
      this.space.run(this.p0, this.p1, x[C.shot], q, MIX.echo * (stands ? 1.25 : 1), db(MIX.level + MIX.calm * (1 - sst(0, 15, x[C.speed])) + over * (over < 0 ? MIX.close : stands ? MIX.stands : MIX.far)), ol, or); this.shot = x[C.shot];
      const g0 = Math.cos(Math.PI / 2 * in0), dg = (Math.cos(Math.PI / 2 * in1) - g0) / FRAME, w = cabin && in0 > 0 && in1 > 0 && goal > .5 ? 0 : 1, m = db(MIX.level), c = db(MIX.city), q1 = db(tame(x[C.speed], MIX.gale)); for (let i = 0; i < FRAME; i++) { const g = g0 + dg * i, f = (f0 + df * i) * g * m; L[i] += ol[i] * g + (B[BUS.cityL][i] * c + (cabin ? 0 : B[BUS.earL][i] * w * q1)) * f; R[i] += or[i] * g + (B[BUS.cityR][i] * c + (cabin ? 0 : B[BUS.earR][i] * w * q1)) * f; }
    }
    // ---- cierre: fuera el retumbo, los graves al centro, un compresor suave
    this.hp[0].run(L, L, FRAME); this.hp[1].run(R, R, FRAME); const s = this.t; for (let i = 0; i < FRAME; i++) s[i] = .5 * (L[i] - R[i]); this.low.run(s, s, FRAME); for (let i = 0; i < FRAME; i++) { L[i] -= s[i]; R[i] += s[i]; } this.glue.run(L, R, FRAME);
    // ---- inicio, pausa, un coche que se pone en otro sitio: baja en 30 ms, sube en 70
    const down = silent || moved, to = down ? Math.max(0, level0 - FRAME / (.030 * SR)) : Math.min(1, level0 + FRAME / (.070 * SR)); this.level = to; if (moved && to === 0) { const q = this.rows[ROWS - 1].x; this.jump = q[C.jump]; x.set(q); this.motor.snap(q); this.clear(true, true); this.inside = q[C.inside]; }
    const g0 = level0 * level0 * was[0], dg = (to * to * vol[0] - g0) / FRAME; for (let i = 0; i < FRAME; i++) { const g = g0 + dg * i; L[i] *= g; R[i] *= g; }
    this.tones.add(L, R, vol[0], this.paused); this.finish(L, R);
  }
  private finish(L: Float32Array, R: Float32Array) { this.limiter.run(L, R); this.limiter.run(L, R, BLOCK); }
}
