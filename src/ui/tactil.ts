/**
 * Los mandos de un móvil o una tableta: la dirección con el pulgar izquierdo, los pedales con el derecho, y arriba lo que en un ordenador se hace con una tecla.
 *
 * Por dentro son teclas. El juego no sabe que hay dedos, y lo que ya hacía bien con el teclado (girar poco a poco, enderezar al soltar, la pausa) lo hace igual.
 */
import './tactil.css';
import { h, markup } from './dom';

const dibujo = (d: string) => markup(`<svg viewBox="0 0 48 48" aria-hidden="true">${d}</svg>`);
const FLECHA = (al: 1 | -1) => dibujo(`<path d="${al > 0 ? 'M18 10l14 14-14 14' : 'M30 10L16 24l14 14'}"/>`);
const PEDAL = dibujo('<path d="M15 6h18l3 36H12zM17 15h14M16.400 23h15.200M15.700 31h16.600"/>');

export class Tactil {
  readonly el: HTMLElement; private abajo = new Set<string>();
  constructor() {
    const izq = h('i', 'flecha', FLECHA(-1)), der = h('i', 'flecha', FLECHA(1)), volante = h('div', 'zona direccion', izq, der), freno = this.pedal('freno', 'Frena', 'KeyS'), gas = this.pedal('gas', 'Acelera', 'KeyW');
    // un pulgar apoyado que se mueve de un lado a otro: cuenta a qué lado del hueco entre las dos flechas está, no dónde empezó
    const gira = (e: PointerEvent | null) => { let lado = 0; if (e) { const a = izq.getBoundingClientRect(), b = der.getBoundingClientRect(); lado = Math.sign(e.clientX - (a.right + b.left) / 2); } this.pon('KeyA', lado < 0); this.pon('KeyD', lado > 0); izq.classList.toggle('si', lado < 0); der.classList.toggle('si', lado > 0); };
    this.sigue(volante, gira, gira, () => gira(null));
    this.el = h('div', 'tactil', volante, freno, gas, h('div', 'botones-tactiles', this.boton('Wraps', 'KeyT', '<path d="M8 30l4-10c1-2.500 2.500-4 5-4h14c2.500 0 4 1.500 5 4l4 10v8H8zM8 30h32"/><path d="M14 38v3M34 38v3"/>'), this.boton('Otra cámara', 'KeyC', '<path d="M7 16h8l3-5h12l3 5h8v22H7z"/><circle cx="24" cy="26" r="7"/>'), this.boton('Pausa', 'Escape', '<path d="M18 11v26M30 11v26"/>')), this.vuelve());
    const suelta = () => { gira(null); for (const c of [...this.abajo]) this.pon(c, false); this.el.querySelectorAll('.si').forEach(x => x.classList.remove('si')); }; addEventListener('blur', suelta); document.addEventListener('visibilitychange', suelta); this.el.addEventListener('contextmenu', e => e.preventDefault());
  }
  private pon(code: string, si: boolean) { if (this.abajo.has(code) === si) return; if (si) this.abajo.add(code); else this.abajo.delete(code); dispatchEvent(new KeyboardEvent(si ? 'keydown' : 'keyup', { code, key: code, bubbles: true, cancelable: true })); }
  private sigue(e: HTMLElement, baja: (p: PointerEvent) => void, mueve: (p: PointerEvent) => void, sube: () => void) {
    let quien = -1; const fin = (p: PointerEvent) => { if (p.pointerId === quien) { quien = -1; sube(); } };
    e.addEventListener('pointerdown', p => { if (quien >= 0) return; p.preventDefault(); quien = p.pointerId; try { e.setPointerCapture(quien); } catch { /* el dedo ya no está */ } baja(p); }); e.addEventListener('pointermove', p => { if (p.pointerId === quien) mueve(p); }); e.addEventListener('pointerup', fin); e.addEventListener('pointercancel', fin); e.addEventListener('lostpointercapture', fin);
  }
  private pedal(cls: string, nombre: string, code: string) { const cara = h('i', 'cara', PEDAL.cloneNode(true), h('b', '', nombre)), z = h('div', 'zona pedal ' + cls, cara), pisa = (si: boolean) => { this.pon(code, si); cara.classList.toggle('si', si); }; this.sigue(z, () => pisa(true), () => {}, () => pisa(false)); return z; }
  private boton(nombre: string, code: string, d: string) { const b = h('button', 'redondo', dibujo(d)); b.type = 'button'; b.tabIndex = -1; b.setAttribute('aria-label', nombre); this.sigue(b, () => { this.pon(code, true); b.classList.add('si'); }, () => {}, () => { this.pon(code, false); b.classList.remove('si'); }); return b; }
  private vuelve() { const b = h('button', 'a-la-calle', 'Volver a la calle'); b.type = 'button'; b.tabIndex = -1; this.sigue(b, () => this.pon('KeyR', true), () => {}, () => this.pon('KeyR', false)); return b; }
}
