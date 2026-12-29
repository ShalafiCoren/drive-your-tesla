/**
 * Una sesion: el coche en la salida detras del menu, la cuenta atras con los semaforos, las vueltas o el paseo libre, la llegada y la repeticion.
 * Sale del Game de RallyBench (Matthew Abides, MIT), rehecho para un circuito cerrado en la ciudad.
 *
 *   const juego = new Game(track, settings); juego.input.attach(window, canvas);
 *   cada imagen: juego.input.enabled = !ui.modal; juego.update(segundos); se pinta juego.car desde juego.view.matrix, suenan juego.events y ui.update(juego.hud)
 *
 * En un mundo sin circuito (track.libre, el barrio) solo hay paseo: sin vueltas ni reloj, la tecla R deja el coche en la calle mas cercana, y la repeticion se ve desde detras.
 * Aqui no hay DOM: todo corre tambien en Node, mucho mas deprisa que el tiempo real.
 */
import type { CameraMode, CarEvent, CarState, HudState, Phase, Settings, Weather } from '../types.ts';
import { DEFAULT_SETTINGS } from '../types.ts';
import { centrePoint, type Ayudante, type Conductor, type Guiado, type Track } from '../world/track.ts';
import { Car, type Controls } from '../physics/car.ts';
import { Driver, newInput, type DriverMode } from '../physics/driver.ts';
import { Ai, PACE, Plan } from '../physics/ai.ts';
import { lerpCar, newCarState, turn } from '../physics/state.ts';
import { DT } from '../physics/params.ts';
import { Cameras, reach, lowest, presenta, PRESENTA, LINE, type Shot, type View } from './cameras.ts';
import { Director } from './director.ts';
import { Helmet } from './helmet.ts';
import { Input } from './input.ts';
import { CUENTA, LEJOS, OTRA_VEZ, SECTORES, deQuien, espera, guardaMejor, leeMejor, newWeather, type Mejor } from './reglas.ts';
import { Tape, TAPE_HZ } from './tape.ts';
import { clamp } from './mat.ts';
import { hypot } from '../physics/num.ts';
import { Damage } from '../damage/model.ts';
import type { DamageNow } from '../damage/types.ts';

/** Un coche esta atascado si con el pedal pisado no se aleja tanto de su sitio: metros y segundos. Solo cuenta para el conductor automatico. */
const MOVED = 2.5, STUCK = 4;
/** Con golpes flojos: lo que la chapa nota de un golpe. A 30 km/h contra una pared queda una marca; a 100, lo que de verdad pasa a 30. */
const FLOJO = .28;
/** Orden de las camaras con la tecla C. */
const CYCLE: CameraMode[] = ['chase', 'cockpit', 'bonnet', 'ras', 'free'], WATCH: CameraMode[] = ['trackside', 'chase', 'cockpit', 'ras', 'free'];

export class Game {
  readonly track: Track; settings: Settings; readonly input = new Input();
  /** el coche de esta imagen */
  readonly car: CarState = newCarState();
  /** lo que ha pasado desde la imagen anterior */
  readonly events: CarEvent[] = [];
  readonly hud: HudState; readonly weather: Weather = newWeather(); readonly view: View;
  /** cosas del suelo que estan tiradas: 1 por numero de track.solids */
  readonly broken: Uint8Array;
  /** la camara que ha elegido quien conduce; la de detras del menu */
  camera: CameraMode = 'chase'; menuCamera: CameraMode = 'free';
  readonly body: Car; readonly driver: Driver; readonly ai: Ai;
  /** lo que le ha pasado a la carroceria, con su hora en la cinta: la repeticion lo ve igual */
  readonly damage: DamageNow; private golpes: Damage;
  phase: Phase = 'menu';
  /** conduce el ordenador (demostracion, pruebas) */
  auto = false;
  /** false = no se guarda ni se lee ningun tiempo (pruebas) */
  counts = true;
  /** segundos y velocidad de la repeticion; 0 = parada */
  playT = 0; playRate = 1;
  /** luces del portico: rojos encendidos y 1 = verde */
  readonly salida: [number, number] = [0, 0];

