/** La carrocería contra el mundo: farolas, árboles, papeleras y setos como cilindros de pie; muros, vallas, fachadas y coches aparcados en walls.ts; y el suelo como un campo de alturas.
 *
 *  Un contacto quita de golpe la velocidad hacia el obstáculo (impulso) y roza a lo largo; lo que quede metido se saca poco a poco. Así el coche no se queda pegado a nada y ningún contacto regala energía. */
import type { Solid, StagePoint } from '../world/track.ts';
import { newTouch, type Touch } from '../damage/types.ts';
import type { Car } from './car.ts';
import { DT } from './params.ts';
import { turn as turnTo } from './state.ts';
import { cos, exp, hypot, sin } from './num.ts';
import { ROUND, Walls } from './walls.ts';

/** Puntos de la carrocería que pueden tocar el suelo, espacio del coche: parachoques, taloneras, batería, techo y hombros. */
const POINTS = new Float64Array([-.66, 2.20, .185, .66, 2.20, .185, -.70, -2.30, .245, .70, -2.30, .245, -.80, .75, .150, .80, .75, .150, -.80, -.80, .150, .80, -.80, .150, 0, .95, .140, 0, -.95, .140, -.56, .25, 1.43, .56, .25, 1.43, -.50, -1.10, 1.37, .50, -1.10, 1.37, -.89, 1.5, .74, .89, 1.5, .74, -.89, -1.4, .88, .89, -1.4, .88]);
/** Lo que hace una farola, un árbol o un semáforo. `share`: 1 = está delante del centro del coche, 0 = solo toca el costado.
 *  Esquina: la chapa cede. Se lleva parte de la velocidad (`crush`, crece con share), deja pasar el coche a un lado (`lead`, tangente del empujón) y lo gira `turn` de lo que darían los números a secas.
 *  Centro: el coche se para, rebota (`back` + `spring` · velocidad, m/s) y vuelve el morro hacia el lado libre (`swing` + `swingV` · velocidad, rad/s): queda al lado del poste y se puede seguir.
 *  Despacio y empujando: resbala hacia el lado libre; `wedge` = tangente de ese empujón, `creep` = lo deprisa que pasa el morro (m/s) y con cuánta fuerza (`shove`, N). `out` = lo que se saca por paso, m. */
const TREE = { crush: 12, lead: 1.2, turn: .25, back: 1.0, spring: .10, swing: 1.0, swingV: .09, swingMax: 3, wedge: 1.1, creep: 1.1, shove: 13e3, out: .008, middle: .5, stun: .45 };
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

/** Setos: el coche los atraviesa. Doblar los tallos cuesta un empujón fijo; apartarlos, con el cuadrado de la velocidad: m/s², por fino + grueso · radio; y cuánto gira el coche un seto a un lado, rad por metro. */
const BUSH = { thin: .3, thick: 1.6, bend: 1.5, sweep: .011, turn: .2 };
/** Altura de los bajos con la que se mide un obstáculo, m; y mitad de la diagonal del coche con margen, m. */
const FLOOR = .16, REACH = 2.75;

export class Collider {
  private car: Car; private near: Solid[] = []; private nx = 1e9; private ny = 1e9; private sd: StagePoint = { s: 0, d: 0 };
  /** muros, y coches aparcados que se han movido (walls.parked) */
  readonly walls: Walls;
  /** lo que se ha llevado por delante: 1 por índice de track.solids, y la lista en el orden en que pasó */
  readonly broken: Uint8Array; readonly brokenList: number[] = [];
  /** 0 … 1: ramas contra la carrocería */
  brush = 0;
  /** velocidad del coche antes de los contactos de este paso, mundo */
  readonly before = new Float64Array(3);
  /** contra qué trabaja push(): índice en track.solids, −1 = el suelo, −2 = algo que se rompe y lo avisa él mismo */
  private at = -1; private took = 0;
  /** Quien quiera saber dónde toca la carrocería (las abolladuras). Solo se le cuenta: nada de la conducción depende de ello y no debe cambiar el coche. El objeto se reutiliza. */
  onTouch: ((q: Touch) => void) | null = null; private told: Touch = newTouch();

