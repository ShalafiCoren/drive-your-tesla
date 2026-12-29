/** Crear, copiar, mezclar y guardar el estado del coche. */
import type { CarState, WheelState } from '../types.ts';

const wheel = (): WheelState => ({ spin: 0, spinVel: 0, steer: 0, heave: 0, x: 0, y: 0, z: 0, contact: true, load: 0, slipLong: 0, slipLat: 0, water: 0, dirt: 0, soft: 0 });

export function newCarState(): CarState {
  return { t: 0, s: 0, d: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0, speed: 0, ax: 0, ay: 0, az: 0, steerWheel: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, gear: 1, rpm: 0, boost: 0, limiter: false, shifting: false, wheels: [wheel(), wheel(), wheel(), wheel()], headYaw: 0, headPitch: 0, headRoll: 0, shifter: 0,
    power: 0, soc: .9, range: 0, regen: 0, driveF: 0, driveR: 0, motorF: 0, motorR: 0, tc: 0, esc: 0, abs: 0, brakeLight: 0 };
}

const NUM = ['t', 's', 'd', 'x', 'y', 'z', 'pitch', 'roll', 'vx', 'vy', 'vz', 'yawRate', 'pitchRate', 'rollRate', 'speed', 'ax', 'ay', 'az', 'steerWheel', 'throttle', 'brake', 'handbrake', 'clutch', 'rpm', 'boost', 'headYaw', 'headPitch', 'headRoll', 'shifter',
  'power', 'soc', 'range', 'regen', 'driveF', 'driveR', 'motorF', 'motorR', 'tc', 'esc', 'abs', 'brakeLight'] as const;
const WNUM = ['spin', 'spinVel', 'steer', 'heave', 'x', 'y', 'z', 'load', 'slipLong', 'slipLat', 'water', 'dirt', 'soft'] as const;
/** Números por estado guardado. */
export const STATE_SIZE = NUM.length + 3 + 4 * WNUM.length;

/** Camino corto del ángulo a al b. */
export const turn = (a: number, b: number) => { const d = (b - a) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };

export function copyCar(a: CarState, o: CarState) {
  for (let i = 0; i < NUM.length; i++) o[NUM[i]] = a[NUM[i]]; o.yaw = a.yaw; o.gear = a.gear; o.limiter = a.limiter; o.shifting = a.shifting;
  for (let w = 0; w < 4; w++) { const p = a.wheels[w], q = o.wheels[w]; for (let i = 0; i < WNUM.length; i++) q[WNUM[i]] = p[WNUM[i]]; q.contact = p.contact; }
}

/** o = a + (b − a) · k. La marcha y los interruptores, del más cercano. */
export function lerpCar(a: CarState, b: CarState, k: number, o: CarState) {
  for (let i = 0; i < NUM.length; i++) { const n = NUM[i]; o[n] = a[n] + (b[n] - a[n]) * k; } o.yaw = a.yaw + turn(a.yaw, b.yaw) * k; const c = k < .5 ? a : b; o.gear = c.gear; o.limiter = c.limiter; o.shifting = c.shifting;
  for (let w = 0; w < 4; w++) { const p = a.wheels[w], q = b.wheels[w], r = o.wheels[w]; for (let i = 0; i < WNUM.length; i++) { const n = WNUM[i]; r[n] = p[n] + (q[n] - p[n]) * k; } r.contact = (k < .5 ? p : q).contact; }
}

/** Estado -> números (para repeticiones) y vuelta. En 32 bits la posición es exacta a 0,06 mm a 1 km de distancia. */
export function storeCar(c: CarState, out: Float32Array, at: number) {
  for (let i = 0; i < NUM.length; i++) out[at++] = c[NUM[i]]; out[at++] = c.yaw; out[at++] = c.gear; let flags = (c.limiter ? 1 : 0) + (c.shifting ? 2 : 0); for (let w = 0; w < 4; w++) if (c.wheels[w].contact) flags += 4 << w; out[at++] = flags;
  for (let w = 0; w < 4; w++) { const p = c.wheels[w]; for (let i = 0; i < WNUM.length; i++) out[at++] = p[WNUM[i]]; }
}
export function loadCar(a: Float32Array, at: number, o: CarState) {
  for (let i = 0; i < NUM.length; i++) o[NUM[i]] = a[at++]; o.yaw = a[at++]; o.gear = a[at++]; const flags = a[at++]; o.limiter = (flags & 1) > 0; o.shifting = (flags & 2) > 0;
  for (let w = 0; w < 4; w++) { const p = o.wheels[w]; p.contact = (flags & (4 << w)) > 0; for (let i = 0; i < WNUM.length; i++) p[WNUM[i]] = a[at++]; }
}
