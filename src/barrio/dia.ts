/** El dia del barrio: sol, cielo, luz de alrededor, sombras y revelado.
 *
 *    Object.assign(MUNDO, { ...DE_DIA, piezas: [PIEZA_SOL, …] });      // en pon.ts, antes de que se importe nada que pinte
 *    pon({ rumbo: 240, altura: 35 });                                  // en marcha: cambia la hora
 *    cieloQueVe(R, textura, ancho, alto, z0, rango);                   // el mapa de haz_cielo.py; lo carga Sombras.load
 *
 *  Este fichero no puede importar nada que pinte (shared.ts nace con lo que haya en MUNDO): de lo demas, solo tipos. */
import type { Gpu } from '../core/gpu';
import type { Loader } from '../core/loader';
import type { Textures } from '../core/textures';
import type { Ambient } from '../render/ambient';
import type { Mundo } from '../render/mundo';
import type { FrameInput, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { shader, target } from '../core/gpu';
import { cross, dot, mat4, norm, type Mat4, type Vec3 } from '../core/math';
import { DEPTH } from '../render/layouts';
import { OUTSIDE, type FilmLook } from '../render/post/looks';
import { SITIO } from './sitio';
import { alrededor, alturaDe, cielo, luma, mira, CIELO_H, CIELO_W, COSTA, type Cielo, type RGB } from './cielo';
import { Espejos } from './espejos';
import { Nubes } from './nubes';
import ambiente from './wgsl/dia_ambiente.wgsl?raw';
import sol from './wgsl/dia_sol.wgsl?raw';

const RAD = Math.PI / 180, U = GPUTextureUsage;

// ---------------------------------------------------------------- la hora
/** Donde esta el sol: rumbo (0 = norte, horario) y altura en grados. calima: 1 = dia bueno en la costa, .4 = aire muy limpio, 3 = calima de verdad. Se cambia con `pon`. */
export const SOL = { rumbo: 205, altura: 58, calima: 1 };
let C: Cielo | null = null, dir: Vec3 = [0, 0, 1], luzDe: { d: GPUDevice; a: Ambient } | null = null; /** la parte del cielo que ve una calle normal, mientras no haya mapa */ const CALLE = .80;
const M = { x: 0, y: 0, hay: 0, z0: 0, rango: 0, mapa: [0, 0, 0] };
/** Como se ve el azul: lo calculado, por esto, segun la altura en grados. Sacado de fotos hechas aqui desde un coche a mediodia: el aire de verdad es mas claro y mas vivo que las cuentas, y sigue azul hasta el horizonte. Solo para lo que se ve (cielo y bruma): la luz que da el cielo no cambia, ni la que entra al coche por las ventanas (cubo). */
export const TONO: [number, RGB][] = [[0, [1.21, 1.48, 1.60]], [5, [0.86, 1.13, 1.23]], [15, [0.87, 1.22, 1.23]], [26, [0.76, 1.29, 1.45]], [35, [0.71, 1.31, 1.62]], [90, [0.25, 0.71, 1.49]]];
function tono(grados: number, q: number): number { let k = 1; while (k < TONO.length - 1 && TONO[k][0] < grados) k++; const [a, A] = TONO[k - 1], [b, B] = TONO[k], t = Math.min(1, Math.max(0, (grados - a) / (b - a))); return A[q] * (1 - t) + B[q] * t; }
let nubes: Nubes | null = null, espejos: Espejos | null = null;

/** Cambia la hora o la calima. Cambiar el rumbo no cuesta nada; la altura, unos 50 ms. */
export function pon(q: Partial<typeof SOL>) { const antes = { ...SOL }; Object.assign(SOL, q); SOL.altura = Math.min(89, Math.max(1, SOL.altura)); if (C && antes.altura === SOL.altura && antes.calima === SOL.calima && antes.rumbo === SOL.rumbo) return; if (antes.altura !== SOL.altura || antes.calima !== SOL.calima) C = null; calcula(); sube(); }
function calcula(): Cielo { const a = SOL.rumbo * RAD, h = SOL.altura * RAD; dir = [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)]; return C ??= cielo(SOL.altura, SOL.calima); }

