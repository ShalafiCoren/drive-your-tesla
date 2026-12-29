/** The picture side of the game: canvas, renderer and everything that hangs on it. The game and the still pictures of the film both draw through here. */
import type { HudState, Settings } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import type { Gpu } from '../core/gpu';
import type { Loader } from '../core/loader';
import { Renderer } from '../render/renderer';
import type { FrameInput } from '../render/parts';
import { DashDisplay } from '../ui';
import type { Track } from '../world/track';
import { Game } from '../game/partida';
import { FrameBuilder, type Moment, type Overrides } from './frame';
import { inTurn } from './gate';
import { brief, remember, tryOut } from './guard';
import type { Loading } from './loading';
import type { Preset } from './pace';
import { MUNDO, type Pieza } from '../render/mundo';
import { DENTRO } from '../core/dentro';

const TODAS: Pieza[] = MUNDO.piezas ?? [
  { name: 'ciudad', title: 'La ciudad', load: () => import('../ciudad/ciudad'), cls: 'Ciudad', weight: 4, grupo: 'mundo' },
  { name: 'aparcados', title: 'Los coches aparcados', load: () => import('../ciudad/aparcados'), cls: 'Aparcados', weight: 1, grupo: 'calle' },
  { name: 'azafata', title: 'La mascota', load: () => import('../ciudad/rex'), cls: 'Rex', weight: 1, grupo: 'calle' },
  { name: 'gente', title: 'El público', load: () => import('../ciudad/gente'), cls: 'Gente', weight: 1, grupo: 'calle' },
  { name: 'outside', title: 'El coche', load: () => import('../render/outside'), cls: 'Outside', weight: 1, grupo: 'coche' },
  { name: 'probes', title: 'Los reflejos', load: () => import('../render/probes'), cls: 'Probes', weight: 1, grupo: 'coche' },
  { name: 'fx', title: 'El agua', load: () => import('../render/fx'), cls: 'Effects', weight: 1, grupo: 'coche' },
];

/** En una web, lo que se pone en marcha y lo que entra cuando ya se conduce. En este ordenador, todo de una vez. */
const PARTS = TODAS.filter(p => !DENTRO?.web || !p.luego), LUEGO = TODAS.filter(p => !PARTS.includes(p));

/** Los ficheros grandes, por orden de tamano de la espera: se piden en cuanto se sabe que hay tarjeta. */
const ADELANTO = MUNDO.piezas ? MUNDO.adelanto : ['ciudad/ciudad.pack', 'ciudad/luz.pack', 'veg/veg.pack', 'tesla/exterior.pack', 'tesla/driver.pack', 'ciudad/rex.pack', 'ciudad/gente.pack', 'ciudad/aparcados.pack', 'ciudad/interiores.pack', 'ciudad/letreros.png', 'ciudad/carteles.webp', 'stage/tex.json', 'car/pano.pack'];
/** Marca de que en este navegador cargar todo a la vez no ha ido: se carga pieza a pieza, que dice cual falla y sigue sin ella. */
const EN_FILA = 'tesla.carga-en-fila';

/** Pixels of all pictures of the car, the plants and the light, for the progress. */
const LIGHT = 370e6;

export class Scene {
  readonly R: Renderer; readonly frame: FrameBuilder; readonly dash = new DashDisplay(); private context: GPUCanvasContext;
  /** pixels of the canvas; shape of the window */
  width = 0; height = 0; aspect = 16 / 9; private wantW = 0; private wantH = 0; private wantAt = 0; private box: ResizeObserver | null = null; private device = [0, 0];
  /** the parts by name; parts that were taken out because they are broken or missing */
  readonly parts = new Map<string, any>();
  readonly missing: string[] = [];
  /** nivel con el que se dibuja mientras se carga, en una tarjeta floja; null = el de siempre */ inicio: Preset | null = null;
  /** the display has to be drawn again */
  private stale = true; private probe: Game | null = null;

  constructor(readonly gpu: Gpu, readonly canvas: HTMLCanvasElement, readonly track: Track, over: Overrides, private fixed: { w: number | null; h: number | null }) {
    this.context = canvas.getContext('webgpu')!; this.context.configure({ device: gpu.device, format: gpu.canvasFormat, alphaMode: 'opaque' }); this.R = new Renderer(gpu); this.frame = new FrameBuilder(over);
    // the exact number of pixels that the canvas covers on the screen, also with a zoomed page
    try { this.box = new ResizeObserver(e => { const b = e[0].devicePixelContentBoxSize?.[0]; if (b) { this.device[0] = b.inlineSize; this.device[1] = b.blockSize; } }); this.box.observe(canvas, { box: 'device-pixel-content-box' }); } catch { this.box = null; }
  }

