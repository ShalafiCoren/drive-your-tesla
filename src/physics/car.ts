/** El coche: un cuerpo rígido con seis grados de libertad y cuatro ruedas que se mueven en sus muelles y giran, sobre el suelo de la ciudad.
 *
 *  Mundo: X este, Y norte, Z arriba. Espacio del coche: X derecha, Y delante, Z arriba, con el origen en el suelo entre los dos ejes. Paso fijo de 1/480 s, Euler semi-implícito; no se reserva memoria al conducir y la misma entrada
 *  da siempre la misma conducción. El tren eléctrico y los frenos están en powertrain.ts, el control de estabilidad en assist.ts, los choques en collide.ts y walls.ts. */
import type { CarEvent, CarEventType, CarState, Settings } from '../types.ts';
import { centrePoint, surfacePoint, type CentrePoint, type StagePoint, type Track } from '../world/track.ts';
import { CAR, DT, G, GARAJE, type CarParams, type Coche } from './params.ts';
import { Rim, rimAngle } from './hands.ts';
import { Grip, groundGrip, tyreForce } from './tyre.ts';
import { Powertrain } from './powertrain.ts';
import { Stability } from './assist.ts';
import { Collider } from './collide.ts';
import { asin, atan2, cos, exp, pow, sin } from './num.ts';

/** Lo que le llega al coche después de las ayudas de conducción. */
export interface Controls {
  /** ángulo de las ruedas delanteras, rad, + = derecha */
  steer: number;
  /** pedal derecho 0 … 1: 0 = frenada regenerativa, un poco pisado = rueda solo, 1 = a fondo */
  throttle: number; brake: number; handbrake: number;
  /** lo que reciben los frenos traseros de `brake`; 1 = todo */
  rear: number;
  /** 1 = motor desconectado (en la línea de salida) */
  clutch: number;
}
export const newControls = (): Controls => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, rear: 1, clutch: 0 });
/** Los ajustes que mira el coche. `coche`: el nuevo (2024) o el anterior (2017–2023). */
export type CarSettings = Partial<Pick<Settings, 'version' | 'accel' | 'steering' | 'stop' | 'track'>> & { coche?: Coche };

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
const sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const F4 = () => new Float64Array(4), RPM = 30 / Math.PI;
/** Media huella sobre la que se promedia el suelo: una rueda no se mete en cada grieta. */
const FOOT_S = .09, FOOT_D = .07;
/** Un coche tumbado de lado vuelve a caer sobre sus ruedas: brazo de su peso, m. */
const RIGHT = .5;
/** Luz de freno con la regeneración: se enciende por encima de la primera y se apaga por debajo de la segunda, m/s² (reglamento 13H). */
const LAMP_ON = 1.3, LAMP_OFF = .7;

