/** El circuito urbano en números: línea central cerrada, el suelo bajo las ruedas, los objetos sólidos y los muros.
 *  TypeScript sin WebGPU: corre igual en el navegador y en Node. Datos: ciudad/circuito.pack (los hace pipeline/ciudad/circuito.py).
 *
 *    const track = await Track.load('assets/ciudad/');          // navegador
 *    const track = await Track.from(pack);                      // en cualquier sitio, con el paquete ya leído
 *    const track = Track.linea(puntos, opciones);               // pistas de prueba sin datos (recta, círculo, 8…)
 *
 *  Coordenadas de pista: s = metros por la línea central, d = metros a su derecha. Mundo: X este, Y norte, Z arriba; rumbo 0 = +Y, horario positivo.
 *  En un circuito cerrado s no se corta en la meta: sigue creciendo (vuelta 2 = de length a 2·length) y todas las funciones aceptan cualquier s. vuelta = Math.floor(s / length).
 *  Toda función que devuelve un objeto admite un último argumento `out` donde escribir; con él no se reserva memoria.
 *
 *  Viene del Track de RallyBench (Matthew Abides, MIT): misma forma, otro trazado. */
import type { Pack } from '../core/pack.ts';
import type { Car, Controls } from '../physics/car.ts';
import type { Collider } from '../physics/collide.ts';
import type { Driver } from '../physics/driver.ts';
import { cos, sin } from '../physics/num.ts';
import type { DriveInput } from '../types.ts';

/** Un punto de la línea central. */
export interface CentrePoint {
  s: number;
  x: number; y: number; z: number;
  /** sigue creciendo o bajando de vuelta en vuelta, sin saltos */
  heading: number;
  /** dz/ds, + = cuesta arriba */
  slope: number;
  /** 1/m, + = a la derecha */
  curvature: number;
  /** peralte, + = cae a la derecha */
  bank: number;
  /** media anchura del asfalto a izquierda y derecha, hasta el bordillo, las dos positivas */
  edgeL: number; edgeR: number;
  /** 0 = túnel … 1 = cielo abierto */
  open: number;
  /** trazada: desplazamiento d y velocidad en m/s */
  lineD: number; lineV: number;
}
export interface StagePoint { s: number; d: number }
export interface Vec3 { x: number; y: number; z: number }
/** Lo que hay en el suelo: agua en metros, tierra suelta 0…1, 0 = asfalto … 1 = blando, y `kind`: 0 asfalto, 1 pintura, 2 acera, 3 piano */
export interface SurfacePoint { water: number; dirt: number; soft: number; patch: number; kind: number }

export type SolidKind = 'fixed' | 'breaks' | 'bends';
/** Un cilindro de pie. fixed = para el coche (farola, árbol, semáforo); breaks = se lleva por delante (papelera, valla, señal, cono), con su masa en kg; bends = seto, solo frena. */
export interface Solid { index: number; x: number; y: number; r: number; /** z de su parte alta */ top: number; type: string; kind: SolidKind; mass: number }
/** Una pared recta de pie, de (x0, y0) a (x1, y1); (nx, ny) = normal hacia el lado por el que circula el coche. muro = hormigón; valla = barrera que cede un poco; fachada = edificio; coche = aparcado. */
export type WallKind = 'muro' | 'valla' | 'fachada' | 'coche';
export interface Wall { index: number; x0: number; y0: number; x1: number; y1: number; nx: number; ny: number; /** z de su parte alta */ top: number; kind: WallKind }

