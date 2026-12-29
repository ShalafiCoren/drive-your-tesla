/** Del estado del coche a lo que escucha el sintetizador. Corre en la página, una vez por imagen: sale una fila de números y una lista de sucesos para el hilo de sonido. Aquí no hay Web Audio. */
import type { CameraMode, CarEvent, CarState, Weather } from '../types.ts';
import { ID, type DamageNow, type PartName } from '../damage/types.ts';
import { centrePoint, surfacePoint, type Track } from '../world/track.ts';
import { ANCHO, type Barrio, Calle, CALLE, type Hora } from './calle.ts';
import { clamp, clip01, sst } from './dsp.ts';

/** Dónde están los oídos. Con los cuatro primeros basta; con la matriz de la cámara, cada cosa se oye desde su sitio del coche. */
export interface AudioView {
  mode: CameraMode;
  /** metros de la cámara al coche */
  distance: number;
  /** sitio del coche en la imagen: −1 izquierda … +1 derecha */
  pan: number;
  /** lo deprisa que se acerca, m/s (negativo = se aleja) */
  relativeSpeed: number;
  /** de cámara a mundo, por columnas, X derecha, Y arriba, −Z adelante */
  matrix?: ArrayLike<number> | null;
  /** limpiaparabrisas: 0 quieto, 0 … .5 a la ida, .5 … 1 a la vuelta. Sin él, si llueve va a su ritmo */
  wiperPhase?: number;
}

/** Columnas de una fila. */
export const C = {
  speed: 0, /** vueltas por segundo y par (−1 … 1 del máximo) de cada motor; sin motor delante, 0 */ turnsR: 1, turnsF: 2, torqueR: 3, torqueF: 4, /** −1, 0, 1 */ gear: 5, /** el aviso a peatones puede sonar */ warn: 6, /** discos: pie en el freno y cuánto rozan */ disc: 7, abs: 8, /** parte de las ruedas en el aire */ air: 9,
  rain: 10, wiper: 11, wiperUp: 12, /** 1 = se oye dentro del coche */ inside: 13,
  /** los oídos vistos desde el coche: sitio (derecha, delante, arriba) y hacia dónde queda su mano derecha */ lx: 14, ly: 15, lz: 16, rx: 17, ry: 18,
  /** sube con cada corte de cámara; con cada salto del coche */ shot: 19, jump: 20, /** 0 = la cámara va con el coche, 1 = está plantada en la calle */ still: 21,
  master: 22, engine: 23, effects: 24,
  /** cuatro ruedas: carga (1 = coche parado), contacto, metros por segundo que desliza, cuánto está al límite 0 … 1, milímetros de agua, y encima de qué va: piano, acera, pintura; y lo que tiembla la carga */
  load: 25, touch: 29, slide: 33, limit: 37, water: 41, kerb: 45, walk: 49, paint: 53, shake: 57,
  /** velocidad de las imágenes: 1, menos en cámara lenta */ rate: 61,
  /** lo roto, 0 … 1: capó suelto, algo que arrastra y de qué lado, huecos por los que entra el viento, parabrisas (2 = no está), vapor */ flap: 62, drag: 63, dragSide: 64, holeL: 65, holeR: 66, cracks: 67, steam: 68,
  /** la ciudad: metros a las fachadas de cada lado, cuánto mar se oye y por qué lado, tráfico lejano 0 … 1, cielo abierto 0 … 1 */ wallL: 69, wallR: 70, sea: 71, seaSide: 72, traffic: 73, open: 74,
  /** rumbo de la calle visto desde el coche: coseno y seno (horario) */ alongC: 75, alongS: 76,
  /** la gente (murmullo, vítor y palmas: izquierda y derecha; tono) y cuatro coches de la otra calzada (izquierda, derecha, tono): las columnas de calle.ts */ gente: 77, coches: 84,
  /** 1 = el Model 3 anterior, que dentro suena más */ anterior: 77 + ANCHO,
  size: 78 + ANCHO,
} as const;
/** Columnas que saltan en vez de resbalar de una fila a la siguiente. */
export const STEPS: readonly number[] = [C.gear, C.warn, C.shot, C.jump, C.inside, C.still, C.wiperUp, C.anterior];

