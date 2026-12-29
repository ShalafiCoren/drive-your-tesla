/** Las páginas: portada, pausa, ajustes, controles, fin de vueltas, carga y averías. Cada una recibe los pasos del teclado y del mando; la que está abierta manda. */
import type { HudState, Settings } from '../types';
import { FilasAjustes, accion, atajo, botones, teclas, Eleccion } from './piezas';
import { PINTURAS, RUEDAS, VERSIONES, pintura, version } from './coche';
import { obras } from './dibujos';
import { h } from './dom';
import { enfoca, manda, mueve, pieza, primera, type Paso } from './foco';
import { fotoDeCarga } from './foto';
import { coma, dif, kilometros, reloj, velocidad } from './textos';
import { MUNDO } from '../render/mundo';
import { DENTRO, OTRO } from '../core/dentro';
import { escribe, letras } from './vinilo';
import type { Wraps } from './wraps';

export interface Pagina { nombre: string; el: HTMLElement; abre(): void; paso(p: Paso): boolean; /** los ajustes o la lista de wraps han cambiado */ alDia?(): void; /** una letra suelta del teclado */ escribe?(t: string): void }
/** Lo que las páginas piden a la interfaz. */
export interface Casa {
  readonly s: Settings; readonly wraps: Wraps; pon(c: Partial<Settings>): void; abre(que: 'wraps' | 'ajustes' | 'controles'): void; cierra(): void; elige(id: string): void;
  /** la gráfica integrada con la que se dibuja, si hay que contarlo */ readonly integrada: string; /** lo mismo, si con esta tarjeta va a ir a saltos */ readonly corto: string;
  sal(vueltas: number): void; sigue(): void; otraVez(): void; repite(): void; portada(): void; pantalla(): void;
}

const guarda = (k: string, v: string) => { try { localStorage.setItem('conduce.' + k, v); } catch { /* ventana privada */ } }, lee = (k: string) => { try { return localStorage.getItem('conduce.' + k) ?? ''; } catch { return ''; } };
const CUANTAS = [1, 3, 5, 10], enVueltas = (n: number) => n === 1 ? '1 vuelta' : n + ' vueltas';
const pie = (...e: (Node | null)[]) => h('footer', 'pistas', ...e);

