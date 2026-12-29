/** El mar: un plano de agua con su orilla. La malla la hace tu-barrio/mundo/haz_mar.py (mar.pack: x, y y metros hasta la orilla); el agua, wgsl/mar.wgsl. El suelo de las teselas se mete por debajo, asi que la linea de la orilla sale sola. */
import { shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { loadPack } from '../core/pack';
import { HDR, depthState, entry, layoutOf } from '../render/layouts';
import type { WorldPart, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED } from '../render/shared';
import { SITIO } from './sitio';
import codigo from './wgsl/mar.wgsl?raw';

export class Mar implements WorldPart {
  readonly name = 'mar'; ready = false; private pipe!: GPURenderPipeline; private grupo!: GPUBindGroup; private vb!: GPUBuffer; private ib!: GPUBuffer; private n = 0; /** x0, y0, x1, y1 */ private caja = [0, 0, 0, 0];
  constructor(private R: Renderer) {}

  async load(_: Loader) {
    const d = this.R.gpu.device, p = await loadPack<{ nivel: number; caja: number[]; tris: number }>(SITIO.base + 'mar.pack').catch(() => null); if (!p) return;      // un barrio sin mar
    const [v, i] = await Promise.all([p.bytes('vb'), p.bytes('ib')]), sube = (b: Uint8Array, usage: number, label: string) => { const q = d.createBuffer({ size: b.byteLength + 3 & ~3, usage: usage | GPUBufferUsage.COPY_DST, label }); d.queue.writeBuffer(q, 0, b as BufferSource); return q; };
    this.vb = sube(v, GPUBufferUsage.VERTEX, 'mar'); this.ib = sube(i, GPUBufferUsage.INDEX, 'mar'); this.n = i.byteLength / 4; this.caja = p.meta.caja;
    const capa = layoutOf(this.R.gpu, 'mar', [entry.uni(0)]), u = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'mar' }); d.queue.writeBuffer(u, 0, new Float32Array([p.meta.nivel, 0, 0, 0])); this.grupo = d.createBindGroup({ layout: capa, entries: [{ binding: 0, resource: { buffer: u } }] });
    const module = shader(d, SHARED + '\n' + codigo, 'mar'); this.pipe = await d.createRenderPipelineAsync({ label: 'mar', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, capa] }), vertex: { module, entryPoint: 'mar_vs', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] }, fragment: { module, entryPoint: 'mar_fs', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: depthState() }); this.ready = true;
  }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    if (!this.ready || v.target === 'shadow') return; const f = v.data.f, [a, b, c, e] = this.caja, x = Math.max(a - f[64], f[64] - c, 0), y = Math.max(b - f[65], f[65] - e, 0); if (Math.hypot(x, y) > Math.min(v.far, 6000)) return;
    p.setPipeline(this.pipe); p.setBindGroup(1, this.grupo); p.setVertexBuffer(0, this.vb); p.setIndexBuffer(this.ib, 'uint32'); p.drawIndexed(this.n);
  }
}
