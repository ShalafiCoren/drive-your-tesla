/** La luz de dia (src/barrio/dia.ts) en una calle inventada: suelo claro, casas blancas, tapias, una palmera, una farola y el coche. Ningun dato del barrio de verdad.
 *    /test/barrio_dia.html?az=35&el=8&dist=7&fov=45      camara alrededor del coche: rumbo desde el morro (90 = lado derecho), altura en grados, metros; foco=0,0,.6
 *      ojo=x,y,z&hacia=x,y,z                             camara puesta a mano, metros del mundo
 *      dentro=1&mira=0&baja=8                            sentado al volante; mira = grados a la derecha, baja = grados hacia abajo
 *      rumbo=205&altura=58&calima=1                      donde esta el sol
 *      gira=0                                            rumbo del coche en grados
 *      sincoche=1 · sinsombras=1 · crudo=1 · carta=1     sin coche; sin mapas de sombra; sin revelado; tablero de grises al sol y a la sombra junto al coche
 *      look=ev:.2,contrast:1.1                           cambia numeros del revelado
 *      verde=1&sincasas=1&fila=0                         con plantas: pinar a la izquierda, seto y pinos sueltos a la derecha; sin casas; fila = todas las variantes de una especie, una al lado de otra, a la derecha de la calle
 *      anda=8                                            la camara y el coche avanzan a tantos m/s; n=40 imagenes hasta window.__ready; seguido=1 no para
 *    window.__stats = milisegundos por pasada; window.__T.otra({ az: 90, dentro: null }) = otra foto sin recargar */
import { MUNDO } from '../src/render/mundo';
import { SITIO } from '../src/barrio/sitio';
import { DE_DIA, DIA, DIA_DENTRO, SOL, Sombras, imagen, pon } from '../src/barrio/dia';
import { mat4, type Vec3 } from '../src/core/math';
import type { FrameInput, WorldPart, WorldView } from '../src/render/parts';
import type { Renderer as Pintor } from '../src/render/renderer';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, lista = (k: string) => q.get(k)?.split(',').map(Number), RAD = Math.PI / 180;
declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any; __T?: any } }
Object.assign(MUNDO, DE_DIA, { libre: true }); SITIO.mapa = false;

