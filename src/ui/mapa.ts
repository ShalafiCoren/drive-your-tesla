/** El circuito como dibujo, con el norte arriba. Sale de la línea central de verdad. */
export interface Sitio { x: number; y: number; /** rumbo en la página, radianes en el sentido del reloj desde la derecha */ a: number }
export interface Calle { name: string; s0: number; s1: number; limit?: number }

const N = 480;

export class Mapa {
  /** metros en la página: x a la derecha, y hacia abajo, dentro de 0…w y 0…h */
  readonly x = new Float32Array(N + 1); readonly y = new Float32Array(N + 1); readonly w: number; readonly h: number;
  /** false = una pista de prueba que no se cierra */
  readonly cerrado: boolean;
  /** largo = metros de una vuelta; salida = metros desde el principio hasta la línea de meta */
  constructor(X: ArrayLike<number>, Y: ArrayLike<number>, readonly largo: number, readonly salida = 0, readonly calles: Calle[] = []) {
    const n = X.length, corte = Math.hypot(X[n - 1] - X[0], Y[n - 1] - Y[0]); this.cerrado = corte < Math.max(5, largo * .02); const junto = corte < 1e-3 || !this.cerrado, m = junto ? n - 1 : n; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i <= N; i++) { const t = i / N * m, k = Math.min(m - 1, Math.floor(t)), f = t - k, j = (k + 1) % n, x = X[k] + (X[j] - X[k]) * f, y = -(Y[k] + (Y[j] - Y[k]) * f); this.x[i] = x; this.y[i] = y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let i = 0; i <= N; i++) { this.x[i] -= x0; this.y[i] -= y0; } this.w = x1 - x0; this.h = y1 - y0;
  }
  /** Sitio a una fracción de la vuelta: 0 = principio de la línea central; vale cualquier número. */
  en(f: number, o: Sitio): Sitio {
    const t = (this.cerrado ? f - Math.floor(f) : Math.min(1, Math.max(0, f))) * N, k = Math.min(N - 1, Math.floor(t)), q = t - k, i = Math.max(0, k - 1), j = Math.min(N, k + 2);
    o.x = this.x[k] + (this.x[k + 1] - this.x[k]) * q; o.y = this.y[k] + (this.y[k + 1] - this.y[k]) * q; o.a = Math.atan2(this.y[j] - this.y[i], this.x[j] - this.x[i]); return o;
  }
  /** Trazo SVG entre dos fracciones de la vuelta, con las coordenadas por `k`. */
  trazo(k: number, f0 = 0, f1 = 1): string {
    const i0 = Math.round(f0 * N), i1 = Math.round(f1 * N), P = (i: number) => (this.x[i] * k).toFixed(2) + ' ' + (this.y[i] * k).toFixed(2); let d = 'M' + P(i0); for (let i = i0 + 1; i <= i1; i++) d += 'L' + P(i); return d + (this.cerrado && f0 === 0 && f1 === 1 ? 'Z' : '');
  }
  /** Escala para que quepa en una caja. */
  cabe(w: number, h: number) { return Math.min(w / this.w, h / this.h); }
}
