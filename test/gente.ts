/** Pagina de prueba del publico (src/ciudad/gente.ts): la ciudad sin juego, una camara puesta a mano y el coche donde se diga.
 *    /test/gente.html?x=3&y=78&z=1.6&az=60&el=-4&fov=55     lugar en metros, rumbo (0 = norte, horario) y elevacion en grados
 *      coche=4,60,0          donde esta el coche que mira la gente y a cuantos m/s va (por defecto, lejos)
 *      t=10                  segundo del mundo;  n=24 imagenes hasta window.__ready;  quieto=1 el reloj no corre
 *      solo=1                sin ciudad: fondo liso para ver figuras;  sin=gente,aparcados
 *      fila=22,0.9,0         en vez del publico, tantas personas en fila a tantos metros, con paraguas (1) o sin el (0), en x = 8.4 desde y = 67
 *    window.__stats = milisegundos por pasada; window.__G = el publico; await __paso(t, [x, y, z, velocidad], imagenes) pone el mundo en ese segundo y lo deja quieto */
import { initGpu } from '../src/core/gpu';
import { Loader } from '../src/core/loader';
import { mat4, type Vec3 } from '../src/core/math';
import { loadAmbient } from '../src/render/ambient';
import { Probes } from '../src/render/probes';
import { FilmPost } from '../src/render/post/film';
import { CIUDAD } from '../src/render/post/looks';
import { Renderer, type FrameInput } from '../src/render/renderer';
import { Ciudad } from '../src/ciudad/ciudad';
import { Aparcados } from '../src/ciudad/aparcados';
import { Gente } from '../src/ciudad/gente';
import { Track } from '../src/world/track';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, RAD = Math.PI / 180, sin = (q.get('sin') ?? '').split(',');
declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any; __R?: any; __G?: any } }

async function main() {
  const canvas = document.getElementById('v') as HTMLCanvasElement, gpu = await initGpu(r => { window.__fail = r; }), ctx = canvas.getContext('webgpu')!; ctx.configure({ device: gpu.device, format: gpu.canvasFormat, alphaMode: 'opaque' });
  const d = gpu.device; d.pushErrorScope('validation'); const loader = new Loader('/assets/'), R = new Renderer(gpu), track = await Track.load('/assets/ciudad/'); await d.popErrorScope(); window.__R = R;
  const nada = () => {}, K = R.car as any; R.parts.shift(); K.encodeShadow = K.encodeMask = K.prepare = nada; K.encode = (_e: any, _i: any, mundo: any) => mundo; d.addEventListener('uncapturederror', e => { const m = (e as GPUUncapturedErrorEvent).error.message; console.error(m); window.__fail ??= m; });
  R.film = q.has('crudo') ? null : await FilmPost.create(d, loader.base, gpu.canvasFormat); R.ambient = await loadAmbient(gpu, loader, R.textures); R.bindFrame(); if (!sin.includes('plantas')) await R.scatter.load(loader, R.textures);
  let G: Gente | null = null; if (!sin.includes('gente')) { G = window.__G = new Gente(R); if (q.has('fila')) { const [k, e, p] = q.get('fila')!.split(',').map(Number); G.sitios = new Float32Array(Array.from({ length: k }, (_, j) => [8.4, 67 + j * e, .14, -Math.PI / 2, j / k, 0, p, 1]).flat()); } await G.load(loader); R.parts.unshift(G); }
  if (!q.has('solo')) { const C = new Ciudad(R); C.vuelta = track.length; await C.load(loader); R.parts.push(C); if (!sin.includes('aparcados')) { const A = new Aparcados(R); await A.load(loader); R.parts.push(A); } } if (!sin.includes('probes')) new Probes(R);
  const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio); canvas.width = w; canvas.height = h; R.resize({ width: w, height: h, scale: num('escala', 1) });
  const coche = (q.get('coche') ?? '9000,9000,0').split(',').map(Number); let n = 0, t = num('t', 10), last = performance.now(), fijo = false; const N = num('n', 24), fov = num('fov', 60), ty = Math.tan(fov * RAD / 2) * 9 / 16, eye: Vec3 = [num('x', 2), num('y', 30), num('z', 1.3)], cam = mat4.create(), car = mat4.create(), ms: number[] = [];
  const draw = () => {
    const now = performance.now(), dt = fijo || q.has('quieto') ? 0 : 1 / 60; if (n > 5) ms.push(now - last); last = now; t += dt; const az = num('az', 0) * RAD, el = num('el', 0) * RAD; mat4.lookAlong(cam, eye, [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)], [0, 0, 1]); car[12] = coche[0]; car[13] = coche[1]; car[14] = 0; const ru = (coche[3] ?? 0) * RAD; car[0] = Math.cos(ru); car[1] = -Math.sin(ru); car[4] = Math.sin(ru); car[5] = Math.cos(ru);
    const i: FrameInput = { time: t, mundo: t, dt, camera: cam, tanX: ty * w / h, tanY: ty, sun: 0, sunDir: [0, 1, 0], sunColor: [0, 0, 0], sky: num('luz', 1), fog: num('bruma', 1), rain: num('lluvia', 0), wind: [.6, .2, 0], car, speed: coche[2] ?? 0, sd: [0, 0], road: [0, 0, 1, 0], cockpit: false, shutter: 0, lodScale: 1, salida: [3, 0], look: CIUDAD, cut: n === 0, state: null, events: [], lamps: { head: num('faros', 0), aux: 0, tail: 0 } };
    R.render(i, ctx.getCurrentTexture().createView()); n++;
    if (n === N) d.queue.onSubmittedWorkDone().then(() => { const o = [...ms].sort((a, b) => a - b); window.__stats = { gpu: { ...R.timer.ms }, ms: o[o.length >> 1], triangulos: G?.triangulos, texturasMB: Math.round(R.textures.bytes / 1e6) }; window.__ready = true; });
    if (n < N || q.has('seguido')) requestAnimationFrame(draw);
  }; draw();
  (window as any).__paso = async (seg: number, c: number[], cuantas = 12, camara?: number[]) => { fijo = true; t = seg; if (camara) { eye[0] = camara[0]; eye[1] = camara[1]; eye[2] = camara[2]; q.set('az', String(camara[3])); q.set('el', String(camara[4] ?? 0)); } for (let k = 0; k < 4; k++) coche[k] = c[k] ?? 0; for (let k = 0; k < cuantas; k++) { n = Math.max(n, N + 1); draw(); await d.queue.onSubmittedWorkDone(); } };
}
main().catch(e => { console.error(e); window.__fail = String(e?.stack ?? e); });
