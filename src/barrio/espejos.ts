/** Los retrovisores del coche, con imagen propia: tres camaras pequenas que miran atras, y en cada imagen se pinta una como mucho. El cristal (shade_mirror, car.wgsl) las lee con `retrovisor` (dia_ambiente.wgsl).
 *  Solo desde dentro; desde fuera basta el cubo de siempre. La lamina es 3d de un solo piso porque ese es el hueco libre del grupo comun (ambientVolume), y se copia porque lo que esta en ese grupo no se puede pintar.
 *  Sitios y lentes, los mismos que en car.wgsl (ESPEJOS). */
import { shader, target } from '../core/gpu';
import { cross, mat4, norm, type Vec3 } from '../core/math';
import { DEPTH, HDR, depthState } from '../render/layouts';
import type { FrameInput, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';

interface Espejo { /** en el coche: metros a la derecha, adelante, arriba */ de: Vec3; mira: Vec3; tanX: number; tanY: number; /** sitio en la lamina */ x: number; w: number; h: number }
const A: Espejo[] = [
  { de: [-.006, .30, 1.226], mira: [0, -1, -.015], tanX: .445, tanY: .115, x: 0, w: 1024, h: 264 },
  { de: [-.94, .57, .985], mira: [-.21, -1, -.05], tanX: .25, tanY: .20, x: 1024, w: 512, h: 408 },
  { de: [.94, .57, .985], mira: [.21, -1, -.05], tanX: .25, tanY: .20, x: 1536, w: 512, h: 408 },
];
const W = 2048, H = 408;
const CAJON = /* wgsl */`
@group(1) @binding(0) var<uniform> coche: mat4x4f;
@vertex fn cajon_vs(@builtin(vertex_index) k: u32) -> @builtin(position) vec4f {
  const LO = vec3f(-.82, -2.10, .17); const HI = vec3f(.82, 1.16, .80); let q = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1))[k % 6]; let cara = k / 6; let u = mix(LO, HI, vec3f(q.x, q.x, q.y)); var p = vec3f(u.x, mix(LO.y, HI.y, q.y), LO.z);
  if (cara == 1) { p = vec3f(LO.x, u.y, u.z); } else if (cara == 2) { p = vec3f(HI.x, u.y, u.z); } else if (cara == 3) { p = vec3f(u.x, LO.y, u.z); } else if (cara == 4) { p = vec3f(u.x, HI.y, u.z); }
  return V.viewProj * vec4f((coche * vec4f(p, 1)).xyz - V.cam, 1);
}
@fragment fn cajon_fs() -> @location(0) vec4f { return vec4f(.0008, .0008, .0009, 1.0 / 64); }
`;

export class Espejos {
  readonly lamina: GPUTexture; /** 1 = lo que hay en la lamina es de ahora */ listos = 0; private vista!: WorldView; private color: GPUTexture[]; private hondo: GPUTexture[]; private n = 0; private hechos = [false, false, false];
  constructor(d: GPUDevice) {
    const U = GPUTextureUsage; this.lamina = d.createTexture({ size: [W, H, 1], dimension: '3d', format: HDR, usage: U.TEXTURE_BINDING | U.COPY_DST, label: 'retrovisores' });
    const pinta = (e: Espejo) => target(d, { w: e.w, h: e.h, format: HDR, usage: U.RENDER_ATTACHMENT | U.COPY_SRC, label: 'retrovisor' }), fondo = (e: Espejo) => target(d, { w: e.w, h: e.h, format: DEPTH, usage: U.RENDER_ATTACHMENT, label: 'retrovisor' }); this.color = [pinta(A[0]), pinta(A[1])]; this.hondo = [fondo(A[0]), fondo(A[1])];
  }
  prepara(R: Renderer) { this.vista = R.addView({ name: 'retro', target: 'cube', mirrored: true, far: 260, scatter: null }); this.cajon(R); }
  /** Al coche le falta algun trozo de suelo por dentro, junto a los pedales, y por ahi se veia la calle. Un cajon negro por debajo de las ventanillas, detras de todo lo del coche, lo tapa. Solo desde dentro. */
  private async cajon(R: Renderer) {
    const { SHARED } = await import('../render/shared');      // aqui y no arriba: ese texto se monta con lo que haya en MUNDO, y este fichero se carga antes de ponerlo
    const d = R.gpu.device, module = shader(d, SHARED + CAJON, 'cajon'), capa = d.createBindGroupLayout({ label: 'cajon', entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} }] }), buf = d.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'cajon' }), grupo = d.createBindGroup({ layout: capa, entries: [{ binding: 0, resource: { buffer: buf } }] }); let dentro = false;
    const pipe = d.createRenderPipeline({ label: 'cajon', layout: d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, capa] }), vertex: { module, entryPoint: 'cajon_vs' }, fragment: { module, entryPoint: 'cajon_fs', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list' }, depthStencil: depthState() });
    R.parts.push({ name: 'cajon', prepare: i => { dentro = i.cockpit; if (dentro) d.queue.writeBuffer(buf, 0, new Float32Array(i.car as unknown as ArrayLike<number>)); }, draw: (p, v) => { if (!dentro || v.target !== 'main') return; p.setPipeline(pipe); p.setBindGroup(1, grupo); p.draw(30); } });
  }
  /** Despues de las sombras y antes del mundo. El de dentro, una imagen si y otra no; los de fuera, a ratos, y solo si salen en pantalla. */
  pinta(R: Renderer, enc: GPUCommandEncoder, i: FrameInput) {
    if (!i.cockpit) { this.listos = 0; this.hechos.fill(false); return; } if (i.cut) this.hechos.fill(false); this.n++; const c = i.car, m = i.camera, al = (v: Vec3, w: number): Vec3 => [0, 1, 2].map(k => c[k] * v[0] + c[4 + k] * v[1] + c[8 + k] * v[2] + c[12 + k] * w) as Vec3;
    const sale = (e: Espejo) => { const p = al(e.de, 1), x = p[0] - m[12], y = p[1] - m[13], z = p[2] - m[14], f = -(x * m[8] + y * m[9] + z * m[10]), r = x * m[0] + y * m[1] + z * m[2], u = x * m[4] + y * m[5] + z * m[6]; return f > .05 && Math.abs(r) < f * i.tanX + .16 && Math.abs(u) < f * i.tanY + .12; }, se = A.map(sale); let k = -1;
    const falta = se.findIndex((q, j) => q && !this.hechos[j]); if (falta >= 0) k = falta; else if (this.n & 1) k = se[0] ? 0 : -1; else { const j = this.n & 2 ? 1 : 2; k = se[j] ? j : se[3 - j] ? 3 - j : -1; } this.listos = 1; if (k < 0) return;
    const e = A[k], t = k ? 1 : 0, f = norm(al(norm(e.mira), 0)), arriba = al([0, 0, 1], 0), der = norm(cross(arriba, f)), arr = cross(f, der), p = al(e.de, 1), cam = mat4.create(); for (let q = 0; q < 3; q++) { cam[q] = der[q]; cam[4 + q] = arr[q]; cam[8 + q] = -f[q]; cam[12 + q] = p[q]; }
    const j = this.n >> 1, V = this.vista; V.data.set(cam, { tanX: e.tanX, tanY: e.tanY, near: .3 }, e.w, e.h, (j * .6180340 % 1 - .5) * .9, (j * .7548777 % 1 - .5) * .9, 4 as 2, i.lodScale); R.writeView(V.slot); R.encodeView(enc, V, this.color[t].createView(), this.hondo[t].createView()); enc.copyTextureToTexture({ texture: this.color[t] }, { texture: this.lamina, origin: [e.x, 0, 0] }, [e.w, e.h, 1]); this.hechos[k] = true;
  }
}