export class Car {
  p: CarParams; readonly track: Track; readonly drive: Powertrain; readonly body: Collider; readonly esc = new Stability();
  /** ajustes en uso: dirección, y 0 = todas las ayudas … 1 = modo Pista. Los demás están en drive. */
  steering: Settings['steering'] = 'estandar'; sport = 0;
  /** centro de gravedad en el mundo, velocidad en el mundo, giro en el espacio del coche (sobre X, Y, Z), orientación (x, y, z, w) y su matriz (columnas: derecha, delante, arriba) */
  readonly pos = new Float64Array(3); readonly vel = new Float64Array(3); readonly rot = new Float64Array(3); readonly q = new Float64Array([0, 0, 0, 1]); readonly R = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  /** aceleración de la carrocería en el espacio del coche (derecha, delante, arriba), sin gravedad, suavizada */
  readonly acc = new Float64Array(3);
  // ---- ruedas: delantera izquierda, delantera derecha, trasera izquierda, trasera derecha
  readonly wx = F4(); readonly wy = F4();
  readonly heave = F4(); readonly heaveV = F4(); readonly spin = F4(); readonly spinV: Float64Array; readonly steer = F4(); readonly load = F4(); readonly slipX = F4(); readonly slipY = F4(); readonly water = F4(); readonly dirt = F4(); readonly soft = F4(); /** suelo: 0 asfalto, 1 pintura, 2 acera, 3 piano */ readonly kind = F4(); readonly ws = F4(); readonly wd = F4(); readonly cx = F4(); readonly cy = F4(); readonly cz = F4();
  /** cuánto está doblada la goma a lo largo y de lado, metros */
  readonly bendX = F4(); readonly bendY = F4();
  /** qué parte de su agarre usa cada rueda (1 = en el máximo, más = resbala): en total, a lo largo (+ = empuja) y de lado (+ = empuja a la derecha) */
  readonly used = F4(); readonly useX = F4(); readonly useY = F4();
  /** agarre medio que da ahora el suelo, a lo largo y de lado, y mejor deslizamiento de lado del eje delantero (tangente) */
  muX = 1; muY = 1; bestY = .13;
  /** sitio en la pista (s sigue creciendo de vuelta en vuelta) y la línea central allí */
  s = 0; d = 0; readonly road: CentrePoint = centrePoint();
  t = 0; steerNow = 0; /** el volante como se ve */ readonly rim = new Rim(); private inp: Controls = newControls();
  /** luz de freno 0 … 1 */
  lamp = 0; private lit = false;
  events: CarEvent[] = [];
  /** segundos en el aire; segundos desde el último golpe; golpe y roce más fuertes del último paso en m/s y su lado */
  air = 0; sinceHit = 9; hit = 0; hitSide = 0; hitSolid = -1; scrape = 0; scrapeSolid = -1; /** cambio de velocidad por los contactos de este paso, espacio del coche, m/s */ readonly jolt = new Float64Array(3);
  // ---- espacio de trabajo
  private grip = new Grip(); private sd: StagePoint = { s: 0, d: 0 }; private f2 = new Float64Array(2); private sf = surfacePoint(); private rest = F4(); private free = F4(); private wet = F4(); private bang = F4(); private scrapeT = 0; private lifted = false; private fz = F4(); private fs = F4(); private link = F4(); private fall = 0;

  constructor(track: Track, p: CarParams = CAR) { this.track = track; this.p = p; this.drive = new Powertrain(p); this.spinV = this.drive.wheel; this.body = new Collider(this); this.fit(); }

  /** Cambia de coche, de versión o de ajustes, también en marcha. Vale pasarle los ajustes enteros del juego; lo que falte se queda como está. */
  use(o: CarSettings) {
    if (o.accel) this.drive.accel = o.accel; if (o.stop) this.drive.stop = o.stop; if (o.steering) this.steering = o.steering; if (o.track !== undefined) this.sport = this.drive.track = clamp(o.track, 0, 1);
    const p = GARAJE[o.coche ?? this.p.coche]?.[o.version ?? this.p.version]; if (!p || p === this.p) return;
    // el centro de gravedad cambia de sitio: el coche se queda donde está
    const R = this.R, a = p.cgY - this.p.cgY, b = p.cgZ - this.p.cgZ; for (let k = 0; k < 3; k++) this.pos[k] += R[3 + k] * a + R[6 + k] * b; this.p = p; this.drive.fit(p); this.fit();
  }
  private fit() { const p = this.p, a = p.yFront - p.cgY, b = p.cgY - p.yRear, W = p.bodyMass * G; for (let i = 0; i < 4; i++) { const h = p.half[i >> 1]; this.wx[i] = i & 1 ? h : -h; this.wy[i] = i < 2 ? p.yFront : p.yRear; this.rest[i] = W * (i < 2 ? b : a) / (a + b) / 2; this.free[i] = p.tyreR + (this.rest[i] + p.cornerMass * G) / p.tyreRate; } }

