/** Lo que el sintetizador necesita hecho de antemano. Se calcula aquí al arrancar (medio segundo) y no se lee de ningún fichero: ruidos con su espectro, golpes cortos y cómo responden el habitáculo y la calle.
 *  Los espectros salen de lo medido en coches de verdad; docs/sonido.md dice de dónde viene cada uno. */
import type { Clips } from './clips.ts';
import { Biquad, clamp, db, design, LOOP, noiseLoop, Rand, SR, Tape } from './dsp.ts';
import { sueltos, type Voces, voces } from './voces.ts';

/** Lo único que llega de fuera: las grabaciones de golpes, si ya están. */
export interface SoundData { clips?: Clips }

/** Espectros de los ruidos: [Hz, dB]. Cada uno queda con volumen 1 (RMS), así que las ganancias de los demás ficheros son volúmenes. */
const RUIDO: Record<string, [number, number][]> = {
  // ---- la calle, oída desde fuera: la rueda suena sobre todo entre 700 y 1300 Hz; el agua añade de 1,5 a 10 kHz
  rodar: [[30, -26], [60, -19], [125, -14], [250, -11], [400, -8], [630, -3], [800, 0], [1000, 0], [1250, -2.5], [1600, -6], [2500, -12], [4000, -18], [8000, -28], [16000, -42]],
  agua: [[150, -40], [315, -24], [630, -10], [1000, -3], [1600, 0], [2500, -1], [4000, -4.5], [6300, -9.5], [9000, -15], [12500, -22], [18000, -34]],
  /** rociada contra el paso de rueda */ rociada: [[60, -20], [125, -9], [250, -3], [500, 0], [1000, -1], [2000, -4], [4000, -9], [8000, -16], [16000, -28]],
  /** goma que arrastra en mojado: un rasgueo, no un chirrido */ rasga: [[100, -30], [250, -14], [500, -6], [800, -1], [1250, 0], [2000, -2], [3150, -6], [5000, -12], [10000, -22], [16000, -34]],
  // ---- lo mismo, dentro: chapa, moqueta y cristal doble dejan pasar lo grave
  retumba: [[22, -20], [32, -7], [45, -1], [63, 0], [90, -1], [125, -2], [180, -6], [250, -12], [400, -21], [800, -37], [2000, -58]],
  grano: [[80, -24], [160, -10], [250, -3], [315, 0], [450, -3], [630, -7], [1000, -14], [1600, -22], [3150, -34], [8000, -56]],
  silbo: [[150, -30], [300, -14], [600, -4], [900, 0], [1400, -3], [2200, -10], [3500, -19], [6000, -31], [12000, -52]],
  viento: [[25, -12], [50, -5], [100, 0], [200, -1], [400, -5], [800, -10], [1600, -16], [3150, -24], [6300, -34], [12500, -48]],
  /** aire que pega en un micrófono puesto en el coche */ racha: [[25, -3], [45, 0], [90, -3], [180, -8], [400, -14], [900, -20], [2000, -28], [5000, -40], [12000, -58]],
  clima: [[50, -16], [100, -5], [200, 0], [400, -3], [800, -9], [1600, -16], [3150, -26], [8000, -44]],
  // ---- la ciudad de noche
  rumor: [[25, -8], [45, -1], [80, 0], [160, -4], [315, -9], [630, -13], [1000, -16], [1600, -22], [3150, -34], [8000, -56]],
  /** un coche lejano sobre mojado */ lejos: [[80, -14], [200, -7], [500, -2], [900, 0], [1500, -4], [2500, -12], [5000, -26], [10000, -46]],
  ola: [[30, -10], [60, -3], [125, 0], [250, -2], [500, -4], [1000, -8], [2000, -14], [4000, -22], [8000, -33], [16000, -48]],
  espuma: [[200, -26], [500, -12], [1000, -5], [2000, -1], [3500, 0], [6000, -3], [9000, -8], [14000, -17]],
  // ---- lo demás
  disco: [[150, -26], [400, -10], [800, -3], [1300, 0], [2200, -5], [4000, -13], [8000, -26]],
  goma: [[200, -18], [500, -9], [900, 0], [1400, -2], [2200, -5], [3600, -12], [7000, -24], [14000, -40]],
  lluvia: [[200, -22], [500, -9], [1000, -3], [2000, 0], [4000, -2], [8000, -7], [16000, -18]],
  techo: [[80, -12], [160, -3], [300, 0], [600, -2], [1200, -7], [2500, -14], [5000, -24], [12000, -42]],
};
const LO = 20, HI = 20000, POINTS = 200;
/** dB a una frecuencia, en línea recta sobre el logaritmo; fuera de la tabla sigue con la última pendiente. */
function trace(t: [number, number][], hz: number): number { let i = 0; while (i < t.length - 2 && hz > t[i + 1][0]) i++; const [a, x] = t[i], [b, y] = t[i + 1]; return x + (y - x) * Math.log(hz / a) / Math.log(b / a); }

