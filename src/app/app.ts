/**
 * The application: start, loading, one loop, settings, pause, end. docs/app.md describes the whole.
 *
 *   input → Game.update(dt) → cameras, weather → FrameInput → Renderer.render → interface → sound
 */
import type { HudState, Phase, Settings } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { initGpu, Unsupported, type Gpu } from '../core/gpu';
import { mat4 } from '../core/math';
import { Game } from '../game/partida';
import { UI, chosen, loadSettings, saveSettings } from '../ui';
import { Track } from '../world/track';
import { DENTRO, PASEO_EN_INTEGRADAS, TACTIL } from '../core/dentro';
import { LECTOR } from '../core/pack';
import { Files } from './files';
import { Web } from './web';
import { MUNDO } from '../render/mundo';
import type { Moment } from './frame';
import { Loading, nextFrame } from './loading';
import * as Caida from './caida';
import { builtIn, onWindows } from './machine';
import { AHORRO, MINIMO, Pace, PRESETS, price, shares } from './pace';
import type { Params } from './params';
import { Robot } from './robot';
import { Scene } from './scene';
import { Sound } from './sound';
import { Stats } from './stats';

declare global { interface Window { __ready?: boolean; /** milisegundos de la página cuando el coche ya obedece */ __conduce?: number; /** veces seguidas que se ha parado la tarjeta y se ha vuelto solo */ __caidas?: number; __fail?: string; __stats?: any; __frames?: any; __dump?: (which?: string) => Promise<{ w: number; h: number; data: string }>; __regions?: (w?: number) => Promise<{ w: number; h: number; names: string[]; data: string }>; __R?: any; __app?: any } }

/** pixels of the output while the page loads */
const MODERATE = 1920 * 1080;
/** lado largo de la imagen más pequeña, en píxeles: por debajo ya no se lee la calle */
const MENOR = 600;
/** una imagen de las de prueba que pase de aquí, en milisegundos, es de una tarjeta floja aunque no lo pareciera; y las imágenes por segundo por debajo de las que se avisa en la portada */
const LENTA = 60, POCAS = 20;
const NIVELES = ['low', 'medium', 'high', 'ultra'] as const;
/** pictures that are drawn when something has changed while the game stands still: the anti-aliasing needs some to settle */
const SETTLE = 24;

/** El paseo, en una gráfica integrada: todavía no (core/dentro.ts). */
class Todavia extends Error {}

export class App {
  settings: Settings; readonly pace = new Pace(); readonly sound = new Sound(); ui: UI | null = null; gpu!: Gpu; scene!: Scene; track!: Track; stats!: Stats; game: Game | null = null; times: Record<string, number> = {}; readonly files: Files | Web = DENTRO?.web ? new Web('assets/') : new Files('assets/');
  private robot: Robot | null = null; private raf = 0; private last = 0; private lastDraw = 0; private time = 0; private since = 0; private pictures = 0; private settle = SETTLE; private dead = false; private faults = 0; private phase: Phase | '' = ''; private idleMouse = 0; private wake: WakeLockSentinel | null = null; private outside = mat4.create(); /** the look of the damaged car has arrived */ private damaged: Promise<void> = Promise.resolve();

  constructor(readonly canvas: HTMLCanvasElement, readonly p: Params) {
    this.settings = p.ui && !p.test ? loadSettings() : { ...DEFAULT_SETTINGS }; if (p.quality) this.settings.quality = p.quality; if (p.grain !== null) this.settings.grain = p.grain;
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;touch-action:none;outline:none';
    if (!p.ui) document.getElementById('foto')?.remove();      // sin interfaz no hay quien la quite
    if (p.ui) this.ui = new UI(document.body, this.settings, { start: n => this.go(() => this.game?.start(n)), restart: () => this.go(() => this.game?.restart()), resume: () => this.go(() => this.game?.resume()), menu: () => this.game?.toMenu(), replay: () => this.game?.replay(), settings: s => this.use(s), fullscreen: () => this.fullscreen(),
      wrap: (im, acabado) => this.viste(() => this.scene.R.car.setWrap(im, acabado)), pintura: c => void this.viste(() => this.scene.R.car.setPaint(c)), ruedas: q => void this.viste(() => this.scene.R.car.setWheels(q)), girar: (x, y) => this.game?.input.gira(x, y),
      saltar: t => this.game?.salta(t), ritmo: r => this.game?.ponRitmo(r), camara: () => this.game?.otraCamara(), acabar: () => this.game?.endReplay() }, { test: p.test || undefined });
  }

