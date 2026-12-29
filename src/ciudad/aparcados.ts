/** Los coches aparcados y los que circulan por la otra calzada de la avenida. Datos: ciudad/aparcados.pack (tres modelos a tres niveles, pipeline/ciudad/aparcados.py) y la lista `aparcados` de ciudad.pack (calle.py). Si el jugador empuja uno, la fisica dice donde esta ahora. */
import type { Loader } from '../core/loader';
import { bufferOf, shader } from '../core/gpu';
import { depthState, entry, layoutOf } from '../render/layouts';
import type { Renderer } from '../render/renderer';
import { conEspejos, type FrameInput, type WorldPart, type WorldView } from '../render/parts';
import { SHARED_GROUND } from '../render/shared';
import codigo from './wgsl/aparcados.wgsl?raw';

export const APARCADOS_CODE = codigo;
interface Modelo { nombre: string; largo: number; ancho: number; batalla: number; delante: number; niveles: [number, number][] }
/** Lo que ha movido un golpe: el orden es el de los primeros coches de la lista. */
export interface Movido { x: number; y: number; yaw: number; moved: boolean }

const PLANOS = 92, VISTAS = 12;
/** El trafico: van hacia el sur por la calzada de al lado, que el circuito no pisa. Dos carriles, en grupos, con las luces puestas. */
const TRAFICO = 24, CARRILES = [{ x: -17.75, v: 11.6 }, { x: -13.9, v: 13.7 }], NORTE = 752, LARGO = 1070;
/** metros hasta los que vale cada nivel, y a partir de los que ya no se pinta, por vista */
const NIVEL = [30, 85, 330];

export class Aparcados implements WorldPart {
  readonly name = 'aparcados'; ready = false; n = 0; /** los que estan quietos; los demas circulan */ quietos = 0; /** sin trafico (paginas de prueba) */ trafico = true;
  /** de quien son los golpes */ movidos: () => readonly Movido[] = () => [];
  private layout: GPUBindGroupLayout; private module: GPUShaderModule; private group!: GPUBindGroup; private vb!: GPUBuffer; private ib!: GPUBuffer; private modelos: Modelo[] = []; private sitios!: Float32Array; private datos!: Float32Array; private bs!: GPUBuffer; private bl!: GPUBuffer; private ids = new Uint32Array(0);
  private vistas = new Map<WorldView, { base: number; draws: { first: number; count: number; de: number; n: number }[] }>(); private pipes = new Map<string, GPURenderPipeline>(); private cambiado = true; private viaje: { carril: number; de: number }[] = []; private charcos!: GPURenderPipeline;

  constructor(private R: Renderer) { const { sto } = entry; this.layout = layoutOf(R.gpu, 'aparcados', [sto(0), sto(1, 1)]); this.module = shader(R.gpu.device, SHARED_GROUND + '\n' + codigo, 'aparcados'); }

