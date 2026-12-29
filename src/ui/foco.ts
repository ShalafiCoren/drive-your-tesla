/** Moverse por una página con las flechas, la cruceta o la palanca: el foco va a la pieza más cercana en esa dirección. Las piezas llevan el atributo data-f. */
export type Paso = 'arriba' | 'abajo' | 'izquierda' | 'derecha' | 'ok' | 'atras' | 'anterior' | 'siguiente' | 'x' | 'y' | 'menu';

/** Piezas que usan algún paso para lo suyo (una fila de opciones usa izquierda y derecha). Devuelven false si no les sirve. */
const suyas = new WeakMap<Element, (p: Paso) => boolean>();
export function manda<E extends HTMLElement>(e: E, f: (p: Paso) => boolean): E { suyas.set(e, f); return e; }
/** Marca una pieza como enfocable. Pasar el ratón por encima también le da el foco. */
export function pieza<E extends HTMLElement>(e: E, conRaton = true): E {
  e.dataset.f = ''; e.tabIndex = -1; if (conRaton) e.addEventListener('pointermove', () => { if (document.activeElement !== e && !(document.activeElement instanceof HTMLInputElement)) e.focus({ preventScroll: true }); }); return e;
}

const aLaVista = (raiz: ParentNode) => [...raiz.querySelectorAll<HTMLElement>('[data-f]')].filter(e => e.offsetParent !== null);
export const primera = (raiz: ParentNode) => raiz.querySelector<HTMLElement>('[data-primera]') ?? aLaVista(raiz)[0] ?? null;
export function enfoca(e: HTMLElement | null | undefined) { if (!e) return; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }

/** La columna por la que se va subiendo o bajando, en píxeles: de una fila ancha se baja a lo que hay debajo de donde se venía, no a lo que cae en su centro. */
let columna: { de: Element; x: number } | null = null;

/** Un paso dentro de una página. Con data-vuelta, al pasar del final se vuelve al principio. */
export function mueve(raiz: HTMLElement, p: Paso): boolean {
  const de = raiz.contains(document.activeElement) ? document.activeElement as HTMLElement : null; if (de && suyas.get(de)?.(p)) return true;
  if (p === 'ok') { if (!de) enfoca(primera(raiz)); else if (de.dataset.f !== undefined) de.click(); return true; }
  const dx = p === 'derecha' ? 1 : p === 'izquierda' ? -1 : 0, dy = p === 'abajo' ? 1 : p === 'arriba' ? -1 : 0; if (!dx && !dy) return false; if (!de) { enfoca(primera(raiz)); return true; }
  const a = de.getBoundingClientRect(), cy = (a.top + a.bottom) / 2, x = columna?.de === de ? columna.x : a.width > innerWidth * .18 ? a.left + a.height / 2 : (a.left + a.right) / 2; let mejor: HTMLElement | null = null, coste = 1e9, otra: HTMLElement | null = null, lejos = 1e9;
  for (const e of aLaVista(raiz)) {
    if (e === de) continue; const b = e.getBoundingClientRect(), my = (b.top + b.bottom) / 2 - cy;
    if (dy) {                                                                                           // arriba y abajo: la fila más cercana, y en ella lo que esté en la columna
      const salto = dy > 0 ? b.top - a.bottom : a.top - b.bottom, fuera = Math.max(0, b.left - x, x - b.right), c = Math.max(0, salto) + fuera * .6; if (my * dy > 2 && salto > -6) { if (c < coste) { coste = c; mejor = e; } } else if (my * dy < -2 && my * dy + fuera * .6 < lejos) { lejos = my * dy + fuera * .6; otra = e; }
    } else { const salto = dx > 0 ? b.left - a.right : a.left - b.right, fuera = Math.max(0, b.top - a.bottom, a.top - b.bottom), c = Math.max(0, salto) + fuera * 4 + Math.abs(my) * .3; if (salto > -6 && c < coste) { coste = c; mejor = e; } }
  }
  if (!mejor && raiz.dataset.vuelta !== undefined) mejor = otra; enfoca(mejor); columna = dy && mejor ? { de: mejor, x } : null; return !!mejor;
}

const BOTONES: Record<number, Paso> = { 12: 'arriba', 13: 'abajo', 14: 'izquierda', 15: 'derecha', 0: 'ok', 1: 'atras', 2: 'x', 3: 'y', 4: 'anterior', 5: 'siguiente', 9: 'menu' };
const SE_REPITE = new Set<Paso>(['arriba', 'abajo', 'izquierda', 'derecha', 'anterior', 'siguiente']);

/** El mando leído como pasos. Las direcciones se repiten mientras se mantienen. */
export class Mando {
  private antes = new Set<Paso>(); private otra = 0;
  /** palanca derecha: girar alrededor del coche */
  readonly gira = { x: 0, y: 0 }; usado = false;
  /** Lo que está pulsado ahora. palanca = también vale la palanca izquierda */
  private pulsado(palanca: boolean): Set<Paso> {
    const s = new Set<Paso>(); this.gira.x = this.gira.y = 0;
    for (const g of navigator.getGamepads?.() ?? []) {
      if (!g || !g.connected) continue; for (const i in BOTONES) if (g.buttons[+i]?.pressed) s.add(BOTONES[i]); if (g.mapping !== 'standard' && s.size) this.usado = true;
      if (palanca) { const x = g.axes[0] ?? 0, y = g.axes[1] ?? 0; if (Math.abs(y) > .6 && Math.abs(y) > Math.abs(x)) s.add(y < 0 ? 'arriba' : 'abajo'); else if (Math.abs(x) > .6) s.add(x < 0 ? 'izquierda' : 'derecha'); }
      const u = g.axes[2] ?? 0, v = g.axes[3] ?? 0; if (g.mapping === 'standard' && Math.hypot(u, v) > .18) { this.gira.x = u; this.gira.y = v; }
    }
    return s;
  }
  /** Olvida lo que ya estaba pulsado: una página nueva no hereda el botón que la abrió. */
  empieza(palanca = true) { this.antes = this.pulsado(palanca); }
  mira(ahora: number, palanca: boolean): Paso | null {
    const s = this.pulsado(palanca), antes = this.antes; this.antes = s; if (s.size || this.gira.x || this.gira.y) this.usado = true;
    for (const p of s) { const nuevo = !antes.has(p); if (nuevo || (ahora > this.otra && SE_REPITE.has(p))) { this.otra = ahora + (nuevo ? 380 : 95); return p; } } return null;
  }
}