// ------------------------------------------------------------------ portada
export class Portada implements Pagina {
  readonly nombre = 'portada'; readonly el: HTMLElement; private modo = (lee('modo') || (DENTRO?.web?.mundo === 'carrera' ? 'vueltas' : '')) === 'vueltas' ? 1 : 0;      // quien ha elegido «Carrera» en la web viene a dar vueltas
  private n = CUANTAS.includes(+lee('vueltas')) ? +lee('vueltas') : 3; private salidas: HTMLButtonElement[]; private palabra = letras(enVueltas(3)); private record = h('small');
  private filas: Eleccion<any>[]; private cifras = h('p', 'cifras'); private mini = h('img'); private wrap = h('b'); private cuantos = h('span', 'cuantos'); private hay = false; private mejor: number | null = null; private numeros: HTMLButtonElement[];
  constructor(private c: Casa) {
    const s = () => this.c.s, sale = (i: number, texto: HTMLElement, nota: HTMLElement) => { const b = pieza(h('button', 'salida', texto, nota)); b.type = 'button'; b.addEventListener('focus', () => this.marca(i)); b.addEventListener('click', () => { this.marca(i); this.c.sal(i ? this.n : 0); }); return b; };
    this.salidas = [sale(0, letras('Paseo'), h('small', '', 'A tu aire, sin reloj')), sale(1, this.palabra, this.record)];
    manda(this.salidas[1], p => { if (p !== 'izquierda' && p !== 'derecha') return false; this.cuenta(CUANTAS[Math.min(CUANTAS.length - 1, Math.max(0, CUANTAS.indexOf(this.n) + (p === 'derecha' ? 1 : -1)))]); return true; });
    this.numeros = CUANTAS.map(n => { const b = h('button', 'numero', String(n)); b.type = 'button'; b.tabIndex = -1; b.title = enVueltas(n); b.addEventListener('click', () => { this.salidas[1].focus({ preventScroll: true }); this.cuenta(n); }); return b; });
    this.filas = [
      new Eleccion('Versión', VERSIONES.map(v => ({ id: v.id, nombre: v.nombre })), () => s().version, v => { this.c.pon({ version: v }); this.pinta(); }),
      new Eleccion('Color', PINTURAS.map(q => { const m = h('i', 'muestra'); m.style.setProperty('--c', q.color); return { id: q.id, nombre: q.nombre, cara: m }; }), () => pintura(s().paint).id, v => { this.c.pon({ paint: v }); this.pinta(); }, 'colores'),
      new Eleccion('Ruedas', RUEDAS.map(r => ({ id: r.id, nombre: r.nombre })), () => s().wheels, v => this.c.pon({ wheels: v })),
    ];
    this.mini.alt = ''; this.mini.draggable = false; const abre = pieza(h('button', 'fila de-wrap', h('span', 'que', 'Wrap'), this.mini, h('span', 'cual', this.wrap, this.cuantos))); abre.type = 'button'; abre.addEventListener('click', () => this.c.abre('wraps'));
    manda(abre, p => { if (p !== 'izquierda' && p !== 'derecha') return false; const L = ['', ...this.c.wraps.lista.filter(w => !w.aviso).map(w => w.id)], i = Math.max(0, L.indexOf(s().wrap)); this.c.elige(L[(i + (p === 'derecha' ? 1 : -1) + L.length) % L.length]); this.pinta(); return true; });
    this.el = h('section', 'pagina portada', h('div', 'columna', h('h1', '', MUNDO.titulo), h('div', 'salidas', this.salidas[0], h('div', 'con-numero', this.salidas[1], h('div', 'numeros', ...this.numeros))), c.corto ? h('p', 'corto', c.corto) : null, h('div', 'garaje', abre, this.filas[0].el, this.cifras, this.filas[1].el, this.filas[2].el),
      h('nav', '', accion('Ajustes', () => this.c.abre('ajustes'), 'menor'), accion('Controles', () => this.c.abre('controles'), 'menor'), accion('Pantalla completa', () => this.c.pantalla(), 'menor'), OTRO ? accion(OTRO.nombre, () => OTRO!.cambia(), 'menor') : null)), pie(h('span', 'pista', teclas('↑ ↓'), botones('↑ ↓'), h('span', '', 'Elegir')), h('span', 'pista', teclas('← →'), botones('← →'), h('span', '', 'Cambiar')), h('span', 'pista', teclas('Enter'), botones('A'), h('span', '', 'Salir a conducir'))));
    if (MUNDO.mapa) this.el.append(h('p', 'mapa', MUNDO.mapa)); this.el.dataset.vuelta = ''; if (MUNDO.libre) { this.salidas.length = 1; this.modo = 0; this.salidas[0].querySelector('small')!.textContent = 'Por donde quieras'; this.el.querySelector('.con-numero')!.remove(); } this.cuenta(this.n); this.marca(this.modo);
  }
  private marca(i: number) { this.modo = i; this.salidas.forEach((b, k) => b.classList.toggle('puesto', k === i)); if (!MUNDO.libre) guarda('modo', i ? 'vueltas' : 'paseo'); }
  private cuenta(n: number) { this.n = n; escribe(this.palabra, enVueltas(n)); this.numeros.forEach((b, i) => b.classList.toggle('es', CUANTAS[i] === n)); guarda('vueltas', String(n)); }
  tiempo(mejor: number | null) { this.mejor = mejor; this.record.textContent = mejor ? 'Tu mejor vuelta, ' + reloj(mejor) : 'Contra el reloj'; }
  private pinta() {
    const s = this.c.s, v = version(s.version), w = this.c.wraps.de(s.wrap), src = this.c.wraps.mini(w, pintura(s.paint).color), n = this.c.wraps.lista.length, u = s.units; if (this.mini.getAttribute('src') !== src) this.mini.src = src;
    this.wrap.textContent = w ? w.nombre : 'Sin wrap'; this.cuantos.textContent = n ? `${n} en la galería` : this.c.wraps.mudo ? 'La galería no contesta' : ''; this.cifras.replaceChildren(h('span', '', h('b', '', coma(v.cien) + ' s'), ' de 0 a 100'), h('span', '', h('b', '', velocidad(v.punta / 3.6, u) + ' ' + u)), h('span', '', h('b', '', kilometros(v.km, u))));
  }
  alDia() { this.pinta(); this.filas.forEach(f => f.pinta()); }
  abre() { this.alDia(); this.tiempo(this.mejor); if (!this.el.contains(document.activeElement)) { if (this.hay) enfoca(this.vuelve); else enfoca(this.salidas[this.modo]); } this.hay = true; }
  private vuelve: HTMLElement | null = null; /** antes de abrir otra página encima */ recuerda() { this.vuelve = this.el.contains(document.activeElement) ? document.activeElement as HTMLElement : this.salidas[this.modo]; }
  paso(p: Paso) { if (p === 'menu') { this.salidas[this.modo].click(); return true; } if (p === 'y') { this.c.abre('wraps'); return true; } return mueve(this.el, p); }
}

