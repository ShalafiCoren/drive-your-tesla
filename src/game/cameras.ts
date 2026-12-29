/** Cameras. The main one is the camera of the film: on the roll cage behind the driver's right shoulder, with the same small tremble. */
import type { CameraMode, CarState, Settings } from '../types.ts';
import { centrePoint, type Solid, type StagePoint, type Track } from '../world/track.ts';
import { turn } from '../physics/state.ts';
import type { Jerk } from '../damage/model.ts';
import { carMatrix, clamp, lookAt, m4, mul, nudge, sst, vnoise, type M4 } from './mat.ts';

export interface View {
  mode: CameraMode;
  /** camera to world, column-major, X right, Y up, −Z forward */
  matrix: M4;
  /** horizontal field of view in degrees for a 16 : 9 picture, as in the settings and in the film; other shapes keep the height: tan(v / 2) = tan(fov / 2) · 9 / 16 */
  fov: number;
  /** camera in car space when it is fixed to the car, else null */
  inCar: M4 | null;
  /** car to world of this frame */
  car: M4;
  /** true for one frame after a jump of the camera or the car: throw away everything that remembers the last picture */
  cut: boolean;
  /** distance to the car, m */
  distance: number;
  /** name of the trackside camera */
  shot: string;
  /** metros hasta lo que se ve nitido, 0 = todo; y numero f de la lente */
  foco: number; f: number;
}

/** Where the player looks, rad: to the right, up. */
export interface Look { yaw: number; pitch: number; back: boolean; zoom: number }

/** hardpoints.py: CAM_HERO; the other one stands in front of the windscreen, 17 cm from the glass, over the rear edge of the bonnet */
const HERO = { p: [-.02, -.30, 1.13], t: [-.055, 1.6, 1.057] }, BONNET = { p: [0, .62, 1.32], t: [0, 4, .72] };
/** How far the head may turn in the cockpit, rad to the left and to the right: farther to the left the cabin has no walls. */
const SEEN = [-.61, 1.22] as const, AROUND = [-.8, .8] as const, ALL = [-Infinity, Infinity] as const;
/** How far the player may turn the view, rad to the left and to the right. From outside all the way round. */
export const reach = (mode: CameraMode): readonly [number, number] => mode === 'cockpit' ? SEEN : mode === 'bonnet' ? AROUND : ALL;
/** In the cockpit the picture ends 65 degrees below the horizon of the car: under the seats the cabin has no floor. The camera itself looks 2.2 degrees down: the street fills the picture, of the wheel only the upper arc; K looks down to the screen. */
const FLOOR = 65 * Math.PI / 180, DOWN = .0384;
/** How far down the player may look, rad. open = tangent of half the height of the picture: with a wide lens the lower edge of the picture reaches the floor sooner. */
export const lowest = (mode: CameraMode, open: number): number => mode === 'cockpit' ? Math.min(DOWN + Math.atan(open) - FLOOR, -.1) : mode === 'bonnet' ? -.9 : -1.35;
const base = (c: { p: number[]; t: number[] }) => lookAt(c.p[0], c.p[1], c.p[2], c.t[0], c.t[1], c.t[2], 0, m4());