  private cams: Cameras; private director: Director; private intro = false; private helmet = new Helmet(); private a = newCarState(); private b = newCarState(); private left = 0; readonly tape = new Tape(); private tick = 0; private mode: DriverMode = { analogSteer: false, analogPedals: false, help: .5, gearbox: 'auto' }; private inp = newInput(); private P = centrePoint();
  private count = 0; private total = OTRA_VEZ; private before: Phase = 'drive'; private laps = 0; private verde = 0; private clock = 0; private lapFrom = 0; private lapNow = 0; private nextSplit = 0; private lastS = 0; private top = 0; private best: Mejor | null = null; private wrong = 0; private flip = 0; private stuck = 0; private anchorX = 0; private anchorY = 0; private endT = 0; private rest = 0; private t0 = 0; private evAt = 0; private watch: CameraMode = 'trackside'; private fps = 60;

  constructor(track: Track, settings: Settings = DEFAULT_SETTINGS) {
    this.track = track; this.settings = { ...settings }; this.body = new Car(track); this.body.use(this.settings); this.body.events = this.events; this.broken = this.body.body.broken; const G = this.golpes = new Damage(track); this.damage = { state: G, t: 0 }; G.onEvent = e => { this.events.push(e); }; this.body.body.onTouch = q => { if (this.phase === 'menu') return; if (this.settings.golpes === 'flojos') { q.dv *= FLOJO; q.sx *= FLOJO; q.sy *= FLOJO; q.sz *= FLOJO; } G.touch(q, this.tick / 480, this.body); }; this.driver = new Driver(this.body); this.ai = new Ai(this.body, new Plan(track, PACE, Infinity, this.body)); this.cams = new Cameras(track); this.director = new Director(track); this.view = this.cams.view;
    this.hud = { phase: 'menu', countdown: 0, time: 0, speed: 0, gear: 1, rpm: 0, progress: 0, toGo: track.length, splits: [], best: null, note: null, wrongWay: false, offRoad: false, result: null, fps: 60, penalties: 0, lap: 1, laps: 0, lapTime: 0, lastLap: null, bestLap: null, street: '', limit: 50, soc: 1, range: 0, power: 0, powerMax: 1, regenMax: 1, tc: 0, esc: 0, abs: 0 };
    this.setSettings(settings); this.toMenu(); this.update(0);
  }

  /** Para la azafata de la salida: segundos desde el verde (negativos en la cuenta atras, null sin carrera), si el coche llega a la meta o acaba de cruzarla, y un reloj que no se para mas que en la pausa. */
  readonly salidaReloj: { verde: number | null; meta: boolean; /** segundos desde que el coche entra en los ultimos 150 metros */ desde: number; reloj: number; /** en la portada */ menu: boolean } = { verde: null, meta: false, desde: 0, reloj: 0, menu: true }; private metaEn = 0;
  private azafata(dt: number) {
    const Z = this.salidaReloj, ph = this.phase, s = this.car.s, L = this.track.length; if (ph !== 'pause') Z.reloj += dt; Z.menu = ph === 'menu'; Z.verde = ph === 'menu' || !this.laps ? null : ph === 'replay' ? this.playT - this.t0 : this.count > 0 ? -this.count : this.clock + (ph === 'finish' ? this.endT : 0);
    const antes = Z.meta; Z.meta = Z.verde !== null && Z.verde > 20 && s > this.laps * L - 150 && s < this.laps * L + 220; if (Z.meta && !antes && ph !== 'replay') this.metaEn = Z.verde!; Z.desde = Z.meta ? Math.max(0, Z.verde! - this.metaEn) : 0;
  }

