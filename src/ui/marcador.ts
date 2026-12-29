/** El marcador: lo que se ve mientras se conduce. Todo se escribe solo cuando cambia; el circuito, la potencia y la velocidad son lo único que se mueve a cada imagen. */
import { CUENTA, OTRA_VEZ } from '../game/reglas';
import type { HudState } from '../types';
import { Flag, Txt, h, markup } from './dom';
import { limite, pila, prohibido, Semaforo, TESTIGOS } from './dibujos';
import type { Mapa, Sitio } from './mapa';
import { pista } from './piezas';
import { dif, entre, kilometros, reloj, velocidad, type Unidades } from './textos';

/** La potencia se ve en los márgenes de la vista: los valores pequeños, de circular tranquilo, ocupan más de lo que les toca. */
const largo = (kw: number, max: number) => max > 0 ? entre(Math.abs(kw) / max, 0, 1) ** .6 : 0;
const NS = 'http://www.w3.org/2000/svg';

/** La salida empieza enseñando a la azafata y el coche, y acaba detrás del coche. Las tomas duran lo que diga game/partida.ts (start), pero siempre dejan estos segundos al final: hasta entonces, ni números ni luces. */
const TOMA = CUENTA - 2;

/** Las teclas de conducir se enseñan en las primeras salidas, y siempre que el coche lleve un rato parado sin que nadie pise. */
const APRENDE = 4, SE_VEN = 9000, PARADO = 4000;
const salidas = (n = 0) => { try { const v = (+(localStorage.getItem('conduce.salidas') ?? 0) || 0) + n; if (n) localStorage.setItem('conduce.salidas', String(v)); return v; } catch { return n; } };

export class Marcador {
  readonly el = h('div', 'marcador'); unidades: Unidades = 'km/h';
  private kmh = new Txt(); private uni = new Txt(); private marchas = ['R', 'N', 'D'].map(m => h('span', '', m)); private marcha = 9;
  private senal = limite(); private tope = 0; private pasado: Flag; private da = h('i', 'da'); private toma = h('i', 'toma'); private pot = 9;
  private bat = pila(); private carga = new Txt(); private km = new Txt(); private soc = -1; private baja: Flag;
  private luces = { tc: { f: null as unknown as Flag, t: 0 }, esc: { f: null as unknown as Flag, t: 0 }, abs: { f: null as unknown as Flag, t: 0 } };
  private vuelta = new Txt(); private tiempo = new Txt(); private ultima = new Txt(); private mejor = new Txt(); private resta = new Txt(); private restaEl = h('b', 'resta', this.resta.node); private tiempos: HTMLElement; private conTiempos: Flag; private hayUltima: Flag; private hayMejor: Flag; private toma1: Flag; private tomas = false; private dentro: Flag; private restaHasta = 0; private restaDe: number | null = null; private mejorAntes: number | null = null;
  private plano = h('div', 'plano'); private punto: SVGGElement | null = null; private hecho: SVGPathElement | null = null; private hechoLargo = 0; private mapa: Mapa | null = null; private escala = 1; private sitio: Sitio = { x: 0, y: 0, a: 0 };
  private placa = h('div', 'placa'); private calle = ''; private placaHasta = 0; private conPlaca: Flag; private semaforo = new Semaforo(); private conSemaforo: Flag; private verdeHasta = 0;
  private alReves: Flag; private fuera: Flag; private fueraDesde = 0; private conGuia: Flag; private guiaHasta = 0; private quieto = 0;