// ------------------------------------------------------------------ una lista de cosas que hacer
class Lista implements Pagina {
  private vuelve: HTMLElement | null = null;
  constructor(readonly nombre: string, readonly el: HTMLElement, private atras: () => void) { el.dataset.vuelta = ''; }
  abre() { enfoca(this.vuelve?.isConnected ? this.vuelve : primera(this.el)); } recuerda() { this.vuelve = document.activeElement as HTMLElement; }
  paso(p: Paso) { if (p === 'atras' || p === 'menu') { this.atras(); return true; } return mueve(this.el, p); }
}

export function pausa(c: Casa, s: HudState): Pagina {
  const u = c.s.units, donde = s.laps ? [(s.laps > 1 ? `Vuelta ${Math.min(s.lap, s.laps)} de ${s.laps}, ` : 'Una vuelta, ') + reloj(s.lapTime, 1), s.bestLap ? 'Tu mejor vuelta, ' + reloj(s.bestLap) : ''] : [s.street, `${Math.round(s.soc * 100)} % de batería, ${kilometros(s.range, u)}`];
  return new Lista('pausa', h('section', 'pagina pausa', h('div', 'panel', h('header', '', h('h2', '', 'En pausa'), ...donde.filter(Boolean).map(t => h('p', '', t))), h('div', 'acciones', accion('Seguir', () => c.sigue()), accion('Wraps', () => c.abre('wraps')), accion('Ajustes', () => c.abre('ajustes')), accion('Controles', () => c.abre('controles')), accion('Ver la repetición', () => c.repite()), accion(s.laps ? 'Empezar otra vez' : 'Volver al punto de salida', () => c.otraVez()), accion('Ir a la portada', () => c.portada()), OTRO ? accion(OTRO.nombre, () => OTRO!.cambia()) : null), pie(atajo('Esc', 'Seguir', 'B', () => c.sigue())))), () => c.sigue());
}

export function fin(c: Casa, s: HudState): Pagina {
  const r = s.result!, V = r.splits.length ? r.splits : [r.time], m = Math.min(...V), k = V.indexOf(m), record = s.bestLap ?? r.previousBest, frase = r.driver === 'computer' ? 'Conducía el ordenador' : r.best ? 'Tu mejor vuelta hasta hoy' : V.length > 1 ? `La mejor de las ${V.length}` : 'Tu vuelta', lejos = !r.best && record != null && record < m ? `Te has quedado a ${dif(m - record).slice(1)} s de tu mejor vuelta, ${reloj(record)}.` : '';
  const tabla = h('ol', 'vueltas' + (V.length > 6 ? ' muchas' : ''), ...V.map((t, i) => h('li', i === k && V.length > 1 ? 'mejor' : '', h('span', '', 'Vuelta ' + (i + 1)), h('b', '', reloj(t)), h('i', '', i === k ? '' : dif(t - m)))));
  return new Lista('fin', h('section', 'pagina fin', h('div', 'panel', h('header', '', h('p', 'frase', frase), h('h2', '', letras(reloj(m), 'puesto')), lejos ? h('p', '', lejos) : null), V.length > 1 ? tabla : null, h('p', 'total', V.length > 1 ? `En total, ${reloj(r.time)}. ` : '', `Velocidad más alta, ${velocidad(r.topSpeed, c.s.units)}\u00a0${c.s.units}.`), h('div', 'acciones', accion(V.length > 1 ? `Otras ${V.length} vueltas` : 'Otra vuelta', () => c.otraVez()), accion('Ver la repetición', () => c.repite()), accion('Cambiar de wrap', () => c.abre('wraps')), accion('Ir a la portada', () => c.portada())))), () => c.portada());
}

// ------------------------------------------------------------------ ajustes y controles
export function ajustes(c: Casa): Pagina {
  const ayuda = h('p', 'ayuda'), filas = new FilasAjustes(c.s, s => c.pon(s), t => { ayuda.textContent = t; }), el = h('section', 'pagina ajustes', h('div', 'panel', h('header', '', h('h2', '', 'Ajustes'), c.integrada ? h('p', '', `Dibuja la gráfica integrada (${c.integrada}). Si este ordenador tiene otra mejor, elígela en la Configuración de Windows: Pantalla, Gráficos, tu navegador, Alto rendimiento.`) : null), filas.el, pie(ayuda, h('span', 'pista', teclas('← →'), botones('← →'), h('span', '', 'Cambiar')), atajo('Esc', 'Volver', 'B', () => c.cierra()))));
  return { nombre: 'ajustes', el, abre: () => enfoca(primera(el)), alDia: () => filas.pon(c.s), paso: p => { if (p === 'atras' || p === 'menu') { c.cierra(); return true; } return mueve(el, p); } };
}

