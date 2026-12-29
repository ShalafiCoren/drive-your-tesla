/** Las cosas de la calle: coches aparcados, farolas, postes de madera con sus cables, contenedores, señales, semáforos, buzones, papeleras e hitos. Van por teselas, como las casas; las reparte tu-barrio/mundo/haz_cosas.py.
 *  Lo que choca lo sabe Suelo: aquí se pregunta qué coche ha movido el jugador y qué ha tirado, y se pinta ahí. Nada de esto entra en el juego público. */
import type { Loader } from '../core/loader';
import { bufferOf, shader } from '../core/gpu';
import { loadPack } from '../core/pack';
import { depthState, entry, layoutOf } from '../render/layouts';
import { conEspejos, type FrameInput, type WorldPart, type WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED_GROUND } from '../render/shared';
import { SITIO } from './sitio';
import type { Suelo } from './suelo';
import { fase } from './trafico';
import codigo from './wgsl/cosas.wgsl?raw';

type Niveles = [number, number][];
interface Tesela { x: number; y: number; n: number; m: number; coche0: number; cosa0: number; coches: Float32Array; modelo: Uint8Array; tinte: Uint8Array; cosas: Float32Array; tipo: Uint8Array; dibujo: Uint8Array; cables: GPUBuffer | null; hilos: number; /** lo que no choca: hitos y tapas */ b: number; blandas: Float32Array; blanda: Uint8Array; /** dibujo de cada una: el tono del asfalto alrededor de una tapa */ dibujob: Uint8Array; /** de los que circulan: lo que han girado sus ruedas y si frenan */ mas?: Float32Array; /** de cada hito: cuánto está tumbado (rad), a qué ritmo y hacia dónde */ dobla: Float32Array }
interface Vista { buf: GPUBuffer; grupo: GPUBindGroup; /** solo valen las `cuantas` primeras */ draws: { coche: boolean; /** número de su clase; −1, un coche */ clase: number; first: number; count: number; de: number; n: number }[]; cuantas: number; /** coches a la vista: van los primeros */ coches: number; hilos: Tesela[] }
const LADO = 250, PLANOS = 92, CABEN = 2048;
/** Metros: hasta dónde se cargan las teselas y cuándo se sueltan; dónde cambia de nivel un coche y dónde deja de pintarse; lo mismo para las cosas altas y para las pequeñas. */
export const LEJOS = { carga: 430, suelta: 600, coche: [26, 75, 340], alta: [55, 330], baja: [40, 170], suelo: [16, 60], cubo: 45, sombra: [40, 90, 150] };
/** Clases de haz_cosas.py, por su nombre: las altas se ven de más lejos; las que llevan dibujo, con el número del primero (ver `senal` en cosas.wgsl) y cuántos tienen; grueso = medio grueso, m: lo que sube al quedar tumbada para no hundirse en el suelo. */
const ALTAS = ['farola', 'poste', 'farola_alta', 'semaforo_brazo', 'semaforo_poste', 'marquesina'], DIBUJOS: Record<string, [number, number]> = { ceda: [0, 1], stop: [1, 1], redonda: [2, 10], cuadrada: [5, 1], placa: [6, 1], cartel: [7, 1], triangulo: [8, 2], curva: [8, 2] }, GRUESO: Record<string, number> = { buzon: .24, papelera: .2, semaforo_poste: .1, armario: .22 }, SUELTOS = ['contenedor', 'iglu', 'armario'];
export { fase };

