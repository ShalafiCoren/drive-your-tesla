/** La ciudad: asfalto, aceras, fachadas, farolas, barreras y agua. Datos: pipeline/ciudad (malla.py, luz.py, letreros.py). Ocupa el sitio de ground.ts y props.ts de RallyBench y sigue su forma. */
import type { Loader } from '../core/loader';
import { bufferOf, shader } from '../core/gpu';
import { depthState, entry, layoutOf } from '../render/layouts';
import type { Renderer } from '../render/renderer';
import { conEspejos, type FrameInput, type WorldPart, type WorldView } from '../render/parts';
import { SHARED_GROUND } from '../render/shared';
import { rgb9e5 } from '../render/ambient';
import { trackTexture } from '../render/outside_tracks';
import rings from '../rain/rings.wgsl?raw';
import comun from './wgsl/suelo_comun.wgsl?raw';
import calzada from './wgsl/calzada.wgsl?raw';
import acera from './wgsl/acera.wgsl?raw';
import fachada from './wgsl/fachada.wgsl?raw';
import objetos from './wgsl/objetos.wgsl?raw';

export const CIUDAD_CODE = [rings, comun, calzada, acera, fachada, objetos].join('\n');

type Clase = 'calzada' | 'acera' | 'fachada' | 'objeto' | 'reja' | 'sombra' | 'luz' | 'agua';
interface Trozo { clase: Clase; first: number; count: number; id: number; lejos: number; lo: [number, number, number]; hi: [number, number, number] }
interface CiudadMeta { draws: Trozo[]; atlas: [number, number] }
interface TexInfo { file: string; layers: number; srgb: boolean; compress?: boolean }
/** Lo que pinta una vista, de cerca a lejos. Las entradas se reusan. */
class Lista { q: { t: Trozo; d: number }[] = []; n = 0; add(t: Trozo, d: number) { const e = this.q[this.n++] ??= { t, d }; e.t = t; e.d = d; } ordena() { const a = this.q; for (let i = 1; i < this.n; i++) { const e = a[i]; let k = i - 1; while (k >= 0 && a[k].d > e.d) { a[k + 1] = a[k]; k--; } a[k + 1] = e; } } }