  // ---------------------------------------------------------------- ordenes
  /** A la linea de salida, con cuenta atras. vueltas = 0: paseo libre, sin reloj ni cuenta. */
  start(vueltas = 3) { this.auto = false; if (this.track.libre) vueltas = 0; this.laps = vueltas; if (!vueltas) { this.paseo(); return; } const P = this.track.meta.podio; this.line(CUENTA + (P ? PRESENTA - 2 : 0)); if (P) { const q = this.body.pos; this.planos = presenta(P, { x: q[0], y: q[1], z: P.z - .3 }); } this.intro = true; }
  private planos: Shot[] | null = null;
  /** Conducir sin mas: el coche sale de donde esta, parado y sin reloj. */
  paseo() { this.auto = false; this.laps = 0; this.clear(); if (this.phase !== 'menu') this.aparca(); this.phase = 'drive'; this.count = 0; this.verde = 0; this.cams.jump(); this.input.clear(); }
  /** Otra vez lo mismo. */
  restart() { const auto = this.auto; if (this.laps) { this.line(OTRA_VEZ); this.auto = auto; } else { this.phase = 'countdown'; this.paseo(); this.auto = auto; } }
  /** Conduce el ordenador, desde el sitio s a toda velocidad o desde la salida. */
  demo(s?: number) { if (this.track.libre) { this.paseo(); this.auto = true; this.update(0); return; } this.laps = 0; this.line(OTRA_VEZ); this.auto = true; if (s !== undefined) { this.count = 0; this.phase = 'drive'; this.put(s, this.ai.plan.offset(s), this.ai.plan.speed(s)); } this.update(0); }
  /** El coche quieto en la salida, detras del menu. */
  toMenu() { this.body.drive.charge(.9); this.phase = 'menu'; this.auto = false; this.laps = 0; this.clear(); this.body.body.mend(); this.count = 0; this.aparca(); }
  pause() { if (this.phase === 'drive' || this.phase === 'countdown') { this.before = this.phase; this.phase = 'pause'; this.input.clear(); } }
  resume() { if (this.phase === 'pause') { this.phase = this.before; this.input.clear(); } }
  /** Ver lo que se acaba de conducir. */
  /** Los coches aparcados que un golpe ha movido, en el orden de aparcados de ciudad.pack. */
  get aparcados() { return this.body.body.walls.parked; }
  replay() { if (this.tape.n < 30) return; this.back2 = this.phase === 'finish' ? 'finish' : 'pause'; this.director.plan(this.tape, this.t0); this.phase = 'replay'; this.playT = this.director.first; this.playRate = 1; this.ritmo = null; this.evAt = 0; this.watch = this.track.libre ? 'chase' : 'trackside'; this.cams.jump(); this.input.clear(); }
  endReplay() { if (this.phase !== 'replay') return; this.phase = this.back2; this.save(this.car); this.cams.jump(); }
  private back2: Phase = 'finish';
  /** La repeticion desde la barra de abajo: ir a un segundo de la cinta, ritmo (el mismo otra vez = normal; 0 = parada), otra camara. */
  salta(t: number) { if (this.phase !== 'replay') return; const D = this.director; this.playT = clamp(D.skip(clamp(t, D.first, D.end), false), D.first, D.end); const e = this.tape.events; this.evAt = 0; while (this.evAt < e.length && e[this.evAt].t <= this.playT) this.evAt++; this.cams.jump(); }
  ponRitmo(r: number) { this.ritmo = this.ritmo === r ? null : r; } private ritmo: number | null = null;
  otraCamara() { if (this.phase !== 'replay') return; const W = this.track.libre ? WATCH.slice(1) : WATCH; this.watch = W[(W.indexOf(this.watch) + 1) % W.length]; }
  get pelicula() { return { t: this.playT, desde: this.director.first, hasta: this.director.end, camara: this.watch }; }
  setSettings(s: Settings) { const v = deQuien(this.settings), coche = this.body.p; this.settings = { ...s }; this.weather.rain = s.rain; this.body.use(s); if (coche !== this.body.p) this.ai.plan = new Plan(this.track, PACE, Infinity, this.body); if (v !== deQuien(s) || !this.best) { this.best = this.counts ? leeMejor(deQuien(s)) : null; this.hud.bestLap = this.hud.best = this.best?.vuelta ?? null; } }
  /** Devuelve el coche a la calle, parado (tecla R). En el barrio, a su carril de la calle mas cercana. */
  reset() { const F = this.track.libre; if (F) { const q = this.body.pos, a = this.auto ? ++this.vueltas * 2.4 : 0, l = this.auto ? 40 + 25 * (this.vueltas % 5) : 0 /* el robot, si se atasca, prueba en otra calle */, p = F.alaCalle(q[0] + l * Math.sin(a), q[1] + l * Math.cos(a), this.auto ? NaN : this.body.yaw); if (this.settings.golpes === 'flojos') { this.golpes.clear(); this.body.body.mend(); } this.put(p.y, p.x, 0, p.rumbo); return; } const s = this.body.s, P = this.track.sample(s, this.P); this.put(s, clamp(this.body.d, -P.edgeL + 1.6, P.edgeR - 1.6), 0); }
  /** A dónde se va, si este mundo tiene sitios (el barrio): lista, elige(id), quita(), actual… Cómo se usa, en src/barrio/destinos.ts. */
  get destinos(): Guiado | null { return this.track.libre?.destinos ?? null; }
  /** Tangente de media altura de la imagen: se la dice quien pinta. */
  set open(x: number) { this.cams.open = x; }
  /** A que velocidad corre el mundo: 1, menos en la camara lenta de la repeticion, 0 parado. */
  get flow() { return this.phase === 'replay' ? Math.min(1, Math.abs(this.playRate)) : 1; }

