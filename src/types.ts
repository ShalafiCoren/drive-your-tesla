/** Types that several modules share. Units: metres, seconds, radians, newtons. Signs as in docs/ARCHITECTURE.md (right turn, right side, nose up, roll to the right = positive). */

/** What the driver does. Pedals 0…1. */
export interface DriveInput {
  /** −1 full left … +1 full right */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  clutch: number;
  /** true for one physics step after the key was pressed */
  shiftUp: boolean;
  shiftDown: boolean;
  reset: boolean;
}

/** One road wheel. Order everywhere: front left, front right, rear left, rear right. */
export interface WheelState {
  /** turned angle, rad, and its speed */
  spin: number; spinVel: number;
  /** steering angle, rad */
  steer: number;
  /** hub above its rest place, car frame */
  heave: number;
  /** contact patch in the world */
  x: number; y: number; z: number;
  contact: boolean;
  load: number;
  /** speed of the rubber against the ground, m/s: along and across the wheel */
  slipLong: number; slipLat: number;
  /** ground below: standing water in metres, loose dirt 0…1, 0 = tarmac … 1 = soft ground */
  water: number; dirt: number; soft: number;
}

/** Everything the picture and the sound need to know about the car, written by the physics 60+ times a second and interpolated for the frame. */
export interface CarState {
  /** seconds since the car was put on the road */
  t: number;
  /** position on the stage */
  s: number; d: number;
  /** origin of the car space in the world (z = "zb" of the film) */
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  /** velocity in the world */
  vx: number; vy: number; vz: number;
  yawRate: number; pitchRate: number; rollRate: number;
  /** forward speed, m/s */
  speed: number;
  /** acceleration felt in the car: forward, to the right, up (without gravity) */
  ax: number; ay: number; az: number;
  /** el volante en grados, −385 … +385 */
  steerWheel: number;
  throttle: number; brake: number; handbrake: number; clutch: number;
  /** −1 reverse, 0 neutral, 1 … 6 */
  gear: number;
  rpm: number;
  /** 0 … 1 */
  boost: number;
  limiter: boolean;
  shifting: boolean;
  wheels: [WheelState, WheelState, WheelState, WheelState];
  /** helmet, rad: turned right, nods up, leans right */
  headYaw: number; headPitch: number; headRoll: number;
  /** gear lever, rad forward / back */
  shifter: number;

  // ---- lo eléctrico (Tesla). gear: −1 R, 0 N, 1 D; rpm = motor trasero
  /** kW en la batería: + gasta, − recupera */
  power: number;
  /** carga de la batería 0 … 1, y kilómetros que le quedan */
  soc: number; range: number;
  /** cuánta frenada regenerativa se usa, 0 … 1 de su límite */
  regen: number;
  /** par de cada motor / su par máximo, −1 … 1; vueltas por minuto de cada motor */
  driveF: number; driveR: number; motorF: number; motorR: number;
  /** ayudas trabajando en este momento, 0 … 1: control de tracción, estabilidad, ABS */
  tc: number; esc: number; abs: number;
  /** luz de freno 0 … 1: también se enciende con la regeneración fuerte */
  brakeLight: number;
}

export type CarEventType = 'shiftUp' | 'shiftDown' | 'splash' | 'bang' | 'land' | 'hit' | 'scrape' | 'backfire' | 'liftOff'
  /** the damage (src/damage): metal gives way, glass breaks, a part gets loose or comes off */ | 'crunch' | 'shatter' | 'torn';
export interface CarEvent {
  type: CarEventType; t: number; /** 0 … 1 */ strength: number; /** −1 left … +1 right */ side: number; /** wheel index or −1 */ wheel: number;
  /** 'hit' and 'scrape': what was hit, index in the solids of track.pack (the same as in Game.broken); missing when it was the ground */
  solid?: number;
  /** 'shatter' and 'torn': which part, number in PARTS of src/damage/types.ts */
  part?: number;
  /** 'crunch': the roof or a pillar gives way */ top?: boolean;
  /** only 'hit': velocity of the car just before, world, m/s */
  vx?: number; vy?: number; vz?: number;
}

/** Weather at the car, from the script of the stage. */
export interface Weather {
  /** 0 dry … 1 downpour */
  rain: number;
  /** 0 = closed clouds … 1 = the sun of the film */
  sun: number;
  /** direction to the sun: heading and height, rad */
  sunAzimuth: number; sunElevation: number;
  /** 1 = fog of the film */
  fog: number;
  /** brightness of the sky, 1 = film */
  sky: number;
}

