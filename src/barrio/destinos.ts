/** A dónde vamos: la lista de sitios del barrio, el camino por sus calles hasta el elegido y la flecha que lo enseña.
 *
 *  CÓMO SE USA, desde la interfaz (G = el juego; en la ciudad del circuito, G.destinos es null):
 *
 *    G.destinos.lista        [{ id, nombre, tipo, calle }…]   para los botones de elegir. `tipo` dice el dibujo: supercargador, colegio, avion, tienda, casa…
 *    G.destinos.elige(id)    pone ese sitio y saca la flecha. false = no existe, o no hay calle que llegue
 *    G.destinos.quita()      sin destino
 *    G.destinos.otro()       lo que hacen la tecla G y la cruceta abajo del mando: el sitio siguiente de la lista; otra vez, sin destino
 *    G.destinos.actual       null = sin destino. Si no, al día en cada imagen: { id, nombre, tipo, metros, giro, faltan }
 *                              metros   los que quedan por la calle
 *                              giro     lo siguiente que hay que hacer: 'recto', 'izquierda', 'derecha', 'vuelta' (dar la vuelta) o 'aqui' (ya se ve el sitio)
 *                              faltan   metros hasta hacerlo
 *    G.destinos.llegada      null, o { id, nombre, tipo, hace } mientras se ve «¡Has llegado!» (LETRERO segundos). El letrero lo pinta src/barrio/letrero.ts
 *    G.destinos.cargando     true mientras sube la batería: el coche está quieto en el supercargador
 *
 *  Al elegir se calcula una sola vez lo que queda hasta el sitio desde TODAS las calles a la vez, de atrás hacia delante. Por eso no hay nada que rehacer: si el niño se equivoca o se da la vuelta, la calle en la que esté ya sabe por dónde se sigue.
 *  La flecha se pinta en flecha.ts; aquí se decide dónde está y hacia dónde apunta. TypeScript sin navegador: se prueba en Node (test/barrio_destinos.ts). */
import type { Car, Controls } from '../physics/car.ts';
import type { Destino, Flecha, Guiado, Llegada, Lugar } from '../world/track.ts';
import { mapaDe, Piloto, type Ritmo } from './piloto.ts';
import type { Suelo } from './suelo.ts';
import { alReves, CAMINO, carril, type Cerca, NO_COCHES, pasos, type Pasos, rapida, rumboDe, type Tramo } from './vias.ts';

export const DESTINOS = {
  /** se ha llegado: metros hasta el sitio, y m/s */ cerca: 12, despacio: 5, /** en un aparcamiento, desde cuántos metros se va derecho al sitio si no hay nada en medio; y metros detrás de una esquina en los que manda el sitio y no la esquina */ derecho: 45, tras: 12, /** segundos de letrero */ letrero: 2.4,
  /** batería que sube cada segundo en el supercargador, y metros a los que llega el cable */ carga: .035, cable: 14,
  /** la flecha, metros por delante: parado, por cada m/s, y como mucho */ delante: [25, 1.6, 40], /** metros del suelo a lo más bajo de ella */ alta: .8, /** lo más cerca que se pone del coche, y lo que se aparta de su frente, rad */ junto: 9, lado: .40,
  /** desde cuántos radianes un giro es un giro */ giro: .55,
  /** lo que cuesta dar la vuelta, en metros de rodeo: a media calle, al final de una calle, y donde no hay salida */ vuelta: [110, 70, 20],
};
/** Metros de camino que se miran por delante. */
const VISTA = 130, NUNCA = 1e9, /** lo que pesa un metro a contramano */ CONTRA = 25, /** calles con sentido que se cuentan para saber qué entrada de un sitio está más a mano */ VECINAS = 780;
const { sin, cos, atan2, hypot, abs, min, max, PI, exp, sign, floor } = Math, clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), gira = (a: number) => a - Math.round(a / (2 * PI)) * 2 * PI, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Las calles vistas como tramos con sentido (2·i de a hacia b, 2·i + 1 de b hacia a) y los pasos de uno a otro. */
export class Vias {
  readonly T: Tramo[]; /** cuánto cuesta cada metro; 0 = por ahí no se manda a nadie */ readonly peso: Float32Array;
  /** los pasos, contados desde donde acaban */ readonly viene: Pasos;
  constructor(T: Tramo[], peso: Float32Array, viene: Pasos) { this.T = T; this.peso = peso; this.viene = viene; }

