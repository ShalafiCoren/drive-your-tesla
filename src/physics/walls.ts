/** La carrocería contra los muros: segmentos de pie con una cara buena (la normal mira hacia donde circula el coche).
 *
 *  Visto desde arriba, el coche es un rectángulo con las esquinas redondas. Toca un muro de dos maneras: una esquina suya contra la cara del muro, o el pico de un muro contra un costado suyo. Los picos solo cuentan donde el muro de
 *  verdad sobresale: en la unión de dos tramos seguidos, o en un rincón, no hay pico y el coche resbala sin engancharse.
 *  Todos los contactos del paso se resuelven a la vez (impulsos acumulados), así que en un rincón se para y no tiembla. Un contacto solo quita velocidad; lo que quede metido se saca poco a poco. Con 34 cm de margen por dentro de la esquina y
 *  14 cm de avance por paso a 250 km/h, no hay velocidad del coche que cruce una pared.
 *
 *  Para quien lea los avisos: el muro i se llama solids.length + i, tanto en los eventos (`solid`) como en `onTouch`. */
import type { Punta as End, Wall, WallKind } from '../world/track.ts';
import type { Car } from './car.ts';
import { DT, G } from './params.ts';
import { cos, hypot, sin } from './num.ts';

/** rub = roce al resbalar; back = rebote a poca velocidad; yields = fuerza con la que cede (0 = no cede), N y N por metro, y metros hasta que ya no cede más; out = lo que se saca por paso de lo que quede metido, m */
const KIND: Record<WallKind, { rub: number; back: number; yields: number; stiff: number; deep: number; out: number }> = {
  muro: { rub: .30, back: .24, yields: 0, stiff: 0, deep: 0, out: .02 }, fachada: { rub: .34, back: .20, yields: 0, stiff: 0, deep: 0, out: .02 },
  valla: { rub: .52, back: .10, yields: 130e3, stiff: 1100e3, deep: .30, out: .0025 }, coche: { rub: .30, back: .12, yields: 0, stiff: 0, deep: 0, out: .012 },
};
/** Radio de las esquinas del coche vistas desde arriba, m. */
export const ROUND = .48;
/** Altura de los bajos sobre el suelo, m: lo que sea más bajo pasa por debajo. Un muro que levanta más de WHOLE sobre la calle para también a un coche que va por el aire: de la calle no se sale volando. */
const FLOOR = .15, WHOLE = .65;
/** Un coche aparcado: masa, inercia, roce de sus ruedas frenadas, y metros que se deja empujar. */
const PARKED = { mass: 1500, turn: 2500, hold: .75, most: .7 };
/** Puntas de muros que están a menos de esto son la misma, m. */
const JOIN = .30;
const MOST = 20;

/** Lo que hay en la punta de un muro: libre, un pico con el muro siguiente, o nada (unión seguida, rincón, tapado por otro muro). */
const FREE = 1, PEAK = 2, NONE = 0;

/** Un coche aparcado hecho de sus cuatro paredes: se mueve un poco. */
export interface Parked { walls: number[]; /** centro */ cx: number; cy: number; /** cuánto se ha movido y girado (rad, horario) */ x: number; y: number; yaw: number; vx: number; vy: number; w: number; moved: boolean }

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

export class Walls {
  /** coches aparcados que hay en la pista, y a cuál pertenece cada muro (−1 = ninguno) */
  readonly parked: Parked[] = []; readonly owner: Int32Array;
  private car: Car; private near: Wall[] = []; private nx = 1e9; private ny = 1e9; private from: End[] = []; private to: End[] = [];
  /** contactos con muros en este paso */
  get touching() { return this.n; }
  // contactos de este paso
  private n = 0; private wall: Wall[] = []; private who = new Int32Array(MOST); private sharp = new Uint8Array(MOST); private r = new Float64Array(3 * MOST); private nrm = new Float64Array(3 * MOST); private tan = new Float64Array(3 * MOST); private wn = new Float64Array(2 * MOST); private at = new Float64Array(2 * MOST); private deep = new Float64Array(MOST); private up = new Float64Array(MOST);
  private jn = new Float64Array(MOST); private jt = new Float64Array(MOST); private kn = new Float64Array(MOST); private kt = new Float64Array(MOST); private aim = new Float64Array(MOST); private most = new Float64Array(MOST); private hit0 = new Float64Array(MOST); private q = new Float64Array(4);

