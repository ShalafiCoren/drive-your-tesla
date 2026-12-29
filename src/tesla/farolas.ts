/** Las farolas que barren la cabina: las dos más cercanas, en el espacio del coche, para que car.wgsl haga correr su luz por los asientos, el salpicadero y el conductor (farolas, allí).
 *  Su sitio sale de los postes del circuito, que el juego ya tiene cargados: la luz cuelga de un brazo de 1,98 m hacia la calzada, o de dos de 3,18 en los postes altos de la mediana (farolas, en pipeline/ciudad/malla.py). */
import { Track } from '../world/track';
import type { Pintura } from './pintura';

/** Metros a los que una farola deja de contar. Pasan cada 26 m: cuando una entra en la lista de las dos primeras, su fuerza todavía es cero y no salta. */
const LEJOS = 25, CERCA = 14;

export class Farolas {
  private de: Track | null = null; private lista: { x: number; y: number; z: number; w: number }[] = []; private sale = new Float32Array(8);

  private busca(T: Track) {
    this.de = T; this.lista = []; const at = { s: 0, d: 0 }, c = { x: 0, y: 0, z: 0 }, e = { x: 0, y: 0, z: 0 };
    for (const q of T.solids) {
      if (q.type !== 'farola' || q.top < 6) continue; T.project(q.x, q.y, NaN, at); T.toWorld(at.s, 0, c); T.toWorld(at.s + 1, 0, e); const l = Math.hypot(e.x - c.x, e.y - c.y) || 1, nx = (e.y - c.y) / l, ny = -(e.x - c.x) / l, lado = (c.x - q.x) * nx + (c.y - q.y) * ny > 0 ? 1 : -1, z = q.top + .46;
      if (q.top > 9) for (const k of [-3.18, 3.18]) this.lista.push({ x: q.x + nx * k, y: q.y + ny * k, z, w: 46 }); else this.lista.push({ x: q.x + nx * lado * 1.98, y: q.y + ny * lado * 1.98, z, w: 34 });
    }
  }

  /** Antes de dibujar: busca las dos de ahora y las pasa a la tarjeta. */
  prepare(car: ArrayLike<number>, P: Pintura) {
    const T = Track.last, o = this.sale; o.fill(0); if (T) {
      if (T !== this.de) this.busca(T); const X = car[12], Y = car[13], Z = car[14]; let a = LEJOS, b = LEJOS, i = -1, j = -1;
      for (let k = 0; k < this.lista.length; k++) { const q = this.lista[k], d = Math.hypot(q.x - X, q.y - Y); if (d < a) { b = a; j = i; a = d; i = k; } else if (d < b) { b = d; j = k; } }
      [i, j].forEach((k, n) => { if (k < 0) return; const q = this.lista[k], x = q.x - X, y = q.y - Y, z = q.z - Z, t = Math.min(1, Math.max(0, (LEJOS - Math.hypot(x, y)) / (LEJOS - CERCA))); for (let e = 0; e < 3; e++) o[n * 4 + e] = x * car[e * 4] + y * car[e * 4 + 1] + z * car[e * 4 + 2]; o[n * 4 + 3] = q.w * t * t * (3 - 2 * t); });
    } P.farolas(o);
  }
}