  constructor(car: Car) { this.car = car; this.broken = new Uint8Array(car.track.solids.length); this.walls = new Walls(car); }

  /** Todo vuelve a estar de pie y en su sitio. */
  mend() { this.broken.fill(0); this.brokenList.length = 0; this.walls.mend(); }
  /** El coche se ha puesto en otro sitio. */
  moved() { this.sideOf = -1; this.nx = this.ny = 1e9; this.wait.fill(0); this.brush = 0; this.walls.moved(); }

  /** Para el punto r de la carrocería (espacio del coche, desde el centro de gravedad) en la dirección n (hacia fuera del obstáculo). most = impulso mayor, N s; arm < 1 = la chapa arrugada pasa el empujón más cerca del centro y gira menos. Devuelve la velocidad que llevaba. */
  private push(rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, bounce: number, rub: number, most = 1e9, arm = 1): number {
    const c = this.car, p = c.p, R = c.R, v = c.vel, w = c.rot, iM = 1 / (p.bodyMass + 4 * p.cornerMass), i0 = 1 / p.Ipitch, i1 = 1 / p.Iroll, i2 = 1 / p.Iyaw; rx *= arm; ry *= arm; rz *= arm; this.took = 0;
    const vx = v[0] * R[0] + v[1] * R[1] + v[2] * R[2] + w[1] * rz - w[2] * ry, vy = v[0] * R[3] + v[1] * R[4] + v[2] * R[5] + w[2] * rx - w[0] * rz, vz = v[0] * R[6] + v[1] * R[7] + v[2] * R[8] + w[0] * ry - w[1] * rx, vn = vx * nx + vy * ny + vz * nz; if (vn >= 0) return 0;
    const a0 = ry * nz - rz * ny, a1 = rz * nx - rx * nz, a2 = rx * ny - ry * nx, J = Math.min(-vn * (1 + (vn < -1 ? bounce : 0)) / (iM + a0 * a0 * i0 + a1 * a1 * i1 + a2 * a2 * i2), most); let jx = J * nx, jy = J * ny, jz = J * nz;
    let tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz; const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (vt > 1e-4) { tx /= vt; ty /= vt; tz /= vt; const b0 = ry * tz - rz * ty, b1 = rz * tx - rx * tz, b2 = rx * ty - ry * tx, K = Math.min(rub * J, vt / (iM + b0 * b0 * i0 + b1 * b1 * i1 + b2 * b2 * i2)); jx -= K * tx; jy -= K * ty; jz -= K * tz; }
    const mx = jx * iM, my = jy * iM, mz = jz * iM; c.jolt[0] += mx; c.jolt[1] += my; c.jolt[2] += mz; v[0] += R[0] * mx + R[3] * my + R[6] * mz; v[1] += R[1] * mx + R[4] * my + R[7] * mz; v[2] += R[2] * mx + R[5] * my + R[8] * mz; w[0] += (ry * jz - rz * jy) * i0; w[1] += (rz * jx - rx * jz) * i1; w[2] += (rx * jy - ry * jx) * i2;
    if (vt > c.scrape) { c.scrape = vt; c.scrapeSolid = this.at === -2 ? -1 : this.at; } const took = this.took = J * iM, q = this.told; q.sx = tx * vt; q.sy = ty * vt; q.sz = tz * vt; if (took > c.hit && this.at > -2) { c.hit = took; c.hitSolid = this.at; c.hitSide = clamp(rx / (.8 * arm), -1, 1); } return -vn;
  }

  /** Cuenta un contacto: r = sitio desde el centro de gravedad, n = dirección hacia fuera del obstáculo, los dos en el espacio del coche; radius = radio del obstáculo (2 = pared lisa, 0 = suelo); top = su altura en el espacio del coche; dv = velocidad que ha quitado; s = cómo resbala. */
  tell(solid: number, radius: number, top: number, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, dv = this.took, sx = this.told.sx, sy = this.told.sy, sz = this.told.sz) {
    const q = this.told, f = this.onTouch; if (!f || dv <= 0) return; const p = this.car.p, R = this.car.R; q.solid = solid; q.r = radius; q.top = top; q.x = rx; q.y = ry + p.cgY; q.z = rz + p.cgZ; q.nx = nx; q.ny = ny; q.nz = nz; q.ux = R[2]; q.uy = R[5]; q.uz = R[8]; q.dv = dv; q.sx = sx; q.sy = sy; q.sz = sz; f(q);
  }

