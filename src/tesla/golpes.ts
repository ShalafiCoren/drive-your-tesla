/** Abolladuras y arañazos del Tesla. El modelo de daños (src/damage) dice qué ha dado, dónde y cuánto; aquí se doblan los puntos de la chapa en la tarjeta, solo cuando algo cambia, y car.ts dibuja esa copia en vez de la nueva. Con el coche entero no cuesta nada.
 *  Los cristales se rompen en car.wgsl (roto). No se caen piezas: eso pide piezas sueltas con su reverso, que este modelo no tiene. */
import type { Gpu } from '../core/gpu';
import { bufferOf, shader } from '../core/gpu';
import { grown } from '../damage/field';
import type { DamageNow, Dent } from '../damage/types';
import { entry, layoutOf } from '../render/layouts';
import noiseCode from '../render/wgsl/noise3.wgsl?raw';
import codigo from './wgsl/golpes.wgsl?raw';

const MAS = 64, G = 16, sst = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Metros que puede ceder la chapa en cada sitio: mucho en el morro y la cola, un palmo en los costados, poco en el techo y casi nada junto a las ruedas, que no se mueven. */
export function cede(x: number, y: number, z: number): number {
  const lado = .15 + .07 * sst(.45, .7, z), punta = lado + (.44 - lado) * Math.max(sst(1.75, 2.1, y), sst(1.75, 2.15, -y)), alto = punta + (.12 - punta) * sst(.95, 1.15, z), rueda = (1 - sst(.36, .52, Math.min(Math.abs(y - 1.4375), Math.abs(y + 1.4375)))) * sst(.45, .6, Math.abs(x)) * (1 - sst(.70, .82, z)); return alto + (Math.min(alto, .05) - alto) * rueda;
}
/** La física toca los muros solo con las esquinas del coche. Si la de delante y la de atrás del mismo costado han dado contra un muro casi a la vez, ha dado el costado entero: se añade ese golpe, de una esquina a la otra. */
function costados(lista: readonly Dent[]): Dent[] {
  const o = [...lista]; for (const lado of [-1, 1]) {
    const q = lista.filter(D => D.nx * lado < -.8 && D.r >= 1), a = q.filter(D => D.y > .8), b = q.filter(D => D.y < -.8); for (const A of a) { const B = b.find(D => Math.abs(D.t0 - A.t0) < .7); if (!B) continue; const y0 = B.y + .25, y1 = A.y - .25; o.push({ ...A, t0: Math.max(A.t0, B.t0), t1: Math.max(A.t1, B.t1), y: y0, sx: 0, sy: y1 - y0, sz: 0, depth: Math.min(A.depth, B.depth) * .8, scratch: Math.min(A.scratch, B.scratch) }); break; }
  } return o;
}
/** Lo que hace falta del coche: sus puntos, sus caras y qué caras son de cada pieza. */
interface Coche { vb: GPUBuffer; raw?: Uint8Array; rawIndex?: Uint8Array; nodes: { meta: { name: string; lo: number[]; size: number[]; draws: { name?: string; kind: string; first: number; count: number }[] } }[] }