/** Sucesos para el sintetizador, cuatro números cada uno: tipo, fuerza, lado, rueda. En un golpe, en vez de la rueda va contra qué ha sido (MADE); en cristales y piezas, el número de la pieza. */
export const EV = { shiftUp: 0, shiftDown: 1, splash: 2, bang: 3, land: 4, hit: 5, scrape: 6, backfire: 7, liftOff: 8, knock: 10, edge: 11, flip: 12, crunch: 13, shatter: 14, torn: 15, beep: 20, /** gente que grita, un cubierto, la bandera */ ...CALLE } as const;
/** Señales: un semáforo rojo que se enciende, salida, sector, vuelta, mejor vuelta, llegada. */
export const BEEPS = { count: 0, go: 1, split: 2, lap: 3, best: 4, finish: 5, sitio: 6, elige: 7, quita: 8 } as const;
/** Contra qué choca el coche. wall = hormigón, house = fachada, barrier = valla de plástico, car = coche aparcado, lamp = farola o poste de metal, tree = árbol, thing = mueble de la calle, thin = algo que se lleva por delante, soft = seto, road = el suelo. */
export const MADE = { road: 0, wall: 1, house: 2, barrier: 3, car: 4, lamp: 5, tree: 6, thing: 7, thin: 8, soft: 9 } as const; /** se suma: ha sido con el techo o un pilar */ export const ROOF = 16;
const MADE_OF: Record<string, number> = { farola: MADE.lamp, semaforo: MADE.lamp, poste: MADE.lamp, senal: MADE.lamp, bolardo: MADE.lamp, arbol: MADE.tree, palmera: MADE.tree, mueble: MADE.thing, banco: MADE.thing, quiosco: MADE.thing, papelera: MADE.thin, cono: MADE.thin, valla: MADE.barrier, seto: MADE.soft }, WALL_OF: Record<string, number> = { muro: MADE.wall, fachada: MADE.house, valla: MADE.barrier, coche: MADE.car };

type Where = Pick<Track, 'solids' | 'walls' | 'surface' | 'project' | 'street' | 'sample' | 'wallsNear' | 'length' | 'closed' | 'libre'>;
/** El muro i llega como solids.length + i. Sin objeto, es el suelo. */
export function madeOf(e: CarEvent, T: Where | null): number {
  if (e.solid === undefined) return MADE.road; if (!T) return MADE.wall; const n = T.solids.length; if (e.solid >= n) return WALL_OF[T.walls[e.solid - n]?.kind ?? ''] ?? MADE.wall; const q = T.solids[e.solid]; return MADE_OF[q?.type ?? ''] ?? (q?.kind === 'fixed' ? MADE.lamp : q?.kind === 'bends' ? MADE.soft : MADE.thin);
}