  /** Las del niño: puede dar la vuelta donde quiera, y por un camino de tierra o una vía rápida solo se pasa si no hay otra cosa. A contramano no se le manda nunca, salvo que no haya otra manera de llegar: cuesta 25 veces más. */
  static deNinos(S: Suelo): Vias {
    const T = S.red.tramos, w = new Float32Array(2 * T.length); for (const t of T) { const no = t.mal || NO_COCHES.test(t.tipo) || t.largo < .5 || t.linea.some(q => S.fuera(q[0], q[1])), p = no ? 0 : (CAMINO.test(t.tipo) || t.ancho < 2.7 ? 4 : rapida(t) ? 3 : /service/.test(t.tipo) ? 1.4 : 1); w[2 * t.i] = p; w[2 * t.i + 1] = t.sentido ? p * CONTRA : p; }
    return new Vias(T, w, alReves(pasos(w.length, (e, da) => { if (!w[e]) return; const t = T[e >> 1], n = e & 1 ? t.a : t.b, h = rumboDe(T, e, true); let otras = 0; for (const j of S.red.de[n] ?? []) if (j !== t.i) for (let f = 2 * j; f <= 2 * j + 1; f++) if (w[f] && (f & 1 ? T[j].b : T[j].a) === n) { const d = abs(gira(rumboDe(T, f, false) - h)); otras++; da(f, 5 * d * d + (d > 2.2 ? 45 : 0)); } if (w[e ^ 1]) da(e ^ 1, DESTINOS.vuelta[otras ? 1 : 2]); })));
  }
  /** Las del robot: las del piloto, que no da la vuelta nunca. */
  static deRobot(S: Suelo): Vias { const M = mapaDe(S), P = M.llega; return new Vias(M.T, Float32Array.from(M.vale), { de: P.de, a: P.a, x: P.x.map(d => 5 * d * d) }); }
}