/** Lo que hay en la punta de un muro: 1 = suelta, 2 = pico con el muro `next`, 0 = nada (unión seguida, rincón). La cuenta la explica walls.ts. */
export interface Punta { what: number; next: Wall | null }
/** Un sitio de la calle donde dejar el coche; rumbo en radianes, 0 = norte, horario. */
export interface Sitio { x: number; y: number; rumbo: number }
/** Alguien que lleva el coche solo: un paso de la física, y empezar de nuevo donde esté el coche. */
export interface Conductor { step(): Controls; reset(): void; hold?(): void }
/** Quien pone una mano en el volante de otro: corrige los mandos que salen de las manos de quien conduce. */
export interface Ayudante { step(c: Controls, inp: DriveInput): void; reset(): void }
/** Un sitio al que se puede ir. rumbo en radianes: hacia dónde se deja el coche. */
export interface Lugar { id: string; nombre: string; tipo: string; calle: string; x: number; y: number; rumbo: number }
/** El sitio elegido, al día en cada imagen. metros = los que quedan por la calle; giro = lo siguiente que hay que hacer, y faltan = metros hasta hacerlo. */
export interface Destino { id: string; nombre: string; tipo: string; metros: number; giro: 'recto' | 'izquierda' | 'derecha' | 'vuelta' | 'aqui'; faltan: number }
/** Se acaba de llegar; hace = segundos. */
export interface Llegada { id: string; nombre: string; tipo: string; hace: number }
/** La flecha que va por delante: el centro (x, y) y la altura de su parte más baja, m; hacia dónde mira su cola y cuánto se dobla hasta la punta, rad (+ = a la derecha); 1 = apunta al suelo; 0 … 1 lo que se ve; segundos desde que ha saltado de sitio, hacia cero. */
export interface Flecha { x: number; y: number; z: number; a: number; dobla: number; baja: number; ve: number; salto: number }
/** A dónde se va (src/barrio/destinos.ts, que cuenta cómo se usa). */
export interface Guiado {
  readonly lista: readonly Lugar[]; readonly actual: Destino | null; readonly llegada: Llegada | null; /** sube la batería */ readonly cargando: boolean; readonly flecha: Flecha;
  elige(id: string): boolean; quita(): void; /** el siguiente; otra vez, ninguno */ otro(): void;
  /** una vez por imagen; conduce = hay alguien al volante y el reloj corre */ sigue(car: Car, dt: number, conduce: boolean): void; /** el sonido que toca ahora */ toque(): 'sitio' | 'elige' | 'quita' | null;
}
/** Un mundo sin circuito (src/barrio/suelo.ts): se va por donde se quiere. Ahí s es la Y del mundo y d la X, y no significan nada más. */
export interface Libre {
  /** donde espera el coche */ inicio: Sitio;
  /** una vez por imagen: por dónde va el coche, m y m/s, y contra qué ha chocado hasta ahora */ sigue(x: number, y: number, vx: number, vy: number, golpes?: Collider): void;
  /** el carril más cercano; con yaw, en el sentido que llevaba */ alaCalle(x: number, y: number, yaw?: number): Sitio;
  /** una vez por imagen, detrás de `sigue`: lo que se mueve solo (coches que circulan, la guía de los sitios). dt = 0 en la pausa; conduce = hay alguien al volante y el reloj corre; mundo = reloj de lo que pasa en la calle; cinta = se está viendo la repetición */ vive?(car: Car, dt: number, conduce: boolean, mundo: number, cinta: boolean): void;
  /** hacia dónde va la calle para quien la lleva con ese rumbo; NaN = no va por ninguna */ guia(yaw: number): number;
  /** fuera del mapa */ fuera(x: number, y: number): boolean; /** ya hay suelo cargado ahí */ lista(x: number, y: number): boolean;
  /** un paso de la física, con los mandos ya decididos: los suaviza si aún no ha llegado el suelo de delante */ frena?(car: Car, c: Controls): void; /** se está esperando a que llegue */ readonly cargando?: boolean;
  /** quien se pasea solo por sus calles */ piloto?(car: Car): Conductor; /** la mano floja que ayuda a no salirse */ ayuda?(car: Car, manos: Driver): Ayudante;
  /** los sitios a los que se puede ir y la flecha que los enseña */ readonly destinos?: Guiado | null;
  /** qué parte del camino entre dos puntos está libre de paredes más altas que z */ hueco(x0: number, y0: number, x1: number, y1: number, z: number): number;
}

