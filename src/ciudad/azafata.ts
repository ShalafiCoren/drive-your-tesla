/** La figura que da la salida con la bandera, de pie en la tarima de la isleta. Aqui la usa la mascota (rex.ts, con ciudad/rex.pack). El paquete de una figura propia lo hace pipeline/ciudad/azafata.py; no viene. Los movimientos y la tela: azafata/*.mjs.
 *  Aqui solo se coloca y se pinta; que esta haciendo se lo dice el juego (`acto`). */
import type { Loader } from '../core/loader';
import { bufferOf, shader, target } from '../core/gpu';
import { DEPTH, VIEW_BYTES, depthState, entry, layoutOf } from '../render/layouts';
import type { Renderer } from '../render/renderer';
import { conEspejos, type FrameInput, type WorldPart, type WorldView } from '../render/parts';
import { SHARED_GROUND } from '../render/shared';
import { mat4 } from '../core/math';
import codigo from './wgsl/azafata.wgsl?raw';
/** el esqueleto de una figura propia, si se deja junto a su paquete: sin el, solo valen paquetes sin movimientos, como el de la mascota */
const esqueleto: unknown = Object.values(import.meta.glob('./azafata/esqueleto.json', { eager: true, import: 'default' }))[0];
// @ts-ignore: numeros sin tipos
import { Clip, Cuerpo, qconj, qmul, qrot, unidad } from './azafata/clip.mjs';
// @ts-ignore: numeros sin tipos
import { Tela } from './azafata/tela.mjs';

export const AZAFATA_CODE = codigo;
interface Material { nombre: string; tipo: number; base: number[]; rugoso: number; metal: number; laca: number; laca_rugosa: number; brillo: number[]; corte: number; color: string | null; relieve: string | null; orm: string | null }
interface Pieza { nombre: string; material: number; first: number; count: number; cerca: number }
interface Meta { piezas: Pieza[]; materiales: Material[]; huesos: string[]; suelo: number; movimientos: string[]; formas: string[] }
export interface Sitio { x: number; y: number; z: number; mira: number }
/** Que hace: espera; salida (t = segundos desde que se pone en verde, antes negativo); meta. mira = que sigue con la cabeza, en el mundo; aire = velocidad del aire junto a ella, m/s (este, norte); cuadros = que bandera lleva. */
export interface Acto { que: string; t: number; mira?: number[] | null; aire?: number[]; cuadros?: boolean; /** la camara le pasa por delante */ cerca?: boolean }
export type Q = number[]; interface Clip1 { clip: any; cuerpo: any; objeto: { i: number; p: number[]; q: Q; de: number; a: number; radio: number } | null; baja: number }
const PALO = 10, BRISA = [.9, -.5];
const mezcla = (a: Q, b: Q, u: number): Q => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1; return unidad(a.map((x, i) => x + (s * b[i] - x) * u)); };
/** giro de a radianes alrededor de un eje */ export const eje = (e: number[], a: number): Q => { const s = Math.sin(a / 2); return [e[0] * s, e[1] * s, e[2] * s, Math.cos(a / 2)]; };

const MAPA = 1024, LEJOS = 130, CERCA = 9, SOMBRA_LEJOS = 45;
/** Lo que un personaje hace en una imagen: que lleva en la mano y las 17 salchichas que lo resumen (dos puntos y un radio), en sus ejes: x su izquierda, y arriba, z delante. Los huesos quedan puestos en `huesos`. */
export interface Postura { palo: { p: number[]; q: Q } | null; mide: { de: number; a: number; radio: number }; bultos: number[][] }
/** Foco del portico y torres del podio, metros desde los pies: derecha del mundo, norte, arriba. Fuerza: irradiancia / pi a un metro. */
const ALREDEDOR = .64, FOCO = [3.4, -6.2, 5.6, 10.5], FOCO_COLOR = [.97, .97, .95], TORRE_A = [-1.9, -2.6, 3.25, 3], TORRE_B = [-1.9, 2.6, 3.25, 3], TORRE_COLOR = [1, .95, .88];