/** Lo que hay a los lados de la calle, cada `STEP` metros: distancia a las fachadas y mar. */
const STEP = 8, FAR = 45;
export class Sides {
  readonly left: Float32Array; readonly right: Float32Array; readonly sea: Float32Array; readonly traffic: Float32Array; readonly n: number;
  constructor(T: Where) {
    const n = this.n = Math.max(2, Math.ceil(T.length / STEP) + 1); this.left = new Float32Array(n).fill(FAR); this.right = new Float32Array(n).fill(FAR); this.sea = new Float32Array(n); this.traffic = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = T.sample(Math.min(i * STEP, T.length - 1e-3)), nx = Math.cos(p.heading), ny = -Math.sin(p.heading); for (const w of T.wallsNear(p.x, p.y, FAR)) { if (w.kind !== 'fachada') continue; for (let k = 0; k <= 4; k++) { const dx = w.x0 + (w.x1 - w.x0) * k / 4 - p.x, dy = w.y0 + (w.y1 - w.y0) * k / 4 - p.y, a = dx * nx + dy * ny, along = Math.abs(dx * ny * -1 + dy * nx); if (along > 9 || Math.abs(a) < 3) continue; if (a < 0) this.left[i] = Math.min(this.left[i], -a); else this.right[i] = Math.min(this.right[i], a); } }
      const name = (T.street(i * STEP)?.name ?? '').toLowerCase(); this.sea[i] = /mar[ií]tim|playa/.test(name) ? 1 : /puerto|muelle/.test(name) ? .35 : 0; this.traffic[i] = /avenida|puerto|estaci/.test(name) ? 1 : .6;
    }
    // de calle en calle se pasa poco a poco: el mar se oye antes de verlo
    for (const a of [this.sea, this.traffic, this.left, this.right]) { const o = a.slice(), w = a === this.sea ? 7 : 2, wrap = (i: number) => T.closed ? (i + n - 1) % (n - 1) : clamp(i, 0, n - 1); for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let k = -w; k <= w; k++) { const q = 1 - Math.abs(k) / (w + 1); s += o[wrap(i + k)] * q; m += q; } a[i] = s / m; } }
  }
  at(a: Float32Array, s: number, length: number) { const q = clamp((s - Math.floor(s / length) * length) / STEP, 0, this.n - 1.001), i = q | 0; return a[i] + (a[i + 1] - a[i]) * (q - i); }
}

/** Carga de una rueda con el coche parado, N; medio ancho de vía y ejes, m; barrido del limpia, rad, y su velocidad máxima. */
const STATIC = 1830 * 9.81 / 4, SWEEP = 2.0, FASTEST = 1.272 * SWEEP / .54;
/** Recorrido del limpia 0 … 1 para una fase como la de AudioView. */
export function wiperWay(phase: number) { const s = phase < .5 ? 2 * phase : 2 - 2 * phase; return .5 * (1 - Math.cos(Math.PI * s) + .05 * (1 - Math.cos(3 * Math.PI * s))) / 1.05; }

export class Controls {
  readonly row = new Float32Array(C.size); /** cuatro números por suceso */ readonly events: number[] = [];
  volumes = [.8, 1, 1];
  /** el coche es el Model 3 anterior (2017–2023) */ anterior = false;
  /** velocidad de las imágenes según el reloj del coche: 1, menos en la cámara lenta de la repetición */ rate = 1; /** la repetición está parada o se rebobina: no se oye nada */ still = false; private odd = 0; private slow = 0; private ran = false;
  /** qué hora es en la calle y en la carrera: lo pone quien llama, antes de update() */ hora: Hora = { mundo: 0, verde: null, meta: false }; private barrio: Barrio | null = null; private calle: Calle | null = null;
  private track: Where | null = null; private sides: Sides | null = null; private S = surfacePoint(); private P = { s: 0, d: 0 }; private at = centrePoint();
  private x = 0; private y = 0; private z = 0; private mode = ''; private t = 0; private cx = 0; private cy = 0; private phase = 0; private own = 0; private first = true; private shot = 0; private jump = 0; private pass = 0; private mx = 0; private my = 0;
  private idle = 0; private backed = false; private before = new Float32Array(4).fill(1); private last = new Float32Array(4).fill(1); private low = new Float32Array(4).fill(1); private rough = new Float32Array(4); private touch = new Uint8Array(4).fill(1); private quiet = new Float32Array(4); private kind = new Uint8Array(4);

  /** El circuito: dice qué pisan las ruedas, contra qué se choca y qué hay a los lados. */
  use(track: Where | null) { if (track === this.track) return; this.track = track; this.sides = track && track.length > 0 && !track.libre ? new Sides(track) : null; this.vive(); }
  /** El público y las terrazas (ciudad.pack). Sin esto, la calle está vacía. */
  gente(b: Barrio | null) { this.barrio = b; this.vive(); }
  private vive() { this.calle = this.barrio && this.track && this.track.length > 0 && !this.track.libre ? new Calle(this.barrio, this.track) : null; }
  /** La fila siguiente empieza sin pasado. */
  reset() { this.first = true; }

