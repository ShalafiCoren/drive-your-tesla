/**
 * Los wraps, vistos de dos maneras: la galería entera, aparcados en batería sobre el asfalto, y la tira de arriba para cambiar de wrap sin dejar de conducir.
 * Las dos enseñan el wrap en el coche en cuanto se señala y lo dejan puesto al elegirlo.
 */
import type { Settings } from '../types';
import { ACABADOS, pintura } from './coche';
import { h } from './dom';
import { lupa, visto } from './dibujos';
import { enfoca, mueve, pieza, type Paso } from './foco';
import { Eleccion, teclas, botones } from './piezas';
import { junto, llano } from './textos';
import { escribe, letras } from './vinilo';
import type { Wrap, Wraps } from './wraps';

/** Lo que la galería y la tira piden a la interfaz. */
export interface Vestuario {
  wraps: Wraps; ajustes(): Settings; /** ponerlo en el coche sin elegirlo todavía */ prueba(id: string): void; /** dejarlo puesto */ elige(id: string): void; acabado(a: Settings['finish']): void;
}
const SIN = 'Sin wrap';

export class Galeria {
  readonly el: HTMLElement; private lista = h('div', 'plazas'); private busca = h('input', 'busca'); private rotulo = letras('', 'rotulo puesto'); private nota = h('p', 'nota'); private acabado: Eleccion<Settings['finish']>; private casillas = new Map<string, HTMLElement>(); private vista = ''; private firma = '';
  constructor(private v: Vestuario, cierra: () => void) {
    this.busca.type = 'text'; this.busca.spellcheck = false; this.busca.placeholder = 'Buscar'; this.busca.autocomplete = 'off'; this.busca.setAttribute('aria-label', 'Buscar un wrap'); this.busca.addEventListener('input', () => { this.pinta(); this.lista.scrollTop = 0; });
    this.acabado = new Eleccion('Acabado', ACABADOS.map(a => ({ id: a.id, nombre: a.nombre })), () => v.ajustes().finish, a => v.acabado(a), 'acabado');
    const volver = h('button', 'volver', teclas('Esc'), botones('B'), h('span', '', 'Volver')); volver.type = 'button'; volver.tabIndex = -1; volver.addEventListener('click', cierra);
    const caja = h('label', 'buscador', lupa(), this.busca); this.busca.dataset.f = '';
    this.el = h('section', 'pagina galeria', h('div', 'panel', h('header', '', h('h2', '', 'Wraps'), caja, this.acabado.el), this.lista, h('footer', '', volver, h('span', 'pista', teclas('Enter'), botones('A'), h('span', '', 'Ponérselo')), h('span', 'pista solo-mando', botones('LB RB'), h('span', '', 'Cambiar de grupo')), h('span', 'pista solo-teclas', h('span', '', 'Escribe para buscar')))), h('div', 'pie', this.rotulo, this.nota));
    // con el ratón fuera de la lista, el coche vuelve a lo que tiene puesto
    this.lista.addEventListener('pointerleave', () => this.casillas.get(this.v.ajustes().wrap)?.focus({ preventScroll: true })); this.pinta();
  }
  abre() { this.sabia = this.v.wraps.sabe; this.pinta(); this.acabado.pinta(); const e = this.casillas.get(this.v.ajustes().wrap) ?? this.casillas.get(''); if (e) { e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'center' }); } }
  /** La lista ha cambiado en el disco. La primera vez que llega, el foco va al wrap que lleva el coche. */
  alDia() { const primera = !this.sabia && this.v.wraps.sabe; this.sabia ||= primera; if (primera && this.el.isConnected) this.abre(); else this.pinta(); }
  private sabia = false;
  /** Pinta las plazas. El foco se queda en el mismo wrap. */
  pinta() {
    const { wraps } = this.v, s = this.v.ajustes(), q = llano(this.busca.value.trim()), hay = wraps.lista.filter(w => !q || llano(w.nombre + ' ' + w.grupo).includes(q)), firma = q + '|' + s.wrap + '|' + s.paint + '|' + hay.map(w => w.id + w.cambiado + w.grupo).join(); if (firma === this.firma) return; this.firma = firma;
    const foco = [...this.casillas].find(([, e]) => e === document.activeElement)?.[0], nuevas = new Map<string, HTMLElement>(), trozos: Node[] = []; let grupo: HTMLElement | null = null, titulo = '\u0000';
    if (!q) { grupo = h('div', 'plaza-grupo', this.casilla(nuevas, null)); trozos.push(grupo); titulo = ''; }
    for (const w of hay) { if (w.grupo !== titulo) { titulo = w.grupo; trozos.push(h('h3', '', titulo)); trozos.push(grupo = h('div', 'plaza-grupo')); } grupo!.append(this.casilla(nuevas, w)); }
    if (!hay.length) trozos.push(this.vacio(q)); this.casillas = nuevas; this.lista.replaceChildren(...trozos); if (foco !== undefined) nuevas.get(foco)?.focus({ preventScroll: true }); this.ensena(this.vista);
  }
  private vacio(q: string) {
    const c = this.v.wraps.carpeta; if (q) return h('p', 'vacio', `Ninguno se llama «${this.busca.value.trim()}».`); if (this.v.wraps.mudo) return h('p', 'vacio', 'El servidor de los wraps no contesta. Cierra el juego y ábrelo otra vez con su icono.');
    return this.v.wraps.sabe ? h('p', 'vacio', 'Deja aquí tus PNG de 1024 × 1024 con transparencia y saldrán solos:', h('br'), h('b', '', c)) : h('p', 'vacio', 'Buscando wraps…');
  }
  private casilla(m: Map<string, HTMLElement>, w: Wrap | null): HTMLElement {
    const s = this.v.ajustes(), id = w?.id ?? '', im = h('img'), mal = !!w?.aviso, e = pieza(h('button', 'plaza' + (id === s.wrap ? ' puesta' : '') + (mal ? ' mal' : ''), im, h('span', 'nombre', id === s.wrap ? visto() : null, w ? w.nombre : SIN))); e.type = 'button'; im.loading = 'lazy'; im.decoding = 'async'; im.alt = ''; im.draggable = false; im.src = this.v.wraps.mini(w, pintura(s.paint).color);
    e.addEventListener('focus', () => { this.ensena(id); if (!mal) this.v.prueba(id); }); e.addEventListener('click', () => { if (mal) return; this.v.elige(id); this.pinta(); }); m.set(id, e); return e;
  }
  private ensena(id: string) { this.vista = id; const w = this.v.wraps.de(id); escribe(this.rotulo, w ? w.nombre : SIN); this.rotulo.classList.toggle('largo', (w?.nombre.length ?? 0) > 22); this.nota.textContent = junto(w?.aviso ?? ''); }

  paso(p: Paso): boolean {
    const a = document.activeElement; if (p === 'anterior' || p === 'siguiente') { this.grupo(p === 'siguiente' ? 1 : -1); return true; }
    if (a === this.busca) { if (p === 'atras') { if (!this.busca.value) return false; this.busca.value = ''; this.pinta(); return true; } if (p === 'ok' || p === 'abajo') { enfoca([...this.casillas.values()][0]); return true; } if (p === 'izquierda' || p === 'derecha') return false; }
    if (p === 'y') { this.busca.focus(); return true; } return mueve(this.el, p);
  }
  /** Una letra suelta va al buscador. */
  escribe(t: string) { this.busca.focus(); this.busca.value += t; this.pinta(); this.lista.scrollTop = 0; }
  private grupo(d: number) {
    const g = [...this.lista.querySelectorAll('.plaza-grupo')], i = g.findIndex(e => e.contains(document.activeElement)), e = g[Math.min(g.length - 1, Math.max(0, i + d))]?.querySelector<HTMLElement>('.plaza'); if (!e) return; e.focus({ preventScroll: true }); (e.parentElement!.previousElementSibling ?? e).scrollIntoView({ block: 'start' });
  }
}