  step() { this.before.set(this.car.vel); this.walls.step(); this.solids(); this.at = -1; this.ground(); }

  private solids() {
    const c = this.car, R = c.R, pos = c.pos, p = c.p; this.brush *= exp(-DT * 9);
    if ((pos[0] - this.nx) ** 2 + (pos[1] - this.ny) ** 2 > 1) { this.nx = pos[0]; this.ny = pos[1]; c.track.solidsNear(pos[0], pos[1], 4.6, this.near); }                      // la lista vale para un metro
    const low = R[8] > 0 ? -R[8] * (p.cgZ - FLOOR) : R[8] * .95, floor = p.cgZ - FLOOR, hx = p.halfW - ROUND, y0 = p.tail + ROUND - p.cgY, y1 = p.nose - ROUND - p.cgY;
    for (let k = 0; k < this.near.length; k++) {
      const o = this.near[k]; if (this.broken[o.index]) continue; const dx = o.x - pos[0], dy = o.y - pos[1]; if (dx * dx + dy * dy > (REACH + o.r) ** 2) continue;
      // el poste en el espacio del coche a la altura del parachoques; la carrocería es un rectángulo de esquinas redondas
      const lx = dx * R[0] + dy * R[1], ly = dx * R[3] + dy * R[4], qx = lx < -hx ? -hx : lx > hx ? hx : lx, qy = ly < y0 ? y0 : ly > y1 ? y1 : ly; let ex = lx - qx, ey = ly - qy; const e = Math.sqrt(ex * ex + ey * ey); let deep: number;
      const up = o.top - (pos[2] + R[2] * qx + R[5] * qy + low); if (up < .02 || o.top - (o.r > .1 ? 5 : 3) * 9 > pos[2] + 2) continue;                                          // más bajo que los bajos del coche
      if (e > 1e-6) { deep = o.r + ROUND - e; if (deep <= 0) continue; ex /= e; ey /= e; } else { const a = hx - Math.abs(lx), b = Math.min(ly - y0, y1 - ly); if (a < b) { ex = lx < 0 ? -1 : 1; ey = 0; deep = a + ROUND + o.r; } else { ex = 0; ey = ly - y0 < y1 - ly ? -1 : 1; deep = b + ROUND + o.r; } }
      // el obstáculo está de pie: empuja en horizontal en el mundo, esté como esté el coche
      let wx = -(R[0] * ex + R[3] * ey), wy = -(R[1] * ex + R[4] * ey); const l = 1 / Math.max(hypot(wx, wy), 1e-6); wx *= l; wy *= l; const nx = R[0] * wx + R[1] * wy, ny = R[3] * wx + R[4] * wy, nz = R[6] * wx + R[7] * wy;
      const rz = clamp(up - floor - .05, .24 - p.cgZ, .02), rx = qx + ex * ROUND, ry = qy + ey * ROUND; this.at = o.kind === 'breaks' ? -2 : o.index;
      if (o.kind === 'fixed') {
        if (up < .34) {
          // un bolardo bajo o una piedra: el coche pasa por encima a golpes; despacio, lo aparta
          if (deep < .5) { const k = up / .34, slow = clamp((hypot(c.vel[0], c.vel[1]) - 2) / 4, 0, 1); this.push(rx, ry, rz, nx * .9, ny * .9, nz * .9 + .44, 0, .3, (7e3 + 70e3 * slow) * k * k * DT, .77); this.tell(o.index, o.r, up + FLOOR, rx, ry, rz, nx, ny, nz); } continue;
        }
        this.trunk(o, lx, ey, rx, ry, rz, wx, wy, deep); this.tell(o.index, o.r, up + FLOOR, rx, ry, rz, nx, ny, nz);
      } else if (o.kind === 'breaks') {
        const v = c.vel, sp = hypot(v[0], v[1]), hit = this.push(rx, ry, rz, nx, ny, nz, 0, .2, (o.mass * 1.6 * sp + 6) * .5, .77); this.tell(o.index, o.r, up + FLOOR, rx, ry, rz, nx, ny, nz); if (hit > .8 || deep > .12) { this.broken[o.index] = 1; this.brokenList.push(o.index); c.emitHit(Math.min(.5, .05 + o.mass * sp * .0016), rx / .8, o.index); }
      } else {
        const v = c.vel, sp = hypot(v[0], v[1]), a = Math.min(1, deep / .4) * (BUSH.thin + BUSH.thick * o.r) * (BUSH.bend + BUSH.sweep * sp * sp) * DT, k2 = Math.min(a, .2 * sp) / Math.max(sp, 1); v[0] -= v[0] * k2; v[1] -= v[1] * k2; c.rot[2] += (rx > 0 ? -1 : 1) * k2 * sp * BUSH.turn; this.brush = Math.max(this.brush, Math.min(1, deep / .4) * Math.min(1, sp / 14)); if (this.brush * 2 > c.scrape) { c.scrape = this.brush * 2; c.scrapeSolid = o.index; } c.hitSide = clamp(rx / .8, -1, 1);
      }
    }
  }

