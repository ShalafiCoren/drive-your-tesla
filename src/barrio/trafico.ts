/** Los coches que circulan: seis, por la avenida, de una rotonda a la otra y vuelta, por su carril y a 40 km/h.
 *  Por dónde van lo cuenta suelo/trafico.json (tu-barrio/mundo/haz_trafico.py): un circuito cerrado, un punto por metro, con su altura, su velocidad y las líneas de los semáforos.
 *  - Frenan detrás de lo que tengan delante: otro coche, el del niño, o el del niño cuando va a cruzarse. En los semáforos se paran si no están en verde.
 *  - Son de verdad para quien choca: cuatro paredes que se mueven con el coche (physics/walls.ts), con su masa. Si el niño les da, resbalan, esperan un poco y vuelven solos a su carril.
 *  - En la repetición se les ve hacer lo mismo que hicieron.
 *  Los pinta cosas.ts, con los mismos modelos que los aparcados. TypeScript sin navegador: corre igual en Node (test/barrio_trafico.ts). Nada de esto entra en el juego público. */
import type { Car } from '../physics/car.ts';
import type { Parked, Walls } from '../physics/walls.ts';
import type { Punta, Wall } from '../world/track.ts';

/** Lo que cuenta trafico.json. x, y, z, v = un valor por metro; paradas = [punto, grupo del semáforo]; coches = [modelo, color, metros del centro de los ejes al morro, a la cola, medio ancho, alto, batalla, radio de rueda] */
export interface Via { metro: number; x: number[]; y: number[]; z: number[]; v: number[]; paradas: [number, number][]; coches: number[][] }
export const TRAFICO = {
  /** m/s²: lo que acelera, lo que frena con calma, y lo que frena si no hay otra */ sale: 1.5, frena: 2.2, clava: 7.5,
  /** metros que deja al pararse detrás de algo, y segundos que deja al seguirlo */ hueco: 2.2, detras: 1.3,
  /** metros por delante a los que mira, y a los que se fija en el niño */ mira: 62, cerca: 110,
  /** segundos por delante en los que mira si el niño se le va a cruzar; el último, solo si va a menos de 25 km/h */ antes: [.7, 1.4, 2.2],
  /** segundos parado después de un golpe, y metros que tarda en volver a su carril */ susto: 2.5, vuelve: 7,
  /** la repetición: apuntes por segundo, y segundos que caben */ cinta: 10, caben: 900,
};
/** De qué color está un semáforo en el segundo t: 0 verde, 1 ámbar, 2 rojo. Grupo 0, la avenida: 25 s de verde, 3 de ámbar y 15 de rojo; grupo 1, la calle que cruza, tiene su verde dentro de ese rojo. */
export function fase(grupo: number, t: number): 0 | 1 | 2 { const s = ((t % 43) + 43) % 43; return grupo ? (s < 29.5 || s >= 41.5 ? 2 : s < 38.5 ? 0 : 1) : s < 25 ? 0 : s < 28 ? 1 : 2; }

const { sin, cos, atan2, hypot, min, max, sqrt, PI, floor, abs, exp } = Math, gira = (a: number) => a - Math.round(a / (2 * PI)) * 2 * PI, clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export interface Vivo {
  /** por dónde va, m desde el principio del circuito, y a qué velocidad */ s: number; v: number; /** m/s² de ahora */ a: number; frena: boolean;
  /** centro de los ejes, altura del suelo, rumbo y cuesta */ x: number; y: number; z: number; h: number; cuesta: number; /** radianes que han girado las ruedas */ rueda: number;
  /** lo que se aparta de su sitio después de un golpe: m, m, rad */ ox: number; oy: number; oh: number; /** segundos que le quedan parado; −1 = nada */ susto: number;
  readonly modelo: number; readonly color: number; readonly morro: number; readonly cola: number; readonly medio: number; readonly alto: number; readonly batalla: number; readonly radio: number; readonly azar: number;
  readonly g: Parked; readonly muros: Wall[]; readonly puntas: Punta[];
}

