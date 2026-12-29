/** Pagina de prueba de la ciudad (src/ciudad): sin coche ni juego, una camara puesta a mano.
 *    /test/ciudad.html?x=2&y=30&z=1.3&az=0&el=0&fov=60     lugar en metros, rumbo (0 = norte, horario) y elevacion en grados
 *      s=100&d=0&z=1.3        lugar en el circuito, mirando hacia delante; az se suma
 *      n=24                   imagenes hasta window.__ready; seguido=1 no para nunca
 *      rueda=20               la camara avanza por el circuito a tantos m/s, para medir
 *      sin=agua,probes        piezas que no se cargan; crudo=1 sin acabado de cine; luz=1.0 cielo y farolas; bruma=1; mojado=0 milimetros
 *    window.__stats = milisegundos por pasada                                                                                  */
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
import { Rex } from '../src/ciudad/rex';
import { Track } from '../src/world/track';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, RAD = Math.PI / 180, sin = (q.get('sin') ?? '').split(',');
/** look=ev:2,contrast:1.8 cambia numeros del revelado */ const LOOK = { ...CIUDAD, ...Object.fromEntries((q.get('look') ?? '').split(',').filter(Boolean).map(x => [x.split(':')[0], Number(x.split(':')[1])])) };
declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any; __R?: any } }

async function main() {
  const canvas = document.getElementById('v') as HTMLCanvasElement, gpu = await initGpu(r => { window.__fail = r; }), ctx = canvas.getContext('webgpu')!; ctx.configure({ device: gpu.device, format: gpu.canvasFormat, alphaMode: 'opaque' });
  const d = gpu.device; d.pushErrorScope('validation'); const loader = new Loader('/assets/'), R = new Renderer(gpu), track = await Track.load('/assets/ciudad/'); await d.popErrorScope(); window.__R = R;
  // aqui no hay coche: asi la pagina sirve aunque su sombreador este a medio cambiar
  const nada = () => {}, K = R.car as any; R.parts.shift(); K.encodeShadow = K.encodeMask = K.prepare = nada; K.encode = (_e: any, _i: any, mundo: any) => mundo; d.addEventListener('uncapturederror', e => { const m = (e as GPUUncapturedErrorEvent).error.message; console.error(m); window.__fail ??= m; });
  R.film = q.has('crudo') ? null : await FilmPost.create(d, loader.base, gpu.canvasFormat); R.ambient = await loadAmbient(gpu, loader, R.textures); R.bindFrame(); if (!sin.includes('plantas')) await R.scatter.load(loader, R.textures);
  const C = new Ciudad(R); C.vuelta = track.length; C.agua = num('mojado', 0); await C.load(loader); R.parts.splice(1, 0, C); if (!sin.includes('aparcados')) { const A = new Aparcados(R); await A.load(loader); if (!R.parts.includes(A)) R.parts.splice(2, 0, A); } let Z: Rex | null = null; if (!sin.includes('azafata') && track.meta.podio) { Z = new Rex(R, track); await Z.load(loader); R.parts.push(Z); Object.assign(Z.opciones, { foco: num('foco', 1), torres: num('torres', 1), alrededor: num('alr', 1), depura: num('azdep', 0) }); } if (!sin.includes('probes')) new Probes(R);
  const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio); canvas.width = w; canvas.height = h; R.resize({ width: w, height: h, scale: num('escala', 1) });
  let s = num('s', NaN), n = 0, t = num('t', 10), last = performance.now(); const N = num('n', 24), v = num('rueda', 0), fov = num('fov', 60), ty = Math.tan(fov * RAD / 2) * 9 / 16, eye: Vec3 = [num('x', 2), num('y', 30), num('z', 1.3)], cam = mat4.create(), car = mat4.create(), ms: number[] = [];
  const draw = () => {
    const now = performance.now(), dt = v ? Math.min(.05, (now - last) / 1000) : 1 / 60; if (n > 5) ms.push(now - last); last = now; t += dt; if (Z) Z.acto = { que: q.get('acto') ?? 'espera', t }; let az = num('az', 0) * RAD; if (Number.isFinite(s)) { if (n) s += v * dt; const p = track.sample(s), e = num('d', 0); az += p.heading; eye[0] = p.x + Math.cos(p.heading) * e; eye[1] = p.y - Math.sin(p.heading) * e; }
    const el = num('el', 0) * RAD; mat4.lookAlong(cam, eye, [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)], [0, 0, 1]); car[12] = eye[0]; car[13] = eye[1] + (v ? 0 : -400 * num('lejos', 0)); car[14] = 0;
    const i: FrameInput = { time: t, mundo: t, dt, camera: cam, tanX: ty * w / h, tanY: ty, sun: 0, sunDir: [0, 1, 0], sunColor: [0, 0, 0], sky: num('luz', 1), fog: num('bruma', 1), rain: num('lluvia', 0), wind: [.6, .2, 0], car, speed: v, sd: [Number.isFinite(s) ? s : 0, 0], road: [0, 0, 1, 0], cockpit: false, shutter: 0, lodScale: 1, salida: [num('rojos', 3), num('verde', 0)], look: LOOK, cut: n === 0, state: null, events: [] };
    R.render(i, ctx.getCurrentTexture().createView()); n++;
    if (n === N) d.queue.onSubmittedWorkDone().then(() => { const o = [...ms].sort((a, b) => a - b); window.__stats = { gpu: { ...R.timer.ms }, triangulos: C.triangles, ms: o[o.length >> 1], p95: o[Math.floor(o.length * .95)], n: o.length, texturasMB: Math.round(R.textures.bytes / 1e6) }; window.__ready = true; });
    if (n < N || q.has('seguido')) requestAnimationFrame(draw);
  }; draw();
}
main().catch(e => { console.error(e); window.__fail = String(e?.stack ?? e); });