export interface Street { name: string; s0: number; s1: number; /** km/h de la señal */ limit: number }
interface GridMeta { ds: number; d0: number; dd: number; ns: number; nd: number }
export interface TrackMeta {
  length: number; ds: number; n: number; closed: boolean;
  /** s de la línea de salida y meta, y la casilla del coche antes de ella */
  start: number; grid: number;
  /** altura del bordillo y anchura de su cara, m */
  curb: number; curbW: number;
  /** milimetros de agua en toda la calzada, si no hay mapa */ water?: number;
  /** donde espera la azafata: sitio, altura del suelo y rumbo al que mira, grados */ podio?: { x: number; y: number; z: number; mira: number };
  surf: (GridMeta & { waterUnit: number }) | null;
  /** s de la línea central más cercana en una rejilla del mundo */
  sdmap: { x0: number; y0: number; step: number; w: number; h: number; sUnit: number } | null;
  solidInfo: { name: string; kind: SolidKind; mass: number }[]; wallInfo: WallKind[]; streets: Street[];
}
/** Compatibilidad con las herramientas del original: aquí no hay película. */
export interface RunMeta { shots: Record<string, any> }

const CELL = 4, TAU = 2 * Math.PI;
export const centrePoint = (): CentrePoint => ({ s: 0, x: 0, y: 0, z: 0, heading: 0, slope: 0, curvature: 0, bank: 0, edgeL: 0, edgeR: 0, open: 1, lineD: 0, lineV: 0 });
export const surfacePoint = (): SurfacePoint => ({ water: 0, dirt: 0, soft: 0, patch: 0, kind: 0 });
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

type Arrays = Record<string, any>;
/** Piano (bordillo de carreras a ras de calzada, dentro del borde): sube PIANO m en su anchura y lleva dientes de RESALTE m cada DIENTE m. */
const PIANO = .035, DIENTE = .5, RESALTE = .012;

export class Track {
  readonly meta: TrackMeta; readonly runMeta: RunMeta | null = null; readonly runTime = 0;
  /** metros de una vuelta (o de la pista de prueba, si no es cerrada) */
  readonly length: number; readonly closed: boolean;
  readonly solids: Solid[] = []; readonly walls: Wall[] = [];
  static last: Track | null = null;
  /** null = un circuito, que es lo de siempre */ readonly libre: Libre | null = null;
  /** Lo que hay en la punta e (0 = principio, 1 = final) de un muro, si alguien lo trae ya contado. */ punta?(w: Wall, e: number): Punta;

  private ds: number; private n: number; private turn = 0;
  private X: Float32Array; private Y: Float32Array; private Z: Float32Array; private H: Float32Array; private K: Float32Array; private B: Float32Array;
  private EL: Float32Array; private ER: Float32Array; private OP: Float32Array; private LD: Float32Array; private LV: Float32Array; private PL: Float32Array; private PR: Float32Array;
  private surf: Uint8Array | null; private map: Uint16Array | null;
  private solidCells: Cells; private wallCells: Cells; private rMax = 0;