export class Trafico {
  readonly coches: Vivo[] = []; /** reloj de los semáforos, s: el de ahora, y el de la imagen (en la repetición, el de entonces) */ hora = 0; luz = 0; /** golpes que se han dado con el niño */ golpes = 0;
  /** para cosas.ts: ocho números por coche, su modelo, su color, y lo que giran las ruedas y si frena */ readonly fila: Float32Array; readonly modelo: Uint8Array; readonly tinte: Uint8Array; readonly mas: Float32Array;
  readonly largo: number; private via: Via; private n: number; private de: Walls | null = null; private muro0: number;
  private cinta: Float32Array; private apuntes = 0; private otra = 0; private ultimo = 0; private guardado: number[] | null = null;

  /** muro0 = el número de su primer muro: cada coche lleva cuatro seguidos. */
  constructor(via: Via, muro0: number) {
    this.via = via; this.muro0 = muro0; this.n = via.x.length; this.largo = this.n * via.metro; const N = via.coches.length; this.fila = new Float32Array(8 * N); this.modelo = new Uint8Array(N); this.tinte = new Uint8Array(N); this.mas = new Float32Array(N); this.cinta = new Float32Array(TRAFICO.cinta * TRAFICO.caben * (2 + 4 * N));
    via.coches.forEach(([modelo, color, morro, cola, medio, alto, batalla, radio], i) => {
      const muros: Wall[] = [0, 1, 2, 3].map(k => ({ index: muro0 + 4 * i + k, x0: 1e6, y0: 1e6 + k, x1: 1e6 + 1, y1: 1e6 + k, nx: 0, ny: -1, top: 0, kind: 'coche' })), g: Parked = { walls: muros.map(w => w.index), cx: 0, cy: 0, x: 0, y: 0, yaw: 0, vx: 0, vy: 0, w: 0, moved: false };
      const puntas: Punta[] = [0, 1, 2, 3].flatMap(k => [{ what: 0, next: null }, { what: 2, next: muros[(k + 1) & 3] }]);          // cada esquina, una vez: donde acaba un muro y empieza el siguiente
      this.coches.push({ s: (i + .35) * this.largo / N, v: 9, a: 0, frena: false, x: 0, y: 0, z: 0, h: 0, cuesta: 0, rueda: 0, ox: 0, oy: 0, oh: 0, susto: -1, modelo, color, morro, cola, medio, alto, batalla, radio, azar: ((i * 7919 + 131) % 997) / 997, g, muros, puntas }); this.modelo[i] = modelo; this.tinte[i] = color;
    }); for (const c of this.coches) { this.pon(c); this.paredes(c); } this.escribe();
  }

  muro(i: number): Wall { const k = i - this.muro0; return this.coches[k >> 2].muros[k & 3]; }
  punta(i: number, e: number): Punta { const k = i - this.muro0; return this.coches[k >> 2].puntas[2 * (k & 3) + e]; }
  /** Añade a out los muros de los coches que hay a menos de r metros. */
  cerca(x: number, y: number, r: number, out: Wall[]) { for (const c of this.coches) if (hypot(c.x - x, c.y - y) < r + 3.2) for (const w of c.muros) out.push(w); }

  private en(A: number[], s: number) { const u = s / this.via.metro, i = floor(u), f = u - i, n = this.n, a = ((i % n) + n) % n; return A[a] + (A[(a + 1) % n] - A[a]) * f; }
  /** Sitio, rumbo y cuesta de un coche: cada eje va por el circuito, y encima lo que se haya apartado. */
  private pon(c: Vivo) {
    const V = this.via, b = c.batalla / 2, x1 = this.en(V.x, c.s + b), y1 = this.en(V.y, c.s + b), x0 = this.en(V.x, c.s - b), y0 = this.en(V.y, c.s - b), z1 = this.en(V.z, c.s + b), z0 = this.en(V.z, c.s - b);
    c.x = (x0 + x1) / 2 + c.ox; c.y = (y0 + y1) / 2 + c.oy; c.z = (z0 + z1) / 2; c.h = atan2(x1 - x0, y1 - y0) + c.oh; c.cuesta = atan2(z1 - z0, c.batalla);
  }
  /** Sus cuatro paredes donde está ahora: derecha, morro, izquierda y cola, con la cara buena hacia fuera. */
  private paredes(c: Vivo) {
    const s = sin(c.h), k = cos(c.h), m = c.medio - .06, a = c.morro - .06, b = c.cola - .06, X = (l: number, f: number) => c.x + k * l + s * f, Y = (l: number, f: number) => c.y - s * l + k * f, q = [X(m, -b), Y(m, -b), X(m, a), Y(m, a), X(-m, a), Y(-m, a), X(-m, -b), Y(-m, -b)]; c.g.cx = (q[0] + q[4]) / 2; c.g.cy = (q[1] + q[5]) / 2;
    c.muros.forEach((w, j) => { const o = 2 * j, e = (o + 2) % 8; w.x0 = q[o]; w.y0 = q[o + 1]; w.x1 = q[e]; w.y1 = q[e + 1]; const l = hypot(w.x1 - w.x0, w.y1 - w.y0); w.nx = (w.y1 - w.y0) / l; w.ny = -(w.x1 - w.x0) / l; w.top = c.z + c.alto; });
  }

