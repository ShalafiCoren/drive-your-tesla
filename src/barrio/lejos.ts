/** Lo que se ve mas alla de las teselas cargadas: terreno con su foto, casas en cajas, arboles, islas, La Manga y sierras. Lo prepara tu-barrio/mundo/haz_lejos.py (lejos.pack, lejos.webp); se pinta con wgsl/lejos.wgsl, solo en la vista principal. */
import { bufferOf, shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { loadPack } from '../core/pack';
import { depthState, HDR, layoutOf } from '../render/layouts';
import type { FrameInput, WorldPart, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED } from '../render/shared';
import { SITIO } from './sitio';
import codigo from './wgsl/lejos.wgsl?raw';

/** x0, y0, x1, y1, lo mas alto, primera, cuantas, y su tesela: si esta cargada, el trozo no se pinta */
type Trozo = [number, number, number, number, number, number, number, string | null];
interface Meta { x0: number; y0: number; paso: number; nx: number; ny: number; casas: Trozo[]; bosques: Trozo[] }
const PLANOS = 92;

export class Lejos implements WorldPart {
  readonly name = 'lejos'; ready = false; private m!: Meta; private grupo!: GPUBindGroup; private pipes: GPURenderPipeline[] = []; private vb!: GPUBuffer; private ib!: GPUBuffer; private n = 0; private bits!: GPUBuffer; private antes = ''; private hay = new Set<string>();
  constructor(private R: Renderer) {}

  async load(_: Loader) {
    const d = this.R.gpu.device, p = await loadPack<Meta>(SITIO.base + 'lejos.pack').catch(() => null), r = p && await fetch(SITIO.base + 'lejos.webp').catch(() => null); if (!p || !r?.ok) return;      // un barrio sin lejos
    const U = GPUBufferUsage, S = GPUShaderStage, m = this.m = p.meta, [alto, cajas, arboles, malla, indices] = await Promise.all(['alto', 'cajas', 'arboles', 'malla', 'indices'].map(k => p.bytes(k))), foto = await this.R.textures.image(new Uint8Array(await r.arrayBuffer()), { kind: 'color', compress: true, label: 'lejos' });
    this.vb = bufferOf(d, malla, U.VERTEX, 'lejos malla'); this.ib = bufferOf(d, indices, U.INDEX, 'lejos indices'); this.n = indices.byteLength / 4; this.bits = d.createBuffer({ size: 512, usage: U.STORAGE | U.COPY_DST, label: 'lejos teselas' });
    const ve = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }), capa = layoutOf(this.R.gpu, 'lejos', [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: {} }, ve(1), ve(2), ve(3), ve(4), { binding: 5, visibility: S.FRAGMENT, texture: {} }, { binding: 6, visibility: S.FRAGMENT, sampler: {} }]);
    this.grupo = d.createBindGroup({ layout: capa, label: 'lejos', entries: [{ buffer: bufferOf(d, new Float32Array([m.x0, m.y0, m.paso, m.nx]), U.UNIFORM, 'lejos') }, ...[alto, cajas, arboles].map((b, k) => ({ buffer: bufferOf(d, b, U.STORAGE, 'lejos ' + k) })), { buffer: this.bits }, foto.createView(), d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 })].map((resource, binding) => ({ binding, resource })) });
    const module = shader(d, SHARED + '\n' + codigo, 'lejos'), layout = d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, capa] }), suelta: GPUVertexBufferLayout = { arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'unorm8x4' }] };
    this.pipes = await Promise.all(['caja', 'arbol', 'malla', 'suelo'].map(k => d.createRenderPipelineAsync({ label: 'lejos: ' + k, layout, vertex: { module, entryPoint: k + '_vs', buffers: k === 'malla' ? [suelta] : [] }, fragment: { module, entryPoint: k + '_fs', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: k === 'caja' ? 'back' : 'none' }, depthStencil: depthState() }))); this.ready = true;
  }
  /** Que teselas hay cargadas, de las de cerca y de las del anillo: donde hay una, lo de lejos se quita. */
  prepare(_: FrameInput) {
    if (!this.ready) return; const hay = this.hay; hay.clear(); for (const n of ['barrio', 'anillo']) { const b = this.R.parts.find(q => q.name === n) as unknown as { teselas: ReadonlyMap<string, unknown> } | undefined; if (b) for (const k of b.teselas.keys()) hay.add(k); } const k = [...hay].join(' '); if (k === this.antes) return; this.antes = k;
    const f = new Uint32Array(128); for (const t of hay) { const [x, y] = t.split('_').map(Number), i = x + 32, j = y + 32; if (i >= 0 && i < 64 && j >= 0 && j < 64) f[j * 2 + (i >> 5)] |= 1 << (i & 31); } this.R.gpu.queue.writeBuffer(this.bits, 0, f);
  }
  private trozos(p: GPURenderPassEncoder, l: Trozo[], puntos: number, f: Float32Array) {
    for (const [x0, y0, x1, y1, z1, n0, n, t] of l) {
      if (t && this.hay.has(t)) continue; const lx = x0 - f[64], ly = y0 - f[65], lz = -3 - f[66], hx = x1 - f[64], hy = y1 - f[65], hz = z1 - f[66]; let fuera = false;
      for (let e = PLANOS; e < PLANOS + 16 && !fuera; e += 4) fuera = (f[e] > 0 ? hx : lx) * f[e] + (f[e + 1] > 0 ? hy : ly) * f[e + 1] + (f[e + 2] > 0 ? hz : lz) * f[e + 2] + f[e + 3] < 0; if (!fuera) p.draw(puntos, n, 0, n0);
    }
  }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    if (!this.ready || v.target !== 'main') return; const [caja, arbol, malla, suelo] = this.pipes, f = v.data.f, m = this.m; p.setBindGroup(1, this.grupo);
    p.setPipeline(caja); this.trozos(p, m.casas, 42, f); p.setPipeline(arbol); this.trozos(p, m.bosques, 6, f);
    p.setPipeline(malla); p.setVertexBuffer(0, this.vb); p.setIndexBuffer(this.ib, 'uint32'); p.drawIndexed(this.n); p.setPipeline(suelo); p.draw(6, (m.nx - 1) * (m.ny - 1));
  }
}