/** One camera beside the road or on another vehicle, valid while the car is between from and to. */
export interface Shot { name: string; from: number; to: number; kind: 'stand' | 'ride' | 'track' | 'drone' | 'clamp' | 'cockpit' | 'chase' | 'line' | 'poster' | 'mundo'; /** cockpit: la camara de la pelicula o, con x, y, z y aim, otra postura dentro del coche. Todas las de dentro se llaman 'cabin': por el nombre saben la luz y el sonido que estan dentro */ /** mundo: un movimiento entre dos sitios fijos, en metros del mundo, en `dura` segundos */ de?: number[]; a?: number[]; mira?: number[]; mira2?: number[]; dura?: number; /** punto que se enfoca (si no, el coche) y numero f */ foco?: number[]; f?: number; s?: number; d?: number; h?: number; d2?: number; h2?: number; lead?: number; lead2?: number; x?: number; y?: number; z?: number; fov: number; fov2?: number; near?: number; lag?: number; aim?: [number, number, number] }
/** Los cortes de la repeticion a lo largo de la vuelta. s y d = lugar del tripode; from y to = metros de la vuelta, los negativos son los del final de la recta. */
export const SHOTS: Shot[] = [
  { name: 'salida', kind: 'stand', from: -70, to: 74, s: 12.5, d: 6.6, h: .62, fov: 24, fov2: 54, near: 9 },
  { name: 'detras', kind: 'ride', from: 74, to: 176, lead: -7.6, x: -.5, z: .82, fov: 46 },
  { name: 'avenida', kind: 'stand', from: 176, to: 300, s: 237.5, d: 5.8, h: 1.35, fov: 20, fov2: 44, near: 12 },
  { name: 'costado', kind: 'track', from: 300, to: 404, lead: 1.8, lead2: -1.2, d: -6.6, /** por encima de bancos y papeleras */ h: 1.56, fov: 48, aim: [-.4, .4, .66] },
  { name: 'teatro', kind: 'stand', from: 404, to: 510, s: 464, d: -6.2, h: 1.2, fov: 24, fov2: 50, near: 10 },
  { name: 'rueda', kind: 'clamp', from: 510, to: 590, x: 1.75, y: -.25, z: .52, fov: 62, aim: [.9, 1.5, .34] },
  { name: 'seda', kind: 'stand', from: 590, to: 690, s: 649, d: -5.8, h: 1.4, fov: 26, fov2: 48, near: 10 },
  { name: 'dron', kind: 'drone', from: 690, to: 880, lead: -12.5, lead2: -34, h: 6, h2: 15, fov: 56 },
  { name: 'glorieta', kind: 'stand', from: 880, to: 1006, s: 946, d: -9.5, h: 1.7, fov: 30, fov2: 46, near: 9 },
  { name: 'delante', kind: 'ride', from: 1006, to: 1096, lead: 12.6, lead2: 9, x: 1.4, y: -1.6, z: .46, fov: 30, aim: [0, 1.6, .74] },
  { name: 'puerto', kind: 'stand', from: 1096, to: 1203, s: 1178, d: 5.8, h: 1.42, fov: 22, fov2: 46, near: 12 },
  { name: 'mar', kind: 'track', from: 1203, to: 1266, lead: 2.6, lead2: -1.2, /** las farolas van por 5,30: la camara, por dentro. Se corta antes de que el coche se abra hacia ella */ d: 5.02, h: .7, fov: 51, aim: [.3, .2, .62] },
  { name: 'flanco', kind: 'clamp', from: 1266, to: 1350, x: -1.95, y: -3.5, z: .66, fov: 56, f: 8, aim: [-.62, 1.2, .62] },
  { name: 'dron', kind: 'drone', from: 1350, to: 1540, lead: -10, lead2: -46, h: 4, h2: 20, fov: 58 },
  { name: 'levante', kind: 'stand', from: 1540, to: 1690, s: 1662, d: -6.0, h: 1.3, fov: 22, fov2: 48, near: 11 },
  { name: 'cabin', kind: 'cockpit', from: 1690, to: 1770, x: .42, y: .05, z: 1.02, fov: 102.5, aim: [-.42, -.22, .80] },
  { name: 'cola', kind: 'ride', from: 1770, to: 1850, lead: -8.2, lead2: -7.3, x: .6, y: 2, z: .5, fov: 42, aim: [.1, -1.5, .7] },
  { name: 'corta', kind: 'stand', from: 1850, to: 1943, s: 1888, d: -5.8, h: 1.5, fov: 28, fov2: 48, near: 9 },
  { name: 'frente', kind: 'ride', from: 1943, to: 1985, lead: 10.5, lead2: 8.2, x: -1.5, y: -1.4, z: .5, fov: 34, aim: [0, 1.5, .74] },
  { name: 'cabin', kind: 'cockpit', from: 1985, to: 2070, x: .035, y: -1.0, z: 1.14, fov: 71, aim: [-.10, 1.2, .985] },
  { name: 'mercado', kind: 'stand', from: 2070, to: 2200, s: 2122.5, d: 5.8, h: 1.2, fov: 22, fov2: 46, near: 12 },
  { name: 'vuelta', kind: 'stand', from: 2200, to: 2317, s: 2257, d: -6.2, h: 1.4, fov: 26, fov2: 48, near: 10 },
];
/** El coche se para delante de esta. */
export const STOP: Shot = { name: 'final', kind: 'chase', from: 0, to: 0, fov: 54 };
export const stopFor = (_v: number): Shot => STOP;
/** Metros dentro de la vuelta, 0 .. L; los tramos que empiezan en negativo cuentan desde el final. */
export const inLap = (s: number, L: number, from = 0) => { const q = s - L * Math.floor(s / L); return from < 0 && q > L + from - 1 ? q - L : q; };
export const shotFor = (list: Shot[], s: number, L: number): Shot | null => list.find(q => { const m = inLap(s, L, q.from); return m >= q.from && m < q.to; }) ?? null;
/** Camaras que valen en cualquier sitio, y la mirada lenta al coche en la linea de salida: x, y, z en el coche, moviendose d2, lead2, h2 en dos segundos. */
/** Los dos planos de la mascota antes de la salida (de frente y por encima de su hombro, con el coche esperando al fondo) y los que abren y cierran la repeticion: desde la calzada, la mascota baja la bandera y el coche arranca hacia la camara; y agita la de cuadros mientras el coche cruza la meta. */
export function presenta(P: { x: number; y: number; z: number; mira: number }, coche: { x: number; y: number; z: number }): Shot[] {
  const m = P.mira * Math.PI / 180, f = [Math.sin(m), Math.cos(m)], r = [Math.cos(m), -Math.sin(m)], en = (a: number, b: number, z: number) => [P.x + f[0] * a + r[0] * b, P.y + f[1] * a + r[1] * b, P.z + z], dx = coche.x - P.x, dy = coche.y - P.y, l = Math.hypot(dx, dy), u = [dx / l, dy / l], tras = (a: number, b: number, z: number) => [P.x - u[0] * a + u[1] * b, P.y - u[1] * a - u[0] * b, P.z + z];
  // la mascota mide 2,3 metros y arrastra metro y medio de cola: primero entera y luego hasta la ventanilla, con la cara del que va dentro; despues, por detras de la cola
  return [{ name: 'azafata', kind: 'mundo', from: 0, to: 0, de: en(5.4, -1.25, 1.08), a: en(2.65, .20, 1.26), mira: en(0, -.12, 1.30), mira2: en(.2, 0, 1.70), dura: PRESENTA / 2, fov: 52, fov2: 46, foco: en(.35, 0, 1.55), f: 2.8 },
    { name: 'hombro', kind: 'mundo', from: 0, to: 0, de: tras(4.3, -1.2, 1.15), a: tras(3.8, -.95, 1.25), mira: [coche.x, coche.y, coche.z + 1.25], dura: PRESENTA / 2, fov: 56, fov2: 54, foco: en(-.3, 0, 1), f: 4 },
    { name: 'bandera', kind: 'mundo', from: 0, to: 0, de: [P.x + 5.6, P.y + 10.5, P.z + .85], a: [P.x + 4.6, P.y + 7.6, P.z + .95], mira: [P.x + 3.3, P.y - 4.3, P.z + 1.05], mira2: [P.x + 1.1, P.y - 7, P.z + 1.1], dura: 3.8, fov: 56, fov2: 57, foco: [P.x, P.y, P.z + 1.4], f: 5.6 },
    { name: 'meta', kind: 'mundo', from: 0, to: 0, de: [P.x + 3.4, P.y + 6.9, P.z + .75], a: [P.x + 9, P.y + 19, P.z + 1.15], mira: [P.x + .8, P.y - 7.9, P.z + 1.2], mira2: [P.x + 7.7, P.y - .6, P.z + 1.1], dura: 2.6, fov: 58, fov2: 48, foco: [P.x, P.y, P.z + 1.4], f: 5.6 }];
}
/** Lo que duran los dos planos, s. */
export const PRESENTA = 4.4;
export const CHASE: Shot = { name: 'chase', kind: 'chase', from: 0, to: 0, fov: 60 }, CABIN: Shot = { name: 'cabin', kind: 'cockpit', from: 0, to: 0, fov: 66 }, LINE: Shot = { name: 'line', kind: 'line', from: 0, to: 0, x: 3.1, y: 5.2, z: .62, d2: -.7, h2: .16, lead2: -1.1, fov: 44, aim: [-.1, .3, .66] };

