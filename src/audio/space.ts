/** El coche oído desde la calle: el tiempo que tarda el sonido en llegar (solo eso ya da el cambio de tono al pasar), la distancia, hacia dónde mira cada cosa, su reflejo en el suelo mojado y las fachadas que contestan.
 *  Todo se calcula visto desde el coche; quien escucha se mueve a su alrededor. Viene del Space de RallyBench (Matthew Abides, MIT), con una calle en vez de un bosque. */
import { Biquad, BLOCK, clamp, db, design, FRAME, Matrix, Slow, SR, sst } from './dsp.ts';
import type { Kit } from './kit.ts';

/** wheel: las cuatro ruedas, en el orden de siempre (delante izquierda, delante derecha, detrás izquierda, detrás derecha) */
export const SRC = { rearMotor: 0, frontMotor: 1, horn: 2, body: 3, wheel: 4 } as const;
/** Dónde está cada cosa (derecha, delante, arriba), hacia dónde mira (1 delante, −1 detrás) y cuánto queda de lado y por el lado contrario: graves, medios, agudos. Y su parte en el eco. */
const PLACE: { at: number[]; face: number; side: number[]; back: number[]; echo: number }[] = [
  { at: [0, -1.38, .34], face: -1, side: [1, .94, .86], back: [.86, .66, .44], echo: .6 },
  { at: [0, 1.38, .36], face: 1, side: [1, .94, .86], back: [.80, .56, .34], echo: .6 },
  { at: [0, 2.05, .32], face: 1, side: [.95, .82, .66], back: [.72, .46, .26], echo: .7 },
  { at: [0, 0, .5], face: -1, side: [1, 1, 1], back: [1, .9, .8], echo: 1 },
  { at: [-.79, 1.44, .12], face: 1, side: [1, 1, 1], back: [.85, .75, .60], echo: .35 }, { at: [.79, 1.44, .12], face: 1, side: [1, 1, 1], back: [.85, .75, .60], echo: .35 },
  { at: [-.79, -1.44, .12], face: -1, side: [1, 1, 1], back: [.85, .75, .60], echo: .35 }, { at: [.79, -1.44, .12], face: -1, side: [1, 1, 1], back: [.85, .75, .60], echo: .35 },
];
/** dB por metro en las tres bandas: aire húmedo. Ecos sueltos: paños de fachada a los dos lados, cada GAP metros, que el coche va dejando atrás. */
const AIR = [0, .006, .035], N = PLACE.length, SOUND = 340, EARS = .11, TREES = 8, GAP = 13, SPAN = TREES / 2 * GAP, RING = 1 << 16, MASK = RING - 1, WOOD = 1024;
/** El nivel cae con r^−0,84: el oído sigue a un coche mejor que un sonómetro. */
const near = (r: number) => Math.pow(r * r + .81, -.42);

/** Un sitio desde el que se escucha. Hay dos, para fundir un corte de cámara. */
class Place {
  private z = new Float64Array(10); private go = new Float64Array(5); private d = new Float64Array(4 * N + TREES); private g = new Float64Array(4 * N + 2 * TREES); private lp = [new Biquad(design.lp1(5200)), new Biquad(design.lp1(5200))]; private open = .3; private fresh = true; private mirror = new Float32Array(BLOCK);
  /** share in the mix, now and at the end of the block */ gain = 0; goal = 0; /** the hand on the fader for this place, now and at the end of the block */ fader = 1; want = 1;
  /** Salto a otro sitio. */
  jump() { this.fresh = true; }
  /** El camino de quien escucha sin los tirones de cada imagen: dos filtros seguidos, 45 ms. */
  private follow(x: number, y: number, z: number, rx: number, ry: number) { const Z = this.z, G = this.go, k = this.fresh ? 1 : .058; G[0] = x; G[1] = y; G[2] = z; G[3] = rx; G[4] = ry; for (let i = 0; i < 5; i++) { Z[i] += (G[i] - Z[i]) * k; Z[5 + i] += (Z[i] - Z[5 + i]) * k; } }

