/** Gente calculada: un murmullo de conversaciones, un público que grita, palmas; y sueltos, un grito, un silbido, un cubierto y el chasquido de una bandera.
 *  Cada voz es una garganta (una onda en diente de sierra que sube y baja de tono) y una boca (cuatro resonancias que van de vocal en vocal). Con dieciséis a la vez ya no se entiende nada y se oye gente.
 *  El reparto de graves y agudos de cada grupo se iguala al del habla y al del grito publicados (ANSI S3.5: voz alzada y grito). Encima va el eco de la calle.
 *  Se hace una vez al arrancar, a 24 kHz; quien lo lee va a media velocidad (vecinos.ts). */
import { clamp, FFT, Rand } from './dsp.ts';

/** muestras por segundo y largo de los tres sonidos sin fin: 5,5 s */
export const FV = 24000, NV = 1 << 17;
const H = 96, DT = H / FV;
/** Vocales del castellano: las tres primeras resonancias de un hombre, Hz. Lo que se dice hablando y lo que se grita. */
const VOCAL: Record<string, number[]> = { a: [740, 1380, 2520], e: [470, 1900, 2600], i: [310, 2230, 2980], o: [490, 960, 2480], u: [340, 790, 2340] }, HABLA = 'aaaaaeeeeeoooiiu', GRITA = 'eeeeeaaaoou';
/** Un trozo de habla: segundos, vocal, fuerza de la voz, soplo, siseo, y el tono al empezar y al acabar (1 = el suyo). */
type Trozo = [number, string, number, number, number, number, number];

/** Dice una lista de trozos desde la muestra `p`, dando la vuelta al llegar al final de `y`. Devuelve dónde acaba. */
function dice(y: Float32Array, p: number, T: Trozo[], r: Rand, f0: number, largo: number, grito: boolean): number {
  const m = y.length - 1, /** cuatro resonancias dejan la voz sin agudos: se le devuelven */ brillo = grito ? 2.6 : 1.5, B = [grito ? 130 : 75, grito ? 150 : 100, 170, 260].map(b => Math.exp(-Math.PI * b / FV)), F = [...VOCAL[T[0][1]].map(f => f * largo), 3600 * largo], Y1 = [0, 0, 0, 0], Y2 = [0, 0, 0, 0], A = [0, 0, 0, 0], b1 = [0, 0, 0, 0], b2 = B.map(b => -b * b), sigue = grito ? .11 : .28, baila = r.range(4.6, 6.2) * 2 * Math.PI * DT;
  let ph = r.next(), voz = 0, soplo = 0, sis = 0, tono = T[0][5], n1 = 0, s = r.u32() | 1, x1 = 0, ronco = 0, tiembla = 0, vaga = 0, agudo = 0, onda = r.next() * 6;
  for (const [seg, v, aV, aS, aF, t0, t1] of T) {
    const pasos = Math.max(1, Math.round(seg / DT)), V = VOCAL[v]; for (let q = 0; q < pasos; q++) {
      for (let i = 0; i < 3; i++) F[i] += (V[i] * largo * (grito && !i ? 1.18 : 1) - F[i]) * .22;
      // el tono sigue a la frase con pereza, tiembla un poco y se va: ninguna voz es recta
      tono += (t0 + (t1 - t0) * (q + .5) / pasos - tono) * sigue; tiembla += (r.normal() - tiembla) * .25; vaga += (r.normal() - vaga) * .03; onda += baila; if (grito) ronco += (r.normal() - ronco) * .7; const f = f0 * tono * (1 + (grito ? .016 : .012) * tiembla + .13 * vaga * (grito ? 1 : .6) + (grito ? .013 : .006) * Math.sin(onda)), d = f / FV, v0 = voz, s0 = soplo, z0 = sis; voz += (aV * (1 + (grito ? .30 * ronco : .04 * tiembla)) - voz) * .45; soplo += (aS - soplo) * .5; sis += (aF - sis) * .5;
      for (let i = 0; i < 4; i++) { b1[i] = 2 * B[i] * Math.cos(2 * Math.PI * Math.min(F[i], 11000) / FV); A[i] = 1 - b1[i] - b2[i]; }
      for (let i = 0; i < H; i++) {
        const u = i / H; ph += d; if (ph >= 1) ph -= 1; s = Math.imul(s, 1664525) + 1013904223 | 0; const n = s * 4.656612873e-10, g = v0 + (voz - v0) * u; let x = (1 - 2 * ph) * g + n * (s0 + (soplo - s0) * u + .05 * g); const e = x; agudo += (x - x1 - agudo) * .72; if (grito) x = 1.9 * x - 1.35 * x1; x1 = e;
        for (let k = 0; k < 4; k++) { const o = A[k] * x + b1[k] * Y1[k] + b2[k] * Y2[k]; Y2[k] = Y1[k]; Y1[k] = o; x = o; } y[(p + i) & m] += x + brillo * agudo + (n - n1) * (z0 + (sis - z0) * u); n1 = n;
      } p += H;
    }
  } return p;
}