/** Place of the camera of a shot while the car is at s, d. Shots that are fixed to the car are not meant. The director of the replay uses it to look ahead. */
export function shotPlace(T: Track, q: Shot, s: number, d: number, o: { x: number; y: number; z: number }) {
  const u = clamp((inLap(s, T.length, q.from) - q.from) / Math.max(q.to - q.from, 1), 0, 1), e = sst(0, 1, u), mix = (p: number, r: number | undefined, t: number) => r === undefined ? p : p + (r - p) * t;
  if (q.kind === 'stand') { T.toWorld(q.s!, q.d!, o); o.z += q.h!; }
  else if (q.kind === 'drone') { const at = s + mix(q.lead!, q.lead2, e); T.toWorld(at, .3 + 1.7 * e, o); o.z = T.profile(at) + mix(q.h!, q.h2, e); }
  else if (q.kind === 'track') { const at = s + mix(q.lead!, q.lead2, u); T.toWorld(at, q.d!, o); o.z = T.profile(at) + q.h!; }
  else { const at = s + mix(q.lead!, q.lead2, u); T.toWorld(at, d * .8 + (q.x ?? 0) * (1 - 1.6 * u), o); o.z = T.profile(at) + q.z!; }
}

/** Follows x like something with weight. */
class Follow { x = 0; v = 0; set(x: number) { this.x = x; this.v = 0; } step(goal: number, hz: number, damp: number, dt: number) { const w = 2 * Math.PI * hz, n = Math.max(1, Math.ceil(dt * hz * 12)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (goal - this.x) - 2 * damp * w * this.v) * h; this.x += this.v * h; } return this.x; } }

export class Cameras {
  readonly view: View = { mode: 'cockpit', matrix: m4(), fov: 66, inCar: m4(), car: m4(), cut: true, distance: 1, shot: '', foco: 0, f: 2.8 };
  private track: Track; private hero = base(HERO); private bonnet = base(BONNET); private inCar = m4(); private last = ''; private P = centrePoint(); private sd: StagePoint = { s: 0, d: 0 }; private near: Solid[] = []; private hintS = 0; private w = { x: 0, y: 0, z: 0 };
  // slow movements
  private lookYaw = new Follow(); private lookPitch = new Follow(); private leanX = new Follow(); private leanY = new Follow(); private leanZ = new Follow(); private dir = new Follow(); private cz = new Follow(); private dist = new Follow(); private aimA = new Follow(); private aimE = new Follow(); private zoom = 1; private az = 0; private time = 0; private hold = 0; private shotTime = 0; private free = { x: 0, y: 0, z: 0, on: false }; private shock = 0;

  /** camera for 'trackside' that somebody else has chosen (replay, start line), else the one of the place on the stage */
  shot: Shot | null = null;
  /** tangent of half the height of the last picture, set by whoever draws it: the shape of the window has a say in it */
  open = .365;
  /** where the car stands in the pictures from outside: −1 left edge … 0 middle … +1 right edge. Menus leave room on one side only. */
  side = 0;
  /** no pictures out of the car (menu: the cockpit is kept for the drive) */
  outside = false;
  /** the second, farther place behind the car */
  far = false;
  /** what has shaken the car, and the time of this picture on the same clock */
  jerks: readonly Jerk[] = []; now = 0;
  /** where a hit throws a camera at this moment, 1 = as far as it goes: to the right, ahead and up in the car */
  private thrown = [0, 0, 0];
  private sideNow = 0;

  constructor(track: Track) { this.track = track; }

  /** Next picture starts from scratch (new run, reset, replay). */
  jump() { this.last = ''; }

  /** A hit stops the car, and the camera on it goes on: one hard movement, then its mount pulls it back and it swings once or twice, all within .4 s. The more speed the car has lost the farther. Only a matter of the time, so the replay shows the same at every speed. */
  private hit() {
    const o = this.thrown; o[0] = o[1] = o[2] = 0; for (let i = this.jerks.length - 1; i >= 0; i--) { const q = this.jerks[i], a = this.now - q.t; if (a <= 0) continue; if (a > .5) break; const v = Math.hypot(q.x, q.y, q.z), k = 1.6 * (1 - Math.exp(-(v - 1) / 8)) * Math.exp(-10 * a) * Math.sin(28 * a) / v; o[0] -= q.x * k; o[1] -= q.y * k; o[2] -= q.z * k; }
  }

