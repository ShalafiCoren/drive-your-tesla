/** El suelo y los choques de un mundo abierto: el barrio, sin circuito. El coche solo conoce Track, y aquí la «pista» es una recta hacia el norte: s = Y, d = X, rumbo 0. Así Car, Walls y Collider no notan nada.
 *  Los datos los hace tu-barrio/mundo/haz_suelo.py. Las alturas y los bordillos van por teselas de 250 m, que se cargan y se sueltan según anda el coche; los muros, los objetos y las calles, enteros desde el principio.
 *  Más allá del barrio está el anillo (indice_lejos.json): esas teselas las lee anillo_suelo.ts, y cada una trae sus paredes, sus objetos y sus puentes, que se van con ella.
 *  TypeScript sin navegador: corre igual en Node, que es donde se prueba (test/barrio_suelo.ts). Nada de esto entra en el juego público.
 *
 *    const suelo = await Suelo.carga('barrio/');         // listo para conducir desde suelo.inicio
 *    cada imagen: suelo.sigue(x, y, vx, vy);             // teselas de alrededor y calle por la que se va
 */
import { fetchBytes, parsePack, type Pack } from '../core/pack.ts';
import type { Car, Controls } from '../physics/car.ts';
import type { Collider } from '../physics/collide.ts';
import type { Lejana } from './anillo_suelo.ts';
import type { Piloto } from './piloto.ts';
import { Ayuda } from './ayuda.ts';
import { Destinos, Taxi } from './destinos.ts';
import { Trafico, type Via } from './trafico.ts';
import type { Driver } from '../physics/driver.ts';
import { anchura, carril, NO_COCHES, CAMINO, rapida, type Tramo, type Red, type Cerca } from './vias.ts';
import { centrePoint, surfacePoint, Track, type CentrePoint, type Libre, type Lugar, type Punta, type Sitio, type Solid, type SolidKind, type StagePoint, type Street, type SurfacePoint, type TrackMeta, type Vec3, type Wall, type WallKind } from '../world/track.ts';

/** Metros de una tesela, y de sus tres rejillas: terreno, borde de la calzada y altura de la acera. */
const LADO = 250, NZ = 126, NB = 1001, NA = 501, NT = 251;
/** Metros a los que se piden las teselas y a los que se sueltan. */
export const ALCANCE = { pide: 260, suelta: 620 };
/** Si falta suelo por delante: a cuántos metros de la raya se empieza a frenar, a qué velocidad se llega (m/s), con qué frenada (m/s²), y a cuántos metros se espera parado. Y sitio para las paredes y los objetos de las teselas lejanas que haya a la vez. */
export const ESPERA = { desde: 60, paso: 20 / 3.6, frena: 1.8, para: 7 }, CABEN = { muros: 64000, cosas: 12000 };
/** El final del mapa: con qué frenada se llega (m/s²), a cuántos metros del borde se va ya al paso, y a qué paso (m/s): con él se da la vuelta. Y a cuántos metros del borde está la valla. */
export const LINDE = { frena: 2.6, para: 13, paso: 1.7, valla: 1.5 };
/** Media anchura de la cara del bordillo, m. */
const CARA = .06;
/** Del tipo de suelo de haz_suelo.py (asfalto, acera, tierra, hierba, arena, agua, adoquín) al `kind` que entiende el neumático, y lo blando que es. */
const KIND = [0, 2, 4, 5, 6, 5, 2], BLANDO = [0, 0, .25, .45, 1, .8, 0];
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), llave = (tx: number, ty: number) => (tx + 4096) * 8192 + ty + 4096;

interface Losa { tx: number; ty: number; x0: number; y0: number; z: Float32Array; borde: Uint8Array; acera: Uint8Array; tipo: Uint8Array; /** lo que trae una del anillo: sus paredes, el sitio de sus objetos y los trozos de sus puentes */ suyo?: { P: Paredes; cosas: number; n: number; puentes: Float32Array | null } }
/** Un montón de paredes: las del barrio, o las de una tesela lejana. `desde` = el número de la primera en track.walls; `bajo` = cota de lo de abajo, para lo que no llega al suelo (el pretil de un puente). */
interface Paredes { M: Float32Array; clase: Uint8Array; de: Uint8Array; a: Uint8Array; sigue: Int32Array; bajo: Float32Array | null; desde: number; r: Rejilla; puntas: (Punta | undefined)[] }
interface Meta { coches?: { n: number; muro0: number }; lado: number; teselas: [number, number][]; z50: { x0: number; y0: number; paso: number }; muros: WallKind[]; cosas: { name: string; kind: SolidKind; mass: number }[] }

export * from './vias.ts';

export class Suelo extends Track implements Libre {
  override readonly libre: Libre = this;
  /** donde espera el coche, y donde se conduce */ inicio: Sitio = { x: 0, y: 0, rumbo: 0 }; /** los sitios a los que se puede ir */ destinos: Destinos | null = null; /** los coches que circulan */ readonly trafico: Trafico | null = null; private quietos = 0;
  readonly red: Red;
  /** la calle por la que va el coche (en el último `sigue`), y hacia dónde va */ calle: Cerca | null = null;
  /** contra qué ha chocado el coche de la partida: lo roto (por número de objeto) y los coches aparcados que ha movido */ golpes: Collider | null = null;
  /** el primer muro de los coches aparcados: el coche k tiene cuatro desde aquí + 4k */ readonly muro0: number = 0;
  /** veces que se ha pisado una tesela que aún no había llegado */ aCiegas = 0;
  /** metros hasta la primera tesela sin suelo hacia la que va el coche; Infinity = está todo */ falta = Infinity; /** quien pinte las teselas puede decir aquí si la suya está: mientras falte alguna, se espera */ readonly listos: ((tx: number, ty: number) => boolean)[] = [];
  /** metros que quedan de mapa si sigue todo recto; Infinity = de sobra */ fin = Infinity; private alFin = [0, 0]; /** la valla del borde del mapa: para la cámara no cuenta */ private linde: Paredes | null = null;
  private trae: (ruta: string) => Promise<Uint8Array>; private hay = new Set<number>(); /** de ellas, las del anillo */ private anillo = new Set<number>(); private losas = new Map<number, Losa>(); private pide = new Map<number, Promise<void>>(); private mal = new Map<number, number>(); private losa: Losa | null = null;
  private gz: Float32Array; private g0: Meta['z50']; private gw: number; private gh: number;
  /** las paredes: P[0] = las del barrio; detrás, un montón por tesela lejana cargada */ private P: Paredes[]; private tipos: WallKind[]; private nombres: Meta['cosas']; private sitioMuros: Reserva; private sitioCosas: Reserva; private deLejos: { r: Rejilla; desde: number }[] = []; private puentes: Float32Array[] = [];
  private ro: Rejilla; private rc: Rejilla; private trozos: Int32Array; private gordo = 0; private nivel = NaN; private aqui = { x: NaN, y: NaN }; /** cota de lo que pisa el coche: decide si va por encima o por debajo de un puente */ private cota = 0; private tz = 0; private tb = 0; private pie = { gas: 0, brake: 0 }; /** hacia dónde queda la tesela que falta */ private hacia = [0, 0];