  /** Pone el coche en la calle, parado (o rodando a la velocidad v). La batería sigue como estaba: ver drive.charge(). */
  place(s: number, d: number, headOff = 0, v = 0) {
    const g = this.track, r = g.sample(s, this.road), cs = cos(r.heading), sn = sin(r.heading), x = r.x + cs * d, y = r.y - sn * d, yaw = r.heading + headOff, c = cos(yaw), q = sin(yaw), z: number[] = [];
    for (let i = 0; i < 4; i++) { const px = x + this.wx[i] * c + this.wy[i] * q, py = y - this.wx[i] * q + this.wy[i] * c; g.project(px, py, s, this.sd); const a = this.ws[i] = this.sd.s, b = this.wd[i] = this.sd.d; z.push((g.height(a + FOOT_S, b + FOOT_D) + g.height(a + FOOT_S, b - FOOT_D) + g.height(a - FOOT_S, b + FOOT_D) + g.height(a - FOOT_S, b - FOOT_D)) / 4); }
    const pitch = atan2((z[0] + z[1] - z[2] - z[3]) / 2, this.p.yFront - this.p.yRear), roll = atan2((z[0] + z[2] - z[1] - z[3]) / 2, 2 * this.p.trackHalf); this.attitude(yaw, pitch, roll);
    const R = this.R, zb = (z[0] + z[1] + z[2] + z[3]) / 4, cy = this.p.cgY, cz = this.p.cgZ; this.pos[0] = x + R[3] * cy + R[6] * cz; this.pos[1] = y + R[4] * cy + R[7] * cz; this.pos[2] = zb + R[5] * cy + R[8] * cz;
    for (let k = 0; k < 3; k++) { this.vel[k] = R[3 + k] * v; this.rot[k] = 0; this.acc[k] = 0; } for (const a of [this.heave, this.heaveV, this.bendX, this.bendY, this.slipX, this.slipY, this.wet, this.bang, this.used, this.useX, this.useY, this.link]) a.fill(0); for (let i = 0; i < 4; i++) this.load[i] = this.rest[i] + this.p.cornerMass * G;
    this.drive.reset(v); this.esc.reset(); this.s = s; this.d = d; this.steerNow = 0; this.rim.set(); this.steer.fill(0); this.air = 0; this.lifted = false; this.fall = 0; this.sinceHit = 9; this.hit = 0; this.scrape = 0; this.lamp = 0; this.lit = false; this.body.moved();
  }

  /** Orientación = Rz(−rumbo) · Rx(cabeceo) · Ry(balanceo). */
  attitude(yaw: number, pitch: number, roll: number) {
    const a = -yaw / 2, b = pitch / 2, c = roll / 2, sa = sin(a), ca = cos(a), sb = sin(b), cb = cos(b), sc = sin(c), cc = cos(c), x = ca * sb, y = sa * sb, z = sa * cb, w = ca * cb;
    this.q[0] = x * cc - z * sc; this.q[1] = y * cc + w * sc; this.q[2] = z * cc + x * sc; this.q[3] = w * cc - y * sc; this.matrix();
  }