  /** Una vez por imagen, después de mover el coche del niño. dt = 0 en la pausa; mundo = reloj de lo que pasa en la calle; cinta = se está viendo la repetición, y mundo es el segundo de entonces. */
  sigue(car: Car, dt: number, mundo = 0, cinta = false) {
    const C = this.coches; if (cinta) { this.guardado ??= C.flatMap(c => [c.s, c.v, c.ox, c.oy, c.oh]); this.repite(mundo); return; }
    if (this.guardado) { const G = this.guardado; C.forEach((c, i) => { [c.s, c.v, c.ox, c.oy, c.oh] = G.slice(5 * i, 5 * i + 5); this.pon(c); }); this.guardado = null; }
    const T = TRAFICO, W = car.body.walls, p = car.pos; if (this.de !== W) { this.de = W; for (const c of C) { const k = W.parked.length; W.parked.push(c.g); for (const w of c.muros) W.owner[w.index] = k; } }
    if (dt > 0) {
      this.luz = this.hora += dt;
      // ---- lo que ha pasado desde la imagen anterior: si el niño le ha dado, el coche va donde lo mande el golpe
      for (const c of C) { const g = c.g; if (g.moved) { if (c.susto < 0) this.golpes++; c.susto = T.susto; c.v = 0; } if (c.susto >= 0) { c.ox += g.x; c.oy += g.y; c.oh = gira(c.oh + g.yaw); } }
      for (let i = 0; i < C.length; i++) this.mueve(C[i], i, car, dt, hypot(C[i].x - p[0], C[i].y - p[1])); this.graba(dt, mundo);
    }
    // ---- sus paredes, para los pasos de la física que vienen
    let junto = false; for (const c of C) { const g = c.g; g.x = g.y = g.yaw = 0; g.moved = false; if (c.susto < 0) { g.vx = sin(c.h) * c.v; g.vy = cos(c.h) * c.v; g.w = 0; } this.paredes(c); if (hypot(c.x - p[0], c.y - p[1]) < 14) junto = true; } if (junto) W.moved(); this.escribe();
  }