  // ---------------------------------------------------------------- start
  async start() {
    try { await this.load(); this.begin(); setTimeout(() => this.files.tidy(), 3000); void this.despues(); } catch (e) { this.fail(e); }
  }
  /** Lo que no hacía falta para salir, cuando el juego viene de una web: la forma de quien conduce. Se sube a la tarjeta a trozos, uno por imagen, y entra al cambiar de plano. En un móvil, solo si alguien mira dentro del coche; en una tarjeta que ya se ha parado, nunca. */
  private async despues() {
    if (!DENTRO?.web || this.dead || this.minimo) return; const S = this.scene, G = this.game!, dentro = () => G.view.mode === 'cockpit'; LECTOR.enOtroHilo();
    S.R.textures.despacio = { turno: () => new Promise(ok => { this.turnos.push(ok); }), bloques: 2e4 };
    if (MUNDO.conductor) { if (TACTIL) await this.hasta(dentro); await S.R.car.conductor(this.files, () => this.hasta(() => G.view.cut || dentro(), 30e3)).catch(e => console.warn('nadie al volante:', String(e))); }
    await S.luego(this.files); if (!this.gpu.floja) for (const p of S.R.parts as { resto?(): Promise<void> }[]) await p.resto?.().catch(e => console.warn('no ha llegado el resto:', String(e))); S.R.textures.acaba(); this.pace.olvida(); this.settle = SETTLE;
  }
  /** Después de cada imagen se mira si ya toca. tope = milisegundos; pasado ese rato, también. */
  private hasta(ya: () => boolean, tope = 0) { return new Promise<void>(ok => { this.esperan.add({ ya, ok, fin: tope ? performance.now() + tope : Infinity }); }); }
  private esperan = new Set<{ ya: () => boolean; ok: () => void; fin: number }>(); /** trabajos a trozos: uno por imagen, aunque sean varios los que esperan */ private turnos: (() => void)[] = [];
  private reparte(now: number) { this.turnos.shift()?.(); for (const e of this.esperan) if (e.ya() || now > e.fin) { this.esperan.delete(e); e.ok(); } }
  private fail(e: unknown) {
    if (this.dead) return; console.error(e); window.__fail = e instanceof Unsupported ? e.message : e instanceof Error ? e.stack || e.message : String(e); this.stop();
    if (e instanceof Todavia) this.ui?.todavia(e.message); else if (e instanceof Unsupported) this.ui?.unsupported(e.message); else this.ui?.fatal('El juego no ha podido arrancar', /^Error: \d{3} /.test(String(e)) ? DENTRO ? 'Falta una parte del juego. Cárgalo otra vez.' : 'Falta una parte del juego. Cierra la ventana y vuelve a abrirlo.' : String(e instanceof Error ? e.message : e));
  }
  /** La tarjeta se ha parado. Se carga otra vez y se sigue donde se estaba, por lo más bajo; si ya van demasiadas seguidas, se dice. */
  private lost(reason: string) {
    if (this.dead) return; window.__fail = 'device lost: ' + reason; this.stop(); const G = this.game, h = G?.phase, conduce = !!G && (h === 'drive' || h === 'countdown' || h === 'pause');
    if (!this.p.test && Caida.apunta({ conduce, vueltas: conduce ? G!.hud.laps : 0, s: G?.car.s ?? 0, d: G?.car.d ?? 0 })) location.reload(); else this.ui?.deviceLost(reason);
  }
  /** se viene de una caída: dónde se estaba */ private vuelta: Caida.Vuelta | null = null; /** esta tarjeta ya se ha parado: se sale por lo mínimo y de ahí no se sube solo */ private minimo = false;
  /** Después de una caída, el navegador no deja usar la tarjeta durante un par de minutos: se espera. */
  private async tarjeta(): Promise<Gpu> { for (let k = 0; ; k++) try { return await initGpu(r => this.lost(r)); } catch (e) { if (!this.vuelta || !(e instanceof Unsupported) || k > 60) throw e; await new Promise(ok => setTimeout(ok, 2500)); } }
  private reanuda(v: Caida.Vuelta) { const G = this.game!; if (!v.conduce) return; if (v.vueltas) G.start(v.vueltas); else { G.paseo(); if (!MUNDO.libre) this.stand(v.s, v.d); } }      // en el mundo libre no hay metros de circuito: se sale de donde siempre
  private stop() { this.dead = true; cancelAnimationFrame(this.raf); this.sound.hide(true); }

