/** Un conductor que se pasea solo por el barrio: sigue la red de calles por su derecha, a la velocidad de cada una, sin salirse ni subirse a la acera. Es el robot con el que se mide, se graba y se enseña el barrio.
 *  El camino se hace por delante, calle a calle: el carril de cada una, un arco en cada esquina, y todo junto alisado y apartado de los bordillos y de lo que estorbe. Después se conduce mirando a un punto de ese camino.
 *  En cada cruce va a la calle que menos ha pisado, así que con tiempo las recorre todas. Mismo barrio, misma semilla y mismo sitio de salida: mismo paseo. */
import { newControls, type Car, type Controls } from '../physics/car.ts';
import { DT, G } from '../physics/params.ts';
import type { Conductor } from '../world/track.ts';
import type { Suelo } from './suelo.ts';
import { alReves, anchura, CAMINO, carril, NO_COCHES, pasos, pintado, rapida, rumboDe, type Pasos, type Tramo } from './vias.ts';

/** Cómo conduce: m/s y m/s². */
export interface Ritmo { tope: number; cruce: number; minimo: number; lado: number; frena: number; acelera: number; tiron: number; manos: number; /** m/s de los primeros metros */ arranca: number }
export const RITMO: Ritmo = { tope: 50 / 3.6, cruce: 30 / 3.6, minimo: 2.4, lado: 2.1, frena: 1.7, acelera: 1.5, tiron: 3, manos: 1.6, arranca: 5 };
/** Metros que quiere entre el centro del coche y el bordillo. */
const AIRE = 1.22;
const { sin, cos, atan2, hypot, sqrt, abs, min, max, PI, floor } = Math, clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), gira = (a: number) => a - Math.round(a / (2 * PI)) * 2 * PI;

/** Las calles por las que puede pasear, vistas como tramos con sentido: 2·i de a hacia b, 2·i + 1 de b hacia a. */
export class Mapa {
  readonly T: Tramo[]; /** se puede recorrer */ readonly vale: Uint8Array; /** pasos hasta el núcleo: las calles de las que siempre se puede seguir sin dar la vuelta. 0 = dentro, −1 = no se llega */ readonly lejos: Int32Array; readonly veces: Uint16Array; /** de cada calle, las que la siguen; y al revés, las que llegan a ella. x = lo que gira la esquina, rad */ readonly pasa: Pasos; readonly llega: Pasos;
  constructor(S: Suelo) {
    const T = this.T = S.red.tramos, n = 2 * T.length, vale = this.vale = new Uint8Array(n); for (const t of T) { const bien = !t.mal && !NO_COCHES.test(t.tipo) && !rapida(t) && !CAMINO.test(t.tipo) && t.ancho >= 2.7 && t.largo > .5 && !t.linea.some(q => S.fuera(q[0], q[1])); vale[2 * t.i] = +bien; vale[2 * t.i + 1] = +(bien && !t.sentido); }
    // ---- por dónde se puede seguir al acabar cada uno, sin dar la vuelta: ni en el sitio ni donde se juntan las dos mitades de una avenida
    const de = S.red.de; this.pasa = pasos(n, (e, da) => { if (!vale[e]) return; const t = T[e >> 1], nudo = e & 1 ? t.a : t.b, h = rumboDe(T, e, true); for (const j of de[nudo] ?? []) { if (j === t.i) continue; const q = T[j], tope = t.sentido && q.sentido && t.nombre === q.nombre ? 1.6 : 2.2; for (let f = 2 * j; f <= 2 * j + 1; f++) if (vale[f] && (f & 1 ? q.b : q.a) === nudo) { const g = abs(gira(rumboDe(T, f, false) - h)); if (g < tope) da(f, g); } } }); this.llega = alReves(this.pasa);
    // ---- el mayor grupo de tramos que se alcanzan unos a otros (Tarjan, sin recursión)
    const D = this.pasa.de, A = this.pasa.a, orden = new Int32Array(n).fill(-1), bajo = new Int32Array(n), grupo = new Int32Array(n).fill(-1), va = D.slice(0, n), pila: number[] = [], W: number[] = [], largo: number[] = []; let cuenta = 0;
    for (let r = 0; r < n; r++) {
      if (!vale[r] || orden[r] >= 0) continue; W.push(r); orden[r] = bajo[r] = cuenta++; pila.push(r);
      while (W.length) { const e = W[W.length - 1]; if (va[e] < D[e + 1]) { const f = A[va[e]++]; if (orden[f] < 0) { orden[f] = bajo[f] = cuenta++; pila.push(f); W.push(f); } else if (grupo[f] < 0) bajo[e] = min(bajo[e], orden[f]); } else { W.pop(); if (W.length) { const q = W[W.length - 1]; bajo[q] = min(bajo[q], bajo[e]); } if (bajo[e] === orden[e]) { let l = 0, f = -1; do { f = pila.pop()!; grupo[f] = largo.length; l += T[f >> 1].largo; } while (f !== e); largo.push(l); } } }
    }
    let mejor = -1, mas = -1; largo.forEach((l, g) => { if (l > mas) { mas = l; mejor = g; } }); const L = this.lejos = new Int32Array(n).fill(-1), cola: number[] = [], R = this.llega; for (let e = 0; e < n; e++) if (vale[e] && grupo[e] === mejor) { L[e] = 0; cola.push(e); }
    for (let i = 0; i < cola.length; i++) { const e = cola[i]; for (let k = R.de[e]; k < R.de[e + 1]; k++) { const f = R.a[k]; if (L[f] < 0) { L[f] = L[e] + 1; cola.push(f); } } } this.veces = new Uint16Array(n);
  }
  /** Rumbo al salir de un tramo (fin) o al entrar. */
  rumbo(e: number, fin: boolean): number { return rumboDe(this.T, e, fin); }
  /** Por dónde se puede seguir al acabar un tramo. */
  salidas(e: number): number[] { return Array.from(this.pasa.a.subarray(this.pasa.de[e], this.pasa.de[e + 1])); }
}
const mapas = new WeakMap<Suelo, Mapa>();
/** El de este suelo: se hace una vez. */
export function mapaDe(S: Suelo): Mapa { let m = mapas.get(S); if (!m) mapas.set(S, m = new Mapa(S)); return m; }