/** Cuántos se ven a cada lado del que está puesto. */
const LADO = 4;

export class Tira {
  readonly el = h('div', 'tira'); abierta = false; private via = h('div', 'coches'); private rotulo = h('b', 'nombre'); private antes = ''; private ids: string[] = []; private i = 0; private caras = new Map<string, HTMLElement>(); private ultimo = 0;
  constructor(private v: Vestuario, private cierto: () => void) {
    const b = (t: string, m: string, que: string, f: () => void) => { const e = h('button', 'pista', teclas(t), botones(m), h('span', '', que)); e.type = 'button'; e.tabIndex = -1; e.addEventListener('click', f); return e; };
    this.el.append(this.via, h('div', 'abajo', b('Esc', '↓', 'Dejar el de antes', () => this.deja()), b('Q', '←', 'Anterior', () => this.mueve(-1)), this.rotulo, b('E', '→', 'Siguiente', () => this.mueve(1)), b('T', '↑', 'Quedármelo', () => this.queda())));
  }
  /** nuevo = id de un PNG recién llegado: la tira se abre por él */
  abre(nuevo?: string) {
    this.abierta = true; this.antes = this.v.ajustes().wrap; this.ids = ['', ...this.v.wraps.lista.filter(w => !w.aviso).map(w => w.id)]; this.i = Math.max(0, this.ids.indexOf(nuevo ?? this.antes)); this.caras.clear(); this.via.replaceChildren(); this.el.classList.add('si'); this.pon(!!nuevo);
  }
  mueve(d: number) { if (!this.abierta) this.abre(); const n = this.ids.length; this.i = (this.i + d + n) % n; this.pon(true); }
  /** La lista ha cambiado mientras estaba abierta. */
  alDia() { if (!this.abierta) return; const id = this.ids[this.i]; this.ids = ['', ...this.v.wraps.lista.filter(w => !w.aviso).map(w => w.id)]; this.i = Math.max(0, this.ids.indexOf(id)); this.caras.clear(); this.via.replaceChildren(); this.pon(false); }
  queda() { if (!this.abierta) return; this.v.elige(this.ids[this.i]); this.cierra(); }
  deja() { if (!this.abierta) return; this.v.prueba(this.antes); this.cierra(); }
  private cierra() { this.abierta = false; this.el.classList.remove('si'); this.cierto(); }
  /** A los veinte segundos sin tocarla se cierra sola y se queda lo que hay. */
  mira(ahora: number) { if (this.abierta && ahora - this.ultimo > 20000) this.queda(); }