/** Qué hace cada tecla: las del juego están en src/game/input.ts; las de los wraps, en interfaz.ts. */
const CONTROLES: [string, string, string][] = [
  ['Acelerar', 'W o ↑', 'RT'], ['Frenar; parado, marcha atrás', 'S o ↓', 'LT'], ['Girar', 'A D o ← →', 'Palanca_izquierda'], ['Freno de mano', 'Espacio', 'A'], ['Cambiar de wrap en marcha', 'Q E', '← →'], ['Tira de wraps', 'T', '↑'],
  ['Cambiar de cámara', 'C', 'X'], ['Mirar alrededor', 'Ratón', 'Palanca_derecha'], ['Mirar atrás', 'V', 'B'], ['Volver a la calle', 'R', 'Y'], ['Empezar otra vez', 'Enter', 'Vista'], ['Esconder el marcador', 'H', ''], ['Pantalla completa', 'F', ''], ['Pausa', 'Esc', 'Menú'],
];
export function controles(c: Casa): Pagina {
  const el = h('section', 'pagina controles', h('div', 'panel', h('header', '', h('h2', '', 'Controles')), h('table', '', h('thead', '', h('tr', '', h('th', '', ''), h('th', '', 'Teclado'), h('th', '', 'Mando'))), h('tbody', '', ...CONTROLES.map(([q, t, b]) => h('tr', '', h('th', '', q), h('td', '', teclas(t)), h('td', '', b ? botones(b) : null))))),
    pie(h('p', 'ayuda', 'Con un volante de verdad, pon la ayuda al volante en «Nada».'), atajo('Esc', 'Volver', 'B', () => c.cierra())))); el.tabIndex = -1;
  return { nombre: 'controles', el, abre: () => el.focus({ preventScroll: true }), paso: p => { if (p === 'atras' || p === 'ok' || p === 'menu') c.cierra(); return true; } };
}

// ------------------------------------------------------------------ carga
/** Lo que se está preparando, contado desde fuera. Un paso que no está aquí se enseña con su nombre. */
const PASOS: Record<string, string> = { Shaders: 'Preparando la tarjeta gráfica', Sound: 'Los sonidos', Stage: 'El circuito', Car: 'El coche', 'Los sombreadores': 'Preparando la tarjeta gráfica' };
export class Carga {
  readonly el: HTMLElement; private titulo = [letras('Conduce', 'puesto'), letras('tu Tesla', 'puesto')]; private paso = h('b'); private falta = h('span'); private raya: HTMLElement; private visto = 0; private meta = 0; private rayas: HTMLElement[] = [];
  constructor() { this.raya = h('div', 'carril'); for (let i = 0; i < 24; i++) { const r = h('i'); this.rayas.push(r); this.raya.append(r); } this.el = h('section', 'carga', fotoDeCarga(), h('div', 'titulo', ...this.titulo), h('div', 'abajo', h('p', 'paso', this.paso, this.falta), this.raya)); this.pon(0, 'Arrancando'); }
  pon(x: number, paso: string, detalle = '') { this.meta = Math.max(this.meta, Math.min(1, x)); const t = PASOS[paso] ?? paso; if (t) { this.paso.textContent = t; this.falta.textContent = detalle.replace(' of ', ' de '); } }
  /** A cada imagen mientras se carga: el vinilo se va pegando de izquierda a derecha. */
  tic() { this.visto += (this.meta - this.visto) * .12; if (this.meta - this.visto < .002) this.visto = this.meta; this.titulo.forEach((e, i) => e.style.setProperty('--hecho', (Math.min(1, Math.max(0, this.visto * 2 - i)) * 100).toFixed(1) + '%')); const n = Math.round(this.visto * this.rayas.length); this.rayas.forEach((r, i) => r.classList.toggle('si', i < n)); }
}

// ------------------------------------------------------------------ averías
export function averia(titulo: string, textos: string[], tecnico = '', /** no hay nada que recargar: solo queda irse al otro mundo */ fuera = false): HTMLElement {
  const otra = h('button', 'accion', h('span', '', 'Cargar otra vez')); otra.type = 'button'; otra.addEventListener('click', () => location.reload());
  return h('section', 'pagina averia', h('div', 'panel', obras(), h('h2', '', titulo), ...textos.map(t => h('p', '', t)), tecnico ? h('p', 'tecnico', tecnico) : null, h('div', 'acciones', fuera ? null : otra, OTRO ? accion(OTRO.nombre, () => OTRO!.cambia()) : null)));
}
