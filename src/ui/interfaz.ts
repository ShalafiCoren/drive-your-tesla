/**
 * La interfaz del juego: carga, portada, galería de wraps, marcador, pausa, ajustes, repetición y fin de vueltas. DOM y CSS sobre el lienzo, sin librerías y sin pedir nada fuera de este ordenador.
 *
 *   const ui = new UI(document.body, loadSettings(), { start, restart, resume, menu, replay, settings, fullscreen, wrap, pintura, ruedas });
 *   ui.setTrack(x, y, largo, salida, calles); ui.loading(.1, 'El circuito'); … ui.ready();
 *   cada imagen: juego.input.enabled = !ui.modal; ui.update(juego.hud, juego.playRate);
 *
 * Las páginas siguen a hud.phase. Mientras hay una abierta (ui.modal) la interfaz lee el teclado y el mando y no deja que lleguen al juego. La tira de wraps no es una página: el coche sigue.
 */
import './fuentes.css';
import './estilo.css';
import type { HudState, Phase, Settings } from '../types';
import { saveSettings } from './ajustes';
import { pintura } from './coche';
import { obras } from './dibujos';
import { h, markup } from './dom';
import { Mando, type Paso } from './foco';
import { hazFoto } from './foto';
import { Galeria, Tira, type Vestuario } from './galeria';
import { Mapa, type Calle } from './mapa';
import { Marcador } from './marcador';
import { Carga, Portada, ajustes, averia, controles, fin, pausa, type Casa, type Pagina } from './paginas';
import { Repeticion, type MandosPelicula, type Pelicula } from './repeticion';
import { junto } from './textos';
import { viste } from './vinilo';
import { TACTIL } from '../core/dentro';
import { Tactil } from './tactil';
import { DENTRO, Wraps, type Wrap } from './wraps';

/** Lo que hace el juego cuando se lo pide la interfaz. Lo que lleva ? puede faltar: esa parte no hace nada. */
export interface UIEvents extends MandosPelicula {
  /** A conducir. Tantas vueltas contra el reloj, con cuenta atrás; 0 = paseo, sin reloj. */ start(vueltas: number): void;
  restart(): void; resume(): void; menu(): void; replay(): void; settings(s: Settings): void; fullscreen(): void;
  /** El dibujo de la chapa, 1024 × 1024 con transparencia, o null: sin vinilo. Se llama también con el coche en marcha, y otra vez si cambia el PNG o el acabado. */
  wrap?(imagen: ImageBitmap | null, acabado: Settings['finish']): unknown;
  /** Color de la chapa ('blanco', 'rojo'…) y tamaño de las ruedas: al empezar y cada vez que cambian. */ pintura?(color: string): void; ruedas?(tamano: Settings['wheels']): void;
  /** Palanca derecha del mando en la portada, −1 … 1, en cada imagen: girar la vista alrededor del coche. */ girar?(x: number, y: number): void;
}
/** "Intel(R) UHD Graphics" → "Intel UHD Graphics" */
const sinMarcas = (s: string) => s.replace(/\((R|TM|C|\d+ ?GB)\)/gi, '').replace(/\s+/g, ' ').trim();
/** Para quien mida desde fuera cuánto tarda: la portada ya contesta, e Intro sale a conducir. Solo cuenta la primera vez. Cuándo obedece el coche lo dice App (window.__conduce). */
const yaSePuede = () => { const w = window as { __listo?: number }; if (w.__listo === undefined) { w.__listo = performance.now(); performance.mark('conducir'); } };

/** test = lo maneja un programa: sin mirar la lista de wraps cada poco. raiz = dónde está el servidor de los wraps. */
export interface UIOptions { test?: boolean; raiz?: string }

