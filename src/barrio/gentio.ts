/** Quién está dónde en el barrio y qué hace en cada momento: la parada, los bancos, la playa y quien se pasea por la acera. Lo pinta vecinos.ts; los sitios y los caminos los reparte tu-barrio/mundo/haz_gente_sitios.py.
 *  A nadie se le puede atropellar. Se mira por dónde va a pasar el coche: quien estorba se aparta con un paso rápido y, si no le da tiempo o está sentado, se desvanece antes de que llegue. Nunca hay golpe ni caída.
 *  Se vive por grupos (una pareja, un adulto con su niño, una familia en la arena): aparecen, se apartan y se desvanecen a la vez. Así un niño no está nunca solo.
 *  TypeScript sin navegador: corre igual en Node, que es donde se prueba (test/barrio_gente.ts). Nada de esto entra en el juego público. */
import type { Suelo } from './suelo.ts';
import type { Solid, Wall } from '../world/track.ts';

/** Una persona. x, y, rumbo de quien no anda; m = quién; c = movimiento o postura; g = grupo; mira = el número de con quien habla; ve = un sitio al que mira a ratos (x, y, altura) */
export interface Fijo { x: number; y: number; h: number; m: string; c: string; g: number; mano?: string; mira?: number; ve?: [number, number, number]; /** 1 = en la arena de la playa. Ojo: en quien pasea, `s` son los metros de los que sale */ s?: number; gorra?: [string, string]; sombrero?: string; /** la forma, si no es la de siempre */ toca?: 'pescador' | 'pamela'; /** metros sobre el mar: quien está en el agua */ z?: number; /** en la arena: altura y cuesta de lo que se pinta */ p?: [number, number, number]; canas?: string; arriba?: string; abajo?: string; encorva?: number; talla?: number }
/** Quien pasea: por qué camino, desde qué metro, cuántos metros a la derecha de la línea y a qué paso */
export interface Andante extends Omit<Fijo, 'x' | 'y' | 'h'> { k: number; s: number; l: number; v: number; /** metros por delante de los suyos: el perro */ d?: number }
export interface Cosa { q: string; x: number; y: number; h: number; a: string; b: string; d: number; t: number; /** 1 = en la arena */ s?: number; /** altura y cuesta de la arena que se pinta ahí */ p?: [number, number, number] }
/** p = x, y y sitio libre (0 = solo cabe uno; 1 = caben dos; con signo menos, cambian de lado: el niño siempre por dentro) cada metro; c = 1, circuito; 0, se va y se vuelve */
export interface Camino { p: number[]; l: number; c: number }
export interface Sitios { fijos: Fijo[]; cosas: Cosa[]; caminos: Camino[]; andan: Andante[] }
/** Lo que hay que saber de los movimientos (gente.pack): número de cada uno, cuántas posturas dura, y metros por ciclo de cada persona al andar */
export interface Pasos { mov: Record<string, number>; clips: [number, number][]; sexo(m: string): 'f' | 'm'; metros(m: string, clip: string): number }
/** El coche del jugador: centro, rumbo, velocidad (m/s) */
export interface Coche { x: number; y: number; h: number; vx: number; vy: number }
export const Tipo = { DePie: 0, Anda: 1, Sentado: 2, Tumbado: 3, Perro: 4 } as const;