/** Lo que queda hasta un sitio desde cada calle, por el mejor camino. */
export class Campo {
  /** desde que se entra en la calle: metros con sus rodeos (para comparar) y metros de verdad */ readonly c: Float64Array; readonly m: Float64Array;
  /** lo que cuesta desde que se acaba la calle, y por cuál se sigue: −1 = no se llega, e ^ 1 = dar la vuelta */ readonly n: Float64Array; readonly sig: Int32Array;
  readonly V: Vias; readonly meta: { t: Tramo; s: number; x: number; y: number };
  /** un montón de tramos por mirar, el de menos arriba; cuántos hay en él, cuántos se han mirado ya y lo que costaba el último */ private H: Int32Array; private Q: Float64Array; private hay = 0; private vistos = 0; private va = 0; private hecho: Uint8Array;
  /** Con `tope`, solo los tramos más cercanos: para comparar un sitio con otro basta. Los demás, con acaba(). */
  constructor(V: Vias, meta: { t: Tramo; s: number; x: number; y: number }, tope = Infinity) {
    const N = V.peso.length, w = V.peso; this.V = V; this.meta = meta; const c = this.c = new Float64Array(N).fill(NUNCA), m = this.m = new Float64Array(N).fill(NUNCA); this.n = new Float64Array(N).fill(NUNCA); this.sig = new Int32Array(N).fill(-1); this.hecho = new Uint8Array(N); this.H = new Int32Array(256); this.Q = new Float64Array(256);
    for (const e of [2 * meta.t.i, 2 * meta.t.i + 1]) if (w[e]) { m[e] = e & 1 ? meta.t.largo - meta.s : meta.s; c[e] = m[e] * w[e]; this.mete(e, c[e]); } this.anda(tope);
  }
  private mete(e: number, v: number) { let i = this.hay++; if (i === this.H.length) { const H = new Int32Array(2 * i), Q = new Float64Array(2 * i); H.set(this.H); Q.set(this.Q); this.H = H; this.Q = Q; } const H = this.H, Q = this.Q; while (i) { const p = (i - 1) >> 1; if (Q[p] <= v) break; H[i] = H[p]; Q[i] = Q[p]; i = p; } H[i] = e; Q[i] = v; }
  private saca(): number { const H = this.H, Q = this.Q, e = H[0], l = --this.hay, a = H[l], v = Q[l]; let i = 0; for (;;) { let q = 2 * i + 1; if (q >= l) break; if (q + 1 < l && Q[q + 1] < Q[q]) q++; if (Q[q] >= v) break; H[i] = H[q]; Q[i] = Q[q]; i = q; } H[i] = a; Q[i] = v; return e; }
  /** Del sitio hacia fuera, de los que menos cuestan a los que más, hasta haber mirado `tope`. */
  private anda(tope: number) { const { c, m, n, sig, hecho } = this, { T, peso: w, viene: { de, a, x } } = this.V; while (this.hay && this.vistos < tope) { const f = this.saca(); if (hecho[f]) continue; hecho[f] = 1; this.vistos++; const cf = this.va = c[f]; for (let q = de[f]; q < de[f + 1]; q++) { const e = a[q], v = cf + x[q]; if (v >= n[e]) continue; n[e] = v; sig[e] = f; const l = T[e >> 1].largo, u = v + l * w[e]; if (u < c[e]) { c[e] = u; m[e] = m[f] + l; this.mete(e, u); } } } }
  acaba(): this { this.anda(Infinity); this.H = new Int32Array(0); this.Q = new Float64Array(0); return this; }
  /** ¿Está el sitio en esta calle, delante de quien va por ella a s metros de su entrada? Metros hasta él; −1 = no. */
  delante(e: number, s: number): number { const G = this.meta; if (e >> 1 !== G.t.i) return -1; const a = (e & 1 ? G.t.largo - G.s : G.s) - s; return a > -5 ? max(a, 0) : -1; }
  /** Lo que queda desde un punto de una calle, siguiendo hacia delante. */
  resta(e: number, s: number): number { const w = this.V.peso[e], a = this.delante(e, s); if (a >= 0) return a * w; const l = max(this.V.T[e >> 1].largo - s, 0); return l * w + this.n[e]; }
  /** Lo que cuesta llegar desde las `n` calles más cercanas: menos es más a mano. NUNCA = no hay tantas que lleguen. */
  aMano(n: number): number { return this.vistos < n ? NUNCA : this.va; }
  /** Desde esta calle se llega, en un sentido o en el otro. */
  llega(t: Tramo): boolean { return this.c[2 * t.i] < NUNCA || this.c[2 * t.i + 1] < NUNCA; }
  metros(e: number, s: number): number { const a = this.delante(e, s); if (a >= 0) return a; const f = this.sig[e]; return f < 0 ? NUNCA : max(this.V.T[e >> 1].largo - s, 0) + this.m[f]; }
}

/** Dónde está el coche dentro de la red: por qué tramo va, a cuántos metros de su entrada, y si lo que toca es dar la vuelta. */
interface Aqui { e: number; s: number; vuelta: boolean }

export class Destinos implements Guiado {
  readonly lista: readonly Lugar[]; actual: Destino | null = null; llegada: Llegada | null = null; cargando = false;
  /** lo que pinta flecha.ts */ readonly flecha: Flecha = { x: 0, y: 0, z: 0, a: 0, dobla: 0, baja: 0, ve: 0, salto: 0 };
  /** el camino de ahora, un punto por metro desde el coche, para quien quiera mirarlo */ readonly x: number[] = []; readonly y: number[] = [];
  private S: Suelo; private vias: Vias | null = null; private viasRobot: Vias | null = null; private campo: Campo | null = null; /** para el robot, que no da la vuelta; se calcula si alguien lo pide */ private robot: Campo | null = null; private lugar: Lugar | null = null; private ultimo = -1; /** se puede ir derecho al sitio; > 0, sí */ private recto = 0;
  private aqui: Aqui | null = null; private tic = 0; private nudos: { i: number; e: number; f: number }[] = []; private final = -1; private nuevo = true; private suena: 'sitio' | 'elige' | 'quita' | null = null; private va = { x: 0, y: 0 }; private cuenta = { t: 0, s: 0 };

