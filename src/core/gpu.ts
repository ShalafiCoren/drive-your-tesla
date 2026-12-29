/** WebGPU device, small helpers and the timer for the passes. */

export class Unsupported extends Error {}

export interface Gpu { device: GPUDevice; queue: GPUQueue; adapter: GPUAdapter; bc: boolean; timestamps: boolean; canvasFormat: GPUTextureFormat; name: string; /** Va justa: la integrada en el procesador, la de un móvil, o cualquiera que ya se haya parado una vez. Cada imagen le llega en trozos cortos y de una en una, y se empieza por lo más bajo */ floja?: boolean; /** Nada de lo que cuelga a algunos controladores: ni dibujos indirectos ni texturas comprimidas copiadas desde memoria. Las flojas, y cualquiera de Intel, sea cual sea su controlador. Las dos cosas las dice App.load() nada más pedir la tarjeta */ delicada?: boolean }

export async function initGpu(onLost: (reason: string) => void): Promise<Gpu> {
  if (!('gpu' in navigator)) throw new Unsupported('Este navegador no tiene WebGPU.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) ?? await navigator.gpu.requestAdapter();
  if (!adapter) throw new Unsupported('No se ha encontrado ninguna tarjeta gráfica que valga para WebGPU.');
  const need: GPUFeatureName[] = ['indirect-first-instance'], want: GPUFeatureName[] = ['texture-compression-bc', 'timestamp-query', 'float32-filterable', 'shader-f16', 'rg11b10ufloat-renderable', 'subgroups' as GPUFeatureName];
  for (const f of need) if (!adapter.features.has(f)) throw new Unsupported(`Al controlador de la tarjeta gráfica le falta «${f}».`);
  const l = adapter.limits, up = (v: number, max: number) => Math.min(v, max);
  const requiredLimits: Record<string, number> = {
    maxTextureDimension2D: up(l.maxTextureDimension2D, 16384), maxBufferSize: up(l.maxBufferSize, 1 << 30), maxStorageBufferBindingSize: up(l.maxStorageBufferBindingSize, 1 << 30), maxStorageBuffersPerShaderStage: up(l.maxStorageBuffersPerShaderStage, 10),
    maxSampledTexturesPerShaderStage: up(l.maxSampledTexturesPerShaderStage, 48), maxColorAttachmentBytesPerSample: up(l.maxColorAttachmentBytesPerSample, 64), maxBindingsPerBindGroup: up(l.maxBindingsPerBindGroup, 1000),
    maxComputeWorkgroupStorageSize: up(l.maxComputeWorkgroupStorageSize, 32768), maxComputeInvocationsPerWorkgroup: up(l.maxComputeInvocationsPerWorkgroup, 512), maxInterStageShaderVariables: up(l.maxInterStageShaderVariables, 28),
  };
  if (l.maxSampledTexturesPerShaderStage < 32) throw new Unsupported('La tarjeta gráfica deja usar muy pocas texturas a la vez.');
  const features = [...need, ...want.filter(f => adapter.features.has(f))];
  const device = await adapter.requestDevice({ requiredFeatures: features, requiredLimits });
  device.lost.then(i => { if (i.reason !== 'destroyed') onLost(i.message); });
  device.addEventListener('uncapturederror', e => { const m = (e as GPUUncapturedErrorEvent).error.message; if (errors++ < 12) console.error('GPU:', m); });
  return { device, queue: device.queue, adapter, bc: device.features.has('texture-compression-bc'), timestamps: device.features.has('timestamp-query'), canvasFormat: navigator.gpu.getPreferredCanvasFormat(), name: `${adapter.info.vendor} ${adapter.info.architecture} ${adapter.info.description}`.trim() };
}
let errors = 0;

/** Buffer with data in it. */
export function bufferOf(d: GPUDevice, data: ArrayBufferView, usage: number, label = ''): GPUBuffer {
  const b = d.createBuffer({ size: Math.max(16, (data.byteLength + 3) & ~3), usage: usage | GPUBufferUsage.COPY_DST, mappedAtCreation: true, label });
  new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); b.unmap(); return b;
}

