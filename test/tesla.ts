/** El Tesla en una calle de noche inventada, con el renderizador, las sondas, el sombreador y el revelado del juego.
 *    /test/tesla.html?az=35&el=8&dist=6.5&fov=32     cámara alrededor del coche: rumbo en grados (0 = de frente, 90 = lado derecho, 180 = detrás), altura en grados, metros
 *      foco=0,0,.62          a qué punto mira (metros, espacio del coche)
 *      wrap=NOMBRE           dibujo de public/assets/tesla/prueba/NOMBRE.png (o una ruta con /); acabado=brillo|satinado|mate|perla
 *      color=blanco|negro|gris|azul|rojo|plata|rrggbb      ruedas=18|19|20      matricula=0 las quita
 *      luces=0               apagado; luces=cruce,largas,freno,izq,der (sin poner nada: cruce)
 *      giro=20               ruedas de delante, grados; vel=80 km/h: el coche avanza, las ruedas giran con su barrido
 *      n=40                  imágenes hasta window.__ready; seguido=1 no para nunca; crudo=1 sin acabado de cine; nivel=0|1|2 fuerza el nivel de detalle
 *      parche=[["a","b"]]    cambia a por b en los sombreadores, para probar sin tocar ficheros
 *      candidatos=1          espera a window.__candidatos = { 'car.wgsl': texto } y los usa en lugar de los del disco
 *      cubo=256              resolución de cada cara del cubo de reflejos (0 = la del juego)
 *      sincoche=1            la calle sola, para medir lo que cuesta el coche
 *      luz=1                 fuerza de la calle; seco=1 sin agua; x=0 el coche a un lado de la calle
 *    window.__T = { R, car, poner(q) } para cambiar cosas en vivo; window.__stats = milisegundos por pasada */
import { initGpu, shader } from '../src/core/gpu';
import { Loader } from '../src/core/loader';
import { mat4, type Vec3 } from '../src/core/math';
import type { Ambient } from '../src/render/ambient';
import { depthState } from '../src/render/layouts';
import type { WorldPart, WorldView } from '../src/render/parts';
import { FilmPost } from '../src/render/post/film';
import { CIUDAD } from '../src/render/post/looks';
import { Probes } from '../src/render/probes';
import { Outside } from '../src/render/outside';
import { Renderer, type FrameInput } from '../src/render/renderer';
import { SHARED_GROUND } from '../src/render/shared';
import { comprueba } from '../src/tesla/medidas';
import luzCode from '../src/render/wgsl/outside_light.wgsl?raw';
import calle from './tesla_calle.wgsl?raw';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, RAD = Math.PI / 180;
const LOOK = { ...CIUDAD, ...Object.fromEntries((q.get('look') ?? '').split(',').filter(Boolean).map(x => [x.split(':')[0], Number(x.split(':')[1])])) };
/** Los sombreadores tal como están en disco, para poner en su lugar los de `candidatos` (herramientas/candidato.py). */
const CODIGO = import.meta.glob(['../src/render/wgsl/*.wgsl', '../src/tesla/wgsl/*.wgsl'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any; __T?: any } }

