/** Los dibujos de la interfaz: señales, testigos y semáforo. SVG del propio programa, sin ficheros. */
import { h, markup } from './dom';

/** Señal de límite de velocidad, como la de la calle. `numero` cambia sin rehacerla. */
export function limite(): { el: SVGSVGElement; numero: SVGTextElement } {
  const el = markup('<svg class="limite" viewBox="0 0 100 100"><circle cx="50" cy="50" r="49" fill="#fff"/><circle cx="50" cy="50" r="40.5" fill="#fff" stroke="#d3101b" stroke-width="13"/><text x="50" y="66.5" text-anchor="middle"></text></svg>'); return { el, numero: el.querySelector('text')! };
}
/** Prohibido el paso: vas al revés. */
export const prohibido = () => markup('<svg class="prohibido" viewBox="0 0 100 100"><circle cx="50" cy="50" r="49" fill="#fff"/><circle cx="50" cy="50" r="46" fill="#d3101b"/><rect x="17" y="40" width="66" height="20" rx="1.5" fill="#fff"/></svg>');

/** Testigos del cuadro, en ámbar: control de tracción, estabilidad y ABS. */
export const TESTIGOS: Record<'tc' | 'esc' | 'abs', () => SVGSVGElement> = {
  tc: () => testigo('<circle cx="24" cy="19" r="11.5"/><circle cx="24" cy="19" r="4"/><path d="M8 37c3-3 5-3 8 0s5 3 8 0 5-3 8 0 5 3 8 0"/>', 'Control de tracción'),
  esc: () => testigo('<path d="M13 22l3.2-8.2c.5-1.200 1.500-1.800 2.800-1.800h10c1.300 0 2.300.6 2.800 1.800L35 22M11 22h26v7.500H11zM14 29.500V33M34 29.500V33"/><path d="M17 36c-5 2-5 4.500 0 5.500s4 3.500-1 4M31 36c5 2 5 4.500 0 5.500s-4 3.500 1 4"/>', 'Control de estabilidad'),
  abs: () => testigo('<circle cx="24" cy="24" r="14"/><path d="M7.500 13a20 20 0 0 0 0 22M40.500 13a20 20 0 0 1 0 22"/><text x="24" y="28.600" text-anchor="middle">ABS</text>', 'ABS'),
};
const testigo = (d: string, que: string) => markup(`<svg class="testigo" viewBox="0 0 48 48" role="img" aria-label="${que}">${d}</svg>`);

/** Una pila tumbada que se vacía. */
export function pila(): { el: SVGSVGElement; carga: SVGRectElement } { const el = markup('<svg class="pila" viewBox="0 0 44 22"><rect class="caja" x="1.500" y="1.500" width="37" height="19" rx="4.500"/><path class="borne" d="M41 8v6"/><rect class="carga" x="4.500" y="4.500" width="31" height="13" rx="2"/></svg>'); return { el, carga: el.querySelector('.carga')! }; }

/** Las luces de la salida, como las del pórtico: cinco rojas que se encienden de una en una; se sale cuando se ponen verdes. */
export class Semaforo {
  readonly luces = [0, 1, 2, 3, 4].map(() => h('i')); readonly el = h('div', 'semaforo', ...this.luces); private antes = '';
  pon(rojas: number, verde: boolean) { const k = rojas + (verde ? 'v' : ''); if (k === this.antes) return; this.antes = k; this.el.classList.toggle('verde', verde); this.luces.forEach((l, i) => l.classList.toggle('si', verde || i < rojas)); }
}

export const lupa = () => markup('<svg class="lupa" viewBox="0 0 24 24"><circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/></svg>');
export const visto = () => markup('<svg class="visto" viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7"/></svg>');
export const obras = () => markup('<svg class="obras" viewBox="0 0 100 88"><path d="M50 4L97 84H3z" fill="#ffc21a" stroke="#d3101b" stroke-width="9" stroke-linejoin="round"/><path d="M50 30v28M50 68v5" stroke="#16181b" stroke-width="9" stroke-linecap="round"/></svg>');