  /** donde se carga la batería, se ofrezca o no como sitio */ private readonly cargas: Lugar[];
  constructor(S: Suelo, lista: (Lugar & { callado?: number })[]) { this.S = S; this.lista = lista.filter(l => !l.callado); this.cargas = lista.filter(l => /carga/i.test(l.tipo)); }

  // ---------------------------------------------------------------- lo que piden los botones
  elige(id: string): boolean {
    const i = this.lista.findIndex(q => q.id === id), l = this.lista[i]; if (!l) return false; const c = this.hazCampo(l, this.vias ??= Vias.deNinos(this.S)); if (!c) return false;
    this.ultimo = i; this.lugar = l; this.campo = c; this.robot = null; this.aqui = null; this.nuevo = true; this.tic = this.recto = 0; this.llegada = null; this.actual = { id: l.id, nombre: l.nombre, tipo: l.tipo, metros: 0, giro: 'recto', faltan: 0 }; this.suena = 'elige'; return true;
  }
  quita() { if (!this.lugar) return; this.lugar = this.campo = this.robot = this.actual = this.aqui = null; this.suena = 'quita'; }
  /** El siguiente de la lista que no esté aquí al lado; si ya había uno puesto, ninguno. */
  otro() { if (this.lugar) { this.quita(); return; } const n = this.lista.length; for (let k = 1; k <= n; k++) { const l = this.lista[(this.ultimo + k + n) % n]; if (n > 1 && hypot(l.x - this.va.x, l.y - this.va.y) < 40) continue; if (this.elige(l.id)) return; } }
  /** El sonido que toca ahora, una vez cada uno. */
  toque() { const s = this.suena; this.suena = null; return s; }

  /** El punto de la calle al que se va. De las calles que hay al lado del sitio, aquella a la que menos cuesta llegar desde las de alrededor; la que dice el sitio parte con ventaja. Así no se manda a nadie a dar un rodeo para entrar por el otro sentido. */
  private hazCampo(l: Lugar, V: Vias): Campo | null {
    const S = this.S, w = V.peso, vale = (t: Tramo) => !!(w[2 * t.i] || w[2 * t.i + 1]), L: Cerca[] = []; for (const t of S.tramosCerca(l.x, l.y, 45)) { const q = vale(t) ? S.calleEn(l.x, l.y, 45, z => z === t) : null; if (q) L.push(q); }
    if (!L.length) { const q = S.calleEn(l.x, l.y, 90, vale); if (q) L.push(q); } L.sort((a, b) => a.lejos - b.lejos);
    let mejor: Campo | null = null, nota = Infinity; for (const q of L.slice(0, 10)) { const C = new Campo(V, { t: q.tramo, s: q.s, x: q.x, y: q.y }, VECINAS), n = C.aMano(VECINAS) + 6 * q.lejos - (l.calle && q.tramo.nombre === l.calle ? 80 : 0); if (n < nota) { nota = n; mejor = C; } } return mejor && (mejor as Campo).acaba();
  }
  /** Lo que queda desde cada calle para quien no puede dar la vuelta. */
  get delRobot(): Campo | null { return this.lugar ? this.robot ??= this.hazCampo(this.lugar, this.viasRobot ??= Vias.deRobot(this.S)) : null; }

