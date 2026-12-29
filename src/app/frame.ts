/** From the state of the game to everything that one picture depends on (FrameInput). Nothing is allocated while driving. */
import type { CameraMode, CarEvent, CarState, Settings, Weather } from '../types';
import { mat4, type Mat4 } from '../core/math';
import type { DamageNow } from '../damage/types';
import type { FrameInput } from '../render/parts';
import { MUNDO } from '../render/mundo';
import { CIUDAD, type FilmLook } from '../render/post/looks';

const RAD = Math.PI / 180;
/** Exposure time of the film camera in seconds: half of a picture (1/30 s) in the car, .3 of it outside. The length of the blur per second of movement stays that of the film at every frame rate. */
export const SHUTTER = { inside: .5 / 30, outside: .3 / 30 };
/** Mean wind of the film (its rain drifts with it), m/s. */
const WIND = [1.4, .5];

export interface Lens { tanX: number; tanY: number }
/**
 * Opening of the lens for a window of any shape. `fov` is the horizontal angle at 16 : 9 as in the film. The height of the picture stays the same, wide windows show more on both sides (up to about 113°),
 * tall ones more above and below, so that road and dash never leave the picture.
 */
export function lensFor(fov: number, aspect: number, out: Lens = { tanX: 0, tanY: 0 }): Lens {
  let y = Math.tan(Math.min(Math.max(fov, 5), 120) * RAD / 2) * 9 / 16, x = y * aspect; const least = y * 1.25;
  if (x < least) { x = least; y = x / aspect; } if (x > 1.5) { x = 1.5; y = x / aspect; } if (y > 1.2) { y = 1.2; x = y * aspect; }
  out.tanX = x; out.tanY = y; return out;
}

/** Revelado desde dentro del coche: el mismo de la ciudad, con las ventanas sin tocar. */
const DENTRO: Readonly<FilmLook> = { ...CIUDAD, window: 1, flareFrom: 24 };

/** Smooth noise over the time, −1 … 1. */
function drift(t: number, seed: number) { const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), h = (k: number) => { let x = Math.imul(k ^ Math.imul(seed, 0x9E3779B1), 0x85EBCA6B); x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35); return ((x ^ (x >>> 16)) >>> 0) / 2147483647.5 - 1; }; return h(i) * (1 - u) + h(i + 1) * u; }

/** El suelo de la ciudad es llano y esta a cero: el plano del espejo no cambia nunca. */
const SUELO: [number, number, number, number] = [0, 0, 1, 0];

/** What a picture needs from the game; `view` is that of src/game/cameras.ts. */
export interface Moment { mundo?: number; car: CarState; events: readonly CarEvent[]; weather: Weather; view: { mode: CameraMode; matrix: ArrayLike<number>; fov: number; inCar: ArrayLike<number> | null; car: ArrayLike<number>; cut: boolean; foco?: number; f?: number; shot?: string }; damage?: DamageNow | null; salida?: [number, number] }
/** Values that win over those of the stage (tests). */
export interface Overrides { sun?: number | null; rain?: number | null; fog?: number | null; mb?: number | null; lod?: number | null; grain?: number | null }

export class FrameBuilder {
  /** how fast the world runs, less than 1 in slow motion: the shutter is then shorter too, like that of a fast camera */
  flow = 1;
  private lens: Lens = { tanX: 1, tanY: 1 }; private inside = true;
  readonly input: FrameInput = {
    time: 0, dt: 0, mundo: 0, camera: mat4.create(), tanX: 1, tanY: 1, sun: 0, sunDir: [0, 1, 0], sunColor: [3.4, 2.4, 1.5], sky: 1, fog: 1, rain: 0, haze: .8, wind: [0, 0, 0], car: mat4.create(), speed: 0, sd: [0, 0], road: [0, 0, 1, 0], cockpit: true, shutter: SHUTTER.inside, lodScale: 1, state: null, events: [], cut: true, look: CIUDAD, grain: 1, autoExposure: 1, lamps: { head: 1, aux: 1, tail: 1 },
  };
  constructor(private over: Overrides = {}) {}

  /** time = seconds of the picture (wind, water, grain), dt = since the last one, aspect = width / height, lod = coarseness of the plants. */
  build(g: Moment, st: Settings, time: number, dt: number, aspect: number, lod: number, calm = false): FrameInput {
    const i = this.input, c = g.car, w = g.weather, v = g.view, o = this.over;
    i.time = time; i.dt = dt; i.mundo = g.mundo ?? time; mat4.copy(i.camera as Mat4, v.matrix); lensFor(v.fov, aspect, this.lens); i.tanX = this.lens.tanX; i.tanY = this.lens.tanY;
    i.sun = 0; i.sky = w.sky; i.salida = g.salida; i.fog = o.fog ?? w.fog; i.rain = o.rain ?? w.rain;
    // gusts: the plants bend and tremble with the wind, in the still pictures of the film they stand still
    const gust = calm ? 0 : Math.max(.15, .62 + .34 * drift(time * .21, 1) + .22 * drift(time * .67, 2)), turn = calm ? 0 : .35 * drift(time * .13, 3); i.wind[0] = gust * (WIND[0] * Math.cos(turn) - WIND[1] * Math.sin(turn)); i.wind[1] = gust * (WIND[0] * Math.sin(turn) + WIND[1] * Math.cos(turn));
    mat4.copy(i.car, v.car); i.speed = c.speed; i.sd[0] = c.s; i.sd[1] = c.d; i.road = SUELO;
    // the cameras on the bonnet and at the wheel are fixed to the body too, but they see the car from outside
    const inside = i.cockpit = v.mode === 'cockpit' || (v.mode === 'trackside' && v.shot === 'cabin'); i.shutter = (inside || v.mode === 'bonnet' ? SHUTTER.inside : SHUTTER.outside) * (o.mb ?? st.motionBlur) * this.flow; i.lodScale = o.lod ?? lod * Math.min(1, Math.tan(v.fov * Math.PI / 360) / .649);     // a long lens brings far plants near: finer levels for them
    i.near = v.mode === 'chase' ? .9 : undefined;     // twigs that brush the lens are cut away; car and ground are never that near
    i.state = c; i.events = g.events; i.damage = g.damage ?? null; i.cut = v.cut || inside !== this.inside; if (i.cut) i.shutter = 0; i.lente = v.foco && !inside && (o.mb ?? st.motionBlur) > 0 ? { foco: v.foco, f: v.f ?? 2.8 } : null; this.inside = inside; i.grain = o.grain ?? st.grain; i.look = inside ? DENTRO : CIUDAD; if (MUNDO.imagen) { MUNDO.imagen(i); if (inside) i.shutter = 0; } return i;      // de dia, el barrido dejaba manchas negras de los montantes sobre la calle
  }
}
