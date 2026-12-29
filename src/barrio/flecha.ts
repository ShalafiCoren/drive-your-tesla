/** La flecha que enseña el camino: grande, gorda y con el borde blanco, flotando sobre la calzada. Dónde está y hacia dónde apunta lo decide destinos.ts; aquí se le da cuerpo.
 *  Es un cartel que siempre da la cara a quien mira, echado hacia atrás para que se lea como «por ahí delante». Se dobla de verdad: recta, girando en la esquina o en U para dar la vuelta; en el sitio, de pie y con la punta hacia abajo, dando saltos.
 *  Lleva luz propia: a la sombra de un pino se ve igual. De lejos crece y de cerca mengua, para que en la imagen ocupe siempre lo mismo. Nada de esto entra en el juego público. */
import type { Loader } from '../core/loader';
import { shader } from '../core/gpu';
import { depthState, entry, layoutOf } from '../render/layouts';
import type { FrameInput, WorldPart, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED } from '../render/shared';
import { DESTINOS } from './destinos';
import { cuerpo, FLECHA } from './flecha_forma';
import { Letrero } from './letrero';
import type { Suelo } from './suelo';
import codigo from './wgsl/flecha.wgsl?raw';

export class FlechaGuia implements WorldPart {
  name = 'flecha'; /** se puede cambiar desde fuera para probar */ color: readonly number[] = FLECHA.color; borde: readonly number[] = FLECHA.orla; private tubo: GPURenderPipeline | null = null; private buf: GPUBuffer; private grupo: GPUBindGroup; private datos = new Float32Array(32); private va = false; private capa: GPUBindGroupLayout; private letrero = new Letrero();
  constructor(private R: Renderer, private pista: Suelo) {
    const d = R.gpu.device; this.capa = layoutOf(R.gpu, 'flecha', [entry.uni(0)]); this.buf = d.createBuffer({ size: this.datos.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'flecha' }); this.grupo = d.createBindGroup({ layout: this.capa, label: 'flecha', entries: [{ binding: 0, resource: { buffer: this.buf } }] });
  }
  async load(_: Loader) {
    const d = this.R.gpu.device, module = shader(d, `${SHARED}\n${codigo}`, 'flecha'), v = this.R.main; if (!this.pista.destinos) return;
    this.tubo = await d.createRenderPipelineAsync({ label: 'flecha', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.capa] }), vertex: { module, entryPoint: 'flecha_vs' }, fragment: { module, entryPoint: 'flecha_fs', targets: [{ format: v.format! }] }, primitive: { topology: 'triangle-strip' }, depthStencil: depthState() });
  }
  prepare(f: FrameInput) {
    this.letrero.mira(this.pista.destinos); this.letrero.avisa(this.pista.acaba ? 'fin' : this.pista.cargando ? 'carga' : ''); const F = this.pista.destinos?.flecha; this.va = !!F && F.ve > .01 && !!this.tubo; if (!this.va || !F) return;
    const T = FLECHA, D = this.datos, C = f.camera, dx = F.x - C[12], dy = F.y - C[13], real = Math.hypot(dx, dy), lejos = f.cockpit ? Math.min(real, T.dentro[0]) : real, x = C[12] + dx * lejos / real, y = C[13] + dy * lejos / real, hv = Math.atan2(dx, dy), q = cuerpo(F.dobla);
    // los ejes del cartel: x = a la derecha de quien mira, y = hacia delante y hacia arriba, n = la cara
    const t = T.echada + (Math.PI / 2 - T.echada) * F.baja, sh = Math.sin(hv), ch = Math.cos(hv), st = Math.sin(t), ct = Math.cos(t), X = [ch, -sh, 0], Y = [sh * ct, ch * ct, st], N = [-sh * st, -ch * st, ct];
    let g = F.a - hv; g -= Math.round(g / (2 * Math.PI)) * 2 * Math.PI; g += (Math.PI * (g < 0 ? -1 : 1) - g) * F.baja; const cg = Math.cos(g), sg = Math.sin(g), U = X.map((v, i) => v * cg - Y[i] * sg), W = X.map((v, i) => v * sg + Y[i] * cg);
    // ocupa siempre lo mismo en la imagen. Sentado dentro se pone más cerca, baja hasta la calzada y mengua, para caber entre el salpicadero y el espejo
    const mide = (q.my * Math.abs(cg) + q.mx * Math.abs(sg)) * st, pie = f.cockpit ? (real > lejos ? this.pista.height(y, x) : F.z - DESTINOS.alta - .5 * F.baja) + .15 : F.z; let s = Math.min(Math.max(lejos * T.ocupa * f.tanY, T.talla[0]), T.talla[1]); if (f.cockpit) s = Math.min(s, (C[14] - pie + T.dentro[1] * lejos) / (2 * mide));
    // crece al salir, pasándose un poco
    const e = 1 - F.ve; s *= Math.max(1 - e * e * (2.7 * e - 1.7), .001);
    // un empujoncito hacia donde apunta; en el sitio, botes
    const p = (f.time * (T.late + .35 * F.baja)) % 1, bote = F.baja > .5 ? -Math.abs(Math.sin(Math.PI * p)) * .55 : (p < .35 ? Math.sin(p / .35 * Math.PI) : 0) * .16, a = q.punta, bx = Math.sin(a) * bote * s, by = Math.cos(a) * bote * s, alto = pie + s * mide;      // pie = donde empieza por abajo
    D.set([x + U[0] * bx + W[0] * by, y + U[1] * bx + W[1] * by, alto + U[2] * bx + W[2] * by, s, ...U, q.radio, ...W, q.arco, ...N, q.cola, q.cx, q.cy, q.largo, f.time, ...this.color, T.borde, ...this.borde, 0]); this.R.gpu.device.queue.writeBuffer(this.buf, 0, D);
  }
  draw(pass: GPURenderPassEncoder, v: WorldView) { if (!this.va || !this.tubo || v.target !== 'main') return; pass.setPipeline(this.tubo); pass.setBindGroup(1, this.grupo); pass.draw(4); }
}
