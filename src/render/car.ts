/** The car: cabin, driver, steering wheel, outside. Baked materials, light from 24 directions measured in the live surroundings, sun with shadows. */
import type { Gpu } from '../core/gpu';
import { bufferOf, bufferPoco, shader, target } from '../core/gpu';
import type { Loader } from '../core/loader';
import type { Textures } from '../core/textures';
import type { CarState } from '../types';
import type { BodyMeta } from './body';
import { DEPTH, HDR, depthState, entry, layoutOf } from './layouts';
import { Tubos } from './tubos';
import { mat4, type Mat4 } from '../core/math';
import type { Hurt } from './hurt';
import { Pintura, type Acabado, type Dibujo } from '../tesla/pintura';
import type { Golpes } from '../tesla/golpes';
import { TAMANOS, type Rueda } from '../tesla/medidas';
import commonCode from './wgsl/car_common.wgsl?raw';
import carCode from './wgsl/car.wgsl?raw';
import { MUNDO } from './mundo';

export type DrawKind = 'opaque' | /** chapa del Tesla: pintura, vinilo y laca */ 'paint' | 'glass' | 'visor' | 'screen' | 'led' | 'emissive' | 'cutout' | 'mirror' | 'lamp' | 'print';
export interface Draw { kind: DrawKind; first: number; count: number; hero?: number; lod?: number; name?: string; index?: number; color?: number[]; strength?: number; light?: string }
interface NodeMeta { name: string; parent: string | null; lo: number[]; size: number[]; pivot?: number[]; axes?: number[][]; draws: Draw[] }
interface SetMeta { nodes: NodeMeta[]; /** skeleton of the driver: the 4th value of the place of a vertex says which bone moves it */ body?: BodyMeta; morph?: { nodes: string[]; angles: number[]; scale: number; first?: number; count?: number; /** right glove: three more shapes */ grip?: { first: number; count: number } }; /** no light maps: every point is lit by the lobes it faces */ plain?: boolean; /** luz cocinada por punto en vez de por hoja (pipeline/tesla): lo que vale 255 en la tira `luz` */ luz?: { max: number }; /** los primeros puntos, los que llevan `uv1` */ chapa?: number; /** qué ficheros del coche existen: exterior, cabin, driver, wheel, hurt, traspaso */ conjuntos?: string[]; prtScale: number[]; indScale?: number[]; fillScale?: number; emitScale?: number; [k: string]: any }

export const SETS = ['cabin', 'driver', 'wheel', 'exterior'] as const; export type SetName = typeof SETS[number];
/** numbers of the nodes: those of the sets, the bones of the driver, the parts of the damaged car (hurt.ts) */
const NODE_FLOATS = 32, MAX_NODES = 64, BONES = 40, ALL_NODES = 170; export const HURT_NODES = MAX_NODES + BONES;

interface Node { meta: NodeMeta; id: number; rest: Mat4; inv: Mat4; local: Mat4 }
export interface CarSet { name: string; meta: SetMeta; vb: GPUBuffer; ib: GPUBuffer; group: GPUBindGroup; nodes: Node[]; morph: boolean; uniform: GPUBuffer; /** the same without light maps, for parts that are no longer where these were made */ plain: () => GPUBindGroup; /** vertices of outside and cabin, triangles of the cabin, until the damaged car is made of them */ raw?: Uint8Array; rawIndex?: Uint8Array }

/** What to draw: which sets, which level, only what the driver's eyes can see. */
export interface CarView { sets: SetName[]; lod: number; hero: boolean; kinds: DrawKind[]; /** draws whose name begins like this are left out */ without?: string[] }