/** Un golpe corto hecho de modos que se apagan (Hz, s, volumen) y un soplo de ruido (volumen, s, graves y agudos que deja pasar). */
function knock(n: number, modes: number[][], puff: [number, number, number, number], r: Rand, spread = .06): Float32Array {
  const y = new Float32Array(n), z = new Float32Array(n), [a, tau, lo, hi] = puff; for (let i = 0; i < n; i++) z[i] = r.normal() * Math.exp(-i / SR / tau) * a; if (a) { new Biquad(design.hp2(lo)).run(z, z, n); new Biquad(design.lp2(hi)).run(z, z, n); }
  for (const [f0, t0, g0] of modes) { const f = f0 * r.lognormal(0, spread), t = t0 * r.lognormal(0, .12), g = g0 * r.lognormal(0, .15), w = 2 * Math.PI * f / SR; for (let i = 0; i < n; i++) y[i] += g * Math.sin(w * i) * Math.exp(-i / SR / t); }
  let top = 1e-9; for (let i = 0; i < n; i++) { y[i] += z[i]; const end = n - i; if (end < 200) y[i] *= end / 200; top = Math.max(top, Math.abs(y[i])); } for (let i = 0; i < n; i++) y[i] /= top; return y;
}
const several = (count: number, n: number, make: (i: number) => Float32Array) => { const data = new Float32Array(count * n); for (let i = 0; i < count; i++) data.set(make(i), i * n); return { data, count, scale: 1 }; };

export class Kit {
  private loops = new Map<string, Float32Array>(); private rand = new Rand(11);

  /** Ruido sin fin con uno de los espectros, volumen 1. */
  loop(name: string): Float32Array {
    let y = this.loops.get(name); if (y) return y; const t = RUIDO[name]; if (!t) throw new Error('no hay ruido ' + name); const c = new Float32Array(POINTS); for (let i = 0; i < POINTS; i++) c[i] = db(trace(t, LO * Math.pow(HI / LO, i / (POINTS - 1))));
    y = noiseLoop(c, LO, HI, this.rand); let e = 0; for (let i = 0; i < y.length; i++) e += y[i] * y[i]; const g = 1 / Math.sqrt(e / y.length); for (let i = 0; i < y.length; i++) y[i] *= g; this.loops.set(name, y); return y;
  }
  /** Cabezal que lee uno de esos ruidos. Los que no deben sonar iguales empiezan lejos unos de otros. */
  tape(name: string, start = 0) { return new Tape(this.loop(name), Math.round(start * LOOP)); }

  /** Gente que habla, que anima y que aplaude, sin fin. */
  voces(): Voces { return this.gente ??= voces(); } private gente: Voces | null = null;

  /** Golpes cortos para el Sampler, varias versiones de cada uno; pico 1. */
  sounds() {
    const r = this.rand, ms = (x: number) => Math.round(x * SR / 1000); return {
      /** la suspensión cierra: un golpe sordo y mullido */ golpe: several(8, ms(260), () => knock(ms(260), [[44, .060, 1], [71, .045, .55], [118, .030, .30], [190, .018, .14]], [.35, .012, 60, 420], r)),
      /** la rueda pisa un canto: junta, borde de pintura, bordillo */ canto: several(8, ms(90), () => knock(ms(90), [[96, .016, .8], [210, .010, .7], [430, .007, .45], [820, .005, .25]], [.55, .006, 180, 1900], r)),
      /** un diente del piano */ diente: several(8, ms(110), () => knock(ms(110), [[62, .024, 1], [128, .016, .7], [255, .010, .40], [520, .006, .18]], [.30, .007, 120, 1200], r)),
      /** baldosa de la acera */ baldosa: several(8, ms(70), () => knock(ms(70), [[150, .010, .6], [390, .007, .6], [900, .005, .4], [1700, .003, .2]], [.5, .004, 300, 3500], r)),
      /** arenilla contra los bajos */ china: several(10, ms(28), () => knock(ms(28), [[1500 + 900 * r.next(), .0030, .8], [2900 + 1500 * r.next(), .0020, .7], [5200, .0012, .3]], [.4, .0012, 900, 9000], r, .15)),
      /** gota que cae en un charco o en el cristal */ gota: several(12, ms(70), () => { const n = ms(70), y = new Float32Array(n), f = 700 * r.lognormal(0, .35), up = r.range(1.3, 2.2), t = r.range(.007, .016); let p = 0; for (let i = 0; i < n; i++) { const s = i / SR; p += f * (1 + (up - 1) * (1 - Math.exp(-s / .010))) / SR; y[i] = Math.sin(2 * Math.PI * p) * Math.exp(-s / t) * Math.min(1, i / 24) * Math.min(1, (n - i) / 200); } return y; }),
      /** el agua del charco pega en el paso de rueda */ plof: several(6, ms(320), () => knock(ms(320), [[58, .050, .7], [97, .040, .5], [160, .026, .3]], [.9, .070, 90, 2600], r)),
      /** la bomba del ABS */ bomba: several(5, ms(50), () => knock(ms(50), [[74, .011, 1], [155, .008, .6], [330, .005, .3]], [.25, .004, 100, 900], r)),
      /** el limpiaparabrisas da la vuelta */ vuelta: several(4, ms(120), () => knock(ms(120), [[120, .016, .8], [260, .010, .5]], [.35, .010, 120, 1500], r)),
      /** la calle: un grito, un silbido, un cubierto, la bandera */ ...sueltos(),
    };
  }