/** Lo mismo que bufferOf, a trozos de un mega: uno cada vez que `turno` deja pasar. */
export async function bufferPoco(d: GPUDevice, data: Uint8Array, usage: number, label: string, turno: () => Promise<void>): Promise<GPUBuffer> {
  const n = data.byteLength & ~3, b = d.createBuffer({ size: Math.max(16, (data.byteLength + 3) & ~3), usage: usage | GPUBufferUsage.COPY_DST, label }), PASO = 1 << 20;
  for (let i = 0; i < n; i += PASO) { await turno(); d.queue.writeBuffer(b, i, data as BufferSource, i, Math.min(PASO, n - i)); } if (n < data.byteLength) { const z = new Uint8Array(4); z.set(data.subarray(n)); d.queue.writeBuffer(b, n, z); } return b;
}

export interface TargetDesc { w: number; h: number; format: GPUTextureFormat; usage?: number; mips?: number; layers?: number; label?: string }
export function target(d: GPUDevice, t: TargetDesc): GPUTexture {
  return d.createTexture({ size: [Math.max(1, t.w), Math.max(1, t.h), t.layers ?? 1], format: t.format, mipLevelCount: t.mips ?? 1, usage: t.usage ?? (GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING), label: t.label });
}

/** Shader module; compile errors are printed with the source lines around them. */
export function shader(d: GPUDevice, code: string, label: string): GPUShaderModule {
  const m = d.createShaderModule({ code, label });
  m.getCompilationInfo().then(i => { for (const e of i.messages) if (e.type === 'error') { const l = code.split('\n'); console.error(`WGSL ${label}:${e.lineNum}:${e.linePos} ${e.message}\n${l.slice(Math.max(0, e.lineNum - 3), e.lineNum + 2).map((x, k) => `${Math.max(0, e.lineNum - 3) + k + 1}| ${x}`).join('\n')}`); } });
  return m;
}

/** Vertex shader of a triangle that covers the picture; uv has its origin at the top left. */
export const FULLSCREEN = /* wgsl */`
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fs_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
`;

