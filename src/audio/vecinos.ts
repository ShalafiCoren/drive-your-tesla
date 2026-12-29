/** La mitad de calle.ts que corre en el hilo de sonido: el público, las terrazas, los coches de la otra calzada y la bandera, con el volumen, el lado y el tono que dice la fila.
 *  Todo va a los mismos dos canales que el resto de la ciudad: dentro del coche pasa por el cristal. */
import { BLOCK, db, LOOP, Rand, type Sampler, type SoundSet, SR } from './dsp.ts';
import { CALLE } from './calle.ts';
import { C } from './controls.ts';
import { spl } from './engine.ts';
import type { Kit } from './kit.ts';
import { BUS } from './road.ts';

/** Decibelios a un metro. Una persona: conversación en voz alzada, animando, aplaudiendo; un grito, un silbido con los dedos; un cubierto; la bandera. Un coche a 45 km/h sobre mojado (70 dB a 7,5 m). */
export const AIRE = { murmullo: 65, vitor: 80, palmas: 74, grito: 80, silbido: 80, cubierto: 73, bandera: 80, coche: 85 };
/** La mano en el mando, dB: la gente, y los coches, que bajan lo mismo que las ruedas del nuestro. */
export const MANDO = { gente: -12, coches: -8, /** además, dentro del coche. El cristal doble de verdad quita mucho más, y no se oiría nada */ genteDentro: 2, cochesDentro: -3 };
/** Cada coche con su tono. */ const TONO = [1, .93, 1.06, .97];

/** Lee un sonido sin fin a la velocidad que haga falta. */
class Cinta {
  private d: Float32Array; private p: number;
  constructor(d: Float32Array, desde: number) { this.d = d; this.p = desde * d.length; }
  /** y += lo siguiente, con volumen de g a g1 */
  uno(y: Float32Array, at: number, v: number, g: number, g1: number) { const d = this.d, m = d.length - 1, s = (g1 - g) / BLOCK; let p = this.p; for (let i = 0; i < BLOCK; i++) { const k = p | 0, a = d[k]; y[at + i] += (a + (d[(k + 1) & m] - a) * (p - k)) * g; g += s; p += v; if (p > m) p -= m + 1; } this.p = p; }
  /** Lo mismo a dos canales, sin parte de los agudos: c = 1 los deja todos, z = por dónde iba el filtro. Devuelve z. */
  dos(l: Float32Array, r: Float32Array, at: number, v: number, a0: number, a1: number, b0: number, b1: number, c: number, z: number) { const d = this.d, m = d.length - 1, s = (a1 - a0) / BLOCK, u = (b1 - b0) / BLOCK; let p = this.p; for (let i = 0; i < BLOCK; i++) { const k = p | 0, a = d[k]; z += (a + (d[(k + 1) & m] - a) * (p - k) - z) * c; l[at + i] += z * a0; r[at + i] += z * b0; a0 += s; b0 += u; p += v; if (p > m) p -= m + 1; } this.p = p; return z; }
  salta(v: number) { this.p = (this.p + v * BLOCK) % this.d.length; }
}
/** Un coche que pasa sobre mojado: rueda, película de agua, salpicones y, por debajo, su motor. */
function coche(kit: Kit): Float32Array {
  const a = kit.loop('rodar'), b = kit.loop('agua'), c = kit.loop('rociada'), n = LOOP, m = n - 1, y = new Float32Array(n), r = new Rand(57), vez = Array.from({ length: 12 }, () => [2 * Math.PI * (6 + r.int(40)) / n, r.next() * 6.3]), nota = [[.5, .035], [1, .10], [1.5, .03], [2, .075], [3, .045], [4, .035], [6, .02]].map(([k, g]) => [2 * Math.PI * Math.round(56 * k * n / SR) / n, g, r.next() * 6.3]); let e = 0, s = 0;
  for (let i = 0; i < n; i++) { if (i % 64 === 0) { s = 0; for (const [w, f] of vez) s += Math.sin(w * i + f); s /= 2.45; } let q = .60 * a[i] + .76 * b[(i + 50021) & m] * (1 + .22 * s) + .17 * c[(i + 90017) & m] * (1 + .5 * s); for (const [w, g, f] of nota) q += g * Math.sin(w * i + f); y[i] = q; e += q * q; }
  e = 1 / Math.sqrt(e / n); for (let i = 0; i < n; i++) y[i] *= e; return y;
}