  // ---------------------------------------------------------------- cada imagen
  /** El coche se ha movido. conduce = false: menú, pausa o repetición; sin flecha. */
  sigue(car: Car, dt: number, conduce: boolean) {
    const x = car.pos[0], y = car.pos[1], h = car.yaw, v = car.speed, F = this.flecha; if (hypot(x - this.va.x, y - this.va.y) > 25) { this.nuevo = true; this.aqui = null; } this.va.x = x; this.va.y = y; F.salto = max(0, F.salto - dt);
    if (this.llegada && (this.llegada.hace += dt) > DESTINOS.letrero) this.llegada = null; this.cargando = false; if (!conduce) { F.ve = 0; this.nuevo = true; return; } this.enchufa(car, dt, x, y, v);
    const C = this.campo, l = this.lugar, A = this.actual; if (!C || !l || !A) { F.ve = max(0, F.ve - dt / .2); return; }
    const R = this.robot?.meta;      // el robot puede tener su parada en otra calle de al lado
    if (min(hypot(x - l.x, y - l.y), hypot(x - C.meta.x, y - C.meta.y), R ? hypot(x - R.x, y - R.y) : Infinity) < DESTINOS.cerca && abs(v) < DESTINOS.despacio) { this.llegada = { id: l.id, nombre: l.nombre, tipo: l.tipo, hace: 0 }; this.lugar = this.campo = this.robot = this.actual = this.aqui = null; this.suena = 'sitio'; return; }
    if (this.tic++ % 5 === 0 || !this.aqui) { this.situa(C, x, y, h); this.recto = this.derecho(C, x, y) ? 3 : this.recto - 1; } this.guia(C, A, x, y, h, v, dt);
  }
  /** Quieto en el supercargador, la batería sube a ojos vista. */
  private enchufa(car: Car, dt: number, x: number, y: number, v: number) { if (abs(v) > .25 || car.drive.soc >= 1) return; for (const l of this.cargas) if (hypot(l.x - x, l.y - y) < DESTINOS.cable) { car.drive.soc = min(1, car.drive.soc + DESTINOS.carga * dt); this.cargando = true; return; } }

  /** Por qué calle va el coche. Primero, las que de verdad tiene debajo; entre ellas, la que mejor casa con hacia dónde mira y menos deja por andar. */
  private situa(C: Campo, x: number, y: number, h: number) {
    const S = this.S, antes = this.aqui, L: { e: number; s: number; f: number; d: number; l: number }[] = []; let cerca = 1e9;
    for (const t of S.tramosCerca(x, y, 16)) { if (!C.llega(t)) continue; const q = S.calleEn(x, y, 16, z => z === t); if (!q) continue; const f = max(0, q.lejos - t.ancho / 2); cerca = min(cerca, f); for (let r = 0; r < 2; r++) L.push({ e: 2 * t.i + r, s: r ? t.largo - q.s : q.s, f, d: abs(gira(q.rumbo + r * PI - h)), l: q.lejos }); }
    let mejor: Aqui | null = null, nota = NUNCA; for (const q of L) {
      if (q.f > cerca + 1 || q.d > 1.75) continue; const T = C.V.T[q.e >> 1], sigue = C.resta(q.e, q.s), o = q.e ^ 1, da = DESTINOS.vuelta[0] + C.resta(o, T.largo - q.s), igual = antes && antes.e === q.e, vuelta = da + (igual && antes.vuelta ? -40 : 0) < sigue, n = min(sigue, da) + 100 * max(0, q.d - .5) ** 2 + 2 * q.l - (igual ? 12 : 0); if (n < nota) { nota = n; mejor = { e: q.e, s: q.s, vuelta }; }
    } this.aqui = mejor;
  }