export class Cosas implements WorldPart {
  readonly name = 'cosas'; ready = false; /** por imagen, para mirar: cosas a la vista y triángulos */ n = 0; tris = 0;
  readonly teselas = new Map<string, Tesela>(); private hay = new Set<string>(); private pide = new Set<string>(); private mal = new Set<string>(); private vistas = new Map<WorldView, Vista>(); private pipes = new Map<string, GPURenderPipeline>(); private layout: GPUBindGroupLayout; private module: GPUShaderModule;
  private vb!: GPUBuffer; private ib!: GPUBuffer; private vc!: GPUBuffer; private ic!: GPUBuffer; private letras!: GPUTexture; /** de las clases con cristales: desde qué punto y cuántos */ private vidrios: ([number, number] | undefined)[] = []; /** metros que ocupa cada clase alrededor de su sitio */ private radios: number[] = []; private modelos: Niveles[] = []; private clases: Niveles[] = []; private nombres: string[] = []; private altas: boolean[] = []; private dibujos: ([number, number] | undefined)[] = []; private hito = -1; private poste = -1; private brazo = -1; private fila = new Float32Array(CABEN * 8); private ojo = [0, 0, 0]; private vez = 0; private antes = [0, 0];
  /** listas de una pasada, siempre las mismas: aquí no se crea nada en cada imagen. De cada cosa a la vista, su tesela, su número (las blandas, −1 − n) y su montón (modelo y nivel); de cada montón, cuántas y desde dónde */ private lt: Tesela[] = []; private kt = new Uint16Array(CABEN); private ki = new Int32Array(CABEN); private kc = new Uint8Array(CABEN); private monton = new Int32Array(256); private desde = new Int32Array(256);
  /** coches que ha empujado el jugador: número → cuánto y alrededor de qué */ private movidos = new Map<number, { x: number; y: number; yaw: number; cx: number; cy: number }>(); /** cosas que ha tirado: número → cuándo y hacia dónde */ private caidas = new Map<number, { t: number; h: number }>();

  /** los coches que circulan, como una tesela más que siempre está; y todas en una lista */ private vivos: Tesela | null = null; private lista: Tesela[] = [];
  private junta() { this.lista = this.vivos ? [this.vivos, ...this.teselas.values()] : [...this.teselas.values()]; }

  constructor(private R: Renderer, private pista: Suelo) { this.layout = layoutOf(R.gpu, 'cosas', [entry.sto(0), entry.tex(1)]); this.module = shader(R.gpu.device, SHARED_GROUND + '\n' + codigo, 'cosas'); }

  async load(_: Loader) {
    const d = this.R.gpu.device, U = GPUBufferUsage, [p, q, i] = await Promise.all([loadPack<{ modelos: { niveles: Niveles }[] }>(SITIO.base + 'coches.pack'), loadPack<{ clases: { nombre: string; niveles: Niveles; vidrio?: [number, number]; radio?: number }[] }>(SITIO.base + 'cosas_mallas.pack'), fetch(SITIO.base + 'cosas/indice.json', { cache: 'no-cache' }).then(r => r.json())]);
    this.clases = q.meta.clases.map(m => m.niveles); this.vidrios = q.meta.clases.map(m => m.vidrio); const N = this.nombres = q.meta.clases.map(m => m.nombre); this.radios = q.meta.clases.map(m => Math.max(1.8, (m.radio ?? 0) + .6)); this.altas = N.map(n => n.startsWith('bombeo') || n.startsWith('marquesina') || ALTAS.includes(n)); this.dibujos = N.map(n => DIBUJOS[n]); this.nombres = N.map(n => n.split('#')[0]); this.hito = N.indexOf('hito'); this.poste = N.indexOf('semaforo_poste'); this.brazo = N.indexOf('semaforo_brazo'); for (const [x, y] of i.teselas) this.hay.add(x + '_' + y); this.modelos = p.meta.modelos.map(m => m.niveles); const [vb, ib, vc, ic, hoja] = await Promise.all([p.bytes('vb'), p.bytes('ib'), q.bytes('vb'), q.bytes('ib'), q.bytes('letras')]);
    this.letras = d.createTexture({ size: [360, 208], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'letras de carteles y matrículas' }); d.queue.writeTexture({ texture: this.letras }, hoja as BufferSource, { bytesPerRow: 360 }, [360, 208]);
    this.vb = bufferOf(d, vb, U.VERTEX, 'coches aparcados'); this.ib = bufferOf(d, ib, U.INDEX, 'coches aparcados: triangulos'); this.vc = bufferOf(d, vc, U.VERTEX, 'cosas de la calle'); this.ic = bufferOf(d, ic, U.INDEX, 'cosas de la calle: triangulos');
    await Promise.all(conEspejos(this.R.main).filter(v => v.target !== 'mirror').map(async v => this.pipes.set(this.llave('cosa', v), await d.createRenderPipelineAsync(this.receta('cosa', v))))); for (const k of ['bajo', 'cable', 'vidrio'] as const) this.pipes.set(this.llave(k, this.R.main), await d.createRenderPipelineAsync(this.receta(k, this.R.main)));
    const w = this.pista.trafico; if (w) { const nada = new Uint8Array(0), cero = new Float32Array(0); this.vivos = { x: 0, y: 0, n: w.coches.length, m: 0, b: 0, hilos: 0, coche0: -1e7, cosa0: 0, coches: w.fila, modelo: w.modelo, tinte: w.tinte, mas: w.mas, cosas: cero, tipo: nada, dibujo: nada, cables: null, blandas: cero, blanda: nada, dibujob: nada, dobla: cero }; this.junta(); }
    const c = this.pista.inicio; await Promise.all(this.cercanas(c.x, c.y, 200).map(k => this.trae(k))); this.ready = true;
  }