/** Times of the passes, averaged over some frames. */
export class Timer {
  readonly ms: Record<string, number> = {};
  /** lo que tardó el envío más largo de la última imagen medida */ peor = 0;
  private set: GPUQuerySet | null = null; private buf!: GPUBuffer; private free: GPUBuffer[] = []; private names: string[] = []; private on: boolean; /** dónde acaba cada envío, si la imagen va en varios */ private cortes: number[] = [];
  constructor(private gpu: Gpu, private max = 48) {
    this.on = gpu.timestamps; if (!this.on) return; const d = gpu.device;
    this.set = d.createQuerySet({ type: 'timestamp', count: max * 2 }); this.buf = d.createBuffer({ size: max * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    for (let i = 0; i < 4; i++) this.free.push(d.createBuffer({ size: max * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
  }
  begin() { this.names = []; this.cortes = []; }
  /** Aquí acaba un envío. fuera = pasadas ya apuntadas que son del siguiente. Lo que tarda la imagen es la suma de sus envíos, sin los ratos en que la tarjeta estaba con otra cosa entre uno y otro. */
  corta(fuera = 0) { this.cortes.push(this.names.length - fuera); }
  /** Put into `timestampWrites` of a pass descriptor. */
  pass(name: string): GPURenderPassTimestampWrites | undefined {
    if (!this.on || this.names.length >= this.max) return undefined; const i = this.names.length; this.names.push(name); return { querySet: this.set!, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 };
  }
  /** Call before finish(); returns a function to call after submit(). */
  end(enc: GPUCommandEncoder): () => void {
    if (!this.on || !this.names.length || !this.free.length) return () => {};
    const names = this.names, cortes = [...this.cortes, names.length], b = this.free.pop()!, n = names.length * 16; enc.resolveQuerySet(this.set!, 0, names.length * 2, this.buf, 0); enc.copyBufferToBuffer(this.buf, 0, b, 0, n);
    return () => { b.mapAsync(GPUMapMode.READ, 0, n).then(() => {
      const q = new BigInt64Array(b.getMappedRange(0, n)), sum: Record<string, number> = {}; let de = 0, todo = 0, peor = 0;
      names.forEach((k, i) => { const t = Number(q[i * 2 + 1] - q[i * 2]) / 1e6; if (t >= 0 && t < 1000) sum[k] = (sum[k] ?? 0) + t; });
      for (const a of cortes) { if (a <= de) continue; let lo = q[de * 2], hi = q[de * 2 + 1]; for (let i = de; i < a; i++) { if (q[i * 2] < lo) lo = q[i * 2]; if (q[i * 2 + 1] > hi) hi = q[i * 2 + 1]; } const t = Number(hi - lo) / 1e6; todo += t; peor = Math.max(peor, t); de = a; }
      sum['(gpu)'] = todo; this.peor = peor; for (const k in sum) this.ms[k] = this.ms[k] === undefined ? sum[k] : this.ms[k] * .92 + sum[k] * .08; b.unmap(); this.free.push(b);
    }).catch(() => {}); };
  }
}

/** Una imagen en varios envíos. Se usa como un GPUCommandEncoder, pero cuando lo apuntado pasa de `tope` milisegundos (según lo que ha tardado cada pasada en las últimas imágenes) cierra ese trozo y abre otro. Se mandan todos al final, uno detrás de otro: así lo que se escribe mientras se apunta llega antes que el primero, igual que con un envío solo.
 *  Mientras dura un envío, la pantalla del ordenador no puede moverse; y si dura dos segundos, Windows reinicia la tarjeta. */
export class Trozos {
  private hechos: GPUCommandBuffer[] = []; private enc: GPUCommandEncoder; private van = 0;
  constructor(private gpu: Gpu, private reloj: Timer, private tope = 12) { this.enc = gpu.device.createCommandEncoder(); }
  /** la primera vez no se sabe lo que tarda una pasada: se supone un tercio del tope */
  private paso(o: GPURenderPassDescriptor | GPUComputePassDescriptor) { const c = this.reloj.ms[o.label ?? ''] ?? this.tope / 3; if (this.van && this.van + c > this.tope) { this.hechos.push(this.enc.finish()); this.reloj.corta(o.timestampWrites ? 1 : 0); this.enc = this.gpu.device.createCommandEncoder(); this.van = 0; } this.van += c; }
  beginRenderPass(o: GPURenderPassDescriptor) { this.paso(o); return this.enc.beginRenderPass(o); }
  beginComputePass(o: GPUComputePassDescriptor = {}) { this.paso(o); return this.enc.beginComputePass(o); }
  copyBufferToBuffer(...a: any[]) { (this.enc as any).copyBufferToBuffer(...a); }
  copyBufferToTexture(...a: Parameters<GPUCommandEncoder['copyBufferToTexture']>) { this.enc.copyBufferToTexture(...a); }
  copyTextureToBuffer(...a: Parameters<GPUCommandEncoder['copyTextureToBuffer']>) { this.enc.copyTextureToBuffer(...a); }
  copyTextureToTexture(...a: Parameters<GPUCommandEncoder['copyTextureToTexture']>) { this.enc.copyTextureToTexture(...a); }
  clearBuffer(...a: Parameters<GPUCommandEncoder['clearBuffer']>) { this.enc.clearBuffer(...a); }
  resolveQuerySet(...a: Parameters<GPUCommandEncoder['resolveQuerySet']>) { this.enc.resolveQuerySet(...a); }
  /** Lo que queda, cerrado; y todo a la tarjeta. */
  manda() { for (const c of [...this.hechos, this.enc.finish()]) this.gpu.queue.submit([c]); }
}