export const GENTIO = {
  /** personas a la vez, como mucho, y metros a los que se ve a alguien: a quien está quieto y a quien anda */ caben: 60, lejos: 170, lejosAnda: 125,
  /** segundos que tarda en asomar quien entra en la vista; en desvanecerse; y en volver */ asoma: .7, va: .3, vuelve: .9,
  /** el coche: medio ancho con espejos, morro y cola desde su centro */ medio: 1.04, morro: 2.38, cola: 2.42,
  /** metros a los que se aparta la gente, y segundos que mira por delante como poco */ aparta: 6, mira: 1.9,
  /** metros libres que quiere quien se aparta, y m/s de sus pasos rápidos */ aire: 1.1, prisa: 2.9,
  /** segundos que se para quien va y vuelve, para darse la vuelta */ descansa: 3.4,
};
/** Lo que se pinta de cada persona a la vista. */
export interface Visto { id: number; x: number; y: number; z: number; h: number; /** 1 = entero */ alfa: number; a: number; b: number; /** por dónde va cada movimiento, en vueltas */ va: number; vb: number; /** lo que pesa el segundo: cuerpo entero; cabeza y brazo derecho */ w: number; wb: number; mira: number; mx: number; my: number; mz: number; /** cuesta del suelo */ cx: number; cy: number; lejos: number }
interface Grupo { ids: number[]; camino: number; x: number; y: number; /** lo que se ha apartado, y a qué velocidad */ ox: number; oy: number; vx: number; vy: number; /** hasta dónde se aparta. va = 1, camino de ahí */ tx: number; ty: number; va: number; /** metros andados al apartarse */ pasos: number; alfa: number; asoma: number; /** segundos que lleva de retraso por esperar a que se quite el coche */ tarde: number; para: number; /** hacia dónde se ha girado al apartarse */ gira: number; tranquilo: number; vez: number; lejos: number; /** se ha tenido que quitar: no vuelve hasta que el coche se aleje */ fuera: boolean; quieto: boolean }