  private pon(prueba: boolean) {
    this.ultimo = performance.now(); const n = this.ids.length, quedan = new Set<string>(), s = this.v.ajustes(), lado = Math.min(LADO, Math.floor((n - 1) / 2));
    for (let k = -lado; k <= lado; k++) {
      const id = this.ids[(this.i + k + n) % n], w = this.v.wraps.de(id); let e = this.caras.get(id); if (!e) { const im = h('img'); im.alt = ''; im.draggable = false; im.decoding = 'async'; im.src = this.v.wraps.mini(w, pintura(s.paint).color); e = h('button', 'coche', im); e.tabIndex = -1; e.title = w?.nombre ?? SIN; e.addEventListener('click', () => { const j = this.ids.indexOf(id); if (j === this.i) this.queda(); else { this.i = j; this.pon(true); } }); this.caras.set(id, e); this.via.append(e); }
      quedan.add(id); e.style.setProperty('--k', String(k)); e.classList.toggle('es', k === 0); e.classList.toggle('lejos', Math.abs(k) === lado && lado > 2);
    }
    for (const [id, e] of this.caras) if (!quedan.has(id)) { e.remove(); this.caras.delete(id); } const id = this.ids[this.i]; this.rotulo.textContent = this.v.wraps.de(id)?.nombre ?? SIN; if (prueba) this.v.prueba(id);
  }
}
