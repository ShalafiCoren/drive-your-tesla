/** Nubes de buen tiempo: cumulos pequenos y sueltos, con su volumen, la base llana y el sol por arriba.
 *  Cada una se pinta una sola vez, marchando por dentro (wgsl/nubes.wgsl), en un panorama de todo el cielo; el cielo lo lee (`nubes` en dia_ambiente.wgsl), asi que salen igual al mirar arriba, en la chapa y en los cristales, y cuestan una lectura por punto.
 *  Hay dos panoramas en la misma lamina: mientras se ve uno se repinta el otro, unas pocas nubes por imagen, donde las han puesto el viento y lo que ha andado el coche; luego se funden, y vuelta a empezar.
 *  Solo importa cosas del motor: dia.ts no puede traer nada que pinte. */
import { shader } from '../core/gpu';
import { reduce, tuboMitad } from './marcas';
import codigo from './wgsl/nubes.wgsl?raw';

/** parte: de cada mil sitios, en cuantos hay nube; viento: metros por segundo hacia donde va (x = este, y = norte); base y alto medio en metros */
export const NUBES = { hay: true, parte: .30, viento: [-5.5, 1.6] as [number, number], base: 820, media: 940, lejos: 12000, celda: 1250, funde: 5, cada: 24, metros: 110 };
const W = 8192, H = 1536, NIVELES = 6, RUIDO = 128, BYTES = (3 + 12) * 16, MAX = 400, POR_IMAGEN = 5, RAD = Math.PI / 180;

const PRUEBA = /[?&]test=1/.test(location.search);
const azar = (i: number, j: number, k: number) => { let x = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647 - 1274126177); x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; x = Math.imul(x, 2246822519); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
/** Grupos y claros: 0 .. 1 con dibujos de unos cuatro kilometros. */
function grupo(x: number, y: number): number { const a = x / 4200, b = y / 4200, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v), q = (p: number, r: number) => azar(p, r, 91); return (q(i, j) * (1 - s) + q(i + 1, j) * s) * (1 - t) + (q(i, j + 1) * (1 - s) + q(i + 1, j + 1) * s) * t; }

/** En que sitio del campo de nubes se empieza: en cada partida, uno distinto; en las fotos de prueba, uno fijo por sitio. */
function salida(x: number, y: number): number[] { const i = Math.round(x / 40), j = Math.round(y / 40); return PRUEBA ? [azar(i, j, 7) * 6e4, azar(i, j, 8) * 6e4] : [Math.random() * 6e4, Math.random() * 6e4]; }

