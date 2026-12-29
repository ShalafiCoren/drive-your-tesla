/** Las rayas de la calle, vistas de lejos. De cerca son geometria; de refilon y a treinta metros una raya mide menos que un pixel, y a triangulos sueltos tiembla. Asi que hay laminas con las rayas blancas vistas desde arriba, con todas sus reducciones, pintadas
 *  con la propia malla, y el asfalto las lee donde la geometria ya no llega (suelo_fs, barrio.wgsl): una por tesela (un punto cada 25 cm), y otra fina (cada 8 cm) de 160 m que acompana a la camara. */
import { shader } from '../core/gpu';

const LADO = 1024, NIVELES = 9, FORMATO: GPUTextureFormat = 'r8unorm', FINA = { puntos: 2048, metros: 160, paso: 20 };
interface Malla { vb: GPUBuffer; ib: GPUBuffer; n: number }
const PINTA = `struct U { esquina: vec2f, escala: f32, material: f32 } @group(0) @binding(0) var<uniform> u: U;
struct O { @builtin(position) p: vec4f, @location(0) c: vec4f }
@vertex fn v(@location(0) pos: vec3f, @location(3) col: vec4f, @location(4) ex: vec4u) -> O { var o: O; let q = (pos.xy - u.esquina) * u.escala * 2 - 1; o.p = select(vec4f(2, 2, 2, 1), vec4f(q, .5, 1), f32(ex.x) == u.material); o.c = col; return o; }
@fragment fn f(i: O) -> @location(0) vec4f { if (max(i.c.r, max(i.c.g, i.c.b)) - min(i.c.r, min(i.c.g, i.c.b)) > .25) { discard; } return vec4f(1); }`;
const MITAD = `@group(0) @binding(0) var t: texture_2d<f32>;
@vertex fn v(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2 - 1, f32(i & 2u) * 2 - 1, 0, 1); }
@fragment fn f(@builtin(position) p: vec4f) -> @location(0) vec4f { let q = vec2i(p.xy) * 2; return (textureLoad(t, q, 0) + textureLoad(t, q + vec2i(1, 0), 0) + textureLoad(t, q + vec2i(0, 1), 0) + textureLoad(t, q + vec2i(1, 1), 0)) * .25; }`;

/** Rellena los niveles 1.. de una textura, cada uno media del anterior. */
export function reduce(d: GPUDevice, e: GPUCommandEncoder, t: GPUTexture, pipe: GPURenderPipeline) {
  for (let n = 1; n < t.mipLevelCount; n++) { const v = (q: number) => t.createView({ baseMipLevel: q, mipLevelCount: 1 }), p = e.beginRenderPass({ colorAttachments: [{ view: v(n), loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(pipe); p.setBindGroup(0, d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: v(n - 1) }] })); p.draw(3); p.end(); }
}
export function tuboMitad(d: GPUDevice, format: GPUTextureFormat) { const module = shader(d, MITAD, 'mitad'); return d.createRenderPipeline({ layout: 'auto', label: 'mitad', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: [{ format }] } }); }

/** Una de las laminas del suelo (tu-barrio/mundo/haz_cielo.py): 'campo' o 'calzada'. Si no esta, un punto de `color`. */
const traidas = new Map<string, Promise<GPUTexture>>();
export function laminaSuelo(d: GPUDevice, base: string, nombre: string, color: number[]): Promise<GPUTexture> { const k = base + nombre; let t = traidas.get(k); if (!t) traidas.set(k, t = trae(d, base, nombre, color)); return t; }
async function trae(d: GPUDevice, base: string, nombre: string, color: number[]): Promise<GPUTexture> {
  const w = await fetch(`${base}cielo/${nombre}.webp`, { cache: 'no-cache' }).catch(() => null), source = w?.ok ? await createImageBitmap(await w.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => null) : null, U = GPUTextureUsage;
  const t = d.createTexture({ size: source ? [source.width, source.height] : [1, 1], format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT, label: 'suelo: ' + nombre }); if (source) { d.queue.copyExternalImageToTexture({ source }, { texture: t }, [source.width, source.height]); source.close(); } else d.queue.writeTexture({ texture: t }, new Uint8Array([...color, 255]), { bytesPerRow: 4 }, [1, 1]); return t;
}

export class Marcas {
  private pipe: GPURenderPipeline; private mitad: GPURenderPipeline; private varias = new Map<number, GPUTexture>(); /** la que acompana a la camara, su esquina, y si hay que repintarla aunque no se haya movido */ readonly fina: GPUTexture; private x = NaN; private y = NaN; sucia = true;
  constructor(private d: GPUDevice, vertice: GPUVertexBufferLayout, /** numero del material pintura */ private material: number) {
    const module = shader(d, PINTA, 'marcas'); this.pipe = d.createRenderPipeline({ layout: 'auto', label: 'marcas', vertex: { module, entryPoint: 'v', buffers: [{ ...vertice, attributes: [...vertice.attributes].filter(a => [0, 3, 4].includes(a.shaderLocation)) }] }, primitive: { topology: 'triangle-list' }, multisample: { count: 4 }, fragment: { module, entryPoint: 'f', targets: [{ format: FORMATO }] } }); this.mitad = tuboMitad(d, FORMATO); this.fina = this.nueva('fina', FINA.puntos, 10);
  }
  /** Una lamina vacia; se rellena con `pinta` cuando llega la malla. */
  nueva(label: string, lado = LADO, niveles = NIVELES): GPUTexture { return this.d.createTexture({ size: [lado, lado], format: FORMATO, mipLevelCount: niveles, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, label: 'marcas ' + label }); }
  /** x, y = esquina suroeste; norte arriba, como la foto. */
  pinta(t: GPUTexture, mallas: Malla[], x: number, y: number, lado: number) {
    const d = this.d; let m = this.varias.get(t.width); if (!m) this.varias.set(t.width, m = d.createTexture({ size: [t.width, t.width], format: FORMATO, sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'marcas' })); const u = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(u, 0, new Float32Array([x, y, 1 / lado, this.material]));
    const e = d.createCommandEncoder({ label: 'marcas' }), p = e.beginRenderPass({ colorAttachments: [{ view: m.createView(), resolveTarget: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'discard' }] }); p.setPipeline(this.pipe); p.setBindGroup(0, d.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } }] }));
    for (const q of mallas) { p.setVertexBuffer(0, q.vb); p.setIndexBuffer(q.ib, 'uint32'); p.drawIndexed(q.n); } p.end(); reduce(d, e, t, this.mitad); d.queue.submit([e.finish()]); u.destroy();
  }
  /** Repinta la fina si la camara se ha ido 20 m (siempre de punto en punto: lo que ya se veia no cambia). Devuelve su esquina y 1 / metros, o null si sigue como estaba. */
  sigue(cx: number, cy: number, mallas: (x0: number, y0: number, x1: number, y1: number) => Malla[]): [number, number, number] | null {
    const M = FINA.metros, x = Math.round((cx - M / 2) / FINA.paso) * FINA.paso, y = Math.round((cy - M / 2) / FINA.paso) * FINA.paso; if (!this.sucia && Math.abs(cx - M / 2 - this.x) < FINA.paso && Math.abs(cy - M / 2 - this.y) < FINA.paso) return null; this.sucia = false; this.x = x; this.y = y; this.pinta(this.fina, mallas(x, y, x + M, y + M), x, y, M); return [x, y, 1 / M];
  }
}
