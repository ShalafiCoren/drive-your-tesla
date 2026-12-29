/** La forma de la flecha, en unidades suyas (mide unas 3,3 de la cola a la punta): cola recta, curva y cabeza. Aparte de flecha.ts porque también la usan la prueba y el que elige el color. */
export const FLECHA = {
  /** parte de la altura de la imagen que ocupa, por unidad */ ocupa: .132, /** metros por unidad, de cerca y de lejos */ talla: [.5, 2.4] as [number, number], /** desde dentro del coche: lo más lejos que se pinta, m, y lo que puede subir por encima de los ojos sin que la tape el espejo, rad */ dentro: [15, .03] as [number, number], /** rad que se levanta del suelo */ echada: 52 * Math.PI / 180, /** empujones por segundo */ late: .85,
  /** luz que devuelve, rojo, verde y azul lineales */ color: [.002, .045, .55] as [number, number, number], /** ancho del borde, y su color */ borde: .13, orla: [.90, .90, .90] as [number, number, number],
  /** medio ancho del palo; medio ancho y largo de la cabeza; palo recto entre la curva y la cabeza */ palo: .36, cabeza: [.96, 1.08] as [number, number], cuello: .12,
};
const { sin, cos, abs, max, min, PI } = Math, sst = (a: number, b: number, x: number) => { const t = min(max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
export interface Cuerpo { /** con su signo: + = a la derecha */ radio: number; arco: number; cola: number; largo: number; /** su centro */ cx: number; cy: number; /** hacia dónde sale la punta, rad desde la cola */ punta: number; /** lo que mide del centro a los lados y a los extremos */ mx: number; my: number }
/** Doblada `g` radianes: el radio de la curva, lo que mide la cola y dónde está el centro del dibujo, para que gire alrededor de él. */
export function cuerpo(g: number): Cuerpo {
  const a = max(abs(g), .02), s = g < 0 ? -1 : 1, u = sst(1.7, 3, a), largo = max(.8, a * (.47 + .23 * u)), r = largo / a, cola = .78 - .22 * u, T = FLECHA, ex = s * r * (1 - cos(a)), ey = r * sin(a), dx = s * sin(a), dy = cos(a), hx = ex + dx * T.cuello, hy = ey + dy * T.cuello;
  let x0 = -T.palo, x1 = T.palo, y0 = -cola - T.palo, y1 = 0; const mete = (x: number, y: number) => { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y); }; for (let k = 0; k <= 8; k++) { const t = a * k / 8, m = r + T.palo; mete(s * (r - m * cos(t)), m * sin(t)); }
  mete(hx + dx * T.cabeza[1], hy + dy * T.cabeza[1]); mete(hx + dy * T.cabeza[0], hy - dx * T.cabeza[0]); mete(hx - dy * T.cabeza[0], hy + dx * T.cabeza[0]); return { radio: s * r, arco: a, cola, largo, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, punta: s * a, mx: (x1 - x0) / 2, my: (y1 - y0) / 2 };
}