const TECLAS: Record<string, Paso> = { ArrowUp: 'arriba', ArrowDown: 'abajo', ArrowLeft: 'izquierda', ArrowRight: 'derecha', Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', Escape: 'atras', PageUp: 'anterior', PageDown: 'siguiente' };
/** En las páginas donde no se escribe, también se mueve uno con las letras de conducir. */
const LETRAS: Record<string, Paso> = { KeyW: 'arriba', KeyS: 'abajo', KeyA: 'izquierda', KeyD: 'derecha', KeyP: 'atras', Backspace: 'atras' };
/** Milisegundos entre la meta y la página de tiempos: el coche frena y se ve. */
const LLEGADA = 1700;
/** Milisegundos desde el último cambio del coche hasta la foto para la próxima carga. */
const POSA = 1200;

export class UI implements Casa, Vestuario {
  readonly el = h('div', 'ui'); s: Settings; readonly wraps: Wraps;
  /** Ya no hay tabla mundial: nadie lo mira. */ board: (() => number) | null = null;
  private marcador = new Marcador(); private repe: Repeticion; private carga: Carga | null = new Carga(); private tira: Tira; private paginas: Pagina[] = []; private fase: Phase | '' = ''; private lista = false; private rota = false; private raf = 0; private hud: HudState | null = null;
  private mando = new Mando(); private mias = new Set<string>(); private sordo = 0; private raton = 0; private flecha = true; private llega = 0; private mejor: number | null = null; private grafica = ''; private avisos = h('div', 'avisos'); private novedad = '';
  private pedido = 0; private espera = 0; private posa = 0; private fluidas = 0; private antes = 0; private vivo: EventSource | null = null;

  constructor(readonly root: HTMLElement, ajustesDeAntes: Settings, readonly on: UIEvents, o: UIOptions = {}) {
    this.s = { ...ajustesDeAntes }; this.wraps = new Wraps(o.raiz); this.tira = new Tira(this, () => this.el.classList.remove('con-tira')); this.repe = new Repeticion(on); this.el.append(this.marcador.el, this.repe.el, this.tira.el, this.carga!.el, this.avisos); root.append(this.el); this.muestra('carga'); this.aplica(); DENTRO?.web?.entra?.();
    if (TACTIL) { this.el.classList.add('dedos'); this.el.append(new Tactil().el, h('div', 'gira', markup('<svg viewBox="0 0 48 48"><rect x="15" y="5" width="18" height="32" rx="3"/><path d="M8 30c1 8 7 12 15 12M19 38l4 4-4 4"/></svg>'), h('p', '', 'Pon el móvil tumbado'))); }
    this.medida(); addEventListener('resize', this.medida); addEventListener('keydown', this.tecla, true); addEventListener('keyup', this.suelta, true); addEventListener('pointermove', this.mueveRaton, true); addEventListener('gamepadconnected', this.enchufado);
    this.wraps.alCambiar = (n, c) => this.hayWraps(n, c); if (o.test) void this.wraps.mira(); else this.wraps.empieza(); viste(this.el, null, pintura(this.s.paint).color);
    // una conexión que no se cierra mientras el juego esté abierto, aunque la ventana se minimice: con ella sabe el lanzador que no tiene que apagar el servidor (servidor/servidor.py, /vivo)
    if (import.meta.env.PROD && !o.test && !DENTRO) this.vivo = new EventSource('/vivo');
    const tic = () => { this.raf = this.carga ? requestAnimationFrame(tic) : 0; this.carga?.tic(); }; tic();
  }

  /** Hay una página abierta: el juego no debe hacer caso de teclas, botones ni ratón. */
  get modal() { return !this.lista || this.paginas.length > 0 || this.rota; }
  /** La tira de wraps está abierta: la cruceta del mando es suya. */
  get usaCruceta() { return this.tira.abierta; }

  /** La línea central del circuito, en metros (las muestras que sean), lo que mide una vuelta, dónde está la meta y sus calles. */
  setTrack(x: ArrayLike<number>, y: ArrayLike<number>, largo: number, salida = 0, calles: Calle[] = []) { this.marcador.ponMapa(new Mapa(x, y, largo, salida, calles)); }
  /** Ajustes que ha cambiado otro. */
  setSettings(s: Settings) { this.s = { ...s }; this.aplica(); for (const p of this.paginas) p.alDia?.(); }
  /** x = 0…1, qué se está cargando y, si se sabe, cuánto falta. */
  loading(x: number, paso: string, detalle?: string) { this.carga?.pon(x, paso, detalle); }
  /** Está todo: la carga se va con el siguiente update(). */
  ready() { this.carga?.pon(1, ''); this.lista = true; this.on.pintura?.(this.s.paint); this.on.ruedas?.(this.s.wheels); this.vistete(this.s.wrap); }

  /** Cada imagen. ritmo = velocidad de la repetición (juego.playRate); pelicula = por dónde va. */
  update(s: HudState, ritmo = 1, pelicula?: Pelicula) {
    if (this.rota || !this.lista) return; this.hud = s; const ahora = performance.now(); if (s.phase !== this.fase) this.entra(s.phase, s, ahora); if (this.llega && ahora > this.llega) this.acaba(s);
    if (s.bestLap !== this.mejor) { this.mejor = s.bestLap; const p = this.paginas[0]; if (p instanceof Portada) p.tiempo(s.bestLap); }
    this.leeMando(ahora); if (s.phase === 'replay') this.repe.pinta(s, ritmo, pelicula); else if (!this.paginas.length) this.marcador.pinta(s, ahora); this.tira.mira(ahora);
    this.fluidas = ahora - this.antes < 34 && this.paginas.length === 1 && s.phase === 'menu' ? this.fluidas + 1 : 0; this.antes = ahora; if (this.posa && ahora > this.posa && this.fluidas > 60) { this.posa = 0; const c = this.root.querySelector('canvas'); if (c && !DENTRO?.web) hazFoto(c); }      // en la portada, con el coche ya vestido y un segundo sin cortes ni tirones: con uno, la foto sale movida
    const flecha = this.paginas.length > 0 || this.tira.abierta || ahora - this.raton < 1500; if (flecha !== this.flecha) { this.flecha = flecha; document.documentElement.style.cursor = flecha ? '' : 'none'; }
  }

  /** Algo que no tiene arreglo desde aquí. */
  fatal(titulo: string, texto: string) { this.para(averia(/^The game could/.test(titulo) ? 'El juego no ha podido arrancar' : titulo, [/^A part of the game/.test(texto) ? 'Falta una parte del juego. Cárgalo otra vez.' : 'Esto es lo que ha dicho:'], /^A part of the game/.test(texto) ? '' : texto)); }
  /** El navegador no tiene WebGPU, o no encuentra una tarjeta que sirva. */
  unsupported(motivo = '') { this.para(averia('Aquí no se puede dibujar el juego', DENTRO ? ['Hace falta Chrome o Edge al día, con la aceleración por hardware encendida: está en Configuración, Sistema.', 'Si ya lo está, pon al día el controlador de la tarjeta gráfica.'] : ['Hace falta un navegador con WebGPU. En este ordenador es Chrome: abre el juego con el icono «Conduce tu Tesla», que ya lo prepara.', 'Si lo has abierto así, mira en chrome://gpu que la aceleración esté encendida.'], motivo)); }
  /** Una gráfica en la que el paseo no se ha probado: mejor no tocarla. */
  todavia(nombre: string) { this.para(averia('El paseo todavía no va en esta gráfica', [`En la ${sinMarcas(nombre) || 'integrada'} no está probado, y podría pararse. La carrera sí va.`, 'Si este ordenador tiene otra mejor, elígela en la Configuración de Windows: Pantalla, Gráficos, tu navegador, Alto rendimiento.'], '', true)); }
  deviceLost(motivo = '') { this.para(averia('La tarjeta gráfica se ha parado', ['He vuelto dos veces con lo mínimo y se ha vuelto a parar: esta tarjeta, o su controlador, no puede con el juego.', 'Tus tiempos están guardados. Pon al día el controlador, o elige otra tarjeta en la Configuración de Windows: Pantalla, Gráficos, tu navegador, Alto rendimiento.'], motivo)); }
  /** Ni en lo más bajo llega a veinte imágenes por segundo: la portada lo dice antes de salir. n = las que da. */
  corto = ''; noLlega(n: number) { this.corto = `Esta gráfica da unas ${n} imágenes por segundo: irá a saltos. ` + (this.integrada ? 'Si el equipo tiene otra, elígela en la Configuración de Windows: Pantalla, Gráficos, tu navegador, Alto rendimiento.' : 'Cierra lo que tengas abierto, o pruébalo en otro equipo.'); }
  /** Se acaba de volver después de que se parase la tarjeta. */
  haVuelto() { this.avisa('La tarjeta gráfica se ha parado y el juego ha vuelto con menos detalle. Se cambia en Ajustes, Calidad.', 9000); }
  /** Nombre de la gráfica integrada con la que se está dibujando en un Windows, o nada. Lo dicen los ajustes, con cómo elegir la otra. */
  integrada = ''; conGrafica(nombre: string | null) { this.integrada = sinMarcas(nombre ?? ''); }
  slowGpu(nombre: string) { if (this.grafica) return; this.grafica = nombre = sinMarcas(nombre); if (DENTRO) this.avisa(`Se ve más sencillo para que vaya suave: el navegador usa la gráfica ${nombre}. Si este ordenador tiene otra mejor, se elige en Configuración de Windows, Pantalla, Gráficos, tu navegador, Alto rendimiento.`, 16000); else this.avisa( `Va lento porque Chrome está usando la ${nombre}. Abre el juego con su icono: ahí se pide la NVIDIA.`, 0); }
  private para(el: HTMLElement) { this.rota = this.lista = true; this.paginas = []; this.carga = null; this.wraps.para(); this.el.replaceChildren(el); this.muestra('averia'); document.documentElement.style.cursor = ''; el.querySelector('button')?.focus(); }

  dispose() { this.vivo?.close(); cancelAnimationFrame(this.raf); this.carga = null; this.wraps.para(); clearTimeout(this.espera); removeEventListener('resize', this.medida); removeEventListener('keydown', this.tecla, true); removeEventListener('keyup', this.suelta, true); removeEventListener('pointermove', this.mueveRaton, true); removeEventListener('gamepadconnected', this.enchufado); this.el.remove(); document.documentElement.style.fontSize = document.documentElement.style.cursor = ''; }

  // ------------------------------------------------------------------ páginas
  private muestra(nombre: string) { this.el.dataset.pagina = nombre; }
  private entra(f: Phase, s: HudState, ahora: number) {
    const antes = this.fase; this.fase = f; this.llega = 0; this.el.dataset.fase = f; const c = this.carga; if (c) { this.carga = null; c.tic(); c.el.classList.add('fuera'); setTimeout(() => c.el.remove(), 900); }
    if (this.tira.abierta) this.tira.queda(); for (const p of this.paginas) p.el.remove(); this.paginas = [];
    if (c) yaSePuede(); if (f === 'menu') { const p = new Portada(this); p.tiempo(s.bestLap); this.empuja(p); } else if (f === 'pause') this.empuja(pausa(this, s)); else if (f === 'finish' && antes === 'replay') this.acaba(s);
    else { this.muestra(f === 'replay' ? 'repeticion' : 'marcador'); (document.activeElement as HTMLElement | null)?.blur?.(); if (antes !== 'pause') this.marcador.empieza(); if (f === 'finish') this.llega = ahora + LLEGADA; }
  }
  private acaba(s: HudState) { this.llega = 0; if (!s.result) return; this.sordo = performance.now() + 600; this.empuja(fin(this, s)); }      // una mano que sigue en el freno no debe empezar otra vuelta
  private empuja(p: Pagina) { const de = this.paginas.at(-1) as (Pagina & { recuerda?(): void }) | undefined; de?.recuerda?.(); de?.el.classList.add('debajo'); this.paginas.push(p); this.el.append(p.el); this.muestra(p.nombre); this.mando.empieza(); p.abre(); }
  cierra() { if (this.paginas.length < 2) return; const p = this.paginas.pop()!; p.el.remove(); const de = this.paginas.at(-1)!; de.el.classList.remove('debajo'); this.muestra(de.nombre); if (p instanceof PaginaWraps) this.vistete(this.s.wrap); de.abre(); }
  abre(que: 'wraps' | 'ajustes' | 'controles') { this.empuja(que === 'wraps' ? new PaginaWraps(this) : que === 'ajustes' ? ajustes(this) : controles(this)); }

  // ------------------------------------------------------------------ lo que piden las páginas
  pon(c: Partial<Settings>) {
    const antes = this.s, s = this.s = { ...antes, ...c }; saveSettings(s, antes); this.aplica(); this.on.settings({ ...s }); if (s.paint !== antes.paint) { this.on.pintura?.(s.paint); if (!s.wrap) viste(this.el, null, pintura(s.paint).color); } if (s.wheels !== antes.wheels) this.on.ruedas?.(s.wheels); if (s.paint !== antes.paint || s.wheels !== antes.wheels) this.posa = performance.now() + POSA; if (s.finish !== antes.finish) this.vistete(this.ultimo);
    for (const p of this.paginas) if (p.nombre !== 'ajustes') p.alDia?.();
  }
  sal(vueltas: number) { this.on.start(vueltas); } sigue() { this.on.resume(); } otraVez() { this.on.restart(); } repite() { this.on.replay(); } portada() { this.on.menu(); } pantalla() { this.on.fullscreen(); }
  private aplica() { this.marcador.unidades = this.s.units; this.el.classList.toggle('sin-marcador', !this.s.hud); }

  // ------------------------------------------------------------------ lo que lleva puesto el coche
  ajustes() { return this.s; } acabado(a: Settings['finish']) { this.pon({ finish: a }); }
  prueba(id: string) { if (id !== this.ultimo) this.vistete(id, 70); }
  elige(id: string) { if (id !== this.s.wrap) this.pon({ wrap: id }); if (id !== this.ultimo) this.vistete(id); }
  private ultimo = '\u0000';
  /** Una sola puerta para la galería, la tira y los cambios en el disco. espera = milisegundos por si se está pasando de largo. */
  private vistete(id: string, espera = 0) {
    const w = this.wraps.de(id), n = ++this.pedido; this.ultimo = id; clearTimeout(this.espera); viste(this.el, w && !w.aviso ? this.wraps.banda(w) : null, pintura(this.s.paint).color);
    const va = async () => { let im: ImageBitmap | null = null; if (w && !w.aviso) { try { im = await this.wraps.dibujo(w); } catch { return; } } if (n !== this.pedido || !this.lista) return; this.posa = 0; await this.on.wrap?.(im, this.s.finish); if (n === this.pedido) this.posa = performance.now() + POSA; }; if (espera) this.espera = window.setTimeout(va, espera); else void va();
  }
  /** La lista ha cambiado: PNG nuevos, cambiados o quitados. */
  private hayWraps(nuevos: Wrap[], cambiados: Wrap[]) {
    for (const p of this.paginas) p.alDia?.(); this.tira.alDia(); if (this.ultimo === '\u0000' || cambiados.some(w => w.id === this.ultimo) || (this.ultimo && !this.wraps.de(this.ultimo)) || nuevos.some(w => w.id === this.ultimo) || !this.primera) { this.primera = true; this.vistete(this.ultimo === '\u0000' ? this.s.wrap : this.ultimo); }
    const mal = [...nuevos, ...cambiados].filter(w => w.aviso), bien = nuevos.filter(w => !w.aviso); if (mal.length) this.avisa(`«${mal[0].nombre}» no vale para el coche. ${mal[0].aviso}`, 12000, true); else if (bien.length) { this.novedad = bien.at(-1)!.id; this.avisa(bien.length > 1 ? `Hay ${bien.length} wraps nuevos` : `Wrap nuevo: ${bien[0].nombre}`, 9000, false, 'T'); } else if (cambiados.some(w => w.id === this.ultimo)) this.avisa(`He vuelto a poner «${this.wraps.de(this.ultimo)?.nombre}» con los cambios`, 4000);
  }
  private primera = false;

  /** Un aviso arriba a la derecha. dura = milisegundos; 0 = hasta que se quite. */
  private avisa(texto: string, dura: number, mal = false, tecla = '') {
    const quita = () => { if (!e.isConnected) return; e.classList.add('fuera'); setTimeout(() => e.remove(), 250); }, e = h('div', 'aviso' + (mal || !dura ? ' ojo' : ''), mal || !dura ? obras() : null, h('p', '', junto(texto)), tecla ? h('span', 'pista', h('kbd', '', tecla), h('span', '', 'Verlo')) : null); e.addEventListener('click', () => { quita(); if (tecla) this.novedades(); }); while (this.avisos.childElementCount > 2) this.avisos.firstElementChild!.remove(); this.avisos.append(e); if (dura) setTimeout(quita, dura);
  }
  /** Al wrap recién llegado: en la calle, con la tira; en una página, en la galería. */
  private novedades() { const id = this.novedad; this.novedad = ''; if (!this.paginas.length) this.abreTira(id); else if (!(this.paginas.at(-1) instanceof PaginaWraps)) { this.elige(id); this.abre('wraps'); } }

  // ------------------------------------------------------------------ teclado, ratón y mando
  /** Las pistas enseñan teclas o botones, según lo último que se haya tocado. */
  private conMando(si: boolean) { const n = si ? 'mando' : 'teclas'; if (this.el.dataset.mano !== n) this.el.dataset.mano = n; }
  private enchufado = () => this.conMando(true);
  private abreTira(nuevo?: string) { if (this.rota || !this.lista || !['drive', 'countdown', 'finish', 'replay'].includes(this.fase)) return; this.el.classList.add('con-tira'); this.tira.abre(nuevo); }
  private mueveTira(d: number) { if (!this.tira.abierta) this.abreTira(); this.tira.mueve(d); }
  private tecla = (e: KeyboardEvent) => {
    const p = this.paginas.at(-1), mia = () => { e.preventDefault(); e.stopImmediatePropagation(); this.mias.add(e.code); }, busca = document.activeElement instanceof HTMLInputElement; if (!['ShiftLeft', 'ShiftRight', 'ControlLeft', 'AltLeft', 'MetaLeft'].includes(e.code)) this.conMando(false);
    if (e.ctrlKey || e.metaKey || e.altKey || this.rota || !this.lista) return;
    if (!p) {                                                                                           // conduciendo: solo lo de los wraps
      const t = this.tira; if (e.code === 'KeyT') { mia(); if (e.repeat) return; if (t.abierta) t.queda(); else { this.abreTira(this.novedad || undefined); this.novedad = ''; } }
      else if (e.code === 'KeyQ' || e.code === 'KeyE') { mia(); this.mueveTira(e.code === 'KeyE' ? 1 : -1); } else if (t.abierta && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Escape')) { mia(); if (!e.repeat) { if (e.code === 'Escape') t.deja(); else t.queda(); } } else if (e.repeat && this.mias.has(e.code)) mia(); return;
    }
    if (busca) { const q = TECLAS[e.code]; if (!q || e.code === 'Space' || q === 'izquierda' || q === 'derecha') { e.stopImmediatePropagation(); this.mias.add(e.code); return; } }
    const libre = !p.escribe, q = e.code === 'Tab' ? (e.shiftKey ? 'arriba' : 'abajo') : TECLAS[e.code] ?? (libre ? LETRAS[e.code] : undefined);
    if (!q) { if (p.escribe && e.key.length === 1) { mia(); p.escribe(e.key); } else if (libre && e.code === 'KeyF' && !e.repeat) { mia(); this.on.fullscreen(); } else if (libre && e.code === 'KeyT' && !e.repeat && p.nombre !== 'fin') { mia(); this.abre('wraps'); } return; }
    if (e.repeat && (!this.mias.has(e.code) || q === 'ok' || q === 'atras')) { e.preventDefault(); e.stopImmediatePropagation(); return; } mia(); if (performance.now() > this.sordo) this.da(p, q);      // lo que ya venía pulsado de conducir no cuenta
  };
  private da(p: Pagina, q: Paso) { if (!p.paso(q) && q === 'atras') { if (this.paginas.length > 1) this.cierra(); } }
  private suelta = (e: KeyboardEvent) => { if (this.mias.delete(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); } };
  private mueveRaton = () => { this.raton = performance.now(); };
  private leeMando(ahora: number) {
    const p = this.paginas.at(-1), q = this.mando.mira(ahora, !!p); if (this.mando.usado) { this.mando.usado = false; this.conMando(true); } if (p?.nombre === 'portada' || p?.nombre === 'wraps') { const g = this.mando.gira; if (g.x || g.y) this.on.girar?.(g.x, g.y); }
    if (!q) return; if (p) { if (ahora > this.sordo) this.da(p, q); return; } if (this.fase === 'replay') return;
    if (q === 'arriba') { if (this.tira.abierta) this.tira.queda(); else this.abreTira(); } else if (this.tira.abierta) { if (q === 'abajo') this.tira.deja(); else if (q === 'izquierda' || q === 'derecha') this.tira.mueve(q === 'derecha' ? 1 : -1); }
  }

  /** 1 rem = 100 píxeles de una pantalla de 1920 × 1080, en pasos de 1/24 para que rayas y números salgan nítidos. */
  private medida = () => { document.documentElement.style.fontSize = 100 * Math.max(12, Math.round(Math.min(innerWidth / 1920, innerHeight / 1080) * 24)) / 24 + 'px'; };
}

/** La galería como página. */
class PaginaWraps implements Pagina {
  readonly nombre = 'wraps'; private g: Galeria; readonly el: HTMLElement;
  constructor(private ui: UI) { this.g = new Galeria(ui, () => this.ui.cierra()); this.el = this.g.el; }
  abre() { this.g.abre(); } alDia() { this.g.alDia(); } escribe(t: string) { this.g.escribe(t); }
  paso(p: Paso) { if (p === 'menu') { this.ui.cierra(); return true; } return this.g.paso(p); }
}