  // ---------------------------------------------------------------- parts
  async load(loader: Loader, loading: Loading, without: string[]) {
    let fila = without.length > 0; try { fila ||= !!sessionStorage.getItem(EN_FILA); } catch { fila = true; } if (fila) return this.enFila(loader, loading, without); const why = await this.deGolpe(loader, loading).catch(e => e instanceof Error ? e.stack ?? e.message : String(e)); if (!why) return;
    console.error('cargar todo a la vez no ha ido, se carga pieza a pieza: ' + brief(why, 600)); sessionStorage.setItem(EN_FILA, '1'); location.reload(); await new Promise(() => { /* la pagina se va */ });
  }
  /** Todo a la vez: los ficheros, la luz con el coche, la ciudad, y la gente de la calle. Dice de que se queja la tarjeta, '' = de nada. */
  private async deGolpe(loader: Loader, loading: Loading): Promise<string> {
    const R = this.R, q = this.gpu.queue; this.probe = new Game(this.track); inTurn(R.textures, q, n => loading.part('La luz', n / LIGHT), this.gpu.floja); loader.adelanta(ADELANTO); const codigo = new Map(PARTS.map(p => [p.name, p.load()])); codigo.forEach(c => c.catch(() => {}));
    const hace = async (n: string) => { const C = (await codigo.get(n)!)[PARTS.find(p => p.name === n)!.cls], p = new C(R, this.track); await p.load(loader); return p; }, luz = loading.run('La luz', 4, async () => { await R.load(loader); this.canvas.width = 320; this.canvas.height = 180; R.resize({ width: 320, height: 180, scale: 1 }); this.width = this.height = this.wantW = this.wantH = 0; });
    // el coche visto de fuera, los reflejos y el agua se enganchan al pintor: van uno detras de otro, en su orden de siempre, y con la luz ya puesta
    const grupo = async (g: Pieza['grupo']) => { for (const p of PARTS) if (p.grupo === g) hechas.set(p.name, await hace(p.name)); }, hechas = new Map<string, any>(), ciudad = grupo('mundo'), calle = grupo('calle'), coche = luz.then(() => grupo('coche')); for (const p of [ciudad, calle, coche]) p.catch(() => {});
    await luz; await (R as { adelanta?(): Promise<void> }).adelanta?.().catch(() => {});
    await loading.run('La ciudad', 4, async () => { await ciudad; await calle; await coche; }); for (const p of PARTS) { const q = hechas.get(p.name); if (typeof q.draw === 'function') R.parts.unshift(q); this.parts.set(p.name, q); } return loading.run('Los reflejos', 1, () => this.test());
  }
  /** Con el juego en marcha: las piezas que faltaban, de una en una. La que falla se queda fuera. */
  async luego(loader: Loader) { for (const p of LUEGO) try { const C = (await p.load())[p.cls], q = new C(this.R, this.track); await q.load(loader); if (typeof q.draw === 'function') this.R.parts.unshift(q); this.parts.set(p.name, q); } catch (e) { this.missing.push(p.name); console.warn(`${p.name}: ${brief(String(e))}`); } }
  /** Pieza a pieza, probando cada una: mas lento, y la que este rota se queda fuera. */
  private async enFila(loader: Loader, loading: Loading, without: string[]) {
    const R = this.R, d = this.gpu.device, had = (n: string) => R.parts.some(p => p.name === n); this.probe = new Game(this.track);
    inTurn(R.textures, d.queue, n => loading.part('La luz', n / LIGHT), this.gpu.floja); await loading.run('La luz', 4, () => R.load(loader)); this.canvas.width = 320; this.canvas.height = 180; R.resize({ width: 320, height: 180, scale: 1 }); this.width = this.height = this.wantW = this.wantH = 0; await this.checkCore(without);
    for (const q of PARTS) {
      if (without.includes(q.name) || had(q.name)) continue;
      await loading.run(q.title, q.weight, async () => {
        const undo = remember(R, R.main, R.car, R.scatter); let gone = false, why = await tryOut(d, async () => { const C = (await q.load())?.[q.cls]; if (!C) { gone = true; throw new Error('no file'); } const p = new C(R, this.track); await p.load(loader).catch((e: unknown) => { gone = /^Error: 404/.test(String(e)); throw e; }); if (typeof p.draw === 'function' && !had(q.name)) R.parts.unshift(p); this.parts.set(q.name, p); });
        why ||= await this.test(); if (!why) return; undo(); this.parts.delete(q.name); this.missing.push(q.name); if (gone) console.warn(`${q.name}: not there yet: ${brief(why)}`); else console.error(`${q.name} is broken and stays out: ${brief(why)}`);
      });
    }
  }
  /** Dos imagenes pequenas detras de la pantalla de carga: el coche parado en la salida, visto desde fuera. Devuelve de que se queja la tarjeta. */
  private async test(): Promise<string> { const P = this.probe; if (!P) return ''; if (this.inicio) this.quality(this.inicio); return tryOut(this.gpu.device, () => { for (let k = 0; k < 2; k++) this.draw(P, P.hud, DEFAULT_SETTINGS, k / 60, 1 / 60, true); }); }
  /** The parts that the renderer loads by itself: film, car, plants. Whichever is broken goes. */
  private async checkCore(without: string[]) {
    const R = this.R, off: Record<string, () => void> = { film: () => { R.useFilm = false; }, plants: () => { const k = R.parts.findIndex(p => p.name === 'plants'); if (k >= 0) R.parts.splice(k, 1); }, car: () => { R.car.car.sets.clear(); R.car.options.hull = false; } }; for (const n of without) off[n]?.();
    let why = await this.test(); if (!why) return; for (const n of ['film', 'plants', 'car']) { const undo = remember(R, R.main, R.car), sets = new Map(R.car.car.sets); off[n](); const now = await this.test(); if (!now) { this.missing.push(n); console.error(`${n} is broken and stays out: ${brief(why)}`); return; } undo(); R.car.options.hull = true; for (const [k, v] of sets) R.car.car.sets.set(k, v); }
    console.error('the picture is broken: ' + brief(why, 800));
  }

