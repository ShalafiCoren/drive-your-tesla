/** Página de escucha, ver audio.html. */
import '../src/ui/fuentes.css';
import { addSynth, loadClips } from '../src/audio/index.ts';
import { type Barrio, Calle, type Hora } from '../src/audio/calle.ts';
import { BEEPS, C, EV, MADE } from '../src/audio/controls.ts';
import { SR } from '../src/audio/dsp.ts';
import type { CarState } from '../src/types.ts';
import { CAMARAS, FALSO, fila, type Falso } from './audio_fila.ts';

type Suceso = [number, number, number, number, number];
interface Sonido { n: string; cuando: string; seg: number; at: (t: number) => Partial<Falso>; golpes?: Suceso[]; señales?: [number, number][]; /** quién hay en la calle, por dónde va el coche (metros) y en qué segundo se pone en verde */ calle?: { barrio?: Barrio; coches?: boolean; y: (t: number) => number; verde?: number } }
/** Recta a trozos: puntos [segundo, valor]. */
const va = (t: number, p: [number, number][]) => { let i = 0; while (i < p.length - 2 && t > p[i + 1][0]) i++; const [a, x] = p[i], [b, y] = p[i + 1], u = Math.min(1, Math.max(0, (t - a) / (b - a))); return x + (y - x) * u; };
const tres = (what: number): Suceso[] => [[.6, EV.hit, .3, -.6, what], [3.2, EV.hit, .8, .6, what], [5.8, EV.hit, 1.8, 0, what]];
const sale: [number, number][] = [[0, 0], [1, 0], [2, 34], [3, 67], [4.2, 100], [6, 135], [8, 160]], frena: [number, number][] = [[0, 100], [1, 100], [4, 55], [7, 12], [8.5, 0]];
/** Una calle recta inventada para oír a la gente: 70 personas tras la valla de la derecha, del metro 60 al 105; una terraza a la derecha, del 0 al 9; y los coches de la avenida. */
const PUBLICO = Float32Array.from({ length: 560 }, (_, i) => [8.6 + .8 * ((i >> 3) % 3), 60 + .65 * (i >> 3), .14][i & 7] ?? 0), SILLAS = Float32Array.from({ length: 160 }, (_, i) => [8.8 + .9 * ((i >> 2) % 4), .95 * (i >> 4), .14, 1.57 * ((i >> 2) & 3)][i & 3]), RECTA = { length: 4000, project: (x: number, y: number) => ({ s: y + 1000, d: x }), meta: { podio: { x: -7.4, y: 66, z: .3 } } };