  async load(loader: Loader) {
    const d = this.R.gpu.device, U = GPUBufferUsage, [p, c] = await Promise.all([loader.pack<{ modelos: Modelo[] }>('ciudad/aparcados.pack'), loader.pack('ciudad/ciudad.pack')]); this.modelos = p.meta.modelos; const [vb, ib, s] = await Promise.all([p.bytes('vb'), p.bytes('ib'), c.get<Float32Array>('aparcados')]);
    this.vb = bufferOf(d, vb, U.VERTEX, 'aparcados vertices'); this.ib = bufferOf(d, ib, U.INDEX, 'aparcados indices'); const q0 = this.quietos = s.length / 8, S = this.sitios = new Float32Array(s.length + TRAFICO * 8); S.set(s); const az = (k: number) => { const q = Math.sin(k * 127.1 + 11.7) * 43758.5453; return q - Math.floor(q); }, de = [az(1) * 60, az(2) * 60];
    for (let i = 0; i < TRAFICO; i++) { const c = i % 2, o = (q0 + i) * 8; this.viaje.push({ carril: c, de: de[c] }); de[c] += i % 6 < 4 ? 13 + 16 * az(i + 9) : 120 + 130 * az(i + 9); S[o] = CARRILES[c].x + (az(i + 40) - .5) * .5; S[o + 2] = 0; S[o + 3] = Math.PI; S[o + 4] = az(i + 70) < .5 ? 0 : 1; S[o + 5] = [0, 1, 2, 3, 4, 5, 0, 2][Math.floor(az(i + 100) * 8)]; S[o + 6] = az(i + 130); }
    const n = this.n = q0 + TRAFICO; this.datos = new Float32Array(n * 8); this.ids = new Uint32Array(n);
    this.bs = d.createBuffer({ size: Math.max(32, n * 32), usage: U.STORAGE | U.COPY_DST, label: 'aparcados' }); this.bl = d.createBuffer({ size: Math.max(16, n * 4) * VISTAS, usage: U.STORAGE | U.COPY_DST, label: 'aparcados a la vista' });
    this.group = d.createBindGroup({ layout: this.layout, label: 'aparcados', entries: [{ binding: 0, resource: { buffer: this.bs } }, { binding: 1, resource: { buffer: this.bl } }] }); this.coloca(); const v = this.R.main; await Promise.all(conEspejos(v).map(async q => this.pipes.set(this.llave(q), await d.createRenderPipelineAsync(this.receta(q)))));
    const suma = { srcFactor: 'one', dstFactor: 'src-alpha', operation: 'add' } as const; this.charcos = await d.createRenderPipelineAsync({ label: 'luz del trafico en el suelo', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module: this.module, entryPoint: 'charco_vs' }, fragment: { module: this.module, entryPoint: 'charco_fs', targets: [{ format: v.format!, blend: { color: suma, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } }, writeMask: GPUColorWrite.RED | GPUColorWrite.GREEN | GPUColorWrite.BLUE }] }, primitive: { topology: 'triangle-strip', cullMode: 'none', frontFace: v.frontFace }, depthStencil: { ...depthState(), depthWriteEnabled: false } }); this.ready = true;
  }
  /** Sitio de cada coche ahora mismo. */
  private coloca() {
    const S = this.sitios, D = this.datos, M = this.movidos(); for (let i = 0; i < this.n; i++) { const o = i * 8, m = this.modelos[S[o + 4]], g = M[i], z = g?.moved; D[o] = S[o] + (z ? g.x : 0); D[o + 1] = S[o + 1] + (z ? g.y : 0); D[o + 2] = S[o + 2]; D[o + 3] = S[o + 3] + (z ? g.yaw : 0); D[o + 4] = S[o + 5]; D[o + 5] = S[o + 6]; D[o + 6] = m.batalla / 2 + m.delante - m.largo / 2; D[o + 7] = i < this.quietos ? 0 : 1; } this.R.gpu.queue.writeBuffer(this.bs, 0, D as BufferSource);
  }
  private llave(v: WorldView) { return `${v.format} ${v.frontFace} ${v.target}`; }
  private receta(v: WorldView): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module; return { label: `aparcados ${v.name}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module, entryPoint: 'aparcado_vs', buffers: [{ arrayStride: 20, attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }, { format: 'snorm16x2', offset: 12, shaderLocation: 1 }, { format: 'unorm8x4', offset: 16, shaderLocation: 2 }] }] }, primitive: { topology: 'triangle-list', cullMode: 'none', frontFace: v.frontFace }, depthStencil: depthState(), ...(v.format ? { fragment: { module, entryPoint: v.target === 'main' ? 'aparcado_fs' : 'aparcado_far', targets: [{ format: v.format }] } } : {}) };
  }
  prepare(f: FrameInput) {
    if (!this.ready) return; const hay = this.movidos().some(q => q.moved); if (hay || this.cambiado) { this.coloca(); this.cambiado = hay; }
    const D = this.datos, q0 = this.quietos; this.viaje.forEach((q, i) => { D[(q0 + i) * 8 + 1] = this.trafico ? NORTE - (q.de + CARRILES[q.carril].v * f.mundo) % LARGO : -9e3; }); this.R.gpu.queue.writeBuffer(this.bs, q0 * 32, D as BufferSource, q0 * 8, TRAFICO * 8);
  }

  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready) return; let q = this.vistas.get(v); if (!q) { if (this.vistas.size >= VISTAS) return; this.vistas.set(v, q = { base: this.vistas.size * this.n, draws: [] }); } q.draws.length = 0;
    const f = v.data.f, [cx, cy, cz] = v.data.pos, D = this.datos, S = this.sitios, baja = v.target === 'main' ? 0 : v.target === 'mirror' ? 1 : 2, lejos = v.target === 'main' ? NIVEL[2] : v.target === 'mirror' ? 70 : 60, cubos: number[][] = this.modelos.flatMap(() => [[], [], []]);
    const zoom = v.data.lens.tanX / .6;                                     // un teleobjetivo acerca: cuenta lo grande que se ve
    for (let i = 0; i < this.n; i++) {
      const o = i * 8, x = D[o] - cx, y = D[o + 1] - cy, z = D[o + 2] + .7 - cz, r = Math.hypot(x, y, z); if (r > (i < this.quietos ? lejos : lejos * 1.9) + 3) continue; let fuera = false; for (let p = PLANOS; p < PLANOS + 20 && !fuera; p += 4) fuera = f[p] * x + f[p + 1] * y + f[p + 2] * z + f[p + 3] < -3.1; if (fuera) continue; const e = r * zoom, l = Math.max(baja, e < NIVEL[0] ? 0 : e < NIVEL[1] ? 1 : 2); cubos[S[o + 4] * 3 + l].push(i);
    }
    let k = 0; cubos.forEach((c, j) => { if (!c.length) return; const [first, count] = this.modelos[Math.floor(j / 3)].niveles[j % 3]; q!.draws.push({ first, count, de: q!.base + k, n: c.length }); for (const i of c) this.ids[k++] = i; }); if (k) this.R.gpu.queue.writeBuffer(this.bl, q.base * 4, this.ids as BufferSource, 0, k);
  }
  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const q = this.vistas.get(v); if (!this.ready || !q?.draws.length || v.target === 'shadow') return; const k = this.llave(v); let p = this.pipes.get(k); if (!p) this.pipes.set(k, p = this.R.gpu.device.createRenderPipeline(this.receta(v)));
    pass.setPipeline(p); pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.group); pass.setVertexBuffer(0, this.vb); pass.setIndexBuffer(this.ib, 'uint32'); for (const e of q.draws) pass.drawIndexed(e.count, e.n, e.first, 0, e.de);
    if (v.target === 'main' && this.trafico) { pass.setPipeline(this.charcos); pass.draw(4, TRAFICO, 0, this.quietos); }
  }
}