  constructor() {
    const testigos = h('div', 'testigos'), potencia = h('div', 'potencia', this.toma, this.da, h('i', 'cero'));
    for (const k of ['tc', 'esc', 'abs'] as const) { const s = TESTIGOS[k](); testigos.append(s); this.luces[k].f = new Flag(s, 'si'); }
    const cuadro = h('div', 'cuadro', h('div', 'lado', testigos, this.senal.el), h('div', 'rapidez', this.kmh.node), h('div', 'lado', h('div', 'unidad', this.uni.node), h('div', 'marchas', ...this.marchas)));
    const ultima = h('p', 'otra', h('span', '', 'Última'), h('b', '', this.ultima.node), this.restaEl), mejor = h('p', 'otra', h('span', '', 'Mejor'), h('b', '', this.mejor.node)); this.hayUltima = new Flag(ultima, 'si'); this.hayMejor = new Flag(mejor, 'si'); this.toma1 = new Flag(this.el, 'toma'); this.dentro = new Flag(this.el, 'dentro');
    this.tiempos = h('div', 'tiempos', h('p', 'vuelta', this.vuelta.node), h('p', 'ahora', this.tiempo.node), ultima, mejor);
    const bateria = h('div', 'bateria', this.bat.el, h('b', '', this.carga.node), h('span', '', this.km.node)), reves = h('div', 'reves', prohibido(), h('p', '', 'Vas al revés')), aviso = h('p', 'fuera', 'Pulsa ', h('kbd', '', 'R'), h('i', 'boton r', 'Y'), ' para volver a la calle');
    const guia = h('div', 'guia', pista('W', 'Acelera', 'RT'), pista('C', 'Otra cámara', 'X'), pista('S', 'Frena', 'LT'), pista('Q E', 'Otro wrap', '← →'), pista('A D', 'Gira', 'Palanca_izquierda'), pista('Esc', 'Pausa', 'Menú')); this.conGuia = new Flag(guia, 'si');
    this.el.append(guia, this.tiempos, this.plano, h('div', 'arriba', this.semaforo.el, this.placa), reves, aviso, cuadro, bateria, potencia);
    this.pasado = new Flag(cuadro, 'pasado'); this.conTiempos = new Flag(this.el, 'con-tiempos'); this.conPlaca = new Flag(this.placa, 'si'); this.conSemaforo = new Flag(this.semaforo.el, 'si'); this.baja = new Flag(bateria, 'baja'); this.alReves = new Flag(reves, 'si'); this.fuera = new Flag(aviso, 'si');
  }