  /** Con el freno pisado del todo el coche se para y mete la marcha atrás. Si se queda quieto, el pitido de marcha atrás se calla al momento: nadie va a ninguna parte. */
  private gear(g: number, v: number, dt: number) { this.idle = g < 0 && v < .25 ? this.idle + dt : 0; return g < 0 && (this.idle > .5 || !this.backed && v < .25) ? (this.backed = false, 1) : (this.backed = g < 0, g); }

  /** Una repetición no corre siempre como el reloj de pared: lo dice el reloj del coche. */
  private pace(t: number, dt: number) {
    const q = this.first ? 1 : (t - this.t) / dt, plays = q > .02 && q < 1.6; if (plays) this.ran = true; this.odd = plays ? 0 : this.odd + 1; this.still = this.ran && this.odd > 2;
    // una sola imagen larga no es cámara lenta
    this.slow = plays && q < .97 && dt < .09 ? this.slow + 1 : 0; const want = this.slow > 2 ? Math.max(q, .25) : 1; this.rate += (want - this.rate) * (1 - Math.exp(-dt / .04)); if (want === 1 && this.rate > .99) this.rate = 1; return dt * this.rate;
  }

  update(car: CarState, events: readonly CarEvent[], weather: Weather, view: AudioView, dt: number, damage: DamageNow | null = null) {
    const r = this.row, ev = this.events, v = Math.hypot(car.vx, car.vy) || Math.abs(car.speed); const wound = this.still; dt = this.pace(car.t, clamp(dt, 1e-3, .25)); dt = clamp(dt, 5e-4, .1); r[C.rate] = this.rate;
    // un coche que aparece en otro sitio lo han puesto ahí: el camino no suena
    const jumped = this.first || (wound && !this.still) || car.t < this.t - 1e-6 || Math.hypot(car.x - this.cx, car.y - this.cy) > v * dt * 6 + 3; if (jumped) { this.jump = (this.jump + 1) & 1023; this.rough.fill(0); for (let i = 0; i < 4; i++) this.before[i] = this.last[i] = this.low[i] = clamp(car.wheels[i].load / STATIC, 0, 8); this.touch.fill(1); this.quiet.fill(.1); }
    r[C.jump] = this.jump; r[C.speed] = v; r[C.turnsR] = Math.abs(car.motorR ?? car.rpm) / 60; r[C.turnsF] = Math.abs(car.motorF ?? 0) / 60; r[C.torqueR] = clamp(car.driveR ?? 0, -1, 1); r[C.torqueF] = clamp(car.driveF ?? 0, -1, 1); r[C.gear] = this.gear(car.gear, v, dt); r[C.warn] = car.gear !== 0 ? 1 : 0;
    r[C.disc] = clip01(car.brake) * clip01(v / .6) * (1 - .6 * sst(3, 25, v)); r[C.abs] = clip01(car.abs ?? 0) * clip01(v / 1.5); this.wheels(car, v, dt, jumped);
    r[C.rain] = clip01(weather.rain); this.wiper(view.wiperPhase, weather.rain, dt); this.broken(damage); this.listener(car, view, dt); this.city(car); this.street(car, dt, jumped); r[C.anterior] = this.anterior ? 1 : 0; r[C.master] = this.volumes[0]; r[C.engine] = this.volumes[1]; r[C.effects] = this.volumes[2];
    for (const e of events) {
      const k = EV[e.type]; if (k === undefined || k === EV.backfire || k === EV.liftOff || k === EV.shiftUp || k === EV.shiftDown) continue; if (e.type === 'bang' && e.wheel >= 0) this.quiet[e.wheel] = .07; const blow = k === EV.hit || k === EV.scrape || k === EV.crunch;
      // la fuerza de un golpe acaba en 1 = 9 m/s perdidos: lo que el coche lleva de menos dice cuánto más fuerte ha sido
      const lost = k === EV.hit && e.strength >= .99 && e.vx !== undefined ? Math.max(1, Math.hypot(e.vx - car.vx, e.vy! - car.vy) / 9) : e.strength; ev.push(k, clamp(k === EV.crunch && e.strength >= 1 ? this.lost(e.t, damage) : lost, 0, 4), clamp(e.side, -1, 1), blow ? madeOf(e, this.track) + (e.top ? ROOF : 0) : e.part ?? e.wheel);
    }
    this.t = car.t; this.cx = car.x; this.cy = car.y; this.first = false;
  }