/** Una frase: sílabas de unas dos décimas, un tono que baja poco a poco y alguna ese. */
function frase(r: Rand): Trozo[] {
  const n = 4 + r.int(10), T: Trozo[] = []; let tono = r.range(1.08, 1.22); const baja = r.range(.018, .035), sube = r.next() < .25;
  for (let i = 0; i < n; i++) { const v = HABLA[r.int(HABLA.length)], acento = r.next() < .35 ? r.range(1.06, 1.2) : 1, q = r.next(), a = tono * acento, b = i === n - 1 ? a * (sube ? 1.25 : .8) : a * .96; if (q < .22) T.push([r.range(.055, .09), v, 0, .02, r.range(.05, .12), a, a]); else if (q < .62) { T.push([r.range(.03, .06), v, r.next() < .4 ? .10 : 0, 0, 0, a, a]); T.push([.010, v, .1, .35, .05, a, a]); } else T.push([r.range(.04, .07), v, .35, 0, 0, a, a]); T.push([r.range(.06, .13) * (i === n - 1 ? 1.6 : 1), v, acento > 1 ? 1 : .8, .01, 0, a, b]); tono -= baja; }
  T.push([.03, T[T.length - 1][1], 0, 0, 0, .8, .8]); return T;
}
/** Un grito de ánimo: una vocal larga que sube y cae, o dos o tres sílabas fuertes. */
function animo(r: Rand): Trozo[] {
  if (r.next() < .62) { const v = GRITA[r.int(GRITA.length)], w = r.next() < .3 ? GRITA[r.int(GRITA.length)] : v, d = r.range(.45, 1.5), alto = r.range(1.05, 1.35); return [[.05, v, .3, .05, 0, .8, .9], [d * .28, v, 1, .04, 0, .9, alto], [d * .47, v, 1, .04, 0, alto, alto * r.range(.88, 1.03)], [d * .25, w, .7, .05, 0, alto * .95, .72], [.06, w, 0, .02, 0, .7, .65]]; }
  const T: Trozo[] = [], n = 2 + r.int(2); for (let i = 0; i < n; i++) { const v = 'aeoa'[r.int(4)], a = i === n - 1 ? 1.2 : 1; T.push([r.range(.03, .06), v, .1, .1, 0, a, a], [r.range(.12, .3) * (i === n - 1 ? 1.5 : 1), v, 1, .03, 0, a, i === n - 1 ? .85 : a]); } T.push([.05, 'a', 0, 0, 0, .8, .7]); return T;
}
/** Mujer u hombre: su tono, Hz, y el tamaño de su boca (1 = hombre). Gritando, el doble de agudo. */
const persona = (r: Rand, i: number, grita: boolean): [number, number] => i & 1 ? [r.range(180, 228) * (grita ? 1.75 : 1), r.range(1.12, 1.2)] : [r.range(98, 138) * (grita ? 2.05 : 1), r.range(.97, 1.04)];

/** Fuerza por octavas, dB respecto a 500 Hz: voz alzada y grito (ANSI S3.5-1997, tabla 3; por debajo de 250 Hz, estimado). */
const ALZADA: [number, number][] = [[63, -30], [125, -7], [250, -4.2], [500, 0], [1000, -3.3], [2000, -8.8], [4000, -14.4], [8000, -23.1]], GRITO: [number, number][] = [[63, -45], [125, -27], [250, -9.7], [500, 0], [1000, 5.1], [2000, 1.1], [4000, -5.8], [8000, -16.5]];