  /** One frame. mode 'trackside' chooses the shots by itself, or takes `shot`. rate = speed of the pictures in the replay: 1, slow motion, winding. */
  update(c: CarState, mode: CameraMode, st: Settings, look: Look, dt: number, still = false, rate = 1) {
    // whoever looks back out of the car sees it from in front: the cabin has no picture behind the seats
    if (look.back && (mode === 'cockpit' || mode === 'bonnet')) mode = 'chase';
    const V = this.view, k = st.cameraShake; this.time += dt; V.mode = mode; V.cut = false; carMatrix(c.x, c.y, c.z, c.yaw, c.pitch, c.roll, V.car); this.zoom += (look.zoom - this.zoom) * (1 - Math.exp(-dt * 8)); let shot: Shot | null = null;
    if (mode === 'trackside') { shot = this.shot ?? shotFor(SHOTS, c.s, this.track.length) ?? CHASE; if (shot.kind === 'cockpit' && this.outside) shot = CHASE; if ((shot.kind === 'cockpit' && !shot.aim) || shot.kind === 'chase') mode = shot.kind; }
    const name = shot ? shot.kind + shot.name + shot.from + '/' + (shot.s ?? 0) : mode, fresh = name !== this.last; if (fresh) { this.last = name; V.cut = true; this.shotTime = 0; } this.hit(); this.shotTime += dt; V.shot = shot?.name ?? ''; V.inCar = null;
    if (mode === 'cockpit' || mode === 'bonnet') this.onCar(c, mode, st, look, dt, fresh, k); else if (mode === 'chase' || mode === 'ras') this.chase(c, st, look, dt, fresh, k, mode === 'ras'); else if (mode === 'free') this.orbit(c, st, look, dt, fresh); else if (shot) this.trackside(c, shot, dt * Math.abs(rate), fresh, k, still, Math.sign(rate));
    if (fresh) this.sideNow = this.side; this.sideNow += (this.side - this.sideNow) * (1 - Math.exp(-dt * 3)); if (Math.abs(this.sideNow) > .002 && !V.inCar) nudge(V.matrix, 0, 0, 0, 0, Math.atan(this.sideNow * Math.tan(V.fov * Math.PI / 360)), 0);
    V.distance = Math.hypot(V.matrix[12] - c.x, V.matrix[13] - c.y, V.matrix[14] - c.z);
    // la lente: enfoca el lado del coche que mira a la camara, o el punto que diga la toma. Desde un dron o conduciendo se ve todo
    const F = shot?.foco, lejos = V.distance; V.f = shot?.f ?? 2.8; V.foco = F ? Math.hypot(V.matrix[12] - F[0], V.matrix[13] - F[1], V.matrix[14] - F[2]) : mode === 'free' ? Math.max(1, lejos - 1.5) : !shot || mode === 'chase' || mode === 'cockpit' || shot.kind === 'cockpit' || shot.kind === 'drone' ? 0 : shot.kind === 'clamp' ? 1.3 : Math.max(1, lejos - 1.5);
  }

  /** Cockpit and bonnet: fixed to the body, so the horizon shows its roll and pitch. The head there has weight: braking throws it forward and down, a bend to the outside while the eyes stay a little more upright than the car, and in a slide it looks where the car goes, not where the nose points. */
  private onCar(c: CarState, mode: CameraMode, st: Settings, look: Look, dt: number, fresh: boolean, k: number) {
    const V = this.view, o = this.inCar, t = c.t, az = c.az, hit = Math.min(Math.abs(az), 14) / 14, n = (f: number, s: number) => vnoise(t * f, s * 3.1, s);
    // the head turns a little into the corner; with the tail out it looks to where the car really goes. Only to the right, up to 13 degrees: to the left the camera looks already, and the helmet of the driver would hide the road
    const head = mode === 'cockpit' ? 1 : .45, sp = Math.hypot(c.vx, c.vy), slide = sp > 2 && c.speed > 0 ? turn(c.yaw, Math.atan2(c.vx, c.vy)) : 0, out = sst(.05, .17, Math.abs(slide)), there = slide > 0 ? Math.min(slide * .72, .23) : mode === 'cockpit' ? 0 : Math.max(slide * .72, -.23), into = (clamp(c.yawRate * .11 + c.steerWheel * .00055, -.10, .10) * (1 - out) + there * out * (mode === 'cockpit' ? 1 : .7)) * sst(2, 9, Math.abs(c.speed)), round = look.yaw + into * k, wantY = mode === 'cockpit' ? clamp(round, SEEN[0], SEEN[1]) : round, wantP = Math.max(look.pitch, lowest(mode, this.open)); if (fresh) { this.lookYaw.set(wantY); this.lookPitch.set(wantP); this.leanX.set(0); this.leanY.set(0); this.leanZ.set(0); }
    const yaw = this.lookYaw.step(wantY, Math.abs(this.lookYaw.x) > 1.2 ? 3 : 1.3, .95, dt), pitch = this.lookPitch.step(wantP, 2.4, .9, dt); const tip = this.leanX.step(clamp(-c.ay, -11, 11) * .0026 * head, 1.4, .75, dt), lx = tip < 0 && mode === 'cockpit' ? tip * .5 : tip, ly = this.leanY.step(clamp(-c.ax, -11, 11) * .0036 * head, 1.6, .75, dt), lz = this.leanZ.step(clamp(-az, -16, 16) * .0006, 3.2, .5, dt);
    o.set(mode === 'cockpit' ? this.hero : this.bonnet);
    // turning the head: about the neck behind the lens, not about the lens
    if (yaw || pitch) { const s = Math.sin(yaw), q = Math.cos(yaw), p0 = o[12], p1 = o[13]; for (let i = 0; i < 12; i += 4) { const x = o[i], y = o[i + 1]; o[i] = x * q + y * s; o[i + 1] = -x * s + y * q; } o[12] = p0 + .10 * s; o[13] = p1 - .10 * (1 - q); nudge(o, 0, 0, 0, pitch, 0, 0); }
    const [hx, hy, hz] = this.thrown; o[12] += (lx + .045 * hx) * k; o[13] += (ly + .06 * hy) * k; o[14] += (lz + .035 * hz) * k;
    // shot.py: cam_hero – the mount gives way a little and trembles, more on bumps
    const a = .0008 + .0011 * hit, r = (.0012 + .0046 * hit) * k, g = 600 * a * k; nudge(o, .0016 * n(7, 1) * g, .0022 * n(9, 2) * g - .0009 * clamp(az, -12, 12) / 12 * k, 0, r * n(11, 3) - (.075 * hy - .03 * hz + ly * .45) * k, r * .8 * n(10, 4) + .025 * hx * k, r * .8 * n(8, 5) + (.06 * hx + tip) * k);
    mul(V.car, o, V.matrix); V.inCar = o; V.fov = (mode === 'cockpit' ? st.fov * .94 : st.fov + 4) * this.zoom;
  }

