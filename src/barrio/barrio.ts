/** El barrio: teselas de 250 m que se cargan y se sueltan segun anda el coche. Las hace tu-barrio/mundo/haz_teselas.py; aqui se eligen, se suben a la tarjeta y se pintan. Nada de esto entra en el juego publico. */
import type { Loader } from '../core/loader';
import { DENTRO, TACTIL } from '../core/dentro';
import { bufferOf, shader } from '../core/gpu';
import { LECTOR, loadPack } from '../core/pack';
import { depthState, entry, layoutOf } from '../render/layouts';
import type { FrameInput, WorldPart, WorldView } from '../render/parts';
import { conEspejos } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED_GROUND } from '../render/shared';
import { laminaSuelo, Marcas } from './marcas';
import { SITIO } from './sitio';
import codigo from './wgsl/barrio.wgsl?raw';

type Clase = 'suelo' | 'casas' | 'lejos' | 'calado';
interface Trozo { lo: number[]; hi: number[]; tris: number; vb: GPUBuffer; ib: GPUBuffer; n: number }
interface Tesela { x: number; y: number; clases: Partial<Record<Clase, Trozo>>; grupo: GPUBindGroup; foto: GPUTexture | null; /** sus rayas blancas vistas desde arriba, para leerlas de lejos (marcas.ts) */ marcas: GPUTexture; uni: GPUBuffer; bytes: number; /** x, y, z, alto, ancho, rumbo, especie, tono de cada planta */ verde: Float32Array; /** lo de cerca (casas con sus huecos, rejas) va en otro fichero: -1 no tiene, 0 no está, 1 viene, 2 está */ cerca: number }
interface Meta { tesela: [number, number]; lado: number; /** cuantas plantas */ verde?: number; /** hay otro fichero con lo de cerca */ cerca?: boolean; clases: Partial<Record<Clase, { lo: number[]; hi: number[]; tris: number }>> }

/** Metros: hasta donde se cargan y cuando se sueltan; lo mismo para lo de cerca (casas con huecos, rejas); y desde donde las casas pasan a ser cajas con ventanas pintadas. */
export const ALCANCE = { carga: 750, suelta: 950, casas: 420, sueltaCasas: 560, fino: 260 };
/** Lo mismo en una tarjeta floja, un movil o una tableta: menos memoria y menos que pintar. */
const CORTO = { carga: 420, suelta: 560, casas: 230, sueltaCasas: 330, fino: 150 };
/** Con el juego en marcha: bytes que se suben por imagen, y cuantas teselas se traen a la vez. En una web lo que tarda es que lleguen, no subirlas */
const TROZO = 1 << 20, A_LA_VEZ = DENTRO?.web ? 3 : 1;
const LADO = 250, PLANOS = 92, A = (format: GPUVertexFormat, offset: number, shaderLocation: number): GPUVertexAttribute => ({ format, offset, shaderLocation });
const VERTICE: GPUVertexBufferLayout = { arrayStride: 32, attributes: [A('float32x3', 0, 0), A('snorm16x2', 12, 1), A('float32x2', 16, 2), A('unorm8x4', 24, 3), A('uint8x4', 28, 4)] };

export class Barrio implements WorldPart {
  readonly name = 'barrio'; ready = false; /** triangulos de la ultima imagen */ triangles = 0; /** megas en la tarjeta */ megas = 0;
  readonly teselas = new Map<string, Tesela>(); private pide = new Map<string, Promise<void>>(); private hay = new Set<string>(); private mal = new Set<string>(); private layout: GPUBindGroupLayout; private capa: GPUBindGroupLayout; private module: GPUShaderModule; private grupo!: GPUBindGroup; private pipes = new Map<string, GPURenderPipeline>(); private listas = new Map<WorldView, { t: Trozo; q: Tesela; k: Clase; d: number }[]>(); private aniso!: GPUSampler; private gris!: GPUTexture; private marcas: Marcas; private numeros: GPUBuffer;