  constructor(car: Car) {
    this.car = car; const W = car.track.walls ?? []; this.owner = new Int32Array(W.length).fill(-1); if (!W.length || car.track.punta) return;                      // un mundo grande las trae contadas
    // quién empieza donde otro acaba
    const cell = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`, starts = new Map<string, Wall[]>(), put = (m: Map<string, Wall[]>, x: number, y: number, w: Wall) => { const k = cell(x, y), l = m.get(k); if (l) l.push(w); else m.set(k, [w]); }; for (const w of W) put(starts, w.x0, w.y0, w);
    const find = (m: Map<string, Wall[]>, x: number, y: number, me: Wall) => { let best: Wall | null = null, d = JOIN; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const w of m.get(cell(x + i, y + j)) ?? []) { if (w === me) continue; const q = hypot(w.x0 - x, w.y0 - y); if (q < d) { d = q; best = w; } } return best; };
    for (const w of W) { this.from.push({ what: FREE, next: null }); this.to.push({ what: FREE, next: null }); } const link: number[] = W.map((_, i) => i), root = (i: number): number => { while (link[i] !== i) i = link[i]; return i; };
    for (const w of W) { const b = find(starts, w.x1, w.y1, w); if (!b) continue; const ax = w.x1 - w.x0, ay = w.y1 - w.y0, bx = b.x1 - b.x0, by = b.y1 - b.y0, turn = (ax * by - ay * bx) / (hypot(ax, ay) * hypot(bx, by) || 1); this.to[w.index] = turn > .003 ? { what: PEAK, next: b } : { what: NONE, next: b }; this.from[b.index] = { what: NONE, next: w }; if (w.kind === 'coche' && b.kind === 'coche') link[root(w.index)] = root(b.index); }
    // una punta suelta que toca la cara de otro muro tampoco es un pico
    const near: Wall[] = []; for (const w of W) for (const [e, x, y] of [[this.from[w.index], w.x0, w.y0], [this.to[w.index], w.x1, w.y1]] as [End, number, number][]) { if (e.what !== FREE) continue; for (const o of car.track.wallsNear(x, y, .2, near)) { if (o === w) continue; const s = (x - o.x0) * o.nx + (y - o.y0) * o.ny; if (s < .12 && s > -.2 && o.nx * w.nx + o.ny * w.ny > -.5) { e.what = NONE; break; } } }
    const group = new Map<number, Parked>(); for (const w of W) { if (w.kind !== 'coche') continue; const k = root(w.index); let g = group.get(k); if (!g) { group.set(k, g = { walls: [], cx: 0, cy: 0, x: 0, y: 0, yaw: 0, vx: 0, vy: 0, w: 0, moved: false }); this.parked.push(g); } g.walls.push(w.index); g.cx += (w.x0 + w.x1) / 2; g.cy += (w.y0 + w.y1) / 2; }
    this.parked.forEach((g, i) => { g.cx /= g.walls.length; g.cy /= g.walls.length; for (const k of g.walls) this.owner[k] = i; });
  }
  /** En un mundo grande los coches aparcados no se cuentan al empezar: cada uno, la primera vez que se pasa a su lado. */
  private adopt(w: Wall): number { const T = this.car.track, g: Parked = { walls: [], cx: 0, cy: 0, x: 0, y: 0, yaw: 0, vx: 0, vy: 0, w: 0, moved: false }, o = this.parked.length; let e: Wall | null = w; for (let i = 0; i < 8 && e && this.owner[e.index] < 0; i++) { this.owner[e.index] = o; g.walls.push(e.index); g.cx += (e.x0 + e.x1) / 2; g.cy += (e.y0 + e.y1) / 2; e = T.punta!(e, 1).next; } g.cx /= g.walls.length; g.cy /= g.walls.length; this.parked.push(g); return o; }
  /** Los coches aparcados vuelven a su sitio. */
  mend() { for (const g of this.parked) { g.x = g.y = g.yaw = g.vx = g.vy = g.w = 0; g.moved = false; } }
  /** El coche se ha puesto en otro sitio. */
  moved() { this.nx = this.ny = 1e9; }

  /** Puntas del muro donde están ahora, en this.q. */
  private ends(w: Wall): number { const q = this.q; let o = this.owner[w.index]; if (o < 0 && w.kind === 'coche' && this.car.track.punta) o = this.adopt(w); q[0] = w.x0; q[1] = w.y0; q[2] = w.x1; q[3] = w.y1; if (o >= 0) { const g = this.parked[o]; if (g.moved) { const c = cos(g.yaw), s = sin(g.yaw); for (let i = 0; i < 4; i += 2) { const x = q[i] - g.cx, y = q[i + 1] - g.cy; q[i] = g.cx + g.x + x * c + y * s; q[i + 1] = g.cy + g.y + y * c - x * s; } } } return o; }

  /** Apunta un contacto: punto del coche en su espacio (desde el centro de gravedad), normal del mundo hacia el coche, metros metidos. */
  private add(w: Wall, who: number, rx: number, ry: number, rz: number, nx: number, ny: number, deep: number, up: number, sharp: boolean) {
    if (this.n >= MOST) return; const i = this.n++, R = this.car.R, a = 3 * i; this.wall[i] = w; this.who[i] = who; this.sharp[i] = sharp ? 1 : 0; this.wn[2 * i] = nx; this.wn[2 * i + 1] = ny; this.deep[i] = deep; this.up[i] = up; this.jn[i] = this.jt[i] = 0;
    const N = this.nrm, T = this.tan, x = N[a] = R[0] * nx + R[1] * ny, y = N[a + 1] = R[3] * nx + R[4] * ny; N[a + 2] = R[6] * nx + R[7] * ny; T[a] = -R[0] * ny + R[1] * nx; T[a + 1] = -R[3] * ny + R[4] * nx; T[a + 2] = -R[6] * ny + R[7] * nx;
    // inclinado, la chapa toca más abajo (techo hacia fuera) o por el hombro (techo hacia el muro)
    rz = clamp(rz - N[a + 2] * .9, .24 - this.car.p.cgZ, .40); this.r[a] = rx - x * ROUND; this.r[a + 1] = ry - y * ROUND; this.r[a + 2] = rz; const pos = this.car.pos; this.at[2 * i] = pos[0] + R[0] * this.r[a] + R[3] * this.r[a + 1] + R[6] * rz; this.at[2 * i + 1] = pos[1] + R[1] * this.r[a] + R[4] * this.r[a + 1] + R[7] * rz;
  }

  step() {
    this.n = 0; const c = this.car, T = c.track, W = T.walls; if (!W || !W.length) return; const R = c.R, pos = c.pos, p = c.p; if ((pos[0] - this.nx) ** 2 + (pos[1] - this.ny) ** 2 > 1) { this.nx = pos[0]; this.ny = pos[1]; c.track.wallsNear(pos[0], pos[1], 4.8, this.near); }
    const flat = R[8] < .92, hx = p.halfW - ROUND, y0 = p.tail + ROUND - p.cgY, y1 = p.nose - ROUND - p.cgY, low = (R[8] > 0 ? -R[8] * (p.cgZ - FLOOR) : R[8] * .95) - ROUND * Math.sqrt(Math.max(0, 1 - R[8] * R[8])), corners = flat ? 8 : 4, street = c.road.z;
    for (let k = 0; k < this.near.length; k++) {
      const w = this.near[k], who = this.ends(w), q = this.q, X0 = q[0], Y0 = q[1], X1 = q[2], Y1 = q[3], len = hypot(X1 - X0, Y1 - Y0); if (len < 1e-3) continue; const ux = (X1 - X0) / len, uy = (Y1 - Y0) / len, nx = uy, ny = -ux, front = (pos[0] - X0) * nx + (pos[1] - Y0) * ny; if (front > 3.4 || w.top - 12 > pos[2]) continue; const whole = w.top - street > WHOLE ? .3 : -9;
      // ---- esquinas del coche contra la cara
      for (let i = 0; i < corners; i++) {
        const roof = i > 3, qx = (i & 1 ? 1 : -1) * (roof ? .2 : hx), qy = (i & 2 ? 1 : 0) ? y1 - (roof ? 1.3 : 0) : y0 + (roof ? .4 : 0), qz = roof ? .55 : 0, x = pos[0] + R[0] * qx + R[3] * qy + R[6] * qz, y = pos[1] + R[1] * qx + R[4] * qy + R[7] * qz, s = (x - X0) * nx + (y - Y0) * ny; if (s >= ROUND || s < -1.4 || (s < 0 && front < 0)) continue;
        const t = (x - X0) * ux + (y - Y0) * uy; if (t < 0 || t > len) continue; const up = Math.max(whole, w.top - (pos[2] + R[2] * qx + R[5] * qy + low)); if (up < .04) continue; this.add(w, who, qx, qy, roof ? qz : clamp(up + FLOOR - p.cgZ - .06, .26 - p.cgZ, .03), nx, ny, ROUND - s, up, false);
      }
      // ---- picos del muro contra el coche
      for (let e = 0; e < 2; e++) {
        const E = T.punta ? T.punta(w, e) : e ? this.to[w.index] : this.from[w.index]; if (E.what === NONE) continue; const vx = e ? X1 : X0, vy = e ? Y1 : Y0, dx = vx - pos[0], dy = vy - pos[1], lx = dx * R[0] + dy * R[1], ly = dx * R[3] + dy * R[4], qx = clamp(lx, -hx, hx), qy = clamp(ly, y0, y1); let ex = qx - lx, ey = qy - ly; const d = Math.sqrt(ex * ex + ey * ey); if (d >= ROUND) continue; if (d < 1e-6) { ex = -lx; ey = -ly; }
        // del pico al coche, en el mundo; solo vale si apunta fuera de las dos caras
        let gx = R[0] * ex + R[3] * ey, gy = R[1] * ex + R[4] * ey; const g = hypot(gx, gy); if (g < 1e-9) continue; gx /= g; gy /= g; if ((gx * ux + gy * uy) * (e ? 1 : -1) < -.02) continue;
        if (E.what === PEAK) { const b = E.next!; this.ends(b); const bx = q[2] - q[0], by = q[3] - q[1], l = hypot(bx, by) || 1; if ((gx * bx + gy * by) / l > .02) continue; }
        const up = Math.max(whole, w.top - (pos[2] + R[2] * qx + R[5] * qy + low)); if (up < .04) continue; this.add(w, who, qx, qy, clamp(up + FLOOR - p.cgZ - .06, .26 - p.cgZ, .03), gx, gy, ROUND - d, up, true);
      }
    }
    if (this.n) this.solve(); if (this.parked.length) this.roll();
  }

  /** Quita la velocidad hacia el muro en todos los contactos a la vez, con su roce y un rebote pequeño. */
  private solve() {
    const c = this.car, p = c.p, R = c.R, v = c.vel, w = c.rot, n = this.n, iM = 1 / (p.bodyMass + 4 * p.cornerMass), /* las ruedas en el suelo ayudan a no volcar ni levantar el morro */ i0 = .5 / p.Ipitch, i1 = .4 / p.Iroll, i2 = 1 / p.Iyaw, r = this.r, N = this.nrm, T = this.tan; let vx = v[0] * R[0] + v[1] * R[1] + v[2] * R[2], vy = v[0] * R[3] + v[1] * R[4] + v[2] * R[5], vz = v[0] * R[6] + v[1] * R[7] + v[2] * R[8], wx = w[0], wy = w[1], wz = w[2]; const bx = vx, by = vy, bz = vz;
    const soft = (x: number) => x * x * i0, spin = (a: number, dx: number, dy: number, dz: number) => { const X = r[a + 1] * dz - r[a + 2] * dy, Y = r[a + 2] * dx - r[a] * dz, Z = r[a] * dy - r[a + 1] * dx; return soft(X) + Y * Y * i1 + Z * Z * i2; }, along = (a: number, dx: number, dy: number, dz: number) => (vx + wy * r[a + 2] - wz * r[a + 1]) * dx + (vy + wz * r[a] - wx * r[a + 2]) * dy + (vz + wx * r[a + 1] - wy * r[a]) * dz;
    // velocidad del coche aparcado en el punto, sobre una dirección del mundo
    const free = (i: number) => { const g = this.who[i] >= 0 ? this.parked[this.who[i]] : null; return g && g.x * g.x + g.y * g.y < PARKED.most * PARKED.most ? g : null; }, other = (g: Parked | null, i: number, dx: number, dy: number) => { if (!g) return 0; const ox = this.at[2 * i] - g.cx - g.x, oy = this.at[2 * i + 1] - g.cy - g.y; return (g.vx + g.w * oy) * dx + (g.vy - g.w * ox) * dy; }, give = (g: Parked | null, i: number, dx: number, dy: number) => { if (!g) return 0; const ox = this.at[2 * i] - g.cx - g.x, oy = this.at[2 * i + 1] - g.cy - g.y, m = oy * dx - ox * dy; return 1 / PARKED.mass + m * m / PARKED.turn; };
    const push = (i: number, a: number, dx: number, dy: number, dz: number, j: number, g: Parked | null, gx: number, gy: number) => { vx += dx * j * iM; vy += dy * j * iM; vz += dz * j * iM; wx += (r[a + 1] * dz - r[a + 2] * dy) * j * i0; wy += (r[a + 2] * dx - r[a] * dz) * j * i1; wz += (r[a] * dy - r[a + 1] * dx) * j * i2; if (g) { const ox = this.at[2 * i] - g.cx - g.x, oy = this.at[2 * i + 1] - g.cy - g.y; g.vx -= gx * j / PARKED.mass; g.vy -= gy * j / PARKED.mass; g.w -= (oy * gx - ox * gy) * j / PARKED.turn; g.moved = true; } };
    for (let i = 0; i < n; i++) {
      const a = 3 * i, K = KIND[this.wall[i].kind], g = free(i), gx = this.wn[2 * i], gy = this.wn[2 * i + 1], into = -(along(a, N[a], N[a + 1], N[a + 2]) - other(g, i, gx, gy)); this.kn[i] = 1 / (iM + spin(a, N[a], N[a + 1], N[a + 2]) + give(g, i, gx, gy)); this.kt[i] = 1 / (iM + spin(a, T[a], T[a + 1], T[a + 2]) + give(g, i, -gy, gx)); this.hit0[i] = into; this.aim[i] = into > .7 ? K.back * into / (1 + into / 4) : 0; this.most[i] = K.yields && this.deep[i] < K.deep ? (K.yields + K.stiff * Math.max(0, this.deep[i])) * DT : 1e9; if (this.most[i] < 1e9) this.aim[i] = 0;
    }
    for (let it = n > 1 ? 10 : 2; it > 0; it--) for (let i = 0; i < n; i++) {
      const a = 3 * i, g = free(i), gx = this.wn[2 * i], gy = this.wn[2 * i + 1]; let u = along(a, N[a], N[a + 1], N[a + 2]) - other(g, i, gx, gy), o = this.jn[i], x = clamp(o + (this.aim[i] - u) * this.kn[i], 0, this.most[i]); this.jn[i] = x; push(i, a, N[a], N[a + 1], N[a + 2], x - o, g, gx, gy);
      const m = KIND[this.wall[i].kind].rub * x; u = along(a, T[a], T[a + 1], T[a + 2]) - other(g, i, -gy, gx); o = this.jt[i]; x = clamp(o - u * this.kt[i], -m, m); this.jt[i] = x; push(i, a, T[a], T[a + 1], T[a + 2], x - o, g, -gy, gx);
    }
    v[0] = R[0] * vx + R[3] * vy + R[6] * vz; v[1] = R[1] * vx + R[4] * vy + R[7] * vz; v[2] = R[2] * vx + R[5] * vy + R[8] * vz; w[0] = wx; w[1] = wy; w[2] = wz; c.jolt[0] += vx - bx; c.jolt[1] += vy - by; c.jolt[2] += vz - bz;
    // ---- lo que quede metido sale poco a poco; y se avisa de lo que ha pasado
    let sx = 0, sy = 0, hx = 0, hy = 0, main = 0, slide = 0, rub = 0, give0 = 0; const pos = c.pos, base = c.track.solids.length;
    for (let i = 0; i < n; i++) {
      const a = 3 * i, K = KIND[this.wall[i].kind], gx = this.wn[2 * i], gy = this.wn[2 * i + 1], m = Math.min(this.deep[i] * .25, K.out) - sx * gx - sy * gy; if (m > 0) { sx += gx * m; sy += gy * m; } const dv = this.jn[i] * iM; hx += gx * dv; hy += gy * dv; if (this.jn[i] > this.jn[main]) main = i; if (this.most[i] < 1e9 && this.hit0[i] > .6) give0 = Math.max(give0, this.hit0[i] * .7);
      if (dv > 0) { const u = along(a, T[a], T[a + 1], T[a + 2]), s = Math.abs(u); if (s > slide) slide = s; rub += dv; c.body.tell(base + this.wall[i].index, this.sharp[i] ? .06 : 2, this.up[i] + FLOOR, r[a], r[a + 1], r[a + 2], N[a], N[a + 1], N[a + 2], dv, T[a] * u, T[a + 1] * u, T[a + 2] * u); }
    }
    pos[0] += sx; pos[1] += sy; const blow = Math.max(hypot(hx, hy), give0), side = clamp(r[3 * main] / .8, -1, 1), id = base + this.wall[main].index; if (blow > c.hit) { c.hit = blow; c.hitSolid = id; c.hitSide = side; } const loud = slide * (.35 + .65 * Math.min(1, rub / .03)); if (loud > c.scrape && rub > 0) { c.scrape = loud; c.scrapeSolid = id; if (blow < .6) c.hitSide = side; }
    // un golpe de frente apaga el empuje un momento
    if (this.hit0[main] > 6) c.drive.stun(.35);
  }

  /** Los coches aparcados que se han movido frenan con sus ruedas bloqueadas. */
  private roll() {
    for (const g of this.parked) { const v = hypot(g.vx, g.vy); if (v < 1e-6 && Math.abs(g.w) < 1e-6) { g.vx = g.vy = g.w = 0; continue; } const k = Math.max(0, 1 - PARKED.hold * G * DT / Math.max(v, 1e-6)), q = PARKED.hold * G * PARKED.mass * 1.15 / PARKED.turn * DT; g.vx *= k; g.vy *= k; g.w = Math.abs(g.w) < q ? 0 : g.w - Math.sign(g.w) * q; g.x += g.vx * DT; g.y += g.vy * DT; g.yaw += g.w * DT; if (g.x * g.x + g.y * g.y > PARKED.most * PARKED.most) g.vx = g.vy = g.w = 0; }
  }
}