export class Piloto implements Conductor {
  readonly out: Controls = newControls(); readonly car: Car; readonly suelo: Suelo; readonly mapa: Mapa;
  /** el camino, cada metro más o menos: sitio, curva (1/m, + = derecha) y velocidad */ readonly x: number[] = []; readonly y: number[] = []; readonly k: number[] = []; readonly v: number[] = []; private tope: number[] = []; /** la calle de cada punto */ private de: Tramo[] = []; private fijo = 0;
  /** por dónde va del camino, y lo que se aparta de él, m */ i = 0; lado = 0; /** veces que se ha quedado parado sin poder seguir, metros andados, y si ahora no puede seguir */ atascos = 0; metros = 0; perdido = false;
  protected ritmo: Ritmo; protected vista: number; protected resto: [number, number][] = []; protected e = -1; private quieto = 0; protected meta = 0; private acc = 0; private cuesta = 0; private tic = 0; private pie = { gas: 0, brake: 0 }; private semilla: number; /** rumbo al acabar la última calle que no era un trocito */ protected venia = 0; /** metros de trocitos desde entonces */ protected trocitos = 0; /** metros de la calle de ahora que ya están en el camino; 1e9 = toda */ private hecho = 1e9;
  /** `vista` = metros de camino que lleva hechos por delante */
  constructor(car: Car, suelo: Suelo, semilla = 1, ritmo = RITMO, vista = 130) { this.car = car; this.suelo = suelo; this.semilla = semilla; this.ritmo = ritmo; this.vista = vista; this.mapa = mapaDe(suelo); this.reset(); }
  private azar() { let t = this.semilla = this.semilla + 0x6D2B79F5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }

  /** Empieza de nuevo donde esté el coche, en el sentido en que mire. */
  reset() {
    const c = this.car, o = this.out, S = this.suelo, M = this.mapa; this.vuelta = null; this.rendido = false; o.steer = o.throttle = o.brake = o.handbrake = o.clutch = 0; o.rear = 1; this.x.length = this.y.length = this.k.length = this.v.length = this.tope.length = this.de.length = this.resto.length = 0; this.i = this.fijo = this.lado = this.acc = this.quieto = this.tic = 0; this.perdido = false; this.e = -1; this.metros ||= 0;
    const x = c.pos[0], y = c.pos[1], h = c.yaw, q = this.empieza(x, y, h); if (!q) { this.perdido = true; return; }
    const e = this.e = q.e; this.venia = M.rumbo(e, true); this.trocitos = 0; M.veces[e]++; const at = q.at; this.hecho = this.trozo(e, at); const L = this.linea(e, at, this.hecho);
    // desde donde está el coche hasta su carril, sin volantazos
    for (let i = 0; i < 4; i++) this.pon(x + sin(h) * i, y + cos(h) * i, this.ritmo.arranca); this.resto = L.slice(this.engancha(L, x, y, h)); if (this.resto.length < 2) this.resto = L.slice(-2); this.fijo = 3; this.alarga();
  }
  hold() { this.acc = 0; }
  /** Por qué calle se empieza: tramo con sentido y metros desde donde se entra en él. */
  protected empieza(x: number, y: number, h: number): { e: number; at: number } | null { const M = this.mapa, q = this.suelo.calleEn(x, y, 40, t => !!(M.vale[2 * t.i] | M.vale[2 * t.i + 1])); if (!q) return null; let e = 2 * q.tramo.i + (cos(h - q.rumbo) < 0 ? 1 : 0); if (!M.vale[e]) e ^= 1; return { e, at: e & 1 ? q.tramo.largo - q.s : q.s }; }
  /** El punto de su carril, L, al que va al empezar: a 11 m. */
  protected engancha(L: [number, number][], _x: number, _y: number, _h: number): number { let s = 0; for (let i = 1; i < L.length; i++) if ((s += hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])) > 11) return i; return L.length; }
  /** De las calles por las que se puede seguir, S, cuál. h0 = rumbo con el que se llega. −1 = ninguna. */
  protected elige(S: number[], h0: number): number {
    const M = this.mapa, tA = M.T[this.e >> 1], cerca = tA.largo < 17 && this.trocitos + tA.largo < 17; let f = -1, nota = -1e9;
    for (const q of S) { const l = M.lejos[q], media = cerca && abs(gira(M.rumbo(q, false) - this.venia)) > 2.2 /* media vuelta en dos esquinas seguidas: no cabe. En una rotonda sí */, n = (l < 0 ? -1e6 : l > 0 ? -1e3 * l : 0) - (media ? 500 : 0) - M.veces[q] * 3 + 1.5 * cos(gira(M.rumbo(q, false) - h0)) + this.azar() * 1.6; if (n > nota) { nota = n; f = q; } } return f;
  }
  /** Un punto más del camino. Entre uno y otro, un metro más o menos: si queda más lejos, se rellena. */
  private pon(x: number, y: number, v: number) {
    const n = this.x.length, x0 = n ? this.x[n - 1] : x, y0 = n ? this.y[n - 1] : y, m = min(floor(hypot(x - x0, y - y0) / 1.4), 40);
    for (let j = 1; j <= m + 1; j++) { this.x.push(x0 + (x - x0) * j / (m + 1)); this.y.push(y0 + (y - y0) * j / (m + 1)); this.k.push(0); this.v.push(0); this.tope.push(v); this.de.push(this.mapa.T[max(this.e, 0) >> 1]); }
  }

  /** El carril de un tramo, punto a punto cada metro, de s0 a s1 metros de donde se entra: por la derecha de lo que haya libre de verdad. No entra en los huecos entre coches aparcados. */
  private linea(e: number, s0 = 0, s1 = 1e9): [number, number][] {
    const t = this.mapa.T[e >> 1], L = e & 1 ? t.linea.slice().reverse() : t.linea, S = this.suelo, P: [number, number, number][] = [], o = { a: 0, b: 0 }; for (let i = 1; i < L.length; i++) { const [x0, y0] = L[i - 1], [x1, y1] = L[i], l = hypot(x1 - x0, y1 - y0), h = atan2(x1 - x0, y1 - y0), m = max(1, Math.round(l)); for (let j = i > 1 ? 1 : 0; j <= m; j++) P.push([x0 + (x1 - x0) * j / m, y0 + (y1 - y0) * j / m, h]); }
    // solo el trozo pedido, con 14 m de más por cada lado para que los trozos casen
    const N = P.length, paso = t.largo / max(N - 1, 1), i0 = clamp(Math.round(s0), 0, N - 2), i1 = clamp(Math.round(s1), i0 + 1, N - 1), de = max(i0 - 14, 0), ha = min(i1 + 14, N - 1); P.length = ha + 1; P.splice(0, de);
    // el rumbo cambia poco a poco en los quiebros
    const n = P.length, H = P.map((_, i) => { const a = P[max(i - 2, 0)], b = P[min(i + 2, n - 1)]; return b[0] === a[0] && b[1] === a[1] ? P[i][2] : atan2(b[0] - a[0], b[1] - a[1]); }), A: number[] = [], B: number[] = []; let a = -t.ancho / 2, b = t.ancho / 2; S.como(t); for (let i = 0; i < n; i++) { if (S.lista(P[i][0], P[i][1]) && S.libreEn(P[i][0], P[i][1], H[i], o, !t.sentido, anchura(t))) { a = o.a; b = o.b; } A.push(a); B.push(b); } S.como();
    // en los cruces la calzada se abre: valen los bordes de antes. Y lo que estorba cuenta desde 7 m antes hasta 7 después, si aun así cabe
    const l0 = de ? 0 : min(5, n / 4 | 0), l1 = ha < N - 1 ? n - 1 : n - 1 - min(5, n / 4 | 0), D: number[] = []; for (let i = 0; i < n; i++) { const k = clamp(i, l0, l1); let u = A[k], v = B[k]; for (let j = max(k - 7, l0); j <= min(k + 7, l1); j++) if (min(v, B[j]) - max(u, A[j]) > 2.3) { u = max(u, A[j]); v = min(v, B[j]); } const z = pintado(t, e & 1 ? t.largo - (i + de) * paso : (i + de) * paso, !!(e & 1)); D.push(z === z ? clamp(z, u + 1.2, max(v - 1.2, u + 1.2)) : S.sitioDe(t, u, v)); }      // entre las rayas donde las hay
    const M = D.map((_, i) => { let q = 0, w = 0; for (let j = max(i - 5, 0); j <= min(i + 5, n - 1); j++) { q += D[j]; w++; } return q / w; }); return P.slice(i0 - de, i1 - de + 1).map((p, i) => { const j = i + i0 - de; return [p[0] + cos(H[j]) * M[j], p[1] - sin(H[j]) * M[j]]; });
  }
  /** Hasta dónde se mira de un tramo cada vez: los bordillos y los coches de más allá aún no se conocen. */
  private trozo(e: number, de: number) { const l = this.mapa.T[e >> 1].largo; return l - de > 100 ? de + 65 : 1e9; }

  /** Un tramo más: elige por dónde seguir y une los dos carriles con un arco. */
  private sigue(): boolean {
    const M = this.mapa, S = M.salidas(this.e), A = this.resto, tA = M.T[this.e >> 1], h0 = M.rumbo(this.e, true), corto = tA.largo < 17, f = this.elige(S, h0);
    const vA = this.lento(tA); if (this.hecho < 1e8) { const de = this.hecho, ha = this.trozo(this.e, de), L = this.linea(this.e, de + 1, ha); for (const p of A) this.pon(p[0], p[1], vA); this.resto = L; this.hecho = ha; return true; } if (f < 0) { for (const p of A) this.pon(p[0], p[1], vA); this.resto = []; this.fondo = this.e; this.e = -1; return false; }          // calle sin salida
    if (corto) this.trocitos += tA.largo; else { this.venia = h0; this.trocitos = 0; } M.veces[f] = min(M.veces[f] + 1, 60000); this.hecho = this.trozo(f, 0); const B = this.linea(f, 0, this.hecho), vB = this.lento(M.T[f >> 1]), a = A.length - 1, u0 = A[max(a - 2, 0)], u1 = A[a], w0 = B[0], w1 = B[min(2, B.length - 1)], hu = atan2(u1[0] - u0[0], u1[1] - u0[1]), hw = atan2(w1[0] - w0[0], w1[1] - w0[1]), th = gira(hw - hu), cruce = S.length > 1 || (this.suelo.red.de[this.e & 1 ? tA.a : tA.b]?.length ?? 0) > 2;
    const luA = min(a, 40), luB = min(B.length - 1, 40);
    // casi rectas, los dos carriles se cruzan muy lejos o no se cruzan: se pasa de uno a otro en unos metros, y el alisado hace el resto
    const de_lado = abs((w0[0] - u1[0]) * cos(hu) - (w0[1] - u1[1]) * sin(hu)); if (abs(th) < .16 || abs(th) < .8 && de_lado > 5 * sin(abs(th))) { const pB = M.T[f >> 1].puente, pA = tA.puente /* a un puente se entra ya por el sitio del tablero, y se sale igual: a los lados no hay suelo */, w = max(3, de_lado * 3), c = pA && !pB ? 0 : min(pB ? 2.2 * w : w, luA * (pB ? .8 : .4), pB ? 99 : luB * .4) | 0, cB = pB ? 0 : pA ? min(2.2 * w, luB * .8) | 0 : c; for (let i = 0; i <= a - c; i++) this.pon(A[i][0], A[i][1], i > a - 9 && cruce ? min(vA, this.ritmo.cruce) : vA); this.resto = B.slice(cB); }
    else {
      const ux = sin(hu), uy = cos(hu), wx = sin(hw), wy = cos(hw), D = ux * wy - uy * wx, rx = w0[0] - u1[0], ry = w0[1] - u1[1], p = (rx * wy - ry * wx) / D, q = (rx * uy - ry * ux) / D, tg = Math.tan(abs(th) / 2), T = max(min((th > 0 ? 6.6 : 8.5) * tg, luA * .8 + min(p, 6), luB * .8 - max(q, -6)), 1), R = T / tg, X = u1[0] + p * ux, Y = u1[1] + p * uy;      // X, Y = donde se cruzan los dos carriles
      const hasta = a + p - T, desde = q + T, sg = Math.sign(th), n = max(2, Math.ceil(R * abs(th))), cx = X - T * ux + sg * R * cos(hu), cy = Y - T * uy - sg * R * sin(hu); for (let i = 0; i <= a && i < hasta - .3; i++) this.pon(A[i][0], A[i][1], i > a - 9 && cruce ? min(vA, this.ritmo.cruce) : vA); for (let i = 0; i <= n; i++) { const h = hu + th * i / n; this.pon(cx - sg * R * cos(h), cy + sg * R * sin(h), min(vA, vB, this.ritmo.cruce)); } this.resto = B.filter((_, i) => i > desde + .3); if (this.resto.length < 2) this.resto = B.slice(-2);
    }
    this.e = f; return true;
  }
  protected lento(t: Tramo) { return clamp((t.limite || 30) / 3.6 * .95, 20 / 3.6, this.ritmo.tope); }

  /** Pone camino por delante hasta `vista` metros, lo alisa y calcula las velocidades. */
  private alarga() {
    const X = this.x, Y = this.y, S = this.suelo; if (this.i > 240) { const q = this.i - 40; for (const a of [X, Y, this.k, this.v, this.tope, this.de]) a.splice(0, q); this.i -= q; this.fijo = max(0, this.fijo - q); } const n0 = X.length; let sigue = this.e >= 0; for (let q = 0; q < 60 && sigue && X.length - this.i < this.vista; q++) sigue = this.sigue(); const n = X.length; if (n === n0) return;
    // ---- alisar: que la curva cambie poco a poco, cerca del carril y lejos de los bordillos y de lo que estorbe
    const a = max(this.fijo, this.i + 8, 2), b = n - 2, x0 = X.slice(), y0 = Y.slice(), dx = new Float64Array(n), dy = new Float64Array(n);
    for (let q = 0; q < 90; q++) {
      for (let i = a; i < b; i++) { dx[i] = -.1 * (X[i - 2] - 4 * X[i - 1] + 6 * X[i] - 4 * X[i + 1] + X[min(i + 2, n - 1)]) + .02 * (x0[i] - X[i]); dy[i] = -.1 * (Y[i - 2] - 4 * Y[i - 1] + 6 * Y[i] - 4 * Y[i + 1] + Y[min(i + 2, n - 1)]) + .02 * (y0[i] - Y[i]); }
      if (q % 3 === 0) { for (let i = a; i < b; i++) { S.como(this.de[i]); const [px, py] = this.aparta(S, X[i], Y[i]); dx[i] += px; dy[i] += py; } S.como(); } for (let i = a; i < b; i++) { X[i] += dx[i]; Y[i] += dy[i]; }
    } this.fijo = max(n - 14, a);
    // ---- velocidades: la de la calle y la de la curva; de ahí, hacia atrás frenando y hacia delante acelerando. El final del camino es una parada
    const K = this.k, V = this.v, d = (i: number) => hypot(X[i + 1] - X[i], Y[i + 1] - Y[i]); for (let i = max(this.i - 5, 0); i < n; i++) { const p = max(i - 3, 0), q = min(i + 3, n - 1), m = i, l1 = hypot(X[m] - X[p], Y[m] - Y[p]), l2 = hypot(X[q] - X[m], Y[q] - Y[m]); K[i] = l1 > .5 && l2 > .5 ? gira(atan2(X[q] - X[m], Y[q] - Y[m]) - atan2(X[m] - X[p], Y[m] - Y[p])) * 2 / (l1 + l2) : 0; V[i] = min(this.tope[i], max(sqrt(this.ritmo.lado / max(abs(K[i]), 1e-4)), this.ritmo.minimo)); }
    V[n - 1] = 0; for (let i = n - 2; i >= this.i; i--) V[i] = min(V[i], sqrt(V[i + 1] ** 2 + 2 * this.ritmo.frena * d(i))); for (let i = this.i + 1; i < n; i++) V[i] = min(V[i], sqrt(max(V[i - 1], 1) ** 2 + 2 * this.ritmo.acelera * d(i - 1)));
  }
  /** Hacia dónde apartarse, m: del bordillo y de los objetos. */
  private aparta(S: Suelo, x: number, y: number): [number, number] {
    let px = 0, py = 0; const q = S.borde(x, y); if (q > -AIRE && S.lista(x, y)) { const e = .3, gx = S.borde(x + e, y) - S.borde(x - e, y), gy = S.borde(x, y + e) - S.borde(x, y - e), l = hypot(gx, gy); if (l > .02) { const m = min(q + AIRE, .8) * .6; px -= gx / l * m; py -= gy / l * m; } }
    for (const o of S.solidsNear(x, y, 1.45, this.cerca)) if (o.kind !== 'bends') { const dx = x - o.x, dy = y - o.y, l = hypot(dx, dy) || 1, m = (1.45 + o.r - l) * .5; px += dx / l * m; py += dy / l * m; }
    for (const w of S.wallsNear(x, y, 1.42, this.paredes)) { const ex = w.x1 - w.x0, ey = w.y1 - w.y0, t = clamp(((x - w.x0) * ex + (y - w.y0) * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = x - w.x0 - ex * t, dy = y - w.y0 - ey * t, l = hypot(dx, dy), m = (1.42 - l) * .4; if (dx * w.nx + dy * w.ny > 0 && l > .05) { px += dx / l * m; py += dy / l * m; } } return [px, py];
  } private cerca: any[] = []; private paredes: any[] = [];

  /** m/s a los que puede ir sin tocar al que lleva delante */ private frente = Infinity;
  /** Dónde está del camino y hacia dónde mira. 60 veces por segundo. */
  protected mira() {
    const c = this.car, X = this.x, Y = this.y, x = c.pos[0], y = c.pos[1], h = c.yaw, fx = sin(h), fy = cos(h); let b = 1e9, at = this.i; for (let i = this.i; i < min(X.length, this.i + 14); i++) { const d = (X[i] - x) ** 2 + (Y[i] - y) ** 2; if (d < b) { b = d; at = i; } } this.metros += at > this.i ? at - this.i : 0; this.i = at; if (X.length - at < this.vista - 35 && this.e >= 0) { this.alarga(); at = this.i; } const n = X.length;
    const j = min(at + 1, n - 1), i = max(j - 1, 0), tx = X[j] - X[i], ty = Y[j] - Y[i], tl = hypot(tx, ty) || 1; this.lado = ((x - X[i]) * ty - (y - Y[i]) * tx) / tl;
    // a un punto del camino visto desde el eje de atrás
    const p = c.p, lr = p.cgY - p.yRear, v = max(c.speed, 0), rx = x - fx * lr, ry = y - fy * lr, far = clamp(2.9 + .42 * v, 3.4, 9.5) + .4; let q = at; while (q < n - 1 && hypot(X[q] - rx, Y[q] - ry) < far) q++; const a = gira(atan2(X[q] - rx, Y[q] - ry) - h), l = max(hypot(X[q] - rx, Y[q] - ry), 1.5); this.meta = clamp(Math.atan(2 * p.wheelbase * sin(a) / l), -p.steerMax, p.steerMax);
    const S = this.suelo; this.frente = S.trafico ? S.trafico.delante(x, y, h) : Infinity; this.cuesta = clamp((S.height(y + 2 * fy, x + 2 * fx) - S.height(y - 2 * fy, x - 2 * fx)) / 4, -.35, .35);
  }

  /** Dar la vuelta donde no se puede seguir: adelante con todo el volante a la izquierda hasta casi el bordillo, atrás con todo a la derecha, y así hasta mirar por donde venía. h = hacia dónde hay que acabar mirando */
  private vuelta: { h: number; atras: boolean; veces: number; para: number; x: number; y: number; corto: number; /** s empujando sin moverse */ nada: number } | null = null; /** cuántas ha dado */ vueltas = 0; /** ni siguiendo ni dando la vuelta: de aquí no sale solo */ rendido = false; private esquinas: any[] = []; /** el último tramo antes de quedarse sin calle */ private fondo = -1; /** `metros` la última vez que se rehízo el camino por perderse */ private rehecho = -99;
  /** Cabe el coche si avanza `m` metros más (− = hacia atrás): las ruedas, sin subirse al bordillo más que `sube` metros; las esquinas, sin tocar nada. */
  private cabe(m: number, sube = 0): boolean {
    const c = this.car, p = c.p, S = this.suelo, h = c.yaw, fx = sin(h), fy = cos(h), g = Math.sign(m), y1 = (m > 0 ? p.nose : p.tail) + m, y2 = (m > 0 ? p.yFront : p.yRear) + g * .26 + m;
    for (const w of [-p.halfW, 0, p.halfW]) { const x = c.pos[0] + fx * y1 + fy * w, y = c.pos[1] + fy * y1 - fx * w; if (S.fuera(x, y)) return false; for (const o of S.solidsNear(x, y, .30, this.esquinas)) if (o.kind !== 'bends') return false; if (S.wallsNear(x, y, .30, this.esquinas).length) return false; const X = c.pos[0] + fx * y2 + fy * w * .92, Y = c.pos[1] + fy * y2 - fx * w * .92; if (S.lista(X, Y) && S.borde(X, Y) > sube - .06) return false; } return true;
  }
  /** Se puede empezar la vuelta: calle de dos sentidos, y no se ha intentado ya aquí sin salir. */
  private empiezaVuelta(): boolean { const M = this.mapa, f = this.fondo, t = this.suelo.calleEn(this.car.pos[0], this.car.pos[1], 12, q => !q.sentido && (f < 0 || q.i === f >> 1))?.tramo ?? this.suelo.calleEn(this.car.pos[0], this.car.pos[1], 8, q => !q.sentido)?.tramo; if (!t || !M.vale[2 * t.i] || this.vueltas > 40) return false; this.vuelta = { h: gira(this.car.yaw + PI), atras: false, veces: 0, para: .5, x: this.car.pos[0], y: this.car.pos[1], corto: 0, nada: 0 }; return true; }
  private maniobra(): Controls {
    const c = this.car, o = this.out, D = c.drive, V = this.vuelta!, v = c.speed, atras = V.atras, va = abs(v), falta = gira(c.yaw - V.h);      // falta: baja hasta 0 girando a la izquierda
    o.rear = 1; o.handbrake = o.clutch = 0; o.steer += clamp((atras ? 1 : -1) * c.p.steerMax - o.steer, -2.4 * DT, 2.4 * DT);
    if (V.para > 0) {                                              // parado: cambia de marcha y mueve el volante
      o.throttle = 0; o.brake = .45; if (va < .06) { V.para -= DT; const g = atras ? -1 : 1; if (D.gear !== g) D.shift(g, g); } return o;
    }
    const lejos = hypot(c.pos[0] - V.x, c.pos[1] - V.y), listo = abs(falta) < (atras ? .30 : .50), tope = !this.cabe((atras ? -1 : 1) * (.10 + va * .28), clamp((V.veces - 3) * .24, 0, 1.6));      // en una calle estrecha, acaba subiendo un poco a la acera, como haría cualquiera
    if (listo) { this.vuelta = null; this.vueltas++; o.throttle = 0; o.brake = .4; this.rehecho = this.metros; this.reset(); return o; }
    V.nada = va < .06 ? V.nada + DT : 0; if (tope || lejos > 9 || V.nada > 2.5) { V.nada = 0; V.corto = lejos < .12 ? V.corto + 1 : 0; if (++V.veces > 26 || V.corto > 7) { this.vuelta = null; this.vueltas = 99; return o; } V.atras = !atras; V.para = .3; V.x = c.pos[0]; V.y = c.pos[1]; o.throttle = 0; o.brake = .5; return o; }
    const quiere = 1.25; o.throttle = clamp((quiere - va) * .22 + .03 + V.nada * .12, 0, .45); o.brake = clamp((va - quiere - .3) * .3, 0, .4); return o;
  }

  step(): Controls {
    const c = this.car, o = this.out, D = c.drive, p = c.p, v = max(c.speed, 0); if (this.vuelta) return this.maniobra(); if (this.perdido && v < .3 && !this.rendido) {      // primero, el camino otra vez desde aquí; si tampoco, la vuelta
      if (abs(this.metros - this.rehecho) > 8) { this.rehecho = this.metros; this.reset(); } if (this.perdido) { if (this.empiezaVuelta()) return this.maniobra(); this.rendido = true; }
    } if (D.gear !== 1) D.shift(1, 1); if (this.x.length < 2 || this.perdido) { o.throttle = 0; o.brake = .5; o.steer *= .999; return o; } if (this.tic++ % 8 === 0) this.mira();
    o.steer += clamp((this.meta - o.steer) * (1 - Math.exp(-DT / .07)), -this.ritmo.manos * DT, this.ritmo.manos * DT);
    const V = this.v, n = V.length, s = min(this.i + v * .30, n - 1.001), i = floor(s), libre = V[i] + (V[i + 1] - V[i]) * (s - i), now = min(libre, this.frente), next = V[min(i + 4, n - 1)], back = V[max(i - 3, 0)], ac = now < libre ? 0 : (next * next - back * back) / 14, mass = p.bodyMass + 4 * p.cornerMass, need = clamp((now - v) * 1.1 + ac, -3.2, this.ritmo.acelera * 1.3);
    this.acc += clamp(need - this.acc, -8 * DT, this.ritmo.tiron * DT); D.pedals(mass * this.acc + D.drag(v) + mass * G * this.cuesta, v, this.pie); o.throttle = this.pie.gas; o.brake = this.pie.brake < .004 ? 0 : this.pie.brake; if (now < .25 && v < 1) { o.throttle = 0; o.brake = .5; } o.rear = 1; o.handbrake = 0; o.clutch = 0;
    if (v < .4 && now > 1) { this.quieto += DT; if (this.quieto > 4) { this.atascos++; this.perdido = true; } } else this.quieto = 0; if (abs(this.lado) > 5) this.perdido = true; if (this.e < 0 && this.i > n - 4 && v < .3) this.perdido = true; return o;
  }
}