  /** El reloj corre y alguien conduce. (`phase` cambia con la imagen; esto, con el paso de la fisica.) */
  private get driving() { return this.phase === 'drive' || (this.phase === 'countdown' && this.count <= 0); }
  private clear() { this.calle = this.calle0 = 0; this.clock = this.lapFrom = this.t0 = 0; this.lapNow = 0; this.nextSplit = 0; this.top = 0; this.tape.clear(); this.tick = 0; this.golpes.clear(); this.wrong = this.flip = this.stuck = this.rest = this.endT = 0; const h = this.hud; h.splits = []; h.result = null; h.wrongWay = h.offRoad = false; h.time = h.lapTime = 0; h.lastLap = null; }
  private line(count: number) { this.body.drive.charge(.9); this.phase = 'countdown'; this.count = this.total = count; this.intro = false; this.verde = 0; this.clear(); this.body.body.mend(); this.aparca(); this.cams.jump(); this.input.clear(); }
  /** El coche, parado donde espera. */
  private aparca() { const p = espera(this.track); this.put(p.s, p.d, 0, p.rumbo); }
  private put(s: number, d: number, v: number, rumbo = 0) { this.track.libre?.sigue(d, s, 0, 0); this.golpes.lift(this.tick / 480); this.body.place(s, d, rumbo, v); this.driver.reset(); this.ai.reset(); this.robot?.reset(); this.ayuda?.reset(); this.helmet.reset(); this.body.write(this.a); this.body.write(this.b); this.left = 0; this.lastS = this.body.s; this.flip = this.stuck = this.wrong = 0; this.anchorX = this.anchorY = 1e9; this.tape.jump(); this.cams.jump(); }

  // ---------------------------------------------------------------- una imagen
  update(realDt: number) {
    const dt = clamp(realDt, 0, .1), I = this.input, G = this.car; this.events.length = 0; if (realDt > 0) this.fps += (1 / Math.max(realDt, 1e-3) - this.fps) * .05; I.moving = this.phase !== 'countdown' && Math.hypot(G.vx, G.vy) > 1.6; I.reach = reach(this.view.mode); I.low = lowest(this.view.mode, this.cams.open); I.poll(dt); this.commands();
    if (this.phase === 'replay') this.play(dt); else if (this.phase !== 'pause') { this.calle += dt; this.simulate(dt); } const F = this.track.libre; F?.sigue(G.x, G.y, G.vx, G.vy, this.body.body); F?.vive?.(this.body, this.phase === 'pause' ? 0 : dt, this.phase === 'drive', this.mundo ?? 0, this.phase === 'replay'); const tope = this.settings.tope; this.body.drive.top = tope > 0 ? tope / 3.6 : tope < 0 ? this.hud.limit / 3.6 : Infinity;
    // quien pisa un pedal no quiere ver la presentacion entera
    if (this.intro && this.planos && this.phase === 'countdown' && !this.auto && this.total - this.count > .4 && this.total - this.count < PRESENTA && Math.max(I.drive.throttle, I.drive.brake, I.drive.handbrake) > .5) this.count = this.total - PRESENTA;
    const c = this.car, ph = this.phase, film = ph === 'replay', va = this.total - this.count, line = this.intro && ph === 'countdown' && va < (this.planos ? PRESENTA : 2), watch = film ? this.watch : ph === 'menu' ? this.menuCamera : line ? 'trackside' : ph === 'finish' && this.endT > 1.6 ? 'free' : this.camera, V = this.cams;
    V.shot = line ? this.planos ? this.planos[va < PRESENTA / 2 ? 0 : 1] : LINE : film ? this.planos && this.playT < this.t0 + 2.17 ? this.planos[2] : this.planos && c.s > this.laps * this.track.length - 52 && c.s < this.laps * this.track.length + 7 ? this.planos[3] : this.director.at(this.playT).shot : null; V.side = ph === 'menu' || (ph === 'finish' && this.endT > 1.6) ? .36 : 0; V.outside = ph === 'menu'; I.keep = watch === 'free'; V.now = this.damage.t = film ? this.playT : this.tick / 480;
    if (this.phase !== 'pause' || realDt === 0) this.cams.update(c, watch, this.settings, I.look, dt, this.phase === 'pause', film ? this.playRate : 1); this.show(dt); if (this.phase === 'drive' || this.phase === 'countdown') this.shake(dt);
  }

