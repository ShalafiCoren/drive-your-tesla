/** «¡Has llegado!» con el nombre del sitio, dos segundos largos y a lo grande. Lo pide destinos.ts (G.destinos.llegada); aquí solo se pinta, encima de la imagen y sin tocar nada de la interfaz. Lo carga flecha.ts.
 *  Y dos avisos, pequeños y arriba, debajo del nombre de la calle: «Cargando la calle», mientras el coche espera a que llegue el suelo de delante (suelo.cargando), y «Aquí se acaba el mapa: da la vuelta» (suelo.acaba). */
import type { Guiado } from '../world/track';

const CSS = `.letrero-llegada { --u: min(1vh, .62vw); position: fixed; inset: 0; z-index: 11; display: grid; place-content: center; justify-items: center; gap: calc(var(--u) * 1); padding-bottom: 34vh; pointer-events: none; user-select: none; text-align: center; opacity: 0; transform: scale(.82); transition: opacity .16s, transform .16s; }
.letrero-llegada.si { opacity: 1; transform: none; animation: letrero-bote .5s cubic-bezier(.2, 1.5, .4, 1); }
.letrero-llegada b { font: 400 calc(var(--u) * 13)/1 'Special Gothic Expanded One', 'Segoe UI Black', sans-serif; color: #fff; paint-order: stroke fill; -webkit-text-stroke: calc(var(--u) * 1.9) #1f4be0; text-shadow: 0 calc(var(--u) * .5) calc(var(--u) * 2.6) rgba(0, 0, 0, .35); white-space: nowrap; }
.letrero-llegada span { font: 600 calc(var(--u) * 5.2)/1.2 'Special Gothic', 'Segoe UI', sans-serif; color: #14161a; background: #fff; padding: calc(var(--u) * .9) calc(var(--u) * 3.2) calc(var(--u) * 1.2); border-radius: calc(var(--u) * 3.6); box-shadow: 0 calc(var(--u) * .4) calc(var(--u) * 2) rgba(0, 0, 0, .3); max-width: 84vw; }
.letrero-carga { --u: min(1vh, .62vw); position: fixed; left: 50%; top: calc(3vh + var(--u) * 11.4); z-index: 11; display: flex; align-items: center; gap: calc(var(--u) * 1.6); translate: -50% 0; padding: calc(var(--u) * 1.3) calc(var(--u) * 3) calc(var(--u) * 1.5); font: 600 calc(var(--u) * 3.6)/1.2 'Special Gothic', 'Segoe UI', sans-serif; color: #14161a; background: #fff; border-radius: calc(var(--u) * 3.6); box-shadow: 0 calc(var(--u) * .4) calc(var(--u) * 2) rgba(0, 0, 0, .3); white-space: nowrap; pointer-events: none; user-select: none; opacity: 0; transition: opacity .2s; }
.letrero-carga.si { opacity: 1; }
.letrero-carga.fin i { display: none; }
.letrero-carga i { width: calc(var(--u) * 2.8); aspect-ratio: 1; border-radius: 50%; border: calc(var(--u) * .55) solid #1f4be0; border-right-color: #cfd6ea; animation: letrero-gira .9s linear infinite; }
@keyframes letrero-gira { to { rotate: 1turn; } }
@keyframes letrero-bote { from { transform: scale(.55); } to { transform: none; } }
@media (prefers-reduced-motion: reduce) { .letrero-llegada, .letrero-llegada.si { transition: none; animation: none; transform: none; } .letrero-carga i { animation-duration: 3s; } }`;

const AVISOS = { carga: 'Cargando la calle', fin: 'Aquí se acaba el mapa: da la vuelta' };

export class Letrero {
  private caja: HTMLElement | null = null; private antes = ''; private espera: HTMLElement | null = null; private desde = 0; private hasta = 0; private dice = '';
  private pon(clase: string): HTMLElement { if (!document.getElementById('letreros-calle')) { const e = document.createElement('style'); e.id = 'letreros-calle'; e.textContent = CSS; document.head.append(e); } const c = document.createElement('div'); c.className = clase; c.setAttribute('role', 'status'); document.body.append(c); void c.offsetWidth; return c; }
  /** Sale si la espera pasa de dos décimas, y se queda medio segundo como poco: así no parpadea. */
  avisa(que: '' | 'carga' | 'fin', ahora = performance.now()) {
    if (que) { this.desde ||= ahora; if (ahora - this.desde > 200) { this.hasta = ahora + 500; if (!this.espera) { this.espera = this.pon('letrero-carga'); this.espera.append(document.createElement('i'), document.createElement('span')); } if (que !== this.dice) { this.dice = que; this.espera.lastElementChild!.textContent = AVISOS[que]; this.espera.classList.toggle('fin', que === 'fin'); } this.espera.classList.add('si'); } } else { this.desde = 0; if (this.hasta && ahora > this.hasta) { this.hasta = 0; this.espera?.classList.remove('si'); } }
  }
  mira(G: Guiado | null | undefined) {
    const l = G?.llegada, quien = l ? l.id : ''; if (quien === this.antes) return; this.antes = quien;
    if (l) { this.caja ??= this.pon('letrero-llegada'); const b = document.createElement('b'), s = document.createElement('span'); b.textContent = '¡Has llegado!'; s.textContent = l.nombre; this.caja.replaceChildren(b, s); this.caja.classList.add('si'); } else this.caja?.classList.remove('si');
  }
}
