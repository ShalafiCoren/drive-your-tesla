/** Medidas del Tesla Model 3 de 2024, en metros y en el espacio del coche: X derecha, Y delante, Z arriba, origen en el suelo entre los dos ejes. Salen del modelo de Tesla (pipeline/tesla) y de la ficha técnica; pipeline/tesla/comun.py lleva las mismas.
 *  Todo lo que en RallyBench eran medidas del coche de rally se lee de aquí; los sombreadores llevan su copia de unas pocas en outside_light.wgsl y `comprueba` dice si se han separado. */
type V3 = [number, number, number];

/** mitad de la batalla (2,875 m), altura del buje con el coche quieto, mitad de la vía (1,580 m) */
export const EJE = 1.4375, BUJE = .332, VIA = .79;
/** Centros de las ruedas: delante izquierda, delante derecha, detrás izquierda, detrás derecha. */
export const RUEDAS: V3[] = [[-VIA, EJE, BUJE], [VIA, EJE, BUJE], [-VIA, -EJE, BUJE], [VIA, -EJE, BUJE]];
/** goma: radio y mitad del ancho (235/40 R19) */
export const RADIO = .3353, ANCHO = .1175;
export type Rueda = '18' | '19' | '20';
/** Tamaños de rueda: radio de la pestaña de la llanta y de la goma. */
export const TAMANOS: Record<Rueda, { llanta: number; goma: number }> = { 18: { llanta: .2460, goma: .3343 }, 19: { llanta: .2585, goma: .3353 }, 20: { llanta: .2715, goma: .3363 } };
/** lo que puede subir una rueda en su arco sin salirse por la chapa */
export const ARCO = .075;

/** Caja de la carrocería sin retrovisores y con ellos. */
export const CAJA = { lo: [-.925, -2.407, .145] as V3, hi: [.925, 2.312, 1.442] as V3, retrovisores: 1.045 };
/** Ojos del conductor (volante a la izquierda) y centro del volante. */
export const OJOS: V3 = [-.375, -.09, 1.175], VOLANTE: V3 = [-.375, .433, .852];
/** Centro de cada faro (luz de cruce) y de cada piloto. */
export const FAROS: V3[] = [[-.655, 1.985, .687], [.655, 1.985, .687]], PILOTOS: V3[] = [[-.70, -2.14, .875], [.70, -2.14, .875]];
/** Matrículas: centro de la cara. */
export const MATRICULAS = { delante: [0, 2.3115, .425] as V3, detras: [0, -2.3205, .752] as V3 };

/** Los sombreadores llevan sus propias copias de unas pocas medidas (outside_light.wgsl): devuelve las que no coinciden con las de aquí. */
export function comprueba(wgsl: string): string[] {
  const lee = (n: string) => { const m = new RegExp(`const ${n}\\b[^=]*= (?:vec3f\\(([^)]*)\\)|([-\\d.]+))`).exec(wgsl); return m ? (m[1] ?? m[2]).split(',').map(Number) : [NaN]; }, malas: string[] = [];
  const van: Record<string, number[]> = { T_EJE: [EJE], T_VIA: [VIA], T_BUJE: [BUJE], T_MORRO: [CAJA.hi[1]], T_COLA: [CAJA.lo[1]], T_FARO: FAROS[1], T_PILOTO: PILOTOS[1], BESIDE_R: [RADIO], BESIDE_W: [ANCHO] };
  for (const [n, v] of Object.entries(van)) { const w = lee(n); if (w.length !== v.length || w.some((x, k) => !(Math.abs(x - v[k]) < 1e-4))) malas.push(`${n}: ${w} en el sombreador, ${v} en medidas.ts`); } return malas;
}
