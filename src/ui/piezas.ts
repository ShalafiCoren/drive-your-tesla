/** Piezas de las páginas: la lista de acciones, las filas de opciones y escalas, y las teclas. */
import type { Settings } from '../types';
import { cambia, FILAS, type Fila } from './ajustes';
import { h, markup } from './dom';
import { manda, pieza, type Paso } from './foco';

// ------------------------------------------------------------------ teclas y botones del mando
const FLECHAS: Record<string, string> = { '←': 'M13 8H3M7 4L3 8L7 12', '→': 'M3 8H13M9 4L13 8L9 12', '↑': 'M8 13V3M4 7L8 3L12 7', '↓': 'M8 3V13M4 9L8 13L12 9' };
const flecha = (c: string) => markup(`<svg viewBox="0 0 16 16"><path d="${FLECHAS[c]}"/></svg>`);
/** «← → / A D» hace una tecla por palabra; «/» se lee «o», y una palabra en minúsculas se queda en palabra. «_» es un espacio. */
export function teclas(texto: string): HTMLElement { const e = h('span', 'teclas'); for (const p of texto.split(' ')) e.append(p === '/' || /^[a-zñáéíóú]/.test(p) ? h('span', 'o', p === '/' ? 'o' : p) : FLECHAS[p] ? h('kbd', 'f', flecha(p)) : h('kbd', '', p.replace(/_/g, ' '))); return e; }
export function botones(texto: string): HTMLElement { const e = h('span', 'botones'); for (const p of texto.split(' ')) e.append(p === '/' || /^[a-zñáéíóú]/.test(p) ? h('span', 'o', p === '/' ? 'o' : p) : FLECHAS[p] ? h('i', 'f', flecha(p)) : h('i', /^[ABXY]$/.test(p) ? 'r' : '', p.replace(/_/g, ' '))); return e; }
/** Tecla y para qué sirve; si lo último que se ha usado es el mando, su botón. */
export const pista = (t: string, que: string, b = '') => h('span', 'pista', teclas(t), b ? botones(b) : null, h('span', '', que));
/** Lo mismo, pero se puede pulsar con el ratón. */
export function atajo(t: string, que: string, b: string, haz: () => void) { const e = h('button', 'atajo', pista(t, que, b)); e.type = 'button'; e.tabIndex = -1; e.addEventListener('click', haz); return e; }

// ------------------------------------------------------------------ acciones
export function accion(texto: string | Node, haz: () => void, clase = '', nota = ''): HTMLButtonElement { const e = pieza(h('button', 'accion ' + clase, typeof texto === 'string' ? h('span', '', texto) : texto, nota ? h('small', '', nota) : null)); e.type = 'button'; e.addEventListener('click', haz); return e; }

// ------------------------------------------------------------------ elegir entre varias
export interface Opcion<T> { id: T; nombre: string; cara?: Node }
/** Una fila con todas las opciones a la vista: con el ratón se pulsa la que se quiere; con teclas o mando, izquierda y derecha. */
export class Eleccion<T> {
  readonly el: HTMLElement; private caras: HTMLButtonElement[]; private pie = h('span', 'cual');
  constructor(nombre: string, readonly opciones: Opcion<T>[], private valor: () => T, private elige: (v: T) => void, clase = '') {
    this.caras = opciones.map(o => { const b = h('button', 'opcion', o.cara ?? o.nombre); b.type = 'button'; b.tabIndex = -1; b.title = o.cara ? o.nombre : ''; b.setAttribute('aria-label', o.nombre); b.addEventListener('click', e => { e.stopPropagation(); this.el.focus({ preventScroll: true }); this.pon(o.id); }); return b; });
    this.el = pieza(h('div', 'fila ' + clase, h('span', 'que', nombre), h('div', 'opciones', ...this.caras, opciones[0].cara ? this.pie : null))); this.el.setAttribute('role', 'radiogroup'); this.el.setAttribute('aria-label', nombre); manda(this.el, p => this.paso(p)); this.pinta();
  }
  private pon(v: T) { if (v !== this.valor()) this.elige(v); this.pinta(); }
  paso(p: Paso): boolean { const i = this.opciones.findIndex(o => o.id === this.valor()), n = this.opciones.length; if (p === 'izquierda' || p === 'derecha') { this.pon(this.opciones[Math.min(n - 1, Math.max(0, i + (p === 'derecha' ? 1 : -1)))].id); return true; } if (p === 'ok') { this.pon(this.opciones[(i + 1) % n].id); return true; } return false; }
  pinta() { const v = this.valor(); this.opciones.forEach((o, i) => { this.caras[i].classList.toggle('es', o.id === v); this.caras[i].setAttribute('aria-checked', String(o.id === v)); if (o.id === v) this.pie.textContent = o.nombre; }); }
}

