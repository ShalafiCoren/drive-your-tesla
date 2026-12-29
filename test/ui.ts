/** Página de prueba de la interfaz: cada pantalla con datos inventados. Los parámetros están en ui.html. */
import { UI } from '../src/ui/interfaz';
import type { Calle } from '../src/ui/mapa';
import { DEFAULT_SETTINGS, type HudState, type Phase, type Settings } from '../src/types';
import { loadPack } from '../src/core/pack';

Object.defineProperty(window, 'localStorage', { value: sessionStorage });                              // los ajustes y tiempos de verdad no se tocan
const q = new URLSearchParams(location.search), p = q.get('p') ?? 'portada', win = window as any, num = (k: string, v: number) => q.has(k) ? +q.get(k)! : v, fondos: Record<string, string> = { calle: '/test/ui_fondos/calle.jpg' };
const conduce = ['paseo', 'vueltas', 'salida', 'tira', 'reves', 'fuera', 'pausa', 'fin', 'repeticion'].includes(p), im = document.getElementById('fondo') as HTMLImageElement, f = q.get('fondo') ?? 'calle';
if (q.has('luz')) document.body.style.background = '#e8e4da'; else { im.src = fondos[f] ?? f; im.hidden = false; await im.decode().catch(() => { im.hidden = true; }); }

const hud: HudState = { phase: 'menu', countdown: 0, time: 0, penalties: 0, speed: 0, gear: 0, rpm: 0, progress: .0, toGo: 0, splits: [], best: null, note: null, wrongWay: false, offRoad: false, result: null, fps: 60, lap: 1, laps: 0, lapTime: 0, lastLap: null, bestLap: q.has('nuevo') ? null : 72.06, street: 'Avenida del Puerto', limit: 50, soc: .64, range: 338, power: 0, powerMax: 393, regenMax: 90, tc: 0, esc: 0, abs: 0 };
const anda = () => Object.assign(hud, { phase: 'drive' as Phase, speed: num('v', 47) / 3.6, gear: num('marcha', 1), progress: num('en', .31), street: q.get('calle') ?? 'Calle de la Seda', limit: num('limite', 30), power: num('kw', 38), tc: q.has('testigos') ? 1 : 0, esc: q.has('testigos') ? 1 : 0, abs: q.has('testigos') ? 1 : 0, soc: num('soc', .64), range: num('soc', .64) * 528 });
const conVueltas = () => Object.assign(anda(), { laps: 3, lap: 2, lapTime: 42.31, lastLap: 74.02, bestLap: 72.06, time: 116.33 });
const acaba = () => { const n = num('n', 3), T = Array.from({ length: n }, (_, i) => 76.4 - 2.9 * Math.sin(i * 1.9) - i * .25), m = Math.min(...T); Object.assign(hud, { phase: 'finish' as Phase, laps: n, lap: n, speed: 0, bestLap: q.has('record') ? m : 72.06, result: { time: T.reduce((a, b) => a + b, 0), splits: T, penalties: 0, best: q.has('record'), previousBest: 72.06, topSpeed: 39.7, driver: 'player' as const } }); };

const registro: unknown[] = win.registro = []; win.hud = hud; if (q.has('dentro')) win.hud.dentro = true; const di = (...a: unknown[]) => { registro.push(a); };
const ajustes: Settings = { ...DEFAULT_SETTINGS, wrap: q.get('wrap') ?? 'caracol-y-caballero', paint: q.get('pintura') ?? 'blanco', units: q.get('unidades') === 'mph' ? 'mph' : 'km/h', hud: q.get('hud') !== '0', finish: (q.get('acabado') as Settings['finish']) ?? 'brillo' };
if (q.has('modo')) localStorage.setItem('conduce.modo', q.get('modo')!);
const ui = new UI(document.body, ajustes, {
  start: n => { di('start', n); if (n) { conVueltas(); hud.phase = 'countdown'; hud.countdown = 8.9; /* con la azafata delante */ hud.lap = 1; hud.lastLap = null; hud.lapTime = 0; hud.speed = 0; } else { anda(); hud.laps = 0; } }, restart: () => { di('restart'); hud.phase = 'countdown'; hud.countdown = 5; }, resume: () => { di('resume'); hud.phase = 'drive'; }, menu: () => { di('menu'); hud.phase = 'menu'; }, replay: () => { di('replay'); hud.phase = 'replay'; },
  settings: s => di('settings', s), fullscreen: () => di('fullscreen'), wrap: (b, a) => di('wrap', b ? b.width : null, a), pintura: c => di('pintura', c), ruedas: r => di('ruedas', r), girar: (x, y) => di('girar', x, y), saltar: t => { di('saltar', t); peli.t = t; }, ritmo: r => { di('ritmo', r); ritmo = r; }, camara: () => di('camara'), acabar: () => { di('acabar'); acaba(); },
}, { test: !q.has('vigila'), raiz: q.has('mudo') ? '/no-hay/' : undefined });
const peli = { t: 58, desde: 4, hasta: 121, camara: 'trackside' as const }; let ritmo = num('ritmo', 1); Object.assign(win, { ui, hud });