const PLANOS = 92, A = (format: GPUVertexFormat, offset: number, shaderLocation: number): GPUVertexAttribute => ({ format, offset, shaderLocation });
const VERTICE: GPUVertexBufferLayout = { arrayStride: 32, attributes: [A('float32x3', 0, 0), A('snorm16x2', 12, 1), A('float32x2', 16, 2), A('unorm16x2', 24, 3), A('unorm8x4', 28, 4)] };
/** Las manchas de contacto multiplican lo que ya hay. */
const OSCURECE: GPUBlendState = { color: { srcFactor: 'zero', dstFactor: 'src', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
/** Orden de pintado: primero lo que tapa. */
const ORDEN: Clase[] = ['objeto', 'fachada', 'acera', 'calzada', 'sombra', 'reja', 'luz', 'agua'];
/** Lo que no se pinta en cada vista: en el espejo del suelo sobra el propio suelo; las luces van alli y en el cubo como puntos. */
const SOBRA: Record<string, Clase[]> = { main: [], mirror: ['calzada', 'agua', 'sombra'], cube: ['luz', 'reja', 'sombra'], shadow: ['calzada', 'acera', 'luz', 'agua', 'sombra'] };

export class Ciudad implements WorldPart {
  readonly name = 'ciudad'; readonly layout: GPUBindGroupLayout; readonly module: GPUShaderModule; group!: GPUBindGroup; ready = false; triangles = 0;
  /** milimetros de agua de mas (o de menos) en el suelo */ agua = 0; /** vistas de diagnostico de la calzada */ depura = 0;
  /** largo de la vuelta: para las huellas de los neumaticos */ vuelta = 1e9;
  private vb!: GPUBuffer; private ib!: GPUBuffer; private trozos: Record<Clase, Trozo[]> = { calzada: [], acera: [], fachada: [], objeto: [], reja: [], sombra: [], luz: [], agua: [] }; private listas = new Map<WorldView, Record<Clase, Lista>>(); private pipes = new Map<string, GPURenderPipeline>(); private uni: GPUBuffer; private datos = new Float32Array(8); private luces = 0;

  constructor(private R: Renderer) {
    const { tex, smp, sto, uni } = entry, F = 2, V = 1; this.uni = R.gpu.device.createBuffer({ size: 32, usage: 72, label: 'ciudad' });
    this.layout = layoutOf(R.gpu, 'ciudad', [{ ...smp(0), visibility: F }, { ...smp(1), visibility: F }, tex(2, 'float', '2d', F), tex(3, 'float', '2d', F), tex(4, 'float', '2d', F), tex(5, 'float', '2d-array', F), tex(6, 'float', '2d-array', F), tex(7, 'float', '2d-array', F), sto(8), sto(9, F), tex(10, 'float', '2d', F), tex(11, 'float', '2d', F), tex(12, 'float', '2d-array', F), uni(13), sto(14, V), tex(15, 'float', '2d-array', F), tex(16, 'float', '2d-array', F), tex(17, 'float', '2d-array', F)]);
    this.module = shader(R.gpu.device, SHARED_GROUND + '\n' + CIUDAD_CODE, 'ciudad');
  }

  async load(loader: Loader) {
    const d = this.R.gpu.device, U = GPUBufferUsage, [c, luz, tex, cuartos] = await Promise.all([loader.pack<CiudadMeta>('ciudad/ciudad.pack'), loader.pack('ciudad/luz.pack'), loader.json<Record<string, TexInfo>>('stage/tex.json'), loader.pack<{ n: number }>('ciudad/interiores.pack')]);
    for (const t of c.meta.draws) this.trozos[t.clase].push(t); this.luces = c.shape('luces')[0];
    const [vb, ib, celdas, tabla, luces, at] = await Promise.all([c.bytes('vb'), c.bytes('ib'), c.get<Float32Array>('celdas'), c.get<Float32Array>('fachadas'), c.get<Float32Array>('luces'), luz.get<Uint32Array>('fachada')]), [ah, aw] = luz.shape('fachada');
    this.vb = bufferOf(d, vb, U.VERTEX, 'ciudad vertices'); this.ib = bufferOf(d, ib, U.INDEX, 'ciudad indices');
    const load = async (k: string) => { const t = tex[k]; return this.R.textures.image(await loader.bytes('stage/' + t.file), { kind: t.srgb ? 'color' : 'data', layers: t.layers, compress: t.compress ?? t.srgb, label: k }); };
    const [ac, an, ck, tc, tn, no] = await Promise.all(['road_agg_c', 'road_agg_n', 'road_crack', 'tile_c', 'tile_n', 'noise'].map(load)), L = (t: GPUTexture) => t.createView({ dimension: '2d-array' });
    const lt = await loader.bytes('ciudad/letreros.png'), bmp = await createImageBitmap(new Blob([lt as BlobPart])), layers = bmp.height / 128, letreros = this.R.textures.source(bmp, { kind: 'gray', layers, label: 'letreros' }); bmp.close();
    const cb = await createImageBitmap(new Blob([await loader.bytes('ciudad/carteles.webp') as BlobPart]), { colorSpaceConversion: 'none' }), carteles = this.R.textures.source(cb, { kind: 'color', layers: cb.height / 472, label: 'carteles' }); cb.close();
    // lo que hay detras de los cristales: fotos y fondos
    const tira = async (k: string) => Promise.all(Array.from({ length: cuartos.meta.n }, (_, i) => cuartos.bytes(k + String(i).padStart(2, '0')))), fotos = await this.R.textures.array([...await tira('c'), ...await tira('s')], { kind: 'color', label: 'cuartos' }), fondos = await this.R.textures.array([...await tira('f'), ...await tira('t')], { kind: 'gray', label: 'fondos' });
    const sampler = (maxAnisotropy: number) => d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy });
    const list: GPUBindingResource[] = [sampler(16), sampler(4), ac.createView(), an.createView(), ck.createView(), L(tc), L(tn), L(no), { buffer: bufferOf(d, celdas, U.STORAGE, 'celdas') }, { buffer: bufferOf(d, tabla, U.STORAGE, 'fachadas') }, trackTexture(this.R.gpu).createView(), rgb9e5(d, '2d', [aw, ah, 1], at, 'luz de las fachadas').createView(), L(letreros), { buffer: this.uni }, { buffer: bufferOf(d, luces, U.STORAGE, 'luces') }, L(fotos), L(fondos), L(carteles)];
    this.group = d.createBindGroup({ layout: this.layout, label: 'ciudad', entries: list.map((resource, binding) => ({ binding, resource })) });
    const hace = conEspejos(this.R.main).flatMap(v => ([...ORDEN, 'punto'] as (Clase | 'punto')[]).filter(k => k === 'punto' ? v.target === 'cube' : !SOBRA[v.target].includes(k)).map(k => [k, v] as const)); await Promise.all(hace.map(async ([k, v]) => this.pipes.set(this.llave(k, v), await d.createRenderPipelineAsync(this.receta(k, v))))); this.ready = true;
  }

  private llave(k: string, v: WorldView) { return `${k} ${v.format} ${v.frontFace} ${v.target}`; }
  private receta(k: Clase | 'punto', v: WorldView): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module, lejos = v.target !== 'main' && (k === 'calzada' || k === 'acera' || k === 'fachada');
    return { label: `${k} ${v.name}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module, entryPoint: (k === 'reja' ? 'objeto' : k) + '_vs', buffers: k === 'punto' ? [] : [VERTICE] }, primitive: { topology: k === 'punto' ? 'triangle-strip' : 'triangle-list', cullMode: k === 'punto' || k === 'luz' || k === 'reja' ? 'none' : 'back', frontFace: v.frontFace }, depthStencil: k === 'sombra' ? { ...depthState(), depthWriteEnabled: false } : depthState(), ...(v.format ? { fragment: { module, entryPoint: k + (lejos ? '_far' : '_fs'), targets: [{ format: v.format, ...(k === 'sombra' ? { blend: OSCURECE } : {}) }] } } : {}) };
  }
  private pipe(k: Clase | 'punto', v: WorldView) { const q = this.llave(k, v); let p = this.pipes.get(q); if (!p) this.pipes.set(q, p = this.R.gpu.device.createRenderPipeline(this.receta(k, v))); return p; }

  prepare(i: FrameInput) { const f = this.datos, s = i.salida; f[0] = s?.[0] ?? 0; f[1] = s?.[1] ?? 0; f[2] = i.time; f[4] = this.vuelta; f[5] = this.agua; f[7] = this.depura; this.R.gpu.queue.writeBuffer(this.uni, 0, f); }

  /** Elige los trozos de una vista: cajas dentro de los planos de la camara y no mas lejos de lo que se distingue. */
  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready) return; let L = this.listas.get(v); if (!L) this.listas.set(v, L = { calzada: new Lista(), acera: new Lista(), fachada: new Lista(), objeto: new Lista(), reja: new Lista(), sombra: new Lista(), luz: new Lista(), agua: new Lista() });
    const f = v.data.f, [cx, cy, cz] = v.data.pos, sobra = SOBRA[v.target], corto = v.target === 'main' ? 1 : .5; let tris = 0;
    for (const k of ORDEN) {
      const l = L[k]; l.n = 0; if (sobra.includes(k)) continue;
      for (const t of this.trozos[k]) {
        const lo = t.lo, hi = t.hi, lx = lo[0] - cx, ly = lo[1] - cy, lz = lo[2] - cz, hx = hi[0] - cx, hy = hi[1] - cy, hz = hi[2] - cz, x = Math.max(lx, -hx, 0), y = Math.max(ly, -hy, 0), z = Math.max(lz, -hz, 0), dist = Math.sqrt(x * x + y * y + z * z); if (dist > Math.min(v.far, t.lejos * corto)) continue;
        let out = false; for (let q = PLANOS; q < PLANOS + 20 && !out; q += 4) out = (f[q] > 0 ? hx : lx) * f[q] + (f[q + 1] > 0 ? hy : ly) * f[q + 1] + (f[q + 2] > 0 ? hz : lz) * f[q + 2] + f[q + 3] < 0; if (out) continue; l.add(t, dist); tris += t.count / 3;
      }
      l.ordena();
    }
    if (v.target === 'main') this.triangles = tris;
  }

  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const L = this.listas.get(v); if (!this.ready || !L) return; pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.group); pass.setVertexBuffer(0, this.vb); pass.setIndexBuffer(this.ib, 'uint32');
    for (const k of ORDEN) { const l = L[k]; if (!l.n) continue; pass.setPipeline(this.pipe(k, v)); for (let i = 0; i < l.n; i++) { const t = l.q[i].t; pass.drawIndexed(t.count, 1, t.first, 0, t.id); } }
    if (v.target === 'cube') { pass.setPipeline(this.pipe('punto', v)); pass.draw(4, this.luces); }
  }
}