  /** En un aparcamiento, ¿se ve el sitio y se puede ir derecho a él? Todo calzada y nada en medio, a lo ancho del coche. */
  private derecho(C: Campo, x: number, y: number): boolean {
    const S = this.S, G = C.meta, dx = G.x - x, dy = G.y - y, d = hypot(dx, dy); if (!/service/.test(G.t.tipo) || d > DESTINOS.derecho || d < 1) return false; const ox = dy / d * .9, oy = -dx / d * .9, n = Math.ceil(d / 2), z = S.height(y, x) + .4;
    for (let k = 1; k < n; k++) { const px = x + dx * k / n, py = y + dy * k / n; if (S.borde(px + ox, py + oy) > -.1 || S.borde(px - ox, py - oy) > -.1) return false; } return S.hueco(x + ox, y + oy, G.x + ox, G.y + oy, z) >= 1 && S.hueco(x - ox, y - oy, G.x - ox, G.y - oy, z) >= 1;
  }
  /** De los dos sentidos de una calle, por el que se va: true = de b hacia a; null = sin destino, o da igual. La tecla R deja el coche mirando hacia ahí. */
  alReves(t: Tramo, s: number): boolean | null { const C = this.campo; if (!C) return null; const a = C.resta(2 * t.i, s), b = C.resta(2 * t.i + 1, t.largo - s); return abs(a - b) < 1 ? null : b < a; }

  /** Metros que se han andado de la calle de ahora: se mira en cada imagen, para que la flecha no vaya a saltos. */
  private anda(q: Aqui, x: number, y: number) { const t = this.S.red.tramos[q.e >> 1], L = t.linea; let b = 1e9, s = 0, at = 0; for (let k = 1; k < L.length; k++) { const ex = L[k][0] - L[k - 1][0], ey = L[k][1] - L[k - 1][1], l = hypot(ex, ey), u = l ? clamp(((x - L[k - 1][0]) * ex + (y - L[k - 1][1]) * ey) / (l * l), 0, 1) : 0, d = hypot(L[k - 1][0] + ex * u - x, L[k - 1][1] + ey * u - y); if (d < b) { b = d; at = s + l * u; } s += l; } q.s = q.e & 1 ? t.largo - at : at; }

  /** Un trozo de calle, un punto por metro, por su derecha. */
  private pon(e: number, s0: number, s1: number, resto: number): number {
    const t = this.S.red.tramos[e >> 1], L = t.linea, n = L.length, va = !(e & 1), lado = min(carril(t), 1.9); let s = 0, q = s0 + resto; for (let k = 1; k < n && q <= s1; k++) { const p = va ? L[k - 1] : L[n - k], r = va ? L[k] : L[n - 1 - k], dx = r[0] - p[0], dy = r[1] - p[1], l = hypot(dx, dy); if (!l) continue; while (q <= s + l && q <= s1) { const u = (q - s) / l; this.x.push(p[0] + dx * u + dy / l * lado); this.y.push(p[1] + dy * u - dx / l * lado); q += 1; } s += l; } return q - s1;
  }
  /** El camino por delante, hasta VISTA metros o hasta el sitio. */
  private traza(C: Campo, q: Aqui) {
    const X = this.x, Y = this.y, T = C.V.T; X.length = Y.length = this.nudos.length = 0; this.final = -1; let e = q.e, s = q.s, resto = 0;
    for (let v = 0; v < 60 && X.length < VISTA; v++) { const a = C.delante(e, s), t = T[e >> 1]; if (a >= 0) { this.pon(e, s, s + a, resto); X.push(C.meta.x); Y.push(C.meta.y); this.final = X.length - 1; return; } resto = this.pon(e, s, t.largo, resto); const f = C.sig[e]; if (f < 0) return; this.nudos.push({ i: X.length, e, f }); if (f === (e ^ 1)) return; e = f; s = 0; }
  }
  /** Rumbo del camino entre dos de sus puntos; NaN si no los hay. */
  private hacia(i: number, j: number): number { const X = this.x, Y = this.y, n = X.length - 1; i = clamp(i, 0, n); j = clamp(j, 0, n); return i === j ? NaN : atan2(X[j] - X[i], Y[j] - Y[i]); }