/** Which switch of F.lamps a lamp belongs to (0 = always off). */
const LAMP: Record<string, number> = { head: 1, aux: 2, brake: 3, rear: 4, indicator: 5, reverse: 6, dia: 7, ancho: 8, pantalla: 9, ambiente: 10, tercera: 11, /** no es una luz: lo de dentro, que recibe la de la pantalla y la tira */ cabina: 12, /** tampoco es una luz: llanta, goma, disco y pinza */ rueda: 13 };
/** Lo que distingue una tubería de otra, aparte de su clase y sus formatos. */
interface Forma { depthOnly?: boolean; blend?: boolean; frontFace?: GPUFrontFace }
const clave = (kind: string, formats: GPUTextureFormat[], o: Forma) => `${kind} ${formats} ${o.depthOnly} ${o.frontFace}`;

export class Car {
  readonly sets = new Map<string, CarSet>(); /** the damaged car, once it is loaded */ hurt: Hurt | null = null; /** lo mismo para el Tesla: la chapa doblada y rayada */ golpes: Golpes | null = null; readonly setLayout: GPUBindGroupLayout; readonly code: string; readonly layout: GPUBindGroupLayout; private tubos: Tubos; private module!: GPUShaderModule; readonly nodeBuf: GPUBuffer; private nodeData = new Float32Array(NODE_FLOATS * (MAX_NODES + BONES)); /** bones of the driver, 3 rows each: what they have done since the straight wheel (DriverBody.bones) */ readonly bones = new Float32Array(BONES * 12); private bonesWas: Float32Array | null = null; private nodes: Node[] = []; private tmp = mat4.create(); private tmp2 = mat4.create();
  readonly prev = new Map<number, Mat4>(); /** folder of the sets inside the assets; con ?coche=tesla/prueba se mira un paquete nuevo sin tocar el bueno */ folder = typeof location === 'undefined' ? 'tesla' : new URLSearchParams(location.search).get('coche') ?? 'tesla';
  /** color, dibujo y acabado de la chapa */ readonly pintura: Pintura; /** lo que no se dibuja porque el coche lleva otra cosa puesta: principio de su nombre */ readonly fuera: string[] = []; /** intermitentes: 1 izquierda, 2 derecha, 3 los dos */ intermitente = 0;
  constructor(private gpu: Gpu, private frameLayout: GPUBindGroupLayout, private shared: string) {
    const { sto, tex, uni, smp } = entry; const d = gpu.device; this.tubos = new Tubos(d); this.pintura = new Pintura(gpu); this.setWheels('19');
    this.layout = layoutOf(gpu, 'car', [sto(0), sto(1), tex(2, 'float', 'cube'), tex(3), tex(4, 'depth'), uni(5), tex(6), tex(7), tex(8)]);
    this.setLayout = layoutOf(gpu, 'car set', [tex(0), tex(1), tex(2), tex(3, 'float', '2d-array'), tex(4, 'float', '2d-array'), tex(5), tex(6), uni(7), sto(8), sto(9), sto(10), sto(11), tex(12), smp(13), uni(14)]);
    for (let b = 0; b < BONES; b++) for (let k = 0; k < 3; k++) this.bones[b * 12 + k * 5] = 1; this.nodeBuf = d.createBuffer({ size: NODE_FLOATS * ALL_NODES * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'car nodes' }); this.code = `${shared}\n${commonCode}\n${carCode.replace('const LUNAS = 1.0;', `const LUNAS = ${MUNDO.lunas.toFixed(3)};`)}`; this.module = shader(d, this.code, 'car');
  }