/** 'ras' = pegada al suelo detras del coche; 'free' = vuelo alrededor del coche */
export type CameraMode = 'cockpit' | 'bonnet' | 'chase' | 'ras' | 'trackside' | 'free';
export type Phase = 'loading' | 'menu' | 'countdown' | 'drive' | 'pause' | 'finish' | 'replay';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Settings {
  quality: Quality;
  /** output pixels per CSS pixel is limited so that the longer side stays below this */
  maxPixels: number;
  /** 0 = off, 1 = shutter of the film */
  motionBlur: number;
  grain: number;
  fov: number;
  cameraShake: number;
  gearbox: 'auto' | 'manual';
  /** 0 = raw … 1 = strong help with counter steering and line */
  steeringHelp: number;
  units: 'km/h' | 'mph';
  hud: boolean;
  volume: number;
  engineVolume: number;
  effectsVolume: number;

  // ---- el Tesla
  /** cuál: el Model 3 de 2024 o el anterior, de 2017 a 2023 */
  coche: 'nuevo' | 'anterior';
  /** trasera, Gran Autonomía o Performance */
  version: Version;
  /** aceleración: relajada, estándar o insana (solo la Performance) */
  accel: 'relajada' | 'estandar' | 'insana';
  /** dirección */
  steering: 'confort' | 'estandar' | 'deportiva';
  /** al soltar el acelerador del todo: se queda parado (conducir con un pedal) o avanza despacio */
  stop: 'mantener' | 'avanzar';
  /** 0 = todas las ayudas … 1 = sin control de estabilidad (modo Pista de la Performance) */
  track: number;
  /** velocidad de la que no pasa, km/h: 0 = la del coche, −1 = el límite de cada calle */
  tope: number;
  /** flojos: para niños. El coche apenas se abolla, suena menos, y volver a la calle lo deja nuevo */
  golpes: 'reales' | 'flojos';
  /** ayuda para no salirse: el coche tiende a quedarse en su carril. Solo en el barrio */
  carril: boolean;
  /** lo que llueve: 0 = nada, solo queda el suelo mojado … 1 = a cántaros. Con más de un poco se ponen los limpias */
  rain: number;
  /** nombre del wrap ('' = sin wrap), acabado del vinilo, color de la chapa y ruedas */
  wrap: string; finish: 'brillo' | 'satinado' | 'mate' | 'perla'; paint: string; wheels: '18' | '19' | '20';
}
export type Version = 'trasera' | 'autonomia' | 'performance';

export const DEFAULT_SETTINGS: Settings = {
  quality: 'high', maxPixels: 2560, motionBlur: 1, grain: 1, fov: 66, cameraShake: 1, gearbox: 'auto', steeringHelp: .5, units: 'km/h', hud: true, volume: .8, engineVolume: 1, effectsVolume: 1,
  coche: 'nuevo', version: 'performance', accel: 'estandar', steering: 'estandar', stop: 'mantener', track: 0, tope: 0, golpes: 'reales', carril: false, rain: .45, wrap: '', finish: 'brillo', paint: 'blanco', wheels: '20',
};

/** Times of a run, seconds. */
/** driver: who drove, missing = the player; a run of the computer (demo, tests) never is a best time and has no previousBest */
export interface RunResult { time: number; splits: number[]; penalties: number; best: boolean; previousBest: number | null; topSpeed: number; driver?: 'player' | 'computer'; /** the run as inputs of the driver, a text of 2 to 20 kB; src/game/check.ts drives it again and finds the time by itself */ record?: string }

/** What the interface shows; passed every frame. */
export interface HudState {
  phase: Phase;
  /** la camara va dentro del coche: su pantalla ya dice velocidad, limite, marcha y bateria */
  dentro?: boolean;
  /** 3, 2, 1, 0 = go; only in the countdown */
  countdown: number;
  time: number;
  /** penalties so far, seconds, not part of `time` */
  penalties: number;
  speed: number;
  gear: number;
  rpm: number;
  /** progress over the stage 0 … 1 and metres to go */
  progress: number; toGo: number;
  splits: { at: number; time: number; delta: number | null }[];
  best: number | null;
  /** next corner for the pace note: metres to it, 1 = hairpin … 6 = flat out, side −1 / +1 */
  note: { distance: number; grade: number; side: number; text: string } | null;
  wrongWay: boolean; offRoad: boolean;
  result: RunResult | null;
  fps: number;

  // ---- circuito urbano y coche eléctrico
  /** vuelta en curso (1 = la primera) y cuántas son, 0 = paseo libre sin contar */
  lap: number; laps: number;
  /** segundos de la vuelta en curso, de la última y de la mejor */
  lapTime: number; lastLap: number | null; bestLap: number | null;
  /** calle y su límite en km/h */
  street: string; limit: number;
  /** batería 0 … 1, km que quedan, kW (+ gasta, − recupera), kW más altos que puede dar y recuperar esta versión */
  soc: number; range: number; power: number; powerMax: number; regenMax: number;
  /** ayudas trabajando, 0 … 1 */
  tc: number; esc: number; abs: number;
}
