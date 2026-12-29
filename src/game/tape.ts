/** Memory of a run: the tape for the replay. */
import type { CarEvent, CarState } from '../types.ts';
import { lerpCar, loadCar, newCarState, storeCar, STATE_SIZE } from '../physics/state.ts';

/** Pictures per second on the tape. */
export const TAPE_HZ = 60;
const PART = TAPE_HZ * 20, MAX = TAPE_HZ * 900;

export class Tape {
  private parts: Float32Array[] = []; n = 0; readonly events: { t: number; e: CarEvent }[] = []; readonly broken: { t: number; index: number }[] = []; private a = newCarState(); private b = newCarState();
  /** first pictures after the car was put somewhere else: nothing may be blended across them */
  readonly jumps: number[] = [];
  clear() { this.n = 0; this.events.length = this.broken.length = this.jumps.length = 0; }
  /** The next picture shows the car at another place. */
  jump() { if (this.n > 0 && this.jumps[this.jumps.length - 1] !== this.n) this.jumps.push(this.n); }
  timeOf(k: number) { return k / TAPE_HZ; }
  /** Was the car put somewhere else between two times? */
  jumped(a: number, b: number): boolean { if (a > b) return this.jumped(b, a); for (const k of this.jumps) { const t = k / TAPE_HZ; if (t > a && t <= b) return true; } return false; }
  /** no cabe nada mas */
  get full() { return this.n >= MAX; }
  /** Tira la primera mitad y dice cuantos segundos eran. */
  forget(): number { const k = Math.floor(this.parts.length / 2), n = k * PART, t = n / TAPE_HZ; this.parts.push(...this.parts.splice(0, k)); this.n -= n; const e = this.events.splice(0).filter(q => q.t >= t); for (const q of e) this.events.push({ t: q.t - t, e: q.e }); const j = this.jumps.splice(0).filter(q => q >= n); for (const q of j) this.jumps.push(q - n); return t; }
  get seconds() { return Math.max(0, this.n - 1) / TAPE_HZ; }
  add(c: CarState) { if (this.n >= MAX) return; const p = this.n / PART | 0; if (!this.parts[p]) this.parts[p] = new Float32Array(PART * STATE_SIZE); storeCar(c, this.parts[p], this.n % PART * STATE_SIZE); this.n++; }
  private get(i: number, o: CarState) { loadCar(this.parts[i / PART | 0], i % PART * STATE_SIZE, o); }
  /** State at the time t (seconds from the beginning of the tape). */
  at(t: number, o: CarState) { const f = Math.min(Math.max(t * TAPE_HZ, 0), Math.max(0, this.n - 1.0001)), i = Math.floor(f); this.get(i, this.a); this.get(Math.min(i + 1, this.n - 1), this.b); lerpCar(this.a, this.b, this.jumps.includes(i + 1) ? 0 : f - i, o); }
}