  /** Behind the car, near or `far`. The place is always worked out from the car and from the line of the road, never kept in the world: so the car cannot tremble in the picture, whatever the frame rate.
   *  Direction: the way of travel a moment ago, not the nose: in a slide one sees the side of the car, in a spin the car turns in the picture and not the world; the view turns into the next corner. Height: the road carries the camera, not the body of the car: the horizon stays calm over bumps, and a car that jumps rises in the picture.
   *  Distance: the camera has weight, it comes closer when the car brakes and falls back when it pulls away. */
  private chase(c: CarState, st: Settings, look: Look, dt: number, fresh: boolean, k: number, ras = false) {
    const V = this.view, T = this.track, P = this.P, sp = Math.hypot(c.vx, c.vy), moves = sp > 2 && c.speed > 0, slip = moves || (sp > 2 && c.gear > 0) ? turn(c.yaw, Math.atan2(c.vx, c.vy)) : 0, back = 3 * sst(1.2, 1.9, Math.abs(slip)), want = c.yaw + slip * .94 * sst(2 + back, 9 + back, sp), off = 0;
    // the profile of the road without its small bumps
    const road = (s: number) => (T.profile(s - 2.5) + 2 * T.profile(s) + T.profile(s + 2.5)) / 4, over = clamp(c.z - road(c.s), -2.5, 2.5);
    if (fresh) { this.dir.set(want); this.dist.set(0); this.cz.set(over); this.farther.set(this.far ? 1 : 0); this.into.set(0); this.rise.set(0); this.pushX = this.pushY = 0; } if (look.back !== this.wasBack) { this.wasBack = look.back; V.cut = true; }
    const far = this.farther.step(this.far ? 1 : 0, .9, 1, dt), turned = look.back || Math.abs(look.yaw) > .01 ? 1 - sst(.15, .8, look.back ? 9 : Math.abs(look.yaw)) : 1, dir = this.dir.step(this.dir.x + turn(this.dir.x, want), 1.2, .92, dt), a = dir + look.yaw + (look.back ? Math.PI : 0), lift = this.cz.step(over, 1.9, .8, dt) * .7;
    const r = (ras ? 5.1 : 7.0) + 3.7 * far + .02 * sp + this.dist.step(.085 * clamp(c.ax, -9, 7), 1.0, .8, dt), high = ras ? -.42 : 1.04 + 1.05 * far, e0 = Math.asin(high / 7.0 / (1 + .5 * far)), e = clamp(e0 - look.pitch, ras ? -.09 : .02, 1.35), over0 = .86;
    this.clear(c, c.x - Math.sin(a) * r * Math.cos(e), c.y - Math.cos(a) * r * Math.cos(e), dt, fresh, look.back ? 0 : sst(.12, .6, Math.abs(look.yaw))); const px = this.w.x, py = this.w.y, s = this.sd.s, under = road(s), flat = Math.max(Math.hypot(c.x - px, c.y - py), 1);
    // over the ground, over the bushes beside the road, and over a bank that would hide the car
    let need = 0; for (let i = 0; i < 3; i++) { const t = i / 3, q = T.project(px + (c.x - px) * t, py + (c.y - py) * t, s, this.sd), h = T.height(q.s, q.d) + (i ? .10 : ras ? .24 : .75), z = under + over0 + lift + r * Math.sin(e); need = Math.max(need, (h - (z + (c.z + .9 - z) * t)) / (1 - t)); }
    const up = T.libre ? this.lifted : 0, pz = under + over0 + lift + up + r * Math.sin(e) + this.rise.step(Math.max(need, .75 * off), 1.6, 1, dt); if (fresh) this.rise.set(Math.max(need, .75 * off));
    // aim: the car a little below the middle; half of a jump is followed; the bend ahead pulls the view
    const slope = (road(c.s + 7) - under) / (7 + flat) * (look.back ? -1 : 1), usual = -e + slope, seen = Math.atan2(c.z + over0 - pz, flat), nearby = T.libre ? sst(.05, .5, 1 - this.close) : 0, E0 = -e + .066 * Math.cos(e) * turned + .8 * slope + .5 * clamp(seen - usual, -.5, .5), E = E0 + (seen + .04 - E0) * nearby;
    const ax = c.x + Math.sin(c.yaw) * .9 * turned, ay = c.y + Math.cos(c.yaw) * .9 * turned, A = up > 2.6 ? a : Math.atan2(ax - px, ay - py); T.sample(c.s + 9 + .62 * sp, P); const with_ = !moves ? 0 : T.libre ? 1 : sst(.3, .8, Math.cos(turn(P.heading, Math.atan2(c.vx, c.vy)))), bend = T.libre ? c.yawRate * .8 : turn(A, Math.atan2(P.x - px, P.y - py)), into = this.into.step(clamp(bend * .36, -.17, .17) * (1 - off) * with_, .95, 1, dt) * turned;
    const q = (f: number, n: number) => vnoise(this.time * f, n * 3.1, n) * k * (.0012 + .0028 * Math.min(Math.abs(c.az), 14) / 14) * sst(3, 25, sp), yaw = A + into; lookAt(px, py, pz, px + Math.sin(yaw) * Math.cos(E), py + Math.cos(yaw) * Math.cos(E), pz + Math.sin(E), clamp(-c.yawRate * .020, -.032, .032) * k * turned, V.matrix);
    const [hx, hy, hz] = this.thrown, wx = hx * Math.cos(c.yaw) + hy * Math.sin(c.yaw), wy = hy * Math.cos(c.yaw) - hx * Math.sin(c.yaw), on = (wx * Math.sin(yaw) + wy * Math.cos(yaw)) * k, side = (wx * Math.cos(yaw) - wy * Math.sin(yaw)) * k;      // what goes on after a hit, seen by this camera
    nudge(V.matrix, .3 * side, .12 * hz * k, -.6 * on, q(7, 41) - .032 * on + .012 * hz * k, q(6, 42) + .014 * side, .03 * side); V.fov = (st.fov - 7 - 2 * far + (ras ? 9 : 0) + 6.5 * sst(10, 40, sp)) * this.zoom;
  }
  /** en el barrio: parte de su distancia a la que esta la camara cuando una casa no la deja alejarse mas, y lo que sube por eso, m */ private close = 1; private lifted = 0;
  private farther = new Follow(); private into = new Follow(); private rise = new Follow(); private pushX = 0; private pushY = 0; private wasBack = false;