export class Nubes {
  readonly lamina: GPUTexture; /** lo que lee el cielo: cuanto se ha movido todo desde que se pinto cada panorama (x, y, x, y); parte del segundo, altura media, 1 = hay */ readonly numeros = new Float32Array(8);
  private pinta: GPURenderPipeline; private borra: GPURenderPipeline; private mitad: GPURenderPipeline; private uniforme: GPUBuffer; private lista: GPUBuffer; private grupo: GPUBindGroup; private capa: GPUTextureView;
  private P = [0, 0]; private en = [[0, 0], [0, 0]]; private camara: number[] | null = null; private ve = 0; private n = 0; private van = 0; private estado: 'quieta' | 'pinta' | 'funde' = 'quieta'; private mezcla = 0; private pasa = 0; private sol = [0, 0, 1];
  constructor(private d: GPUDevice) {
    const U = GPUTextureUsage, module = shader(d, codigo, 'nubes'), FORMATO: GPUTextureFormat = 'rgba8unorm', suma: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    this.lamina = d.createTexture({ size: [W, H * 2], format: FORMATO, mipLevelCount: NIVELES, usage: U.TEXTURE_BINDING | U.RENDER_ATTACHMENT, label: 'nubes' }); this.capa = this.lamina.createView({ baseMipLevel: 0, mipLevelCount: 1 });
    const ruido = d.createTexture({ size: [RUIDO, RUIDO, RUIDO], dimension: '3d', format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.STORAGE_BINDING, label: 'ruido de nubes' }), hace = d.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'hace' }, label: 'ruido de nubes' }), e = d.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(hace); p.setBindGroup(0, d.createBindGroup({ layout: hace.getBindGroupLayout(0), entries: [{ binding: 0, resource: ruido.createView() }] })); p.dispatchWorkgroups(RUIDO / 4, RUIDO / 4, RUIDO / 4); p.end(); d.queue.submit([e.finish()]);
    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, L = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | F, buffer: { type: 'uniform' } }, { binding: 1, visibility: V | F, buffer: { type: 'read-only-storage' } }, { binding: 2, visibility: F, texture: { viewDimension: '3d' } }, { binding: 3, visibility: F, sampler: {} }] }), layout = d.createPipelineLayout({ bindGroupLayouts: [L] });
    this.pinta = d.createRenderPipeline({ label: 'nubes', layout, vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [{ format: FORMATO, blend: { color: suma, alpha: suma } }] }, primitive: { topology: 'triangle-strip' } }); this.borra = d.createRenderPipeline({ label: 'nubes: borra', layout, vertex: { module, entryPoint: 'todo' }, fragment: { module, entryPoint: 'borra', targets: [{ format: FORMATO }] }, primitive: { topology: 'triangle-strip' } }); this.mitad = tuboMitad(d, FORMATO);
    this.uniforme = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); this.lista = d.createBuffer({ size: BYTES * MAX, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.grupo = d.createBindGroup({ layout: L, entries: [{ binding: 0, resource: { buffer: this.uniforme } }, { binding: 1, resource: { buffer: this.lista } }, { binding: 2, resource: ruido.createView() }, { binding: 3, resource: d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', magFilter: 'linear', minFilter: 'linear' }) }] });
  }
  /** Apunta las nubes que se ven desde P, de la mas lejana a la mas cercana, y prepara el panorama `k`. */
  private apunta(k: number) {
    const o = NUBES, C = o.celda, [px, py] = this.P, i0 = Math.floor((px - o.lejos) / C), i1 = Math.floor((px + o.lejos) / C), j0 = Math.floor((py - o.lejos) / C), j1 = Math.floor((py + o.lejos) / C), Q: { d: number; f: number[] }[] = [], S = this.sol;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const r = (n: number) => azar(i, j, n), x = (i + .5 + (r(1) - .5) * .8) * C, y = (j + .5 + (r(2) - .5) * .8) * C, g = grupo(x, y), dx = x - px, dy = y - py, dh = Math.hypot(dx, dy); if (dh > o.lejos || r(0) > o.parte * Math.min(1.7, Math.max(0, g * 3.4 - 1.05)) * Math.min(1, Math.max(.22, 1.5 - dh / 7000))) continue;      // van en grupos, y entre grupo y grupo el cielo queda limpio. Las lejanas se amontonan en el horizonte: menos
      const base = o.base + (r(3) - .4) * 420; let R = 95 + 190 * r(4) + 640 * r(4) ** 6 + 130 * g * r(4); const D = Math.hypot(dh, base), s = Math.acos((dx * S[0] + dy * S[1] + base * S[2]) / D) / RAD - Math.asin(Math.min(1, R / D)) / RAD; R *= Math.min(1, Math.max(0, (s - 9) / 12)); if (R < 45) continue;      // ninguna tapa el sol
      const giro = (r(5) - .5) * 1.5 + .25, ancho = .36 + .34 * r(6) ** 1.4, alto = .29 + .25 * r(7), n = 6 + Math.floor(r(8) * 6), f = [x, y, base, R * 1.12, Math.cos(giro), Math.sin(giro), ancho, alto, r(9), r(10), r(11), n];
      for (let b = 0; b < 12; b++) { const a = 2 * Math.PI * r(20 + b), q = b === 0 ? .08 : Math.sqrt(r(40 + b)) * .60, bajo = 1 - q / .68, t = (.24 + .26 * bajo) * (.78 + .44 * r(60 + b)); f.push(Math.cos(a) * q, Math.sin(a) * q * ancho, Math.min(alto - t * .62, t * .30 + alto * .55 * bajo * r(80 + b)), t); } Q.push({ d: dh, f });
    }
    Q.sort((a, b) => b.d - a.d); if (Q.length > MAX) Q.splice(0, Q.length - MAX); const F = new Float32Array(Q.length * BYTES / 4); Q.forEach((q, i) => F.set(q.f, i * BYTES / 4)); if (Q.length) this.d.queue.writeBuffer(this.lista, 0, F); this.n = Q.length; this.van = 0; this.en[k] = [px, py]; this.d.queue.writeBuffer(this.uniforme, 0, new Float32Array([px, py, 2, k, ...S, 0]));
  }
  /** Pinta las que tocan. Devuelve si ya estan todas. */
  private sigue(enc: GPUCommandEncoder, k: number, cuantas: number): boolean {
    const p = enc.beginRenderPass({ label: 'nubes', colorAttachments: [{ view: this.capa, loadOp: 'load', storeOp: 'store' }] }); p.setBindGroup(0, this.grupo); p.setViewport(0, 0, W, H * 2, 0, 1); p.setScissorRect(0, k * H, W, H); if (this.van === 0) { p.setPipeline(this.borra); p.draw(4); }
    const n = Math.min(cuantas, this.n - this.van); if (n > 0) { p.setPipeline(this.pinta); p.draw(4, n * 3, 0, this.van * 3); } this.van += n; p.end(); if (this.van < this.n) return false; reduce(this.d, enc, this.lamina, this.mitad); return true;
  }
  /** Todas de golpe: al cargar, o si cambia la hora. */
  entera(sol: ArrayLike<number>) { this.sol = [sol[0], sol[1], sol[2]]; const e = this.d.createCommandEncoder({ label: 'nubes' }); this.apunta(this.ve); this.sigue(e, this.ve, MAX); this.d.queue.submit([e.finish()]); this.estado = 'quieta'; this.pasa = 0; this.numero(); }
  private numero() { const N = this.numeros, P = this.P; N[0] = P[0] - this.en[0][0]; N[1] = P[1] - this.en[0][1]; N[2] = P[0] - this.en[1][0]; N[3] = P[1] - this.en[1][1]; const m = this.mezcla * this.mezcla * (3 - 2 * this.mezcla); N[4] = this.estado === 'funde' ? this.ve ? 1 - m : m : this.ve; N[5] = NUBES.media; N[6] = NUBES.hay ? 1 : 0; }
  /** Una vez por imagen. x, y = la camara en el mundo. */
  anda(enc: GPUCommandEncoder, dt: number, x: number, y: number, sol: ArrayLike<number>) {
    const o = NUBES, c = this.camara, dx = c ? x - c[0] : 0, dy = c ? y - c[1] : 0; this.camara = [x, y]; if (!c || (PRUEBA && Math.hypot(dx, dy) > 30)) { this.P = salida(x, y); this.entera(sol); } else if (Math.abs(sol[0] - this.sol[0]) + Math.abs(sol[1] - this.sol[1]) + Math.abs(sol[2] - this.sol[2]) > .02) this.entera(sol);
    this.P[0] -= o.viento[0] * dt; this.P[1] -= o.viento[1] * dt; if (Math.hypot(dx, dy) < 5) { this.P[0] += dx; this.P[1] += dy; } this.pasa += dt; const otro = 1 - this.ve;
    if (this.estado === 'quieta') { const e = this.en[this.ve]; if (this.pasa > o.cada || Math.hypot(this.P[0] - e[0], this.P[1] - e[1]) > o.metros) { this.apunta(otro); this.estado = 'pinta'; } }
    else if (this.estado === 'pinta') { if (this.sigue(enc, otro, POR_IMAGEN)) { this.estado = 'funde'; this.mezcla = 0; } }
    else { this.mezcla += dt / o.funde; if (this.mezcla >= 1) { this.ve = otro; this.estado = 'quieta'; this.pasa = 0; } } this.numero();
  }
}