const { hypot, min, max, sin, cos, atan2, abs, floor, PI, exp } = Math, liso = (a: number, b: number, x: number) => { const t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, gira = (a: number) => a - Math.round(a / (2 * PI)) * 2 * PI;
/** azar fijo: el mismo número para las mismas claves, 0 a 1 */
export const azar = (a: number, b: number) => { let x = Math.imul(a + 1, 0x9E3779B1) ^ Math.imul(b + 7, 0x85EBCA6B); x = Math.imul(x ^ (x >>> 15), 0xC2B2AE35); x ^= x >>> 13; x = Math.imul(x, 0x27D4EB2F); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
const /** la mitad de lo que agarra un neumático de lado, m/s² */ AGARRE = 4.8, /** metros de cada tanteo al buscar por dónde quitarse */ PASITO = .3, RATOS = [0, .06, .12, .18, .25, .32, .40, .48, .57, .67, .78, .89, 1];
/** Los sitios que ocupa un cuerpo, metros hacia delante desde su punto: tumbado, de la cabeza a los pies; en un banco, también la cadera */
const CUERPO: Record<string, number[]> = { tumba: [-.8, -.4, 0, .4, .8], banco: [0, -.45], suelo: [0, .45], silla: [0, .4], perro: [-.35, 0, .35] }, DE_PIE = [0];

export class Gentio {
  /** los que se ven ahora */ readonly vistos: Visto[] = []; /** todos: primero los que no andan */ readonly gente: (Fijo | Andante)[]; readonly n: number; readonly S: Sitios; readonly tipo: Uint8Array; readonly grupos: Grupo[] = []; /** para las pruebas: veces que alguien se ha apartado y que se ha desvanecido */ readonly cuenta = { aparta: 0, desvanece: 0 };
  private P: Pasos; private suelo: Suelo; private q: number; private z: Float32Array; private cuesta: Float32Array; private clip: Int32Array; private andar: Int32Array; private metro: Float32Array; /** la carrerita de quien se aparta; -1 = no tiene */ private corre: Int32Array; private metroCorre: Float32Array; private bolsa: Visto[] = []; private vez = 1; private cajas: Float32Array; private lista: Grupo[] = []; private bulto: number[][]; private guinada = 0; private antes = { h: NaN }; private via = new Float32Array(5 * RATOS.length); private rapidez = 0; private muros: Wall[] = []; private palos: Solid[] = []; private subido = false;
  constructor(S: Sitios, P: Pasos, suelo: Suelo) {
    this.S = S; this.P = P; this.suelo = suelo; this.gente = [...S.fijos, ...S.andan]; this.q = S.fijos.length; const n = this.n = this.gente.length, C = S.caminos; this.z = new Float32Array(n).fill(NaN); this.cuesta = new Float32Array(2 * n); this.clip = new Int32Array(n); this.andar = new Int32Array(n); this.metro = new Float32Array(n); this.corre = new Int32Array(n).fill(-1); this.metroCorre = new Float32Array(n).fill(1); this.tipo = new Uint8Array(n); this.bulto = this.gente.map(f => CUERPO[f.m.startsWith('Dog') ? 'perro' : /^bocab/.test(f.c) ? 'tumba' : f.c.split('_')[0]] ?? DE_PIE);
    const de = new Map<number, Grupo>(); this.gente.forEach((f, i) => {
      const s = P.sexo(f.m), mov = (c: string) => P.mov[`${f.m} ${c}`] ?? P.mov[`${s} ${c}`] ?? P.mov[`${s} quieto`], anda = i >= this.q, paso = anda ? f.c : 'anda_b'; this.clip[i] = anda ? mov('mira') : mov(f.c); this.andar[i] = mov(paso); this.metro[i] = P.metros(f.m, paso) * (f.talla ?? 1) || 1.2; const cc = f.m.startsWith('Dog') ? undefined : P.mov[`${s} anda_corre`]; if (cc !== undefined) { this.corre[i] = cc; this.metroCorre[i] = P.metros(f.m, 'anda_corre') * (f.talla ?? 1) || 1.6; } this.tipo[i] = f.m.startsWith('Dog') ? Tipo.Perro : anda ? Tipo.Anda : /^(tumba|bocab)/.test(f.c) ? Tipo.Tumbado : /^(suelo|silla|banco)/.test(f.c) ? Tipo.Sentado : Tipo.DePie;
      let g = de.get(f.g); if (!g) { de.set(f.g, g = { ids: [], camino: anda ? (f as Andante).k : -1, x: 0, y: 0, ox: 0, oy: 0, vx: 0, vy: 0, tx: 0, ty: 0, va: 0, pasos: 0, alfa: 1, asoma: 0, tarde: 0, para: 0, gira: 0, tranquilo: 9, vez: 0, lejos: 0, fuera: false, quieto: false }); this.grupos.push(g); if (!anda) { g.x = (f as Fijo).x; g.y = (f as Fijo).y; } } g.ids.push(i); if (this.tipo[i] === Tipo.Sentado || this.tipo[i] === Tipo.Tumbado) g.quieto = true;
    });
    this.cajas = new Float32Array(4 * C.length); C.forEach((c, k) => { let a = 1e9, b = 1e9, d = -1e9, e = -1e9; for (let j = 0; j < c.p.length; j += 3) { a = min(a, c.p[j]); b = min(b, c.p[j + 1]); d = max(d, c.p[j]); e = max(e, c.p[j + 1]); } this.cajas.set([a, b, d, e], 4 * k); });
  }
  /** Altura y cuesta del suelo en un sitio; false = esa tesela aún no ha llegado. arena: 1 = en la playa */
  apoya(x: number, y: number, r: number, o: { z: number; cx: number; cy: number }, arena = 0, p?: number[]): boolean { if (!this.suelo.lista(x, y)) return false; o.z = this.piso(x, y, arena); if (p && abs(p[0] - o.z) < .08) { [o.z, o.cx, o.cy] = p; return true; } o.cx = (this.piso(x + r, y, arena) - this.piso(x - r, y, arena)) / (2 * r); o.cy = (this.piso(x, y + r, arena) - this.piso(x, y - r, arena)) / (2 * r); return true; }
  /** La altura de lo que se ve. La arena se pinta a ras del terreno, sin los 14 cm que levanta la acera (tu-barrio/mundo/playa.py, pinta_suelos). */
  piso(x: number, y: number, arena = 0): number { const z = this.suelo.height(y, x); return arena ? min(z, this.suelo['llano'](x, y) + .02) : z; }
  private ap = { z: 0, cx: 0, cy: 0 };

  // ---------------------------------------------------------------- por dónde va cada uno
  private pt = { x: 0, y: 0, h: 0, k: 1 };
  /** Punto a s metros del principio de un camino, su rumbo y el sitio que hay. */
  private en(c: Camino, s: number) { const n = c.p.length / 3, m = c.c ? n : n - 1, o = this.pt, P = c.p; let u = s / c.l * m; u = c.c ? u - floor(u / n) * n : min(max(u, 0), m); const i = min(floor(u), c.c ? n - 1 : n - 2), f = u - i, a = 3 * i, b = 3 * (c.c ? (i + 1) % n : i + 1); o.x = P[a] + (P[b] - P[a]) * f; o.y = P[a + 1] + (P[b + 1] - P[a + 1]) * f; o.k = P[a + 2] + (P[b + 2] - P[a + 2]) * f; return o; }
  private ruta = { x: 0, y: 0, h: 0, s: 0, /** 1 = parado, dándose la vuelta */ quieto: 0 };
  /** Dónde está quien pasea en el segundo t, sin contar lo que se aparte. */
  private paseo(a: Andante, t: number) {
    const c = this.S.caminos[a.k], v = a.v, L = c.l, r = this.ruta, T = GENTIO.descansa; let s = 0, va = 1, quieto = 0, vuelta = 0;
    if (c.c) s = a.s + (a.d ?? 0) + v * t; else { const P = 2 * (L / v + T); let u = a.s / v + t; u -= floor(u / P) * P; const ida = L / v; if (u < ida) s = v * u; else if (u < ida + T) { s = L; vuelta = (u - ida) / T; } else if (u < 2 * ida + T) { s = L - v * (u - ida - T); va = -1; } else { s = 0; va = -1; vuelta = (u - 2 * ida - T) / T; } if (vuelta) quieto = min(liso(0, .10, vuelta), 1 - liso(.90, 1, vuelta)); }
    // el rumbo, de un metro atrás a un metro adelante: las esquinas se toman redondas
    const p = this.en(c, s - .9), x0 = p.x, y0 = p.y, q = this.en(c, s + .9), x1 = q.x, y1 = q.y, h = atan2(x1 - x0, y1 - y0), m = this.en(c, s); r.h = (va > 0 ? h : h + PI) + PI * liso(.28, .62, vuelta); const l = a.l * m.k, atras = a.d ? -.2 * (1 - abs(m.k)) : a.l > 0 ? .75 * (1 - abs(m.k)) * va : 0; let x = m.x, y = m.y; if (atras) { const w = this.en(c, s - atras); x = w.x; y = w.y; }      // donde no caben dos, uno detrás del otro
    r.x = x + cos(h) * l; r.y = y - sin(h) * l; r.s = c.c ? s : va > 0 ? s : 2 * L - s; r.quieto = quieto; return r;
  }

  // ---------------------------------------------------------------- el coche
  /** Por dónde va a pasar: diez momentos de los próximos segundos, girando lo que gira ahora. */
  private preve(c: Coche, dt: number) {
    const G = GENTIO, V = this.via, v = this.rapidez = hypot(c.vx, c.vy), w = this.guinada = dt > 0 && this.antes.h === this.antes.h ? min(1.6, max(-1.6, gira(c.h - this.antes.h) / dt)) : 0, T = v < .4 ? 0 : max(G.mira, min(G.aparta / v, 2.6)), va = atan2(c.vx, c.vy); this.antes.h = c.h;
    RATOS.forEach((k, i) => { const t = k * T, q = min(1.1, max(-1.1, w * t)), arco = abs(q) > .02, R = arco ? v * t / q : 0; V[5 * i] = c.x + (arco ? R * (cos(va) - cos(va + q)) : c.vx * t); V[5 * i + 1] = c.y + (arco ? R * (sin(va + q) - sin(va)) : c.vy * t); V[5 * i + 2] = sin(c.h + q); V[5 * i + 3] = cos(c.h + q); V[5 * i + 4] = t; });
    // ¿alguna rueda por encima del bordillo, o a punto?
    const s = sin(c.h), k = cos(c.h); this.subido = false; for (const [a, b] of [[.95, 2.1], [-.95, 2.1], [.95, -2.1], [-.95, -2.1], [0, 3.6]]) if (this.suelo.borde(c.x + a * k + b * s, c.y - a * s + b * k) > .1) this.subido = true;
  }
  private riesgo = { d: 0, t: 0, lado: 1, sx: 0, cx: 0 };
  /** Metros de un sitio a la chapa en uno de los momentos previstos (negativo = dentro). */
  private hueco(x: number, y: number, i: number, r = this.riesgo) { const V = this.via, G = GENTIO, dx = x - V[i], dy = y - V[i + 1], s = V[i + 2], c = V[i + 3], a = dx * c - dy * s, b = dx * s + dy * c, u = abs(a) - G.medio, w = max(b - G.morro, -G.cola - b), d = u > 0 && w > 0 ? hypot(u, w) : max(u, w); if (d < r.d) { r.d = d; r.lado = a < 0 ? -1 : 1; r.sx = c; r.cx = -s; } return d; }
  /** Lo cerca que va a pasar de un sitio, m (negativo = por encima), en cuántos segundos llega, y de qué lado le queda. */
  private mide(x: number, y: number) { const V = this.via, r = this.riesgo; r.d = 1e9; r.t = 9; let antes = 9; for (let i = 0; i < V.length; i += 5) { const d = this.hueco(x, y, i); if (d < .34 && V[i + 4] < r.t) { const t0 = i ? V[i - 1] : 0, t1 = V[i + 4]; r.t = i ? t0 + (t1 - t0) * min(1, max(0, (antes - .34) / max(antes - d, .01))) * .8 : 0; } antes = d; } return r; }
  /** Lo que tardaría en llegar si diera un volantazo hacia ahí ahora mismo, s. */
  private volantazo(x: number, y: number) { const V = this.via, G = GENTIO, dx = x - V[0], dy = y - V[1], s = V[2], c = V[3], a = dx * c - dy * s, b = dx * s + dy * c, v = this.rapidez; if (b < -G.cola - .3 || v < .3) return 9; const u = max(0, abs(a) - G.medio - .24), w = max(0, b - G.morro - .24), l = max(0, this.guinada * (a < 0 ? -1 : 1)) * G.morro; return max(w / v, (-l + Math.sqrt(l * l + 4 * AGARRE * u)) / (2 * AGARRE)); }
  /** ¿Se puede poner el pie ahí? Fuera de la calzada y sin pared a menos de un palmo. */
  private pisa(x: number, y: number): boolean { if (this.suelo.borde(x, y) < .12) return false; for (const w of this.suelo.wallsNear(x, y, .27, this.muros)) if (w.kind !== 'coche') return false; return !this.suelo.solidsNear(x, y, .25, this.palos).length; }
  /** Hacia dónde se quita un grupo: lo menos que hay que moverse, a un lado o al otro, para que el coche pase a `quiere` metros de todos, sin pisar la calzada ni atravesar nada. (dx, dy) = hacia el lado en el que ya está; t = segundos que faltan. */
  private planea(g: Grupo, X: number[], Y: number[], H: number[], dx: number, dy: number, t: number, quiere: number): boolean {
    let mejor = 1e9, mx = 0, my = 0; const G = GENTIO, r = this.riesgo;
    for (const s of [1, -1]) for (let D = PASITO; D < 3.4; D += PASITO) {
      const x = g.ox + dx * s * D, y = g.oy + dy * s * D; if (!X.every((_, k) => this.pisa(X[k] + x, Y[k] + y))) break; if (D / G.prisa + .6 > t && s < 0) break;      // para cruzar por delante hace falta tiempo de sobra
      if (!X.every((_, k) => this.bulto[g.ids[k]].every(l => { this.mide(X[k] + sin(H[k]) * l + x, Y[k] + cos(H[k]) * l + y); return r.d > quiere; }))) continue; const nota = D + (s < 0 ? 1.6 : 0); if (nota < mejor) { mejor = nota; mx = x; my = y; } break;
    } if (mejor > 99) return false; g.tx = mx; g.ty = my; g.va = 1; return true;
  }


  /** Un grupo frente al coche. X, Y, H = dónde está cada uno (sin apartarse) y hacia dónde mira. */
  private esquiva(g: Grupo, X: number[], Y: number[], H: number[], c: Coche, dt: number) {
    const G = GENTIO, r = this.riesgo; let d = 1e9, t = 9, dx = 0, dy = 0, base = 1e9, ya = 9; for (let k = 0; k < X.length; k++) for (const l of this.bulto[g.ids[k]]) { const x = X[k] + sin(H[k]) * l, y = Y[k] + cos(H[k]) * l; if (g.ox || g.oy) { this.mide(x, y); base = min(base, r.d); } this.mide(x + g.ox, y + g.oy); if (!g.ox && !g.oy) base = min(base, r.d); if (r.d < d) { d = r.d; dx = r.sx * r.lado; dy = r.cx * r.lado; } t = min(t, r.t); ya = min(ya, this.volantazo(x + g.ox, y + g.oy)); }
    const quiere = this.subido ? G.aire : .7, peligro = d < quiere; g.tranquilo = peligro ? 0 : g.tranquilo + dt; let tx = 0, ty = 0;
    // sentados o tumbados no se levantan: si el coche se les echa encima, se desvanecen
    if (!g.quieto) {
      if (peligro && !g.va && this.planea(g, X, Y, H, dx, dy, t, quiere + .12)) this.cuenta.aparta++;
      if (g.va) { const x = g.tx - g.ox, y = g.ty - g.oy, l = hypot(x, y), v = min(G.prisa, l * 7); if (l > .03) { tx = x / l * v; ty = y / l * v; } else g.va = 0; } else if (g.tranquilo > 1.1 && base > quiere + .25) { const l = hypot(g.ox, g.oy); if (l > .02) { const v = min(1.15, l * 3); tx = -g.ox / l * v; ty = -g.oy / l * v; } }
    }
    const k = min(1, dt * 14); g.vx += (tx - g.vx) * k; g.vy += (ty - g.vy) * k; g.ox += g.vx * dt; g.oy += g.vy * dt; g.pasos += hypot(g.vx, g.vy) * dt; if (g.tranquilo > 1.5 && hypot(g.ox, g.oy) < .02 && hypot(g.vx, g.vy) < .03) g.ox = g.oy = g.vx = g.vy = 0;
    // ---- no le da tiempo: se desvanece, y del todo antes de que llegue. Dentro de la calzada no hace falta: ahí no hay nadie
    const cerca = d < .34, llega = g.va ? hypot(g.tx - g.ox, g.ty - g.oy) / G.prisa + .22 : 9; if (cerca && (t < (g.quieto ? 1.25 : .95) || t * this.rapidez < max(10, 7.2 + G.va * this.rapidez)) && llega > t) {      // empieza a diez metros y a siete ya no está
       if (!g.fuera) this.cuenta.desvanece++; g.fuera = true; }
    if (g.fuera) { g.alfa = min(max(0, g.alfa - dt / G.va), cerca ? max(0, (t - .07) / G.va) : 1); if (base > 3.2 && g.tranquilo > 1.2 && hypot(X[0] - c.x, Y[0] - c.y) > 9) g.fuera = false; } else g.alfa = min(1, g.alfa + dt / G.vuelve);
    if (this.subido || cerca) { if (ya < G.va + .12 && !g.fuera) { g.fuera = true; this.cuenta.desvanece++; } g.alfa = min(g.alfa, max(0, (ya - .07) / G.va)); }
  }

  /** Una vez por imagen. ojo = cámara; t = reloj de la calle; corte = la cámara ha saltado: nadie aparece poco a poco. alcance: 1 = lo normal */
  sigue(ojo: ArrayLike<number>, coche: Coche, t: number, dt: number, corte: boolean, alcance = 1) {
    const G = GENTIO, V = this.vistos, F = this.gente, L = this.lista, ex = ojo[0], ey = ojo[1], vez = ++this.vez, C = this.cajas; for (const v of V) this.bolsa.push(v); V.length = L.length = 0; if (corte) this.antes.h = NaN; this.preve(coche, dt);
    // ---- qué grupos hay cerca
    for (const g of this.grupos) {
      const k = 4 * g.camino, R = (g.camino < 0 ? G.lejos : G.lejosAnda) * alcance; if (k >= 0) { if (hypot(max(C[k] - ex, ex - C[k + 2], 0), max(C[k + 1] - ey, ey - C[k + 3], 0)) > R) continue; if (g.vez !== vez - 1) g.tarde = g.para = 0; const r = this.paseo(F[g.ids[0]] as Andante, t - g.tarde); g.x = r.x; g.y = r.y; }
      g.lejos = hypot(g.x - ex, g.y - ey); if (g.lejos < R && this.suelo.lista(g.x, g.y)) L.push(g);
    }
    let hay = 0; for (const g of L) hay += g.ids.length; if (hay > G.caben) { L.sort((a, b) => a.lejos * (a.vez === vez - 1 ? .92 : 1) - b.lejos * (b.vez === vez - 1 ? .92 : 1)); let n = 0, k = 0; while (k < L.length && n + L[k].ids.length <= G.caben) n += L[k++].ids.length; L.length = k; }
    const X: number[] = [], Y: number[] = [], H: number[] = [], Sm: number[] = [], Q: number[] = [];
    for (const g of L) {
      const R = (g.camino < 0 ? G.lejos : G.lejosAnda) * alcance, borde = 1 - max(0, (g.lejos - R * .9) / (R * .1)), nuevo = g.vez !== vez - 1; if (nuevo) { g.ox = g.oy = g.vx = g.vy = g.gira = g.va = 0; g.fuera = false; g.alfa = 1; g.tranquilo = 9; g.asoma = corte ? 1 : 0; } g.vez = vez; g.asoma = corte ? 1 : min(1, g.asoma + dt / G.asoma);
      X.length = Y.length = H.length = Sm.length = Q.length = 0; const T = t - g.tarde; for (const i of g.ids) { const f = F[i]; if (i < this.q) { const a = f as Fijo; X.push(a.x); Y.push(a.y); H.push(a.h); Sm.push(0); Q.push(1); } else { const r = this.paseo(f as Andante, T); X.push(r.x); Y.push(r.y); H.push(r.h); Sm.push(r.s); Q.push(r.quieto); } }
      const dc = hypot(g.x - coche.x, g.y - coche.y); if (dc < 34) this.esquiva(g, X, Y, H, coche, dt); else { g.fuera = false; g.alfa = min(1, g.alfa + dt / G.vuelve); const k = exp(-dt * 1.5); g.ox *= k; g.oy *= k; g.vx = g.vy = 0; }
      // ---- con el coche parado en mitad de la acera, se espera a que se quite
      let para = 0; if (g.camino >= 0 && dc < 9 && this.rapidez < 1.6) { const h = H[0], x = X[0] + g.ox + sin(h) * 1.3, y = Y[0] + g.oy + cos(h) * 1.3, s = sin(coche.h), c = cos(coche.h), a = (x - coche.x) * c - (y - coche.y) * s, b = (x - coche.x) * s + (y - coche.y) * c; if (abs(a) < G.medio + .5 && b < G.morro + .6 && b > -G.cola - .6) para = 1; } g.para += (para - g.para) * min(1, dt * 6); g.tarde += dt * g.para;
      const vo = hypot(g.vx, g.vy), rapido = liso(.25, .9, vo), alfa = g.alfa * g.asoma * max(0, borde); let hv = 0; if (vo > .25) hv = atan2(g.vx, g.vy);
      g.ids.forEach((i, k) => {
        const f = F[i], v = this.bolsa.pop() ?? {} as Visto, h1 = azar(i, 22), anda = i >= this.q, x = X[k] + g.ox, y = Y[k] + g.oy, n = this.P.clips[this.clip[i]][1]; v.id = i; v.lejos = g.lejos; v.x = x; v.y = y; v.alfa = alfa; v.wb = 0; v.h = H[k]; v.mira = 0; v.mx = v.my = 0; v.mz = 1;
        if (anda || g.ox || g.oy) { v.z = this.piso(x, y, anda ? 0 : (f as Fijo).s); v.cx = v.cy = 0; } else if ((f as Fijo).z !== undefined) { v.z = (f as Fijo).z! + .018 * sin(t * 1.3 + h1 * 6.3); v.cx = v.cy = 0; } else { if (!(this.z[i] === this.z[i]) && this.apoya(x, y, .8, this.ap, (f as Fijo).s, (f as Fijo).p)) { this.z[i] = this.ap.z; this.cuesta[2 * i] = this.ap.cx; this.cuesta[2 * i + 1] = this.ap.cy; } v.z = this.z[i]; v.cx = this.cuesta[2 * i]; v.cy = this.cuesta[2 * i + 1]; }
        const espera = t * 15 / n * (.94 + .12 * h1) + azar(i, 23); if (anda) { v.a = this.andar[i]; v.va = (Sm[k] + g.pasos) / this.metro[i] + azar(i, 25); v.b = this.clip[i]; v.vb = espera; v.w = max(Q[k], g.para) * (1 - rapido); if (f.mano === 'movil') { v.b = this.P.mov[`${this.P.sexo(f.m)} movil`]; v.wb = 1; } } else { v.a = this.andar[i]; v.va = g.pasos / this.metro[i]; v.b = this.clip[i]; v.vb = espera; v.w = 1 - rapido; if (v.w > .999) { v.a = v.b; v.va = v.vb; v.w = 0; } }
        if (vo > 1.1 && this.corre[i] >= 0) { v.a = this.andar[i]; v.va = (Sm[k] + g.pasos) / this.metro[i] + azar(i, 25); v.b = this.corre[i]; v.vb = (Sm[k] + g.pasos) / this.metroCorre[i] + azar(i, 25); v.w = liso(1.1, 1.9, vo); v.wb = 0; }      // los pasos rápidos son una carrerita, no andar a cámara rápida
        if (vo > .25 && k === 0) { const base = anda && Q[0] < .5 ? atan2(sin(H[0]) * 1.1 + g.vx, cos(H[0]) * 1.1 + g.vy) : hv; g.gira += gira(gira(base - H[0]) * min(1, vo / .8) - g.gira) * min(1, dt * 13); } else if (k === 0) g.gira *= exp(-dt * 7); v.h += g.gira;
        // ---- a quién miran: al coche si se les acerca, a con quien hablan, o al autobús que no llega
        const c = this.subido ? 16 : 0; if (dc < c && this.tipo[i] < 3) { v.mira = 2 + liso(c, c - 5, dc); v.mx = coche.x; v.my = coche.y; v.mz = .9; } else if (f.mira !== undefined) { const o = F[f.mira] as Fijo; v.mira = .8 * min(1, max(0, .5 + 1.6 * sin(t * (.23 + .11 * h1) + h1 * 40))); v.mx = o.x; v.my = o.y; v.mz = 1.5; } else if (f.ve) { v.mira = .35 + .5 * min(1, max(0, .5 + 1.8 * sin(t * (.17 + .10 * h1) + h1 * 50))); [v.mx, v.my, v.mz] = f.ve; }
        V.push(v);
      });
    }
  }
}