  /** Suma un bloque a l, r (de las memorias de cada fuente, desde la muestra `at`) y a la entrada del eco (desde `atEcho`). */
  run(p: ArrayLike<number>, street: Street, src: Float32Array[], mix: Float32Array, w: number, l: Float32Array, r: Float32Array, el: Float32Array, er: Float32Array, atEcho: number, at: number, flick: Slow) {
    this.follow(p[0], p[1], p[2], p[3], p[4]); const Z = this.z, x = Z[5], y = Z[6], z = Z[7], q = Math.hypot(Z[8], Z[9]) || 1, rx = Z[8] / q, ry = Z[9] / q, fx = -ry, fy = rx, D = this.d, G = this.g, first = this.fresh, c52 = .6157, s52 = .7880, f0 = this.gain * this.fader, f1 = this.goal * this.want; this.gain = this.goal; this.fader = this.want; if (first) this.open = street.open; else this.open += clamp(street.open - this.open, -.0008, .0008);
    for (let e = 0; e < 2; e++) {
      const sg = e ? 1 : -1, wide = (1 - Math.min(1, Math.abs(x) / 3)) * clamp((Math.abs(y) - 2) / 2.5, 0, 1), ex = x + rx * sg * EARS, ey = y + ry * sg * EARS, out = e ? r : l, M = this.mirror, ax = fx * c52 + rx * sg * s52, ay = fy * c52 + ry * sg * s52; M.fill(0);
      for (let k = 0; k < N; k++) {
        if (k >= SRC.wheel) { this.wheel(src[k], w, PLACE[k].at, x, y, z, rx, ry, 2 * k + e, sg, wide, f0, f1, out, at, first); continue; }
        const P = PLACE[k].at, dx = P[0] - ex, dy = P[1] - ey, dz = P[2] - z, s2 = dx * dx + dy * dy, d1 = Math.sqrt(s2 + dz * dz), mic = .60 + .40 * (dx * ax + dy * ay) / Math.max(d1, .05), i = 2 * k + e, g = mic * near(d1), late = clamp(d1 / SOUND * SR, 0, RING - 4 * FRAME) + 3; if (first) { D[i] = late; G[i] = g; }
        this.read(src[k], w, D[i], late, G[i] * f0, g * f1, out, at); D[i] = late; G[i] = g;
        { const uz = -P[2] - z, d2 = Math.sqrt(s2 + uz * uz), j = 2 * N + i, h = mic * near(d2) * .55, lag = clamp(d2 / SOUND * SR, 0, RING - 4 * FRAME) + 3; if (first) { D[j] = lag; G[j] = h; } this.read(src[k], w, D[j], lag, G[j] * f0, h * f1, M, 0); D[j] = lag; G[j] = h; }
      }
      this.lp[e].run(M); for (let i = 0; i < BLOCK; i++) out[at + i] += M[i];
    }
    // ---- los paños de fachada de los dos lados devuelven el sonido, cada uno por su camino. Están quietos en la calle: vistos desde el coche se quedan atrás, y al final de la fila vuelven a empezar delante, callados
    const v = flick.v, cs = Math.cos(street.turn), sn = Math.sin(street.turn);
    for (let t = 0; t < TREES; t++) {
      const side = t & 1 ? 1 : -1, wall = side > 0 ? street.right : street.left, along = ((((t >> 1) * GAP + (t & 1 ? GAP / 2 : 0) - street.gone) % SPAN) + SPAN) % SPAN - SPAN / 2, fade = Math.min(1, (SPAN / 2 - Math.abs(along)) / 9), qx = side * wall * cs + along * sn, qy = along * cs - side * wall * sn, d1 = Math.hypot(qx, qy, 3), d2 = Math.hypot(qx - x, qy - y, 3 - z), lag = clamp((d1 + d2) / SOUND * SR - WOOD, 4, RING - 4 * FRAME), j = 4 * N + t, u = ((qx - x) * rx + (qy - y) * ry) / Math.max(d2, .5), h = near(d1 + d2) * .62 * clamp((44 - wall) / 26, 0, 1) * fade * (.6 + .5 * v[t]), gl = h * Math.sqrt(1 - u * .8), gr = h * Math.sqrt(1 + u * .8), i = j + t; if (first) { D[j] = lag; G[i] = gl; G[i + 1] = gr; }
      if (Math.abs(lag - D[j]) > 60) { D[j] = lag; G[i] = G[i + 1] = 0; }
      this.scatter(mix, w, D[j], lag, G[i] * f0, gl * f1, G[i + 1] * f0, gr * f1, el, er, atEcho); D[j] = lag; G[i] = gl; G[i + 1] = gr;
    }
    this.fresh = false;
  }