  private async load() {
    const p = this.p, vuelta = this.vuelta = p.test ? null : Caida.vuelta(); window.__caidas = vuelta?.n ?? 0; const loading = new Loading((x, step, detail) => this.ui?.loading(x, vuelta ? 'La tarjeta gráfica se ha parado' : step, vuelta ? 'Vuelvo solo, con menos detalle' : detail), () => this.files.note, () => this.files.online); this.times = loading.times; if (!navigator.gpu) throw new Unsupported('Este navegador no tiene WebGPU.'); const gpu = this.gpu = await this.tarjeta(), loader = this.files, justa = TACTIL || !gpu.bc || !!builtIn(gpu); this.minimo = !p.test && Caida.porLoBajo(justa); gpu.floja = this.pace.floja = justa || this.minimo; gpu.delicada = gpu.floja || /^intel/i.test(gpu.adapter.info.vendor); if (gpu.delicada) gpu.bc = false; if (DENTRO?.web && MUNDO.libre && gpu.delicada && !TACTIL && !PASEO_EN_INTEGRADAS && !/[?&]prueba=integrada/.test(location.search)) throw new Todavia(gpu.name); this.pace.fondo = this.minimo; loader.onProgress = loading.arrived; await loader.init();
    const track = this.track = await loading.run('El circuito', 2, async () => { if (MUNDO.pista) return MUNDO.pista(loader); const a = await loader.pack('ciudad/circuito.pack'), [x, y] = await Promise.all([a.get('x'), a.get('y')]); this.ui?.setTrack(x, y, a.meta.length, 0, a.meta.streets); return Track.from(a); });
    const S = this.scene = new Scene(gpu, this.canvas, track, p, { w: p.w, h: p.h }); if (gpu.floja && !p.test) S.inicio = this.minimo ? MINIMO : AHORRO; if (p.car) S.R.car.car.folder = p.car; this.stats = new Stats(S.R, this.pace); this.hooks();
    await Promise.all([S.load(loader, loading, p.no), p.audio ? loading.tryRun('El sonido', 1, () => this.sound.load(loader)) : null]);
    this.game = new Game(track, this.settings); this.game.counts = !p.test; if (p.cam) this.game.camera = this.game.menuCamera = p.cam; const ap = this.scene.parts.get('aparcados'); if (ap) { const g = this.game; ap.movidos = () => g.aparcados; } this.azafata = this.scene.parts.get('azafata') ?? null; await loading.run('Los sombreadores', 2, () => this.warmUp(x => loading.part('Los sombreadores', x))); this.use(this.settings); loader.release();
  }