/** Una escala pintada como la línea discontinua de un carril: una raya por paso, blancas las que cuentan. */
class Carril {
  readonly el: HTMLElement; private rayas: HTMLElement[] = []; private num = h('span', 'cuanto');
  constructor(private f: Extract<Fila, { tipo: 'escala' }>, private valor: () => number, private elige: (v: number) => void) {
    const n = Math.round((f.max - f.min) / f.paso), via = h('div', 'via'); for (let i = 0; i < n; i++) { const r = h('i'); this.rayas.push(r); via.append(r); }
    const en = (e: PointerEvent) => { const b = via.getBoundingClientRect(), k = Math.round(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)) * n); this.elige(Math.round((f.min + k * f.paso) * 1000) / 1000); this.pinta(); };
    via.addEventListener('pointerdown', e => { via.setPointerCapture(e.pointerId); en(e); }); via.addEventListener('pointermove', e => { if (via.hasPointerCapture(e.pointerId)) en(e); }); this.el = h('div', 'carril', via, this.num); this.pinta();
  }
  pinta() { const v = this.valor(), k = Math.round((v - this.f.min) / this.f.paso); this.rayas.forEach((r, i) => r.classList.toggle('si', i < k)); this.num.textContent = this.f.texto(v); }
}

/** Las filas de la página de ajustes, con su ayuda. */
export class FilasAjustes {
  readonly el = h('div', 'filas'); private todas: { f: Fila; el: HTMLElement; pinta(): void }[] = [];
  constructor(private s: Settings, private cambio: (s: Settings) => void, ayuda: (t: string) => void) {
    let grupo = this.el;
    for (const f of FILAS) {
      if (f.grupo) this.el.append(grupo = h('div', 'grupo', h('h3', '', f.grupo))); const pon = (v: any) => { if (v !== this.s[f.clave]) { this.s = { ...this.s, [f.clave]: v }; this.cambio(this.s); } }; let el: HTMLElement, pinta: () => void;
      if (f.tipo === 'opciones') { const e = new Eleccion(f.nombre, f.valores.map(([id, nombre]) => ({ id, nombre })), () => this.s[f.clave] as any, pon); el = e.el; pinta = () => e.pinta(); }
      else {
        const c = new Carril(f, () => this.s[f.clave] as number, pon); el = pieza(h('div', 'fila', h('span', 'que', f.nombre), c.el)); el.setAttribute('role', 'slider'); el.setAttribute('aria-label', f.nombre); pinta = () => { c.pinta(); el.setAttribute('aria-valuenow', String(this.s[f.clave])); };
        manda(el, p => { if (p !== 'izquierda' && p !== 'derecha') return p === 'ok'; const n = cambia(this.s, f, p === 'derecha' ? 1 : -1); if (n[f.clave] !== this.s[f.clave]) { this.s = n; pinta(); this.cambio(n); } return true; });
      }
      el.addEventListener('focus', () => ayuda(f.ayuda)); grupo.append(el); this.todas.push({ f, el, pinta }); pinta();
    }
  }
  pon(s: Settings) { this.s = s; for (const q of this.todas) q.pinta(); }
}