  /** Free camera around the car (photo mode): look.yaw / pitch turn it, zoom changes the distance. */
  private orbit(c: CarState, st: Settings, look: Look, dt: number, fresh: boolean) {
    if (fresh) { this.dir.set(c.yaw + 2.45); this.turned = 0; } const held = look.yaw !== this.wasYaw || look.pitch !== this.wasPitch; this.wasYaw = look.yaw; this.wasPitch = look.pitch; this.rest = held ? 0 : this.rest + dt; if (this.spin) this.turned += dt * .19 * sst(1.2, 3, this.rest + (fresh ? 9 : 0)); const T = this.track, t = this.turned, a = this.dir.x + look.yaw + t, e = clamp(.125 + .085 * Math.sin(t * .83) - look.pitch, -.05, 1.35), r = (this.outside ? 8.0 + .8 * Math.sin(t * .61 + 1) : 5.9 + .5 * Math.sin(t * .61 + 1)) * this.zoom, h = c.z + .72; this.clear(c, c.x - Math.sin(a) * r * Math.cos(e), c.y - Math.cos(a) * r * Math.cos(e), dt, fresh); const z = Math.max(h + r * Math.sin(e), T.height(this.sd.s, this.sd.d) + .35) + (T.libre ? this.lifted : 0); lookAt(this.w.x, this.w.y, z, c.x, c.y, h, 0, this.view.matrix); this.view.fov = st.fov - 18;
  }
  /** la camara libre da vueltas despacio alrededor del coche */ spin = true; private turned = 0; private rest = 9; private wasYaw = 0; private wasPitch = 0;