  // ---------------------------------------------------------------- picture
  private lod = 1;
  /** How fine everything is that does not belong to the size of the picture. */
  quality(q: Preset) {
    this.lod = q.lod; const p = this.parts.get('probes')?.options, b = this.parts.get('sun')?.beams; if (p) { p.mirror = MUNDO.espejo && q.mirror > 0; if (q.mirror) p.mirrorScale = q.mirror; p.lod = q.mirrorLod; p.reparto = q.cube; } if (b) b.steps = q.beams; const c = this.parts.get('ciudad'), g = this.parts.get('gente'); if (c) c.vuelta = this.track.length; if (g) g.alcance = q.gente ?? 1; this.R.car.options.shadowLod = q.shadowLod;
  }
  /** The picture follows the size of the window; size and scale: see pace.ts. While somebody pulls at the window the old one is stretched. Returns true when the size has changed. */
  fit(maxPixels: number, size: number, scale: number, now: number): boolean {
    const c = this.canvas, cw = c.clientWidth || 1, ch = c.clientHeight || 1, dpr = devicePixelRatio || 1; this.aspect = this.fixed.w && this.fixed.h ? this.fixed.w / this.fixed.h : cw / ch;
    let w = this.fixed.w ?? (this.device[0] && Math.abs(this.device[0] - cw * dpr) < 2 ? this.device[0] : Math.round(cw * dpr)), h = this.fixed.h ?? (this.device[1] && Math.abs(this.device[1] - ch * dpr) < 2 ? this.device[1] : Math.round(ch * dpr));
    if (!this.fixed.w) { const k = Math.min(1, maxPixels / Math.max(w, h), this.gpu.device.limits.maxTextureDimension2D / Math.max(w, h)); w *= k; h *= k; }
    if (Math.abs(w - this.wantW) > .5 || Math.abs(h - this.wantH) > .5) { this.wantAt = this.wantW ? now + 140 : now; this.wantW = w; this.wantH = h; } if (now < this.wantAt) return false;
    w = Math.max(16, Math.round(w * size)); h = Math.max(16, Math.round(h * size)); const changed = w !== this.width || h !== this.height; if (changed) { this.width = c.width = w; this.height = c.height = h; } if (changed || this.R.opt.scale !== scale) this.R.resize({ width: w, height: h, scale }); return changed;
  }

  /** One picture. */
  draw(g: Moment, hud: HudState, st: Settings, time: number, dt: number, calm = false): FrameInput {
    if (this.dash.draw(g.car, hud) || this.stale) { this.R.car.setScreen(this.dash.canvas); this.stale = false; }
    const i = this.frame.build(g, st, time, dt, this.aspect, this.lod, calm); this.R.render(i, this.context.getCurrentTexture().createView()); return i;
  }
  /** A new run or a jump of the car: the glass is as wet as it has to be there, the air behind the car is clear. */
  restart(g: Moment) { this.parts.get('rain')?.restart?.(g.weather.rain, g.car.speed); this.parts.get('fx')?.reset?.(); }
  get wiperPhase(): number | undefined { return this.parts.get('rain')?.wiperPhase; }
  /** Everything that was sent to the graphics card is done. */
  done() { return this.gpu.queue.onSubmittedWorkDone(); }
}