  private commands() {
    const A = this.input.actions, ph = this.phase; if (!A.size) return;
    if (A.has('away')) this.pause(); if (A.has('pause')) { if (ph === 'replay') this.endReplay(); else if (ph === 'pause') this.resume(); else this.pause(); }
    if (A.has('camera')) { if (ph === 'replay') this.otraCamara(); else if (ph === 'drive' || ph === 'countdown') { this.intro = false; if (this.camera === 'chase' && !this.cams.far) this.cams.far = true; else { this.cams.far = false; this.camera = CYCLE[(CYCLE.indexOf(this.camera) + 1) % CYCLE.length]; } } }
    if (A.has('restart') && (ph === 'drive' || ph === 'countdown')) this.restart(); else if (A.has('reset') && ph === 'drive') this.reset(); if (A.has('destino') && ph === 'drive') this.destinos?.otro();
  }

  private listen() { const I = this.input, m = this.mode, i = this.inp, k = I.drive; m.analogSteer = I.analogSteer; m.wheel = I.wheel; m.analogPedals = I.analogPedals; m.help = this.settings.steeringHelp; m.gearbox = this.settings.gearbox; i.steer = k.steer; i.throttle = k.throttle; i.brake = k.brake; i.handbrake = k.handbrake; i.shiftUp ||= k.shiftUp; i.shiftDown ||= k.shiftDown; }

  private simulate(dt: number) {
    const computer = this.phase === 'menu' || this.phase === 'finish' || this.auto, T = this.tape; this.listen();
    this.left += dt; const n = Math.floor(this.left / DT + 1e-6); this.left = Math.max(0, this.left - n * DT);
    const rec = this.steps(n, computer); if (this.settings.golpes === 'flojos') for (const e of this.events) if (e.type === 'hit') e.strength *= .6; if (n > 0) this.save(this.b); lerpCar(this.a, this.b, clamp(this.left / DT, 0, 1), this.car); if (rec) for (const e of this.events) T.events.push({ t: T.seconds, e });
  }

  /** n pasos de la fisica con los mandos como estan. Dice si quedan en la cinta. */
  private steps(n: number, computer: boolean): boolean {
    const B = this.body, m = this.mode, inp = this.inp, T = this.tape, rec = this.phase !== 'menu' && !(this.phase === 'finish' && (this.endT > 12 || this.rest > 1.5)); if (T.full) this.cut();
    for (let i = 0; i < n; i++) {
      if (i === n - 1) this.save(this.a); let c: Controls; const held = this.count > 0 || this.phase === 'menu';
      if (computer) { c = this.quien.step(); if (this.phase === 'finish') { c.throttle = 0; c.brake = Math.max(c.brake, .42); } if (held) { c.brake = 1; c.steer = this.phase === 'menu' ? -.12 : 0; c.throttle = 0; this.ai.hold(); } }
      else { c = this.driver.step(inp, m); if (this.settings.carril && !held) this.mano?.step(c, inp); if (held) { c.brake = 1; c.throttle = 0; } inp.shiftUp = inp.shiftDown = false; }
      this.track.libre?.frena?.(B, c); B.step(c); this.golpes.step(this.tick / 480, B); this.helmet.step(B); this.rules(); if (this.tick++ % (480 / TAPE_HZ) === 0 && rec) { this.save(this.b); T.add(this.b); }
    }
    return rec;
  }
  /** Quien conduce cuando no lo hace nadie: en el circuito, el de las vueltas; en el barrio, el que se pasea por sus calles. */
  /** La ayuda para no salirse, si este mundo la tiene. */
  private get mano(): Ayudante | null { return this.ayuda ??= this.track.libre?.ayuda?.(this.body, this.driver) ?? null; } private ayuda: Ayudante | null = null;
  private get quien(): Conductor { const F = this.track.libre; return F && this.auto && F.piloto ? this.robot ??= F.piloto(this.body) : this.ai; } private robot: Conductor | null = null; private vueltas = 0;
  /** La cinta esta llena: se tira la primera mitad. Un paseo largo se repite desde sus ultimos minutos. */
  private cut() { const t = this.tape.forget(); this.t0 = Math.max(0, this.t0 - t); this.calle0 += t; }
  /** Reloj de lo que pasa en la calle (publico y trafico): cuenta desde que empieza la carrera, y en la repeticion vuelve a pasar lo mismo en el mismo segundo. En el menu no hay. */
  private calle = 0; private calle0 = 0; get mundo(): number | undefined { return this.phase === 'replay' ? this.playT + this.calle0 : this.phase === 'menu' ? undefined : this.calle; }
  private save(o: CarState) { this.body.write(o); o.headYaw = this.helmet.yaw; o.headPitch = this.helmet.pitch; o.headRoll = this.helmet.roll; }