const SONIDOS: Sonido[] = [
  { n: 'Parado con la D puesta', cuando: 'El aviso a peatones, desde la calle', seg: 7, at: () => ({ v: 0, par: 0 }) },
  { n: 'Salir despacio', cuando: 'El aviso sube de tono y se calla a unos 33 km/h', seg: 10, at: t => ({ v: va(t, [[0, 0], [1, 0], [8, 42], [10, 45]]), par: t < 1 ? 0 : .25 }) },
  { n: 'Marcha atrás', cuando: 'Desde la calle', seg: 7, at: t => ({ v: va(t, [[0, 0], [1, 0], [5, 9], [7, 9]]), par: t < 1 ? 0 : -.15, marcha: -1 }) },
  { n: 'A fondo, desde fuera', cuando: 'De 0 a 160 con todo el par', seg: 8, at: t => ({ v: va(t, sale), par: t < 1 ? 0 : 1 }) },
  { n: 'A fondo, desde dentro', cuando: 'Lo mismo, sentado al volante', seg: 8, at: t => ({ v: va(t, sale), par: t < 1 ? 0 : 1, cam: 'cockpit' }) },
  { n: 'Soltar el pedal, desde fuera', cuando: 'De 100 a 0 solo con la regeneración', seg: 9, at: t => ({ v: va(t, frena), par: t < 1 ? .12 : -.7 }) },
  { n: 'Soltar el pedal, desde dentro', cuando: 'Lo mismo, sentado al volante', seg: 9, at: t => ({ v: va(t, frena), par: t < 1 ? .12 : -.7, cam: 'cockpit' }) },
  { n: 'A 50 por la calle mojada', cuando: 'Ruedas sobre asfalto húmedo, desde fuera', seg: 6, at: () => ({ v: 50 }) },
  { n: 'A 120, desde dentro', cuando: 'Ruedas y viento', seg: 6, at: () => ({ v: 120, par: .25, cam: 'cockpit' }) },
  { n: 'Derrape en mojado', cuando: 'La goma rasga sin chillar', seg: 5, at: t => ({ v: 45, par: 0, limite: t > 1 && t < 4 ? 1 : 0, desliza: t > 1 && t < 4 ? 6 : 0 }) },
  { n: 'Derrape en seco', cuando: 'Aquí sí chilla', seg: 5, at: t => ({ v: 45, par: 0, agua: 0, limite: t > 1 && t < 4 ? 1 : 0, desliza: t > 1 && t < 4 ? 6 : 0 }) },
  { n: 'Un charco', cuando: 'Desde dentro, a 70', seg: 4, at: t => ({ v: 70, cam: 'cockpit', agua: t > 1.5 && t < 2.1 ? 7 : .35 }) },
  { n: 'El piano', cuando: 'Los dientes rojos y blancos, desde dentro', seg: 5, at: t => ({ v: 80, cam: 'cockpit', piso: t > 1 && t < 3.6 ? 'piano' : '' }) },
  { n: 'La acera', cuando: 'Baldosas, desde dentro', seg: 5, at: t => ({ v: 40, cam: 'cockpit', piso: t > 1 && t < 4 ? 'acera' : '' }), golpes: [[1, EV.edge, 1, 1, 1], [1.2, EV.edge, 1, 1, 3], [4, EV.edge, .6, 1, 1], [4.2, EV.edge, .6, 1, 3]] },
  { n: 'Contra un muro', cuando: 'Flojo, medio y fuerte', seg: 9, at: () => ({ v: 30, par: 0 }), golpes: tres(MADE.wall) },
  { n: 'Contra la valla de plástico', cuando: 'Flojo, medio y fuerte', seg: 9, at: () => ({ v: 30, par: 0 }), golpes: tres(MADE.barrier) },
  { n: 'Contra un coche aparcado', cuando: 'Flojo, medio y fuerte', seg: 9, at: () => ({ v: 30, par: 0 }), golpes: tres(MADE.car) },
  { n: 'Contra una farola', cuando: 'Flojo, medio y fuerte', seg: 9, at: () => ({ v: 30, par: 0 }), golpes: tres(MADE.lamp) },
  { n: 'Rozar un muro', cuando: 'Dos segundos y medio, desde fuera', seg: 5, at: () => ({ v: 45, par: 0 }), golpes: Array.from({ length: 30 }, (_, i): Suceso => [1 + i * .085, EV.scrape, .8, 1, MADE.wall]) },
  { n: 'El Paseo Marítimo', cuando: 'El mar y la ciudad de noche, con el coche aparcado', seg: 20, at: () => ({ v: 0, par: 0, marcha: 0, mar: 1 }) },
  { n: 'Los semáforos de la salida', cuando: 'Cinco rojos y se apagan', seg: 8, at: () => ({ v: 0, par: 0 }), señales: [[1, BEEPS.count], [2, BEEPS.count], [3, BEEPS.count], [4, BEEPS.count], [5, BEEPS.count], [6.2, BEEPS.go]] },
  { n: 'Sector, vuelta, récord y meta', cuando: 'Uno cada dos segundos y medio', seg: 11, at: () => ({ v: 90 }), señales: [[1, BEEPS.split], [3.5, BEEPS.lap], [6, BEEPS.best], [8.5, BEEPS.finish]] },
  { n: 'El público, esperando', cuando: 'Parado delante de las vallas: conversación, algún grito y algún silbido', seg: 12, at: () => ({ v: 0, par: 0, marcha: 0 }), calle: { barrio: { publico: PUBLICO }, y: () => 82 } },
  { n: 'El público, al pasar', cuando: 'A 100, desde detrás del coche', seg: 7, at: () => ({ v: 100 }), calle: { barrio: { publico: PUBLICO }, y: t => 82 + 27.8 * (t - 3.5) } },
  { n: 'La bandera baja', cuando: 'A los dos segundos: el chasquido de la tela y el público anima', seg: 9, at: t => ({ v: va(t, [[0, 0], [2, 0], [6, 110], [9, 150]]), par: t < 2 ? 0 : 1 }), calle: { barrio: { publico: PUBLICO }, y: t => 60 + (t < 2 ? 0 : 3.8 * (t - 2) ** 2), verde: 2 } },
  { n: 'Los coches de la otra calzada', cuando: 'Con el nuestro aparcado: pasan sobre el agua', seg: 16, at: () => ({ v: 0, par: 0, marcha: 0 }), calle: { coches: true, y: () => 250 } },
  { n: 'Una terraza', cuando: 'Despacio, a 12: conversación y algún cubierto', seg: 11, at: () => ({ v: 12 }), calle: { barrio: { sillas: SILLAS }, y: t => -14 + 3.33 * t } },
];
const MARCAS = ['Bien', 'Más fuerte', 'Más flojo', 'No se parece'];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, nuevo = <T extends HTMLElement = HTMLElement>(tag: string, o: object = {}, ...dentro: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), o); e.append(...dentro); return e as T; };
let ctx: AudioContext | null = null, nodo: AudioWorkletNode | null = null, oido: AnalyserNode | null = null, listo: Promise<void> | null = null, cual = -1, desde = 0, reloj = 0, salto = 0, hecho = 0, pitado = 0, antes = 0; const x = new Float32Array(C.size), mano: Falso = { ...FALSO }, coche = { x: 0, y: 0, z: 0, vx: 0, vy: 0, s: 0 } as CarState, hora: Hora = { mundo: 0, verde: null, meta: false }; let calle: Calle | null = null, nueva = true;

