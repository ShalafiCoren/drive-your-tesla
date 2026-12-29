/** Lo que suena en la calle y no es el coche del jugador: el público de las vallas, las terrazas, los coches de la otra calzada y la bandera de salida.
 *  Esta mitad corre en la página: dónde está cada uno y cuánto llega a cada oído. Sale en las últimas columnas de la fila (controls.ts); la otra mitad, vecinos.ts, lo hace sonar.
 *  Los sitios son los que se ven: las listas `publico` y `sillas` de ciudad.pack, y la cuenta de src/ciudad/aparcados.ts para los coches. test/audio_prueba.ts comprueba que siguen siendo los mismos. */
import type { CarState } from '../types.ts';
import type { Track } from '../world/track.ts';
import { clamp, clip01, Rand, sst } from './dsp.ts';

/** De ciudad.pack: ocho números por persona del público (x, y, z, …) y cuatro por silla (x, y, z, rumbo). */
export interface Barrio { publico?: ArrayLike<number> | null; sillas?: ArrayLike<number> | null }
/** El reloj de la calle, segundos; desde el verde, segundos (negativo en la cuenta atrás, null sin carrera); y si el coche llega a la meta o acaba de cruzarla. */
export interface Hora { mundo: number; verde: number | null; meta: boolean }
/** Lo mismo, preguntado al juego. En el menú la calle va con el reloj de la imagen: `reloj`. */
export function horaDe(g: { mundo?: number; salidaReloj?: { verde: number | null; meta: boolean } }, reloj: number, o: Hora): Hora { o.mundo = g.mundo ?? reloj; o.verde = g.salidaReloj?.verde ?? null; o.meta = g.salidaReloj?.meta ?? false; return o; }

/** Sucesos para vecinos.ts: tipo, fuerza en el oído (1 = a un metro), lado, y cuál (en `voz`: 0 grito, 1 silbido). */
export const CALLE = { voz: 16, cubierto: 17, bandera: 18 } as const;
/** Columnas: murmullo, vítor y palmas (izquierda, derecha), cuánto sube el tono al acercarse; y cuatro coches (izquierda, derecha, tono). Los volúmenes, 1 = una persona o un coche a un metro. */
export const ANCHO = 19;