  constructor(meta: TrackMeta, a: Arrays) {
    this.meta = meta; this.length = meta.length; this.closed = meta.closed; this.ds = meta.ds; this.n = a.x.length; const zero = () => new Float32Array(this.n);
    this.X = a.x; this.Y = a.y; this.Z = a.z ?? zero(); this.H = a.head; this.K = a.k; this.B = a.bank ?? zero(); this.EL = a.edgeL; this.ER = a.edgeR; this.OP = a.open ?? zero().fill(1); this.LD = a.line_d ?? zero(); this.LV = a.line_v ?? zero().fill(20); this.PL = a.pianoL ?? zero(); this.PR = a.pianoR ?? zero();
    this.surf = a.surf ?? null; this.map = a.smap ?? null; if (this.closed) this.turn = Math.round((this.H[this.n - 1] - this.H[0]) / TAU) * TAU;
    const so: Float32Array = a.solids ?? new Float32Array(0), wa: Float32Array = a.walls ?? new Float32Array(0);
    for (let i = 0; i < so.length / 5; i++) { const o = i * 5, t = meta.solidInfo[so[o + 4]]; this.solids.push({ index: i, x: so[o], y: so[o + 1], r: so[o + 2], top: so[o + 3], type: t.name, kind: t.kind, mass: t.mass }); this.rMax = Math.max(this.rMax, so[o + 2]); }
    // muros: x0 y0 x1 y1 alto tipo; el lado libre queda a la derecha de quien va de 0 a 1
    for (let i = 0; i < wa.length / 6; i++) { const o = i * 6, dx = wa[o + 2] - wa[o], dy = wa[o + 3] - wa[o + 1], l = Math.hypot(dx, dy) || 1; this.walls.push({ index: i, x0: wa[o], y0: wa[o + 1], x1: wa[o + 2], y1: wa[o + 3], nx: dy / l, ny: -dx / l, top: wa[o + 4], kind: meta.wallInfo[wa[o + 5]] }); }
    this.solidCells = new Cells(this.solids.map(q => [q.x, q.y, q.x, q.y])); this.wallCells = new Cells(this.walls.map(w => [Math.min(w.x0, w.x1), Math.min(w.y0, w.y1), Math.max(w.x0, w.x1), Math.max(w.y0, w.y1)])); Track.last = this;
  }

  static async from(p: Pack<TrackMeta>, _run?: unknown): Promise<Track> { const k = Object.keys(p.entries), v = await Promise.all(k.map(q => p.get(q))); const t = new Track(p.meta, Object.fromEntries(k.map((q, i) => [q, v[i]]))); t.film = (p.meta.water ?? 0) / 1000; return t; }
  static async load(base = 'assets/ciudad/'): Promise<Track> { const { loadPack } = await import('../core/pack.ts'); return Track.from(await loadPack<TrackMeta>(base + 'circuito.pack')); }

  /** Pista de prueba sin datos: tramos [metros, curvatura en 1/m]. Recta de 2 km: Track.linea([[2000, 0]]). Círculo de 50 m de radio: Track.linea([[Math.PI * 100, 1 / 50]], { closed: true }). walls: [x0, y0, x1, y1, alto, tipo 0…3]; solids: [x, y, radio, alto, tipo 0 farola | 1 papelera]. */
  static linea(tramos: [number, number][], o: { width?: number; closed?: boolean; water?: number; walls?: number[][]; solids?: number[][]; ds?: number } = {}): Track {
    const ds = o.ds ?? .25, L = tramos.reduce((s, t) => s + t[0], 0), n = Math.round(L / ds) + 1, step = L / (n - 1), f = () => new Float32Array(n), x = f(), y = f(), head = f(), k = f(), w = o.width ?? 10; let q = 0, left = tramos[0][0], X = 0, Y = 0, H = 0;
    for (let i = 0; i < n; i++) { x[i] = X; y[i] = Y; head[i] = H; k[i] = tramos[q][1]; const h = H + tramos[q][1] * step / 2; X += Math.sin(h) * step; Y += Math.cos(h) * step; H += tramos[q][1] * step; left -= step; if (left < step / 2 && q < tramos.length - 1) left += tramos[++q][0]; }
    const info: TrackMeta = { length: L, ds: step, n, closed: !!o.closed, start: 0, grid: 0, curb: .14, curbW: .12, surf: null, sdmap: null, solidInfo: [{ name: 'farola', kind: 'fixed', mass: 0 }, { name: 'papelera', kind: 'breaks', mass: 12 }], wallInfo: ['muro', 'valla', 'fachada', 'coche'], streets: [] };
    const t = new Track(info, { x, y, head, k, edgeL: f().fill(w / 2), edgeR: f().fill(w / 2), solids: new Float32Array((o.solids ?? []).flat()), walls: new Float32Array((o.walls ?? []).flat()) }); t.film = o.water ?? 0; return t;
  }
  /** solo en las pistas de prueba: agua en metros por todas partes */
  film = 0;