  // ---------------------------------------------------------------- teselas
  private lejania(x: number, y: number, px: number, py: number) { return Math.hypot(Math.max(x * LADO - px, px - (x + 1) * LADO, 0), Math.max(y * LADO - py, py - (y + 1) * LADO, 0)); }
  private cercanas(x: number, y: number, r: number): string[] { const s: [number, string][] = [], n = Math.ceil(r / LADO), tx = Math.floor(x / LADO), ty = Math.floor(y / LADO); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const k = (tx + i) + '_' + (ty + j), d = this.lejania(tx + i, ty + j, x, y); if (d < r && this.hay.has(k)) s.push([d, k]); } return s.sort((a, b) => a[0] - b[0]).map(q => q[1]); }
  private async trae(k: string) {
    if (this.teselas.has(k) || this.pide.has(k) || this.mal.has(k)) return; this.pide.add(k); try {
      const p = await loadPack<{ tx: number; ty: number; coche0: number; cosa0: number }>(`${SITIO.base}cosas/${k}.pack`), [coches, modelo, tinte, cosas, tipo, dibujo, hilo, blandas, blanda, dibujob] = await Promise.all(['coches', 'modelo', 'tinte', 'cosas', 'tipo', 'dibujo', 'cables', 'blandas', 'blanda', 'dibujob'].map(n => p.get<any>(n))), m = p.meta;
      const h = hilo.length / 8;      // una hebra por fila (haz_cables.py)
      this.teselas.set(k, { x: m.tx, y: m.ty, n: modelo.length, m: tipo.length, coche0: m.coche0, cosa0: m.cosa0, coches, modelo, tinte, cosas, tipo, dibujo, b: blanda.length, blandas, blanda, dibujob, dobla: new Float32Array(3 * blanda.length), hilos: h, cables: h ? bufferOf(this.R.gpu.device, hilo, GPUBufferUsage.VERTEX, 'cables ' + k) : null }); this.junta();
    } catch (e) { this.mal.add(k); console.warn(`cosas ${k}: ${e}`); } finally { this.pide.delete(k); }
  }

  prepare(f: FrameInput) {
    if (!this.ready) return; const x = f.car[12], y = f.car[13], dt = Math.min(Math.max(f.time - this.hora, 0), .05); this.hora = f.time; this.ojo[0] = f.camera[12]; this.ojo[1] = f.camera[13]; this.ojo[2] = f.camera[14];
    if (this.vez++ % 20 === 0) { if (!this.pide.size) for (const k of this.cercanas(x, y, LEJOS.carga)) if (!this.teselas.has(k) && !this.mal.has(k)) { void this.trae(k); break; } this.teselas.forEach((q, k) => { if (this.lejania(q.x, q.y, x, y) > LEJOS.suelta) { q.cables?.destroy(); this.teselas.delete(k); this.junta(); } }); }
    this.pisa(f, dt);     // ---- lo que ha tocado el jugador
    const G = this.pista.golpes; if (!G) return; const M = this.movidos, C = this.caidas; M.clear(); for (const g of G.walls.parked) if (g.moved) { const k = (Math.min(...g.walls) - this.pista.muro0) >> 2; if (k >= 0) M.set(k, g); }
    if (G.brokenList.length < C.size) C.clear(); for (const k of G.brokenList) if (!C.has(k)) C.set(k, { t: f.time, h: Math.atan2(G.before[0], G.before[1]) });
  }

  /** Los hitos son de goma: el coche los tumba al pasar por encima y se levantan solos, temblando. */
  private pisa(f: FrameInput, dt: number) {
    const M = f.car, x = M[12], y = M[13], ax = x - this.antes[0], ay = y - this.antes[1], anda = Math.abs(ax) + Math.abs(ay) > .004 && Math.abs(ax) + Math.abs(ay) < 4; this.antes[0] = x; this.antes[1] = y; if (!dt) return;
    this.teselas.forEach(t => { if (!t.b || this.lejania(t.x, t.y, x, y) > 60) return; const D = t.dobla; for (let i = 0; i < t.b; i++) {
      if (t.blanda[i] !== this.hito) continue; const o = 3 * i, dx = t.blandas[8 * i] - x, dy = t.blandas[8 * i + 1] - y, a = dx * M[0] + dy * M[1], b = dx * M[4] + dy * M[5];
      if (Math.abs(a) < 1.02 && b > -2.45 && b < 2.35) { if (D[o] < .25) D[o + 2] = anda ? Math.atan2(ax, ay) : Math.atan2(M[4], M[5]); D[o] += (1.42 - D[o]) * (1 - Math.exp(-dt * 24)); D[o + 1] = 0; }
      else if (D[o] || D[o + 1]) { D[o + 1] += (-85 * D[o] - 5.5 * D[o + 1]) * dt; D[o] += D[o + 1] * dt; if (Math.abs(D[o]) < .004 && Math.abs(D[o + 1]) < .04) D[o] = D[o + 1] = 0; }
    } });
  }

  // ---------------------------------------------------------------- pintar
  private llave(que: string, v: WorldView) { return `${que} ${v.format} ${v.frontFace} ${v.target}`; }
  private receta(que: 'cosa' | 'bajo' | 'cable' | 'vidrio', v: WorldView): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module, vec = (n: number, offset: number, shaderLocation: number) => ({ format: ('float32x' + n) as GPUVertexFormat, offset, shaderLocation }), mezcla: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
    const buffers: GPUVertexBufferLayout[] = que === 'cosa' || que === 'vidrio' ? [{ arrayStride: 20, attributes: [vec(3, 0, 0), { format: 'snorm16x2', offset: 12, shaderLocation: 1 }, { format: 'unorm8x4', offset: 16, shaderLocation: 2 }] }] : que === 'cable' ? [{ arrayStride: 32, stepMode: 'instance', attributes: [vec(3, 0, 0), vec(4, 12, 1), { format: 'float32', offset: 28, shaderLocation: 2 }] }] : [];
    return { label: `${que} ${v.name}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module, entryPoint: (que === 'vidrio' ? 'cosa' : que) + '_vs', buffers }, primitive: { topology: que === 'cable' ? 'triangle-strip' : 'triangle-list', cullMode: 'none', frontFace: v.frontFace }, depthStencil: que === 'cosa' ? depthState() : { ...depthState(), depthWriteEnabled: false }, ...(v.format ? { fragment: { module, entryPoint: que === 'cosa' ? (v.target === 'main' ? 'cosa_fs' : 'cosa_lejos') : que + '_fs', targets: [{ format: v.format, ...(que === 'cosa' ? {} : { blend: mezcla }) }] } } : {}) };
  }
  private pipe(que: 'cosa' | 'bajo' | 'cable' | 'vidrio', v: WorldView) { const k = this.llave(que, v); let p = this.pipes.get(k); if (!p) this.pipes.set(k, p = this.R.gpu.device.createRenderPipeline(this.receta(que, v))); return p; }

  /** ¿Queda fuera de lo que ve la vista una bola de radio r? */
  private fuera(f: Float32Array, x: number, y: number, z: number, r: number) { for (let p = PLANOS; p < PLANOS + 20; p += 4) if (f[p] * x + f[p + 1] * y + f[p + 2] * z + f[p + 3] < -r) return true; return false; }
  private apunta(n: number, t: number, i: number, c: number) { this.kt[n] = t; this.ki[n] = i; this.kc[n] = c; this.monton[c]++; }
  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready || v.target === 'mirror') return; const d = this.R.gpu.device; let q = this.vistas.get(v); if (!q) { const buf = d.createBuffer({ size: CABEN * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'cosas a la vista: ' + v.name }); this.vistas.set(v, q = { buf, grupo: d.createBindGroup({ layout: this.layout, label: 'cosas', entries: [{ binding: 0, resource: { buffer: buf } }, { binding: 1, resource: this.letras.createView() }] }), draws: [], cuantas: 0, coches: 0, hilos: [] }); }
    q.hilos.length = 0; q.cuantas = q.coches = 0; const main = v.target === 'main', sombra = v.target === 'shadow', k3 = sombra ? +v.name.replace(/\D/g, '') : 0; if (sombra && k3 > 2) return; if (main) { this.n = this.tris = 0; }
    const f = v.data.f, P = v.data.pos, cx = P[0], cy = P[1], cz = P[2], ox = this.ojo[0], oy = this.ojo[1], oz = this.ojo[2], zoom = main ? v.data.lens.tanX / .6 : 1, F = this.fila, tope = sombra ? LEJOS.sombra[k3] : main ? 1e9 : v.name === 'retro' ? 180 : LEJOS.cubo, L = this.lt, M = this.monton, D = this.desde, nm = 3 * this.modelos.length, nb = nm + 2 * this.clases.length;
    M.fill(0, 0, nb); let n = 0, nt = 0; const [c0, c1, c2] = LEJOS.coche;
    // ---- qué se ve, y con qué malla
    for (const t of this.lista) {
      const lejos = t === this.vivos ? 0 : this.lejania(t.x, t.y, ox, oy) * zoom; if (lejos > c2) continue; if (main && t.hilos && lejos < 260) q.hilos.push(t); const e = nt; L[nt++] = t;
      for (let i = 0, o = 0; i < t.n && n < CABEN; i++, o += 8) { const x = t.coches[o], y = t.coches[o + 1], z = t.coches[o + 2] + .7, r = Math.hypot(x - ox, y - oy, z - oz), l = r * zoom; if (r > tope || l > c2 || this.fuera(f, x - cx, y - cy, z - cz, 3.6)) continue; this.apunta(n++, e, i, 3 * t.modelo[i] + (main ? (l < c0 ? 0 : l < c1 ? 1 : 2) : sombra && r < 45 ? 1 : 2)); }
      if (lejos > LEJOS.alta[1]) continue;
      for (let i = 0, o = 0; i < t.m && n < CABEN; i++, o += 8) { const c = t.tipo[i], alta = this.altas[c], l = alta ? LEJOS.alta : LEJOS.baja, mas = alta ? Math.max(t.cosas[o + 7], 0) / 2 : 0, x = t.cosas[o], y = t.cosas[o + 1], z = t.cosas[o + 2] + (alta ? 4 + mas : 1.1), r = Math.hypot(x - ox, y - oy, z - oz); if (r > tope || r * zoom > l[1] || this.fuera(f, x - cx, y - cy, z - cz, Math.max(alta ? 6.5 + mas : 1.8, this.radios[c]))) continue; this.apunta(n++, e, i, nm + 2 * c + (main && r * zoom < l[0] ? 0 : 1)); }
      for (let i = 0, o = 0; i < t.b && n < CABEN; i++, o += 8) { const c = t.blanda[i], hito = c === this.hito, l = hito ? LEJOS.baja : LEJOS.suelo, x = t.blandas[o], y = t.blandas[o + 1], z = t.blandas[o + 2] + .3, r = Math.hypot(x - ox, y - oy, z - oz); if (r > tope || r * zoom > l[1] || !hito && !main || this.fuera(f, x - cx, y - cy, z - cz, .9)) continue; this.apunta(n++, e, -1 - i, nm + 2 * c + (main && r * zoom < l[0] ? 0 : 1)); }
    }
    // ---- cada montón, seguido, y una orden de pintar por montón
    for (let b = 0, a = 0; b < nb; b++) {
      D[b] = a; const m = M[b]; if (!m) continue; const coche = b < nm, w = coche ? this.modelos[Math.floor(b / 3)][b % 3] : this.clases[(b - nm) >> 1][(b - nm) & 1]; let e = q.draws[q.cuantas]; if (!e) q.draws.push(e = { coche, clase: -1, first: 0, count: 0, de: 0, n: 0 }); e.coche = coche; e.clase = coche ? -1 : (b - nm) >> 1; e.first = w[0]; e.count = w[1]; e.de = a; e.n = m; q.cuantas++; a += m; if (coche) q.coches = a; if (main) this.tris += w[1] / 3 * m;
    }
    const luz = this.pista.trafico?.luz ?? this.hora;
    for (let k = 0; k < n; k++) {
      const t = L[this.kt[k]], i = this.ki[k], b = this.kc[k], e = 8 * D[b]++, S = b < nm ? t.coches : i < 0 ? t.blandas : t.cosas, o = 8 * (i < 0 ? -1 - i : i); for (let j = 0; j < 8; j++) F[e + j] = S[o + j];
      if (b < nm) { F[e + 7] = t.tinte[i] + 8 * t.modelo[i] + (t.mas ? t.mas[i] : 0); const g = this.movidos.get(t.coche0 + i); if (g) { const c = Math.cos(g.yaw), s = Math.sin(g.yaw), x = F[e] - g.cx, y = F[e + 1] - g.cy; F[e] = g.cx + g.x + x * c + y * s; F[e + 1] = g.cy + g.y + y * c - x * s; F[e + 3] += g.yaw; } continue; }
      const c = (b - nm) >> 1, dib = i < 0 ? t.dibujob[-1 - i] : t.dibujo[i], tam = 16 * (2048 + Math.round(100 * S[o + 7]));     // lo que pasa de la altura de su malla, en centímetros
      if (i < 0) { F[e + 7] = tam + dib; const p = 3 * (-1 - i), a = t.dobla[p]; if (a) { const h = t.dobla[p + 2] - F[e + 3]; F[e + 4] = -a * Math.cos(h); F[e + 5] = a * Math.sin(h); } continue; }
      const w = this.dibujos[c]; F[e + 7] = tam + (c === this.brazo ? fase(dib & 1, luz) + 65536 * (dib >> 1) : c === this.poste ? fase(dib, luz) : w ? w[0] + Math.min(dib, w[1] - 1) : dib); const g = this.caidas.get(t.cosa0 + i); if (g) this.tira(F, e, c, g);
    }
    L.fill(null!, nt); if (n) d.queue.writeBuffer(q.buf, 0, F as BufferSource, 0, 8 * n); if (main) this.n = n;
  }
  /** segundos de la imagen de ahora */ private hora = 0;
  /** Una cosa que se ha llevado el coche por delante: las de poste se tumban en el sentido del golpe; un contenedor se aparta y se queda torcido. */
  private tira(F: Float32Array, e: number, c: number, g: { t: number; h: number }) {
    const k = Math.min(1, Math.max(0, this.hora - g.t) / .55), s = k * k * (3 - 2 * k), az = F[e + 6]; if (SUELTOS.includes(this.nombres[c])) { const l = 1.5 * (1 - (1 - k) ** 2); F[e] += Math.sin(g.h) * l; F[e + 1] += Math.cos(g.h) * l; F[e + 3] += (az - .5) * 1.6 * s; return; } const a = 1.50 * s, d = g.h - F[e + 3]; F[e + 4] = -a * Math.cos(d); F[e + 5] = a * Math.sin(d); F[e] += Math.sin(g.h) * .3 * s; F[e + 1] += Math.cos(g.h) * .3 * s; F[e + 2] += (GRUESO[this.nombres[c]] ?? .05) * s;
  }

  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const q = this.vistas.get(v); if (!this.ready || !q?.cuantas) return; pass.setPipeline(this.pipe('cosa', v)); pass.setBindGroup(1, v.around); pass.setBindGroup(2, q.grupo); let de: boolean | null = null;
    for (let k = 0; k < q.cuantas; k++) { const e = q.draws[k]; if (e.coche !== de) { de = e.coche; pass.setVertexBuffer(0, de ? this.vb : this.vc); pass.setIndexBuffer(de ? this.ib : this.ic, 'uint32'); } pass.drawIndexed(e.count, e.n, e.first, 0, e.de); }
  }
  /** Lo que se mezcla encima de lo macizo: lo oscuro de debajo de los coches, los cristales de la parada y los cables. */
  late(pass: GPURenderPassEncoder, v: WorldView) {
    const q = this.vistas.get(v); if (!this.ready || !q || v.target !== 'main') return; pass.setBindGroup(1, v.around); pass.setBindGroup(2, q.grupo); if (q.coches) { pass.setPipeline(this.pipe('bajo', v)); pass.draw(6, q.coches, 0, 0); }
    for (let k = 0, puesto = false; k < q.cuantas; k++) { const e = q.draws[k], w = e.coche ? undefined : this.vidrios[e.clase]; if (!w) continue; if (!puesto) { puesto = true; pass.setPipeline(this.pipe('vidrio', v)); pass.setVertexBuffer(0, this.vc); pass.setIndexBuffer(this.ic, 'uint32'); } pass.drawIndexed(w[1], e.n, w[0], 0, e.de); }
    if (q.hilos.length) { pass.setPipeline(this.pipe('cable', v)); for (const t of q.hilos) { pass.setVertexBuffer(0, t.cables!); pass.draw(30, t.hilos); } }
  }
}