  /** Una rueda: ruido ancho. Llega a los dos oídos a la vez y el lado lo dice solo el volumen: con el retraso de cada oído, dos ruidos simétricos se restan en unos altavoces.
   *  Con la cámara detrás del coche se abren más de lo que están (`wide`): si no, todo saldría del centro. */
  private wheel(R: Float32Array, w: number, P: number[], x: number, y: number, z: number, rx: number, ry: number, i: number, sg: number, wide: number, f0: number, f1: number, out: Float32Array, at: number, first: boolean) {
    const D = this.d, G = this.g, dx = P[0] - x, dy = P[1] - y, dz = P[2] - z, d = Math.max(.05, Math.sqrt(dx * dx + dy * dy + dz * dz)), pan = clamp((dx * rx + dy * ry) / d * (1 + 3.4 * wide), -.85, .85), g = 1.414 * (.60 + .246 * (dy * rx - dx * ry) / d) * near(d) * Math.sin((1 + sg * pan) * Math.PI / 4), late = clamp(d / SOUND * SR, 0, RING - 4 * FRAME) + 3;
    if (first) { D[i] = late; G[i] = g; } this.read(R, w, D[i], late, G[i] * f0, g * f1, out, at); D[i] = late; G[i] = g;
  }

  /** Lee una fuente con un retraso de d0 a d1 muestras y volumen de g0 a g1. */
  private read(R: Float32Array, w: number, d0: number, d1: number, g0: number, g1: number, out: Float32Array, at: number) {
    if (g0 < 1e-7 && g1 < 1e-7) return; const dd = 1 - (d1 - d0) / BLOCK, dg = (g1 - g0) / BLOCK; let p = w + RING - d0, g = g0;
    for (let i = 0; i < BLOCK; i++) { const k = p | 0, f = p - k, a = R[(k - 1) & MASK], b = R[k & MASK], c = R[(k + 1) & MASK], e = R[(k + 2) & MASK]; out[at + i] += (b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)))) * g; p += dd; g += dg; }
  }
  private scatter(R: Float32Array, w: number, d0: number, d1: number, l0: number, l1: number, r0: number, r1: number, l: Float32Array, r: Float32Array, at: number) {
    const dd = 1 - (d1 - d0) / BLOCK, dl = (l1 - l0) / BLOCK, dr = (r1 - r0) / BLOCK; let p = w + RING - d0, gl = l0, gr = r0; for (let i = 0; i < BLOCK; i++) { const k = p | 0, f = p - k, b = R[k & MASK], y = b + (R[(k + 1) & MASK] - b) * f; l[at + i] += y * gl; r[at + i] += y * gr; p += dd; gl += dl; gr += dr; }
  }
}

/** La calle vista desde el coche: metros a las fachadas de cada lado, cielo abierto 0 … 1, giro de la calle contra el coche (rad, horario) y metros recorridos. */
export interface Street { left: number; right: number; open: number; turn: number; gone: number }

export class Space {
  /** Señales secas de este tramo, como medidas a un metro. */
  readonly src = Array.from({ length: N }, () => new Float32Array(FRAME));
  private ring = Array.from({ length: N }, () => new Float32Array(RING)); private mix = new Float32Array(RING); private w = 0; private lo: Biquad[]; private hi: Biquad[]; private bands = new Float64Array(3 * N).fill(1); private a = new Float32Array(FRAME); private b = new Float32Array(FRAME); private m = new Float32Array(FRAME);
  private one: Place; private two: Place; private shot = -1; private flick = new Slow(Array(TREES).fill(34), 55, 2); private bp = new Biquad(design.bp1(130, 5200)); private dull = new Biquad(design.shelf(1800, -5));
  private wood: Matrix; private el = new Float32Array(WOOD); private er = new Float32Array(WOOD); private e2 = new Float32Array(WOOD); private outL = new Float32Array(WOOD); private outR = new Float32Array(WOOD); private fill = 0;
  constructor(kit: Kit) {
    this.one = new Place(); this.two = new Place(); this.one.gain = this.one.goal = 1; this.lo = PLACE.map(() => new Biquad(design.lp1(480))); this.hi = PLACE.map(() => new Biquad(design.hp1(3000)));
    this.wood = new Matrix(WOOD, 4, 2, 1e-3); for (let o = 0; o < 2; o++) for (let e = 0; e < 2; e++) this.wood.route(2 * o + e, e, kit.street(o, e));
  }

  /** No queda nada de lo que se oía fuera (el coche se ha puesto en otro sitio). */
  clear() { for (const q of this.ring) q.fill(0); this.mix.fill(0); this.el.fill(0); this.er.fill(0); this.outL.fill(0); this.outR.fill(0); this.wood.clear(); this.shot = -1; this.one.jump(); this.one.gain = this.one.goal = 1; this.two.gain = this.two.goal = 0; }