/** Mete el eco (lo que llega directo, ocho fachadas y una cola de 0,9 s) e iguala el espectro medio. Va dentro del propio sonido, así que no gasta nada al sonar. */
class Calle {
  private f = new FFT(NV); private hr = new Float64Array(NV); private hi = new Float64Array(NV);
  constructor(r: Rand) { const h = new Float64Array(NV); h[0] = 1; for (let i = 0; i < 8; i++) h[Math.round(r.range(.012, .095) * FV)] += r.range(-.22, .22); let z = 0; for (let i = Math.round(.02 * FV); i < 1.1 * FV; i++) { z += (r.normal() - z) * .5; h[i] += z * .021 * Math.exp(-6.9 * i / FV / .9); } this.va(h); this.hr.set(this.f.outRe); this.hi.set(this.f.outIm); }
  private va(y: ArrayLike<number>) { const f = this.f; f.re.set(y); f.im.fill(0); f.run(); }
  /** Deja `y` con volumen 1 (RMS). */
  pon(y: Float32Array, banda?: [number, number][]) {
    const n = NV, h = n >> 1, f = this.f, hz = FV / n; this.va(y); const A = f.outRe.slice(0, h + 1), B = f.outIm.slice(0, h + 1), PASO = 12, BINS = 12 * PASO, bin = (k: number) => clamp(Math.round(PASO * Math.log2(k * hz / 40)), 0, BINS - 1), g = new Float64Array(BINS); for (let k = 0; k <= h; k++) { const a = A[k], b = B[k], c = this.hr[k], d = this.hi[k]; A[k] = a * c - b * d; B[k] = a * d + b * c; }
    if (banda) {
      const e = new Float64Array(BINS); for (let k = 1; k < h; k++) e[bin(k)] += A[k] * A[k] + B[k] * B[k]; const sube = banda.map(() => 0), curva = () => { for (let b = 0; b < BINS; b++) { const c = 40 * 2 ** (b / PASO), q = clamp(Math.log2(c / banda[0][0]), 0, banda.length - 1.001), i = q | 0; g[b] = sube[i] + (sube[i + 1] - sube[i]) * (q - i); } };
      for (let v = 0; v < 6; v++) { curva(); const hay = banda.map(([c]) => { let s = 0; for (let b = 0; b < BINS; b++) { const x = 40 * 2 ** (b / PASO) / c; if (x >= .7072 && x < 1.4142) s += e[b] * 10 ** (g[b] / 10); } return 10 * Math.log10(s + 1e-12); }), cero = hay[banda.findIndex(q => q[0] === 500)]; banda.forEach(([, d], i) => { sube[i] = clamp(sube[i] + d + cero - hay[i], -24, 16); }); } curva();
    }
    const re = f.re, im = f.im; re.fill(0); im.fill(0); for (let k = 1; k < h; k++) { const u = 10 ** (g[bin(k)] / 20), a = A[k] * u, b = B[k] * u; re[k] = re[n - k] = a; im[k] = -b; im[n - k] = b; } f.run(); let s = 0; for (let i = 0; i < n; i++) { y[i] = f.outRe[i]; s += y[i] * y[i]; } s = 1 / Math.sqrt(s / n + 1e-30); for (let i = 0; i < n; i++) y[i] *= s; return y;
  }
}
const rms = (y: Float32Array) => { let e = 0; for (const q of y) e += q * q; return Math.sqrt(e / y.length + 1e-20); };
/** Lo mismo, contando más los agudos, como el oído: ninguna voz del grupo sobresale y se reconoce en cada vuelta. */ const fuerza = (y: Float32Array) => { let e = 0, a = 0; for (const q of y) { const d = q - .85 * a; a = q; e += d * d; } return Math.sqrt(e / y.length + 1e-20); };

export interface Voces { murmullo: Float32Array; vitor: Float32Array; palmas: Float32Array }
export function voces(seed = 41): Voces {
  const r = new Rand(seed), murmullo = new Float32Array(NV), vitor = new Float32Array(NV), palmas = new Float32Array(NV), t = new Float32Array(NV);
  /** cuántas personas, cuánto rato habla cada una, qué dice y cuánto calla */ const grupo = (y: Float32Array, n: number, parte: number, grita: boolean, calla: number) => { for (let i = 0; i < n; i++) { t.fill(0); const [f0, l] = persona(r, i, grita); let p = r.int(NV); const fin = p + NV * parte; while (p < fin) { p = dice(t, p, grita ? animo(r) : frase(r), r, grita ? f0 * r.range(.92, 1.08) : f0, l, grita); p += Math.round(r.range(.1, calla) * FV); } const g = r.lognormal(0, .18) / fuerza(t); for (let k = 0; k < NV; k++) y[k] += g * t[k]; } };
  grupo(murmullo, 16, .93, false, 1.1); grupo(vitor, 28, .90, true, .9);
  // palmas: cada persona tiene las suyas, con su hueco entre las manos y su ritmo
  for (let i = 0; i < 46; i++) { const n = 420, c = new Float32Array(n), f = r.range(750, 2300), q = Math.exp(-Math.PI * f / r.range(1.6, 3.2) / FV), b1 = 2 * q * Math.cos(2 * Math.PI * f / FV), b2 = -q * q, tau = r.range(.0022, .0055) * FV; let u = 0, w = 0; for (let k = 0; k < n; k++) { const x = r.normal() * Math.exp(-k / tau), o = x * (1 - q) * 3 + b1 * u + b2 * w; w = u; u = o; c[k] = o + .22 * x; } const cada = FV / r.range(2.9, 4.7), g = r.lognormal(0, .35) / rms(c); for (let p = r.next() * cada; p < NV; p += cada * (1 + .07 * r.normal())) { const a = g * r.lognormal(0, .22), o = p | 0; for (let k = 0; k < n; k++) palmas[(o + k) & (NV - 1)] += a * c[k]; } }
  const C = new Calle(r); return { murmullo: C.pon(murmullo, ALZADA), vitor: C.pon(vitor, GRITO), palmas: C.pon(palmas) };
}