/** El sonido se enciende con el primer botón: antes no hay nada. */
const enciende = () => listo ??= (async () => { ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); ctx.resume(); const { node, ready } = await addSynth(ctx); nodo = node; await ready; node.port.postMessage({ clips: await loadClips(new Uint8Array(await (await fetch('/assets/audio/crash.pack')).arrayBuffer())) }); oido = ctx.createAnalyser(); oido.fftSize = 4096; oido.smoothingTimeConstant = 0; oido.minDecibels = -105; oido.maxDecibels = -35; node.connect(oido); node.connect(ctx.destination); })();
/** −1 = nada, −2 = a mano. */
async function toca(n: number) { $('ahora').textContent = listo ? '' : 'Preparando el sonido'; await enciende(); cual = n; const c = SONIDOS[n]?.calle; calle = c ? new Calle(c.barrio ?? {}, RECTA as never) : null; nueva = true; desde = performance.now(); hecho = pitado = 0; salto = salto + 1 & 1023; nodo!.port.postMessage({ pause: n === -1 }); filas.forEach((f, i) => { f.classList.toggle('suena', i === n); f.querySelector('button')!.textContent = i === n ? 'Parar' : 'Tocar'; }); $('ahora').textContent = n >= 0 ? SONIDOS[n].n : n === -2 ? 'A mano' : ''; }
const calla = () => toca(-1); Object.assign(window, { toca, calla, SONIDOS, estado: () => { const b = new Float32Array(4096); oido?.getFloatTimeDomainData(b); return { cual, pico: Math.max(...b.map(Math.abs)), rms: Math.sqrt(b.reduce((s, q) => s + q * q, 0) / b.length) }; } });

const guardadas: Record<string, string> = (() => { try { return JSON.parse(localStorage.getItem('escucha-coche') ?? '{}'); } catch { return {}; } })(), cuenta = () => { const n = SONIDOS.filter(s => guardadas[s.n]).length; $('cuenta').textContent = `${n} de ${SONIDOS.length} marcados`; };
const filas = SONIDOS.map((s, i) => nuevo('li', {}, nuevo('button', { textContent: 'Tocar', onclick: () => toca(cual === i ? -1 : i) }), nuevo('div', {}, nuevo('b', { textContent: s.n }), nuevo('small', { textContent: s.cuando })),
  nuevo('fieldset', { ariaLabel: s.n }, ...MARCAS.map(m => nuevo('label', {}, nuevo('input', { type: 'radio', name: 'm' + i, value: m, ariaLabel: `${s.n}: ${m}`, checked: guardadas[s.n] === m, onchange: () => { guardadas[s.n] = m; try { localStorage.setItem('escucha-coche', JSON.stringify(guardadas)); } catch { /* sin sitio donde guardar */ } cuenta(); } }), nuevo('span', { textContent: m }))))));
$('lista').append(...filas); cuenta();