  /** Lo que se queda roto y se oye el resto del viaje. */
  private broken(now: DamageNow | null) {
    const r = this.row; r.fill(0, C.flap, C.steam + 1); if (!now) return; const { fate, stars, steam, leak } = now.state, t = now.t, hangs = (n: PartName) => (t >= fate[ID[n]].loose && t < fate[ID[n]].gone ? 1 : 0), gone = (n: PartName) => (t >= fate[ID[n]].gone ? 1 : 0);
    r[C.flap] = hangs('bonnet') * (.6 + .4 * fate[ID.bonnet].force); const l = .6 * hangs('skirtL'), q = .6 * hangs('skirtR'), f = hangs('bumperF'), b = .8 * hangs('bumperR'), all = f + b + l + q; r[C.drag] = Math.min(all, 1.4); r[C.dragSide] = all ? clamp((f * fate[ID.bumperF].side * .7 + b * fate[ID.bumperR].side * .7 + q - l) / all, -1, 1) : 0;
    const rear = .5 * gone('rear') + .8 * gone('windscreen'); r[C.holeL] = Math.min(gone('doorL') + .4 * gone('quarterL') + rear, 1.4); r[C.holeR] = Math.min(gone('doorR') + .4 * gone('quarterR') + rear, 1.4); if (gone('windscreen')) r[C.cracks] = 2; else for (const s of stars) if (s.t <= t) r[C.cracks] += .25;
    if (t >= steam) { const age = t - steam; r[C.steam] = leak * Math.min(1, age / .4) * (.35 * Math.exp(-age / 6) + .5 * Math.exp(-age / 35) + .15 * Math.exp(-age / 150)); }
  }
  private lost(t: number, now: DamageNow | null) { let f = 16; if (now) for (const b of now.state.bursts) if (b.t === t && b.kind === 'touch') f = Math.max(f, b.force); return f / 16; }