export class Azafata implements WorldPart {
  readonly name = 'azafata'; ready = false; acto: Acto = { que: 'espera', t: 0 }; /** para las pruebas */ readonly opciones: { foco: number; torres: number; alrededor: number; depura: number; sonrisa?: number } = { foco: 1, torres: 1, alrededor: 1, depura: 0 };
  /** su fichero, y los nombres de sus sombreadores */ protected readonly paquete: string = 'ciudad/azafata.pack'; protected readonly entrada = { vs: 'azafata_vs', fs: 'azafata_fs', sombraVs: 'azafata_sombra_vs', sombraFs: 'azafata_sombra_fs' }; /** media ventana del foco, m, y a que altura mira; cuantas salchichas van por dentro de otras y no hacen sombra */ protected readonly foco = { medio: 1.55, alto: 1.14 }; /** la tela de la bandera (tela.mjs) */ protected readonly pano: Record<string, number> = { ancho: .80, alto: .60, suelo: .02 }; protected dentro = 0; /** el aire que mueve la bandera, m/s: este y norte */ protected readonly brisa: number[] = BRISA; /** de donde esta a la tarima, m: las luces no se mueven con el */ protected corre = [0, 0, 0];
  private layout: GPUBindGroupLayout; private capa: GPUBindGroupLayout; private module: GPUShaderModule; private vb!: GPUBuffer; private ib!: GPUBuffer; private uni: GPUBuffer; private hue: GPUBuffer; private grupo!: GPUBindGroup; private grupoSombra!: GPUBindGroup; private capas: GPUBindGroup[] = []; protected meta!: Meta;
  private mapa: GPUTexture; private pipes = new Map<string, GPURenderPipeline>(); private sombraPipe!: GPURenderPipeline; private clips = new Map<string, Clip1>(); private ahora: Clip1 | null = null; private antes: { m: Clip1; t: number } | null = null; private paso = 1; protected cara = new Float32Array(8); private cabeza = [0, 0]; private pestaneo = 2; protected reloj = 0; private quien: any; private formas!: GPUBuffer;
  private tela: any = null; private telaVb!: GPUBuffer; private telaIb!: GPUBuffer; private telaN = 0; private telaD!: Float32Array; private telaPipes = new Map<string, GPURenderPipeline>(); private telaSombra!: GPURenderPipeline; private conTela = false; protected H!: Float32Array; private datos = new Float32Array(52 + 34 * 4 + 8); private ojos = [0, 0, 0, 0, 0, 0, 0, 0]; private mirada = [0, 0]; private salta = { t: 0, x: 0, y: 0 }; private suelo!: GPURenderPipeline; protected huesos = new Float32Array(52 * 12); private orden: number[] = []; private vista = new Map<WorldView, number>();

  protected sitio: Sitio;
  constructor(private R: Renderer, circuito: { meta: { podio?: Sitio } }, mas = '') {
    if (!circuito.meta.podio) throw new Error('el circuito no dice donde espera la azafata'); this.sitio = circuito.meta.podio;
    const { tex, smp, uni, sto } = entry, d = R.gpu.device; this.layout = layoutOf(R.gpu, 'azafata', [uni(0), sto(1), sto(2), smp(3), tex(4, 'depth', '2d', 2), sto(5)]); this.capa = layoutOf(R.gpu, 'azafata: material', [tex(0, 'float', '2d', 2), tex(1, 'float', '2d', 2), tex(2, 'float', '2d', 2)]);
    this.module = shader(d, SHARED_GROUND + '\n' + codigo + mas, 'azafata'); this.uni = d.createBuffer({ size: this.datos.byteLength, usage: 72, label: 'azafata' }); this.hue = d.createBuffer({ size: this.huesos.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'azafata: huesos' }); this.mapa = target(d, { w: MAPA, h: MAPA, format: DEPTH, label: 'azafata: sombra' });
  }