  /** Las texturas de un conjunto que llegará más tarde. Se copian con las demás, antes de salir: hacerlo mientras se conduce da tirones. */
  async texturas(loader: Loader, textures: Textures, name: string) {
    const f = (x: string) => loader.bytes(`${this.folder}/${name}_${x}.avif`), pon = async (x: string, t: Promise<GPUTexture>) => { try { this.listas.set(`${name} ${x}`, await t); } catch (e) { console.warn(`${name}: no ${x}`, String(e)); } };
    await Promise.all([...(['base', 'nrm', 'orm'] as const).map(x => pon(x, f(x).then(b => textures.image(b, { kind: x === 'base' ? 'color' : 'data', label: `${name} ${x}` })))), pon('prt', Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(k => f('prt' + k))).then(b => textures.array(b, { kind: 'data', label: `${name} prt` })))]);
  }
  private listas = new Map<string, GPUTexture>();
  /** antes = con todo ya en la tarjeta y antes de que se vea: para elegir el momento */
  async load(loader: Loader, textures: Textures, name: string, antes?: () => Promise<void>) {
    const d = this.gpu.device, p = await loader.pack<SetMeta>(`${this.folder}/${name}.pack`), m = p.meta, U = GPUBufferUsage, f = (x: string) => `${this.folder}/${name}_${x}.avif`;
    const tiny = (c: number[], srgb = false, layers = 1) => { const t = d.createTexture({ size: [1, 1, layers], format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', usage: 6 }); for (let l = 0; l < layers; l++) d.queue.writeTexture({ texture: t, origin: [0, 0, l] }, new Uint8Array(c), { bytesPerRow: 256 }, [1, 1]); return t; };
    const one = async (x: string, kind: 'color' | 'data' | 'normal', fallback: () => GPUTexture) => { const ya = this.listas.get(`${name} ${x}`); if (ya) return ya; try { return await textures.image(await loader.bytes(f(x)), { kind, label: `${name} ${x}` }); } catch (e) { console.warn(`${name}: no ${x}`); return fallback(); } };
    const many = async (x: string, fallback: () => GPUTexture) => { const ya = this.listas.get(`${name} ${x}`); if (ya) return ya; try { return await textures.array(await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(k => loader.bytes(f(x + k)))), { kind: 'data', label: `${name} ${x}` }); } catch (e) { console.warn(`${name}: no ${x}`); return fallback(); } };
    const [vb, ib, base, nrm, orm, prt, ind, emit, fill, mp, mn] = await Promise.all([p.bytes('vb'), p.bytes('ib'), one('base', 'color', () => tiny([128, 128, 128, 255], true)), one('nrm', 'data', () => tiny([128, 128, 255, 255])), one('orm', 'data', () => tiny([0, 150, 0, 255])), m.plain ? Promise.resolve(tiny([90, 90, 90, 255], false, 8)) : many('prt', () => tiny([90, 90, 90, 255], false, 8)), m.indScale ? many('ind', () => tiny([0, 0, 0, 255], false, 8)) : Promise.resolve(tiny([0, 0, 0, 255], false, 8)), m.emitScale ? one('emit', 'color', () => tiny([0, 0, 0, 255], true)) : Promise.resolve(tiny([0, 0, 0, 255], true)), m.fillScale ? one('fill', 'data', () => tiny([0, 0, 0, 255])) : Promise.resolve(tiny([0, 0, 0, 255])), m.morph ? p.bytes('morph_pos') : Promise.resolve(null), m.morph ? p.bytes('morph_nrm') : Promise.resolve(null)]), [luz, uv1] = m.luz ? await Promise.all([p.bytes('luz'), p.bytes('uv1')]) : [null, null];
    if (m.conjuntos?.includes('traspaso')) { const q = await loader.pack<{ lado: number }>(`${this.folder}/traspaso.pack`); this.pintura.traspasa(await q.bytes('mapa'), q.meta.lado); }          // los dibujos vienen en la plantilla de otro coche
    for (const n of m.nodes) if (!n.parent && n.name.startsWith('wheel_') && m.nodes.some(h => h.name === n.name.replace('wheel', 'hub'))) n.parent = n.name.replace('wheel', 'hub');       // a wheel steers and moves with its hub
    for (const n of m.nodes) for (const x of n.draws) { if (x.kind === 'lamp' || m.luz && x.light) x.index = LAMP[x.light ?? ''] ?? 0; if (x.kind === 'glass') x.index = (x as { tint?: number[] }).tint?.every(k => k === 1) ? 1 : 0; }
    // light scales, morph table
    const u = new Float32Array(64), uu = new Uint32Array(u.buffer); for (let i = 0; i < 24; i++) { u[i] = m.prtScale?.[i] ?? 1; u[24 + i] = m.indScale?.[i] ?? 1; } u[48] = m.fillScale ?? 0; u[49] = m.emitScale ?? 0; u[51] = m.plain ? 1 : 0;
    if (m.morph) { uu[52] = m.morph.first ?? 0; uu[53] = m.morph.count ?? p.shape('morph_pos')[1]; u[54] = m.morph.scale; uu[55] = m.morph.angles.length; uu[56] = m.morph.grip?.first ?? 0; uu[57] = m.morph.grip?.count ?? 0; } u[58] = m.luz?.max ?? 0; uu[59] = m.chapa ?? 0; u[60] = name === 'driver' && this.sets.get('exterior')?.meta.luz ? 1 : 0;
    const nodes: Node[] = m.nodes.map(meta => { const a = meta.axes ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]], c = meta.pivot ?? [0, 0, 0], rest = mat4.create(); for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) rest[k * 4 + i] = a[k][i]; rest[12] = c[0]; rest[13] = c[1]; rest[14] = c[2]; return { meta, id: 0, rest, inv: mat4.invert(mat4.create(), rest), local: mat4.create() }; });
    for (const n of nodes) { n.id = this.nodes.length; this.nodes.push(n); if (n.id >= MAX_NODES) throw new Error('too many car nodes'); }
    const uniform = bufferOf(d, u, U.UNIFORM), sube = async (x: Uint8Array, usage: number, label = '') => textures.despacio && x.length > 1e6 ? bufferPoco(d, x, usage, label, textures.despacio.turno) : bufferOf(d, x, usage, label), views = [base, nrm, orm].map(t => t.createView()), [mpb, mnb, luzb, uv1b] = await Promise.all([mp, mn, luz, uv1].map(x => sube(x ?? new Uint8Array(16), U.STORAGE)));
    const bind = (u: GPUBuffer) => d.createBindGroup({ layout: this.setLayout, label: name, entries: [...views.map((resource, binding) => ({ binding, resource })), { binding: 3, resource: prt.createView({ dimension: '2d-array' }) }, { binding: 4, resource: ind.createView({ dimension: '2d-array' }) }, { binding: 5, resource: emit.createView() }, { binding: 6, resource: fill.createView() }, { binding: 7, resource: { buffer: u } }, { binding: 8, resource: { buffer: mpb } }, { binding: 9, resource: { buffer: mnb } }, { binding: 10, resource: { buffer: luzb } }, { binding: 11, resource: { buffer: uv1b } }, { binding: 12, resource: this.pintura.vista }, { binding: 13, resource: this.pintura.muestra }, { binding: 14, resource: { buffer: this.pintura.uniforme } }] });
    const plain = () => { const v = u.slice(); v[51] = 1; return bind(bufferOf(d, v, U.UNIFORM)); };
    const listo: CarSet = { name, meta: m, vb: await sube(vb, U.VERTEX | U.STORAGE, name + ' vertices'), ib: await sube(ib, U.INDEX, name + ' indices'), group: bind(uniform), nodes, morph: !!m.morph, uniform, plain, ...(name === 'exterior' ? { raw: vb, ...(m.luz ? { rawIndex: ib } : {}) } : name === 'cabin' ? { raw: vb, rawIndex: ib } : {}) }; await antes?.(); this.sets.set(name, listo);
  }

  /** Llantas de 18, 19 o 20 pulgadas. Están todas en la tarjeta: cambiar es dejar de dibujar unas y dibujar otras. */
  setWheels(q: Rueda) { this.quita(/^r\d/); for (const k in TAMANOS) if (k !== String(q)) this.fuera.push(`r${k}_`); }
  /** Con matrículas o sin ellas: tapan un trozo del dibujo. */
  setPlates(si: boolean) { this.quita(/^matricula/); if (!si) this.fuera.push('matricula'); }
  private quita(q: RegExp) { for (let k = this.fuera.length - 1; k >= 0; k--) if (q.test(this.fuera[k])) this.fuera.splice(k, 1); }
  /** Dibujo de la chapa (la plantilla de Tesla) y su acabado; null lo quita. Se prepara aparte y entra entre dos fotogramas. */
  setWrap(dibujo: Dibujo | null, acabado: Acabado = 'brillo') { return this.pintura.vinilo(dibujo, acabado); }
  /** 'blanco', 'negro', 'gris', 'azul', 'rojo', 'plata' o '#rrggbb'. */
  setPaint(color: string) { this.pintura.color(color); }

  /** ¿Está ese fichero en la carpeta del coche? Lo dice la lista `conjuntos` de exterior.pack (pipeline/tesla/empaqueta.py); así no se pide lo que no hay. Un coche sin lista, el de RallyBench, los tiene todos. */
  tiene(n: SetName | 'hurt') { const m = this.sets.get('exterior')?.meta; return m?.conjuntos ? m.conjuntos.includes(n) : !m?.luz || n === 'exterior'; }
  node(name: string): Node | undefined { return this.nodes.find(n => n.meta.name === name); }

  /** Set the turn of a node about the axes of its own frame: rotation vector in radians, and a shift. */
  pose(name: string, rx = 0, ry = 0, rz = 0, tx = 0, ty = 0, tz = 0) {
    for (const n of this.nodes) if (n.meta.name === name) {
      const a = Math.hypot(rx, ry, rz), m = this.tmp; if (a > 1e-9) mat4.axisAngle(m, rx / a, ry / a, rz / a, a); else mat4.translation(m, 0, 0, 0); m[12] = tx; m[13] = ty; m[14] = tz;
      mat4.mul(this.tmp2, n.rest, m); mat4.mul(n.local, this.tmp2, n.inv);
    }
  }

  /** Matrices of all nodes to the graphics card, and the step of each node since the last frame (now -> then) for the anti-aliasing. */
  upload() {
    const f = this.nodeData; for (const n of this.nodes) {
      const o = n.id * NODE_FLOATS, parent = n.meta.parent ? this.node(n.meta.parent) : undefined, w = parent && parent !== n ? mat4.mul(this.tmp, parent.local, n.local) : n.local, was = this.prev.get(n.id) ?? mat4.copy(mat4.create(), w), st = mat4.mul(this.tmp2, was, mat4.invRigid(this.tmp2, w));
      f.set([n.meta.lo[0], n.meta.lo[1], n.meta.lo[2], 0, n.meta.size[0], n.meta.size[1], n.meta.size[2], 0, w[0], w[4], w[8], w[12], w[1], w[5], w[9], w[13], w[2], w[6], w[10], w[14]], o);
      f.set([st[0], st[4], st[8], st[12], st[1], st[5], st[9], st[13], st[2], st[6], st[10], st[14]], o + 20); this.prev.set(n.id, mat4.copy(was, w));
    }
    const b = this.bones, was = this.bonesWas ?? b; for (let k = 0; k < BONES; k++) { const o = (MAX_NODES + k) * NODE_FLOATS + 8; f.set(b.subarray(k * 12, k * 12 + 12), o); f.set(was.subarray(k * 12, k * 12 + 12), o + 12); } (this.bonesWas ??= new Float32Array(b.length)).set(b); this.gpu.queue.writeBuffer(this.nodeBuf, 0, f);
  }

  /** Cómo se hace una tubería del coche: vale para la que se encarga con tiempo y para la que hace falta ya. */
  private receta(kind: string, formats: GPUTextureFormat[], o: Forma): GPURenderPipelineDescriptor {
    const blend: GPUBlendState | undefined = o.blend ? { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } : undefined;
    return { label: `car ${clave(kind, formats, o)}`, layout: this.gpu.device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.layout, this.setLayout] }),
      vertex: { module: this.module, entryPoint: o.depthOnly ? 'car_depth' : 'car_vertex', buffers: [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm16x2' }, { shaderLocation: 2, offset: 12, format: 'snorm8x4' }, { shaderLocation: 3, offset: 16, format: 'unorm16x2' }] }] },
      ...(o.depthOnly ? {} : { fragment: { module: this.module, entryPoint: `car_${kind}${formats.length > 1 && !blend ? '_two' : ''}`, targets: formats.map((format, i) => ({ format, ...(blend ? i ? { writeMask: 0 } : { blend } : {}), ...(kind === 'print' ? { writeMask: 8 } : {}) })) } }), primitive: { topology: 'triangle-list', cullMode: o.depthOnly || kind === 'glass' || kind === 'print' ? 'none' : 'back', frontFace: o.frontFace ?? 'ccw' }, depthStencil: o.depthOnly ? { ...depthState(), depthBias: -2, depthBiasSlopeScale: -2 } : depthState(!o.blend && kind !== 'print') };
  }
  pipe(kind: string, formats: GPUTextureFormat[], o: Forma) { return this.tubos.da(clave(kind, formats, o), () => this.receta(kind, formats, o)); }
  /** Encarga las de esas clases, todas a la vez y sin parar el dibujo. */
  adelanta(kinds: string[], formats: GPUTextureFormat[], o: { depthOnly?: boolean; frontFace?: GPUFrontFace }): Promise<void>[] { return kinds.map(k => { const q = { ...o, blend: k === 'glass' }; return this.tubos.pide(clave(k, formats, q), () => this.receta(k, formats, q)); }); }
  /** Clases de dibujo que llevan los conjuntos cargados. Antes de que llegue ninguno, las del Tesla. */
  clases(): string[] { const s = new Set<string>(); for (const c of this.sets.values()) for (const n of c.nodes) for (const x of n.meta.draws) s.add(x.kind); return s.size ? [...s] : ['opaque', 'paint', 'mirror', 'lamp', 'visor', 'glass']; }

  draw(pass: GPURenderPassEncoder | GPURenderBundleEncoder, frame: GPUBindGroup, offsets: number[], group: GPUBindGroup, v: CarView, formats: GPUTextureFormat[], o: { depthOnly?: boolean; frontFace?: GPUFrontFace } = {}) {
    pass.setBindGroup(0, frame, offsets); pass.setBindGroup(1, group);
    for (const name of v.sets) {
      const s = this.sets.get(name), hurt = this.hurt?.on ? this.hurt : null, bent = name === 'exterior' ? hurt : null, walls = name === 'cabin' ? hurt?.cabin : null; if (!s) continue; pass.setBindGroup(2, s.group); pass.setVertexBuffer(0, name === 'exterior' && this.golpes?.on ? this.golpes.vb : walls?.vb ?? s.vb); pass.setIndexBuffer(walls?.ib ?? s.ib, 'uint32'); const has = (l: number) => s.nodes.some(n => n.meta.draws.some(x => (x.lod ?? 0) === l)); let lod = v.lod; while (lod > 0 && !has(lod)) lod--;
      for (const kind of v.kinds) { let set = false; for (const n of s.nodes) if (!bent || n.meta.name !== 'body' && !bent.lost.has(n.meta.name)) for (const x of n.meta.draws) { if ((kind === 'print' ? x.kind !== 'glass' : x.kind !== kind) || (x.lod ?? 0) !== lod || (v.hero && x.hero === 0) || v.without?.some(w => x.name?.startsWith(w)) || this.fuera.some(w => x.name?.startsWith(w))) continue; if (!set) { pass.setPipeline(this.pipe(kind, formats, { ...o, blend: kind === 'glass' })); set = true; } const id = n.id | (((x.index ?? 0) & 255) << 8), more = x.name && walls?.more.get(x.name); pass.drawIndexed(x.count, 1, x.first, 0, id); if (more) pass.drawIndexed(more[1], 1, more[0], 0, id); } }
      bent?.draw(pass, v, lod, formats, o);
    }
  }
}