  /** El próximo giro de verdad: donde hay que elegir, o donde la calle dobla mucho. i = metros hasta él, g = lo que se gira (+ = a la derecha) */
  private esquina(h: number): { i: number; h0: number; g: number; da: boolean } | null {
    const T = this.S.red.tramos, n = this.x.length - 1; for (const q of this.nudos) {
      const h0 = q.i >= 3 ? this.hacia(q.i - 9, q.i - 2) : rumboDe(T, q.e, true); if (q.f === (q.e ^ 1)) return { i: q.i, h0: h0 === h0 ? h0 : h, g: -PI, da: true }; const h1 = q.i + 4 <= n ? this.hacia(q.i + 2, q.i + 10) : rumboDe(T, q.f, false), g = gira(h1 - h0); if (!(abs(g) > DESTINOS.giro)) continue;
      const t = T[q.e >> 1], nudo = q.e & 1 ? t.a : t.b; let otras = 0; for (const j of this.S.red.de[nudo] ?? []) if (j !== q.e >> 1 && j !== q.f >> 1 && !NO_COCHES.test(T[j].tipo) && !T[j].mal) otras++; if (otras || abs(g) > .9) return { i: q.i, h0, g: clamp(g, -2.6, 2.6), da: false };
    } return null;
  }

  /** Dónde se pone la flecha y hacia dónde apunta, y lo que dice el aviso de arriba. */
  private guia(C: Campo, A: Destino, x: number, y: number, h: number, v: number, dt: number) {
    const F = this.flecha, D = DESTINOS, S = this.S, q = this.aqui; let tx: number, ty: number, a: number, dobla = 0, baja = 0;
    const largo = clamp(D.delante[0] + D.delante[1] * max(v, 0), D.delante[0], D.delante[2]);
    if (this.recto > 0) { tx = C.meta.x; ty = C.meta.y; baja = 1; a = atan2(tx - x, ty - y); A.metros = A.faltan = hypot(tx - x, ty - y); A.giro = 'aqui'; }      // se ve: derecho a él
    else if (!q) {                                                                                   // fuera de las calles: hacia la más cercana
      const p = this.fuera(C, x, y); tx = p.x; ty = p.y; a = atan2(tx - x, ty - y); const d = hypot(tx - x, ty - y), b = gira(a - h); A.metros = d + p.m; A.giro = abs(b) < .6 ? 'recto' : abs(b) > 2.4 ? 'vuelta' : b > 0 ? 'derecha' : 'izquierda'; A.faltan = 0; if (d > largo) { tx = x + sin(a) * largo; ty = y + cos(a) * largo; }
    } else {
      this.anda(q, x, y); this.traza(C, q); const X = this.x, Y = this.y, n = X.length - 1, c = q.vuelta ? { i: 13, h0: h, g: -PI, da: true } : this.esquina(h), aqui = this.final >= 0 && (!c || this.final < c.i + D.tras) && !q.vuelta;
      A.metros = q.vuelta ? 20 + C.metros(q.e ^ 1, C.V.T[q.e >> 1].largo - q.s) : C.metros(q.e, q.s); A.giro = q.vuelta || c?.da && c.i < 90 ? 'vuelta' : aqui && this.final < 60 ? 'aqui' : c && c.i < 100 ? c.g > 0 ? 'derecha' : 'izquierda' : 'recto'; A.faltan = A.giro === 'recto' ? c ? c.i : A.metros : A.giro === 'aqui' ? this.final : c ? c.i : 0;
      if (q.vuelta) { tx = x + sin(h) * 13; ty = y + cos(h) * 13; a = h; dobla = -PI; }
      else if (n < 1) { tx = C.meta.x; ty = C.meta.y; a = h; baja = 1; }
      else {
        const hasta = c ? max(c.i - 1, 0) : n, i = clamp(max(min(largo, hasta), D.junto), 0, n), j = min(floor(i), n - 1), u = i - j; tx = X[j] + (X[j + 1] - X[j]) * u; ty = Y[j] + (Y[j + 1] - Y[j]) * u;
        if (aqui && this.final <= largo) { tx = C.meta.x; ty = C.meta.y; baja = 1; a = this.hacia(this.final - 8, this.final - 1); if (a !== a) a = h; }
        else if (c) { const k = sst(13, 3, c.i - i); dobla = c.g * k; const b = this.hacia(min(j, c.i - 5), min(j + 4, c.i - 1)); a = k > .5 || b !== b ? c.h0 : b; if (a !== a) a = h; }
        else { a = this.hacia(j - 1, j + 4); if (a !== a) a = this.hacia(n - 4, n); if (a !== a) a = h; }
      }
    }
    // ---- que no se vaya de la vista: se queda delante del coche, en el lado por el que hay que ir
    const dx = tx - x, dy = ty - y, d = hypot(dx, dy), b = gira(atan2(dx, dy) - h), fuera = baja && d < 16 ? 0 : sst(D.lado, D.lado + .3, abs(b)); if (fuera > 0 || d < D.junto && !baja) { const l = clamp(d, D.junto, max(D.junto, d + (14 - d) * fuera)), g = h + clamp(b, -D.lado, D.lado); if (fuera > .5 && baja) { baja = 0; a = atan2(dx, dy); dobla = 0; } tx = x + sin(g) * l; ty = y + cos(g) * l; }
    const tz = S.height(ty, tx) + D.alta + .5 * baja;
    // ---- y va a su sitio sin tirones
    if (this.nuevo) { this.nuevo = false; F.x = tx; F.y = ty; F.z = tz; F.a = a; F.dobla = dobla; F.baja = baja; F.ve = 0; F.salto = .35; }
    const k = 1 - exp(-dt / .2), kz = 1 - exp(-dt / .45), kg = 1 - exp(-dt / .16); F.x += (tx - F.x) * k; F.y += (ty - F.y) * k; F.z += (tz - F.z) * kz; F.a += gira(a - F.a) * kg; F.dobla += (dobla - F.dobla) * kg; F.baja += (baja - F.baja) * (1 - exp(-dt / .25)); F.ve = min(1, F.ve + dt / .25);
  }
  /** Fuera de las calles: el punto de calle más cercano, y lo que queda desde él. */
  private fuera(C: Campo, x: number, y: number): { x: number; y: number; m: number } { for (const r of [40, 120, 400, 2000]) { const q = this.S.calleEn(x, y, r, t => C.llega(t)); if (!q) continue; const e = 2 * q.tramo.i; return { x: q.x, y: q.y, m: min(C.metros(e, q.s), C.metros(e + 1, q.tramo.largo - q.s)) }; } return { x: C.meta.x, y: C.meta.y, m: 0 }; }
}

