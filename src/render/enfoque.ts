/** Desenfoque de una lente de verdad (wgsl/enfoque.wgsl), para las tomas de fuera: presentacion, repeticion, menu y foto. Conduciendo no se usa: ahi hay que verlo todo. */
import { FULLSCREEN, shader, target } from '../core/gpu';
import { HDR, VIEW_BYTES, entry, layoutOf } from './layouts';
import type { Renderer } from './renderer';
import { SHARED } from './shared';
import { Tubos } from './tubos';
import code from './wgsl/enfoque.wgsl?raw';

/** Metros hasta lo que se ve nitido, y numero f del diafragma. La distancia focal sale de lo abierta que esta la imagen, sobre una pelicula de 36 x 20,25 mm. */
export interface Lente { foco: number; f: number }
const BLOQUE = 16, MAYOR = .024, PUNTOS = 54;

export class Enfoque {
  private layout: GPUBindGroupLayout; private tubos: Tubos; private receta: (n: string) => GPURenderPipelineDescriptor; private buf: GPUBuffer; private a!: GPUTexture; private b!: GPUTexture; private W = 0; private H = 0; private grupos: GPUBindGroup[] = []; private de: GPUTexture | null = null;
  constructor(private R: Renderer) {
    const d = R.gpu.device, { tex, uni } = entry, F = 2; this.tubos = new Tubos(d); this.layout = layoutOf(R.gpu, 'enfoque', [tex(0, 'float', '2d', F), tex(1, 'float', '2d', F), uni(2, false, F), tex(3, 'float', '2d', F)]); this.buf = d.createBuffer({ size: 32, usage: 72, label: 'enfoque' });
    const module = shader(d, `${SHARED}\n${FULLSCREEN}\n${code}`, 'enfoque'), layout = d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, this.layout] }); this.receta = n => ({ label: n, layout, vertex: { module, entryPoint: 'fs_vertex' }, fragment: { module, entryPoint: n, targets: [{ format: HDR }] } });
  }
  /** Encarga sus tres tuberías a la vez, sin parar el dibujo. */
  adelanta(): Promise<void>[] { return ['enfoque_bloque', 'enfoque_reparte', 'enfoque'].map(n => this.tubos.pide(n, () => this.receta(n))); }
  /** color con sus niveles y motion.z = distancia -> out. */
  encode(enc: GPUCommandEncoder, color: GPUTexture, motion: GPUTexture, out: GPUTexture, l: Lente, tanY: number): GPUTexture {
    const R = this.R, d = R.gpu.device, W = color.width, H = color.height, una = (t: GPUTexture) => t.createView({ baseMipLevel: 0, mipLevelCount: 1 });
    if (W !== this.W || H !== this.H || this.de !== color) {
      this.W = W; this.H = H; this.de = color; this.a?.destroy(); this.b?.destroy(); const w = Math.ceil(W / BLOQUE), h = Math.ceil(H / BLOQUE); this.a = target(d, { w, h, format: HDR, label: 'enfoque: bloques' }); this.b = target(d, { w, h, format: HDR, label: 'enfoque: vecinos' });
      this.grupos = [R.white, this.a, this.b].map(b => d.createBindGroup({ layout: this.layout, label: 'enfoque', entries: [{ binding: 0, resource: color.createView() }, { binding: 1, resource: una(motion) }, { binding: 2, resource: { buffer: this.buf } }, { binding: 3, resource: una(b) }] }));
    }
    const mm = 10.125 / tanY, radio = .5 * H * mm * mm / (l.f * 20.25) / 1000; d.queue.writeBuffer(this.buf, 0, new Float32Array([W, H, 1 / W, 1 / H, radio, 1 / l.foco, MAYOR * H, PUNTOS]));
    const pasa = (n: string, to: GPUTexture, g: number) => { const p = enc.beginRenderPass({ label: n, colorAttachments: [{ view: una(to), loadOp: 'clear', storeOp: 'store' }], timestampWrites: R.timer.pass('enfoque') }); p.setPipeline(this.tubos.da(n, () => this.receta(n))); p.setBindGroup(0, R.group, [R.main.slot * VIEW_BYTES]); p.setBindGroup(1, this.grupos[g]); p.draw(3); p.end(); };
    pasa('enfoque_bloque', this.a, 0); pasa('enfoque_reparte', this.b, 1); pasa('enfoque', out, 2); return out;
  }
}