  /** Reloj, vueltas, sectores, sentido contrario; una vez por paso de la fisica. */
  private rules() {
    if (this.phase === 'menu') return; const B = this.body, s = B.s, v = B.speed, L = this.track.length, h = this.hud, libre = this.track.libre; if (this.count > 0) { this.count -= DT; if (this.count <= 0) { this.count = 0; this.verde = 3; this.t0 = this.tape.seconds; } }
    const on = this.driving; if (this.phase === 'finish') { this.endT += DT; this.rest = Math.abs(v) < .5 ? this.rest + DT : 0; }
    if (on) {
      this.clock += DT; this.top = Math.max(this.top, v); const lap = libre ? 0 : Math.floor(s / L), at = this.lapNow;
      // sectores de la vuelta en curso
      if (!libre && this.nextSplit < SECTORES.length && s >= (at + SECTORES[this.nextSplit]) * L && this.lastS < s) { const t = this.clock - this.lapFrom, i = this.nextSplit++, old = this.best?.sectores[i]; h.splits.push({ at: SECTORES[i], time: t, delta: old ? t - old : null }); }
      if (lap > at && this.lastS < s) {                                      // cruza la meta hacia delante
        const over = (s - (at + 1) * L) / Math.max(s - this.lastS, 1e-6) * DT, t = this.clock - over - this.lapFrom, all = this.nextSplit === SECTORES.length; this.lapNow = lap; this.lapFrom = this.clock - over; this.nextSplit = 0;
        if (all) { h.lastLap = t; if (!this.auto && (!this.best || t < this.best.vuelta)) { this.best = { vuelta: t, sectores: h.splits.map(q => q.time), fecha: new Date().toISOString().slice(0, 10) }; if (this.counts) guardaMejor(deQuien(this.settings), this.best); this.mejoro = true; } this.tiempos.push(t); }
        if (this.laps && lap >= this.laps) this.finish(); else h.splits = [];
      } else if (lap < at - 1) { this.lapNow = lap; this.nextSplit = 0; }
    } this.lastS = s;
    // ---- perdido: muy lejos, volcado, o el conductor automatico no consigue salir de un sitio
    const T = this.track, far = libre ? libre.fuera(B.pos[0], B.pos[1]) : Math.abs(B.d) > LEJOS, dx = B.pos[0] - this.anchorX, dy = B.pos[1] - this.anchorY; this.flip = B.R[8] < .35 ? this.flip + DT : 0;
    if (dx * dx + dy * dy > MOVED * MOVED || this.count > 0) { this.anchorX = B.pos[0]; this.anchorY = B.pos[1]; this.stuck = 0; } else if (this.auto && on) this.stuck += DT; if (far || this.flip > 1.6 || this.stuck > STUCK) this.reset();
    if (on) { const P = T.sample(s, this.P), away = Math.abs(turn(P.heading, B.yaw)) > 1.9; this.wrong = away && v > 2 ? this.wrong + DT : 0; h.wrongWay = this.laps > 0 && this.wrong > 1.2; h.offRoad = B.d < -P.edgeL - .4 || B.d > P.edgeR + .4; }
  }
  private tiempos: number[] = []; private mejoro = false;