/** Numeros de AmbientParams (dia_ambiente.wgsl). */
function numeros(): Float32Array {
  const c = calcula(), a = alrededor(c, SOL.rumbo), f = new Float32Array(20 * 4), h = SOL.rumbo * RAD, t: RGB = [0, 0, 0]; a.campo.forEach((x, k) => f.set(x, k * 4)); a.cerrado.forEach((x, k) => f.set(x, 24 + k * 4)); f.set([Math.sin(h), Math.cos(h), CIELO_W, CIELO_H, M.x, M.y, M.hay, CALLE], 48);
  // calima: lo mismo que lleva el cielo a ras de suelo (cielo.ts). Lejos, tierra y mar vistos a traves de ella
  const b = 1.0e-4 * SOL.calima + 1.36e-5; f.set([b, 1000, 3e4, M.z0], 56); f.set([1.06, .97, .82, M.rango], 60); mira(c, 0, Math.PI / 2, t); f.set([0, 1, 2].map(q => t[q] * tono(0, q) * .62 + a.suelo[q] * .30), 64); if (nubes) f.set(nubes.numeros, 68); f.set(M.mapa, 76); return f;
}
/** Numeros de 16 bits con coma. */
function medios(a: Float32Array): Uint16Array { const o = new Uint16Array(a.length), f = new Float32Array(1), u = new Uint32Array(f.buffer); for (let i = 0; i < a.length; i++) { f[0] = Math.min(65504, Math.max(0, a[i])); const x = u[0], e = (x >>> 23) - 112; o[i] = e <= 0 ? e < -10 ? 0 : ((x & 0x7fffff) | 0x800000) >> (14 - e) : (e << 10) | ((x & 0x7fffff) >> 13); } return o; }
function pintado(m: Float32Array): Float32Array { const o = new Float32Array(m.length); for (let y = 0; y < CIELO_H; y++) { const g = alturaDe(y) / RAD, T = [tono(g, 0), tono(g, 1), tono(g, 2), 1]; for (let k = y * CIELO_W * 4, f = k + CIELO_W * 4; k < f; k++) o[k] = m[k] * T[k & 3]; } return o; }
function sube() { if (!luzDe) return; const { d, a } = luzDe, n = numeros(); a.numbers.set(n); d.queue.writeBuffer(a.params, 0, n as BufferSource); const m = calcula().mapa; d.queue.writeTexture({ texture: a.sky }, medios(pintado(m)) as BufferSource, { bytesPerRow: CIELO_W * 8 }, [CIELO_W, CIELO_H]); d.queue.writeTexture({ texture: a.sky, origin: [0, CIELO_H] }, medios(m) as BufferSource, { bytesPerRow: CIELO_W * 8 }, [CIELO_W, CIELO_H]); }