  // ---------------------------------------------------------------- línea central
  private laps = 0;
  /** s dentro de una vuelta; las vueltas que se quitan quedan en `laps`. */
  private fold(s: number): number { if (!this.closed) { this.laps = 0; return s; } const k = Math.floor(s / this.length); this.laps = k; return s - k * this.length; }
  /** s dentro de una vuelta: 0 … length */
  lap(s: number): number { return this.fold(s); }
  /** Metros que a va por delante de b; en un circuito cerrado, por el camino corto (con signo). */
  ahead(a: number, b: number): number { let q = a - b; if (this.closed) q -= Math.round(q / this.length) * this.length; return q; }
  /** Calle en la que está s. */
  street(s: number): Street | null { const q = this.fold(s); for (const c of this.meta.streets) if (c.s0 <= c.s1 ? q >= c.s0 && q < c.s1 : q >= c.s0 || q < c.s1) return c; return null; }

  sample(s: number, out: CentrePoint = centrePoint()): CentrePoint {
    const e = this.fold(s), f = clamp(e / this.ds, 0, this.n - 1.000001), i = Math.floor(f), u = f - i, w = 1 - u, j = i + 1, over = this.closed ? 0 : e - clamp(e, 0, this.length);
    out.s = s; out.x = this.X[i] * w + this.X[j] * u; out.y = this.Y[i] * w + this.Y[j] * u; out.z = this.Z[i] * w + this.Z[j] * u; out.heading = this.H[i] * w + this.H[j] * u + this.laps * this.turn; out.curvature = this.K[i] * w + this.K[j] * u; out.bank = this.B[i] * w + this.B[j] * u;
    out.edgeL = this.EL[i] * w + this.EL[j] * u; out.edgeR = this.ER[i] * w + this.ER[j] * u; out.open = this.OP[i] * w + this.OP[j] * u; out.lineD = this.LD[i] * w + this.LD[j] * u; out.lineV = this.LV[i] * w + this.LV[j] * u;
    if (over) { out.x += sin(out.heading) * over; out.y += cos(out.heading) * over; }                 // una pista abierta sigue recta por sus extremos
    const a = Math.max(i - 1, 0), b = Math.min(i + 2, this.n - 1), g0 = (this.Z[j] - this.Z[a]) / ((j - a) * this.ds), g1 = (this.Z[b] - this.Z[i]) / ((b - i) * this.ds); out.slope = g0 * w + g1 * u; return out;
  }

  /** Altura del perfil de la línea central. */
  profile(s: number): number { const f = clamp(this.fold(s) / this.ds, 0, this.n - 1.000001), i = Math.floor(f), u = f - i; return this.Z[i] * (1 - u) + this.Z[i + 1] * u; }