  private mueve(c: Vivo, i: number, car: Car, dt: number, lejos: number) {
    const T = TRAFICO, L = this.largo, V = this.via; if (c.susto >= 0) {      // después de un golpe: quieto un rato, y sale cuando el niño se aparta
      const g = c.g, quieto = hypot(g.vx, g.vy) < .1; c.a = 0; c.frena = true; this.pon(c); if (!quieto) { c.susto = T.susto; return; } c.susto = max(c.susto - dt, 0); if (c.susto > 0) return;
      this.recoloca(c); const torcido = abs(c.oh) > 1.2 || hypot(c.ox, c.oy) > 3.5; if (torcido ? lejos < 90 : lejos < 60 && this.suyo(c, car, 14)[0] < 7) { c.susto = .4; return; } if (torcido) c.ox = c.oy = c.oh = 0; c.susto = -1; c.v = 0;
    }
    // ---- lo que tiene delante: metros hasta ello y a qué velocidad va
    const v = c.v, meta = max(this.en(V.v, c.s + 1), 1); let a = v > meta + .3 ? -min(T.frena, (v - meta) * 2) : T.sale * (1 - (v / meta) ** 4);
    const sigue = (d: number, u: number) => { const s = T.hueco + max(0, v * T.detras + v * (v - u) / (2 * sqrt(T.sale * T.frena))); a = min(a, T.sale * (1 - (v / meta) ** 4 - (s / max(d, .25)) ** 2)); };
    for (let j = 0; j < this.coches.length; j++) { if (j === i) continue; const o = this.coches[j], d = ((o.s - c.s) % L + L) % L - c.morro - o.cola; if (d < T.mira) sigue(d, o.v); }
    if (lejos < T.cerca) { const [d, u] = this.suyo(c, car, T.mira); if (d < T.mira) sigue(d, u); }
    for (const [q, grupo] of V.paradas) { const d = ((q * V.metro - c.s) % L + L) % L - c.morro - .4, e = d > L / 2 ? d - L : d; if (e > 45 || e < -1.5) continue; const luz = fase(grupo, this.hora); if (luz && (v < 1 || v * v / (2 * max(e, .1)) < (luz === 2 ? 6 : 3.2))) sigue(max(e, .05) + T.hueco - .5, 0); }
    a = clamp(a, -T.clava, T.sale); c.a += (a - c.a) * min(1, dt * 9); c.v = max(0, v + c.a * dt); if (c.v < .05 && a < .1) { c.v = 0; c.a = min(c.a, 0) * .9; } const d = c.v * dt; c.s = (c.s + d) % L; c.rueda = (c.rueda + d / c.radio) % (2 * PI); c.frena = c.a < -.5 || c.v < .05;
    if (c.ox || c.oy || c.oh) { const k = exp(-d / T.vuelve); c.ox *= k; c.oy *= k; c.oh *= k; if (abs(c.ox) + abs(c.oy) + abs(c.oh) < .01) c.ox = c.oy = c.oh = 0; }
    this.pon(c);
  }
  /** Después de un golpe: el punto del circuito que le queda más cerca pasa a ser el suyo. */
  private recoloca(c: Vivo) { const V = this.via, h = c.h; let s = c.s, m = 1e9; for (let d = -14; d <= 14; d += .5) { const l = hypot(this.en(V.x, c.s + d) - c.x, this.en(V.y, c.s + d) - c.y); if (l < m) { m = l; s = c.s + d; } } const x = c.x, y = c.y; c.s = (s + this.largo) % this.largo; c.ox = c.oy = c.oh = 0; this.pon(c); c.ox = x - c.x; c.oy = y - c.y; c.oh = gira(h - c.h); this.pon(c); }

  /** Metros libres hasta el coche del niño por el carril de c, y a qué velocidad se aleja. Mira dónde está ahora, y dónde estará en un momento si va a cruzarse. */
  private suyo(c: Vivo, car: Car, hasta: number): [number, number] {
    const V = this.via, T = TRAFICO, p = car.p, vx = car.vel[0], vy = car.vel[1], v = hypot(vx, vy), va = atan2(vx, vy), w = clamp(-car.rot[2], -1.2, 1.2), m = p.halfW + c.medio + .25, a = p.nose - p.cgY + .3, b = p.cgY - p.tail + .3; let mejor = hasta + 1, u = 0;
    for (let j = -1; j < T.antes.length; j++) {
      const t = j < 0 ? 0 : T.antes[j]; if (t && (v < 1.2 || (j === 2 && v > 7))) break;
      // por donde irá si sigue girando lo que gira ahora
      const q = w * t, arco = abs(q) > .01, x = car.pos[0] + (arco ? v / w * (cos(va) - cos(va + q)) : vx * t), y = car.pos[1] + (arco ? v / w * (sin(va + q) - sin(va)) : vy * t), s = sin(car.yaw + q), k = cos(car.yaw + q);
      for (let d = 0; d <= hasta && d < mejor; d++) {
        const X = this.en(V.x, c.s + c.morro + d), Y = this.en(V.y, c.s + c.morro + d), dx = X - x, dy = Y - y, l = dx * k - dy * s, f = dx * s + dy * k; if (abs(l) > m || f > a || f < -b) continue;
        const h = atan2(this.en(V.x, c.s + c.morro + d + 1) - X, this.en(V.y, c.s + c.morro + d + 1) - Y), u1 = v * cos(va + q - h); if (t && (u1 > .8 * v || d < 1)) break;      // va por delante en el mismo sentido: con lo de ahora basta
        mejor = d; u = t ? 0 : max(u1, 0); break;
      }
    } return [mejor, u];
  }