  /** Everything that will be drawn is drawn once behind the loading screen: shaders are compiled, textures arrive, buffers get their size. */
  private async warmUp(tell: (done: number) => void) {
    const G = this.game!, S = this.scene, st = this.settings, P = this.pace, justa = !!this.gpu.floja; const baja = () => { st.quality = 'low'; this.ahorro = true; this.ui?.setSettings(st); return this.settleSize(); }, una = () => { G.update(1 / 60); this.time += 1 / 60; S.fit(st.maxPixels, this.first, P.scale, performance.now()); S.draw(G, G.hud, st, this.time, 1 / 60); return S.done(); }; await (justa && this.free ? baja() : this.settleSize()); const places: [number, Settings['quality'] | null, typeof G.camera][] = this.p.test ? [[this.p.s ?? 20, null, 'chase']] : MUNDO.libre ? [[20, null, 'cockpit'], [20, null, 'chase']] : [[20, null, 'chase'], [1200, null, 'chase']];     // en el mundo libre, también desde dentro: así cambiar de cámara no da un tirón
    let n = 0; const steps = places.length + 10; for (const [s, , cam] of places) { tell(n++ / steps); if (MUNDO.libre) G.paseo(); else G.demo(s); G.camera = cam; for (let k = 0; k < 3; k++) await una(); await nextFrame(); if (this.dead) return; }
    // parecía de las buenas y no lo es: con cuidado
    if (!justa && this.free) { const T = S.R.timer; delete T.ms['(gpu)']; await una(); await nextFrame(); if ((T.ms['(gpu)'] ?? 0) > LENTA) { this.gpu.floja = P.floja = true; await baja(); } }
    await this.calibrate(() => tell(n++ / steps)); if (this.dead) return; if (this.gpu.floja) await this.sube(() => tell(n++ / steps)); else { const medido = st.quality; this.choose(); this.preset();
    // un nivel más bajo cuesta menos de lo que se ha medido: se mide otra vez en él. Si en el último no llega a 60 imágenes por segundo, sin la calle del revés en el suelo mojado
    if (this.free && NIVELES.indexOf(st.quality) < NIVELES.indexOf(medido)) { await this.calibrate(() => tell(n++ / steps)); if (this.dead) return; if (st.quality === 'low' && this.pace.halved) { this.ahorro = true; this.preset(); await this.calibrate(() => tell(n++ / steps)); } } } if (this.dead) return;
    G.camera = this.p.cam ?? 'chase'; G.toMenu(); S.restart(G);
    // the pictures in the size that was chosen
    for (let k = 0; k < 3; k++) { G.update(1 / 60); this.time += 1 / 60; S.fit(st.maxPixels, this.pace.size, this.pace.scale, performance.now()); S.draw(G, G.hud, this.settings, this.time, 1 / 60); await S.done(); }
  }
  /** Una tarjeta floja sale por lo más bajo. Si lo medido dice que cabe con holgura, se le pone la calle del revés en el suelo mojado y se mide otra vez; si con ella no llega a 60, fuera. */
  private async sube(tell: () => void) { const P = this.pace; if (this.free && !this.minimo && P.fits(PRESETS.low, .5, 1.45)) { this.ahorro = false; this.preset(); await this.calibrate(tell); if (!P.halved || this.dead) return; this.ahorro = true; this.preset(); await this.calibrate(tell); } else this.preset(); }
  private async settleSize() {
    this.pace.fixed = this.p.scale; this.pace.hz = this.p.hz; this.preset(); await nextFrame(); const S = this.scene, c = S.canvas, k = devicePixelRatio || 1, side = Math.max(c.clientWidth, c.clientHeight) * k, seen = Math.min(1, this.settings.maxPixels / side); this.first = this.p.w || this.pace.fixed !== null ? 1 : Math.min(1, Math.sqrt(MODERATE / Math.max(1, c.clientWidth * c.clientHeight * k * k * seen * seen))) * (this.minimo ? .35 : this.gpu.floja ? .4 : 1); S.fit(this.settings.maxPixels, this.first, this.pace.scale, performance.now());
  }
  /** size of the output while loading: the full size of a large window would need a gigabyte only for the measurement */
  private first = 1;
  /** ?w= &h= ask for exactly this size */
  private preset(gently = false) {
    const a = PRESETS[this.settings.quality], q = this.minimo ? MINIMO : this.ahorro && this.settings.quality === 'low' ? AHORRO : this.gpu.floja ? { ...a, size: PRESETS.low.size, scale: [PRESETS.low.scale[0], a.scale[1]] as [number, number], cube: Math.max(a.cube, PRESETS.low.cube) } : a, c = this.canvas, side = Math.min(Math.max(c.clientWidth, c.clientHeight) * (devicePixelRatio || 1), this.settings.maxPixels) || 1920;
    this.pace.use({ ...q, size: this.p.w ? 1 : Math.min(1, Math.max(q.size, MENOR / side)) }, gently); this.scene.quality(q);
  }
  /** lo último que se puede quitar: el espejo del suelo */ private ahorro = false;