try { const c = await loadPack<{ length: number; streets: Calle[] }>('/assets/ciudad/circuito.pack'), [x, y] = await Promise.all([c.get('x'), c.get('y')]) as Float32Array[]; ui.setTrack(x, y, c.meta.length, 0, c.meta.streets); } catch { ui.setTrack([0, 0, 180, 180, 540, 566, 540, 300, 0], [-90, 520, 520, 400, 400, 130, -150, -150, -90], 2600); }
if (p === 'carga') ui.loading(num('x', .42), q.get('paso') ?? 'La ciudad', q.get('detalle') ?? undefined);
else if (p === 'averia') ui.fatal('The game could not be started', "TypeError: Cannot read properties of undefined (reading 'createView')"); else if (p === 'sinwebgpu') ui.unsupported('This browser has no WebGPU.'); else if (p === 'tarjeta') ui.deviceLost('GPUDeviceLostInfo: unknown');
else {
  ui.ready(); if (p === 'paseo' || p === 'tira') anda(); else if (p === 'vueltas') conVueltas(); else if (p === 'salida') { conVueltas(); Object.assign(hud, { phase: 'countdown', countdown: num('n', 2.4), speed: 0, lap: 1, lastLap: null, lapTime: 0, power: 0, street: 'Avenida del Puerto', limit: 50, progress: .995 }); } else if (p === 'reves') { conVueltas(); hud.wrongWay = true; } else if (p === 'fuera') { conVueltas(); hud.offRoad = true; }
  else if (p === 'pausa') { if (q.get('modo') === 'paseo') anda(); else conVueltas(); hud.phase = 'pause'; } else if (p === 'fin') { conVueltas(); ui.update(hud); acaba(); } else if (p === 'repeticion') { conVueltas(); hud.phase = 'replay'; }
}
if (q.get('mano') === 'mando') dispatchEvent(new Event('gamepadconnected')); if (q.has('grafica')) ui.slowGpu(q.get('grafica') || 'Intel(R) Graphics');
const abre: Record<string, string> = { wraps: 'wraps', ajustes: 'ajustes', controles: 'controles' }; let antes = performance.now(), n = 0;
const imagen = () => {
  const ahora = performance.now(), dt = (ahora - antes) / 1000; antes = ahora; n++;
  if (q.has('vivo') || hud.phase === 'countdown' && !q.has('n')) { if (hud.phase === 'countdown') { hud.countdown = Math.max(0, hud.countdown - dt); if (!hud.countdown) { hud.phase = 'drive'; hud.lapTime = 0; } } else if (hud.phase === 'drive') { hud.lapTime += dt; hud.progress += dt / 72; hud.speed = 13 + 8 * Math.sin(ahora / 2300); hud.power = 160 * Math.sin(ahora / 1300); } }
  ui.update(hud, ritmo, q.get('barra') === '0' ? undefined : peli); if (n === 2 && p === 'fin') (ui as any).llega = 1; if (n === 2 && abre[p]) ui.abre(abre[p] as 'wraps'); if (n === 3 && p === 'tira') dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't' })); requestAnimationFrame(imagen);
};
imagen();
if (q.has('aviso')) setTimeout(() => { const w = { id: 'prueba', nombre: 'Mi dragón nuevo', grupo: 'Los que has puesto tú', cambiado: 1, ...(q.get('aviso') === 'mal' ? { aviso: 'Mide 2048 × 2048 y tiene que medir 1024 × 1024.' } : {}) }; ui.wraps.lista = [w, ...ui.wraps.lista]; ui.wraps.alCambiar([w], []); }, 700);
await document.fonts.ready; await new Promise(r => setTimeout(r, 900)); win.ui = ui; win.__ready = true;