  async load(loader: Loader) {
    const d = this.R.gpu.device, U = GPUBufferUsage, p = await loader.pack<Meta>(this.paquete), M = this.meta = p.meta, [vb, ib, H] = await Promise.all([p.bytes('vb'), p.bytes('ib'), p.get<Float32Array>('H')]);
    this.vb = bufferOf(d, vb, U.VERTEX, 'azafata: puntos'); this.ib = bufferOf(d, ib, U.INDEX, 'azafata: triangulos'); this.H = H;
    const dv = new DataView(vb.buffer, vb.byteOffset, vb.byteLength), ojo = M.materiales.findIndex(m => m.tipo === 2); for (let e = 0; e < 2; e++) {                 // el centro de cada ojo: de lo que ocupa su bola
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9, z1 = -9; for (let o = 0; o < vb.byteLength; o += 40) { if (dv.getUint8(o + 37) !== ojo) continue; const x = dv.getFloat32(o, true), y = dv.getFloat32(o + 4, true), z = dv.getFloat32(o + 8, true); if ((x < 0) !== (e === 1)) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z1 = Math.max(z1, z); }
      if (x1 > x0) this.ojos.splice(e * 4, 3, (x0 + x1) / 2, (y0 + y1) / 2, z1 - (x1 - x0) / 2);
    }
    if (M.movimientos.length && !esqueleto) throw new Error('azafata: el paquete trae movimientos y falta src/ciudad/azafata/esqueleto.json');
    for (const k of M.movimientos) { const j = JSON.parse(new TextDecoder().decode(await p.bytes('mov_' + k))); const cuerpo = Cuerpo.deJson(esqueleto, j.cuerpo), o = j.notas?.objeto, i = o ? cuerpo.huesos.indexOf(o.hueso) : -1, a = o && qconj(cuerpo.A[i]), clip = new Clip(j), b = clip.marcas.find((m: any) => /^(baja|salida)/i.test(String(m.nombre ?? '')));
      this.clips.set(k, { clip, cuerpo, objeto: o ? { i, p: qrot(a, o.p), q: qmul(a, o.q), de: o.de ?? -.1, a: o.a ?? .8, radio: o.radio ?? .01 } : null, baja: b?.t ?? clip.dur * .5 }); }
    const cuerpo = this.quien = [...this.clips.values()][0]?.cuerpo; this.formas = bufferOf(d, await p.bytes('formas'), U.STORAGE, 'azafata: cara'); this.orden = cuerpo ? M.huesos.map(n => cuerpo.huesos.indexOf(n)) : [];
    const una = (kind: 'color' | 'data' | 'normal', px: number[]) => this.R.textures.source({ width: 4, height: 4, data: new Uint8Array(Array.from({ length: 16 }, () => px).flat()) }, { kind, compress: false, label: 'azafata: liso' }), liso = { color: una('color', [255, 255, 255, 255]), relieve: una('normal', [128, 128, 255, 255]), orm: una('data', [255, 255, 255, 255]) };
    this.faldas = M.materiales.reduce((s, m, i) => s + (/falda/.test(m.nombre) ? 2 ** i : 0), 0); const hechas = new Map<string, Promise<GPUTexture>>(), trae = (k: string | null, kind: 'color' | 'data' | 'normal', si: GPUTexture) => { if (!k) return Promise.resolve(si); let t = hechas.get(k + kind); if (!t) hechas.set(k + kind, t = p.bytes('dib_' + k).then(b => this.R.textures.image(b, { kind, compress: true, label: 'azafata: ' + k }))); return t; };
    this.capas = await Promise.all(M.materiales.map(async m => { const [c, n, o] = await Promise.all([trae(m.color, 'color', liso.color), trae(m.relieve, 'normal', liso.relieve), trae(m.orm, 'data', liso.orm)]); return d.createBindGroup({ layout: this.capa, label: 'azafata: ' + m.nombre, entries: [c, n, o].map((t, binding) => ({ binding, resource: t.createView() })) }); }));
    const mats = new Float32Array(M.materiales.length * 12); M.materiales.forEach((m, i) => { const oreja = m.nombre === 'piel_oreja'; mats.set([...m.base, m.rugoso, m.laca, oreja ? 1 : m.laca_rugosa, m.metal, m.corte, ...m.brillo, m.tipo], i * 12); }); const bm = bufferOf(d, mats, U.STORAGE, 'azafata: materiales');
    const muestra = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }), grupo = (t: GPUTexture) => d.createBindGroup({ layout: this.layout, label: 'azafata', entries: [{ binding: 0, resource: { buffer: this.uni } }, { binding: 1, resource: { buffer: this.hue } }, { binding: 2, resource: { buffer: bm } }, { binding: 3, resource: muestra }, { binding: 4, resource: t.createView() }, { binding: 5, resource: { buffer: this.formas } }] });
    this.grupo = grupo(this.mapa); this.grupoSombra = grupo(target(d, { w: 1, h: 1, format: DEPTH, label: 'azafata: nada' })); const v = this.R.main;
    if (!cuerpo || [...this.clips.values()].some(q => q.objeto)) {           // la bandera: la tela y su palo, en los mismos puntos
      const T = this.tela = new Tela(this.pano), n = T.puntos.length / 3, N = n + PALO * 2 + 2, caras: number[] = [...T.caras]; for (let k = 0; k < PALO; k++) { const a = n + k * 2, b = n + (k + 1) % PALO * 2; caras.push(a, b, a + 1, b, b + 1, a + 1, n + PALO * 2, b, a, n + PALO * 2 + 1, a + 1, b + 1); }
      this.telaD = new Float32Array(N * 8).fill(0); for (let k = 0; k < N; k++) { this.telaD[k * 8 + 6] = k < n ? T.uv[k * 2] : -1; this.telaD[k * 8 + 7] = k < n ? T.uv[k * 2 + 1] : 0; } this.telaN = caras.length; this.telaVb = d.createBuffer({ size: this.telaD.byteLength, usage: U.VERTEX | U.COPY_DST, label: 'bandera' }); this.telaIb = bufferOf(d, new Uint16Array(caras), U.INDEX, 'bandera: triangulos');
      await Promise.all([d.createRenderPipelineAsync(this.recetaTela(null)).then(q => this.telaSombra = q), ...conEspejos(v).slice(0, 2).map(w => d.createRenderPipelineAsync(this.recetaTela(w)).then(q => this.telaPipes.set(this.llave(w), q)))]);
    }
    this.suelo = await d.createRenderPipelineAsync({ label: 'azafata: su sombra en la tarima', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module: this.module, entryPoint: 'azafata_suelo_vs' }, primitive: { topology: 'triangle-strip' }, depthStencil: { ...depthState(false), depthBias: 2, depthBiasSlopeScale: 1 },
      fragment: { module: this.module, entryPoint: 'azafata_suelo_fs', targets: [{ format: v.format!, blend: { color: { srcFactor: 'zero', dstFactor: 'src' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] } });
    [this.sombraPipe] = await Promise.all([d.createRenderPipelineAsync(this.receta(null)), ...conEspejos(v).slice(0, 2).map(w => d.createRenderPipelineAsync(this.receta(w)).then(q => this.pipes.set(this.llave(w), q)))]); this.R.before.push(enc => this.sombra(enc)); this.ready = true;
  }
  private llave(v: WorldView) { return `${v.format} ${v.frontFace}`; }
  private receta(v: WorldView | null): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module; return { label: v ? `azafata ${v.name}` : 'azafata: sombra', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout, this.capa] }), vertex: { module, entryPoint: v ? this.entrada.vs : this.entrada.sombraVs, buffers: [{ arrayStride: 40, attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }, { format: 'snorm16x2', offset: 12, shaderLocation: 1 }, { format: 'float32x2', offset: 16, shaderLocation: 2 }, { format: 'uint8x4', offset: 24, shaderLocation: 3 }, { format: 'unorm8x4', offset: 28, shaderLocation: 4 }, { format: 'unorm8x4', offset: 32, shaderLocation: 5 }, { format: 'uint8x4', offset: 36, shaderLocation: 6 }] }] },
      primitive: { topology: 'triangle-list', cullMode: 'none', frontFace: v?.frontFace ?? 'ccw' }, depthStencil: depthState(), ...(v?.format ? { fragment: { module, entryPoint: this.entrada.fs, targets: [{ format: v.format }] } } : this.entrada.sombraFs ? { fragment: { module, entryPoint: this.entrada.sombraFs, targets: [] } } : {}) };
  }

  private recetaTela(v: WorldView | null): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module; return { label: v ? `bandera ${v.name}` : 'bandera: sombra', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module, entryPoint: v ? 'azafata_tela_vs' : 'azafata_tela_sombra_vs', buffers: [{ arrayStride: 32, attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }, { format: 'float32x3', offset: 12, shaderLocation: 1 }, { format: 'float32x2', offset: 24, shaderLocation: 2 }] }] },
      primitive: { topology: 'triangle-list', cullMode: 'none', frontFace: v?.frontFace ?? 'ccw' }, depthStencil: depthState(), ...(v?.format ? { fragment: { module, entryPoint: 'azafata_tela_fs', targets: [{ format: v.format }] } } : {}) };
  }

  /** Lo que toca segun la carrera. verde = segundos desde el verde; coche = el del jugador; camara = sitio de la camara. Mira al coche si esta cerca, y a la camara cuando le pasa por delante. */
  carrera(r: { verde: number | null; meta: boolean; desde: number; reloj: number; menu?: boolean }, coche: { x: number; y: number; z: number; vx: number; vy: number; yaw: number }, camara: ArrayLike<number>) {
    const q = this.clips.get('salida'), S = this.sitio, v = r.verde, en = q && v !== null && v > -q.baja && v < q.clip.dur - q.baja, dx = coche.x - S.x, dy = coche.y - S.y, d2 = dx * dx + dy * dy, a = .4 * Math.exp(-d2 / 42), cerca = Math.hypot(camara[0] - S.x, camara[1] - S.y, camara[2] - S.z - 1.7);
    const ahora = v ?? r.reloj; if (Math.abs(ahora - this.relojAntes) > .5) this.salto = true; this.relojAntes = ahora; const sube = this.clips.get('sube')?.clip.dur ?? 0, meta = r.meta && this.clips.has('meta');
    this.acto = { que: en ? 'salida' : meta ? r.desde < sube ? 'sube' : 'meta' : 'espera', t: en ? v : meta ? r.desde < sube ? r.desde : r.desde - sube : r.reloj, mira: cerca < 4.6 ? [camara[0], camara[1], camara[2]] : d2 < 6400 ? [coche.x, coche.y, coche.z + 1.1] : null, aire: [coche.vx * a, coche.vy * a], cuadros: v !== null && v > 30, cerca: cerca < 4.6 };
  }

  /** Metros de la camara a ella. */
  private lejos(v: WorldView) { const [x, y, z] = v.data.pos; return Math.hypot(x - this.sitio.x, y - this.sitio.y, z - this.sitio.z - 1); }
  /** El segundo del movimiento: el de salida baja la bandera justo en verde; los demas dan vueltas con el reloj. */
  private segundo(m: Clip1, A: Acto) { return A.que === 'salida' && m === this.clips.get('salida') ? Math.max(0, Math.min(m.clip.dur, A.t + m.baja)) : m.clip.bucle ? A.t : Math.min(Math.max(0, A.t), m.clip.dur); }
  prepare(i: FrameInput) {
    if (!this.ready) return; const S = this.sitio, a = S.mira * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), A = this.acto, dt = Math.min(.1, Math.max(0, i.dt)), B = this.huesos, D = this.datos; const donde = i.camera; if (Math.hypot(donde[12] - S.x, donde[13] - S.y, donde[14] - S.z - 1) > LEJOS + 20) { this.salto = true; this.conTela = false; return; } this.reloj += dt; const { palo, mide, bultos } = this.postura(i, dt, s, c), F = this.cara, luz = (q: number[]) => [q[0] + this.corre[0], q[1] + this.corre[1], q[2] + this.corre[2]], foco = luz(FOCO);
    D.set([S.x, S.y, S.z, this.opciones.depura, ...foco, FOCO[3] * this.opciones.foco, ...FOCO_COLOR, ALREDEDOR * this.opciones.alrededor, ...luz(TORRE_A), TORRE_A[3] * this.opciones.torres, ...luz(TORRE_B), TORRE_B[3] * this.opciones.torres, ...TORRE_COLOR, this.dentro]); D.set(F, 40); D[48] = A.cuadros ? 0 : 1; D[49] = this.mirada[0]; D[50] = this.mirada[1]; D.set(this.ojos, 188);
    // el foco mira al pecho; la profundidad va al reves, como en todo el motor: cerca = 1
    const pecho = [0, 0, this.foco.alto], w = [foco[0] - pecho[0], foco[1] - pecho[1], foco[2] - pecho[2]], l = Math.hypot(w[0], w[1], w[2]), z = w.map(q => q / l), rl = Math.hypot(z[0], z[1]), e1 = [-z[1] / rl, z[0] / rl, 0], u = [z[1] * e1[2] - z[2] * e1[1], z[2] * e1[0] - z[0] * e1[2], z[0] * e1[1] - z[1] * e1[0]], g = l / this.foco.medio, near = l - 2.4, far = l + 2.4, P = mat4.create();
    const dot = (e: number[]) => -(e[0] * foco[0] + e[1] * foco[1] + e[2] * foco[2]), filas = [[...e1, dot(e1)].map(q => q * g), [...u, dot(u)].map(q => q * g), [0, 0, 0, 0], [...z.map(q => -q), -dot(z)]], An = near / (far - near), Bz = far * near / (far - near);
    // z / w = (Bz - A w) / w: 1 en near, 0 en far
    filas[2] = filas[3].map((q, j) => -An * q + (j === 3 ? Bz : 0)); for (let f = 0; f < 4; f++) for (let j = 0; j < 4; j++) P[j * 4 + f] = filas[f][j]; D.set(P, 24);
    bultos.forEach((b, k) => { const o = 52 + k * 8; for (let e = 0; e < 2; e++) { const x = b[e * 3], y = b[e * 3 + 1], z = b[e * 3 + 2]; D[o + e * 4] = -c * x + s * z; D[o + e * 4 + 1] = s * x + c * z; D[o + e * 4 + 2] = y; } D[o + 3] = b[6]; }); { const g = 1 + .45 * Math.sin(this.reloj * 1.3) * Math.sin(this.reloj * .47 + 1); D[191] = this.brisa[0] * g + (A.aire?.[0] ?? 0); D[195] = this.brisa[1] * g + (A.aire?.[1] ?? 0); D[51] = this.faldas; } this.R.gpu.queue.writeBuffer(this.uni, 0, D); this.R.gpu.queue.writeBuffer(this.hue, 0, B);
    // ---- la bandera, en los ejes de ella; el viento llega del mundo
    this.conTela = !!(this.tela && palo); if (this.tela && palo) {
      const T = this.tela, o = mide, duro = bultos.slice(0, 17 - this.dentro), g = 1 + .45 * Math.sin(this.reloj * 1.3) * Math.sin(this.reloj * .47 + 1), wx = this.brisa[0] * g + (A.aire?.[0] ?? 0), wy = this.brisa[1] * g + (A.aire?.[1] ?? 0), viento = [-c * wx + s * wy, 0, s * wx + c * wy]; if (this.salto) { if (this.colgada) T.lleva(palo, duro); else { T.pon(palo, undefined, duro); this.cae = 40; this.colgada = true; } this.salto = false; } if (this.cae > 0) { const n = i.cut ? 40 : 3; for (let k = 0; k < n && this.cae > 0; k++, this.cae--) T.avanza(1 / 30, palo, viento, duro); }   /* recien colgada, la primera vez, sale tiesa: se la deja caer; de golpe si es un corte, y si no, poco a poco. Despues, en los saltos, va con el palo tal como estaba: dejarla caer otra vez costaba un tiron */ T.avanza(dt, palo, viento, duro);
      const V = this.telaD, N = T.puntos.length / 3, pon = (k: number, p: ArrayLike<number>, q: ArrayLike<number>, j = 0) => { V[k * 8] = -c * p[j] + s * p[j + 2]; V[k * 8 + 1] = s * p[j] + c * p[j + 2]; V[k * 8 + 2] = p[j + 1]; V[k * 8 + 3] = -c * q[j] + s * q[j + 2]; V[k * 8 + 4] = s * q[j] + c * q[j + 2]; V[k * 8 + 5] = q[j + 1]; }; for (let k = 0; k < N; k++) pon(k, T.puntos, T.normales, k * 3);
      const pt = (x: number, y: number, z: number) => { const e = qrot(palo.q, [x, y, z]); return [palo.p[0] + e[0], palo.p[1] + e[1], palo.p[2] + e[2]]; }; for (let k = 0; k < PALO; k++) { const f = k / PALO * 2 * Math.PI, q = qrot(palo.q, [Math.cos(f), 0, Math.sin(f)]); for (let e = 0; e < 2; e++) pon(N + k * 2 + e, pt(Math.cos(f) * o.radio, e ? o.a : o.de, Math.sin(f) * o.radio), q); } pon(N + PALO * 2, pt(0, o.de, 0), qrot(palo.q, [0, -1, 0])); pon(N + PALO * 2 + 1, pt(0, o.a + .012, 0), qrot(palo.q, [0, 1, 0])); this.R.gpu.queue.writeBuffer(this.telaVb, 0, V);
    }
  }
  /** Donde esta cada hueso en esta imagen (los deja en `huesos`), la cara, y lo que lleva en la mano. s y c: seno y coseno de hacia donde mira el sitio. */
  protected postura(i: FrameInput, dt: number, s: number, c: number): Postura {
    const S = this.sitio, A = this.acto, B = this.huesos;
    // del avatar (x su izquierda, y arriba, z delante) al mundo (este, norte, arriba): izquierda = (-c, s, 0), delante = (s, c, 0)
    const m = this.clips.get(A.que) ?? this.clips.get('espera')!, t = this.segundo(m, A); if (m !== this.ahora) { this.antes = this.ahora && !i.cut ? { m: this.ahora, t: this.hasta } : null; this.ahora = m; this.paso = this.antes ? 0 : 1; } this.paso = Math.min(1, this.paso + dt / .45);
    let { giros, cadera } = m.clip.en(t); if (this.antes && this.paso < 1) { const u = this.paso * this.paso * (3 - 2 * this.paso), v = this.antes.m.clip.en(this.antes.t += dt); giros = giros.map((q: Q, k: number) => mezcla(v.giros[k], q, u)); cadera = cadera.map((x: number, k: number) => v.cadera[k] + (x - v.cadera[k]) * u); } this.hasta = t;
    const { R, X } = m.cuerpo.coloca(giros, cadera) as { R: Q[]; X: number[][] }, C = m.cuerpo, n = (k: string): number => C.indice[k];
    const tuerce = (raiz: number, q: Q) => { const o = X[raiz].slice(); for (let k = raiz; k < R.length; k++) { let p = k; while (p > raiz) p = C.padre[p]; if (p !== raiz) continue; R[k] = qmul(q, R[k]); const d = qrot(q, [X[k][0] - o[0], X[k][1] - o[1], X[k][2] - o[2]]); X[k] = [o[0] + d[0], o[1] + d[1], o[2] + d[2]]; } };
    // ---- esperar no es estar quieta: el tronco se balancea y gira un poco, y la bandera va con el
    this.vaiven += ((A.que === 'espera' ? 1 : 0) - this.vaiven) * (i.cut ? 1 : 1 - Math.exp(-dt * 2)); if (this.vaiven > .01 && n('Spine') !== undefined) { const w = this.reloj, g = this.vaiven * Math.PI / 180; tuerce(n('Spine'), qmul(eje([0, 0, 1], g * (1.7 * Math.sin(1.32 * w) + .6 * Math.sin(2.95 * w + 1))), eje([0, 1, 0], g * 2.6 * Math.sin(.83 * w + .4)))); }
    // ---- la mirada: la cabeza y el cuello siguen al coche sin forzar la postura
    const cu = n('Neck'), ca = n('Head'); if (A.mira) {
      const dx = A.mira[0] - S.x, dy = A.mira[1] - S.y, dz = A.mira[2] - S.z - X[ca][1], v = [-c * dx + s * dy, dz, s * dx + c * dy], f = qrot(R[ca], [0, 0, 1]), w = Math.atan2(v[0], v[2]) - Math.atan2(f[0], f[2]), k = 1 - Math.exp(-dt * 5), y = Math.atan2(Math.sin(w), Math.cos(w)), p = Math.atan2(v[1], Math.hypot(v[0], v[2])) - Math.asin(Math.max(-1, Math.min(1, f[1])));
      const q = [Math.abs(y) > 2.2 ? 0 : Math.max(-.95, Math.min(.95, y)), Math.max(-.35, Math.min(.35, p))]; for (let e = 0; e < 2; e++) this.cabeza[e] += (q[e] - this.cabeza[e]) * (i.cut ? 1 : k);
    } else for (let e = 0; e < 2; e++) this.cabeza[e] *= Math.exp(-dt * 3);
    if (Math.abs(this.cabeza[0]) + Math.abs(this.cabeza[1]) > .002) {
      const gira = (raiz: number, parte: number) => { const f = qrot(R[ca], [0, 0, 1]), l = Math.hypot(f[0], f[2]) || 1; tuerce(raiz, qmul(eje([0, 1, 0], this.cabeza[0] * parte), eje([-f[2] / l, 0, f[0] / l], -this.cabeza[1] * parte * -1))); };
      gira(cu, .42); gira(ca, .58);
    }
    // ---- los ojos: llegan antes que la cabeza, y cada poco dan un saltito, como los de cualquiera
    { let gy = 0, gp = 0; if (A.mira) { const dx = A.mira[0] - S.x, dy = A.mira[1] - S.y, dz = A.mira[2] - S.z - X[ca][1] - .085, q = qrot(qconj(R[ca]), [-c * dx + s * dy, dz, s * dx + c * dy]), y = Math.atan2(q[0], q[2]), p = Math.atan2(q[1], Math.hypot(q[0], q[2])); if (Math.abs(y) < 1.6) { gy = Math.max(-.42, Math.min(.42, y)); gp = Math.max(-.22, Math.min(.22, p)); } }
      const J = this.salta; J.t -= dt; if (J.t < 0) { const z = (n: number) => { const f = Math.sin(this.reloj * n) * 43758.5453; return f - Math.floor(f); }; J.t = .35 + 1.5 * z(12.9898); J.x = (z(78.233) - .5) * .11; J.y = (z(39.425) - .5) * .06; }
      const u = i.cut ? 1 : 1 - Math.exp(-dt * 26); this.mirada[0] += (gy + J.x - this.mirada[0]) * u; this.mirada[1] += (gp + J.y - this.mirada[1]) * u; }
    this.orden.forEach((k, h) => {
      const q = R[k], p = X[k], cols = [qrot(q, [1, 0, 0]), qrot(q, [0, 1, 0]), qrot(q, [0, 0, 1])], hx = this.H[h * 3], hy = this.H[h * 3 + 1], hz = this.H[h * 3 + 2], t = [0, 1, 2].map(r => p[r] - cols[0][r] * hx - cols[1][r] * hy - cols[2][r] * hz), o = h * 12;
      for (let j = 0; j < 4; j++) { const e = j < 3 ? cols[j] : t; B[o + j] = -c * e[0] + s * e[2]; B[o + 4 + j] = s * e[0] + c * e[2]; B[o + 8 + j] = e[1]; }
    });
    // ---- la cara: parpadea cada pocos segundos y sonrie, mas al dar la salida y en la meta
    const E = m.clip.escalares as string[], esc = (k: string, si: number) => E.includes(k) ? m.clip.escalar(k, t) as number : si; this.pestaneo -= dt; if (this.pestaneo < -.17) this.pestaneo = 1.6 + 3.4 * Math.abs(Math.sin(this.reloj * 12.9898)); const cierra = this.pestaneo < 0 ? Math.sin(Math.PI * Math.min(1, -this.pestaneo / .17)) : 0, F = this.cara, r = this.opciones.sonrisa ?? Math.min(.68, esc('sonrisa', .3) * .85 + (A.cerca ? .24 : 0)), k = 1 - Math.exp(-dt * 6), abre = Math.max(0, esc('abre', 0)) * .55, guino = E.includes('ojo_i') ? 1 - Math.min(1, m.clip.escalar('ojo_i', t)) : cierra; F[0] = F[1] = Math.min(1, .17 + .10 * F[2] + guino * .83); F[5] += (abre - F[5]) * k; F[2] += (r - F[2]) * k; F[3] = F[2] * .92; F[4] += (Math.max(0, esc('ceja', .1)) - F[4]) * k;
    if (i.cut && A.cerca) this.pestaneo = .62; const o = m.objeto, d = o && qrot(R[o.i], o.p); return { palo: o && d ? { p: [X[o.i][0] + d[0], X[o.i][1] + d[1], X[o.i][2] + d[2]], q: qmul(R[o.i], o.q) } : null, mide: o ?? { de: 0, a: 0, radio: 0 }, bultos: this.bultos(C, R, X) };
  }
  private vaiven = 0; /** que materiales son falda, un bit por cada uno */ private faldas = 0; private cae = 0; private colgada = false; private hasta = 0; /** el reloj ha saltado (repeticion, vuelta a la salida): la tela se cuelga de nuevo. Un corte de camara no la toca */ protected salto = true; protected relojAntes = 0;
  /** El cuerpo en salchichas, para que la tela no lo atraviese (de mueve.mjs). */
  private bultos(C: any, R: Q[], X: number[][]) {
    const i = (n: string): number => C.indice[n], k = Math.abs(C.H[i('LeftArm')][0] - C.H[i('RightArm')][0]) / .2624, en = (n: string, x = 0, y = 0, z = 0) => { const p = X[i(n)], d = qrot(R[i(n)], [x * k, y * k, z * k]); return [p[0] + d[0], p[1] + d[1], p[2] + d[2]]; };
    return [[...en('Head', 0, .02, -.02), ...en('Head', 0, .12, .01), .128 * k], [...en('Neck', 0, -.03, -.03), ...en('Neck', 0, .06, -.02), .10 * k], [...en('Spine1'), ...en('Spine2', 0, .07, .03), .135 * k], [...en('Hips', 0, .05, 0), ...en('Hips', 0, -.05, 0), .17 * k], [...en('Hips', 0, -.10, 0), ...en('Hips', 0, -.20, 0), .22 * k],
      ...['Left', 'Right'].flatMap(l => [[...en(l + 'UpLeg', 0, -.12, 0), ...en(l + 'Leg'), .085 * k], [...en(l + 'Leg'), ...en(l + 'Foot'), .065 * k], [...en(l + 'Arm'), ...en(l + 'ForeArm'), .055 * k], [...en(l + 'ForeArm'), ...en(l + 'Hand'), .045 * k], [...en(l + 'Hand'), ...en(l + 'HandMiddle1'), .042 * k], [...en(l + 'Foot', 0, -.03, 0), ...en(l + 'ToeBase'), .04 * k]])];
  }
  private pieza(pass: GPURenderPassEncoder, cerca: boolean) { let g = -1; for (const q of this.meta.piezas) { if (q.cerca && !cerca) continue; if (q.material !== g) pass.setBindGroup(3, this.capas[g = q.material]); pass.drawIndexed(q.count, 1, q.first); } }
  private sombra(enc: GPUCommandEncoder) {
    if (!this.ready || this.lejos(this.R.main) > SOMBRA_LEJOS) return; const p = enc.beginRenderPass({ label: 'azafata: sombra', colorAttachments: [], depthStencilAttachment: { view: this.mapa.createView(), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'store' }, timestampWrites: this.R.timer.pass('azafata: sombra') });
    p.setPipeline(this.sombraPipe); p.setBindGroup(0, this.R.group, [this.R.main.slot * VIEW_BYTES]); p.setBindGroup(1, this.R.aroundNone); p.setBindGroup(2, this.grupoSombra); p.setVertexBuffer(0, this.vb); p.setIndexBuffer(this.ib, 'uint32'); this.pieza(p, false); if (this.conTela) { p.setPipeline(this.telaSombra); p.setVertexBuffer(0, this.telaVb); p.setIndexBuffer(this.telaIb, 'uint16'); p.drawIndexed(this.telaN); } p.end();
  }
  late(pass: GPURenderPassEncoder, v: WorldView) { if (!this.ready || v !== this.R.main || (this.vista.get(v) ?? 1e9) > SOMBRA_LEJOS) return; pass.setPipeline(this.suelo); pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.grupo); pass.draw(4); }
  cull(_: GPUCommandEncoder, v: WorldView) { if (this.ready) this.vista.set(v, v.target === 'main' || v.target === 'mirror' ? this.lejos(v) : 1e9); }
  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const d = this.vista.get(v) ?? 1e9; if (!this.ready || d > (v.target === 'main' ? LEJOS : 60)) return; const k = this.llave(v); let q = this.pipes.get(k); if (!q) this.pipes.set(k, q = this.R.gpu.device.createRenderPipeline(this.receta(v)));
    pass.setPipeline(q); pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.grupo); pass.setVertexBuffer(0, this.vb); pass.setIndexBuffer(this.ib, 'uint32'); this.pieza(pass, d < CERCA && v.target === 'main');
    if (this.conTela) { let f = this.telaPipes.get(k); if (!f) this.telaPipes.set(k, f = this.R.gpu.device.createRenderPipeline(this.recetaTela(v))); pass.setPipeline(f); pass.setVertexBuffer(0, this.telaVb); pass.setIndexBuffer(this.telaIb, 'uint16'); pass.drawIndexed(this.telaN); }
  }
}