  /** Qué lado está libre: −1 = a la izquierda del obstáculo, +1 = a la derecha. El lado en el que ya está casi todo el coche; justo delante del centro, el lado de la calle, y así se queda hasta que el coche se va. */
  private side = 0; private sideOf = -1;
  private free(o: Solid, lx: number): number {
    const c = this.car; if (this.sideOf === o.index && Math.abs(lx) < .45) return this.side; const off = turnTo(c.road.heading - Math.sign(c.d) * .9, c.yaw); this.sideOf = o.index; return this.side = Math.abs(lx) > .16 ? -Math.sign(lx) : off < 0 ? -1 : 1;
  }

  /** Algo que aguanta: lx = cuánto está a la derecha del centro del coche, w = dirección hacia fuera de él en el mundo, r = sitio del contacto en el espacio del coche. */
  private trunk(o: Solid, lx: number, ey: number, rx: number, ry: number, rz: number, wx: number, wy: number, deep: number) {
    const c = this.car, p = c.p, R = c.R, v = c.vel, pos = c.pos, sp = hypot(v[0], v[1]), along = sp > 1 ? Math.abs(v[0] * R[3] + v[1] * R[4]) / sp : 1, front = Math.abs(ey) * clamp((along - .6) / .3, 0, 1) * (R[8] > .5 ? 1 : 0), share = clamp((p.halfW + o.r - Math.abs(lx)) / p.halfW, 0, 1), fast = clamp((sp - 3) / 6, 0, 1), side = this.free(o, lx);
    // el empujón: recto hacia fuera, con una parte hacia el lado libre
    const q = front * (fast * TREE.lead * clamp((1 - share) / .25, 0, 1) + (1 - fast) * TREE.wedge), tx = R[0] * side, ty = R[1] * side, l = 1 / Math.max(hypot(wx + tx * q, wy + ty * q), 1e-6), ux = (wx + tx * q) * l, uy = (wy + ty * q) * l, nx = R[0] * ux + R[1] * uy, ny = R[3] * ux + R[4] * uy, nz = R[6] * ux + R[7] * uy;
    const h = clamp((share - TREE.middle) / .2, 0, 1), middle = front * fast * h * h * (3 - 2 * h), soft = front * (1 - middle), over = Math.max(0, share - .6), mass = p.bodyMass + 4 * p.cornerMass, most = soft > .02 ? (92e3 + 530e3 * share * share + sp * sp * (TREE.crush * share * share + 40 * over * over) * mass) * DT / soft : 1e9;
    const into = -(v[0] * ux + v[1] * uy), bounce = into > 5 ? middle * (TREE.spring + TREE.back / into) + (1 - middle) * .10 * share : .10 * share, vn = this.push(rx, ry * (1 - (1 - TREE.turn) * fast * front), rz, nx, ny, nz, bounce, .2, most, .74);
    if (middle > .02 && vn > 4) { c.rot[2] += (-side * Math.min(TREE.swing + TREE.swingV * vn, TREE.swingMax) - c.rot[2]) * middle; for (let i = 0; i < 4; i++) c.spinV[i] *= 1 - .85 * middle; c.drive.stun(TREE.stun * middle * Math.min(1, vn / 12)); }
    if (soft > 0 && vn > .6) { const k = vn * Math.min(1, .1 + share); if (k > c.hit) { c.hit = k; c.hitSolid = o.index; c.hitSide = clamp(rx / .6, -1, 1); } }
    // apoyado en él y con el pie dentro: el morro va pasando por el lado libre
    if (sp < 3 && Math.abs(ey) > .5 && c.drive.throttle > .15 && R[8] > .5) { const w = c.rot, iM = 1 / mass, i2 = 1 / p.Iyaw, vx = v[0] * R[0] + v[1] * R[1] + v[2] * R[2] - w[2] * ry, j = clamp((side * TREE.creep - vx) * side / (iM + ry * ry * i2), 0, TREE.shove * DT) * side; v[0] += R[0] * j * iM; v[1] += R[1] * j * iM; w[2] -= ry * j * i2; }
    const m = Math.min(deep * .22, .02 - (.02 - TREE.out) * front * fast * (1 - middle)); pos[0] += (wx + (ux - wx) * fast) * m; pos[1] += (wy + (uy - wy) * fast) * m;
  }