export class Golpes {
  /** el coche lleva algún golpe en este momento */ on = false; readonly vb: GPUBuffer; private datos = new Float32Array(MAS * G); private antes = new Float32Array(MAS * G); private cuantos = -1; private buf: GPUBuffer; private uni: GPUBuffer; private cabeza = new Uint32Array(4); private grupo: GPUBindGroup;
  private constructor(private gpu: Gpu, private paso: GPUComputePipeline, layout: GPUBindGroupLayout, coche: Coche, private puntos: number, tabla: Uint16Array, cajas: Float32Array) {
    const d = gpu.device, U = GPUBufferUsage; this.vb = d.createBuffer({ size: coche.vb.size, usage: U.VERTEX | U.STORAGE, label: 'chapa doblada' }); this.buf = d.createBuffer({ size: this.datos.byteLength, usage: U.STORAGE | U.COPY_DST, label: 'golpes' }); this.uni = d.createBuffer({ size: 16 + cajas.byteLength, usage: U.UNIFORM | U.COPY_DST, label: 'golpes: piezas' }); d.queue.writeBuffer(this.uni, 16, cajas as Float32Array<ArrayBuffer>);
    this.grupo = d.createBindGroup({ layout, entries: [this.uni, this.buf, coche.vb, bufferOf(d, new Uint8Array(tabla.buffer), U.STORAGE), this.vb].map((buffer, binding) => ({ binding, resource: { buffer } })) });
  }
  private static encargos = new WeakMap<Gpu, { layout: GPUBindGroupLayout; paso: Promise<GPUComputePipeline> }>();
  /** El sombreador que dobla la chapa. Se encarga al empezar a cargar, para que esté hecho cuando llegue el coche. */
  static encarga(gpu: Gpu) {
    let e = Golpes.encargos.get(gpu); if (e) return e; const { uni, sto, rw } = entry, layout = layoutOf(gpu, 'golpes', [uni(0, false, 4), sto(1, 4), sto(2, 4), sto(3, 4), rw(4)]), d = gpu.device; const paso = d.createComputePipelineAsync({ label: 'golpes', layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module: shader(d, `${noiseCode}\n${codigo}`, 'golpes'), entryPoint: 'dobla' } }); paso.catch(() => { /* se entera crea() */ });
    Golpes.encargos.set(gpu, e = { layout, paso }); return e;
  }
  static async crea(gpu: Gpu, coche: Coche): Promise<Golpes | null> {
    const { raw, rawIndex } = coche; if (!raw || !rawIndex) return null; const n = raw.length / 20, H = new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2), I = new Uint32Array(rawIndex.buffer.slice(rawIndex.byteOffset, rawIndex.byteOffset + rawIndex.byteLength)), tabla = new Uint16Array(n + (n & 1)), cajas = new Float32Array(32 * 8);
    coche.nodes.forEach((q, k) => {
      const m = q.meta; if (k > 31 || /^(wheel|hub|rim)/.test(m.name)) return; cajas.set([...m.lo, 0, ...m.size, 0], k * 8);
      for (const x of m.draws) { const liso = x.kind === 'glass' || x.name?.startsWith('dentro') ? 1 : 0;        // lo de dentro cede igual que la chapa que tiene delante: si cediera menos, asomaría por fuera
        for (let i = x.first; i < x.first + x.count; i++) { const v = I[i]; if (tabla[v]) continue; const p = [0, 1, 2].map(j => m.lo[j] + m.size[j] * H[v * 10 + j] / 65535); tabla[v] = k << 11 | liso << 10 | Math.max(1, Math.round(cede(p[0], p[1], p[2]) * 1000)); } }
    });
    const { layout, paso } = Golpes.encarga(gpu); return new Golpes(gpu, await paso, layout, coche, n, tabla, cajas);
  }
  /** Una vez por fotograma. Si los golpes son los de antes, no hace nada. */
  prepare(now: DamageNow | null | undefined) {
    this.on = false; if (!now) return; const { state, t } = now; let lista = costados(state.dents.filter(D => D.t0 <= t)).filter(D => D.t0 <= t && (D.depth > .004 || D.scratch > .05)); if (!lista.length) { this.cuantos = 0; return; } this.on = true; if (lista.length > MAS) lista = [...lista].sort((a, b) => b.depth + .08 * b.scratch - a.depth - .08 * a.scratch).slice(0, MAS);
    const a = this.datos; a.fill(0); lista.forEach((D, k) => { const g = grown(D, t), s = Math.min(1, (t - D.t0) / Math.max(D.t1 - D.t0, .004)); a.set([D.x, D.y, D.z, D.depth * g, D.nx, D.ny, D.nz, D.r, D.ux, D.uy, D.uz, D.top, D.sx * s, D.sy * s, D.sz * s, D.scratch], k * G); });
    if (lista.length === this.cuantos && a.every((x, k) => x === this.antes[k])) return; this.cuantos = lista.length; this.antes.set(a); this.cabeza.set([this.puntos, lista.length, 0, 0]);
    const d = this.gpu.device, q = this.gpu.queue; q.writeBuffer(this.buf, 0, a); q.writeBuffer(this.uni, 0, this.cabeza); const enc = d.createCommandEncoder({ label: 'golpes' }), p = enc.beginComputePass({ label: 'golpes' }); p.setPipeline(this.paso); p.setBindGroup(0, this.grupo); p.dispatchWorkgroups(Math.ceil(this.puntos / 64)); p.end(); q.submit([enc.finish()]);
  }
}
