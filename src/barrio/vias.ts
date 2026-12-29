/** Las calles del mapa y lo que se sabe de cada una. No importa nada: suelo.ts, piloto.ts, destinos.ts y ayuda.ts se necesitan entre sí, y si esto viviera en uno de ellos el juego compilado se rompería según por cuál se empiece a cargar («Class extends value undefined»). */
/** Un tramo de calle entre dos nodos de red.json. */
export interface Tramo { i: number; a: number; b: number; linea: [number, number][]; ancho: number; carriles: number; /** 0 = dos sentidos, 1 = solo de a hacia b */ sentido: number; nombre: string; limite: number; tipo: string; largo: number; /** rumbo de su primer trozo y del último, de a hacia b */ h0: number; h1: number; /** metros seguidos por los que el mapa no deja pasar: ni el robot ni la tecla R la usan */ mal?: number; rotonda?: boolean; /** va por encima de un puente */ puente?: number; /** dónde cae la pintura, cada 4 m: metros desde a, y raya de la izquierda, del centro y de la derecha, en metros a la derecha del eje. null = no hay */ pinta?: [number, number | null, number | null, number | null][] }
export interface Red { nodos: [number, number][]; tramos: Tramo[]; /** tramos que tocan cada nodo */ de: number[][] }
/** Rumbo al entrar en un tramo o al salir de él (fin). Los tramos con sentido son 2·i de a hacia b, y 2·i + 1 de b hacia a. */
export const rumboDe = (T: Tramo[], e: number, fin: boolean): number => { const t = T[e >> 1]; return e & 1 ? (fin ? t.h0 : t.h1) + Math.PI : fin ? t.h1 : t.h0; };
/** De qué tramos con sentido se pasa a cuáles: los de e son a[de[e]] … a[de[e + 1] − 1], y lo que cuesta cada paso, en x. */
export interface Pasos { de: Int32Array; a: Int32Array; x: Float32Array }
/** Los apunta todos seguidos: `sale` da los de cada tramo, en orden. */
export function pasos(n: number, sale: (e: number, da: (f: number, x: number) => void) => void): Pasos { const A: number[] = [], X: number[] = [], de = new Int32Array(n + 1), da = (f: number, x: number) => { A.push(f); X.push(x); }; for (let e = 0; e < n; e++) { sale(e, da); de[e + 1] = A.length; } return { de, a: Int32Array.from(A), x: Float32Array.from(X) }; }
/** Los mismos, contados desde donde acaban: de quién se llega a f. */
export function alReves(P: Pasos): Pasos { const n = P.de.length - 1, m = P.a.length, de = new Int32Array(n + 1), a = new Int32Array(m), x = new Float32Array(m); for (let k = 0; k < m; k++) de[P.a[k] + 1]++; for (let f = 0; f < n; f++) de[f + 1] += de[f]; const at = de.slice(); for (let e = 0; e < n; e++) for (let k = P.de[e]; k < P.de[e + 1]; k++) { const q = at[P.a[k]]++; a[q] = e; x[q] = P.x[k]; } return { de, a, x }; }
/** El sitio de una calle más cercano a un punto. rumbo = el de a hacia b. */
export interface Cerca { tramo: Tramo; x: number; y: number; rumbo: number; lejos: number; /** metros desde a */ s: number }

/** Metros del eje de la calle al centro del carril de la derecha. */
export function carril(t: Tramo): number { if (t.sentido) return 0; const n = Math.max(2, t.carriles || 2); return Math.min(t.ancho / 2 - t.ancho / n / 2, n > 2 ? 9 : 1.9, Math.max(t.ancho / 2 - 1.25, 0)); }
/** El centro del carril entre las rayas pintadas, en metros a la derecha del eje según se va (`reves` = de b hacia a), a s metros de a. NaN donde no hay pintura de la que fiarse. */
export function pintado(t: Tramo, s: number, reves: boolean): number {
  const P = t.pinta; if (!P) return NaN; let q = P[0]; for (const p of P) if (Math.abs(p[0] - s) < Math.abs(q[0] - s)) q = p; if (Math.abs(q[0] - s) > 4.5) return NaN;
  const g = (v: number | null) => (v === null ? NaN : reves ? -v : v), a = g(reves ? q[3] : q[1]), c = g(q[2]), b = g(reves ? q[1] : q[3]); if (t.sentido) return b - a < 5 ? (a + b) / 2 : NaN; if (c !== c) return NaN; const w = b === b ? b - c : 3.4; return w > 5.5 ? b - 1.7 : w < 2.5 ? c + 1.7 : c + w / 2;
}
/** Metros a cada lado del eje que son de esta calle. En las de un aparcamiento, los de su ancho: lo de más allá son plazas. En las demás mandan los bordillos. */
export const anchura = (t: Tramo) => (/service/.test(t.tipo) ? Math.max(t.ancho / 2, 2.6) + .4 : 99);
/** Lo que no es para coches, lo que es para ir deprisa y lo que es de tierra (los tipos de OpenStreetMap): ahí no se vuelve ni se pasea solo. */
export const NO_COCHES = /foot|steps|path|pedestrian|cycleway|corridor|construction|proposed|peaton|escalera|bici/, RAPIDAS = /motorway|trunk|autov|autop/, CAMINO = /track|camino/;
/** Vía rápida, por la que no se manda a nadie. La rotonda en la que acaba sí vale: es la única entrada a lo que hay al otro lado. */
export const rapida = (t: Tramo) => RAPIDAS.test(t.tipo) && !t.rotonda;