  /** Para el que se pasea solo y para la ayuda: los m/s a los que se puede ir sin tocar al que va delante por el mismo carril. x, y = centro del coche; h = su rumbo. */
  delante(x: number, y: number, h: number): number {
    const V = this.via, s = sin(h), k = cos(h); let lim = Infinity; for (const c of this.coches) {
      const dx = c.x - x, dy = c.y - y, f = dx * s + dy * k, l = dx * k - dy * s; if (hypot(dx, dy) > 50 || f < -2) continue; let d = 1e9;
      if (f > 0 && abs(l) < 1.7 + f * .02 && abs(gira(c.h - h)) < 1.2) d = f;
      else for (let q = 2; q < 50; q++) if (hypot(this.en(V.x, c.s - q) - x, this.en(V.y, c.s - q) - y) < 1.5) { d = q; break; }      // en una curva, los metros se cuentan por el carril
      const libre = d - c.cola - 2.3 - 2; lim = min(lim, max(0, sqrt(max(.8 + .68 * c.v * c.v + 3 * libre, 0)) - .9));      // la velocidad desde la que aún para detrás, si el de delante frena
    } return lim;
  }

  // ---------------------------------------------------------------- lo que se pinta, y la repetición
  private escribe() { const F = this.fila; this.coches.forEach((c, i) => { const o = 8 * i; F[o] = c.x; F[o + 1] = c.y; F[o + 2] = c.z; F[o + 3] = c.h; F[o + 4] = c.cuesta - c.a * .006; F[o + 5] = 0; F[o + 6] = c.azar; this.mas[i] = 128 * (floor(((c.rueda / (2 * PI)) % 1) * 1024) & 1023) + (c.frena ? 131072 : 0); }); }
  private graba(dt: number, mundo: number) {
    this.otra += dt; if (mundo < this.ultimo - .5) this.apuntes = 0; this.ultimo = mundo; if (this.otra < 1 / TRAFICO.cinta) return; this.otra = 0; const C = this.coches, w = 2 + 4 * C.length, o = (this.apuntes++ % (TRAFICO.cinta * TRAFICO.caben)) * w, B = this.cinta; B[o] = mundo; B[o + 1] = this.hora % 43; C.forEach((c, i) => { const q = o + 2 + 4 * i; B[q] = c.s; B[q + 1] = c.ox; B[q + 2] = c.oy; B[q + 3] = c.frena ? c.oh + 100 : c.oh; });
  }
  private repite(t: number) {
    const C = this.coches, w = 2 + 4 * C.length, tope = TRAFICO.cinta * TRAFICO.caben, n = min(this.apuntes, tope), B = this.cinta, L = this.largo, en = (k: number) => (((this.apuntes - n + k) % tope) + tope) % tope * w; if (n < 2) return;
    let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (B[en(m)] <= t) a = m; else b = m; } const p = en(a), q = en(b), f = clamp((t - B[p]) / max(B[q] - B[p], 1e-3), 0, 1); this.luz = B[p + 1] + (t - B[p]);
    C.forEach((c, i) => { const j = 2 + 4 * i, s0 = B[p + j]; let d = B[q + j] - s0; if (d < -L / 2) d += L; const h = B[p + j + 3]; c.s = s0 + d * f; c.v = c.a = 0; c.ox = B[p + j + 1] + (B[q + j + 1] - B[p + j + 1]) * f; c.oy = B[p + j + 2] + (B[q + j + 2] - B[p + j + 2]) * f; c.frena = h > 50; c.oh = h > 50 ? h - 100 : h; c.rueda = c.s / c.radio % (2 * PI); this.pon(c); }); this.escribe();
  }
}