export class Vecinos {
  /** solo se oye el habitáculo */ dentro = false; /** murmullo, vítor, palmas y coches: volumen a un metro */ private nivel = [spl(AIRE.murmullo + MANDO.gente), spl(AIRE.vitor + MANDO.gente), spl(AIRE.palmas + MANDO.gente), spl(AIRE.coche + MANDO.coches)];
  private s: Sampler; private bus: Float32Array[]; private voces: Cinta[]; private coches: Cinta[]; private g = new Float64Array(14); private z = new Float64Array(4); private r = new Rand(83); private K: Record<string, SoundSet> = {};
  constructor(kit: Kit, s: Sampler) { this.s = s; this.bus = s.bus; const V = kit.voces(), y = coche(kit); this.voces = [V.murmullo, V.murmullo, V.vitor, V.vitor, V.palmas, V.palmas].map((d, i) => new Cinta(d, i & 1 ? .47 : .03)); this.coches = TONO.map((_, i) => new Cinta(y, .05 + .24 * i)); for (const k of ['grito', 'silbido', 'cubierto', 'tela']) this.K[k] = s.set(k); }

  event(type: number, fuerza: number, lado: number, cual: number) {
    const [n, dB] = type === CALLE.voz ? cual ? ['silbido', AIRE.silbido] : ['grito', AIRE.grito] : type === CALLE.cubierto ? ['cubierto', AIRE.cubierto] : type === CALLE.bandera ? ['tela', AIRE.bandera] : ['', 0]; if (!n) return;
    const q = this.K[n as string], i = this.r.int(q.count), g = fuerza * spl((dB as number) + MANDO.gente + (this.dentro ? MANDO.genteDentro : 0)); this.s.play(q, i, BUS.cityL, g * Math.sqrt(.5 - .5 * lado)); this.s.play(q, i, BUS.cityR, g * Math.sqrt(.5 + .5 * lado));
  }

  /** Un bloque, `at` muestras dentro del tramo; x = la fila al final del bloque. */
  block(x: Float64Array, at: number) {
    const G = this.g, B = this.bus, N = this.nivel, g1 = this.dentro ? db(MANDO.genteDentro) : 1, g2 = N[3] * (this.dentro ? db(MANDO.cochesDentro) : 1); let v = .5 * (x[C.gente + 6] || 1);
    for (let k = 0; k < 6; k++) { const g = x[C.gente + k] * N[k >> 1] * g1, g0 = G[k], q = this.voces[k]; G[k] = g; if (g0 < 1e-7 && g < 1e-7) { q.salta(v); continue; } q.uno(B[BUS.cityL + (k & 1)], at, v, g0, g); }
    // lo que está lejos pierde los agudos por el camino
    for (let k = 0; k < 4; k++) {
      const j = C.coches + 3 * k, l = x[j], r = x[j + 1], q = this.coches[k], a0 = G[6 + 2 * k], b0 = G[7 + 2 * k], a1 = l * g2, b1 = r * g2; G[6 + 2 * k] = a1; G[7 + 2 * k] = b1; v = (x[j + 2] || 1) * TONO[k]; if (a0 < 1e-7 && b0 < 1e-7 && a1 < 1e-7 && b1 < 1e-7) { q.salta(v); continue; }
      this.z[k] = q.dos(B[BUS.cityL], B[BUS.cityR], at, v, a0, a1, b0, b1, Math.min(1, .16 + 9 * Math.sqrt(l * l + r * r)), this.z[k]);
    }
  }
}