/** El tráfico, igual que en src/ciudad/aparcados.ts. */
const TRAFICO = 24, CARRILES = [{ x: -17.75, v: 11.6 }, { x: -13.9, v: 13.7 }], NORTE = 752, LARGO = 1070;
const az = (k: number) => { const q = Math.sin(k * 127.1 + 11.7) * 43758.5453; return q - Math.floor(q); };
export class Trafico {
  readonly n = TRAFICO; readonly x = new Float64Array(TRAFICO); readonly v = new Float64Array(TRAFICO); private de = new Float64Array(TRAFICO);
  constructor() { const de = [az(1) * 60, az(2) * 60]; for (let i = 0; i < TRAFICO; i++) { const c = i % 2; this.de[i] = de[c]; de[c] += i % 6 < 4 ? 13 + 16 * az(i + 9) : 120 + 130 * az(i + 9); this.x[i] = CARRILES[c].x + (az(i + 40) - .5) * .5; this.v[i] = CARRILES[c].v; } }
  /** todos van hacia el sur */ y(i: number, mundo: number) { return NORTE - (this.de[i] + this.v[i] * mundo) % LARGO; }
}
/** Las sillas que se ven con alguien sentado, igual que en src/ciudad/gente.ts: de las de una misma mesa, casi todas o ninguna. */
const azar = (a: number, b: number) => { let x = Math.imul(a + 1, 0x9E3779B1) ^ Math.imul(b + 7, 0x85EBCA6B); x = Math.imul(x ^ (x >>> 15), 0xC2B2AE35); x ^= x >>> 13; x = Math.imul(x, 0x27D4EB2F); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
export function ocupadas(sillas: ArrayLike<number>): number[] {
  const m = sillas.length / 4, mesa: number[] = [], o: number[] = [], cx = (i: number) => sillas[i * 4] + Math.sin(sillas[i * 4 + 3]) * .6, cy = (i: number) => sillas[i * 4 + 1] + Math.cos(sillas[i * 4 + 3]) * .6; for (let i = 0; i < m; i++) { let j = 0; while (j < i && Math.hypot(cx(i) - cx(j), cy(i) - cy(j)) > .55) j++; mesa[i] = j < i ? mesa[j] : i; if (azar(mesa[i], 61) < .56 && azar(i, 62) < .86) o.push(i); } return o;
}

/** Gente junta: del `de` al `de + n`, su centro, lo que abulta y en qué metro del circuito está. */
interface Corro { de: number; n: number; x: number; y: number; radio: number; s: number; /** se ve desde la salida */ salida: boolean }
type Circuito = Pick<Track, 'project' | 'length'> & { meta?: { podio?: { x: number; y: number; z: number } } };
/** Junta a los que están a menos de `cerca` metros unos de otros. Devuelve en qué orden quedan y los corros. */
function corros(X: number[], Y: number[], cerca: number, T: Circuito): { orden: number[]; G: Corro[] } {
  const n = X.length, de = new Int32Array(n).fill(-1), orden: number[] = [], G: Corro[] = []; for (let i = 0; i < n; i++) {
    if (de[i] >= 0) continue; const k = G.length, a = orden.length; de[i] = k; orden.push(i); for (let q = a; q < orden.length; q++) for (let j = 0; j < n; j++) if (de[j] < 0 && Math.hypot(X[j] - X[orden[q]], Y[j] - Y[orden[q]]) < cerca) { de[j] = k; orden.push(j); }
    const m = orden.length - a; let x = 0, y = 0, radio = 0; for (let q = a; q < orden.length; q++) { x += X[orden[q]] / m; y += Y[orden[q]] / m; } for (let q = a; q < orden.length; q++) radio = Math.max(radio, Math.hypot(X[orden[q]] - x, Y[orden[q]] - y)); const s = T.project(x, y).s; G.push({ de: a, n: m, x, y, radio, s, salida: Math.min(s, T.length - s) < 130 });
  } return { orden, G };
}
/** Volumen de la gente. Una cámara metida entre el público no ensordece: de ahí no pasa. */ const junta = (e: number) => Math.sqrt(e / (1 + e / .8));
const suave = (a: number, b: number, x: number) => { const t = clip01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** m/s del sonido; metros desde los que ya no se oye al público, y a las terrazas; altura de una boca, de pie y sentada. */
const SONIDO = 343, LEJOS = 170, MESA = 40, BOCA = 1.55, SENTADO = 1.15;
/** Lo que se oye por encima de unas casas: energía. */ const TAPA = .04; /** quien charla sentado, frente a quien espera de pie: energía. De verdad sería lo mismo; así se oye algo de una terraza */ const CHARLA = 5;

export class Calle {
  /** las columnas */ readonly out = new Float32Array(ANCHO);
  readonly trafico = new Trafico(); /** corros de público y terrazas */ readonly publico: Corro[]; readonly mesas: Corro[];
  // público: sitio, tres números al azar y cuánto se anima; y quién está sentado
  private px: Float64Array; private py: Float64Array; private pz: Float64Array; private h: Float64Array; private a: Float64Array; private mx: Float64Array; private my: Float64Array; private mz: Float64Array;
  private T: Circuito; private r = new Rand(5); private x = 0; private y = 0; private vx = 0; private vy = 0; private first = true; private verde: number | null = null;

  constructor(b: Barrio, T: Circuito) {
    this.T = T; const P = b.publico ?? [], n = P.length / 8, S = b.sillas ?? [], quien = ocupadas(S), A = corros(Array.from({ length: n }, (_, i) => P[i * 8]), Array.from({ length: n }, (_, i) => P[i * 8 + 1]), 6, T), B = corros(quien.map(i => S[i * 4]), quien.map(i => S[i * 4 + 1]), 7, T), f = (o: number[], g: (i: number) => number) => Float64Array.from(o, g);
    this.publico = A.G; this.mesas = B.G; this.px = f(A.orden, i => P[i * 8]); this.py = f(A.orden, i => P[i * 8 + 1]); this.pz = f(A.orden, i => P[i * 8 + 2] + BOCA); this.h = new Float64Array(n * 3); for (let i = 0; i < n * 3; i++) this.h[i] = this.r.next(); this.a = new Float64Array(n); this.mx = f(B.orden, i => S[quien[i] * 4]); this.my = f(B.orden, i => S[quien[i] * 4 + 1]); this.mz = f(B.orden, i => S[quien[i] * 4 + 2] + SENTADO);
  }

  /** ¿Es la misma calle? Entre dos calles hay casas: por el circuito están mucho más lejos que en línea recta. */
  private pasa(s: number, g: Corro, d: number) { const L = this.T.length, q = Math.abs(((s - g.s) % L + L) % L), ds = Math.min(q, L - q); return 1 - (1 - TAPA) * sst(1.35 * d + 25 + g.radio, 1.9 * d + 60 + g.radio, ds); }

  /** Una vez por imagen. Oídos: sitio en el mundo y hacia dónde queda su mano derecha. corte = la cámara ha saltado; salto = al coche lo han puesto en otro sitio; quieta = la cámara está plantada. Los sucesos se añaden a `ev`. */
  mira(x: number, y: number, z: number, rx: number, ry: number, car: CarState, hora: Hora, dt: number, corte: boolean, salto: boolean, quieta: boolean, ev: number[]) {
    const o = this.out, t = hora.mundo; if (corte || this.first) { this.vx = quieta ? 0 : car.vx; this.vy = quieta ? 0 : car.vy; } else { const k = 1 - Math.exp(-dt / .05); this.vx += (clamp((x - this.x) / dt, -90, 90) - this.vx) * k; this.vy += (clamp((y - this.y) / dt, -90, 90) - this.vy) * k; } this.x = x; this.y = y; o.fill(0); o[6] = 1;
    const { vx, vy, r } = this, v = Math.hypot(vx, vy), cv = Math.hypot(car.vx, car.vy); let murL = 0, murR = 0, vitL = 0, vitR = 0, palL = 0, palR = 0, peso = 0, viene = 0;

    // ---- el público
    const verde = hora.verde, corre = suave(2, 8, cv), sube = salto || this.first ? 1 : 1 - Math.exp(-dt / .35), baja = salto || this.first ? 1 : 1 - Math.exp(-dt / 1.3), fiesta = hora.meta ? 1 : verde === null ? 0 : verde < 0 ? .30 * sst(-3.2, -.4, verde) : 1 - sst(2.5, 9, verde); let ganas = 0, quien = -1, total = 0;
    for (const g of this.publico) {
      const d0 = Math.hypot(x - g.x, y - g.y); if (d0 - g.radio > LEJOS) { this.a.fill(0, g.de, g.de + g.n); continue; } const pasa = this.pasa(car.s, g, d0), suyo = g.salida ? fiesta : 0;
      for (let i = g.de; i < g.de + g.n; i++) {
        // cuánto se anima cada uno, como en la imagen (gente_mueve.wgsl): desde 60 metros, y hasta 80 si el coche viene deprisa. Con el coche parado, a ratos y con menos voz
        const hx = car.x - this.px[i], hy = car.y - this.py[i], d = Math.hypot(hx, hy), h1 = this.h[3 * i], h2 = this.h[3 * i + 1], h3 = this.h[3 * i + 2], hacia = Math.max(-(car.vx * hx + car.vy * hy) / Math.max(d, 1), 0), desde = 60 + Math.min(hacia * .7, 20), cerca = d > desde ? 0 : suave(desde - 27 * h1, desde - 27 * h1 - 18 - hacia * .45, d);
        const quiere = Math.max(cerca <= 0 ? 0 : cerca * (corre + (corre < 1 ? .22 * (1 - corre) * suave(.15, .55, Math.sin(t * (.42 + .25 * h2) + h1 * 40) + h3 * .9 - .45) : 0)), suyo), a = this.a[i] += (quiere - this.a[i]) * (quiere > this.a[i] ? sube : baja);
        const dx = this.px[i] - x, dy = this.py[i] - y, dz = this.pz[i] - z, r2 = dx * dx + dy * dy + dz * dz + 1, q = 1 / Math.sqrt(r2), e = .5 * q * q * pasa * (r2 > 12100 ? 1 - sst(110, LEJOS, Math.sqrt(r2)) : 1), lado = .88 * (dx * rx + dy * ry) * q, l = e * (1 - lado), k = e * (1 + lado), a2 = a * a, calla = 1 - .8 * a, p = h3 < .45 ? 1 : .2;
        murL += l * calla; murR += k * calla; vitL += l * a2; vitR += k * a2; palL += l * a2 * p; palR += k * a2 * p; const w = e * (calla * .02 + a2); peso += w; viene += w * (vx * dx + vy * dy) * q;
        // quien grita o silba suelto: alguien animado y cerca
        const w2 = (a + .06 * cerca) * e; if (r2 < 2000) ganas += a + .06 * cerca; total += w2; if (r.next() * total < w2) quien = i;
      }
    }
    // despacio se distinguen unos de otros; deprisa pasan todos juntos
    const cadaUno = 1 - sst(5, 9, v); if (quien >= 0 && r.next() < dt * Math.min(ganas * .032, 2) * cadaUno) { const dx = this.px[quien] - x, dy = this.py[quien] - y, q = 1 / Math.sqrt(dx * dx + dy * dy + 1); ev.push(CALLE.voz, q * r.lognormal(-.25, .35), .88 * (dx * rx + dy * ry) * q, r.next() < .24 ? 1 : 0); }

    // ---- las terrazas: solo despacio
    const lento = 1 - sst(4.5, 12, v); let cubre = 0; quien = -1; total = 0; if (lento > 0) for (const g of this.mesas) {
      const d0 = Math.hypot(x - g.x, y - g.y); if (d0 - g.radio > MESA) continue; const pasa = CHARLA * this.pasa(car.s, g, d0) * lento * lento;
      for (let i = g.de; i < g.de + g.n; i++) { const dx = this.mx[i] - x, dy = this.my[i] - y, dz = this.mz[i] - z, r2 = dx * dx + dy * dy + dz * dz + 1, q = 1 / Math.sqrt(r2), e = .5 * q * q * pasa * (1 - sst(24, MESA, 1 / q)), lado = .88 * (dx * rx + dy * ry) * q; murL += e * (1 - lado); murR += e * (1 + lado); const w = e * .02; peso += w; viene += w * (vx * dx + vy * dy) * q; if (r2 < 700) cubre += lento; total += e; if (r.next() * total < e) quien = i; }
    }
    if (quien >= 0 && r.next() < dt * Math.min(cubre * .055, 1.1)) { const dx = this.mx[quien] - x, dy = this.my[quien] - y, q = 1 / Math.sqrt(dx * dx + dy * dy + 1); ev.push(CALLE.cubierto, q * lento * r.lognormal(-.35, .45), .88 * (dx * rx + dy * ry) * q, 0); }
    o[0] = junta(murL); o[1] = junta(murR); o[2] = junta(vitL); o[3] = junta(vitR); o[4] = junta(palL); o[5] = junta(palR); if (peso > 0) o[6] = 1 + clamp(viene / peso, -80, 80) / SONIDO;

    // ---- los coches de la otra calzada: cuatro voces, y en cada una el más cercano de los suyos. Cuando dejan de serlo, el que llega está a la misma distancia y no se nota el cambio
    const W = this.trafico; for (let k = 0; k < 4; k++) {
      let mejor = 1e9, cual = 0; for (let i = k; i < W.n; i += 4) { const dx = W.x[i] - x, dy = W.y(i, t) - y, d = dx * dx + dy * dy; if (d < mejor) { mejor = d; cual = i; } } const dx = W.x[cual] - x, dy = W.y(cual, t) - y, dz = .4 - z, r2 = mejor + dz * dz, q = 1 / Math.sqrt(r2 + .1), cerca = 1 - sst(190, 260, 1 / q), j = 7 + 3 * k; o[j + 2] = 1; if (cerca <= 0) continue;
      const casas = 1 - (1 - TAPA) * sst(38, 60, Math.abs(dx)), /** árboles, coches aparcados y quien va delante */ medio = 1 / (1 + r2 / 3600), e = .5 * Math.pow(r2 + .81, -.84) * casas * medio * cerca * cerca, lado = .88 * (dx * rx + dy * ry) * q; o[j] = Math.sqrt(e * (1 - lado)); o[j + 1] = Math.sqrt(e * (1 + lado)); o[j + 2] = 1 + clamp((vx * dx + (vy + W.v[cual]) * dy) * q, -80, 80) / SONIDO;
    }

    // ---- la bandera baja justo en verde
    const P = this.T.meta?.podio; if (P && verde !== null && this.verde !== null && this.verde < 0 && verde >= 0 && verde < .5 && !salto) { const dx = P.x - x, dy = P.y - y, dz = P.z + 1.6 - z, q = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz + 1); ev.push(CALLE.bandera, q, .88 * (dx * rx + dy * ry) * q, 0); } this.verde = verde; this.first = false;
  }
}