  /** El circuito, cuando se conoce. */
  ponMapa(m: Mapa) {
    this.mapa = m; const W = 190, H = 190, k = this.escala = m.cabe(W, H), w = m.w * k, a = m.h * k, d = m.trazo(k), s = m.en(m.salida / m.largo, this.sitio), n = [Math.cos(s.a + Math.PI / 2) * 9, Math.sin(s.a + Math.PI / 2) * 9];
    const svg = markup(`<svg viewBox="${-14} ${-14} ${(w + 28).toFixed(1)} ${(a + 28).toFixed(1)}" style="width:${((w + 28) / 100).toFixed(3)}rem;height:${((a + 28) / 100).toFixed(3)}rem"><path class="borde" d="${d}"/><path class="via" d="${d}"/><path class="hecho" d="${d}"/><path class="meta" d="M${(s.x * k - n[0]).toFixed(1)} ${(s.y * k - n[1]).toFixed(1)}L${(s.x * k + n[0]).toFixed(1)} ${(s.y * k + n[1]).toFixed(1)}"/></svg>`);
    this.hecho = svg.querySelector('.hecho')!; const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'yo'); g.innerHTML = '<circle r="8.500"/>'; svg.append(g); this.punto = g; this.plano.replaceChildren(svg); this.hechoLargo = 0;
    requestAnimationFrame(() => { try { this.hechoLargo = this.hecho!.getTotalLength(); this.hecho!.style.strokeDasharray = `0 ${this.hechoLargo}`; } catch { /* aún no se ve */ } });
  }

  /** Al volver de una página: que el nombre de la calle se vuelva a leer. */
  empieza() { this.calle = ''; this.restaHasta = 0; this.restaDe = null; this.fueraDesde = this.quieto = 0; this.guiaHasta = salidas(1) > APRENDE ? 0 : Infinity; }

  pinta(s: HudState, ahora = performance.now()) {
    const cuenta = s.phase === 'countdown'; this.tomas = cuenta && s.countdown > TOMA && (this.tomas || s.countdown > OTRA_VEZ); this.toma1.set(this.tomas);      // al repetir la salida no hay tomas: el marcador no se va
    this.dentro.set(!!(s as HudState & { dentro?: boolean }).dentro);      // con la cámara de dentro, la pantalla del coche ya dice la velocidad, el límite, la marcha y la batería: aquí no se repite
    const u = this.unidades, conduce = s.phase === 'drive' || s.phase === 'replay';
    // la velocidad y la marcha
    this.kmh.set(String(velocidad(s.speed, u))); this.uni.set(u); const m = s.gear < 0 ? 0 : s.gear > 0 ? 2 : 1; if (m !== this.marcha) { this.marcha = m; this.marchas.forEach((e, i) => e.classList.toggle('es', i === m)); }
    // el límite de la calle, en km/h o en mph como la velocidad
    const tope = Math.round(s.limit * (u === 'mph' ? .621371 : 1)); if (tope !== this.tope) { this.tope = tope; this.senal.numero.textContent = String(tope); this.senal.el.classList.toggle('no', !tope); this.senal.el.classList.toggle('tres', tope > 99); }
    const v = Math.abs(s.speed) * 3.6; this.pasado.set(s.limit > 0 && v > s.limit + (this.pasado.on ? 1 : 3));
    // potencia a la derecha, lo que se recupera a la izquierda
    const p = s.power >= 0 ? largo(s.power, s.powerMax) : -largo(s.power, s.regenMax); if (Math.abs(p - this.pot) > .0008) { this.pot = p; this.da.style.transform = `scaleX(${Math.max(0, p).toFixed(4)})`; this.toma.style.transform = `scaleX(${Math.max(0, -p).toFixed(4)})`; }
    // batería
    const c = Math.round(s.soc * 100); if (c !== this.soc) { this.soc = c; this.carga.set(c + ' %'); this.bat.carga.setAttribute('width', (31 * entre(s.soc, .03, 1)).toFixed(1)); this.baja.set(c <= 15); } this.km.set(kilometros(s.range, u));
    // testigos: se quedan un momento para que dé tiempo a verlos
    for (const k of ['tc', 'esc', 'abs'] as const) { const l = this.luces[k]; if (s[k] > .06) l.t = ahora + 420; l.f.set(ahora < l.t); }
    // tiempos
    this.conTiempos.set(s.laps > 0); if (s.laps > 0) {
      this.vuelta.set(s.laps > 1 ? `Vuelta ${Math.min(s.lap, s.laps)} de ${s.laps}` : 'Una vuelta'); const meta = s.phase === 'finish' && s.lastLap != null; this.tiempo.set(meta ? reloj(s.lastLap) : reloj(s.lapTime, 1)); /* en la meta el reloj se queda con la vuelta que acaba de hacer */ this.ultima.set(reloj(s.lastLap)); this.mejor.set(reloj(s.bestLap)); this.hayUltima.set(s.lastLap != null && !meta); this.hayMejor.set(s.bestLap != null);
      if (s.lastLap !== this.restaDe) { this.restaDe = s.lastLap; if (s.lastLap != null && this.mejorAntes != null) { const d = s.lastLap - this.mejorAntes; this.resta.set(dif(d)); this.restaEl.classList.toggle('gana', d < 0); this.restaHasta = ahora + 6000; } }
      if (ahora > this.restaHasta) this.resta.set(''); this.mejorAntes = s.bestLap;
    }
    // el circuito
    if (this.punto && this.mapa) { const q = this.mapa.en(s.progress, this.sitio), k = this.escala; this.punto.setAttribute('transform', `translate(${(q.x * k).toFixed(1)} ${(q.y * k).toFixed(1)})`); if (this.hechoLargo && s.laps > 0) { const L = this.hechoLargo, a = this.mapa.salida / this.mapa.largo; let f = s.progress - a; f -= Math.floor(f); if (s.phase === 'countdown' || (f > .9 && s.lapTime < 8)) f = 0; /* aún no ha pasado por la línea */ this.hecho!.style.strokeDasharray = `${(L * f).toFixed(0)} ${L.toFixed(0)}`; this.hecho!.style.strokeDashoffset = String(-L * a); } }
    // la placa de la calle, al entrar en ella; en la salida, cuando se apagan las luces
    if (conduce && s.street && s.street !== this.calle && ahora > this.verdeHasta) { this.calle = s.street; this.placa.textContent = s.street; this.placaHasta = ahora + 3600; } this.conPlaca.set(conduce && ahora < this.placaHasta);
    // las luces de la salida: una roja por segundo en los últimos cinco; verdes, un momento más después de salir
    if (cuenta) this.verdeHasta = s.countdown < 5 && !this.tomas ? ahora + 1300 : 0; else if (s.phase !== 'drive') this.verdeHasta = 0;
    this.semaforo.pon(cuenta ? entre(Math.ceil(5.001 - s.countdown), 0, 5) : 0, !cuenta); this.conSemaforo.set(ahora < this.verdeHasta);
    // las teclas: hasta unos segundos después de salir, o mientras el coche siga parado
    if (this.guiaHasta === Infinity && s.phase === 'drive') this.guiaHasta = ahora + SE_VEN; this.quieto = s.phase === 'drive' && v < 1 ? this.quieto || ahora : 0; if (this.quieto && ahora - this.quieto > PARADO) this.guiaHasta = ahora + 1500; this.conGuia.set((cuenta && !this.tomas || s.phase === 'drive') && ahora < this.guiaHasta);
    // al revés, o fuera de la calle un buen rato
    this.alReves.set(s.phase === 'drive' && s.wrongWay); this.fueraDesde = s.phase === 'drive' && s.offRoad && !s.wrongWay ? this.fueraDesde || ahora : 0; this.fuera.set(!!this.fueraDesde && ahora - this.fueraDesde > 2500);
  }
}