  /** Qué pisan las cuatro ruedas, cuánto deslizan y los golpes que pasan los muelles. */
  private wheels(car: CarState, v: number, dt: number, jumped: boolean) {
    const r = this.row, ev = this.events, T = this.track, S = this.S; let air = 0;
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], load = clamp(w.load / STATIC, 0, 8), touch = w.contact ? clip01(w.load / 700) : 0; r[C.load + i] = Math.min(load, 2.6); r[C.touch + i] = touch; r[C.water + i] = clamp(w.water * 1000, 0, 12); if (touch < .1) air += .25;
      let kind = 0; if (T && (w.x !== 0 || w.y !== 0)) { const p = T.project(w.x, w.y, car.s, this.P); kind = T.surface(p.s, p.d, S).kind; } r[C.kerb + i] = kind === 3 ? 1 : 0; r[C.walk + i] = kind === 2 ? 1 : 0; r[C.paint + i] = kind === 1 ? 1 : 0;
      // al límite: ángulo de deriva o patinaje cerca de donde la goma deja de agarrar (de 0,08 a 0,17); lo que desliza, en m/s
      const a = Math.abs(w.slipLat), l = Math.abs(w.slipLong), V = Math.max(v, 3); r[C.slide + i] = Math.min(Math.hypot(a, l), 30) * touch; r[C.limit + i] = touch * Math.max(sst(.075, .17, a / V), sst(.07, .20, l / V)) * clip01((Math.hypot(a, l) - .35) / .9);
      // la carga tiembla mucho más deprisa que las imágenes: cuenta cuánto. Se quita lo lento y se mide el resto
      this.low[i] += (load - this.low[i]) * (1 - Math.exp(-dt / .045)); const q = Math.abs(load - this.low[i]); this.rough[i] += (q - this.rough[i]) * (1 - Math.exp(-dt / (q > this.rough[i] ? .012 : .055))); r[C.shake + i] = Math.min(this.rough[i], 1.5);
      // golpes: un pico de carga, una rueda que vuelve al suelo; y el borde de una raya, un piano o un bordillo
      let k = 0; const p = this.last[i]; if (p > 1.75 && p >= this.before[i] && p > load) k = Math.min(p * 1.04 - 1.4, 5); if (touch > .5 && !this.touch[i]) k = Math.max(k, .5); this.touch[i] = touch > .5 ? 1 : 0;
      this.quiet[i] -= dt; const side = i & 1 ? 1 : -1; if (k > .03 && this.quiet[i] <= 0 && !jumped) { ev.push(EV.knock, k, side, i); this.quiet[i] = k > .4 ? .07 : .03; }
      if (kind !== this.kind[i]) { if (!jumped && touch > .3 && v > 1.5) ev.push(EV.edge, (kind === 2 || this.kind[i] === 2 ? 1 : kind === 3 || this.kind[i] === 3 ? .6 : .3) * clip01(v / 12) ** .7 * touch, side, i); this.kind[i] = kind; } this.before[i] = p; this.last[i] = load;
    } r[C.air] = air;
  }

  private wiper(phase: number | undefined, rain: number, dt: number) {
    const r = this.row, ev = this.events; if (rain < .02 && this.own <= 0) { r[C.wiper] = 0; this.phase = 0; return; } if (phase === undefined || !Number.isFinite(phase)) { if (this.own > 0 || rain > .06) { this.own += dt; if (this.own > 1.18) this.own = rain > .06 ? this.own - 1.18 + 1e-4 : 0; } phase = this.own < 1.08 ? this.own / 1.08 : 0; }
    const p = clamp(phase, 0, 1) % 1, old = this.phase; this.phase = p; if (this.first || (Math.abs(p - old) > .4 && !(p < .3 && old > .5))) { r[C.wiper] = 0; return; }
    const w = (wiperWay(p) - wiperWay(old)) * SWEEP / dt; r[C.wiper] = clip01(Math.abs(w) / FASTEST); if (Math.abs(w) > .05) r[C.wiperUp] = w > 0 ? 1 : 0;
    if (old < .5 && old > 0 && p >= .5) ev.push(EV.flip, .8, 0, -1); if (old > .5 && p < .3) ev.push(EV.flip, 1, 0, -1);
  }

  /** Lo que rodea a quien escucha. */
  private city(car: CarState) {
    const r = this.row, q = this.sides, T = this.track; if (!q || !T) { r[C.wallL] = r[C.wallR] = 14; r[C.sea] = r[C.seaSide] = 0; r[C.traffic] = T?.libre ? .35 : .8; r[C.open] = 0; r[C.alongC] = 1; r[C.alongS] = 0; return; } const L = T.length, s = car.s, l = q.at(q.left, s, L), k = q.at(q.right, s, L); r[C.wallL] = Math.max(2.5, l + car.d); r[C.wallR] = Math.max(2.5, k - car.d); r[C.sea] = q.at(q.sea, s, L); r[C.seaSide] = clamp((k - l) / 18, -1, 1); r[C.traffic] = q.at(q.traffic, s, L); r[C.open] = clip01((Math.max(l, k) - 18) / 24);
    const h = T.sample(s, this.at).heading - car.yaw; r[C.alongC] = Math.cos(h); r[C.alongS] = Math.sin(h);
  }

  /** La gente y los coches de la otra calzada: calle.ts, con los oídos en el mundo. */
  private street(car: CarState, dt: number, jumped: boolean) {
    const r = this.row, q = this.calle; if (!q) { r.fill(0, C.gente, C.anterior); return; } const c = Math.cos(car.yaw), n = Math.sin(car.yaw), x = r[C.lx], y = r[C.ly], rx = r[C.rx], ry = r[C.ry], cut = r[C.shot] !== this.oldShot; this.oldShot = r[C.shot];
    q.mira(car.x + x * c + y * n, car.y - x * n + y * c, car.z + r[C.lz], rx * c + ry * n, -rx * n + ry * c, car, this.hora, dt, cut || this.first, jumped, r[C.still] > .5, this.events); r.set(q.out, C.gente);
  }
  private oldShot = -1;

  /** Sitio y rumbo de los oídos vistos desde el coche. Si la cámara salta es un corte: el sintetizador mezcla el sitio viejo con el nuevo. */
  private listener(car: CarState, view: AudioView, dt: number) {
    const r = this.row, c = Math.cos(car.yaw), n = Math.sin(car.yaw), still = view.mode === 'trackside' || view.mode === 'free', v = Math.hypot(car.vx, car.vy), m = view.matrix; let x: number, y: number, z: number, rx = 1, ry = 0; r[C.inside] = view.mode === 'cockpit' ? 1 : 0;
    if (m && m.length >= 16) { const dx = m[12] - car.x, dy = m[13] - car.y; x = dx * c - dy * n; y = dx * n + dy * c; z = m[14] - car.z; rx = m[0] * c - m[1] * n; ry = m[0] * n + m[1] * c; const q = Math.hypot(rx, ry) || 1; rx /= q; ry /= q; }
    else if (view.mode === 'bonnet') { x = 0; y = .9; z = 1.15; }
    else {
      // solo una distancia: con la cámara plantada, lo deprisa que se acerca el coche dice de qué lado lo ve
      const d = clamp(view.distance, .8, 500), side = view.pan < 0 ? 1 : -1; let a = Math.PI; if (still && v > 1) { a = Math.acos(clamp(view.relativeSpeed / v, -1, 1)); this.pass += (a - this.pass) * (1 - Math.exp(-dt / .12)); a = this.pass; } x = Math.sin(a) * d * side; y = Math.cos(a) * d; z = 1.4;
      const t = clamp(view.pan, -1, 1) * .6, fx = -x / d, fy = -y / d, ux = fx * Math.cos(t) - fy * Math.sin(t), uy = fx * Math.sin(t) + fy * Math.cos(t); rx = uy; ry = -ux;
    }
    const cut = this.mode !== view.mode || Math.hypot(x - this.x, y - this.y, z - this.z) > (v + 30) * dt + 1.5; if (cut) this.shot = (this.shot + 1) & 1023;
    // ¿la cámara está plantada o va con el coche? En la imagen de después de un corte no se sabe
    if (m && m.length >= 16) { const go = Math.hypot(m[12] - this.mx, m[13] - this.my) / dt; r[C.still] = cut || this.first ? (still ? 1 : 0) : v < 1 ? r[C.still] : go < .35 * v ? 1 : 0; this.mx = m[12]; this.my = m[13]; } else r[C.still] = still ? 1 : 0;
    this.x = x; this.y = y; this.z = z; this.mode = view.mode; r[C.lx] = x; r[C.ly] = y; r[C.lz] = z; r[C.rx] = rx; r[C.ry] = ry; r[C.shot] = this.shot;
  }
}

/** Distancia, lado y velocidad del coche vistos desde una cámara (matriz como en AudioView): hace un `view` completo para GameAudio.update. */
export class Ears {
  readonly view: AudioView = { mode: 'chase', distance: 0, pan: 0, relativeSpeed: 0, matrix: null };
  look(mode: CameraMode, matrix: ArrayLike<number>, car: CarState, dt: number, wiperPhase?: number): AudioView {
    const o = this.view, x = car.x - matrix[12], y = car.y - matrix[13], z = car.z + .5 - matrix[14], d = Math.hypot(x, y, z); o.relativeSpeed = o.mode === mode && dt > 0 ? clamp((o.distance - d) / dt, -80, 80) : 0; o.mode = mode; o.distance = d; o.pan = clamp((x * matrix[0] + y * matrix[1] + z * matrix[2]) / Math.max(d, .1), -1, 1); o.matrix = matrix; o.wiperPhase = wiperPhase; return o;
  }
}