  /** What does the picture cost on this machine? Three sizes, a third of a second each. The car stands at the start line and the camera sits in it: what the player sees first. */
  private async calibrate(tell: () => void) {
    const P = this.pace, G = this.game!, S = this.scene, T = S.R.timer, st = this.settings, lo = .6; if (P.fixed !== null) return; G.start(MUNDO.libre ? 0 : 3); G.camera = 'chase'; S.restart(G);
    // the quarter of the quickest pictures: other programs can only make them slower
    const time = async (size: number, scale: number) => {
      tell();
      const one = () => { G.update(1 / 60); this.time += 1 / 60; S.fit(st.maxPixels, size, scale, performance.now()); S.draw(G, G.hud, st, this.time, 1 / 60); return S.done(); }, list: number[] = [], t0 = performance.now(); for (let k = 0; k < 4; k++) await one();
      for (let n = 0; n < 20 && (n < 6 || performance.now() - t0 < 350); n++) { delete T.ms['(gpu)']; const t1 = performance.now(); await one(); const wall = performance.now() - t1; if (T.ms['(gpu)'] === undefined) await new Promise(r => setTimeout(r)); list.push(T.ms['(gpu)'] ?? wall); } await nextFrame(); return list.sort((x, y) => x - y)[list.length >> 2];
    };
    // the small size tells what does not depend on the number of pixels
    const Z = this.first, small = Z * .35, a = await time(Z, 1), b = await time(Z, lo), c = this.p.w ? b * .3 : await time(small, lo); if (this.dead) return; P.learn(shares(a, b, c, Z, this.p.w ? 0 : small, lo));
  }
  /** As long as nobody has chosen the graphics: the finest preset that reaches 60 pictures a second with something to spare, all pixels of a large display when that costs little. */
  private choose() {
    if (!this.free || this.gpu.floja) return; const P = this.pace, S = this.scene, side = Math.max(S.canvas.clientWidth, S.canvas.clientHeight) * devicePixelRatio, full = side > 2600 ? 3840 : 2560, grow = Math.max(1, Math.min(side, full) / Math.min(side, 2560)), s = this.settings;
    if (P.fits(PRESETS.ultra, .9, 1.6, grow)) { s.quality = 'ultra'; s.maxPixels = full; } else s.quality = P.fits(PRESETS.high, .55) ? 'high' : P.fits(PRESETS.medium, .5, .85) ? 'medium' : 'low'; this.ui?.setSettings(s);
  }
  private get free() { return !(this.p.test || this.p.quality || this.pace.fixed !== null || chosen()); }
  /** During a drive: the machine was busy when it was measured and can do more now. */
  private finer() {
    const P = this.pace, all = NIVELES, fits = [() => true, () => P.fits(PRESETS.medium, .5, .85), () => P.fits(PRESETS.high, .55), () => P.fits(PRESETS.ultra, .9, 1.6)], now = all.indexOf(this.settings.quality); if (!this.free || this.minimo || performance.now() < this.otraVez) return;
    if (this.ahorro && P.fits(PRESETS.low, .5, 1.3)) { this.ahorro = false; this.preset(true); }
    for (let k = 3; k > now; k--) if (fits[k]()) { this.ahorro = false; this.settings.quality = all[k]; this.ui?.setSettings(this.settings); this.preset(true); return; }
  }

  /** Conduciendo: con lo más basto de este nivel sigue sin llegar. Baja uno, y en el último quita el espejo del suelo. Para volver a subir hay que esperar, y más cada vez que ha habido que bajar: así no va y viene. */
  private coarser() {
    const now = NIVELES.indexOf(this.settings.quality); this.pace.tired = false; if (!this.free) return; if (now > 0) { this.settings.quality = NIVELES[now - 1]; this.ui?.setSettings(this.settings); } else if (!this.ahorro) this.ahorro = true; else return;
    this.otraVez = performance.now() + this.espera; this.espera *= 3; this.preset(true);
  }
  private otraVez = 0; private espera = 60e3;