/** La luz de alrededor, para MUNDO.luz: el cielo y los numeros. No baja ningun fichero. */
export async function luz(gpu: Gpu, _loader: Loader, _textures: Textures): Promise<Ambient> {
  const d = gpu.device, numbers = numeros(), params = d.createBuffer({ size: numbers.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'dia' }), blanco = () => { const t = d.createTexture({ size: [1, 1, 1], format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST, label: 'blanco' }); d.queue.writeTexture({ texture: t }, new Uint8Array(4).fill(255), { bytesPerRow: 4 }, [1, 1]); return t; }, w = blanco();
  const a: Ambient = { params, numbers, volume: (espejos = new Espejos(d)).lamina, open: w, ground: (nubes = new Nubes(d)).lamina, sky: d.createTexture({ size: [CIELO_W, CIELO_H * 2], format: 'rgba16float', usage: U.TEXTURE_BINDING | U.COPY_DST, label: 'cielo de dia' }), meta: {} as Ambient['meta'], haze: 0, openAt: () => CALLE }; luzDe = { d, a }; nubes.entera(dir); sube(); return a;
}
/** Mapa del suelo (tu-barrio/mundo/haz_cielo.py): rojo = cuanto cielo ve, 0 .. 1; verde = pinocha; azul = altura, z0 + azul * rango. Se repite cada `metros` x `alto`: el punto (x, y) del mundo va en (x / metros, y / alto) sin parte entera, con y hacia arriba en la fila. */
export function cieloQueVe(R: Renderer, textura: GPUTexture, metros: number, alto = metros, z0 = 0, rango = 0, /** esquina suroeste del rectangulo que cubre: fuera, cielo abierto */ esquina?: [number, number]) { if (!luzDe) return; Object.assign(M, { x: 1 / metros, y: 1 / alto, hay: 1, z0, rango, mapa: esquina ? [esquina[0] / metros, esquina[1] / alto, 1] : [0, 0, 0] }); luzDe.a.open = textura; sube(); R.bindFrame(); }
/** Trae el mapa del barrio, si lo hay. Sin el, todo ve el mismo cielo. */
async function traeCielo(R: Renderer) {
  const u = SITIO.base + 'cielo/', j = await fetch(u + 'cielo.json', { cache: 'no-cache' }).catch(() => null), w = j?.ok ? await fetch(u + 'cielo.webp', { cache: 'no-cache' }).catch(() => null) : null; if (!w?.ok) return;
  const n: { ancho: number; alto: number; z0: number; rango: number; x0?: number; y0?: number } = await j!.json(), source = await createImageBitmap(await w.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = R.gpu.device.createTexture({ size: [n.ancho, n.alto], format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT, label: 'cielo que ve el suelo' });
  R.gpu.queue.copyExternalImageToTexture({ source }, { texture: t }, [n.ancho, n.alto]); source.close(); cieloQueVe(R, t, n.ancho, n.alto, n.z0, n.rango, n.x0 === undefined ? undefined : [n.x0, n.y0!]);
}

// ---------------------------------------------------------------- revelado
/** Negativo de dia: exposicion de sol y las sombras un poco abiertas. Medido con una carta de grises al sol de las 58 grados: 4 % -> 50, 10 % -> 107, 18 % -> 155, 40 % -> 208, 80 % -> 231 (de 255); el asfalto, 113. */
export const DIA: Readonly<FilmLook> = { ...OUTSIDE, ev: .80, key: -2.6, auto: .30, close: 1.6, tau: .8, contrast: 1.85, sat: 1.02, foto: 1, temp: -.30, tint: 0, open: .16, openFrom: -1.6, openMax: 1.4, window: 0, clarity: .10, bloom: .014, veil: .002, halo: .008, flare: .35, flareFrom: 26, ghost: .15, ca: .35, vignette: .14, corner: .3, sharpen: .4, grain: .012 };
/** Desde dentro: manda la calle (el parabrisas se come casi media luz, y esto la devuelve); el salpicadero se queda en penumbra sin perderse. */
export const DIA_DENTRO: Readonly<FilmLook> = { ...DIA, ev: 1.65, key: -4.2, contrast: 1.95, open: .08, vignette: .10 };

/** Ultima mano a cada imagen, para MUNDO.imagen: el sol de esta hora, luces apagadas y el revelado. */
export function imagen(i: FrameInput) { calcula(); i.sun = 1; i.sunDir = dir; i.sunColor = C!.sol; i.sky = 1; i.rain = 0; i.look = i.cockpit ? DIA_DENTRO : DIA; if (i.lamps) i.lamps.head = i.lamps.aux = i.lamps.tail = 0; }
/** Lo que mide el revelado de una gris media al sol, por si alguien quiere ajustar la exposicion a la hora: paradas de menos (o de mas) que a las 58 grados. */
export const claridad = () => { const c = calcula(), a = alrededor(c, SOL.rumbo); return Math.log2((luma(c.sol) * Math.sin(SOL.altura * RAD) / Math.PI + luma(a.arriba)) / 1.06); };

export const DE_DIA = { ambiente, sol, luz, imagen, espejo: false } satisfies Partial<Mundo>;
export const PIEZA_SOL: { name: string; title: string; load: () => Promise<any>; cls: string; weight: number; grupo: 'mundo' } = { name: 'sol', title: 'El sol', load: () => import('./dia'), cls: 'Sombras', weight: 1, grupo: 'mundo' };

// ---------------------------------------------------------------- sombras
const LADO = 2048, MAPAS = 4, COCHE = 4, COCHE_LADO = 1024;
/** La camara de sol del coche: la misma que CarLayer.prepare (cabin.ts). */
const CAR = { at: [0, .1, .75], from: 6, half: 2.6, near: 3, far: 9 };
/** Mapa del coche a la mitad: gana lo que esta mas cerca del sol. */
const MITAD = `@group(0) @binding(0) var t: texture_depth_2d;
@vertex fn v(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2 - 1, f32(i & 2u) * 2 - 1, 0, 1); }
@fragment fn f(@builtin(position) p: vec4f) -> @builtin(frag_depth) f32 { let q = vec2i(p.xy) * 2; return max(max(textureLoad(t, q, 0), textureLoad(t, q + vec2i(1, 0), 0)), max(textureLoad(t, q + vec2i(0, 1), 0), textureLoad(t, q + vec2i(1, 1), 0))); }`;

/** Sombras del sol: cuatro mapas alrededor de lo que mira la camara. El primero se pinta en cada imagen; los demas, por turnos, y todos a la vez cuando la camara salta o el sol se mueve.
 *  Los pintan las propias piezas del mundo (R.parts) con `v.target === 'shadow'` y sin color. No tiene metodo `draw` a proposito: la escena tomaria la pieza por algo que se dibuja. */
export class Sombras {
  readonly opciones = { /** medio lado de cada mapa, metros */ medios: [9, 36, 140, 560], /** cada cuantas imagenes se pinta cada uno, y en cual le toca: nunca dos de los grandes en la misma */ cada: [1, 2, 4, 8], turno: [0, 0, 1, 3], /** metros por encima y por debajo del coche en los que puede haber algo que haga sombra */ alto: 70, hondo: 30 };
  private mapas: GPUTexture; private borrador: GPUTexture; private uniforme: GPUBuffer; private f = new Float32Array(64); private vistas: WorldView[] = []; private hecho = [false, false, false, false]; private centro: number[][] = []; private ejes: { d: Vec3; r: Vec3; u: Vec3 } = { d: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }; private n = 0; private pipe!: GPURenderPipeline; private grupo!: GPUBindGroup;
  constructor(private R: Renderer) {
    const d = R.gpu.device; this.mapas = target(d, { w: LADO, h: LADO, layers: MAPAS + 1, format: DEPTH, usage: U.TEXTURE_BINDING | U.RENDER_ATTACHMENT | U.COPY_DST, label: 'sombras del sol' }); this.borrador = target(d, { w: LADO, h: LADO, format: DEPTH, usage: U.RENDER_ATTACHMENT | U.COPY_SRC, label: 'sombras, borrador' });
    this.uniforme = d.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'sol' });
  }
  async load(_loader: Loader) {
    const R = this.R, d = R.gpu.device, module = shader(d, MITAD, 'sombra del coche'); this.pipe = await d.createRenderPipelineAsync({ label: 'sombra del coche, mitad', layout: 'auto', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [] }, depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'always' } });
    this.grupo = d.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: R.car.shadow.createView() }] }); for (let k = 0; k < MAPAS; k++) this.vistas.push(R.addView({ name: 'sombra ' + k, target: 'shadow', format: null, far: 1e5, scatter: null }));
    R.setSun(this.mapas, this.uniforme); espejos?.prepara(R); R.before.unshift((enc, i) => { if (nubes && luzDe) { nubes.anda(enc, i.dt, i.camera[12], i.camera[13], i.sunDir); nubes.numeros[7] = i.cockpit ? espejos?.listos ?? 0 : 0; luzDe.a.numbers.set(nubes.numeros, 68); d.queue.writeBuffer(luzDe.a.params, 68 * 4, nubes.numeros as BufferSource); } this.pinta(enc, i); espejos?.pinta(R, enc, i); }); if (SITIO.mapa) await traeCielo(R);
  }

  private pinta(enc: GPUCommandEncoder, i: FrameInput) {
    const R = this.R, o = this.opciones, f = this.f, E = this.ejes; if (i.sun <= 0) { if (f[3]) { f[3] = 0; R.gpu.queue.writeBuffer(this.uniforme, 0, f); } return; }
    const D = norm(i.sunDir); if (dot(D, E.d) < 1 - 1e-9 || !this.n) { E.d = D; E.r = norm(cross(Math.abs(D[2]) > .999 ? [0, 1, 0] : [0, 0, 1], D)); E.u = cross(D, E.r); this.hecho.fill(false); } if (i.cut) this.hecho.fill(false); this.n++;
    const c = i.camera, z = [-c[8], -c[9], -c[10]], l = Math.hypot(z[0], z[1]), h = l > .05 ? [z[0] / l, z[1] / l] : [0, 0], suelo = i.car[14], ante = Math.max(0, (i.car[12] - c[12]) * h[0] + (i.car[13] - c[13]) * h[1]), seno = Math.max(.05, D[2]), cot = Math.sqrt(1 - Math.min(1, seno * seno)) / seno;
    for (let k = 0; k < MAPAS; k++) {
      // el centro va por delante de la camara; con el coche lejos (tomas desde la calle), hasta el coche
      const m = o.medios[k], lejos = Math.max(m * .72, i.cockpit ? 0 : ante - m * .3), P: Vec3 = [c[12] + h[0] * lejos, c[13] + h[1] * lejos, suelo], punto = 2 * m / LADO, x = Math.round(dot(P, E.r) / punto) * punto, y = Math.round(dot(P, E.u) / punto) * punto, q = this.centro[k], se_va = !q || Math.max(Math.abs(x - q[0]), Math.abs(y - q[1])) > m * .07;
      if (this.hecho[k] && !se_va && this.n % o.cada[k] !== o.turno[k]) continue;
      const w = dot(P, D), arriba = Math.ceil((w + m * 1.42 * cot + o.alto / seno) / 4) * 4, fondo = Math.ceil((2 * m * 1.42 * cot + (o.alto + o.hondo) / seno) / 4 + 1) * 4, abajo = arriba - fondo, cam = mat4.create(), s = mat4.create(), V = this.vistas[k]; this.centro[k] = [x, y]; this.hecho[k] = true;
      for (let e = 0; e < 3; e++) { cam[e] = E.r[e]; cam[4 + e] = E.u[e]; cam[8 + e] = D[e]; cam[12 + e] = E.r[e] * x + E.u[e] * y + D[e] * w; s[e * 4] = E.r[e] / m; s[e * 4 + 1] = E.u[e] / m; s[e * 4 + 2] = D[e] / fondo; } s[14] = (w - abajo) / fondo;
      V.data.set(cam, { tanX: 1, tanY: 1, near: .1 }, LADO, LADO, 0, 0, 3, i.lodScale, null, s); R.writeView(V.slot); f.set([x, y, m, arriba], 12 + k * 4); f[28 + k] = fondo;
      R.encodeView(enc, V, null, this.borrador.createView()); enc.copyTextureToTexture({ texture: this.borrador }, { texture: this.mapas, origin: [0, 0, k] }, [LADO, LADO, 1]);
    }
    const hay = R.car.car.sets.size > 0; if (hay) { const p = enc.beginRenderPass({ label: 'sombra del coche, mitad', colorAttachments: [], depthStencilAttachment: { view: this.mapas.createView({ dimension: '2d', baseArrayLayer: COCHE, arrayLayerCount: 1 }), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'store' } }); p.setViewport(0, 0, COCHE_LADO, COCHE_LADO, 0, 1); p.setScissorRect(0, 0, COCHE_LADO, COCHE_LADO); p.setPipeline(this.pipe); p.setBindGroup(0, this.grupo); p.draw(3); p.end(); }
    f.set([...E.r, MAPAS, ...E.u, 2 / LADO, ...D, Math.tan(.2665 * RAD)], 0); f.set(this.delCoche(D, i.car), 32); f.set([CAR.half * 2, CAR.far - CAR.near, hay ? 1 : 0, COCHE_LADO / LADO], 48); R.gpu.queue.writeBuffer(this.uniforme, 0, f);
  }
  /** Del mundo al mapa del coche. */
  private delCoche(D: Vec3, c: Mat4): Mat4 {
    const l = [0, 1, 2].map(k => D[0] * c[k * 4] + D[1] * c[k * 4 + 1] + D[2] * c[k * 4 + 2]), cam = mat4.lookAlong(mat4.create(), [CAR.at[0] + l[0] * CAR.from, CAR.at[1] + l[1] * CAR.from, CAR.at[2] + l[2] * CAR.from], [-l[0], -l[1], -l[2]], [0, 0, 1]), h = CAR.half;
    return mat4.mul(mat4.create(), mat4.mul(mat4.create(), mat4.ortho(mat4.create(), -h, h, -h, h, CAR.near, CAR.far), mat4.invRigid(mat4.create(), cam)), mat4.invRigid(mat4.create(), c));
  }
}