  constructor(private R: Renderer, private pista: { inicio?: { x: number; y: number }; listos?: ((tx: number, ty: number) => boolean)[] }) {
    const { tex, smp, uni } = entry, d = R.gpu.device; this.layout = layoutOf(R.gpu, 'barrio', [smp(0), smp(1), tex(2, 'float', '2d', 2), tex(3, 'float', '2d', 2), tex(4, 'float', '2d', 2), tex(5, 'float', '2d-array', 2), tex(6, 'float', '2d-array', 2), tex(7, 'float', '2d-array', 2), uni(8, false, 2), tex(9, 'float', '2d-array', 2), tex(10, 'float', '2d-array', 2), tex(11, 'float', '2d-array', 2), tex(12, 'float', '2d', 2), tex(13, 'float', '2d', 2), tex(14, 'float', '2d', 2)]); this.capa = layoutOf(R.gpu, 'barrio: tesela', [tex(0, 'float', '2d', 2), uni(1, false, 2), tex(2, 'float', '2d', 2)]); this.marcas = new Marcas(d, VERTICE, 4); this.numeros = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'barrio' });
    this.module = shader(d, SHARED_GROUND + '\n' + codigo, 'barrio'); if (DENTRO?.web && (R.gpu.floja || TACTIL)) Object.assign(ALCANCE, CORTO);
  }

  async load(loader: Loader) {
    const d = this.R.gpu.device, T = this.R.textures, info = await loader.json<Record<string, { file: string; layers: number; srgb: boolean; compress?: boolean }>>('stage/tex.json');
    const trae = async (k: string) => { const t = info[k]; return T.image(await loader.bytes('stage/' + t.file), { kind: t.srgb ? 'color' : 'data', layers: t.layers, compress: t.compress ?? t.srgb, label: k }); }, L = (t: GPUTexture) => t.createView({ dimension: '2d-array' });
    const de = async (f: string) => { const r = await fetch(`${SITIO.base}materiales/${f}`); if (!r.ok) throw new Error('404 ' + f); return r; }, capas = (await (await de('muros.json')).json() as { capa: string }[]).map(q => q.capa);
    const muro = async (l: 'c' | 'n', kind: 'color' | 'data') => T.array(await Promise.all(capas.map(async k => new Uint8Array(await (await de(`${k}_${l}.webp`)).arrayBuffer()))), { kind, compress: true, label: 'muros_' + l });
    const [ac, an, ck, no, tc, tn, mc, mn] = await Promise.all([...['road_agg_c', 'road_agg_n', 'road_crack', 'noise', 'tile_c', 'tile_n'].map(trae), muro('c', 'color'), muro('n', 'data')]), muestra = (m: GPUAddressMode) => d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: m, addressModeV: m, maxAnisotropy: 16 });
    this.aniso = muestra('repeat'); this.gris = T.source({ width: 4, height: 4, data: new Uint8Array(Array.from({ length: 16 }, () => [172, 160, 143, 255]).flat()) }, { kind: 'color', compress: false, label: 'sin foto' });
    this.grupo = d.createBindGroup({ layout: this.layout, label: 'barrio', entries: [this.aniso, muestra('clamp-to-edge'), ac.createView(), an.createView(), ck.createView(), L(no), L(tc), L(tn), { buffer: this.numeros }, L(mc), L(mn), L(await this.letreros()), this.marcas.fina.createView(), (await laminaSuelo(d, SITIO.base, 'campo', [0, 255, 0])).createView(), (await laminaSuelo(d, SITIO.base, 'calzada', [150, 147, 140])).createView()].map((resource, binding) => ({ binding, resource })) });
    const hace = conEspejos(this.R.main).filter(v => v.target !== 'mirror').flatMap(v => (['suelo', 'casas', 'lejos', 'calado'] as Clase[]).map(k => [k, v] as const)); hace.push(['fino' as Clase, this.R.main], ['hondo' as Clase, this.R.main]); await Promise.all(hace.map(async ([k, v]) => this.pipes.set(this.llave(k, v), await d.createRenderPipelineAsync(this.receta(k, v)))));
    const r = await fetch(SITIO.base + 'indice.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('404 ' + SITIO.base + 'indice.json'); const j: { teselas: [number, number][]; /** la foto aerea, si no es .jpg */ foto?: string; /** metros que hacen falta para salir: suelo y casas. En una web, menos: el resto llega por delante del coche */ sale?: [number, number] } = await r.json(); this.ext = j.foto ?? 'jpg'; for (const [x, y] of j.teselas) this.hay.add(x + '_' + y);
    const c = this.pista.inicio ?? { x: 0, y: 0 }, [a, b] = j.sale ?? [ALCANCE.carga, ALCANCE.casas]; await this.varias(this.cercanas(c.x, c.y, a), 6, k => this.trae(k)); await this.varias(this.cercanas(c.x, c.y, b), 4, k => this.casas(k)); this.marcha = true;
    this.pista.listos?.push((tx, ty) => { const k = tx + '_' + ty; return this.teselas.has(k) || !this.hay.has(k) || this.mal.has(k); });      // el coche no entra en una calle que aun no se ve
    (this.R.car.car as unknown as { pintura?: { mojado?(lluvia: number, barro: number): void } }).pintura?.mojado?.(0, .1); this.ready = true;
  }

  /** Las chapas con los nombres de las calles. Sin ellas, chapas blancas. */
  private async letreros(): Promise<GPUTexture> {
    const T = this.R.textures, u = SITIO.base + 'letreros/', a = await fetch(u + 'nombres.json').catch(() => null), b = a?.ok ? await fetch(u + 'letreros.webp').catch(() => null) : null; if (!b?.ok) return T.source({ width: 4, height: 4, data: new Uint8Array(64).fill(240) }, { kind: 'color', compress: false, layers: 1, label: 'sin letreros' });
    return T.image(new Uint8Array(await b.arrayBuffer()), { kind: 'color', compress: true, layers: (await a!.json()).paginas, label: 'letreros' });
  }

  // ---------------------------------------------------------------- teselas
  /** Quien pinta las plantas: se entera de cada tesela que entra (con su lista de 8 numeros por planta) y de cada una que sale (null). */
  private avisa: ((clave: string, verde: Float32Array | null) => void) | null = null;
  set alCambiar(f: (clave: string, verde: Float32Array | null) => void) { this.avisa = f; for (const [k, q] of this.teselas) f(k, q.verde); }
  /** Las que hay a menos de r metros, de cerca a lejos. */
  private cercanas(x: number, y: number, r: number): string[] {
    const s: [number, string][] = [], n = Math.ceil(r / LADO), tx = Math.floor(x / LADO), ty = Math.floor(y / LADO);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const k = (tx + i) + '_' + (ty + j); if (!this.hay.has(k)) continue; const d = this.lejania(tx + i, ty + j, x, y); if (d < r) s.push([d, k]); } return s.sort((a, b) => a[0] - b[0]).map(q => q[1]);
  }
  private lejania(tx: number, ty: number, x: number, y: number) { const dx = Math.max(tx * LADO - x, x - (tx + 1) * LADO, 0), dy = Math.max(ty * LADO - y, y - (ty + 1) * LADO, 0); return Math.hypot(dx, dy); }
  /** Todas, de n en n: antes de la portada se carga lo de alrededor entero, para que al salir no quede nada por llegar. */
  private async varias(l: string[], n: number, haz: (k: string) => Promise<void>) { const cola = l.slice(); await Promise.all(Array.from({ length: n }, async () => { for (let k = cola.shift(); k; k = cola.shift()) await haz(k); })); }
  /** Con el juego en marcha todo se sube a trozos, uno por imagen: asi no se nota. */
  private marcha = false; private turnos: (() => void)[] = []; private turno = () => new Promise<void>(ok => { this.turnos.push(ok); });
  private async malla(b: Uint8Array, uso: number, label: string): Promise<GPUBuffer> {
    const d = this.R.gpu.device; if (!this.marcha) return bufferOf(d, b, uso, label); await this.turno(); const g = d.createBuffer({ size: Math.max(16, (b.byteLength + 3) & ~3), usage: uso | GPUBufferUsage.COPY_DST, label });
    for (let o = 0; o < b.byteLength; o += TROZO) { if (o) await this.turno(); d.queue.writeBuffer(g, o, b as BufferSource, o, Math.min(TROZO, b.byteLength - o)); } return g;
  }
  private async mallas(k: string, p: { bytes(n: string): Promise<Uint8Array> }, clases: Meta['clases']): Promise<Partial<Record<Clase, Trozo>>> {
    const U = GPUBufferUsage, s: Partial<Record<Clase, Trozo>> = {}; for (const [c, e] of Object.entries(clases) as [Clase, NonNullable<Meta['clases'][Clase]>][]) { const vb = await p.bytes(c + '_vb'), ib = await p.bytes(c + '_ib'); s[c] = { ...e, vb: await this.malla(vb, U.VERTEX, `${k} ${c}`), ib: await this.malla(ib, U.INDEX, `${k} ${c}: triangulos`), n: ib.byteLength / 4 }; } return s;
  }
  private pesa(t: Partial<Record<Clase, Trozo>>) { return Object.values(t).reduce((s, q) => s + q.vb.size + q.ib.size, 0); }
  /** Lo de cerca de una tesela que ya esta. */
  private async casas(k: string) {
    const q = this.teselas.get(k); if (!q || q.cerca !== 0) return; q.cerca = 1; try {
      const p = await loadPack<Meta>(`${SITIO.base}teselas/${k}_c.pack`), t = await this.mallas(k, p, p.meta.clases); if (this.teselas.get(k) !== q) { for (const x of Object.values(t)) { x.vb.destroy(); x.ib.destroy(); } return; }
      Object.assign(q.clases, t); q.bytes += this.pesa(t); this.megas += this.pesa(t) / 1e6; q.cerca = 2;
    } catch (e) { q.cerca = -1; console.warn(`casas de ${k}: ${e}`); }
  }
  private sinCasas(q: Tesela) { for (const c of ['casas', 'calado'] as const) { const t = q.clases[c]; if (!t) continue; q.bytes -= t.vb.size + t.ib.size; this.megas -= (t.vb.size + t.ib.size) / 1e6; t.vb.destroy(); t.ib.destroy(); delete q.clases[c]; } q.cerca = 0; }
  private trae(k: string): Promise<void> {
    if (this.teselas.has(k) || this.mal.has(k)) return Promise.resolve(); let p = this.pide.get(k); if (p) return p; p = this.sube(k).catch(e => { this.mal.add(k); console.warn('tesela ' + k + ': ' + String(e)); }).finally(() => this.pide.delete(k)); this.pide.set(k, p); return p;
  }
  private async sube(k: string) {
    const d = this.R.gpu.device, U = GPUBufferUsage, [p, foto] = await Promise.all([loadPack<Meta>(`${SITIO.base}teselas/${k}.pack`), this.foto(k)]), m = p.meta, [tx, ty] = m.tesela, uni = bufferOf(d, new Float32Array([tx * m.lado, ty * m.lado, 1 / m.lado, foto ? 1 : 0]), U.UNIFORM, 'tesela ' + k), marcas = this.marcas.nueva(k), q: Tesela = { x: tx, y: ty, clases: {}, foto, marcas, uni, bytes: 0, verde: new Float32Array(0), cerca: m.cerca ? 0 : -1, grupo: d.createBindGroup({ layout: this.capa, label: 'tesela ' + k, entries: [{ binding: 0, resource: (foto ?? this.gris).createView() }, { binding: 1, resource: { buffer: uni } }, { binding: 2, resource: marcas.createView() }] }) };
    q.clases = await this.mallas(k, p, m.clases); q.bytes = this.pesa(q.clases); const s = q.clases.suelo; if (s) this.marcas.pinta(marcas, [s], tx * m.lado, ty * m.lado, m.lado); this.marcas.sucia = true;
    if (p.meta.verde) { const b = await p.bytes('verde'); q.verde = new Float32Array(b.slice().buffer); }
    this.teselas.set(k, q); this.megas += q.bytes / 1e6; this.avisa?.(k, q.verde);
  }
  private ext = 'jpg';
  private async foto(k: string): Promise<GPUTexture | null> { const r = await fetch(`${SITIO.base}orto/${k}.${this.ext}`).catch(() => null); if (!r?.ok) return null; return this.R.textures.image(new Uint8Array(await r.arrayBuffer()), { kind: 'color', compress: true, label: 'foto ' + k }); }
  private suelta(k: string) { const q = this.teselas.get(k)!; this.teselas.delete(k); this.avisa?.(k, null); this.megas -= q.bytes / 1e6; for (const t of Object.values(q.clases)) { t.vb.destroy(); t.ib.destroy(); } q.uni.destroy(); q.foto?.destroy(); q.marcas.destroy(); }

  private vienen = 0;
  prepare(i: FrameInput) {
    // si las plantas cargaron antes que las casas, no pudieron apuntarse: aqui se conectan
    if (!this.ready) return; if (!this.avisa) { const v = this.R.parts.find(p => p.name === 'verde') as unknown as { tesela(k: string, q: Float32Array | null): void } | undefined; if (v) this.alCambiar = (k, q) => v.tesela(k, q); } const x = i.car[12], y = i.car[13], v = 4 * Math.abs(i.speed), X = x + i.car[4] * v, Y = y + i.car[5] * v; this.turnos.shift()?.();      // X, Y: donde estara el coche dentro de cuatro segundos
    const r = this.marcas.sigue(i.camera[12], i.camera[13], (x0, y0, x1, y1) => [...this.teselas.values()].filter(q => q.clases.suelo && q.x * LADO < x1 && (q.x + 1) * LADO > x0 && q.y * LADO < y1 && (q.y + 1) * LADO > y0).map(q => q.clases.suelo!)); if (r) this.R.gpu.queue.writeBuffer(this.numeros, 4, new Float32Array(r));
    // de una en una (en una web, de tres en tres): primero las casas de donde se esta, luego lo de lejos, luego las casas de alrededor
    if (this.marcha && this.vienen < A_LA_VEZ) { const cerca = (r: number) => this.cercanas(X, Y, r).find(k => this.teselas.get(k)?.cerca === 0), k1 = cerca(200), k2 = k1 ? undefined : this.cercanas(X, Y, ALCANCE.carga).find(k => !this.teselas.has(k) && !this.mal.has(k) && !this.pide.has(k)), k3 = k1 ?? (k2 ? undefined : cerca(ALCANCE.casas)); if (k2 || k3) { this.vienen++; LECTOR.enOtroHilo(); this.R.textures.despacio ??= { turno: this.turno, bloques: 65e3 }; void (k2 ? this.trae(k2) : this.casas(k3!)).finally(() => { this.vienen--; }); } }
    for (const [k, q] of this.teselas) { const l = this.lejania(q.x, q.y, x, y); if (l > ALCANCE.suelta) this.suelta(k); else if (l > ALCANCE.sueltaCasas && q.cerca === 2) this.sinCasas(q); }
  }

  // ---------------------------------------------------------------- pintar
  private llave(k: Clase | 'fino' | 'hondo', v: WorldView) { return `${k} ${v.format} ${v.frontFace}`; }
  private receta(k: Clase | 'fino' | 'hondo', v: WorldView): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module; return { label: `barrio: ${k} ${v.name}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout, this.capa] }), vertex: { module, entryPoint: 'barrio_vs', buffers: [VERTICE] }, primitive: { topology: 'triangle-list', cullMode: v.format && k !== 'calado' && k !== 'fino' && k !== 'hondo' ? 'back' : 'none', frontFace: v.frontFace }, depthStencil: k === 'fino' ? { ...depthState(), depthWriteEnabled: false } : depthState(), ...(v.format ? { fragment: { module, entryPoint: k === 'fino' ? 'calado_fino' : k === 'hondo' ? 'calado_hondo' : k + '_fs', targets: [{ format: v.format, ...(k === 'hondo' ? { writeMask: 0 } : {}), ...(k === 'fino' ? { blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } as GPUBlendState } : {}) }] } } : k === 'calado' ? { fragment: { module, entryPoint: 'calado_sombra', targets: [] } } : {}) };
  }
  private pipe(k: Clase | 'fino' | 'hondo', v: WorldView) { const q = this.llave(k, v); let p = this.pipes.get(q); if (!p) this.pipes.set(q, p = this.R.gpu.device.createRenderPipeline(this.receta(k, v))); return p; }
  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready) return; const l = this.listas.get(v) ?? []; l.length = 0; this.listas.set(v, l); const f = v.data.f, [cx, cy, cz] = v.data.pos; let tris = 0;
    for (const q of this.teselas.values()) {
      const cerca = this.lejania(q.x, q.y, cx, cy) < (v.target === 'cube' && v.name !== 'retro' ? 0 : ALCANCE.fino);
      for (const k of ['casas', 'calado', 'lejos', 'suelo'] as Clase[]) {
        const t = q.clases[k]; if (!t || ((k === 'casas' || k === 'calado') && !cerca) || (k === 'calado' && v.target === 'shadow' && v.name !== 'sombra 0' && v.name !== 'sombra 1') || (k === 'lejos' && cerca && q.clases.casas) || (k === 'suelo' && v.target === 'shadow')) continue;
        const lx = t.lo[0] - cx, ly = t.lo[1] - cy, lz = t.lo[2] - cz, hx = t.hi[0] - cx, hy = t.hi[1] - cy, hz = t.hi[2] - cz, d = Math.hypot(Math.max(lx, -hx, 0), Math.max(ly, -hy, 0), Math.max(lz, -hz, 0)); if (d > v.far) continue;
        let out = false; for (let e = PLANOS; e < PLANOS + 20 && !out; e += 4) out = (f[e] > 0 ? hx : lx) * f[e] + (f[e + 1] > 0 ? hy : ly) * f[e + 1] + (f[e + 2] > 0 ? hz : lz) * f[e + 2] + f[e + 3] < 0; if (out) continue; l.push({ t, q, k, d: d + (k === 'suelo' ? 1e5 : 0) }); tris += t.tris;
      }
    }
    l.sort((a, b) => a.d - b.d); if (v.target === 'main') this.triangles = tris;
  }
  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const l = this.listas.get(v); if (!this.ready || !l) return; pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.grupo); let k0 = '';
    for (const { t, q, k } of l) { if (k !== k0) pass.setPipeline(this.pipe(k0 = k, v)); pass.setBindGroup(3, q.grupo); pass.setVertexBuffer(0, t.vb); pass.setIndexBuffer(t.ib, 'uint32'); pass.drawIndexed(t.n); }
  }
  /** El borde fino de rejas y mallas, mezclado encima de todo lo macizo. De lejos a cerca. */
  late(pass: GPURenderPassEncoder, v: WorldView) {
    const l = this.listas.get(v)?.filter(q => q.k === 'calado').reverse(); if (!this.ready || !l?.length || v.target !== 'main') return; pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.grupo);
    for (const k of ['fino', 'hondo'] as const) { pass.setPipeline(this.pipe(k, v)); for (const { t, q } of l) { pass.setBindGroup(3, q.grupo); pass.setVertexBuffer(0, t.vb); pass.setIndexBuffer(t.ib, 'uint32'); pass.drawIndexed(t.n); } }
  }
}