  /** pasos hasta que hay que volver a mirar un punto: uno que está alto puede esperar */
  private wait = new Int32Array(POINTS.length / 3);
  private ground() {
    const c = this.car, R = c.R, pos = c.pos, p = c.p, g = c.track, close = 1 / ((Math.sqrt(c.vel[0] * c.vel[0] + c.vel[1] * c.vel[1] + c.vel[2] * c.vel[2]) * .7 + 2.4 * Math.abs(c.rot[0]) + Math.abs(c.rot[1]) + 2) * DT);
    for (let k = 0; k < POINTS.length; k += 3) {
      if (--this.wait[k / 3] > 0) continue; const rx = POINTS[k], ry = POINTS[k + 1] - p.cgY, rz = POINTS[k + 2] - p.cgZ, x = pos[0] + R[0] * rx + R[3] * ry + R[6] * rz, y = pos[1] + R[1] * rx + R[4] * ry + R[7] * rz, z = pos[2] + R[2] * rx + R[5] * ry + R[8] * rz;
      g.project(x, y, c.s + ry, this.sd); const s = this.sd.s, d = this.sd.d, h = g.height(s, d); if (z > h) { this.wait[k / 3] = Math.min((z - h) * close, 12); continue; }
      // los bajos que tocan un bordillo rozan por encima de él: no chocan de frente con su cara de 14 cm
      const e = .12, gs = clamp((g.height(s + e, d) - g.height(s - e, d)) / (2 * e), -.15, .15), gd = clamp((g.height(s, d + e) - g.height(s, d - e)) / (2 * e), -.15, .15), hd = c.road.heading + c.road.curvature * (s - c.s), sh = sin(hd), ch = cos(hd); let nx = -gs * sh - gd * ch, ny = -gs * ch + gd * sh; const nz = 1 / Math.sqrt(1 + nx * nx + ny * ny); nx *= nz; ny *= nz;
      const deep = (h - z) * nz, ax = nx * R[0] + ny * R[1] + nz * R[2], ay = nx * R[3] + ny * R[4] + nz * R[5], az = nx * R[6] + ny * R[7] + nz * R[8]; this.push(rx, ry, rz, ax, ay, az, 0, .40); this.tell(-1, 0, 0, rx, ry, rz, ax, ay, az); const m = Math.min(deep * .12, .02); pos[0] += nx * m; pos[1] += ny * m; pos[2] += nz * m;
    }
  }
}