  private begin() {
    const p = this.p, G = this.game; if (this.dead) return;
    if (G) {
      G.input.attach(window, this.canvas); const unlock = () => this.sound.unlock(); for (const e of ['keydown', 'pointerdown', 'touchend']) addEventListener(e, unlock, true); if (p.test) unlock();
      addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !this.ui?.modal) this.fullscreen(); }); document.addEventListener('visibilitychange', () => { this.sound.hide(document.hidden); this.pace.fresh(); this.last = 0; this.keepAwake(); }); addEventListener('blur', () => { if (!this.p.test && !G.input.analogSteer && !G.input.analogPedals) G.pause(); }); addEventListener('pointermove', () => { this.idleMouse = 0; });
      if (p.auto) G.demo(p.s ?? undefined); else if (p.s !== null) { G.demo(p.s); G.auto = false; this.stand(p.s); } else if (p.keys) G.paseo(); if (p.keys) this.robot = new Robot(p.keys); this.ui?.conGrafica(onWindows() ? builtIn(this.gpu) : null); const da = this.pace.alcanza; if (da && da < POCAS) this.ui?.noLlega(Math.round(da)); this.ui?.ready(); if (this.vuelta) { this.reanuda(this.vuelta); this.ui?.haVuelto(); }
    }
    this.raf = requestAnimationFrame(this.tick);
  }
  /** The car stands on the road at s, engine running, nobody drives. */
  private stand(s: number, d?: number) { const G = this.game!, P = this.track.sample(s); G.body.place(s, d ?? (P.lineD || 2.6), 0, 0); for (let k = 0; k < 90; k++) G.update(1 / 60); }

  // ---------------------------------------------------------------- the loop
  /** pictures that were sent to the graphics card and are not finished */
  private flying = 0; private landed = () => { this.flying--; };
  private sent() { this.flying++; this.gpu.queue.onSubmittedWorkDone().then(this.landed, this.landed); }
  private tick = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.tick); if (!this.pace.refresh(now, this.flying)) return;
    try { this.drawGame(now); this.faults = 0; if (this.turnos.length || this.esperan.size) this.reparte(performance.now()); } catch (e) { if (++this.faults === 1) console.error(e); if (this.faults > 20) this.fail(e); }
  };

  private drawGame(now: number) {
    const G = this.game!, S = this.scene, p = this.p, t0 = performance.now(), real = this.last ? now - this.last : 1000 / 60; this.last = now; const dt = p.step ? 1 / p.step : Math.min(this.pace.smooth(real), 100) / 1000; this.since += dt; this.robot?.update(this.since);
    G.input.enabled = !this.ui?.modal; G.input.cruceta = !this.ui?.usaCruceta; const hudKey = G.input.actions; G.update(dt); if (this.azafata) { const m = this.moment(G).view.matrix; this.azafata.carrera(G.salidaReloj, G.car, [m[12], m[13], m[14]]); } if (hudKey.has('hud')) this.toggleHud(); const h: HudState = G.hud; if (h.phase !== this.phase) this.enter(h.phase); this.ui?.update(h, G.playRate, h.phase === 'replay' ? G.pelicula : undefined); if (p.audio) this.sound.update(G, h, dt, G.flow === 0, S.wiperPhase, this.time); this.mouse(dt);
    const sized = S.fit(this.settings.maxPixels, this.pace.size, this.pace.scale, now); if (sized) this.settle = SETTLE;
    // in the pause the picture stays as it is; it is drawn again only when something has changed
    const paused = h.phase === 'pause'; if (paused && this.settle <= 0) { this.lastDraw = 0; if (p.stats) this.stats.show(now); return; } if (paused) this.settle--; const step = paused ? 0 : dt * G.flow; this.time += step; S.frame.flow = G.flow;
    G.open = S.draw(this.moment(G), h, this.settings, this.time, step).tanY; this.sent(); if (!this.obedece && h.phase === 'drive' && !G.auto && !this.ui?.modal) { this.obedece = true; void S.done().then(() => { window.__conduce = performance.now(); performance.mark('conduce'); }); } const cpu = performance.now() - t0, ms = this.lastDraw ? now - this.lastDraw : real; this.lastDraw = now; const T = S.R.timer.ms, gpu = T['(gpu)'] ?? 0; this.stats.add(ms, cpu, gpu, G.car.s);
    if (!paused) { this.pace.step(gpu, ms, now, h.phase === 'menu' || h.phase === 'finish' || h.phase === 'countdown' || G.view.cut, h.phase === 'replay' ? 'replay' : G.view.mode === 'free' || G.view.mode === 'trackside' ? 'outside' : 'seat'); if (this.pace.relearn()) this.finer(); if (this.pace.tired) this.coarser(); this.slow(ms); } if (p.stats) this.stats.show(now, `${h.phase} s ${G.car.s.toFixed(1)}  d ${G.car.d.toFixed(2)}  ${(G.car.speed * 3.6).toFixed(0)} km/h`); if (++this.pictures === p.frames) this.ready();
  }

  /** ?out=200&dist=6&up=1.6: another camera, degrees around the car (0 = in front of it) */
  private moment(g: Moment): Moment {
    const p = this.p; if (p.out === null) return g; const c = g.car, a = p.out * Math.PI / 180 + c.yaw, x = c.x + Math.sin(a) * p.dist, y = c.y + Math.cos(a) * p.dist, z = c.z + p.up; mat4.lookAlong(this.outside, [x, y, z], [c.x - x, c.y - y, c.z + .6 - z], [0, 0, 1]); return { mundo: g.mundo, car: g.car, events: g.events, weather: g.weather, damage: g.damage, salida: g.salida, view: { mode: 'free', matrix: this.outside, fov: g.view.fov, inCar: null, car: g.view.car, cut: g.view.cut } };
  }

  /** ya se ha pintado una imagen con el coche en manos de quien juega */ private obedece = false;

  private ready() { this.damaged.then(() => this.scene.done()).then(nextFrame).then(() => { window.__ready = true; }); }

  // ---------------------------------------------------------------- changes
  private go(f: () => void) { f(); this.canvas.focus?.(); this.sound.unlock(); this.keepAwake(); }
  private enter(ph: Phase) { const old = this.phase; this.phase = ph; if (ph === 'pause') this.settle = SETTLE; if (old === 'pause') { this.pace.fresh(); this.lastDraw = 0; } else if (ph === 'countdown' || ph === 'replay' || ph === 'menu') this.scene.restart(this.game!); this.keepAwake(); }
  /** New settings, also while driving. */
  use(s: Settings) { if (this.minimo && chosen() && s.quality !== this.settings.quality) { this.minimo = this.pace.fondo = false; Caida.olvida(); } this.settings = { ...s }; if (this.p.grain !== null) this.settings.grain = this.p.grain; this.preset(); this.game?.setSettings(this.settings); this.sound.settings(this.settings); this.settle = SETTLE; }
  /** Cambia algo del coche: con el juego en pausa, la imagen se pinta otra vez. */
  private viste(f: () => unknown) { const r = f(); this.settle = SETTLE; return r; }
  private toggleHud() { const s = { ...this.settings, hud: !this.settings.hud }; this.settings = s; this.ui?.setSettings(s); saveSettings(s); this.game?.setSettings(s); }
  private fullscreen() { const d = document, nav = navigator as any; if (d.fullscreenElement) { nav.keyboard?.unlock?.(); d.exitFullscreen().catch(() => {}); } else d.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => nav.keyboard?.lock?.(['Escape'])).catch(() => {}); }
  /** The mouse pointer goes away while driving. */
  private mouse(dt: number) { const hide = !this.ui?.modal && (this.idleMouse += dt) > 1.5; const c = hide ? 'none' : ''; if (this.canvas.style.cursor !== c) this.canvas.style.cursor = c; }
  /** The screen must not go dark while somebody drives with a gamepad. */
  private keepAwake() { const want = !document.hidden && (this.phase === 'drive' || this.phase === 'countdown' || this.phase === 'replay'); if (want && !this.wake) navigator.wakeLock?.request('screen').then(w => { this.wake = w; w.addEventListener('release', () => { this.wake = null; }); }).catch(() => {}); else if (!want && this.wake) { this.wake.release().catch(() => {}); this.wake = null; } }

  /** Six seconds of slow pictures, or of the coarsest preset: perhaps the wrong graphics card is at work. Told once. */
  private slow(ms: number) { const P = this.pace; if (this.told || !P.live || this.phase !== 'drive') return; this.slowFor = P.struggling || this.free && this.settings.quality === 'low' ? this.slowFor + ms : Math.max(0, this.slowFor - ms); if (this.slowFor < 6000) return; this.told = true; const name = onWindows() ? builtIn(this.gpu) : null; if (name) this.ui?.slowGpu(name); }
  private told = false; private slowFor = 0;
  /** la azafata de la salida, si ha cargado */ private azafata: { carrera(r: unknown, coche: unknown, camara: number[]): void } | null = null;

  /** For tests and tools. */
  private hooks() { Object.defineProperty(window, '__stats', { configurable: true, get: () => this.stats.summary }); Object.defineProperty(window, '__frames', { configurable: true, get: () => this.stats.last }); window.__dump = which => this.stats.dump(which); window.__R = this.scene.R; window.__app = this; }
}