const barra = (n: string, min: number, max: number, step: number, value: number, pon: (v: number) => void, unidad: string) => { const o = nuevo('output'), i = nuevo<HTMLInputElement>('input', { type: 'range' }), dice = () => { o.textContent = `${Number(i.value).toLocaleString('es')} ${unidad}`; }; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(value); i.oninput = () => { pon(Number(i.value)); dice(); if (cual !== -2) toca(-2); }; dice(); return nuevo('label', {}, n, i, o); };
const camara: HTMLSelectElement = nuevo<HTMLSelectElement>('select', { onchange: () => { mano.cam = camara.value; toca(-2); } }, ...[['chase', 'Detrás del coche'], ['ras', 'A ras de suelo'], ['bonnet', 'En el capó'], ['acera', 'En la acera'], ['cockpit', 'Dentro']].map(([value, textContent]) => nuevo('option', { value, textContent })));
$('mano').append(barra('Velocidad', 0, 230, 1, 50, v => { mano.v = v; }, 'km/h'), barra('Par', -100, 100, 1, 12, v => { mano.par = v / 100; }, '%'), barra('Agua', 0, 8, .05, .35, v => { mano.agua = v; }, 'mm'), barra('Derrape', 0, 10, .5, 0, v => { mano.desliza = v; mano.limite = Math.min(1, v / 2); }, 'm/s'), nuevo('label', {}, 'Cámara', camara), nuevo('button', { textContent: 'Parar', onclick: calla }));

const marcas = () => JSON.stringify(Object.fromEntries(SONIDOS.map(s => [s.n, guardadas[s.n] ?? 'sin marcar'])), null, 1);
$('copia').onclick = async () => { await navigator.clipboard.writeText(marcas()); $('cuenta').textContent = 'Copiado'; }; $('baja').onclick = () => { const a = nuevo<HTMLAnchorElement>('a', { href: URL.createObjectURL(new Blob([marcas()], { type: 'application/json' })), download: 'escucha-del-coche.json' }); a.click(); URL.revokeObjectURL(a.href); };

/** La cinta: sesenta veces por segundo, una raya de dos píxeles; de abajo arriba, de 40 Hz a 12 kHz. */
const lienzo = $<HTMLCanvasElement>('cinta'), g = lienzo.getContext('2d')!, raya = g.createImageData(2, lienzo.height), bins = new Uint8Array(2048);
let pintado = 0;
function pinta(ms: number) { if (!oido || ms - pintado < 15) return; pintado = ms; oido.getByteFrequencyData(bins); const h = lienzo.height; g.drawImage(lienzo, -2, 0); for (let y = 0; y < h; y++) { const f = 40 * 300 ** (1 - y / (h - 1)), q = (bins[Math.min(2047, Math.round(f * 4096 / SR))] / 255) ** 1.5, a = [11 + 244 * q, 12 + 200 * q * q, 15 + 60 * q ** 4]; for (let k = 0; k < 2; k++) raya.data.set([...a, 255], (y * 2 + k) * 4); } g.putImageData(raya, lienzo.width - 2, 0); }

function imagen(ms: number) {
  requestAnimationFrame(imagen); const dt = Math.min(.1, (ms - antes) / 1000); antes = ms; if (!nodo || cual === -1) return; reloj += dt; let t = (performance.now() - desde) / 1000, q: Falso = mano; const ev: number[] = [];
  if (cual >= 0) { const s = SONIDOS[cual]; if (t > s.seg) { calla(); return; } q = { ...FALSO, ...s.at(t) }; for (const p = s.golpes ?? []; hecho < p.length && p[hecho][0] <= t; hecho++) ev.push(...p[hecho].slice(1)); for (const p = s.señales ?? []; pitado < p.length && p[pitado][0] <= t; pitado++) nodo.port.postMessage({ beep: p[pitado][1] }); }
  fila(x, q, salto, salto); const c = SONIDOS[cual]?.calle; if (c && calle) { const o = CAMARAS[q.cam], y = c.y(t); Object.assign(coche, { y, vy: q.v / 3.6, s: y + 1000 }); hora.mundo = 44 + t; hora.verde = c.verde === undefined ? null : t - c.verde; calle.mira(o[0], y + o[1], o[2], 1, 0, coche, hora, Math.max(dt, .004), nueva, nueva, false, ev); nueva = false; x.set(calle.out, C.gente); if (!c.coches) x.fill(0, C.coches, C.size); }
  nodo.port.postMessage({ row: x.slice(), events: ev.length ? Float32Array.from(ev) : null, time: reloj }); pinta(ms);
}
requestAnimationFrame(imagen); Object.assign(window, { __ready: true });