/** La calle: una sola pasada de pantalla completa que calcula suelo, fachadas y farolas y escribe su profundidad. Sale en la imagen, en el espejo del suelo y en el cubo. */
class Calle implements WorldPart {
  readonly name = 'calle'; private m: GPUShaderModule; private pipes = new Map<string, GPURenderPipeline>();
  constructor(private R: Renderer) { this.m = shader(R.gpu.device, SHARED_GROUND + '\n' + calle, 'calle'); }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    if (!v.format) return; let k = this.pipes.get(v.format); const R = this.R;
    if (!k) this.pipes.set(v.format, k = R.gpu.device.createRenderPipeline({ label: 'calle', layout: R.gpu.device.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, R.aroundLayout] }), vertex: { module: this.m, entryPoint: 'calle_vs' }, fragment: { module: this.m, entryPoint: 'calle_fs', constants: { SECO: q.has('seco') ? 1 : 0 }, targets: [{ format: v.format }] }, depthStencil: depthState() }));
    p.setPipeline(k); p.setBindGroup(1, v.around); p.draw(3);
  }
}
/** Las sondas del juego con otra resolución del cubo, para medir qué gana la chapa: el mismo módulo, con su constante cambiada al vuelo. 0 = tal cual. */
async function sondasDe(n: number): Promise<typeof Probes> {
  if (!n) return Probes; const js = await (await fetch('/src/render/probes.ts')).text(), otro = js.replace(/const CUBE = \d+/, `const CUBE = ${n}`).replace(/LEVELS = \d+/, `LEVELS = ${Math.log2(n)}`).replace(/from "\//g, `from "${location.origin}/`); if (otro === js) throw new Error('no encuentro CUBE en probes.ts');
  return (await new Function('u', 'return import(u)')(URL.createObjectURL(new Blob([otro], { type: 'text/javascript' })))).Probes;
}
/** El cielo y la luz los pone la calle: al renderizador se le dan texturas vacías. */
function vacio(d: GPUDevice): Ambient {
  const t = (dimension: GPUTextureDimension) => { const x = d.createTexture({ size: [1, 1, 1], dimension, format: 'rgba8unorm', usage: 6 }); d.queue.writeTexture({ texture: x }, new Uint8Array([0, 0, 0, 255]), { bytesPerRow: 256 }, [1, 1]); return x; }, numbers = new Float32Array([0, 0, 1, 1, 0, 0, 1, 1, 8, 1 / 56, 90, 1 / 100, 0, 45, 0, 0]), params = d.createBuffer({ size: 64, usage: 72 }); d.queue.writeBuffer(params, 0, numbers);
  return { params, numbers, volume: t('3d'), open: t('2d'), sky: t('2d'), ground: t('2d'), meta: {} as any, haze: 0, openAt: () => .7 };
}

async function main() {
  for (const m of comprueba(luzCode)) console.error('medidas separadas:', m);
  const canvas = document.getElementById('v') as HTMLCanvasElement, gpu = await initGpu(r => { window.__fail = r; }), ctx = canvas.getContext('webgpu')!; ctx.configure({ device: gpu.device, format: gpu.canvasFormat, alphaMode: 'opaque' });
  if (q.has('parche') || q.has('candidatos')) {
    const de = JSON.parse(q.get('parche') ?? '[]') as [string, string][], crea = gpu.device.createShaderModule.bind(gpu.device), w = window as any; w.__parches = 0;
    if (q.has('candidatos')) { w.__pide = true; while (!w.__candidatos) await new Promise(r => setTimeout(r, 20)); for (const [k, v] of Object.entries(w.__candidatos as Record<string, string>)) { const viejo = Object.entries(CODIGO).find(([n]) => n.endsWith('/' + k))?.[1]; if (!viejo) throw new Error('no conozco ' + k); de.push([viejo, v]); } }
    (gpu.device as any).createShaderModule = (o: any) => { let code = o.code; for (const [a, b] of de) if (code.includes(a)) { code = code.replace(a, () => b); w.__parches++; } return crea({ ...o, code }); };
  }
  const d = gpu.device; d.addEventListener('uncapturederror', e => { const m = (e as GPUUncapturedErrorEvent).error.message; console.error(m); window.__fail ??= m; });
  const loader = new Loader('/assets/'), R = new Renderer(gpu), car = R.car.car; R.film = q.has('crudo') ? null : await FilmPost.create(d, loader.base, gpu.canvasFormat); R.ambient = vacio(d); R.bindFrame();
  if (!q.has('sincoche')) await car.load(loader, R.textures, 'exterior'); R.parts.splice(1, 0, new Calle(R)); const sondas = new (await sondasDe(num('cubo', 0)))(R); await sondas.load(loader); const fuera = new Outside(R); await fuera.load(loader); R.parts.unshift(fuera);
  const poner = async (o: Record<string, string>) => { if (o.color) car.setPaint(/^[0-9a-f]{6}$/i.test(o.color) ? '#' + o.color : o.color); if (o.ruedas) car.setWheels(o.ruedas as any); if (o.matricula) car.setPlates(o.matricula !== '0'); if ('wrap' in o) await car.setWrap(o.wrap ? o.wrap.includes('/') ? o.wrap : `/assets/tesla/prueba/${o.wrap}.png` : null, (o.acabado ?? 'brillo') as any); };
  await poner(Object.fromEntries(q));
  const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio); canvas.width = w; canvas.height = h; R.resize({ width: w, height: h, scale: num('escala', 1) });
  if (q.has('nivel')) { const draw = car.draw.bind(car), l = num('nivel', 0); car.draw = (a: any, b: any, c: any, e: any, v: any, ...z: any[]) => (draw as any)(a, b, c, e, { ...v, lod: l }, ...z); }
  const luces = new Set((q.get('luces') ?? 'cruce').split(',')), on = !luces.has('0'), vel = num('vel', 0) / 3.6, N = num('n', 40), fov = num('fov', 32), ty = Math.tan(fov * RAD / 2), foco = (q.get('foco') ?? '0,0,.62').split(',').map(Number), cam = mat4.create(), M = mat4.create(), ms: number[] = [];
  car.intermitente = (luces.has('izq') ? 1 : 0) | (luces.has('der') ? 2 : 0); let n = 0, last = performance.now(), t = luces.has('izq') || luces.has('der') ? 8.4 : 10, y = -vel * N / 60, vuelta = 0;
  const draw = () => {
    const now = performance.now(), dt = 1 / 60; if (n > 5) ms.push(now - last); last = now; if (!car.intermitente) t += dt; y += vel * dt; vuelta += vel / .3353 * dt; const x = num('x', 0), z = 0; M[12] = x; M[13] = y; M[14] = z;
    const az = (num('az', 35) + (q.has('seguido') ? num('gira', 0) * n / 60 : 0)) * RAD, el = num('el', 8) * RAD, r = num('dist', 6.5), eye: Vec3 = [x + foco[0] + Math.sin(az) * Math.cos(el) * r, y + foco[1] + Math.cos(az) * Math.cos(el) * r, foco[2] + Math.sin(el) * r]; mat4.lookAlong(cam, eye, [x + foco[0] - eye[0], y + foco[1] - eye[1], foco[2] - eye[2]].map(k => k / r) as Vec3, [0, 0, 1]);
    const giro = num('giro', 0) * RAD, rueda = (k: number) => ({ heave: num('sube', 0), steer: k < 2 ? giro : 0, spin: vuelta + k * .3, spinVel: vel / .3353 });
    const state: any = { gear: 1, soc: .9, power: vel * 1.5, brakeLight: luces.has('freno') ? 1 : 0, steerWheel: num('giro', 0) * 11, throttle: 0, brake: luces.has('freno') ? 1 : 0, handbrake: 0, shifter: 0, headPitch: 0, headRoll: 0, headYaw: 0, rpm: 0, speed: vel, wheels: [0, 1, 2, 3].map(rueda) };
    const i: FrameInput = { time: t, mundo: t, dt, camera: cam, tanX: ty * w / h, tanY: ty, sun: 0, sunDir: [0, 1, 0], sunColor: [0, 0, 0], sky: num('luz', 1), fog: 0, rain: 0, wind: [0, 0, 0], car: M, speed: vel, sd: [0, 0], road: [0, 0, 1, 0], cockpit: false, shutter: vel ? num('obtura', 90) && 1 / num('obtura', 90) : 0, lodScale: 1, lamps: { head: on ? 1 : 0, aux: luces.has('largas') ? 1 : 0, tail: on ? 1 : 0 }, look: LOOK, cut: n === 0, state, events: [] };
    R.render(i, ctx.getCurrentTexture().createView()); n++;
    if (n === N) d.queue.onSubmittedWorkDone().then(() => { const o = [...ms].sort((a, b) => a - b); window.__stats = { gpu: { ...R.timer.ms }, ms: o[o.length >> 1], n: o.length }; window.__ready = true; });
    if (n < N || q.has('seguido')) requestAnimationFrame(draw);
  }; window.__T = { R, car, poner, draw, otra: (k = 30) => { n = 0; window.__ready = false; for (let j = 0; j < k; j++) draw(); } }; draw();
}
main().catch(e => { console.error(e); window.__fail = String(e?.stack ?? e); });
