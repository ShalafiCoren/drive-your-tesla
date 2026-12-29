/** El anillo: las teselas lejanas, de 1,2 a 4 km. Las hace tu-barrio/mundo/haz_anillo.py (alli esta escrito que lleva cada paquete); aqui se bajan segun anda el coche, se despliegan y se pintan (wgsl/anillo.wgsl).
 *  Se conduce por encima, asi que el suelo es el de cerca: el mismo suelo_fs de barrio.wgsl, con las mismas texturas que ya tiene cargadas el barrio. Lo mas lejano sigue siendo lejos.ts, que quita lo suyo donde hay una de estas. */
import { bufferOf, shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { loadPack } from '../core/pack';
import { depthState, entry, layoutOf } from '../render/layouts';
import type { FrameInput, WorldPart, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED_GROUND } from '../render/shared';
import { aparte, type Huerto } from './anillo_nucleo.ts';
import { SITIO } from './sitio';
import cerca from './wgsl/barrio.wgsl?raw';
import codigo from './wgsl/anillo.wgsl?raw';

/** Metros a los que se carga y a los que se suelta; hasta donde la malla del suelo va fina (2 m) y hasta donde va media (10 m); hasta donde se pintan las tapias. */
export const ALCANCE = { carga: 1250, suelta: 1500, fino: 170, medio: 700, tapias: 520 };
const LADO = 250, NZ = 126, NB = 1001, PLANOS = 92, CORTO = 20, NT = 251, DE_SUELO = ['z', 'a_xy', 'a_n', 'a_h', 'u', 'u_t'], DE_VISTA = ['p_xy', 'p_m', 'p_i', 'b_xy', 'b_n', 'r_xy', 'r_q', 'm_p', 'm_z', 'm_b', 't_c', 't_b', 't_v', 't_i', 'v'];
interface Meta { tesela: [number, number]; zb: number; /** x0, y0, z0, x1, y1, z1 */ caja: number[]; n: Record<'v' | 'casas', number>; huertos: Huerto[] }
interface Malla { vb: GPUBuffer; ib: GPUBuffer | null; n: number }
interface Tesela { x: number; y: number; caja: number[]; reja: GPUBuffer; llano: Malla; caras: Malla; /** indices de las casas: lo de despues son tapias */ casas: number; tejas: Malla; foto: GPUTexture; borde: GPUTexture; uso: GPUTexture; grupo: GPUBindGroup; bytes: number; uni: GPUBuffer[] }
type Clase = 'rejilla' | 'llano' | 'obra';
const A = (format: GPUVertexFormat, offset: number, shaderLocation: number): GPUVertexAttribute => ({ format, offset, shaderLocation });
const VCORTO: GPUVertexBufferLayout = { arrayStride: CORTO, attributes: [A('uint16x4', 0, 0), A('uint32', 8, 1), A('sint16x2', 12, 2), A('uint8x4', 16, 3)] }, VREJA: GPUVertexBufferLayout = { arrayStride: 12, attributes: [A('uint8x4', 0, 0), A('float32', 4, 1), A('snorm16x2', 8, 2)] };

/** El suelo_fs de cerca, sin lo que solo se sabe del barrio: hierba, color del firme punto a punto y cuanto cielo ve cada sitio. Si alguien cambia esas lineas alli, esto avisa al cargar en vez de pintar mal. */
function variante(): string {
  let s = cerca; const cambia = (a: string, b: string) => { if (!s.includes(a)) throw new Error('barrio.wgsl ya no lleva: ' + a); s = s.replaceAll(a, b); };
  cambia('textureSampleLevel(campoM, linearRepeat, W * A.abierto.xy, 0.0)', 'vec4f(0, .474, 0, 1)'); cambia('textureSampleLevel(calzadaM, linearRepeat, W * A.abierto.xy, 0.0)', 'vec4f(FIRME, 1)'); cambia('mapa_suelo(W).y', '0.0'); cambia('ambient_fetch(W, rel.z + V.cam.z)', 'ambient_fetch(W, 1e4)'); cambia('ambient_fetch(P.xy + n.xy * 1.1, P.z)', 'ambient_fetch(P.xy, 1e4)'); cambia('textureSampleGrad(rayasFina, fija, u8, dx * k8, dy * k8).r, dentro)', '0.0, 0.0)');
  cambia('@fragment fn suelo_fs(i: BaOut) -> @location(0) vec4f {', 'fn suelo_de(i: BaOut, mat: u32, dx: vec2f, dy: vec2f, ux: vec2f, uy: vec2f) -> vec4f {'); cambia('let dx = dpdx(rel.xy); let dy = dpdy(rel.xy); let ux = dpdx(i.uv); let uy = dpdy(i.uv); let geo = normalize(i.n);', 'let geo = normalize(i.n);'); cambia('let mat = i.ex.x; let cerca', 'let cerca'); cambia('let orilla = cm.g * 5.28 - 4.0;', 'let orilla = ORILLA;');
  return 'const FIRME = vec3f(.588, .576, .549);\nvar<private> ORILLA: f32 = -2.0;\n' + s;
}

export class Anillo implements WorldPart {
  readonly name = 'anillo'; ready = false; /** de donde salen */ base = SITIO.base; triangles = 0; /** megas en la tarjeta */ megas = 0; readonly teselas = new Map<string, Tesela>(); /** las que hay hechas */ readonly hay = new Set<string>(); readonly mal = new Set<string>();
  private capa: GPUBindGroupLayout; private del?: { ready: boolean; layout: GPUBindGroupLayout; grupo: GPUBindGroup }; private verde?: { tesela(k: string, q: Float32Array | null): void }; private pipes = new Map<string, GPURenderPipeline>(); private module!: GPUShaderModule; private indices: Malla[] = []; private caras!: GPUBuffer; private listas = new Map<WorldView, { q: Tesela; d: number; nivel: number }[]>(); private negra!: GPUTexture; private viene = 0; private turnos: (() => void)[] = []; private estado = 0;
  constructor(private R: Renderer) { const { tex, uni } = entry; this.capa = layoutOf(R.gpu, 'anillo: tesela', [tex(0, 'float', '2d', 2), uni(1, false, 2), tex(2, 'float', '2d', 2), uni(3, false, 3), tex(4, 'float', '2d', 2), tex(5, 'uint', '2d', 2), uni(6, false, 2)]); }

  async load(_: Loader) { const r = await fetch(this.base + 'indice_lejos.json', { cache: 'no-cache' }).catch(() => null); if (r?.ok) for (const [x, y] of (await r.json()).teselas) this.hay.add(x + '_' + y); }

  /** Lo que se comparte: las tuberias y los triangulos de la malla del suelo, a tres finuras. Se hace con el juego ya en marcha, cuando el barrio tiene sus texturas. */
  private async arranca() {
    const d = this.R.gpu.device, U = GPUBufferUsage; this.module = shader(d, SHARED_GROUND + '\n' + variante() + '\n' + codigo, 'anillo'); this.negra = this.R.textures.source({ width: 4, height: 4, data: new Uint8Array(64) }, { kind: 'data', compress: false, label: 'anillo: sin rayas' });
    for (const paso of [1, 5, 25]) {
      const m = (NZ - 1) / paso, I: number[] = [], v = (i: number, j: number) => j * paso * NZ + i * paso, N = NZ * NZ; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) I.push(v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j), v(i + 1, j + 1), v(i, j + 1));
      for (let k = 0; k < m; k++) for (const [e, a, b] of [[0, v(k, 0), v(k + 1, 0)], [1, v(m, k), v(m, k + 1)], [2, v(k + 1, m), v(k, m)], [3, v(0, k + 1), v(0, k)]]) { const f = (q: number) => N + e * NZ + (e & 1 ? Math.floor(q / NZ) : q % NZ); I.push(a, f(a), f(b), a, f(b), b); }      // el faldon
      this.indices.push({ vb: null as unknown as GPUBuffer, ib: bufferOf(d, new Uint16Array(I), U.INDEX, 'anillo: malla'), n: I.length });
    }
    const Q = 65536, I = new Uint32Array(Q * 6); for (let i = 0; i < Q; i++) I.set([4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3], 6 * i); this.caras = bufferOf(d, I, U.INDEX, 'anillo: caras');
    const v = this.R.main, l: [Clase, WorldView][] = (['rejilla', 'llano', 'obra'] as Clase[]).flatMap(k => [[k, v], [k, { ...v, frontFace: 'cw' as const }]] as [Clase, WorldView][]); l.push(['obra', { ...v, target: 'shadow', format: null }]); await Promise.all(l.map(async ([k, w]) => this.pipes.set(this.llave(k, w), await d.createRenderPipelineAsync(this.receta(k, w))))); this.ready = true;
  }
  private llave(k: Clase, v: WorldView) { return `${k} ${v.format} ${v.frontFace}`; }
  private receta(k: Clase, v: WorldView): GPURenderPipelineDescriptor { const d = this.R.gpu.device, module = this.module; return { label: `anillo: ${k}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.del!.layout, this.capa] }), vertex: { module, entryPoint: v.format ? k + '_vs' : 'sombra_vs', buffers: [k === 'rejilla' ? VREJA : VCORTO] }, primitive: { topology: 'triangle-list', cullMode: 'none', frontFace: v.frontFace }, depthStencil: depthState(), ...(v.format ? { fragment: { module, entryPoint: k + '_fs', targets: [{ format: v.format }] } } : {}) }; }
  private pipe(k: Clase, v: WorldView) { const q = this.llave(k, v); let p = this.pipes.get(q); if (!p) this.pipes.set(q, p = this.R.gpu.device.createRenderPipeline(this.receta(k, v))); return p; }

  // ---------------------------------------------------------------- teselas
  private lejania(tx: number, ty: number, x: number, y: number) { return Math.hypot(Math.max(tx * LADO - x, x - (tx + 1) * LADO, 0), Math.max(ty * LADO - y, y - (ty + 1) * LADO, 0)); }
  /** La siguiente que hace falta: la mas cercana a donde estara el coche dentro de cuatro segundos. */
  private siguiente(x: number, y: number, px: number, py: number): string | null { let mejor: string | null = null, m = ALCANCE.carga; const n = Math.ceil(ALCANCE.carga / LADO), cx = Math.floor(px / LADO), cy = Math.floor(py / LADO); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const k = (cx + i) + '_' + (cy + j); if (!this.hay.has(k) || this.teselas.has(k) || this.mal.has(k) || this.pide.has(k)) continue; const d = Math.min(this.lejania(cx + i, cy + j, px, py), this.lejania(cx + i, cy + j, x, y) + 60); if (d < m) { m = d; mejor = k; } } return mejor; }
  private pide = new Set<string>();
  private turno = () => new Promise<void>(ok => { this.turnos.push(ok); });
  /** Varias tablas de una tesela a la tarjeta: poco mas de un mega por imagen. */
  private async sube(l: [Uint8Array | Uint32Array, number, string][]): Promise<GPUBuffer[]> { const d = this.R.gpu.device, r: GPUBuffer[] = []; let lleva = 0; await this.turno(); for (const [b, uso, label] of l) { const g = d.createBuffer({ size: Math.max(16, b.byteLength + 3 & ~3), usage: uso | GPUBufferUsage.COPY_DST, label }), q = new Uint8Array(b.buffer, b.byteOffset, b.byteLength); r.push(g); for (let o = 0; o < q.length; o += 1 << 20) { const n = Math.min(1 << 20, q.length - o); if (lleva && lleva + n > 12e5) { await this.turno(); lleva = 0; } lleva += n; d.queue.writeBuffer(g, o, q as BufferSource, o, n); } } return r; }

  private async trae(k: string) {
    const R = this.R, d = R.gpu.device, U = GPUBufferUsage, [p, q] = await Promise.all(['anillo', 'anillo_suelo'].map(c => loadPack<Meta>(`${this.base}${c}/${k}.pack`))), { zb, n, tesela: [tx, ty], caja } = p.meta, X0 = tx * LADO, Y0 = ty * LADO, saca = async (de: typeof p, l: string[]) => { const b = await Promise.all(l.map(e => de.bytes(e))); return Object.fromEntries(l.map((e, i) => [e, b[i]])); };
    const [a, s, fb] = await Promise.all([saca(p, p.has('sitios') ? [...DE_VISTA, 'sitios'] : DE_VISTA), saca(q, DE_SUELO), p.bytes('foto')]), r = await aparte('vista', { zb, casas: n.casas, x0: X0, y0: Y0, a, s, huertos: p.meta.huertos ?? [] }), foto = await R.textures.image(fb, { kind: 'color', compress: true, label: 'anillo ' + k });
    const borde = d.createTexture({ size: [NB, NB], format: 'r8unorm', mipLevelCount: r.borde.length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'anillo: borde ' + k }); for (let m = 0, w = NB; m < r.borde.length; m++, w >>= 1) { if (!m) await this.turno(); d.queue.writeTexture({ texture: borde, mipLevel: m }, r.borde[m] as BufferSource, { bytesPerRow: w, rowsPerImage: w }, [w, w]); }
    const uso = d.createTexture({ size: [NT, NT], format: 'r8uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'anillo: uso ' + k }); d.queue.writeTexture({ texture: uso }, r.uso as BufferSource, { bytesPerRow: NT, rowsPerImage: NT }, [NT, NT]);
    const [reja, lv, li, c, t] = await this.sube([[r.malla, U.VERTEX, 'anillo: malla ' + k], [r.llano, U.VERTEX, 'anillo: llano ' + k], [r.indices, U.INDEX, 'anillo: llano ' + k], [r.caras, U.VERTEX, 'anillo: casas ' + k], [r.tejas, U.VERTEX, 'anillo: tejados ' + k]]);
    const u1 = bufferOf(d, new Float32Array([X0, Y0, 1 / LADO, 1]), U.UNIFORM, 'anillo ' + k), u3 = bufferOf(d, new Float32Array([X0 - 128, Y0 - 128, zb, 0]), U.UNIFORM, 'anillo ' + k), u6 = bufferOf(d, r.usos, U.UNIFORM, 'anillo: usos ' + k), grupo = d.createBindGroup({ layout: this.capa, label: 'anillo ' + k, entries: [{ binding: 0, resource: foto.createView() }, { binding: 1, resource: { buffer: u1 } }, { binding: 2, resource: this.negra.createView() }, { binding: 3, resource: { buffer: u3 } }, { binding: 4, resource: borde.createView() }, { binding: 5, resource: uso.createView() }, { binding: 6, resource: { buffer: u6 } }] });
    const bytes = r.malla.length + r.llano.length + r.indices.byteLength + r.caras.length + r.tejas.length + 1.51e6; this.teselas.set(k, { x: tx, y: ty, caja, reja, llano: { vb: lv, ib: li, n: r.indices.length }, caras: { vb: c, ib: null, n: r.caras.length / CORTO / 4 * 6 }, casas: r.casas * 6, tejas: { vb: t, ib: null, n: r.tejas.length / CORTO }, foto, borde, uso, grupo, bytes, uni: [u1, u3, u6] }); this.megas += bytes / 1e6; if (r.plantas.length) this.verde?.tesela('lejana ' + k, r.plantas);
  }
  private suelta(k: string) { const q = this.teselas.get(k)!; this.teselas.delete(k); this.megas -= q.bytes / 1e6; this.verde?.tesela('lejana ' + k, null); for (const m of [q.llano, q.caras, q.tejas]) { m.vb.destroy(); m.ib?.destroy(); } q.reja.destroy(); q.foto.destroy(); q.borde.destroy(); q.uso.destroy(); q.uni.forEach(u => u.destroy()); }

  prepare(i: FrameInput) {
    if (!this.del) { this.del = this.R.parts.find(p => p.name === 'barrio') as unknown as Anillo['del']; this.verde = this.R.parts.find(p => p.name === 'verde') as unknown as Anillo['verde']; } if (!this.del?.ready || !this.hay.size) return; if (!this.estado) { this.estado = 1; this.arranca().catch(e => { this.estado = 2; console.error('anillo: ' + String(e?.stack ?? e)); }); } if (!this.ready) return; this.turnos.shift()?.();
    const x = i.car[12], y = i.car[13], c = i.car, v = i.speed ?? 0, px = x + c[4] * v * 4, py = y + c[5] * v * 4; while (this.viene < 3) { const k = this.siguiente(x, y, px, py); if (!k) break; this.viene++; this.pide.add(k); this.trae(k).catch(e => { this.mal.add(k); console.warn(`anillo ${k}: ${e}`); }).finally(() => { this.viene--; this.pide.delete(k); }); }
    for (const [k, q] of this.teselas) if (this.lejania(q.x, q.y, x, y) > ALCANCE.suelta) this.suelta(k);
  }

  // ---------------------------------------------------------------- pintar
  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready) return; const l = this.listas.get(v) ?? []; l.length = 0; this.listas.set(v, l); if (v.target === 'mirror') return; const f = v.data.f, [cx, cy, cz] = v.data.pos; let tris = 0; for (const q of this.teselas.values()) {
      const [x0, y0, z0, x1, y1, z1] = q.caja, lx = x0 - cx, ly = y0 - cy, lz = z0 - cz, hx = x1 - cx, hy = y1 - cy, hz = z1 - cz, d = Math.hypot(Math.max(lx, -hx, 0), Math.max(ly, -hy, 0)); if (d > v.far || v.target === 'cube' && d > 400) continue;
      let fuera = false; for (let e = PLANOS; e < PLANOS + 20 && !fuera; e += 4) fuera = (f[e] > 0 ? hx : lx) * f[e] + (f[e + 1] > 0 ? hy : ly) * f[e + 1] + (f[e + 2] > 0 ? hz : lz) * f[e + 2] + f[e + 3] < 0; if (fuera) continue; const suelo = this.lejania(q.x, q.y, cx, cy), nivel = v.target === 'cube' ? 1 : suelo < ALCANCE.fino ? 0 : suelo < ALCANCE.medio ? 1 : 2; l.push({ q, d, nivel }); tris += (q.caras.n + q.tejas.n + q.llano.n + this.indices[nivel].n) / 3;
    } l.sort((a, b) => a.d - b.d); if (v.target === 'main') this.triangles = tris;
  }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    const l = this.listas.get(v); if (!this.ready || !l?.length) return; p.setBindGroup(1, v.around); p.setBindGroup(2, this.del!.grupo);
    p.setPipeline(this.pipe('obra', v)); for (const { q, d } of l) { p.setBindGroup(3, q.grupo); if (q.caras.n) { p.setVertexBuffer(0, q.caras.vb); p.setIndexBuffer(this.caras, 'uint32'); p.drawIndexed(d < ALCANCE.tapias ? q.caras.n : q.casas); } if (q.tejas.n) { p.setVertexBuffer(0, q.tejas.vb); p.draw(q.tejas.n); } } if (v.target === 'shadow') return;
    p.setPipeline(this.pipe('llano', v)); for (const { q } of l) if (q.llano.n) { p.setBindGroup(3, q.grupo); p.setVertexBuffer(0, q.llano.vb); p.setIndexBuffer(q.llano.ib!, 'uint32'); p.drawIndexed(q.llano.n); }
    p.setPipeline(this.pipe('rejilla', v)); for (const { q, nivel } of l) { p.setBindGroup(3, q.grupo); p.setVertexBuffer(0, q.reja); p.setIndexBuffer(this.indices[nivel].ib!, 'uint16'); p.drawIndexed(this.indices[nivel].n); }
  }
}