  private matrix() { const q = this.q, x = q[0], y = q[1], z = q[2], w = q[3], R = this.R; R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y + w * z); R[2] = 2 * (x * z - w * y); R[3] = 2 * (x * y - w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z + w * x); R[6] = 2 * (x * z + w * y); R[7] = 2 * (y * z - w * x); R[8] = 1 - 2 * (x * x + y * y); }

  get yaw() { return atan2(this.R[3], this.R[4]); }
  get pitch() { return asin(clamp(this.R[5], -1, 1)); }
  get roll() { return atan2(-this.R[2], this.R[8]); }
  /** velocidad a lo largo del coche */
  get speed() { return this.vel[0] * this.R[3] + this.vel[1] * this.R[4] + this.vel[2] * this.R[5]; }
  /** velocidad hacia la derecha */
  get sideSpeed() { return this.vel[0] * this.R[0] + this.vel[1] * this.R[1] + this.vel[2] * this.R[2]; }

  emit(type: CarEventType, strength: number, side = 0, wheel = -1) { this.events.push({ type, t: this.t, strength: clamp(strength, 0, 1), side: clamp(side, -1, 1), wheel }); }
  /** Un golpe: solid = índice en track.solids, solids.length + índice del muro, o −1 el suelo. Sale en el mismo paso del golpe, con la velocidad de antes. */
  emitHit(strength: number, side: number, solid: number) { const v = this.body.before, e: CarEvent = { type: 'hit', t: this.t, strength: clamp(strength, 0, 1), side: clamp(side, -1, 1), wheel: -1, vx: v[0], vy: v[1], vz: v[2] }; if (solid >= 0) e.solid = solid; this.events.push(e); }

  step(c: Controls) {
    const p = this.p, g = this.track, D = this.drive, R = this.R, pos = this.pos, vel = this.vel, rot = this.rot, rx0 = R[0], ry0 = R[1], rz0 = R[2], fx0 = R[3], fy0 = R[4], fz0 = R[5], ux = R[6], uy = R[7], uz = R[8]; this.inp = c; this.t += DT;
    const ox = rx0 * rot[0] + fx0 * rot[1] + ux * rot[2], oy = ry0 * rot[0] + fy0 * rot[1] + uy * rot[2], oz = rz0 * rot[0] + fz0 * rot[1] + uz * rot[2];                 // giro en el mundo
    const vfwd = vel[0] * fx0 + vel[1] * fy0 + vel[2] * fz0, speed = Math.sqrt(vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2]);
    g.sample(this.s, this.road); const head = this.road.heading, curv = this.road.curvature;
    // ---- dirección: la rueda de dentro gira más
    { const st = this.steerNow = clamp(c.steer, -p.steerMax, p.steerMax), k = p.ackermann * st * st * p.trackHalf / p.wheelbase; this.steer[0] = st - k; this.steer[1] = st + k; }
    // freno de mano: como el botón P del coche de verdad, frena las cuatro ruedas con ABS; en modo Pista bloquea las traseras
    const loose = sst(0, .3, this.sport), hand = c.handbrake * loose, foot = Math.max(c.brake, c.handbrake * (1 - loose) * .9);
    this.rim.step(rimAngle(this.steerNow, p.steerMax, p.steerWheelMax)); this.esc.step(this, this.sport, hand);

    let Fx = 0, Fy = 0, Fz = 0, Mx = 0, My = 0, Mz = 0, sumLoad = 0, sumX = 0, sumY = 0, sumBest = 0, frontLoad = 0; const gx = -G * rz0, gy = -G * fz0, gz = -G * uz, rollC = p.roll + p.rollV * speed, damp = 1 + p.adaptive * this.sport;
    for (let i = 0; i < 4; i++) {
      const axle = i >> 1, tyre = p.tyre[axle], lx = this.wx[i], ly = this.wy[i] - p.cgY, lz = p.tyreR + this.heave[i] - p.cgZ, hx = rx0 * lx + fx0 * ly + ux * lz, hy = ry0 * lx + fy0 * ly + uy * lz, hz = rz0 * lx + fz0 * ly + uz * lz, wxp = pos[0] + hx, wyp = pos[1] + hy, wzp = pos[2] + hz;
      g.project(wxp, wyp, this.ws[i], this.sd); const s = this.sd.s, d = this.sd.d; this.ws[i] = s; this.wd[i] = d;
      // plano del suelo bajo el neumático con cuatro medidas
      const h1 = g.height(s + FOOT_S, d + FOOT_D), h2 = g.height(s + FOOT_S, d - FOOT_D), h3 = g.height(s - FOOT_S, d + FOOT_D), h4 = g.height(s - FOOT_S, d - FOOT_D), hh = (h1 + h2 + h3 + h4) * .25, gs = clamp((h1 + h2 - h3 - h4) / (4 * FOOT_S), -1.6, 1.6), gd = clamp((h1 - h2 + h3 - h4) / (4 * FOOT_D), -1.6, 1.6), hs = head + curv * (s - this.s), sh = sin(hs), ch = cos(hs);
      let nx = -gs * sh - gd * ch, ny = -gs * ch + gd * sh; const nz = 1 / Math.sqrt(1 + nx * nx + ny * ny); nx *= nz; ny *= nz;
      // eje de la rueda, distancia al plano y cuánto está aplastado el neumático
      const st = this.steer[i], cst = cos(st), snt = sin(st), ax = rx0 * cst - fx0 * snt, ay = ry0 * cst - fy0 * snt, az = rz0 * cst - fz0 * snt, na = nx * ax + ny * ay + nz * az, cs = Math.sqrt(Math.max(1 - na * na, 0)), dist = (wzp - hh) * nz, press = cs > .45 ? this.free[i] - dist / cs : 0;
      const hvx = vel[0] + oy * hz - oz * hy + ux * this.heaveV[i], hvy = vel[1] + oz * hx - ox * hz + uy * this.heaveV[i], hvz = vel[2] + ox * hy - oy * hx + uz * this.heaveV[i], vn = hvx * nx + hvy * ny + hvz * nz;
      let N = 0; if (press > 0) { N = p.tyreRate * press - p.tyreDamp * vn * Math.min(1, press * 100); if (press > p.rimGap) N += (press - p.rimGap) * p.rimRate * (vn < 0 ? 1 : .15); if (press > .035 && vn > 0) N *= 1 - (1 - p.tyreReturn) * Math.min(1, (press - .035) * 40) * Math.min(1, vn * 5); N = clamp(N, 0, p.loadMax); }
      this.cx[i] = wxp - nx * dist; this.cy[i] = wyp - ny * dist; this.cz[i] = wzp - nz * dist; let slipX = 0, slipY = 0, link = 0; const U = this.spinV[i] * p.tyreR;
      if (N > 0) {
        const S = g.surface(s, d, this.sf), GR = this.grip; this.water[i] = S.water; this.dirt[i] = S.dirt; this.soft[i] = S.soft; this.kind[i] = S.kind; groundGrip(tyre, S.water, S.kind, speed, GR); sumX += GR.muX * N; sumY += GR.muY * N; if (!axle) { sumBest += GR.peakY * N; frontLoad += N; }
        // direcciones en el plano de la calle: delante = normal × eje, lado = delante × normal
        let tx = ny * az - nz * ay, ty = nz * ax - nx * az, tz = nx * ay - ny * ax; const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz); tx *= tl; ty *= tl; tz *= tl; const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
        const qx = hx - nx * dist, qy = hy - ny * dist, qz = hz - nz * dist, cvx = vel[0] + oy * qz - oz * qy, cvy = vel[1] + oz * qx - ox * qz, cvz = vel[2] + ox * qy - oy * qx, Vx = cvx * tx + cvy * ty + cvz * tz, Vy = cvx * bx + cvy * by + cvz * bz;
        slipX = U - Vx; slipY = Vy; const Vt = Math.sqrt(Math.max(Vx * Vx, U * U) + Vy * Vy);
        // la goma se dobla hasta que resbala: la fuerza llega después de rodar un poco, y un coche parado se apoya en sus ruedas como en muelles
        const X = this.bendX[i] = (this.bendX[i] + DT * slipX) / (1 + DT * Vt / p.relaxX), Y = this.bendY[i] = (this.bendY[i] - DT * Vy) / (1 + DT * Vt / p.relaxY), sx = X / p.relaxX, sy = Y / p.relaxY;
        tyreForce(tyre, GR, sx, sy, N, Math.sqrt(slipX * slipX + slipY * slipY), this.f2); let F1 = this.f2[0], F2 = this.f2[1]; const ux_ = this.useX[i] = sx / GR.peakX, uy_ = this.useY[i] = sy / GR.peakY; this.used[i] = Math.sqrt(ux_ * ux_ + uy_ * uy_);
        if (Vt < 4) { const k = 1 - Vt / 4, lim = GR.muX * N; F1 = clamp(F1 + 1500 * slipX * k, -lim, lim); F2 = clamp(F2 - 5000 * Vy * k, -lim, lim); }                  // roce interno de la goma: solo cuenta parado
        D.road[i] = -F1 * p.tyreR; D.vx[i] = Vx; D.peak[i] = GR.peakX; D.side[i] = Math.abs(uy_);
        // rodar por agua: un empujón contra el movimiento en la huella
        if (S.water > .0003) { const k = -Math.min(110 * S.water * speed, N * .5 / Math.max(speed, 1)); F1 += k * Vx; F2 += k * Vy; }
        D.lock[i] = rollC * N * p.tyreR;
        const Tx = N * nx + F1 * tx + F2 * bx, Ty = N * ny + F1 * ty + F2 * by, Tz = N * nz + F1 * tz + F2 * bz, px = Tx * rx0 + Ty * ry0 + Tz * rz0, py = Tx * fx0 + Ty * fy0 + Tz * fz0, kx = qx * rx0 + qy * ry0 + qz * rz0, ky = qx * fx0 + qy * fy0 + qz * fz0, kz = qx * ux + qy * uy + qz * uz;
        Fx += px; Fy += py; Mx -= kz * py; My += kz * px; Mz += kx * py - ky * px; this.fz[i] = Tx * ux + Ty * uy + Tz * uz;
        // lo que llega a la carrocería por los brazos, sin pasar por el muelle: menos balanceo, menos hundirse al frenar y al acelerar
        link = clamp((lx < 0 ? 1 : -1) * px * p.rollCentre[axle] / Math.abs(lx) + (axle ? py : -py) * p.anti[axle], -4000, 4000);
        // una rueda que entra en un charco salpica
        const w = Math.max(0, S.water - .0025) / .012; if (w > this.wet[i] + .25 && speed > 5) { const k = Math.min(w, 1) * pow(Math.min(speed / 28, 1.2), 1.6); if (k > .06) this.emit('splash', k, lx > 0 ? 1 : -1, i); this.wet[i] = Math.max(w, 1); } else if (this.wet[i] > 0) this.wet[i] = Math.max(0, this.wet[i] - DT * 5, Math.min(w, this.wet[i]));
      } else { this.bendX[i] *= .9; this.bendY[i] *= .9; D.road[i] = 0; D.lock[i] = 1; D.vx[i] = vfwd; D.side[i] = 0; this.fz[i] = 0; this.used[i] = this.useX[i] = this.useY[i] = 0; this.water[i] = this.dirt[i] = this.soft[i] = this.kind[i] = 0; }
      this.load[i] = N; sumLoad += N; this.slipX[i] = slipX; this.slipY[i] = slipY; D.brake[i] = foot * (axle ? p.brakeRear * Math.min(c.rear, 1) : p.brakeFront) + this.esc.brake[i]; if (axle) D.lock[i] += hand * p.handbrakeRear; this.link[i] += (link - this.link[i]) * .35;
      // muelle, amortiguador y topes de goma; las estabilizadoras van abajo
      const h = this.heave[i], hv = this.heaveV[i], deep = clamp((h - .015) / .065, 0, 1); let F = this.rest[i] + this.link[i] + p.spring[axle] * h + damp * (hv > 0 ? p.damperBump[axle] * (1 + p.bumpDeep * deep) : p.damperRebound[axle] * (1 + p.reboundDeep * deep)) * hv * (1 + p.damperLow / (1 + (hv / p.damperKnee) ** 2)) / (1 + Math.abs(hv) * .25);
      if (h > p.bumpStop) { F += (h - p.bumpStop) * p.bumpRate * (hv > 0 ? 1 : p.stopReturn) + Math.max(0, hv) * p.bumpDamp; if (hv > .5 && this.bang[i] <= 0) { this.emit('bang', hv / 3, lx > 0 ? 1 : -1, i); this.bang[i] = .25; } } else if (h < -p.droopStop) F += (h + p.droopStop) * p.droopRate; this.bang[i] -= DT; this.fs[i] = F;
    }
    if (sumLoad > 400) { const k = .04; this.muX += (sumX / sumLoad - this.muX) * k; this.muY += (sumY / sumLoad - this.muY) * k; if (frontLoad > 100) this.bestY += (sumBest / frontLoad - this.bestY) * k; }
    { const f = this.fs, a = (this.heave[1] - this.heave[0]) * p.bar[0], b = (this.heave[3] - this.heave[2]) * p.bar[1]; f[0] -= a; f[1] += a; f[2] -= b; f[3] += b; }
    for (let i = 0; i < 4; i++) { const S = this.fs[i]; Fz += S; Mx += (this.wy[i] - p.cgY) * S; My -= this.wx[i] * S; }
    // ---- aire
    { const k = p.drag * speed, X = -k * 1.9 * (vel[0] * rx0 + vel[1] * ry0 + vel[2] * rz0), Y = -k * vfwd, Z = -k * 2 * (vel[0] * ux + vel[1] * uy + vel[2] * uz), q = vfwd * vfwd; Fx += X; Fy += Y; Fz += Z + (p.liftFront + p.liftRear) * q; Mx += (p.airY - p.cgY) * Z - (p.airZ - p.cgZ) * Y + p.liftFront * q * (p.yFront - p.cgY) + p.liftRear * q * (p.yRear - p.cgY); My += (p.airZ - p.cgZ) * X; Mz -= 180 * rot[2] * Math.min(1, speed / 20); }
    // ---- muy tumbado hacia un lado: vuelve a caer sobre las ruedas, si no está ya sobre el techo
    if (uz < .82 && uz > -.35) { const k = sst(.82, .62, uz) * sst(-.35, -.10, uz); My -= k * ((rz0 < 0 ? 1 : -1) * RIGHT * p.bodyMass * G + 700 * rot[1]); }

    // ---- motores, diferenciales y frenos; las ruedas empujan a la carrocería cuando se aceleran o se paran (morro arriba o abajo en el aire)
    const v4 = this.spinV, before = v4[0] + v4[1] + v4[2] + v4[3]; D.step(c.throttle, c.clutch, vfwd, this.esc.cut, foot); Mx += p.wheelInertia * (v4[0] + v4[1] + v4[2] + v4[3] - before) / DT;
    this.lit = foot > .02 || D.hold > .5 || D.pull > (this.lit ? LAMP_OFF : LAMP_ON); this.lamp += ((this.lit ? 1 : 0) - this.lamp) * .12;

    // ---- aceleraciones de la carrocería
    const mass = p.bodyMass + 4 * p.cornerMass, aX = Fx / mass + gx, aY = Fy / mass + gy, aZ = Fz / p.bodyMass + gz, w0 = rot[0], w1 = rot[1], w2 = rot[2], I0 = p.Ipitch, I1 = p.Iroll, I2 = p.Iyaw, b0 = (Mx - (I2 - I1) * w1 * w2) / I0, b1 = (My - (I0 - I2) * w2 * w0) / I1, b2 = (Mz - (I1 - I0) * w0 * w1) / I2;
    vel[0] += (rx0 * aX + fx0 * aY + ux * aZ) * DT; vel[1] += (ry0 * aX + fy0 * aY + uy * aZ) * DT; vel[2] += (rz0 * aX + fz0 * aY + uz * aZ) * DT; rot[0] += b0 * DT; rot[1] += b1 * DT; rot[2] += b2 * DT;
    // ---- ruedas en sus muelles
    for (let i = 0; i < 4; i++) {
      const lx = this.wx[i], ly = this.wy[i] - p.cgY, lz = p.tyreR + this.heave[i] - p.cgZ, base = aZ + b0 * ly - b1 * lx + w2 * (w0 * lx + w1 * ly) - (w0 * w0 + w1 * w1) * lz, a = (this.fz[i] - this.fs[i]) / p.cornerMass + gz - base;
      let v = clamp(this.heaveV[i] + a * DT, -12, 12), h = this.heave[i] + v * DT; if (h > .115) { h = .115; v = Math.min(v, 0); } else if (h < -.115) { h = -.115; v = Math.max(v, 0); } this.heave[i] = h; this.heaveV[i] = v; this.spin[i] += v4[i] * DT;
    }

    // ---- carrocería contra muros, farolas y suelo
    this.hit = 0; this.hitSolid = this.scrapeSolid = -1; this.scrape = 0; this.jolt.fill(0); this.body.step(); this.sinceHit += DT; this.scrapeT -= DT;
    if (this.hit > .6) { if (this.sinceHit > .12) this.emitHit(this.hit / 9, this.hitSide, this.hitSolid); this.sinceHit = 0; } else if (this.scrape > .3 && this.scrapeT <= 0) { this.emit('scrape', this.scrape / 12, this.hitSide); if (this.scrapeSolid >= 0) this.events[this.events.length - 1].solid = this.scrapeSolid; this.scrapeT = .09; }

    // nadie puede seguir a un coche que gira más deprisa que esto
    for (let k = 0; k < 3; k++) { const w = rot[k]; if (w > 5) rot[k] = Math.min(5 + (w - 5) * .97, 9); else if (w < -5) rot[k] = Math.max(-5 + (w + 5) * .97, -9); }

    // ---- moverse
    pos[0] += vel[0] * DT; pos[1] += vel[1] * DT; pos[2] += vel[2] * DT;
    { const q = this.q, h = DT / 2, x = q[0], y = q[1], z = q[2], w = q[3], a = rot[0] * h, b = rot[1] * h, e = rot[2] * h, X = x + w * a + y * e - z * b, Y = y + w * b + z * a - x * e, Z = z + w * e + x * b - y * a, W = w - x * a - y * b - z * e, n = 1 / Math.sqrt(X * X + Y * Y + Z * Z + W * W); q[0] = X * n; q[1] = Y * n; q[2] = Z * n; q[3] = W * n; } this.matrix();
    g.project(pos[0], pos[1], this.s, this.sd); this.s = this.sd.s; this.d = this.sd.d;
    { const k = 1 - exp(-DT * 2 * Math.PI * 14), A = this.acc; A[0] += (clamp(aX, -60, 60) - A[0]) * k; A[1] += (clamp(aY, -60, 60) - A[1]) * k; A[2] += (clamp(aZ, -60, 60) - A[2]) * k; }

    // ---- ¿en el aire?
    if (sumLoad < 400) { this.air += DT; if (this.air > .06 && !this.lifted) { this.lifted = true; this.emit('liftOff', speed / 30); } this.fall = Math.min(this.fall, vel[2]); } else { if (this.lifted) this.emit('land', -this.fall / 3.5); this.air = 0; this.lifted = false; this.fall = vel[2]; }
  }

  /** Rellena el estado que comparten la imagen, el sonido y los marcadores. */
  write(o: CarState) {
    const p = this.p, R = this.R, D = this.drive, c = this.inp, cy = -p.cgY, cz = -p.cgZ; o.t = this.t; o.s = this.s; o.d = this.d; o.x = this.pos[0] + R[3] * cy + R[6] * cz; o.y = this.pos[1] + R[4] * cy + R[7] * cz; o.z = this.pos[2] + R[5] * cy + R[8] * cz; o.yaw = this.yaw; o.pitch = this.pitch; o.roll = this.roll; o.vx = this.vel[0]; o.vy = this.vel[1]; o.vz = this.vel[2];
    o.yawRate = -this.rot[2]; o.pitchRate = this.rot[0]; o.rollRate = this.rot[1]; o.speed = this.speed; o.ax = this.acc[1]; o.ay = this.acc[0]; o.az = this.acc[2]; o.steerWheel = this.rim.x; o.throttle = D.throttle; o.brake = c.brake; o.handbrake = c.handbrake; o.clutch = D.clutch; o.gear = D.gear; o.rpm = D.rpm; o.boost = 0; o.limiter = false; o.shifting = false; o.shifter = 0;
    o.power = D.power / 1000; o.soc = D.soc; o.range = D.range; o.regen = D.regen; o.driveF = clamp(D.share[0], -1, 1); o.driveR = clamp(D.share[1], -1, 1); o.motorF = p.motors[0] ? D.w[0] * RPM : 0; o.motorR = D.w[1] * RPM; o.tc = D.tc; o.esc = this.esc.work; o.abs = D.abs; o.brakeLight = this.lamp;
    for (let i = 0; i < 4; i++) { const w = o.wheels[i]; w.spin = this.spin[i]; w.spinVel = this.spinV[i]; w.steer = this.steer[i]; w.heave = this.heave[i]; w.x = this.cx[i]; w.y = this.cy[i]; w.z = this.cz[i]; w.contact = this.load[i] > 0; w.load = this.load[i]; w.slipLong = this.slipX[i]; w.slipLat = this.slipY[i]; w.water = this.water[i]; w.dirt = this.dirt[i]; w.soft = this.soft[i]; }
  }
}