  private finish() {
    const d = this.driver.out, a = this.ai.out; this.phase = 'finish'; this.endT = 0; this.hud.wrongWay = this.hud.offRoad = false; this.hud.result = { time: this.lapFrom, splits: [...this.tiempos], penalties: 0, best: this.mejoro, previousBest: null, topSpeed: this.top, driver: this.auto ? 'computer' : 'player' };
    if (!this.auto) { this.ai.reset(); a.steer = d.steer; a.throttle = 0; a.brake = d.brake; } this.tiempos = []; this.mejoro = false;
  }

  private play(dt: number) {
    const T = this.tape, D = this.director, k = this.input.drive, old = this.playT, rate = k.steer > .3 ? 4 : k.steer < -.3 ? -4 : k.handbrake > .5 ? 0 : this.ritmo !== null ? this.ritmo : this.watch === 'trackside' ? D.rate(old) : 1, want = clamp(old + dt * rate, D.first, D.end), t = this.playT = clamp(D.skip(want, rate < 0), D.first, D.end); this.playRate = rate; T.at(t, this.car); if (t !== want || T.jumped(old, t)) this.cams.jump();
    if (rate < 0) while (this.evAt > 0 && T.events[this.evAt - 1].t > this.playT) this.evAt--; while (this.evAt < T.events.length && T.events[this.evAt].t <= this.playT) { const q = T.events[this.evAt++]; if (rate > 0 && rate <= 1 && q.t > t - .1) this.events.push(q.e); }
    if (t >= D.end && rate > 0) this.endReplay();
  }

  // ---------------------------------------------------------------- marcador
  private show(dt: number) {
    this.azafata(dt); const h = this.hud, c = this.car, L = this.track.length, replay = this.phase === 'replay', S = this.salida; if (this.phase === 'countdown' && this.count <= 0) this.phase = 'drive'; if (this.phase !== 'pause') this.verde = Math.max(0, this.verde - dt);
    S[0] = this.phase === 'countdown' && this.count < 5 ? clamp(Math.ceil(5.001 - this.count), 0, 5) : this.phase === 'menu' ? 5 : 0; S[1] = this.verde > 0 ? 1 : 0; if (S[1]) S[0] = 5;
    h.phase = this.phase; h.dentro = this.view.mode === 'cockpit'; h.countdown = this.count; h.time = replay ? clamp(this.playT - this.t0, 0, this.clock) : this.clock; h.speed = Math.abs(c.speed); h.gear = c.gear; h.rpm = c.rpm; h.progress = (c.s / L) - Math.floor(c.s / L); h.toGo = L * (1 - h.progress); h.fps = this.fps;
    h.laps = this.laps; h.lap = this.track.libre ? 1 : Math.max(1, Math.floor(c.s / L) + 1); h.lapTime = this.clock - this.lapFrom; h.bestLap = h.best = this.best?.vuelta ?? null; const q = this.track.street(c.s); h.street = q?.name ?? ''; h.limit = q?.limit ?? 50;
    const p = this.body.p; h.soc = c.soc; h.range = c.soc * this.body.p.energy / this.body.p.use; h.power = c.power; h.powerMax = ((p.motors[0]?.power ?? 0) + p.motors[1].power) / 1000; h.regenMax = p.regenPower / 1000; h.tc = c.tc; h.esc = c.esc; h.abs = c.abs;
  }

  private shake(dt: number) {
    let strong = 0, weak = 0; for (const e of this.events) { if (e.type === 'hit' || e.type === 'crunch' || e.type === 'land') strong = Math.max(strong, .25 + .75 * e.strength); if (e.type === 'splash') weak = Math.max(weak, .6 * e.strength); if (e.type === 'scrape') weak = Math.max(weak, .8 * e.strength); }
    const c = this.car, w = c.wheels; let slip = 0; for (let i = 0; i < 4; i++) if (w[i].contact) slip = Math.max(slip, hypot(w[i].slipLong, w[i].slipLat)); weak = Math.max(weak, clamp((slip - 1.5) / 10, 0, .4), c.abs * .25); this.input.rumble(strong, weak, dt);
  }
}