/** Un sonido suelto, a 48 kHz y con pico 1, con tres rebotes de fachada. */
function suelto(y: Float32Array, r: Rand, eco: number): Float32Array {
  const n = y.length, z = y.slice(); for (let e = 0; e < 3; e++) { const d = Math.round(r.range(.018, .10) * FV), g = eco * r.range(.5, 1) * (r.next() < .5 ? -1 : 1); let l = 0; for (let i = d; i < n; i++) { l += (y[i - d] - l) * .45; z[i] += g * l; } } const o = new Float32Array(2 * n); let top = 1e-9; for (let i = 0; i < n; i++) { const e = Math.min(1, (n - i) / 600), a = z[i] * e, b = (i + 1 < n ? z[i + 1] : 0) * e; o[2 * i] = a; o[2 * i + 1] = .5 * (a + b); top = Math.max(top, Math.abs(a)); } for (let i = 0; i < 2 * n; i++) o[i] /= top; return o;
}
const juego = (count: number, seg: number, haz: (y: Float32Array, i: number) => void, r: Rand, eco: number) => { const n = Math.round(seg * FV), data = new Float32Array(2 * n * count); for (let i = 0; i < count; i++) { const y = new Float32Array(n); haz(y, i); data.set(suelto(y, r, eco), 2 * n * i); } return { data, count, scale: 1 }; };
/** Para el Sampler, junto a los golpes cortos de kit.ts. */
export function sueltos(seed = 43) {
  const r = new Rand(seed), z = new Float32Array(1 << 16); return {
    grito: juego(8, 1.7, (y, i) => { z.fill(0); const [f0, l] = persona(r, i, true); dice(z, 0, animo(r), r, f0, l, true); let a = 0; for (let k = 0; k < y.length; k++) { a += (z[k] - a) * .52; y[k] = a; } }, r, .28),
    /** silbido con los dedos: sube, se queda y cae */ silbido: juego(4, 1.0, (y, i) => { const a = r.range(1350, 1700), b = r.range(2300, 2900), d = r.range(.35, .7), dos = i & 1; let p = 0, e = 0; for (let k = 0; k < y.length; k++) { const t = k / FV, u = dos ? t % (d * .55) / (d * .55) : t / d, on = t < (dos ? 1.1 * d : d) ? 1 : 0, f = a + (b - a) * Math.sin(Math.PI * clamp(u, 0, 1) ** .6) ** 1.4; e += (on * Math.min(1, u * 12) * Math.min(1, (1 - Math.min(u, 1)) * 9) - e) * .02; p += f * (1 + .004 * Math.sin(2 * Math.PI * 27 * t)) / FV; y[k] = e * (Math.sin(2 * Math.PI * p) + .10 * r.normal() + .12 * Math.sin(4 * Math.PI * p)); } }, r, .35),
    /** cubierto contra un plato, o una copa */ cubierto: juego(8, .30, (y, i) => { const golpes = 1 + r.int(2); for (let g = 0; g < golpes; g++) { const o = g ? Math.round(r.range(.03, .09) * FV) : 0, base = i & 1 ? r.range(2100, 2900) : r.range(3200, 4600), a = g ? .5 : 1; for (const [m, d, v] of [[1, .055, 1], [1.52, .040, .55], [2.31, .026, .5], [2.9, .018, .35], [.46, .012, .5]]) { const f = base * m * r.lognormal(0, .03), w = 2 * Math.PI * Math.min(f, 11000) / FV, s = r.range(.6, 1.1) * d * FV; for (let k = 0; k + o < y.length; k++) y[k + o] += a * v * Math.sin(w * k) * Math.exp(-k / s); } } }, r, .2),
    /** la bandera baja: aire y un restallido de tela */ tela: juego(4, .55, y => { let l = 0, b = 0, c = 0; const t0 = r.range(.10, .13), w = r.range(26, 36); for (let k = 0; k < y.length; k++) { const t = k / FV, n = r.normal(), aire = t < t0 ? (t / t0) ** 2 * .35 : .35 * Math.exp(-(t - t0) / .05), q = t - t0; l += (n - l) * .22; b += (l - b) * .05; c += (n - c) * .55; const res = q > 0 ? Math.exp(-q / .006) * 1.6 : 0, flap = q > 0 ? Math.exp(-q / .10) * Math.max(0, Math.sin(2 * Math.PI * w * q)) ** 3 * .55 : 0; y[k] = (l - b) * (aire + flap) * 2.2 + c * (res + .3 * flap); } }, r, .3),
  };
}