/** El piloto, con un sitio al que ir: en cada cruce sigue por donde menos queda, y al llegar para. Sin destino se pasea como siempre. */
export class Taxi extends Piloto {
  private D: Destinos | null; /** metros que le quedan por la calle, y si está parando */ para = false;
  constructor(car: Car, S: Suelo, semilla = 1, ritmo?: Ritmo) { super(car, S, semilla, ritmo); this.D = (S.destinos as Destinos | null) ?? null; }
  protected override elige(L: number[], h0: number) { const R = this.D?.delRobot; if (!R) return super.elige(L, h0); let mejor = -1, nota = NUNCA; for (const f of L) { const d = abs(gira(this.mapa.rumbo(f, false) - h0)), n = R.c[f] + 5 * d * d; if (n < nota) { nota = n; mejor = f; } } return mejor < 0 ? super.elige(L, h0) : mejor; }
  override step(): Controls {
    const o = super.step(), D = this.D, l = D?.actual, c = this.car; this.para = false; const G = l ? D!.delRobot?.meta : null; if (G || D?.llegada || D?.cargando) { const d = G ? hypot(G.x - c.pos[0], G.y - c.pos[1]) : 0, tope = G ? Math.sqrt(2 * 1.6 * max(d - 5, 0)) : 0; if (d < 60 && (!G || this.enMano(G)) && c.speed > tope - .3) { this.para = true; o.throttle = 0; o.brake = max(o.brake, clamp((c.speed - tope) * .35 + .06, .05, .5)); } } return o;
  }
  /** El sitio está en la calle por la que va, y no en la de al lado. */
  private enMano(G: { t: Tramo }): boolean { const q = this.suelo.calle; return !!q && q.tramo === G.t; }
}
