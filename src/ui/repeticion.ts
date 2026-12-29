/** La repetición: una barra abajo con el tiempo, la velocidad y las cámaras. Las teclas las lee el juego (src/game/partida.ts); el ratón, esta barra. */
import type { CameraMode, HudState } from '../types';
import { Flag, Txt, h } from './dom';
import { atajo } from './piezas';
import { entre, reloj } from './textos';

/** Dónde va la película; la da el juego en cada imagen. t, desde y hasta, en segundos de la misma cinta. */
export interface Pelicula { t: number; desde: number; hasta: number; camara?: CameraMode }
export interface MandosPelicula { saltar?(t: number): void; ritmo?(r: number): void; camara?(): void; acabar?(): void }
const NOMBRE: Partial<Record<CameraMode, string>> = { trackside: 'Desde la calle', chase: 'Detrás del coche', ras: 'A ras de suelo', bonnet: 'Sobre el capó', cockpit: 'Desde dentro', free: 'Alrededor' };
const N = 40;

export class Repeticion {
  readonly el: HTMLElement; private ahora = new Txt(); private fin = new Txt(); private ritmo = new Txt(); private cam = new Txt(); private rayas: HTMLElement[] = []; private aguja = h('b', 'aguja'); private con: Flag; private p: Pelicula = { t: 0, desde: 0, hasta: 0 }; private hechas = -1;
  constructor(m: MandosPelicula) {
    const via = h('div', 'via'); for (let i = 0; i < N; i++) { const r = h('i'); this.rayas.push(r); via.append(r); } via.append(this.aguja);
    const ve = (e: PointerEvent) => { const b = via.getBoundingClientRect(); m.saltar?.(this.p.desde + entre((e.clientX - b.left) / b.width, 0, 1) * (this.p.hasta - this.p.desde)); };
    via.addEventListener('pointerdown', e => { via.setPointerCapture(e.pointerId); ve(e); }); via.addEventListener('pointermove', e => { if (via.hasPointerCapture(e.pointerId)) ve(e); });
    this.el = h('div', 'repeticion', h('div', 'tiempo', h('span', '', this.ahora.node), via, h('span', '', this.fin.node)), h('div', 'mandos', h('p', 'que', h('b', '', 'Repetición'), h('span', '', this.ritmo.node), h('span', '', this.cam.node)), atajo('←', 'Atrás', '←', () => m.ritmo?.(-4)), atajo('Espacio', 'Parar', 'A', () => m.ritmo?.(0)), atajo('→', 'Deprisa', '→', () => m.ritmo?.(4)), atajo('C', 'Cámara', 'X', () => m.camara?.()), atajo('Esc', 'Acabar', 'Menú', () => m.acabar?.())));
    this.con = new Flag(this.el, 'con-barra');
  }
  pinta(s: HudState, ritmo: number, p?: Pelicula) {
    this.ritmo.set(ritmo === 0 ? 'Parada' : ritmo === 1 ? '' : ritmo < 0 ? 'Hacia atrás' : ritmo < 1 ? 'Cámara lenta' : 'Deprisa'); this.con.set(!!p && p.hasta > p.desde); if (!p) { this.ahora.set(reloj(s.time, 1)); return; } this.p = p; const L = p.hasta - p.desde, f = entre((p.t - p.desde) / L, 0, 1), n = Math.round(f * N);
    this.ahora.set(reloj(p.t - p.desde, 1)); this.fin.set(reloj(L, 1)); this.cam.set(p.camara ? NOMBRE[p.camara] ?? '' : ''); this.aguja.style.left = (f * 100).toFixed(2) + '%'; if (n !== this.hechas) { this.hechas = n; this.rayas.forEach((r, i) => r.classList.toggle('si', i < n)); }
  }
}