/** Cajas y placas: sitio, normal, color y rugosidad por punto. */
class Maqueta implements WorldPart {
  readonly name = 'maqueta'; private vb!: GPUBuffer; private n = 0; private pipes = new Map<string, GPURenderPipeline>(); private v: number[] = [];
  constructor(private R: Pintor, private modulo: GPUShaderModule) {}
  cara(p: number[][], n: number[], c: number[], r: number) { for (const k of [0, 1, 2, 0, 2, 3]) this.v.push(...p[k], ...n, ...c, r); }
  caja(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number[], r = .85) {
    this.cara([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], c, r); this.cara([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [-1, 0, 0], c, r); this.cara([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [0, 1, 0], c, r);
    this.cara([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], c, r); this.cara([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c, r); this.cara([[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], [0, 0, -1], c, r);
  }
  calle() {
    const G = [.112, .109, .105], A = [.40, .375, .335], T = [.30, .255, .195], B = [.80, .785, .75], colores = [B, [.72, .60, .44], B, [.66, .47, .33], [.78, .74, .64], B, [.55, .30, .22]], L = 420; let azar = 3; const al = () => { azar = Math.imul(azar ^ (azar >>> 13), 0x5bd1e995) + 0x2545f491 | 0; return ((azar >>> 8) & 0xffff) / 65536; };
    this.cara([[-L, -L, -.02], [L, -L, -.02], [L, L, -.02], [-L, L, -.02]], [0, 0, 1], T, .95); this.cara([[-3.6, -L, 0], [3.6, -L, 0], [3.6, L, 0], [-3.6, L, 0]], [0, 0, 1], G, .85); for (let y = -200; y < 200; y += 6) this.cara([[-.06, y, .003], [.06, y, .003], [.06, y + 3, .003], [-.06, y + 3, .003]], [0, 0, 1], [.72, .72, .70], .7);
    for (const s of [-1, 1]) {
      this.caja(s < 0 ? -5.6 : 3.6, -L, -.1, s < 0 ? -3.6 : 5.6, L, .14, A, .8); if (q.has('sincasas')) continue;
      for (let y = -196, k = 0; y < 196; y += 16, k++) {
        const c = colores[(k * 3 + (s > 0 ? 2 : 0)) % 7], alto = 3.1 + Math.floor(al() * 2.4) * 3, fondo = 9 + al() * 4, x0 = s * 9.2, x1 = s * (9.2 + fondo), a = Math.min(x0, x1), b = Math.max(x0, x1), y0 = y + 1.2, y1 = y + 14.2; this.caja(a, y0, -.1, b, y1, alto, c, .9); this.caja(a - .0, y0, alto, a + .2, y1, alto + .9, c); this.caja(b - .2, y0, alto, b, y1, alto + .9, c); this.caja(a, y0, alto, b, y0 + .2, alto + .9, c); this.caja(a, y1 - .2, alto, b, y1, alto + .9, c);
        for (let z = 0; z + 2.6 < alto; z += 3) for (const w of [2.4, 6.4, 10.4]) { const u = y0 + w, v = u + (z ? 1.5 : 1.3), f = s * 9.2, g = f - s * .03; this.caja(Math.min(f, g), u, z + (z ? .15 : 1), Math.max(f, g), v, z + 2.35, [.035, .040, .045], .12); this.caja(Math.min(f, f - s * .12), u - .08, z + 2.35, Math.max(f, f - s * .12), v + .08, z + 2.45, c); }
        if (alto > 5) { const f = s * 9.2, g = f - s * 1.25; this.caja(Math.min(f, g), y0 + 1.6, 2.9, Math.max(f, g), y0 + 8.6, 3.05, c); for (let w = 0; w <= 7; w += .14) this.caja(g - .012, y0 + 1.6 + w, 3.05, g + .012, y0 + 1.62 + w, 3.95, [.03, .03, .032], .5); this.caja(g - .03, y0 + 1.6, 3.95, g + .03, y0 + 8.6, 4, [.03, .03, .032], .5); }
        const t = s * 5.6, e = s * 5.8; this.caja(Math.min(t, e), y + .2, -.1, Math.max(t, e), y + 6, 1.6 + .4 * al(), k & 1 ? B : c, .9); this.caja(Math.min(t, e), y + 9.4, -.1, Math.max(t, e), y + 16.2, 1.7, k & 1 ? B : c, .9);
      }
      for (let y = -180; y < 190; y += 30) { const x = s * 3.95; this.caja(x - .06, y + (s > 0 ? 6 : 19), 0, x + .06, y + .12 + (s > 0 ? 6 : 19), 6.2, [.30, .31, .32], .5); this.caja(Math.min(x, x - s * 1.4), y + .02 + (s > 0 ? 6 : 19), 6.1, Math.max(x, x - s * 1.4), y + .1 + (s > 0 ? 6 : 19), 6.2, [.30, .31, .32], .5); }
    }
    // palmeras: tronco y hojas de dos caras
    if (!q.has('sincasas')) for (const [px, py, h] of [[4.9, 13, 7.5], [-4.9, 26, 9], [4.9, 44, 6.5], [-4.9, -14, 8], [7.2, -4, 5.5]]) {
      this.caja(px - .16, py - .16, 0, px + .16, py + .16, h, [.17, .125, .085], .95); for (let k = 0; k < 26; k++) { const a = k * 2.399, sube = .75 - (k % 5) * .33, l = 2.1 + (k % 3) * .35; let p0 = [px, py, h], w0 = .10; for (let j = 1; j <= 5; j++) { const t = j / 5, r = l * t, z = h + sube * r - .42 * r * r * .55, p1 = [px + Math.cos(a) * r, py + Math.sin(a) * r, z], w1 = .24 * Math.sin(Math.PI * Math.min(1, t * .85 + .12)) + .01, d = [-Math.sin(a), Math.cos(a)], n = [0, 0, 1]; for (const cara of [1, -1]) this.cara([[p0[0] - d[0] * w0 * cara, p0[1] - d[1] * w0 * cara, p0[2]], [p1[0] - d[0] * w1 * cara, p1[1] - d[1] * w1 * cara, p1[2]], [p1[0] + d[0] * w1 * cara, p1[1] + d[1] * w1 * cara, p1[2]], [p0[0] + d[0] * w0 * cara, p0[1] + d[1] * w0 * cara, p0[2]]], n.map(x => x * (cara > 0 ? -1 : 1)), [.075, .115, .035], .6); p0 = p1; w0 = w1; } }
    }
    if (q.has('carta')) for (const [x, y] of [[-1.2, 6], [5.9, 6]]) [.04, .10, .18, .40, .80].forEach((k, j) => this.caja(x + j * .42 - .84, y, .02, x + j * .42 - .44, y + .42, .06, [k, k, k], .95));
  }
  sube() { const d = this.R.gpu.device, a = new Float32Array(this.v); this.n = this.v.length / 10; this.vb = d.createBuffer({ size: a.byteLength, usage: 32 | 8, label: 'maqueta' }); d.queue.writeBuffer(this.vb, 0, a); this.v = []; }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    const d = this.R.gpu.device, k = `${v.format} ${v.frontFace}`; let t = this.pipes.get(k); if (!t) this.pipes.set(k, t = d.createRenderPipeline({ label: 'maqueta', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout] }), vertex: { module: this.modulo, entryPoint: 'maqueta_vs', buffers: [{ arrayStride: 40, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x4' }] }] }, primitive: { topology: 'triangle-list', cullMode: v.format ? 'back' : 'none', frontFace: v.frontFace }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' }, ...(v.format ? { fragment: { module: this.modulo, entryPoint: 'maqueta_fs', targets: [{ format: v.format }] } } : {}) }));
    p.setPipeline(t); p.setVertexBuffer(0, this.vb); p.draw(this.n);
  }
}
const CODIGO = `struct MqOut { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) n: vec3f, @location(2) c: vec4f }
@vertex fn maqueta_vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec4f) -> MqOut { var o: MqOut; o.rel = p - V.cam; o.pos = V.viewProj * vec4f(o.rel, 1); o.n = n; o.c = c; return o; }
@fragment fn maqueta_fs(i: MqOut) -> @location(0) vec4f {
  let n = normalize(i.n); let P = i.rel + V.cam; var s = surface_default(); s.albedo = i.c.rgb; s.rough = i.c.a; s.normal = n; s.geo = n; let a = ambient_fetch(P.xy, P.z); let v = normalize(-i.rel); var espejo = vec3f(0);
  if (s.rough < .2) { s.coat = 1; s.coatNormal = n; s.coatRough = .05; let r = reflect(-v, n); espejo = mix(sky_color(r), ambient_eval(a, r), .4); }
  return vec4f(shade(s, i.rel, a, sun_visible(i.rel, n, i.pos.xy), espejo), 1);
}`;

/** Plantas de prueba: x, y, z, alto, ancho, rumbo, especie, tono. */
async function jardin(R: Pintor, loader: any) {
  const { SITIO } = await import('../src/barrio/sitio'); SITIO.base = '/barrio/'; const { Verde } = await import('../src/barrio/verde'), G = new Verde(R); await G.load(loader); R.parts.push(G); const o: number[] = []; let s = 7; const al = () => { s = Math.imul(s ^ (s >>> 13), 0x5bd1e995) + 0x2545f491 | 0; return ((s >>> 8) & 0xffff) / 65536; }, pon1 = (...v: number[]) => o.push(...v), tabla = (await (await fetch('/barrio/plantas/especies.json')).json()).especies as { n: number; alto: number; ancho: number; modulo: number }[];
  if (q.has('fila')) { let y = num('desde', -4); for (const f of q.get('fila')!.split(',').map(Number)) { const e = tabla.find(x => x.n === f)!, N = num('cuantas', e.modulo ? 5 : 3); if (e.modulo) { for (let k = 0; k < N; k++) pon1(8, y + .5 + k, f === 5 ? 1.8 : 0, e.alto, e.ancho, -Math.PI / 2, f, k / Math.max(N - 1, 1)); y += N + .6; } else for (let k = 0; k < N; k++) { pon1(8 + e.ancho * .3, y + e.ancho * .55, 0, e.alto, e.ancho, al() * 6.28, f, .1 + .8 * k / Math.max(N - 1, 1)); y += e.ancho * 1.12; } } }
  else if (q.has('carga')) {          // 5.000 plantas en 600 m, repartidas como en el barrio: setos y buganvillas por metros a los dos lados de unas calles, jardines, arboles de calle, dos pinares y hierba
    const N = num('carga', 5000); for (let k = 0; k < N * .55; k++) { const calle = Math.floor(al() * 9) * 52 - 208, lado = al() < .5 ? -1 : 1, y = Math.floor(al() * 1100 - 500), f = [2, 3, 4, 5, 2][Math.floor(al() * 5)], e = tabla.find(x => x.n === f)!; pon1(calle + lado * 6.8, y, f === 5 ? 1.7 : 0, e.alto, e.ancho, -lado * Math.PI / 2, f, al()); }
    for (let k = 0; k < N * .10; k++) pon1((k & 1 ? 60 : -130) + 75 * al(), (k & 2 ? 40 : -20) + 90 * al(), 0, 8 + 5 * al(), 5.5 + 1.5 * al(), al() * 6.28, 1, al()); for (let k = 0; k < N * .20; k++) { const f = [0, 6, 7, 8, 9, 11, 12, 13, 14, 19, 15, 10][Math.floor(al() * 12)], e = tabla.find(x => x.n === f)!; pon1(Math.floor(al() * 9) * 52 - 208 + 9 + 30 * al(), al() * 1100 - 500, 0, e.alto * (.8 + .4 * al()), e.ancho * (.8 + .4 * al()), al() * 6.28, f, al()); }
    for (let k = 0; k < N * .15; k++) { const f = al() < .4 ? 16 : 17, e = tabla.find(x => x.n === f)!; pon1(al() * 500 - 250, al() * 700 - 200, 0, e.alto, e.ancho, al() * 6.28, f, al()); }
  }
  else {
    for (let x = -70; x < -10; x += 5) for (let y = -60; y < 90; y += 5) pon1(x + 3 * al(), y + 3 * al(), 0, 8.5 + 4 * al(), 5 + 1.8 * al(), al() * 6.28, 1, al());
    for (let k = 0; k < 40; k++) pon1(6.6, -16 + k, 0, 2.3, .85, -Math.PI / 2, 2, .4 + .2 * Math.sin(k)); for (const [x, y, h] of [[14, 6, 9], [17, 22, 11], [13, 38, 8], [24, -8, 10], [30, 14, 12]]) pon1(x, y, 0, h, h * .88, al() * 6.28, 0, al());
    for (let x = 60; x < 420; x += 22) for (let y = -300; y < 400; y += 24) pon1(x + 16 * al(), y + 16 * al(), 0, 7 + 5 * al(), 7 + 2 * al(), al() * 6.28, al() < .5 ? 0 : 1, al());
  }
  G.tesela('prueba', new Float32Array(o)); (window as any).__verde = G; return G;
}

async function main() {
  // lo que pinta, despues de haber cambiado el mundo: shared.ts nace con lo que haya en MUNDO
  const [{ initGpu, shader }, { Loader }, { Renderer }, { SHARED }, { FilmPost }, { Probes }, { Outside }] = await Promise.all([import('../src/core/gpu'), import('../src/core/loader'), import('../src/render/renderer'), import('../src/render/shared'), import('../src/render/post/film'), import('../src/render/probes'), import('../src/render/outside')]);
  const canvas = document.getElementById('v') as HTMLCanvasElement, gpu = await initGpu(r => { window.__fail = r; }), ctx = canvas.getContext('webgpu')!, d = gpu.device; ctx.configure({ device: d, format: gpu.canvasFormat, alphaMode: 'opaque' }); d.addEventListener('uncapturederror', e => { const m = (e as GPUUncapturedErrorEvent).error.message; console.error(m); window.__fail ??= m; });
  pon({ rumbo: num('rumbo', SOL.rumbo), altura: num('altura', SOL.altura), calima: num('calima', SOL.calima) }); const loader = new Loader('/assets/'), R = new Renderer(gpu), coche = !q.has('sincoche'); R.film = q.has('crudo') ? null : await FilmPost.create(d, loader.base, gpu.canvasFormat); R.ambient = await MUNDO.luz!(gpu, loader, R.textures); R.bindFrame();
  if (coche) await R.car.load(loader); else { const K = R.car as any, nada = () => {}; R.parts.shift(); K.encodeShadow = K.encodeMask = K.prepare = nada; K.encode = (_e: any, _i: any, mundo: any) => mundo; }
  const mq = new Maqueta(R, shader(d, SHARED + '\n' + CODIGO, 'maqueta')); mq.calle(); mq.sube(); R.parts.splice(1, 0, mq); if (!q.has('sinsombras')) { const S = new Sombras(R); await S.load(loader); } if (coche) { const P = new Probes(R); await P.load(loader); P.options.mirror = false; R.car.car.pintura.mojado(0, .1); const O = new Outside(R); await O.load(loader); R.parts.unshift(O); }
  const verde = q.has('verde') || q.has('fila') ? await jardin(R, loader) : null;
  const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio); canvas.width = w; canvas.height = h; R.resize({ width: w, height: h, scale: num('escala', 1) });
  const cam = mat4.create(), M = mat4.create(), ms: number[] = []; let n = 0, last = performance.now(), t = 10, y = 0;
  const alMundo = (p: number[]): Vec3 => [M[0] * p[0] + M[4] * p[1] + M[12], M[1] * p[0] + M[5] * p[1] + M[13], p[2] + M[14]];
  const cuadro = () => {
    const N = num('n', 40), ty = Math.tan(num('fov', 45) * RAD / 2), va = num('anda', 0), foco = lista('foco') ?? [0, 0, .62], ojo = lista('ojo'), hacia = lista('hacia'), dentro = q.has('dentro'), g = num('gira', 0) * RAD, look = Object.fromEntries((q.get('look') ?? '').split(',').filter(Boolean).map(x => [x.split(':')[0], Number(x.split(':')[1])]));
    const now = performance.now(), dt = 1 / 60; if (n > 5) ms.push(now - last); last = now; t += dt; y += va * dt; M[0] = Math.cos(g); M[1] = -Math.sin(g); M[4] = Math.sin(g); M[5] = Math.cos(g); M[12] = num('x', 1.75); M[13] = y; let eye: Vec3, a: Vec3;
    if (dentro) { const e = [-.37, -.08, 1.175], m = num('mira', 0) * RAD, b = num('baja', 6) * RAD; eye = alMundo(e); a = alMundo([e[0] + Math.sin(m) * Math.cos(b), e[1] + Math.cos(m) * Math.cos(b), e[2] - Math.sin(b)]); }
    else if (ojo) { eye = [ojo[0], ojo[1] + y, ojo[2]]; const f = hacia ?? [0, 0, 1]; a = [f[0], f[1] + y, f[2]]; }
    else { const az = num('az', 35) * RAD, el = num('el', 8) * RAD, r = num('dist', 7); a = alMundo(foco); eye = alMundo([foco[0] + Math.sin(az) * Math.cos(el) * r, foco[1] + Math.cos(az) * Math.cos(el) * r, foco[2] + Math.sin(el) * r]); }
    mat4.lookAlong(cam, eye, [a[0] - eye[0], a[1] - eye[1], a[2] - eye[2]], [0, 0, 1]);
    const state: any = { gear: 1, soc: .9, power: 0, brakeLight: 0, steerWheel: 0, throttle: 0, brake: 0, handbrake: 0, shifter: 0, headPitch: 0, headRoll: 0, headYaw: 0, rpm: 0, speed: va, wheels: [0, 1, 2, 3].map(k => ({ heave: 0, steer: 0, spin: k * .3, spinVel: 0 })) };
    const i: FrameInput = { time: t, mundo: t, dt, camera: cam, tanX: ty * w / h, tanY: ty, sun: 0, sunDir: [0, 1, 0], sunColor: [0, 0, 0], sky: 1, fog: 1, rain: 0, wind: [0, 0, 0], car: M, speed: va, sd: [0, 0], road: [0, 0, 1, 0], cockpit: dentro, shutter: 0, lodScale: 1, lamps: { head: 1, aux: 1, tail: 1 }, cut: n === 0, state, events: [] };
    if (verde && q.has('dibujo')) for (const m of (verde as any).meta) if (m.dibujo) m.dibujo = num('dibujo', 100);
    imagen(i); i.look = { ...(dentro ? DIA_DENTRO : DIA), ...look }; R.render(i, ctx.getCurrentTexture().createView()); n++;
    if (n === N) d.queue.onSubmittedWorkDone().then(() => { const o = [...ms].sort((a, b) => a - b); window.__stats = { gpu: { ...R.timer.ms }, ms: o[o.length >> 1], ev: R.film?.ev, nivel: R.film?.level, plantas: verde?.cuenta }; window.__ready = true; });
    if (n < N || q.has('seguido')) requestAnimationFrame(cuadro);
  }; window.__T = { R, pon, cuadro, /** otra camara sin recargar: los mismos parametros que en la direccion; null quita uno */ otra: (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) if (v === null) q.delete(k); else q.set(k, String(v)); if ('rumbo' in o || 'altura' in o || 'calima' in o) pon({ rumbo: num('rumbo', SOL.rumbo), altura: num('altura', SOL.altura), calima: num('calima', SOL.calima) }); n = 0; ms.length = 0; window.__ready = false; cuadro(); } }; cuadro();
}
main().catch(e => { console.error(e); window.__fail = String(e?.stack ?? e); });