  private c0 = centrePoint();
  /** Posición en el mundo de (s, d), sobre el suelo. */
  toWorld(s: number, d: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 { const p = this.sample(s, this.c0), h = p.heading; out.x = p.x + cos(h) * d; out.y = p.y - sin(h) * d; out.z = this.height(s, d); return out; }

  /** Coordenadas de pista de un punto del mundo. hintS = el s de la última vez para lo mismo (el coche, una rueda): entonces el resultado es exacto, continuo de vuelta en vuelta y cuesta dos o tres pasos. Sin él se busca en un mapa y sale entre 0 y length. */
  project(x: number, y: number, hintS = NaN, out: StagePoint = { s: 0, d: 0 }): StagePoint {
    if (hintS !== hintS) { this.walk(x, y, this.nearest(x, y), out); return out; }
    if (this.walk(x, y, hintS, out) && Math.abs(out.d) < 26) return out; const s = this.nearest(x, y); this.walk(x, y, this.closed ? hintS + this.ahead(s, hintS) : s, out); return out;
  }
  /** s más cercano según el mapa; sin mapa, mirando toda la línea. */
  private nearest(x: number, y: number): number {
    const m = this.meta.sdmap; if (m && this.map) { const i = clamp(Math.round((x - m.x0) / m.step), 0, m.w - 1), j = clamp(Math.round((y - m.y0) / m.step), 0, m.h - 1); return this.map[j * m.w + i] * m.sUnit; }
    let best = 1e18, at = 0; const step = Math.max(1, Math.round(2 / this.ds)); for (let i = 0; i < this.n; i += step) { const dx = this.X[i] - x, dy = this.Y[i] - y, q = dx * dx + dy * dy; if (q < best) { best = q; at = i; } } return at * this.ds;
  }
  /** Camina desde s hasta el pie de la perpendicular; false si no llega. */
  private walk(x: number, y: number, s: number, out: StagePoint): boolean {
    const end = this.n - 1, ds = this.ds; let d = 0, step = 1;
    for (let it = 0; it < 14; it++) {
      const e0 = this.fold(s), f = clamp(e0 / ds, 0, end - 1e-6), i = Math.floor(f), u = f - i, e = this.closed ? 0 : e0 - f * ds, dh = this.H[i + 1] - this.H[i], h = this.H[i] + dh * u, sn = sin(h), cs = cos(h), px = x - (this.X[i] + (this.X[i + 1] - this.X[i]) * u), py = y - (this.Y[i] + (this.Y[i + 1] - this.Y[i]) * u);
      const along = px * sn + py * cs - e; d = px * cs - py * sn; const q = e ? 1 : 1 - d * dh / ds; step = clamp(along / Math.max(q, .25), -30, 30); s += step; if (Math.abs(step) < 1e-7) break;
    }
    out.s = s; out.d = d; return Math.abs(step) < 1e-3;
  }

  // ---------------------------------------------------------------- suelo
  private at(a: Float32Array, s: number): number { const f = clamp(this.fold(s) / this.ds, 0, this.n - 1.000001), i = Math.floor(f), u = f - i; return a[i] * (1 - u) + a[i + 1] * u; }

  /** Altura del suelo que sostiene una rueda: calzada, pianos, bordillo y acera. */
  height(s: number, d: number): number {
    const z = this.profile(s) - this.at(this.B, s) * d, right = d > 0, a = Math.abs(d), e = this.at(right ? this.ER : this.EL, s), m = this.meta; if (a >= e + m.curbW) return z + m.curb; let h = a > e ? m.curb * sst(0, m.curbW, a - e) : 0;
    const p = this.at(right ? this.PR : this.PL, s); if (p > .05) { if (a > e) h = Math.max(h, PIANO); else if (a > e - p) { const k = (a - e + p) / p; h = PIANO * sst(0, .35, k) + RESALTE * sst(0, .2, k) * Math.abs(sin(this.fold(s) * Math.PI / DIENTE)); } } return z + h;
  }

  /** Normal del suelo en el mundo, tomada sobre una mancha del tamaño de la huella del neumático (2e, metros). */
  normal(s: number, d: number, out: Vec3 = { x: 0, y: 0, z: 1 }, e = .09): Vec3 {
    const p = this.sample(s, this.c0), sn = sin(p.heading), cs = cos(p.heading), ga = (this.height(s + e, d) - this.height(s - e, d)) / (2 * e) / Math.max(1 - d * p.curvature, .25), gr = (this.height(s, d + e) - this.height(s, d - e)) / (2 * e), nx = -(ga * sn + gr * cs), ny = -(ga * cs - gr * sn), l = 1 / Math.sqrt(nx * nx + ny * ny + 1); out.x = nx * l; out.y = ny * l; out.z = l; return out;
  }

  /** Agua y tipo de suelo en (s, d). */
  surface(s: number, d: number, out: SurfacePoint = surfacePoint()): SurfacePoint {
    out.dirt = out.soft = out.patch = 0; const right = d > 0, a = Math.abs(d), e = this.at(right ? this.ER : this.EL, s), p = this.at(right ? this.PR : this.PL, s), g = this.meta.surf;
    if (!g || !this.surf) { out.water = this.film; out.kind = a > e ? 2 : p > .05 && a > e - p ? 3 : 0; return out; }
    const f = clamp(this.fold(s) / g.ds, 0, g.ns - 1.000001), i = Math.floor(f), u = f - i, c = clamp((d - g.d0) / g.dd, 0, g.nd - 1.000001), j = Math.floor(c), v = c - j, q = 2 * (i * g.nd + j), r = q + 2 * g.nd, A = this.surf; out.water = (A[q] * (1 - u) * (1 - v) + A[q + 2] * (1 - u) * v + A[r] * u * (1 - v) + A[r + 2] * u * v) * g.waterUnit;
    out.kind = a > e ? 2 : p > .05 && a > e - p ? 3 : A[(u > .5 ? r : q) + (v > .5 ? 2 : 0) + 1] ? 1 : 0; return out;
  }

  // ---------------------------------------------------------------- objetos y muros
  /** Los cilindros cuya superficie está a menos de r de (x, y). Pasa la lista de la última vez como `out`: se vacía y se llena. */
  solidsNear(x: number, y: number, r: number, out: Solid[] = []): Solid[] { out.length = 0; this.solidCells.each(x, y, r + this.rMax, i => { const q = this.solids[i], dx = q.x - x, dy = q.y - y, l = r + q.r; if (dx * dx + dy * dy < l * l) out.push(q); }); return out; }
  /** Los muros con algún punto a menos de r de (x, y). */
  wallsNear(x: number, y: number, r: number, out: Wall[] = []): Wall[] {
    out.length = 0; this.wallCells.each(x, y, r, i => { const w = this.walls[i], ex = w.x1 - w.x0, ey = w.y1 - w.y0, t = clamp(((x - w.x0) * ex + (y - w.y0) * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = w.x0 + ex * t - x, dy = w.y0 + ey * t - y; if (dx * dx + dy * dy < r * r) out.push(w); }); return out;
  }
}

/** Cajas repartidas en celdas cuadradas, para encontrar rápido lo que está cerca. */
class Cells {
  private x0 = 0; private y0 = 0; private w = 1; private h = 1; private start: Int32Array; private items: Int32Array; private seen: Uint32Array; private turn = 0;
  constructor(boxes: number[][]) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const b of boxes) { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); } if (!boxes.length) x0 = y0 = x1 = y1 = 0;
    this.x0 = x0; this.y0 = y0; this.w = Math.floor((x1 - x0) / CELL) + 1; this.h = Math.floor((y1 - y0) / CELL) + 1; this.start = new Int32Array(this.w * this.h + 1); this.seen = new Uint32Array(boxes.length);
    const go = (f: (c: number, i: number) => void) => boxes.forEach((b, i) => { for (let j = this.cy(b[1]); j <= this.cy(b[3]); j++) for (let k = this.cx(b[0]); k <= this.cx(b[2]); k++) f(j * this.w + k, i); });
    go(c => { this.start[c + 1]++; }); for (let c = 1; c < this.start.length; c++) this.start[c] += this.start[c - 1]; const at = this.start.slice(); this.items = new Int32Array(this.start[this.start.length - 1]); go((c, i) => { this.items[at[c]++] = i; });
  }
  private cx(x: number) { return clamp(Math.floor((x - this.x0) / CELL), 0, this.w - 1); }
  private cy(y: number) { return clamp(Math.floor((y - this.y0) / CELL), 0, this.h - 1); }
  each(x: number, y: number, r: number, f: (i: number) => void) {
    if (!this.seen.length || x + r < this.x0 || y + r < this.y0 || x - r > this.x0 + this.w * CELL || y - r > this.y0 + this.h * CELL) return; const t = ++this.turn;
    for (let j = this.cy(y - r); j <= this.cy(y + r); j++) for (let c = j * this.w + this.cx(x - r), e = j * this.w + this.cx(x + r); c <= e; c++) for (let k = this.start[c]; k < this.start[c + 1]; k++) { const i = this.items[k]; if (this.seen[i] !== t) { this.seen[i] = t; f(i); } }
  }
}