  /** Un tramo. p0, p1 = quien escucha (x, y, z, mano derecha x, y) al final de los dos bloques, `shot` = número del sitio de cámara, street = la calle, echo = lo que contesta, level = volumen que debe tener este sitio. Se suma a l, r. */
  run(p0: ArrayLike<number>, p1: ArrayLike<number>, shot: number, street: Street, echo: number, level: number, l: Float32Array, r: Float32Array) {
    const H = this.hold, G = this.go, cut = shot !== this.shot; if (cut) { if (this.shot >= 0) { const o = this.one; this.one = this.two; this.two = o; o.goal = o.gain; o.want = o.fader; this.one.gain = 0; } this.shot = shot; this.one.jump(); this.one.fader = level; H.set(this.was); } else for (let i = 0; i < 5; i++) G[i] = p1[i] - this.was[i];
    for (let i = 0; i < 5; i++) { H[i] += G[i]; this.was[i] = p1[i]; }                         // el sitio viejo sigue su camino mientras se apaga
    this.leave(p1); const step = BLOCK / (.080 * SR);
    for (let h = 0; h < 2; h++) {
      const p = h || cut ? p1 : p0, at = h * BLOCK, w = this.w + at; this.one.want = this.one.fader + (level - this.one.fader) * .01; this.one.goal = Math.min(1, this.one.gain + step); this.two.goal = Math.max(0, this.two.gain - step); this.flick.next();
      this.one.run(p, street, this.ring, this.mix, w, l, r, this.el, this.er, this.fill + at, at, this.flick); if (this.two.gain > 0) this.two.run(H, street, this.ring, this.mix, w, l, r, this.el, this.er, this.fill + at, at, this.flick);
    }
    this.w = (this.w + FRAME) & MASK; for (let i = 0; i < FRAME; i++) { l[i] += this.outL[this.fill + i]; r[i] += this.outR[this.fill + i]; } this.fill += FRAME;
    if (this.fill === WOOD) { this.fill = 0; this.echo += (echo - this.echo) * .2; const k = sst(.25, .75, street.open) * this.echo, c = this.echo - k; for (let o = 0; o < 2; o++) { const g = o ? k : c; for (let i = 0; i < WOOD; i++) this.e2[i] = this.el[i] * g; this.wood.feed(2 * o, this.e2); for (let i = 0; i < WOOD; i++) this.e2[i] = this.er[i] * g; this.wood.feed(2 * o + 1, this.e2); } this.wood.collect(0, this.outL); this.wood.collect(1, this.outR); this.el.fill(0); this.er.fill(0); }
  }
  private echo = 1; private hold = new Float64Array(5); private go = new Float64Array(5); private was = new Float64Array(5);

  /** Las fuentes salen del coche: tres bandas, según hacia dónde está quien escucha y el aire que cruzan; y a sus memorias. */
  private leave(p: ArrayLike<number>) {
    const m = this.m; m.fill(0);
    for (let k = 0; k < N; k++) {
      const P = PLACE[k], x = this.src[k], R = this.ring[k], dx = p[0] - P.at[0], dy = p[1] - P.at[1], dz = p[2] - P.at[2], d = Math.max(.2, Math.hypot(dx, dy, dz)), c = dy * P.face / d, /** la rueda del otro lado queda tapada por el coche */ near = k >= SRC.wheel ? Math.sqrt(1 + .6 * clamp(Math.sign(P.at[0]) * p[0] / d, -1, 1)) : 1, G = this.bands, w = this.w; this.lo[k].run(x, this.a, FRAME); this.hi[k].run(x, this.b, FRAME);
      const g = (b: number) => (c > 0 ? P.side[b] + (1 - P.side[b]) * Math.pow(c, 1.5) : P.side[b] - (P.back[b] - P.side[b]) * c) * near * db(-AIR[b] * d), l1 = g(0), m1 = g(1), h1 = g(2), l0 = G[3 * k], m0 = G[3 * k + 1], h0 = G[3 * k + 2], n = 1 / FRAME; G[3 * k] = l1; G[3 * k + 1] = m1; G[3 * k + 2] = h1;
      for (let i = 0; i < FRAME; i++) { const a = this.a[i], b = this.b[i], u = i * n, v = x[i]; R[w + i] = a * (l0 + (l1 - l0) * u) + b * (h0 + (h1 - h0) * u) + (v - a - b) * (m0 + (m1 - m0) * u); m[i] += v * P.echo; }
    }
    this.bp.run(m, m, FRAME); this.dull.run(m, m, FRAME); this.mix.set(m, this.w);
  }
}