  /** El habitáculo: lo que llega directo y, en los primeros 90 ms, cristales, techo y asientos. Izquierda y derecha se parecen en los graves y se separan en los agudos. Del oído izquierdo y del derecho, para algo que suena a la izquierda (0), delante o detrás en medio (1) o a la derecha (2). */
  cabin(from: number): [Float32Array, Float32Array] {
    const n = 4096, out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)], near = from === 1 ? [1, 1] : from === 0 ? [1, .62] : [.62, 1], r = new Rand(300 + from), both = new Float32Array(n), low = new Biquad(design.lp1(260)); for (let i = 0; i < n; i++) both[i] = r.normal() * Math.exp(-i / SR / .022); low.run(both, both, n);
    for (let e = 0; e < 2; e++) {
      const y = out[e], late = from === 1 ? 0 : (from === 0) === (e === 0) ? 0 : 12, own = new Float32Array(n), q = new Rand(40 + 7 * from + e); y[24 + late] += .85 * near[e]; for (let k = 0; k < 9; k++) y[Math.round(SR * q.range(.0012, .009)) + 24] += .26 * near[e] * (q.next() < .35 ? -1 : 1) * q.range(.4, 1);
      for (let i = 60; i < n; i++) own[i] = q.normal() * Math.exp(-i / SR / .013); new Biquad(design.hp1(260)).run(own, own, n); new Biquad(design.lp1(3800)).run(own, own, n); for (let i = 0; i < n; i++) y[i] += .020 * own[i] + .055 * both[i] * near[e];
    } return out;
  }

  /** La calle contesta: 0 = entre fachadas (1,1 s), 1 = despejado, junto al mar o en una plaza (0,5 s y mucho más flojo). Un oído cada vez. */
  street(open: number, ear: number): Float32Array {
    const n = 1024 * (open ? 22 : 42), y = new Float32Array(n), r = new Rand(700 + 10 * open + ear), t60 = open ? [.60, .45, .28] : [1.35, 1.05, .55], cut = [[60, 420], [420, 2200], [2200, 7000]], z = new Float32Array(n);
    for (let b = 0; b < 3; b++) { for (let i = 0; i < n; i++) z[i] = r.normal() * Math.pow(10, -3 * i / SR / t60[b]) * (1 - Math.exp(-i / SR / .018)); new Biquad(design.hp2(cut[b][0])).run(z, z, n); new Biquad(design.lp2(cut[b][1])).run(z, z, n); const g = [.9, 1, .75][b]; for (let i = 0; i < n; i++) y[i] += z[i] * g; }
    // unas cuantas fachadas contestan enteras
    for (let k = 0; k < (open ? 2 : 7); k++) { const at = Math.round(SR * r.range(.02, .16)), g = r.range(1.5, 3.2) * (r.next() < .5 ? -1 : 1); for (let i = 0; i < 40; i++) y[at + i] += g * r.normal() * Math.exp(-i / 9); }
    let e = 0; for (let i = 0; i < n; i++) e += y[i] * y[i]; const g = (open ? .30 : 1) / Math.sqrt(e); for (let i = 0; i < n; i++) y[i] *= g * clamp((n - i) / 3000, 0, 1); return y;
  }
}