  /** quien lee una tesela del anillo (las pruebas ponen el suyo) */ static lejana = async (tx: number, ty: number, trae: (ruta: string) => Promise<Uint8Array>): Promise<Lejana> => (await import('./anillo_suelo.ts')).leeLejana(tx, ty, trae);
  /** Trae lo que hace falta y se cumple cuando ya se puede conducir en el punto de salida. base = carpeta de los datos («barrio/»). */
  static async carga(base = 'barrio/', trae: (ruta: string) => Promise<Uint8Array> = r => fetchBytes(base + (r.startsWith('../') ? r.slice(3) : 'suelo/' + r))): Promise<Suelo> {
    const json = async (r: string) => JSON.parse(new TextDecoder().decode(await trae(r))), [p, red, ini, van, tr, via, lejos] = await Promise.all([trae('suelo.pack').then(b => parsePack<Meta>(b, 'suelo.pack')), json('red.json').catch(() => ({ nodos: [], tramos: [] })), json('inicio.json').catch(() => null), json('lugares.json').catch(() => []), trae('troncos.pack').then(b => parsePack<{ tipos: string[] }>(b, 'troncos.pack')).catch(() => null), json('trafico.json').catch(() => null), json('../indice_lejos.json').catch(() => null)]), k = Object.keys(p.entries), v = await Promise.all(k.map(q => p.get(q)));
    const a = Object.fromEntries(k.map((q, i) => [q, v[i]]));
    // los troncos de los árboles que se pintan van detrás de los demás objetos: los primeros llevan el número que les da cosas.ts
    if (tr) { const o = a.objetos as Float32Array, z = (await tr.get<Float32Array>('objetos')).slice(), num = tr.meta.tipos.map(n => p.meta.cosas.findIndex(q => q.name === n)); for (let i = 4; i < z.length; i += 5) z[i] = num[z[i]]; const u = new Float32Array(o.length + z.length); u.set(o); u.set(z, o.length); a.objetos = u; }
    const S = new Suelo(trae, p, a, red, via, lejos?.teselas); S.inicio = ini ? { x: ini.x, y: ini.y, rumbo: (ini.rumbo ?? 0) * Math.PI / 180 } : S.alaCalle(0, 0); if (van.length) S.destinos = new Destinos(S, van.map((q: Lugar, i: number) => ({ ...q, id: q.id ?? String(i), rumbo: (q.rumbo ?? 0) * Math.PI / 180 }))); await S.prepara(S.inicio.x, S.inicio.y); S.sigue(S.inicio.x, S.inicio.y, 0, 0); return S;
  }