  /** Moves a camera place out of the trunks; as long as the car is on the road it keeps to the strip where nothing grows. The push comes quickly and goes slowly, so that a row of trees does not shake the picture. Result in w.x, w.y and sd. */
  private clear(c: CarState, x: number, y: number, dt: number, fresh: boolean, free = 0) {
    const w = this.w, T = this.track, x0 = x, y0 = y; let gx = 0, gy = 0; if (free > 0) { const k = this.arm(c, x, y); gx = c.x + (x - c.x) * k; gy = c.y + (y - c.y) * k; }
    T.project(x, y, c.s, this.sd); const d = this.sd.d, P = T.sample(this.sd.s, this.Q), edge = d > 0 ? P.edgeR : P.edgeL, m = edge - .35 + 1.4 * Math.max(0, Math.abs(c.d) - edge + 1); if (Math.abs(d) > m) {
      // not nearer to the car for that: along the road instead, at the same distance
      const r = Math.hypot(x - c.x, y - c.y), e = Math.sign(d) * m, along = Math.sqrt(Math.max(r * r - (e - c.d) ** 2, 0)), way = this.sd.s - c.s; T.toWorld(c.s + (way > .5 ? along : -along), e, w); x = w.x; y = w.y;
    }
    const z = c.z + .9; T.solidsNear(x, y, .6, this.near); for (const q of this.near) { if (q.kind !== 'fixed' || q.top < z) continue; const dx = x - q.x, dy = y - q.y, l = Math.hypot(dx, dy) || 1, u = q.r + .6 - l; if (u > 0) { x += dx / l * u; y += dy / l * u; } }
    if (free > 0) { x += (gx - x) * free; y += (gy - y) * free; }
    // en el barrio, nunca detras de una pared: se acerca al coche, medio metro por delante de ella, y si no cabe detras, sube. Mira tambien a los lados, para empezar a acercarse antes de que la esquina la tape
    if (T.libre) {
      const F = T.libre, dx = x - c.x, dy = y - c.y, l = Math.hypot(dx, dy) || 1, e = .5 / l, way = (g: number) => { const sn = Math.sin(g), cs = Math.cos(g), X = dx * cs + dy * sn, Y = dy * cs - dx * sn; return clamp(F.hueco(c.x, c.y, c.x + X * (1 + e), c.y + Y * (1 + e), c.z + 1.7) * (1 + e) - e, .02, 1); };
      const hard = way(0), soft = Math.min(hard, way(-.12), way(.12), way(-.26), way(.26)); this.close = fresh ? hard : Math.min(hard, this.close + clamp(soft - this.close, -dt / .5, dt / 1.1)); x = c.x + dx * this.close; y = c.y + dy * this.close; this.pushX = x - x0; this.pushY = y - y0; w.x = x; w.y = y;
      const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), ex = x - c.x, ey = y - c.y, near = Math.hypot((ex * cs - ey * sn) / 2.6, (ex * sn + ey * cs) / 4.1), up = 4.4 * Math.max(0, 1 - near); this.lifted = fresh ? up : this.lifted + (up - this.lifted) * (1 - Math.exp(-dt / (up > this.lifted ? .08 : .35))); T.project(x, y, c.s, this.sd); return;
    }
    const px = x - x0, py = y - y0, more = Math.hypot(px, py) > Math.hypot(this.pushX, this.pushY), f = fresh ? 1 : 1 - Math.exp(-dt / (more ? .07 : .3)); this.pushX += (px - this.pushX) * f; this.pushY += (py - this.pushY) * f; w.x = x0 + this.pushX; w.y = y0 + this.pushY;
    // never into the car, not even for a moment: an oval 1.2 m outside of its body
    const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), ex = w.x - c.x, ey = w.y - c.y, side = (ex * cs - ey * sn) / 2.9, ahead = (ex * sn + ey * cs) / 4.1, near = Math.hypot(side, ahead); if (near < 1) { const g = near > .05 ? 1 / near : 0; w.x = g ? c.x + ex * g : c.x - sn * 4.1; w.y = g ? c.y + ey * g : c.y - cs * 4.1; }
    for (const q of T.solidsNear(w.x, w.y, .25, this.near)) { if (q.kind !== 'fixed' || q.top < z) continue; const dx = w.x - q.x, dy = w.y - q.y, l = Math.hypot(dx, dy) || 1, u = (q.r + .25) / l; w.x = q.x + dx * u; w.y = q.y + dy * u; } T.project(w.x, w.y, c.s, this.sd);
  }

  /** The free look: how much of the way from the car to the place x, y is open, 0 … 1. The camera comes closer in front of a trunk instead of going around it, and softly, because it feels the trunk 90 cm beside its way. */
  private arm(c: CarState, x: number, y: number): number {
    const T = this.track, dx = x - c.x, dy = y - c.y, l = Math.hypot(dx, dy) || 1, z = c.z + .9; let k = 1;
    for (const q of T.solidsNear(c.x + dx / 2, c.y + dy / 2, l / 2 + 1.4, this.near)) { if (q.kind !== 'fixed' || q.top < z) continue; const ex = q.x - c.x, ey = q.y - c.y, t = (ex * dx + ey * dy) / l, side = Math.abs(ex * dy - ey * dx) / l, wide = q.r + .45; if (t < 2 || side > wide + .9) continue; const hit = Math.min((t - wide) / l, 1); k = Math.min(k, hit + (1 - hit) * sst(wide, wide + .9, side)); }
    return clamp(k, 2.6 / l, 1);
  }

  private trackside(c: CarState, q: Shot, dt: number, fresh: boolean, k: number, still: boolean, way: number) {
    const V = this.view, C = V.car, u = clamp((inLap(c.s, this.track.length, q.from) - q.from) / Math.max(q.to - q.from, 1), 0, 1), e = sst(0, 1, u), on = (x: number, y: number, z: number) => { const w = this.w; w.x = C[0] * x + C[4] * y + C[8] * z + C[12]; w.y = C[1] * x + C[5] * y + C[9] * z + C[13]; w.z = C[2] * x + C[6] * y + C[10] * z + C[14]; }, n = (f: number, s: number) => vnoise(this.time * f, s * 3.7, 60 + s), T = this.track, mixN = (a: number, b: number | undefined, t: number) => b === undefined ? a : a + (b - a) * t;
    if (q.kind === 'cockpit') {
      // otra postura dentro del coche: atornillada a el, tiembla en los baches y cede en los golpes como la de la pelicula (onCar)
      const o = this.inCar, m = (f: number, s: number) => vnoise(c.t * f, s * 3.1, s), b = Math.min(Math.abs(c.az), 14) / 14, g = 600 * (.0008 + .0011 * b) * k, r = (.0012 + .0046 * b) * k, [hx, hy, hz] = this.thrown; lookAt(q.x!, q.y!, q.z!, q.aim![0], q.aim![1], q.aim![2], 0, o);
      o[12] += .045 * hx * k; o[13] += .06 * hy * k; o[14] += .035 * hz * k; nudge(o, .0016 * m(7, 1) * g, .0022 * m(9, 2) * g - .0009 * clamp(c.az, -12, 12) / 12 * k, 0, r * m(11, 3), r * .8 * m(10, 4), r * .8 * m(8, 5)); mul(C, o, V.matrix); V.inCar = o; V.fov = q.fov; return;
    }
    if (q.kind === 'clamp') { const o = this.inCar; lookAt(q.x!, q.y!, q.z!, q.aim![0], q.aim![1], q.aim![2], 0, o); const h = 1 + 1.6 * Math.min(Math.abs(c.az), 16) / 16; nudge(o, .0012 * n(9, 1) * h, .0010 * n(8, 2) * h, .0022 * n(11, 3) * h, .0030 * n(12, 4) * h, .0022 * n(10, 6) * h + .025 * this.thrown[0] * k, .0030 * n(9, 7) * h - .05 * this.thrown[1] * k); mul(C, o, V.matrix); V.inCar = o; V.fov = q.fov; return; }
    if (q.kind === 'poster') {
      // to and fro on an arc around the car, never the same way twice, so slowly that one hardly sees it move
      const t = this.shotTime, a = Math.atan2(q.x!, q.y!) + .10 * Math.sin(t * .097), r = Math.hypot(q.x!, q.y!) + .55 * Math.sin(t * .071 + 1.3), h = q.z! + .14 * Math.sin(t * .083 + .6); on(Math.sin(a) * r, Math.cos(a) * r, h); const { x, y } = this.w; T.project(x, y, c.s, this.sd); const z = Math.max(this.w.z, T.height(this.sd.s, this.sd.d) + .35);
      on(q.aim![0], q.aim![1], q.aim![2]); lookAt(x, y, z, this.w.x, this.w.y, this.w.z, 0, V.matrix); nudge(V.matrix, 0, 0, 0, .0010 * n(.31, 1), .0010 * n(.27, 4), 0); V.fov = q.fov; return;
    }
    if (q.kind === 'mundo') {
      const u = clamp(this.shotTime / q.dura!, 0, 1), e = u * .6 + .4 * sst(0, 1, u), m = (a: number[], b: number[], i: number) => a[i] + (b[i] - a[i]) * e, A = q.de!, B = q.a!, M = q.mira!, N = q.mira2 ?? M;
      lookAt(m(A, B, 0), m(A, B, 1), m(A, B, 2), m(M, N, 0), m(M, N, 1), m(M, N, 2), 0, V.matrix); nudge(V.matrix, 0, 0, 0, .0011 * n(.9, 1), .0011 * n(.8, 4), 0); V.fov = mixN(q.fov, q.fov2, e); return;
    }
    if (q.kind === 'line') { const e = this.shotTime / 2; on(q.x! + q.d2! * e, q.y! + q.lead2! * e, q.z! + q.h2! * e); const { x, y, z } = this.w; on(q.aim![0], q.aim![1], q.aim![2]); lookAt(x, y, z, this.w.x, this.w.y, this.w.z, 0, V.matrix); nudge(V.matrix, 0, 0, 0, .0012 * n(.9, 1), .0012 * n(.8, 4), 0); V.fov = q.fov; return; }
    shotPlace(T, q, c.s, c.d, this.w); let { x, y, z } = this.w;
    // a car that slides towards the tripod: the operator steps aside in time, further when it comes sideways
    if (q.kind === 'stand') {
      const sp = Math.hypot(c.vx, c.vy), vx = c.vx * way / Math.max(sp, .1), vy = c.vy * way / Math.max(sp, .1), rx = x - c.x, ry = y - c.y, ahead = rx * vx + ry * vy, side = rx * vy - ry * vx, broad = Math.abs(Math.sin(turn(c.yaw, Math.atan2(vx, vy)))), need = 1.65 + 1.35 * broad;
      const push = sp > 2 ? Math.max(need - Math.abs(side), 0) * (ahead > 0 ? 1 - sst(.3, 1.2, (ahead - 2.4) / sp) : 1 - sst(3, 7, -ahead)) : 0; this.aside = fresh ? push : Math.max(push, this.aside * Math.exp(-dt * 1.2));
      if (this.aside > .001) { const to = this.aside * (side < 0 ? -1 : 1); x += vy * to; y -= vx * to; const h = z - T.height(T.project(this.w.x, this.w.y, q.s ?? c.s, this.sd).s, this.sd.d); T.project(x, y, this.sd.s, this.sd); z = T.height(this.sd.s, this.sd.d) + h; }
    }
    // moving cameras have weight, all of them have an operator who is a little late; the one on a tripod aims ahead of the car for that
    const S = this.smooth; if (q.kind !== 'stand') { if (fresh) { S.x = x; S.y = y; S.z = z; } const a = 1 - Math.exp(-dt / (q.kind === 'drone' ? .28 : .06)), b = 1 - Math.exp(-dt / .12); S.x += (x - S.x) * a + c.vx * dt * way * (1 - a); S.y += (y - S.y) * a + c.vy * dt * way * (1 - a); S.z += (z - S.z) * b; x = S.x; y = S.y; z = S.z + .012 * n(1.3, 9); }
    if (q.aim) on(q.aim[0], q.aim[1], q.aim[2]); else on(0, .5, .62); const lead = q.kind === 'stand' ? .10 : 0; let ax = this.w.x + c.vx * lead, ay = this.w.y + c.vy * lead, az = this.w.z; if (q.kind === 'drone') { const s = c.s + 6 + 22 * e; T.toWorld(s, 0, this.w); ax = ax * .4 + this.w.x * .6; ay = ay * .4 + this.w.y * .6; az = az * .4 + this.w.z * .6; }
    const dx = ax - x, dy = ay - y, dz = az - z, h = Math.hypot(dx, dy), A = Math.atan2(dx, dy), E = Math.atan2(dz, h), near = Math.hypot(h, dz); if (fresh) { this.aimA.set(A); this.aimE.set(E); this.shock = 0; } const hz = (q.kind === 'stand' ? 2.3 : 3.2) * (near < 9 ? 1 + 1.2 * (1 - near / 9) : 1), a = this.aimA.step(this.aimA.x + turn(this.aimA.x, A), hz, .85, dt), b = this.aimE.step(E, hz, .85, dt);
    if (still) this.shock *= Math.exp(-dt * 3); else this.shock = Math.exp(-((near / 5) ** 2)) * Math.min(Math.hypot(c.vx, c.vy) / 25, 1); const j = (.0022 + .0045 * this.shock) * (q.kind === 'stand' ? 1 : .6) * Math.max(k, .25), aa = a + j * (n(.7, 1) + .4 * n(1.9, 2) + .13 * n(4.3, 3)), bb = b + j * .8 * (n(.8, 4) + .4 * n(2.1, 5) + .13 * n(4.7, 6));
    lookAt(x, y, z, x + Math.sin(aa) * Math.cos(bb), y + Math.cos(aa) * Math.cos(bb), z + Math.sin(bb), j * .5 * n(.9, 7), V.matrix); V.fov = mixN(q.fov, q.fov2, q.fov2 === undefined ? 0 : sst((q.near ?? 10) * 3.2, q.near ?? 10, near));
  }
  private smooth = { x: 0, y: 0, z: 0 }; private aside = 0; private Q = centrePoint();
}