  constructor(trae: (ruta: string) => Promise<Uint8Array>, p: Pack<Meta>, a: Record<string, any>, red: { nodos: [number, number][]; tramos: any[] }, via: Via | null = null, anillo: [number, number][] = []) {
    const dos = () => new Float32Array(2), meta: TrackMeta = { length: 1, ds: 1, n: 2, closed: false, start: 0, grid: 0, curb: .14, curbW: .12, surf: null, sdmap: null, solidInfo: [], wallInfo: [], streets: [] }; super(meta, { x: dos(), y: new Float32Array([0, 1]), head: dos(), k: dos(), edgeL: dos().fill(1e6), edgeR: dos().fill(1e6) });
    const m = p.meta; this.muro0 = m.coches?.muro0 ?? a.clase.length; this.trae = trae; for (const [x, y] of m.teselas) this.hay.add(llave(x, y)); for (const [x, y] of anillo) { const k = llave(x, y); if (!this.hay.has(k)) { this.hay.add(k); this.anillo.add(k); } } this.gz = a.z50; this.g0 = m.z50; [this.gh, this.gw] = p.shape('z50');
    // ---- muros: aquí solo números; el objeto de cada uno se hace la primera vez que el coche pasa cerca
    const n = a.clase.length; this.tipos = m.muros; this.nombres = m.cosas; this.P = [paredes(a.muros, a.clase, a.de, a.a, a.sigue, null, 0)]; this.quietos = this.walls.length = n;
    // y detrás, los de los coches que circulan: cuatro por coche, que se mueven con él
    if (via?.coches.length) { this.trafico = new Trafico(via, n); this.walls.length = n + 4 * via.coches.length; for (let i = n; i < this.walls.length; i++) this.walls[i] = this.trafico.muro(i); }
    // y sitio para los de las teselas lejanas: el coche apunta los golpes por número en unas tablas que se hacen una sola vez
    const lejos = anillo.length ? CABEN : { muros: 0, cosas: 0 }; this.sitioMuros = new Reserva(this.walls.length, lejos.muros); this.walls.length += lejos.muros;
    // ---- objetos
    const O: Float32Array = a.objetos, w = O.length / 5, C = new Float32Array(4 * w); for (let i = 0; i < w; i++) { const o = 5 * i, t = m.cosas[O[o + 4]]; this.solids.push({ index: i, x: O[o], y: O[o + 1], r: O[o + 2], top: O[o + 3], type: t.name, kind: t.kind, mass: t.mass }); this.gordo = Math.max(this.gordo, O[o + 2]); C[4 * i] = C[4 * i + 2] = O[o]; C[4 * i + 1] = C[4 * i + 3] = O[o + 1]; } this.ro = new Rejilla(C, 16); this.sitioCosas = new Reserva(w, lejos.cosas); for (let i = 0; i < lejos.cosas; i++) this.solids.push(NADA);
    if (anillo.length) this.cerca4();
    // ---- calles
    const T: Tramo[] = red.tramos.map((q, i) => { let largo = 0; for (let k = 1; k < q.linea.length; k++) largo += Math.hypot(q.linea[k][0] - q.linea[k - 1][0], q.linea[k][1] - q.linea[k - 1][1]); const L = q.linea, m = L.length - 1; return { ancho: 6, carriles: 2, sentido: 0, nombre: '', limite: 50, tipo: '', ...q, i, largo, h0: Math.atan2(L[1][0] - L[0][0], L[1][1] - L[0][1]), h1: Math.atan2(L[m][0] - L[m - 1][0], L[m][1] - L[m - 1][1]) }; }), de: number[][] = red.nodos.map(() => []); for (const t of T) { de[t.a]?.push(t.i); if (t.b !== t.a) de[t.b]?.push(t.i); } this.red = { nodos: red.nodos, tramos: T, de };
    const sg: number[] = [], bx: number[] = []; for (const t of T) for (let k = 1; k < t.linea.length; k++) { const [x0, y0] = t.linea[k - 1], [x1, y1] = t.linea[k]; sg.push(t.i, k - 1); bx.push(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)); } this.trozos = Int32Array.from(sg); this.rc = new Rejilla(Float32Array.from(bx), 32);
  }

  /** Una valla en cada lado de tesela que no tiene vecina: de ahí no se pasa. */
  private cerca4() {
    const M: number[] = [], L = LADO, e = LINDE.valla; for (const k of this.hay) {
      const tx = Math.floor(k / 8192) - 4096, ty = k % 8192 - 4096, x = tx * L, y = ty * L, pon = (dx: number, dy: number, x0: number, y0: number, x1: number, y1: number) => { if (this.hay.has(llave(tx + dx, ty + dy))) return; let z = -1e9; for (let i = 0; i <= 10; i++) z = Math.max(z, this.basto(x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10)); M.push(x0, y0, x1, y1, z + 8); };
      pon(0, -1, x + L, y + e, x, y + e); pon(0, 1, x, y + L - e, x + L, y + L - e); pon(-1, 0, x + e, y, x + e, y + L); pon(1, 0, x + L - e, y + L, x + L - e, y);
    } const n = M.length / 5, m0 = this.sitioMuros.pide(n); if (m0 < 0) return; this.P.push(this.linde = paredes(Float32Array.from(M), new Uint8Array(n).fill(this.tipos.indexOf('valla')), new Uint8Array(n), new Uint8Array(n), new Int32Array(n).fill(-1), null, m0));
  }

  // ---------------------------------------------------------------- teselas
  /** Metros de un punto a una tesela; 0 = dentro. */
  private lejos(tx: number, ty: number, x: number, y: number) { return Math.hypot(Math.max(tx * LADO - x, x - (tx + 1) * LADO, 0), Math.max(ty * LADO - y, y - (ty + 1) * LADO, 0)); }
  private baja(tx: number, ty: number): Promise<void> {
    const k = llave(tx, ty), t = { tx, ty, x0: tx * LADO, y0: ty * LADO }; if (this.losas.has(k) || !this.toca(k)) return Promise.resolve(); let p = this.pide.get(k); if (p) return p;
    p = (this.anillo.has(k) ? Suelo.lejana(tx, ty, r => this.trae('../' + r)).then(q => { this.losas.set(k, this.pon({ ...t, z: q.z, borde: q.borde, acera: q.acera, tipo: q.tipo }, q)); })
      : this.trae(`${tx}_${ty}.pack`).then(async b => { const q = parsePack(b, `${tx}_${ty}`), [z, borde, acera, tipo] = await Promise.all(['z', 'borde', 'acera', 'tipo'].map(n => q.get<any>(n))); this.losas.set(k, { ...t, z, borde, acera, tipo }); }))
      .then(() => { this.mal.delete(k); }, e => { this.mal.set(k, performance.now()); console.warn(`suelo ${tx}_${ty}: ${e}`); }).finally(() => { this.pide.delete(k); }); this.pide.set(k, p); return p;
  }
  /** Una que ha fallado se vuelve a pedir a los tres segundos: si es la red, vuelve. */
  private toca(k: number) { const t = this.mal.get(k); return t === undefined || performance.now() - t > 3000; }
  /** Las paredes, los objetos y los puentes de una tesela lejana: entran en la lista mientras está cargada. */
  private pon(t: Losa, q: Lejana): Losa {
    const F = q.puentes?.length ? q.puentes : null, B = F ? pretiles(F) : null, n0 = q.clase.length, nb = B ? B.length / 6 : 0, n = n0 + nb, w = q.objetos.length / 5; let M = q.muros, { clase, de, a, sigue } = q, bajo: Float32Array | null = null;
    if (B) { M = new Float32Array(5 * n); M.set(q.muros); bajo = new Float32Array(n).fill(-1e4); clase = new Uint8Array(n).fill(this.tipos.indexOf('muro')); clase.set(q.clase); de = new Uint8Array(n); de.set(q.de); a = new Uint8Array(n); a.set(q.a); sigue = new Int32Array(n).fill(-1); sigue.set(q.sigue); for (let i = 0; i < nb; i++) { M.set(B.subarray(6 * i, 6 * i + 5), 5 * (n0 + i)); bajo[n0 + i] = B[6 * i + 5]; } }
    let m0 = -1, c0 = -1; for (;;) { m0 = this.sitioMuros.pide(n); c0 = m0 < 0 ? -1 : this.sitioCosas.pide(w); if (c0 >= 0) break; if (m0 >= 0) this.sitioMuros.suelta(m0); let l = -1, x: number | null = null; for (const [k, z] of this.losas) if (z.suyo) { const d = this.lejos(z.tx, z.ty, t.x0 + LADO / 2, t.y0 + LADO / 2); if (d > l) { l = d; x = k; } } if (x === null) { console.warn(`suelo ${t.tx}_${t.ty}: ${n} paredes y ${w} objetos no caben`); return t; } this.quita(x); }
    const P = paredes(M, clase, de, a, sigue, bajo, m0), C = new Float32Array(4 * w), tipo = q.tipos.map(s => this.nombres.find(z => z.name === s) ?? { name: s, kind: 'fixed' as SolidKind, mass: 0 });
    for (let i = 0; i < w; i++) { const o = 5 * i, O = q.objetos, z = tipo[O[o + 4]]; this.solids[c0 + i] = { index: c0 + i, x: O[o], y: O[o + 1], r: O[o + 2], top: O[o + 3], type: z.name, kind: z.kind === 'breaks' ? 'bends' : z.kind, mass: z.mass }; this.gordo = Math.max(this.gordo, O[o + 2]); C[4 * i] = C[4 * i + 2] = O[o]; C[4 * i + 1] = C[4 * i + 3] = O[o + 1]; }      // lo que se rompe quedaría apuntado con un número que luego es de otro: aquí solo se dobla
    this.P.push(P); this.deLejos.push({ r: new Rejilla(C, 16), desde: c0 }); if (F) this.puentes.push(F); t.suyo = { P, cosas: c0, n: w, puentes: F }; return t;
  }
  private quita(k: number) { const t = this.losas.get(k), q = t?.suyo; this.losas.delete(k); if (this.losa === t) this.losa = null; if (!q) return; const m = q.P.clase.length; this.P.splice(this.P.indexOf(q.P), 1); for (let i = 0; i < m; i++) delete this.walls[q.P.desde + i]; for (let i = 0; i < q.n; i++) this.solids[q.cosas + i] = NADA; this.sitioMuros.suelta(q.P.desde); this.sitioCosas.suelta(q.cosas); this.deLejos.splice(this.deLejos.findIndex(z => z.desde === q.cosas), 1); if (q.puentes) this.puentes.splice(this.puentes.indexOf(q.puentes), 1); }
  private cerca(x: number, y: number, r: number): [number, number, number][] { const o: [number, number, number][] = [], n = Math.ceil(r / LADO), cx = Math.floor(x / LADO), cy = Math.floor(y / LADO); for (let ty = cy - n; ty <= cy + n; ty++) for (let tx = cx - n; tx <= cx + n; tx++) { if (!this.hay.has(llave(tx, ty))) continue; const d = this.lejos(tx, ty, x, y); if (d < r) o.push([d, tx, ty]); } return o.sort((a, b) => a[0] - b[0]); }
  /** Espera a que estén las teselas de alrededor de un sitio. */
  async prepara(x: number, y: number, r = ALCANCE.pide) { await Promise.all(this.cerca(x, y, r).map(([, tx, ty]) => this.baja(tx, ty))); }
  /** Este sitio está fuera del mapa. */
  fuera(x: number, y: number) { return !this.hay.has(llave(Math.floor(x / LADO), Math.floor(y / LADO))); }
  /** Ya se puede poner el coche ahí. */
  lista(x: number, y: number) { return this.losas.has(llave(Math.floor(x / LADO), Math.floor(y / LADO))); }

  /** Una vez por imagen: dónde está el coche y a qué velocidad va. Pide las teselas a las que se acerca, suelta las que deja y mira en qué calle está. */
  sigue(x: number, y: number, vx: number, vy: number, golpes?: Collider) {
    if (golpes) this.golpes = golpes;
    const salto = !(Math.hypot(x - this.aqui.x, y - this.aqui.y) < 30); this.aqui.x = x; this.aqui.y = y; if (salto) this.cota = this.calleEn(x, y, 6)?.tramo.puente ? 1e4 : -1e4 /* recién puesto: encima del puente si la calle es la del puente */; const z = this.cota = this.piso(x, y); this.nivel = salto || !(this.nivel === this.nivel) ? z : this.nivel + (z - this.nivel) * .12;
    for (const [px, py] of [[x, y], [x + 4 * vx, y + 4 * vy]]) for (const [, tx, ty] of this.cerca(px, py, ALCANCE.pide)) { if (this.pide.size > 2) break; const k = llave(tx, ty); if (!this.losas.has(k) && this.toca(k)) void this.baja(tx, ty); }
    if (this.losas.size > 9) for (const [k, q] of this.losas) if (this.lejos(q.tx, q.ty, x, y) > ALCANCE.suelta) this.quita(k);
    this.calle = this.calleEn(x, y, 14);
    // ---- lo que queda de mapa si sigue recto; parado, hacia donde iba
    const va = Math.hypot(vx, vy), D = this.alFin; if (va > .8) { D[0] = vx / va; D[1] = vy / va; } if (va > .8 || this.fin < Infinity) { const tope = 45 + va * va / (2 * LINDE.frena); let s = 0; while (s < tope && !this.fuera(x + D[0] * s, y + D[1] * s)) s += 3; this.fin = s < tope ? Math.max(s - 3, 0) : Infinity; }
    // ---- lo que falta por llegar en el camino del coche
    this.falta = Infinity; for (const [d, tx, ty] of this.cerca(x, y, ESPERA.desde)) { if (this.losas.has(llave(tx, ty)) && this.listos.every(f => f(tx, ty))) continue; const px = clamp(x, tx * LADO, (tx + 1) * LADO) - x, py = clamp(y, ty * LADO, (ty + 1) * LADO) - y; if (d > 0 && va > .8 && px * vx + py * vy < .1 * d) continue /* no va hacia ella */; this.falta = d; this.hacia[0] = px / (d || 1); this.hacia[1] = py / (d || 1); break; }
  }
  /** Se está esperando a que llegue la calle de delante. */
  get cargando(): boolean { return this.falta < ESPERA.desde; }
  /** Se acaba el mapa por ahí: hay que dar la vuelta. */
  get acaba(): boolean { return this.fin < 40; }
  /** Un paso de la física: si falta suelo por delante, quita gas y frena suave hasta 20 km/h; y si al llegar a la raya sigue sin estar, espera ahí. Al final del mapa frena hasta ir al paso, y así se da la vuelta. */
  frena(car: Car, c: Controls) {
    const L = LINDE; if (this.fin < Infinity && (car.drive.gear < 0 ? -1 : 1) * (Math.sin(car.yaw) * this.alFin[0] + Math.cos(car.yaw) * this.alFin[1]) > .05) this.modera(car, c, Math.max(L.paso, Math.sqrt(2 * L.frena * Math.max(this.fin - L.para, 0))), L.frena);
    if (this.falta === Infinity) return; const E = ESPERA, v = Math.abs(car.speed), d = this.falta - E.para, w = d > 6 ? E.frena : E.paso * E.paso / 12, tope = d > 0 ? Math.sqrt(E.paso * E.paso * Math.min(d / 6, 1) + 2 * E.frena * Math.max(d - 6, 0)) : 0, atras = car.drive.gear < 0 ? -1 : 1; if (v < tope - .6 || atras * (Math.sin(car.yaw) * this.hacia[0] + Math.cos(car.yaw) * this.hacia[1]) < -.05 /* se marcha de allí, también marcha atrás */) return;
    if (tope < .5 && v < .5) { c.throttle = 0; c.brake = Math.max(c.brake, .2); return; }
    this.modera(car, c, tope, w);
  }
  /** Que no pase de `tope` m/s, sabiendo que hay que ir frenando a w m/s². */
  private modera(car: Car, c: Controls, tope: number, w: number) {
    const v = Math.abs(car.speed); if (v < tope - .6) return; const p = car.p, D = car.drive, pide = clamp((tope - v) * 1.6 - w, -4.5, 1); D.pedals((p.bodyMass + 4 * p.cornerMass) * pide + D.drag(v), v, this.pie); c.throttle = Math.min(c.throttle, this.pie.gas); if (this.pie.brake > .004) c.brake = Math.max(c.brake, this.pie.brake);
  }

  /** Lo que se mueve solo, una vez por imagen. */
  vive(car: Car, dt: number, conduce: boolean, mundo: number, cinta: boolean) { if (dt > 0 && !cinta) this.destinos?.sigue(car, dt, conduce); this.trafico?.sigue(car, dt, mundo, cinta); }

  private en(x: number, y: number): Losa | null { const t = this.losa; if (t && x >= t.x0 && y >= t.y0 && x < t.x0 + LADO && y < t.y0 + LADO) return t; const q = this.losas.get(llave(Math.floor(x / LADO), Math.floor(y / LADO))); if (q) return this.losa = q; return null; }
  /** Alturas cada 50 m, para lo que aún no ha llegado y para fuera del mapa. */
  private basto(x: number, y: number): number { const g = this.g0, u = clamp((x - g.x0) / g.paso, 0, this.gw - 1.001), v = clamp((y - g.y0) / g.paso, 0, this.gh - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, Z = this.gz, o = j * this.gw + i, r = o + this.gw; return (Z[o] * (1 - a) + Z[o + 1] * a) * (1 - b) + (Z[r] * (1 - a) + Z[r + 1] * a) * b; }
  private terreno(t: Losa, X: number, Y: number): number { const u = X * .5, v = Y * .5, i = Math.min(u | 0, NZ - 2), j = Math.min(v | 0, NZ - 2), a = u - i, b = v - j, Z = t.z, o = j * NZ + i, r = o + NZ; return (Z[o] * (1 - a) + Z[o + 1] * a) * (1 - b) + (Z[r] * (1 - a) + Z[r + 1] * a) * b; }
  /** ¿Se pisa aquí un tablero de puente, y no el suelo, que está a la cota g? Donde los separa menos de metro y medio, siempre: por debajo no cabe nadie. Si no, el que quede más cerca de la altura a la que va el coche. Deja su cota en tz, y en tb los metros hasta su borde. */
  private puente(x: number, y: number, g: number): boolean {
    let mejor = Math.abs(g - this.cota), si = false; for (const F of this.puentes) for (let o = 0; o < F.length; o += 8) {
      const x0 = F[o], y0 = F[o + 1], ex = F[o + 3] - x0, ey = F[o + 4] - y0, m = F[o + 6], dx = x - x0, dy = y - y0; if (Math.min(dx, dx - ex) > m || Math.max(dx, dx - ex) < -m || Math.min(dy, dy - ey) > m || Math.max(dy, dy - ey) < -m) continue;
      const l = Math.hypot(ex, ey) || 1, a = (dx * ex + dy * ey) / l, b = m - Math.abs(dx * ey - dy * ex) / l; if (a < -.4 || a > l + .4 || b < 0) continue; const z = F[o + 2] + (F[o + 5] - F[o + 2]) * clamp(a / l, 0, 1), e = Math.abs(z - g) < 1.5 ? -1 : Math.abs(z - this.cota); if (e < mejor || (e === mejor && si && b > this.tb)) { mejor = e; si = true; this.tz = z; this.tb = b; }
    } return si;
  }
  /** Mirar el suelo como lo pisa quien va por esa calle: encima del puente si es la del puente, y por debajo si no. Es para hacer el camino, que va muy por delante del coche. Sin calle, se vuelve a la altura del coche: siempre, antes de que siga la física. */
  como(t?: Tramo | null) { if (t) { if (this.puentes.length || this.guarda !== null) { this.guarda ??= this.cota; this.cota = t.puente ? 1e4 : -1e4; } } else if (this.guarda !== null) { this.cota = this.guarda; this.guarda = null; } } private guarda: number | null = null;
  /** Cota de lo que se pisa, sin aceras: el terreno, o el tablero si el coche va por encima. */
  private piso(x: number, y: number): number { const g = this.llano(x, y); return this.puentes.length && this.puente(x, y, g) ? this.tz : g; }
  /** Altura del terreno, sin aceras. */
  private llano(x: number, y: number): number { const t = this.en(x, y); return t ? this.terreno(t, x - t.x0, y - t.y0) : this.basto(x, y); }
  /** Metros hasta la línea del bordillo: negativo en la calzada, positivo fuera; de 1,27 no pasa. */
  borde(x: number, y: number): number { const t = this.en(x, y); if (t && this.puentes.length && this.puente(x, y, this.terreno(t, x - t.x0, y - t.y0))) return -Math.min(this.tb, 1.27); return t ? this.orilla(t, x - t.x0, y - t.y0) : 1.27; }
  private orilla(t: Losa, X: number, Y: number): number { const u = X * 4, v = Y * 4, i = Math.min(u | 0, NB - 2), j = Math.min(v | 0, NB - 2), a = u - i, b = v - j, Q = t.borde, o = j * NB + i, r = o + NB; return ((Q[o] * (1 - a) + Q[o + 1] * a) * (1 - b) + (Q[r] * (1 - a) + Q[r + 1] * a) * b - 128) * .01; }

  // ---------------------------------------------------------------- lo que pregunta el coche
  override height(s: number, d: number): number {
    const t = this.en(d, s); if (!t) { if (this.hay.has(llave(Math.floor(d / LADO), Math.floor(s / LADO)))) this.aCiegas++; return this.basto(d, s); }
    const X = d - t.x0, Y = s - t.y0, z = this.terreno(t, X, Y); if (this.puentes.length && this.puente(d, s, z)) return this.tz; const q = this.orilla(t, X, Y); if (q <= -CARA) return z;
    const u = X * 2, v = Y * 2, i = Math.min(u | 0, NA - 2), j = Math.min(v | 0, NA - 2), a = u - i, b = v - j, H = t.acera, o = j * NA + i, r = o + NA, h = ((H[o] * (1 - a) + H[o + 1] * a) * (1 - b) + (H[r] * (1 - a) + H[r + 1] * a) * b) * .01; if (q >= CARA) return z + h; const k = (q + CARA) / (2 * CARA); return z + h * k * k * (3 - 2 * k);
  }
  override surface(s: number, d: number, out: SurfacePoint = surfacePoint()): SurfacePoint {
    out.water = this.film; out.dirt = out.soft = out.patch = 0; const t = this.en(d, s); if (!t) { out.kind = 0; return out; } const X = d - t.x0, Y = s - t.y0; if (this.puentes.length && this.puente(d, s, this.terreno(t, X, Y))) { out.kind = 0; return out; } const k = t.tipo[Math.round(Y) * NT + Math.round(X)]; out.kind = KIND[k]; out.soft = BLANDO[k]; if (out.kind === 0 && this.orilla(t, X, Y) > 0) out.kind = 2; return out;
  }
  override project(x: number, y: number, _s = NaN, out: StagePoint = { s: 0, d: 0 }): StagePoint { out.s = y; out.d = x; return out; }
  override toWorld(s: number, d: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 { out.x = d; out.y = s; out.z = this.height(s, d); return out; }
  override sample(s: number, out: CentrePoint = centrePoint()): CentrePoint { out.s = s; out.x = 0; out.y = s; out.z = this.nivel; out.heading = out.slope = out.curvature = out.bank = out.lineD = 0; out.edgeL = out.edgeR = 1e6; out.open = 1; out.lineV = 14; return out; }
  /** El suelo bajo el coche, sin baches: es lo que lleva a la cámara de fuera. */
  override profile(_s: number): number { return this.nivel; }
  override lap(s: number): number { return s; }
  override ahead(a: number, b: number): number { return a - b; }

  // ---------------------------------------------------------------- muros y objetos
  /** La pared k de un montón: su objeto se hace la primera vez que alguien pasa cerca. */
  private muro(k: number, P = this.P[0]): Wall { const i = P.desde + k; let w = this.walls[i]; if (!w) { const M = P.M, o = 5 * k, dx = M[o + 2] - M[o], dy = M[o + 3] - M[o + 1], l = Math.hypot(dx, dy) || 1; w = this.walls[i] = { index: i, x0: M[o], y0: M[o + 1], x1: M[o + 2], y1: M[o + 3], nx: dy / l, ny: -dx / l, top: M[o + 4], kind: this.tipos[P.clase[k]] }; } return w; }
  /** Lo que hay en una punta de un muro (e: 0 = donde empieza, 1 = donde acaba): ya viene contado de haz_suelo.py. */
  override punta(w: Wall, e: number): Punta {
    let P = this.P[0]; if (w.index >= this.quietos) { if (w.index < this.sitioMuros.desde) return this.trafico!.punta(w.index, e); const q = this.P.find(q => w.index >= q.desde && w.index < q.desde + q.clase.length); if (!q) return { what: 0, next: null }; P = q; }
    const i = w.index - P.desde, k = 2 * i + e; let p = P.puntas[k]; if (!p) { const s = P.sigue[i]; p = P.puntas[k] = { what: e ? P.a[i] : P.de[i], next: e && s >= 0 ? this.muro(s, P) : null }; } return p;
  }
  override wallsNear(x: number, y: number, r: number, out: Wall[] = []): Wall[] {
    out.length = 0; for (const P of this.P) { const M = P.M, B = P.bajo; P.r.each(x, y, r, i => { const o = 5 * i, ex = M[o + 2] - M[o], ey = M[o + 3] - M[o + 1], t = clamp(((x - M[o]) * ex + (y - M[o + 1]) * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = M[o] + ex * t - x, dy = M[o + 1] + ey * t - y; if (dx * dx + dy * dy < r * r && !(B && B[i] > this.cota + 2.2 /* el pretil del puente bajo el que se pasa */) && !(this.puentes.length && M[o + 4] < this.cota - .5 /* lo que queda debajo del puente */)) out.push(this.muro(i, P)); }); } this.trafico?.cerca(x, y, r, out); return out;
  }
  override solidsNear(x: number, y: number, r: number, out: Solid[] = []): Solid[] {
    out.length = 0; const mira = (q: Solid) => { const dx = q.x - x, dy = q.y - y, l = r + q.r; if (dx * dx + dy * dy < l * l) out.push(q); }; this.ro.each(x, y, r + this.gordo, i => mira(this.solids[i])); for (const L of this.deLejos) L.r.each(x, y, r + this.gordo, i => mira(this.solids[L.desde + i])); return out;
  }
  /** Este punto está dentro de una casa o de una tapia: la primera pared que hay hacia el este se ve por detrás. */
  dentro(x: number, y: number): boolean { for (const r of [20, 300]) { let q = Infinity, sale = false; for (const { M, clase, bajo, r: R } of this.P) R.caja(x, y, x + r, y, i => { if (this.tipos[clase[i]] === 'valla' || bajo && bajo[i] > -1e4) return; const o = 5 * i, y0 = M[o + 1], y1 = M[o + 3]; if (y0 <= y === y1 <= y) return; const at = M[o] + (M[o + 2] - M[o]) * (y - y0) / (y1 - y0); if (at > x && at < q) { q = at; sale = y1 > y0; } }); if (q <= x + r) return sale; } return false; }
  /** Qué parte del camino de un punto a otro está libre de paredes más altas que z: 1 = todo. Para que la cámara no se meta en las casas. */
  hueco(x0: number, y0: number, x1: number, y1: number, z: number): number {
    const dx = x1 - x0, dy = y1 - y0; let k = 1; for (const P of this.P) { if (P === this.linde) continue; const { M, bajo, r } = P; r.each((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(dx, dy) / 2 + .1, i => {
      const o = 5 * i; if (M[o + 4] < z || bajo && bajo[i] > z) return; const ex = M[o + 2] - M[o], ey = M[o + 3] - M[o + 1], D = dx * ey - dy * ex; if (D >= -1e-9) return;      // solo cuenta entrar por la cara buena
      const ax = M[o] - x0, ay = M[o + 1] - y0, t = (ax * ey - ay * ex) / D, u = (ax * dy - ay * dx) / D; if (t >= 0 && t < k && u >= -.02 && u <= 1.02) k = t;
    }); } return k;
  }

  // ---------------------------------------------------------------- calles
  /** La calle más cercana a un punto, a menos de r metros. */
  calleEn(x: number, y: number, r = 60, vale?: (t: Tramo) => boolean): Cerca | null {
    const T = this.red.tramos; let mejor = r, mt = -1, mk = 0, mu = 0; this.rc.each(x, y, r, i => { const t = T[this.trozos[2 * i]], k = this.trozos[2 * i + 1]; if (vale && !vale(t)) return; const [x0, y0] = t.linea[k], [x1, y1] = t.linea[k + 1], ex = x1 - x0, ey = y1 - y0, u = clamp(((x - x0) * ex + (y - y0) * ey) / (ex * ex + ey * ey || 1), 0, 1), d = Math.hypot(x0 + ex * u - x, y0 + ey * u - y); if (d < mejor) { mejor = d; mt = t.i; mk = k; mu = u; } }); if (mt < 0) return null;
    const t = T[mt], [x0, y0] = t.linea[mk], [x1, y1] = t.linea[mk + 1]; let s = Math.hypot(x1 - x0, y1 - y0) * mu; for (let k = 0; k < mk; k++) s += Math.hypot(t.linea[k + 1][0] - t.linea[k][0], t.linea[k + 1][1] - t.linea[k][1]); return { tramo: t, x: x0 + (x1 - x0) * mu, y: y0 + (y1 - y0) * mu, rumbo: Math.atan2(x1 - x0, y1 - y0), lejos: mejor, s };
  }
  override street(_s: number): Street | null { const c = this.calle; return c ? { name: c.tramo.nombre, s0: 0, s1: 0, limit: c.tramo.limite || 50 } : null; }
  /** Hacia dónde va la calle para quien la lleva con ese rumbo; NaN = no va por ninguna. */
  guia(yaw: number): number { const c = this.calle; if (!c || c.lejos > c.tramo.ancho / 2 + 1) return NaN; return !c.tramo.sentido && Math.cos(yaw - c.rumbo) < 0 ? c.rumbo + Math.PI : c.rumbo; }

  /** Lo que hay libre en una calle, de lado a lado, en ese punto del eje, mirando hacia h. Con mediana en medio, `derecha` prefiere el lado bueno: metros a la derecha del eje donde empieza y donde acaba, entre bordillos, coches aparcados y contenedores. false = no hay calzada cerca. */
  libreEn(x: number, y: number, h: number, out: { a: number; b: number }, derecha = false, /** hasta dónde se mira a cada lado, m: en un aparcamiento, todo asfalto, solo lo que es de la calle */ tope = 99): boolean {
    const c = Math.cos(h), s = -Math.sin(h), q = .25, N = 44, alto = this.puentes.length ? this.piso(x, y) : NaN /* al lado de un puente, la calle de abajo no cuenta */; let mejor = 1e9, a = 0, b = 0, i0 = NaN; for (let i = -N; i <= N + 1; i++) { const dentro = i <= N && this.borde(x + c * i * q, y + s * i * q) < -.02 && !(Math.abs(this.piso(x + c * i * q, y + s * i * q) - alto) > 1.5); if (dentro && i0 !== i0) i0 = i; else if (!dentro && i0 === i0) { const lejos = i0 * q > 0 ? i0 * q : (i - 1) * q < 0 ? -(i - 1) * q + +derecha * 4 : 0; if (lejos < mejor && (i - 1 - i0) * q > 2) { mejor = lejos; a = i0 * q; b = (i - 1) * q; } i0 = NaN; } } if (mejor > (b < 0 && derecha ? 11 : 7)) return false; a = Math.max(a, -tope); b = Math.min(b, tope); if (b - a < 2) return false;
    // los coches aparcados que cruzan esta raya: se queda el hueco más ancho
    const { M, r: R } = this.P[0], L = this.tapa; L.length = 0; const xa = x + c * a, ya = y + s * a, xb = x + c * b, yb = y + s * b; R.caja(Math.min(xa, xb), Math.min(ya, yb), Math.max(xa, xb), Math.max(ya, yb), i => { if (i < this.muro0) return; const o = 5 * i, u0 = (M[o] - x) * s - (M[o + 1] - y) * c, u1 = (M[o + 2] - x) * s - (M[o + 3] - y) * c; if (u0 <= 0 === u1 <= 0) return; const t = u0 / (u0 - u1), k = (i - this.muro0) >> 2, d = (M[o] + (M[o + 2] - M[o]) * t - x) * c + (M[o + 1] + (M[o + 3] - M[o + 1]) * t - y) * s, e = L.find(z => z[0] === k); if (e) { e[1] = Math.min(e[1], d); e[2] = Math.max(e[2], d); } else L.push([k, d, d]); });
    // y los contenedores y lo demás que haya plantado en la calzada
    for (const o of this.solidsNear(x + c * (a + b) / 2, y + s * (a + b) / 2, (b - a) / 2 + .4, this.trastos)) { if (o.kind === 'bends') continue; const lejos = Math.abs((o.x - x) * -s + (o.y - y) * c), d = (o.x - x) * c + (o.y - y) * s; if (lejos < o.r + .35 && d > a - .3 && d < b + .3) L.push([-1 - o.index, d - o.r, d + o.r]); }
    if (L.length) { L.sort((u, v) => u[1] - v[1]); let de = a, w = -1, A = a, B = b; for (const [, u, v] of L) { if (u - de > w) { w = u - de; A = de; B = u; } de = Math.max(de, v); } if (b - de > w) { A = de; B = b; } a = A; b = B; } out.a = a; out.b = b; return true;
  } private tapa: [number, number, number][] = []; private trastos: Solid[] = [];
  sitioDe(t: Tramo, a: number, b: number) { return Suelo.sitio(t, a, b); }
  /** Por dónde va quien recorre una calle que está libre de a hasta b: por su derecha si caben dos coches, y si no, por el medio. */
  static sitio(t: Tramo, a: number, b: number): number { const w = b - a, m = Math.min(w > 6.2 ? 1.75 : w > 5 ? 1.55 : 1.4, w / 2); return clamp(t.sentido && w > 4.6 ? 0 : w < 4.9 ? (a + b) / 2 : Math.max((a + b) / 2 + Math.min(w / 4, 2.6), Math.min(carril(t), 2.6)), a + m, b - m); }
  /** El carril más cercano: sitio y rumbo para dejar el coche parado en la calle. De los dos sentidos, el que va hacia el destino; sin destino y con `yaw`, el que ya llevaba. */
  alaCalle(x: number, y: number, yaw = NaN): Sitio { const z = this.carrilDe(x, y, yaw); this.como(); return z; }
  private carrilDe(x: number, y: number, yaw: number): Sitio {
    const corriente = (t: Tramo) => !t.mal && !NO_COCHES.test(t.tipo) && !rapida(t) && !CAMINO.test(t.tipo) && t.largo > 8 && !this.fuera(t.linea[0][0], t.linea[0][1]) && !this.fuera(t.linea[t.linea.length - 1][0], t.linea[t.linea.length - 1][1]);
    // se prueba cada 3 m en las calles de alrededor, de cerca a lejos: vale el primer sitio donde el coche cabe entero en la calzada, sin tocar nada
    let mejor: Sitio | null = null, nota = -1e9; const o = { a: 0, b: 0 }; for (const r of [30, 90, 300, 1200, 6000]) {
      const T = new Set<Tramo>(), S: { t: Tramo; s: number; l: number }[] = []; this.rc.each(x, y, r, i => { const t = this.red.tramos[this.trozos[2 * i]]; if (corriente(t)) T.add(t); }); if (!T.size) continue;
      for (const t of T) for (let s = Math.min(4, t.largo / 2); s <= Math.max(t.largo - 4, t.largo / 2); s += 3) { const p = this.enTramo(t, s), l = Math.hypot(p.x - x, p.y - y); if (l < r) S.push({ t, s, l }); } S.sort((a, b) => a.l - b.l);
      for (const q of S.slice(0, 400)) { this.como(q.t); const p = this.enTramo(q.t, q.s), va = this.destinos?.alReves(q.t, q.s), al = !q.t.sentido && (va ?? (yaw === yaw ? Math.cos(yaw - p.rumbo) : (x - p.x) * Math.cos(p.rumbo) - (y - p.y) * Math.sin(p.rumbo)) < 0); for (const otra of q.t.sentido ? [0] : [0, Math.PI]) { const h = (al ? p.rumbo + Math.PI : p.rumbo) + otra; let A = -99, B = 99, hay = true; for (const k of [-2.7, -1.4, 0, 1.4, 2.7]) if (this.libreEn(p.x + Math.sin(h) * k, p.y + Math.cos(h) * k, h, o, !q.t.sentido, anchura(q.t))) { A = Math.max(A, o.a); B = Math.min(B, o.b); } else hay = false; if ((!hay || B - A < 2.3) && this.lista(p.x, p.y)) continue; const d = hay ? Suelo.sitio(q.t, A, B) : carril(q.t), z = { x: p.x + Math.cos(h) * d, y: p.y - Math.sin(h) * d, rumbo: h }, v = this.cabe(z) - (this.hueco(z.x, z.y, z.x + Math.sin(h) * 14, z.y + Math.cos(h) * 14, this.height(z.y, z.x) + .5) < .75 || this.muere(q.t, Math.cos(h - p.rumbo) > 0) && (Math.cos(h - p.rumbo) > 0 ? q.t.largo - q.s : q.s) < 45 ? .4 : 0) /* de cara a una pared o al fondo de una calle sin salida no sirve: mejor al otro lado o en otro sitio */; if (v >= 1) return z; if (v - q.l * .003 > nota) { nota = v - q.l * .003; mejor = z; } } }
      if (mejor && r > 90) break;
    } return mejor ?? { x, y, rumbo: yaw === yaw ? yaw : 0 };
  }
  /** ¿Por ese lado la calle no lleva a ninguna otra? */
  private muere(t: Tramo, alFinal: boolean) { return !(this.red.de[alFinal ? t.b : t.a] ?? []).some(i => i !== t.i && !this.red.tramos[i].mal && !NO_COCHES.test(this.red.tramos[i].tipo) && !CAMINO.test(this.red.tramos[i].tipo)); }
  /** El que se pasea solo; con un sitio elegido, va hasta él. */
  piloto(car: Car): Piloto { return new Taxi(car, this); }
  /** Una mano floja en el volante, para los niños. */
  ayuda(car: Car, manos: Driver): Ayuda { return new Ayuda(car, this, manos); }
  /** Las calles que pasan a menos de r metros. */
  tramosCerca(x: number, y: number, r: number): Set<Tramo> { const o = new Set<Tramo>(); this.rc.each(x, y, r, i => { o.add(this.red.tramos[this.trozos[2 * i]]); }); return o; }
  /** Punto a s metros de a, con el rumbo de a hacia b. */
  enTramo(t: Tramo, s: number): Sitio { let q = s; const L = t.linea; for (let k = 1; k < L.length; k++) { const dx = L[k][0] - L[k - 1][0], dy = L[k][1] - L[k - 1][1], l = Math.hypot(dx, dy); if (q <= l || k === L.length - 1) { const u = l ? q / l : 0; return { x: L[k - 1][0] + dx * u, y: L[k - 1][1] + dy * u, rumbo: Math.atan2(dx, dy) }; } q -= l; } return { x: L[0][0], y: L[0][1], rumbo: 0 }; }
  /** 1 = el coche cabe ahí entero: en la calzada, con un palmo hasta el bordillo, y sin nada a menos de medio metro. Menos, según lo que estorbe. */
  private cabe(p: Sitio): number {
    let v = 1; const c = Math.cos(p.rumbo), n = Math.sin(p.rumbo), W = this.wallsNear(p.x, p.y, 3.4), S = this.solidsNear(p.x, p.y, 3.4); for (const b of [-2.4, -1.4, 0, 1.4, 2.4]) for (const a of [-.95, .95]) { const x = p.x + a * c + b * n, y = p.y - a * n + b * c; if (this.lista(x, y) && this.borde(x, y) > -.18) v -= .1; for (const o of S) if (o.kind !== 'bends' && Math.hypot(o.x - x, o.y - y) < o.r + .5) v -= .1; for (const w of W) { const ex = w.x1 - w.x0, ey = w.y1 - w.y0, t = clamp(((x - w.x0) * ex + (y - w.y0) * ey) / (ex * ex + ey * ey || 1), 0, 1); if (Math.hypot(w.x0 + ex * t - x, w.y0 + ey * t - y) < .5) v -= .2; } } if (this.dentro(p.x, p.y)) v -= 2; return v;
  }
}

/** Un objeto que no está en ningún sitio: rellena los números que aún no usa nadie. */
const NADA: Solid = { index: -1, x: 1e7, y: 1e7, r: 0, top: -1e4, type: '', kind: 'bends', mass: 0 };
function paredes(M: Float32Array, clase: Uint8Array, de: Uint8Array, a: Uint8Array, sigue: Int32Array, bajo: Float32Array | null, desde: number): Paredes {
  const n = clase.length, B = new Float32Array(4 * n); for (let i = 0; i < n; i++) { const o = 5 * i; B[4 * i] = Math.min(M[o], M[o + 2]); B[4 * i + 1] = Math.min(M[o + 1], M[o + 3]); B[4 * i + 2] = Math.max(M[o], M[o + 2]); B[4 * i + 3] = Math.max(M[o + 1], M[o + 3]); } return { M, clase, de, a, sigue, bajo, desde, r: new Rejilla(B, 16), puntas: [] };
}
/** Lo que se abren hacia fuera y hacia atrás los pretiles en cada punta del puente, m: la calle que llega suele ser más ancha que el tablero, y al lado hay un barranco. */
const ALETA = 3.5;
/** Los pretiles de unos trozos de puente (x0 y0 z0 x1 y1 z1 medio lados), con la cara buena hacia el tablero: x0 y0 x1 y1 y las cotas de arriba y de abajo. Donde dos tableros van pegados, entre ellos no hay ninguno; y ninguno cruza la entrada de otro. */
function pretiles(F: Float32Array): Float32Array {
  const o: number[] = [], n = F.length;
  /** ese punto cae en otro tablero, o a menos de `mas` metros por delante de él */
  const pisa = (x: number, y: number, z: number, i: number, mas: number) => { for (let j = 0; j < n; j += 8) { if (j === i) continue; const ex = F[j + 3] - F[j], ey = F[j + 4] - F[j + 1], l = Math.hypot(ex, ey) || 1, dx = x - F[j], dy = y - F[j + 1], a = (dx * ex + dy * ey) / l; if (a > -mas && a < l + mas && Math.abs(dx * ey - dy * ex) / l < F[j + 6] + .05 && Math.abs(z - F[j + 2]) < 2) return true; } return false; };
  /** hay otro trozo que acaba ahí (k = 3) o que empieza ahí (k = 0) */
  const sigue = (x: number, y: number, k: number) => { for (let j = k; j < n; j += 8) if (Math.hypot(F[j] - x, F[j + 1] - y) < .3) return true; return false; };
  for (let i = 0; i < n; i += 8) {
    const [x0, y0, z0, x1, y1, z1, m, q] = F.subarray(i, i + 8), l = Math.hypot(x1 - x0, y1 - y0) || 1, u = (x1 - x0) / l, v = (y1 - y0) / l, a = v * m, b = -u * m, w = ALETA, z = Math.max(z0, z1), abajo = Math.min(z0, z1) - .5;
    const pon = (xa: number, ya: number, xb: number, yb: number, mas = 0) => { if (!pisa((xa + xb) / 2, (ya + yb) / 2, z, i, mas) && !(mas && (pisa(xa, ya, z, i, mas) || pisa(xb, yb, z, i, mas)))) o.push(xa, ya, xb, yb, z + .95, abajo); };
    if (q & 1) pon(x0 - a, y0 - b, x1 - a, y1 - b); if (q & 2) pon(x1 + a, y1 + b, x0 + a, y0 + b);
    if (!sigue(x0, y0, 3)) { if (q & 1) pon(x0 - a - (v + u) * w, y0 - b + (u - v) * w, x0 - a, y0 - b, 9); if (q & 2) pon(x0 + a, y0 + b, x0 + a + (v - u) * w, y0 + b - (u + v) * w, 9); }
    if (!sigue(x1, y1, 0)) { if (q & 1) pon(x1 - a, y1 - b, x1 - a + (u - v) * w, y1 - b + (u + v) * w, 9); if (q & 2) pon(x1 + a + (u + v) * w, y1 + b + (v - u) * w, x1 + a, y1 + b, 9); }
  } return Float32Array.from(o);
}
/** Números seguidos que se dan y se devuelven: el primer hueco en el que quepan. */
class Reserva {
  readonly desde: number; private hasta: number; private L: [number, number][] = []; constructor(desde: number, cuantos: number) { this.desde = desde; this.hasta = desde + cuantos; }
  pide(n: number): number { let a = this.desde; for (let i = 0; i <= this.L.length; i++) { const q = this.L[i]; if ((q ? q[0] : this.hasta) - a >= n) { this.L.splice(i, 0, [a, a + n]); return a; } a = q ? q[1] : a; } return -1; }
  suelta(a: number) { const i = this.L.findIndex(q => q[0] === a); if (i >= 0) this.L.splice(i, 1); }
}

/** Cajas (x0 y0 x1 y1) repartidas en celdas cuadradas. Con índices sueltos y sin objetos: 200.000 muros caben en unos megas y se reparten en un instante. */
export class Rejilla {
  private x0 = 0; private y0 = 0; private w = 1; private h = 1; private lado: number; private desde: Int32Array; private cosas: Int32Array; private visto: Uint32Array; private vez = 0;
  constructor(B: Float32Array, lado: number) {
    const n = B.length / 4; this.lado = lado; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < n; i++) { const o = 4 * i; if (B[o] < x0) x0 = B[o]; if (B[o + 1] < y0) y0 = B[o + 1]; if (B[o + 2] > x1) x1 = B[o + 2]; if (B[o + 3] > y1) y1 = B[o + 3]; } if (!n) x0 = y0 = x1 = y1 = 0;
    this.x0 = x0; this.y0 = y0; this.w = Math.floor((x1 - x0) / lado) + 1; this.h = Math.floor((y1 - y0) / lado) + 1; this.visto = new Uint32Array(n); const D = this.desde = new Int32Array(this.w * this.h + 1), W = this.w;
    for (let i = 0; i < n; i++) { const o = 4 * i; for (let j = this.fila(B[o + 1]), J = this.fila(B[o + 3]); j <= J; j++) for (let k = this.col(B[o]), K = this.col(B[o + 2]); k <= K; k++) D[j * W + k + 1]++; } for (let c = 1; c < D.length; c++) D[c] += D[c - 1]; const at = D.slice(), I = this.cosas = new Int32Array(D[D.length - 1]);
    for (let i = 0; i < n; i++) { const o = 4 * i; for (let j = this.fila(B[o + 1]), J = this.fila(B[o + 3]); j <= J; j++) for (let k = this.col(B[o]), K = this.col(B[o + 2]); k <= K; k++) I[at[j * W + k]++] = i; }
  }
  private col(x: number) { return clamp(Math.floor((x - this.x0) / this.lado), 0, this.w - 1); }
  private fila(y: number) { return clamp(Math.floor((y - this.y0) / this.lado), 0, this.h - 1); }
  each(x: number, y: number, r: number, f: (i: number) => void) { this.caja(x - r, y - r, x + r, y + r, f); }
  caja(x0: number, y0: number, x1: number, y1: number, f: (i: number) => void) {
    if (!this.visto.length || x1 < this.x0 || y1 < this.y0 || x0 > this.x0 + this.w * this.lado || y0 > this.y0 + this.h * this.lado) return; const t = ++this.vez, D = this.desde, I = this.cosas, V = this.visto;
    for (let j = this.fila(y0), J = this.fila(y1); j <= J; j++) for (let c = j * this.w + this.col(x0), e = j * this.w + this.col(x1); c <= e; c++) for (let k = D[c]; k < D[c + 1]; k++) { const i = I[k]; if (V[i] !== t) { V[i] = t; f(i); } }
  }
}
