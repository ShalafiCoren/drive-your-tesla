/** Las plantas del barrio: pinos, setos, palmeras, buganvillas. Las formas vienen de tu-barrio/mundo/plantas/plantas.pack (planta.py y especies.py); donde va cada una, de la lista `verde` de cada tesela:
 *  f32 de 8 por planta: x, y, z del pie, alto, ancho, rumbo (rad), especie (especies.json) y tono 0..1.
 *
 *    const verde = new Verde(R); await verde.load(loader); R.parts.push(verde);
 *    verde.tesela('3_-2', datos);   verde.tesela('3_-2', null);          // entra y sale
 *
 *  Nada de esto entra en el juego publico. Aqui se elige que se ve en cada vista y con cuantas piezas; los triangulos los saca el sombreador (wgsl/verde.wgsl). De lejos, los arboles son un dibujo de ocho vistas que se pinta al cargar con la propia planta. */
import { bufferOf, shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { mat4 } from '../core/math';
import { loadPack } from '../core/pack';
import { DEPTH, HDR, VIEW_BYTES, depthState, entry, layoutOf } from '../render/layouts';
import type { WorldPart, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED } from '../render/shared';
import { reduce, tuboMitad } from './marcas';
import { SITIO } from './sitio';
import codigo from './wgsl/verde.wgsl?raw';

interface Grupo { forma: number; first: number; count: number; fijas: number; lado: number }
interface Variante { especie: number; alto: number; ancho: number; modulo: number; lo: number[]; size: number[]; radio: number; techo: number; suelo: number; grupos: Grupo[]; cortes: number[]; palos: number; tinte: number[][]; corteza: number[][]; viento: number; /** metros desde los que es un dibujo; 0 = nunca */ dibujo: number; /** desde donde ya no se pinta */ lejos?: number; crece?: number; /** entre que tonos vale: naranjos con mas o menos fruta, buganvilla morada o roja */ tonos?: number[]; /** setos: 1 = remata por +X, 2 = suelto */ remate?: number; /** piezas mas pequenas de lo normal */ fino?: number; /** hierba de un palmo: cuanto mide de alto respecto a lo que se pide. El ancho sale del modelo */ brote?: number }
interface Casilla { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; de: number; n: number; /** metros desde los que no queda nada que pintar aqui dentro */ lejos: number; brotes: boolean }
interface Trozo { datos: Float32Array; vari: Uint16Array; casillas: Casilla[]; base: number }
interface Tramo { v: number; nivel: number; base: number; n: number }
interface Lista { cap: number; buf: GPUBuffer; grupo: GPUBindGroup; datos: Uint32Array<ArrayBuffer>; reales: Float32Array<ArrayBuffer>; tramos: Tramo[] }

const AGUJAS = 0, BOLA = 3, ABANICO = 4, PLACA = 5, /** los que llevan mechones de pino; las demas agujas son ramos de olivo */ PINOS = new Set([0, 1, 25]), DIBUJO = 8, NIVELES = 9;
/** Parte de las piezas que como mucho se pinta en cada nivel; el 7 son solo las fijas (el nucleo de los setos) y el 8 el dibujo. */
const PARTE = [1, 1, 1, .5, .25, .125, .0625, 0];
/** Triangulos por pieza: forma y nivel. Y caras y grueso minimo de las ramas. */
const TRI = [[18, 9, 6, 4, 3, 3, 3, 3], [4, 4, 2, 2, 2, 2, 2, 2], [3, 3, 1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2], [5, 3, 3, 3, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2], [14, 8, 6, 5, 4, 3, 3, 3]], /** en los mapas de sombra: la mancha es la misma con menos */ TRI_SOMBRA = [[6, 4, 3, 3, 3, 3, 3, 3], [2, 2, 2, 2, 2, 2, 2, 2], [1, 1, 1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2], [3, 3, 1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2], [8, 6, 5, 4, 3, 3, 3, 3]], CARAS = [10, 8, 6, 5, 4, 3, 3, 3], CORTE = [0, 0, 1, 1, 2, 2, 3, 3];
const REJA = 32, PLANOS = 92, /** lo mas que se ensancha un arbol sobre su modelo: un cipres apuntado con 17 m de ancho salia en trozos sueltos */ ESTIRA = 2.4;

/** Del color de una hoja suelta al de la copa entera, especie a especie: rojo, verde, azul; cuantas veces mas claras salen las hojas que dan al sol; y su lustre. Medido contra las fotos de la calle a mediodia (rallybench/obra_dia/mide_zonas.py): con el mismo ajuste para todas, pinos y palmeras salian el doble de claros que en la foto y los setos la mitad, y entre el sol y la sombra no habia salto. */
/** Cuanta luz le falta o le sobra al dibujo de lejos, medido con el mismo arbol en piezas y en dibujo, uno al lado del otro. */
const DE_LEJOS: Record<number, number> = { 0: .66, 1: .66, 25: .66, 13: 1.44, 24: .62, 31: .86 };
const PINO = [1.10, 1.19, .94, 2.05, 1], PALMA = [.47, .55, .62, 1.25, 1], FICUS = [1.05, 1.24, 1.62, 1.65, 3], SETO = [3.0, 3.2, 4.1, 1.1, 1], CITRICO = [.80, .92, .90, 1.5, 1.4], SUELTO = [.95, 1.10, 1.05, 1.1, 1], TREPA = [.92, 1.02, .90, 1.45, 1], COPA: Record<number, number[]> = { 5: TREPA, 20: TREPA, 21: TREPA, 0: PINO, 1: PINO, 25: PINO, 8: PALMA, 9: PALMA, 10: PALMA, 19: PALMA, 22: PALMA, 29: PALMA, 32: PALMA, 13: FICUS, 24: FICUS, 31: FICUS, 2: SETO, 3: SETO, 4: SETO, 26: SETO, 27: SETO, 6: CITRICO, 7: CITRICO, 16: SUELTO, 17: SUELTO, 33: [1, 1.05, 1, 1.15, .4] }, COPA_RESTO = [.72, .86, .84, 1.6, 1];

/** Una copa muy densa tapa casi todas sus piezas con las de delante: se cuentan las capas que forman (lo que cubren todas juntas entre lo que ocupa la copa de perfil), y si pasan de 16 empieza a aligerarse antes. */
function capas(m: Variante): number { const cubre = m.grupos.reduce((s, g) => s + (g.forma === BOLA || g.forma === PLACA ? 0 : g.count * g.lado * g.lado), 0), copa = Math.max(m.size[0], m.size[1], .3) * Math.max(m.size[2], .3) * .7; return Math.min(1, Math.max(.45, Math.sqrt(16 * copa / Math.max(cubre, 1e-6)))); }

export class Verde implements WorldPart {
  readonly name = 'verde'; ready = false; readonly opciones = { /** pixeles que mide una pieza: menos = mas piezas */ pieza: 12, /** metros a los que se sigue pintando algo */ lejos: 900 }; /** plantas y triangulos de la ultima imagen */ cuenta = { plantas: 0, triangulos: 0, dibujos: 0 };
  private meta: Variante[] = []; private de: number[][] = []; private trozos = new Map<string, Trozo>(); private sucio = false; private total = 0; private uno: GPUBindGroupLayout; private dos: GPUBindGroupLayout; private modulo: GPUShaderModule; private pipes = new Map<string, GPURenderPipeline>(); private grupo!: GPUBindGroup; private hojas!: GPUBuffer; private palos!: GPUBuffer; private plantas!: GPUBuffer; private cabe = 0; private variantes!: GPUBuffer; private atlas!: GPUTexture[]; private mechones!: GPUTexture; private conLaminas = false; private listas = new Map<WorldView, Lista>(); private marcos: number[][] = [];
  private eK = new Uint16Array(4096); private eI = new Uint32Array(4096); private eG = new Float32Array(4096); private cuantos!: Int32Array; /** lo que mide una pieza de cada variante: la mayor de las que hacen bulto */ private lado: number[] = [];

  constructor(private R: Renderer) { const { sto, tex } = entry; this.uno = layoutOf(R.gpu, 'verde', [sto(0), sto(1), sto(2), sto(3), tex(4, 'float', '2d', 2), tex(5, 'float', '2d', 2), tex(6, 'float', '2d', 2), tex(7, 'float', '2d-array', 2)]); this.dos = layoutOf(R.gpu, 'verde: lista', [sto(0)]); this.modulo = shader(R.gpu.device, SHARED + '\n' + codigo, 'verde'); }

  async load(_: Loader) {
    const d = this.R.gpu.device, S = GPUBufferUsage.STORAGE, p = await loadPack<{ /** qué parte de las piezas de cada planta viene aquí; el resto, en plantas_mas.pack */ tope?: number; variantes: Variante[]; especies: Record<string, number[]>; mechones?: { lado: number; laminas: number } }>(SITIO.base + 'plantas/plantas.pack'), [h, k] = await Promise.all([p.bytes('hojas'), p.bytes('palos')]);
    this.meta = p.meta.variantes; this.tope = p.meta.tope ?? 1; for (const [n, v] of Object.entries(p.meta.especies)) this.de[+n] = v; this.cuantos = new Int32Array(this.meta.length * NIVELES + 1); this.lado = this.meta.map(m => { const n = Math.max(...m.grupos.map(g => g.count)); return Math.max(...m.grupos.filter(g => g.count > n * .3).map(g => g.lado)) * (m.fino ?? capas(m)); });
    /* Las hojas negras del fondo de un ficus no se quitan nunca y van las primeras: de lejos se quedaban solas y la copa salia negra. Antes de eso, dibujo. */ this.meta.forEach((m, i) => { const q = Math.max(...m.grupos.map(g => (g.fijas ?? 0) / g.count)); if ((m.especie === 13 || m.especie === 31) && q > .02 && q < .5) m.dibujo = Math.min(m.dibujo, this.lado[i] * 440); });
    this.hojas = bufferOf(d, h, S, 'verde: hojas'); this.palos = bufferOf(d, k.byteLength ? k : new Uint8Array(16), S, 'verde: palos'); this.sitio(1024);
    const f = p.meta.mechones, lado = f?.lado ?? 1, capa = f?.laminas ?? 1, niveles = Math.log2(lado) + 1; this.conLaminas = !!f; this.mechones = d.createTexture({ size: [lado, lado, capa], format: 'rgba8unorm', mipLevelCount: niveles, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'verde: mechones' });
    if (f) { const b = await p.bytes('mechones') as Uint8Array<ArrayBuffer>; for (let l = 0, at = 0; l < niveles; l++) { const s = lado >> l; d.queue.writeTexture({ texture: this.mechones, mipLevel: l }, b, { offset: at, bytesPerRow: s * 4, rowsPerImage: s }, [s, s, capa]); at += s * s * 4 * capa; } }
    this.esquinas(); await this.dibujos(); await Promise.all((['hoja', 'sombra', 'palo', 'palo_sombra', 'dibujo', 'lamina'] as const).flatMap(q => this.formasDe(q).map(async ([a, b]) => { const r = this.receta(q, a, b); this.pipes.set(this.llave(q, a, b), await d.createRenderPipelineAsync(r)); })));
    const b = this.R.parts.find(x => x.name === 'barrio') as unknown as { alCambiar?: (k: string, datos: Float32Array | null) => void } | undefined; if (b) b.alCambiar = (k, q) => this.tesela(k, q); this.ready = true; if (import.meta.env.DEV) (window as unknown as { __verde: Verde }).__verde = this;
  }
  /** Parte de las piezas que ya esta en la tarjeta. En la web la mitad mas gorda de las hojas llega conduciendo: hasta entonces, menos y mas grandes, como de lejos. */ private tope = 1;
  async resto() {
    if (this.tope >= 1) return; const d = this.R.gpu.device, h = await (await loadPack(SITIO.base + 'plantas/plantas_mas.pack')).bytes('hojas'), g = new Uint32Array(h.buffer, h.byteOffset, h.byteLength >> 2), M = 1 << 15;      // cada fila esta en uno de los dos ficheros; en el otro va a ceros
    for (let a = 0; a < g.length; a += M * 8) { const z = Math.min(g.length, a + M * 8); for (let i = a, de = -1; i <= z; i += 8) { const hay = i < z && (g[i] | g[i + 1] | g[i + 2] | g[i + 7]) !== 0; if (hay && de < 0) de = i; else if (!hay && de >= 0) { d.queue.writeBuffer(this.hojas, de * 4, g as BufferSource, de, i - de); de = -1; } } await new Promise(requestAnimationFrame); } this.tope = 1;
  }
  /** Las tuberias que hacen falta, para tenerlas hechas antes del primer dibujo. */
  private formasDe(q: string): [number, number][] { if (q === 'dibujo') return [[0, 2]]; if (q === 'lamina') return [...new Set(this.meta.flatMap(m => m.grupos.map(g => this.lamina(m, g))))].filter(x => x).map(x => [x, 2]); if (q.startsWith('palo')) return [...new Set(CARAS)].map(c => [0, c]); const f = new Set(this.meta.flatMap(m => m.grupos.map(g => g.forma))), s: [number, number][] = []; for (const x of f) for (const t of new Set(q === 'sombra' ? [...TRI_SOMBRA[x], ...TRI[x]] : TRI[x])) if (q !== 'sombra' || x !== BOLA) s.push([x, t]); return s; }

  // ---------------------------------------------------------------- donde estan
  /** Entra una tesela, cambia o sale (null). Las especies que aun no tienen modelo se saltan. */
  tesela(clave: string, datos: Float32Array | null) {
    this.trozos.delete(clave); this.sucio = true; if (!datos?.length) return; const n = datos.length >> 3, filas: number[] = []; let x0 = 1e9, y0 = 1e9; for (let i = 0; i < n; i++) { if (!this.de[datos[i * 8 + 6]]?.length) continue; filas.push(i); x0 = Math.min(x0, datos[i * 8]); y0 = Math.min(y0, datos[i * 8 + 1]); } if (!filas.length) return;
    // un seto que acaba lleva su remate: se mira si hay otro modulo igual a un metro, a cada lado
    const hay = new Map<string, number[]>(), donde = (e: number, x: number, y: number) => `${e} ${Math.round(x)} ${Math.round(y)}`; for (const i of filas) { const e = datos[i * 8 + 6]; if (this.meta[this.de[e][0]].remate === undefined) continue; const k = donde(e, datos[i * 8], datos[i * 8 + 1]), l = hay.get(k); if (l) l.push(i); else hay.set(k, [i]); }
    const otro = (e: number, x: number, y: number) => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const i of hay.get(donde(e, x + a, y + b)) ?? []) if (Math.hypot(datos[i * 8] - x, datos[i * 8 + 1] - y) < .55) return true; return false; };
    const casa = (i: number) => Math.floor((datos[i * 8] - x0) / REJA) * 4096 + Math.floor((datos[i * 8 + 1] - y0) / REJA) + (this.brote(datos[i * 8 + 6]) ? 1 << 26 : 0);/* las hierbas, en casillas suyas: a cincuenta metros se saltan enteras */ filas.sort((a, b) => casa(a) - casa(b)); const o = new Float32Array(filas.length * 8), vari = new Uint16Array(filas.length), casillas: Casilla[] = []; let q: Casilla | null = null, k0 = -1;
    filas.forEach((i, j) => {
      o.set(datos.subarray(i * 8, i * 8 + 8), j * 8); const x = o[j * 8], y = o[j * 8 + 1], z = o[j * 8 + 2], todas = this.de[o[j * 8 + 6]], tono = o[j * 8 + 7], suyas = this.meta[todas[0]].tonos ? todas.filter(v => tono >= this.meta[v].tonos![0] && tono < this.meta[v].tonos![1]) : todas, e8 = o[j * 8 + 6]; let V = suyas.length ? suyas : todas; if (this.meta[V[0]].remate !== undefined) { const c = Math.cos(o[j * 8 + 5]), s = Math.sin(o[j * 8 + 5]), a = otro(e8, x + c, y - s), b = otro(e8, x - c, y + s), r0 = a && b ? 0 : a || b ? 1 : 2; if (a && !b) o[j * 8 + 5] += Math.PI; V = V.filter(v => this.meta[v].remate === r0); } else if (V.length > 1) { const q = Math.log(o[j * 8 + 4] / o[j * 8 + 3]), lejos = V.map(v => Math.abs(Math.log(this.meta[v].ancho / this.meta[v].alto) - q)), tope = Math.min(...lejos) + .18; V = V.filter((_, k) => lejos[k] <= tope); }      // el modelo que mas se le parece en proporcion: un ficus de 6 m de ancho no es el de 2 estirado
      const az = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1, v = vari[j] = V[Math.min(V.length - 1, Math.floor(az * V.length))], m = this.meta[v]; if (m.brote) { o[j * 8 + 3] *= m.brote; o[j * 8 + 4] = m.ancho * o[j * 8 + 3] / m.alto * (.85 + .35 * ((az * 7.31) % 1)); } const e = o[j * 8 + 3] / m.alto; if (o[j * 8 + 3] > 2.5) o[j * 8 + 4] = Math.min(o[j * 8 + 4], m.ancho * e * ESTIRA); const r = m.radio * o[j * 8 + 4] / m.ancho + .1, k = casa(i);
      if (k !== k0) { casillas.push(q = { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9, de: j, n: 0, lejos: m.brote ? m.lejos! : 1e9, brotes: !!m.brote }); k0 = k; } const c = q!; c.n++; c.x0 = Math.min(c.x0, x - r); c.y0 = Math.min(c.y0, y - r); c.z0 = Math.min(c.z0, z + m.suelo * e); c.x1 = Math.max(c.x1, x + r); c.y1 = Math.max(c.y1, y + r); c.z1 = Math.max(c.z1, z + m.techo * e + .3);
    });
    this.trozos.set(clave, { datos: o, vari, casillas, base: 0 });
  }
  private brote(especie: number) { return !!this.meta[this.de[especie]?.[0]]?.brote; }
  private sitio(n: number) { this.plantas?.destroy(); this.cabe = n; this.plantas = this.R.gpu.device.createBuffer({ size: n * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'verde: plantas' }); if (this.atlas) this.grupo = this.junta(this.plantas, this.atlas); }
  private junta(plantas: GPUBuffer, t: GPUTexture[]) { return this.R.gpu.device.createBindGroup({ label: 'verde', layout: this.uno, entries: [this.hojas, this.palos, plantas, this.variantes].map((buffer, binding): GPUBindGroupEntry => ({ binding, resource: { buffer } })).concat(t.map((x, i) => ({ binding: 4 + i, resource: x.createView() })), { binding: 7, resource: this.mechones.createView({ dimension: '2d-array' }) }) }); }
  /** Que lamina le toca a una pieza en la imagen principal (mechones.py), o ninguna. En sombras, reflejos y dibujos de lejos siguen siendo triangulos: alli no se distinguen. */
  private lamina(m: Variante, g: Grupo) { return !this.conLaminas ? 0 : m.brote ? 10 : g.forma === ABANICO ? 8 : g.forma === AGUJAS ? (PINOS.has(m.especie) ? 7 : 9) : 0; }
  prepare() {
    if (!this.ready || !this.sucio) return; this.sucio = false; let n = 0; for (const t of this.trozos.values()) { t.base = n; n += t.vari.length; } this.total = n; if (n > this.cabe) this.sitio(Math.ceil(n * 1.5)); for (const t of this.trozos.values()) this.R.gpu.queue.writeBuffer(this.plantas, t.base * 32, t.datos as BufferSource);
  }

  // ---------------------------------------------------------------- que se ve
  private lista(v: WorldView): Lista { let l = this.listas.get(v); if (!l) this.listas.set(v, l = this.hazLista(2048)); return l; }
  private hazLista(cap: number): Lista { const buf = this.R.gpu.device.createBuffer({ size: cap * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'verde: lista' }), datos = new Uint32Array(cap * 2); return { cap, buf, datos, reales: new Float32Array(datos.buffer), tramos: [], grupo: this.R.gpu.device.createBindGroup({ layout: this.dos, entries: [{ binding: 0, resource: { buffer: buf } }] }) }; }
  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready || !this.total || v.target === 'mirror') return; let l = this.lista(v); const f = v.data.f, cx = f[64], cy = f[65], cz = f[66], sombra = v.target === 'shadow', cubo = v.target === 'cube', medio = sombra ? f[PLANOS + 3] : 0, px = 1970 / this.opciones.pieza, lejos = Math.min(v.far, cubo ? 160 : this.opciones.lejos), zoom = Math.max(f[83], .2) * (sombra ? 1 : f[79] / .4), C = this.cuantos; C.fill(0); let n = 0;
    for (const t of this.trozos.values()) for (const q of t.casillas) {
      if (q.brotes && (sombra ? medio * 2.2 > q.lejos : v.target !== 'main')) continue; const lx = q.x0 - cx, ly = q.y0 - cy, lz = q.z0 - cz, hx = q.x1 - cx, hy = q.y1 - cy, hz = q.z1 - cz; if (!sombra) { const a = Math.max(lx, -hx, 0), b = Math.max(ly, -hy, 0); const l2 = Math.min(lejos, q.lejos / zoom); if (a * a + b * b > l2 * l2) continue; }
      let fuera = false; for (let e = PLANOS; e < PLANOS + 20 && !fuera; e += 4) fuera = (f[e] > 0 ? hx : lx) * f[e] + (f[e + 1] > 0 ? hy : ly) * f[e + 1] + (f[e + 2] > 0 ? hz : lz) * f[e + 2] + f[e + 3] < 0; if (fuera) continue; const D = t.datos; if (n + q.n > this.eK.length) this.mas(n + q.n);
      for (let i = q.de; i < q.de + q.n; i++) {
        const o = i * 8, vi = t.vari[i], m = this.meta[vi], ea = D[o + 3] / m.alto, eb = D[o + 4] / m.ancho, x = D[o] - cx, y = D[o + 1] - cy, h = m.techo * ea * .5, z = D[o + 2] - cz + h, r = Math.max(m.radio * (m.modulo ? 1 : eb), h) + (m.radio < h ? m.radio * .5 : h * .5); if (f[92] * x + f[93] * y + f[94] * z + f[95] < -r || f[96] * x + f[97] * y + f[98] * z + f[99] < -r || f[100] * x + f[101] * y + f[102] * z + f[103] < -r || f[104] * x + f[105] * y + f[106] * z + f[107] < -r) continue;
        const real = Math.sqrt(x * x + y * y + z * z), d = (sombra ? medio * 2.2 : cubo ? real * 5 : real * zoom) / (m.brote ? 1 : Math.max(ea, .3)), tope = m.lejos ?? 1e9; if (d > tope || (sombra && m.techo * ea < medio * .012)) continue; let g = (this.lado[vi] * px / d) ** 2, nivel: number;
        if (m.dibujo && !sombra && (cubo ? real > 12 : d > m.dibujo * (.94 + .12 * ((i * .618) % 1)))) { nivel = DIBUJO; g = 1; }
        else { g = Math.min(this.tope, Math.max(g, m.dibujo ? .022 : .0626 * .25)); if (tope < 1e9) g *= Math.min(1, (tope - d) / (tope * .25)); nivel = g >= 1 ? (d < 8 && !sombra ? 0 : sombra ? 2 : 1) : g > .5 ? 2 : g > .25 ? 3 : g > .125 ? 4 : g > .0625 ? 5 : m.dibujo || tope < 1e9 || g > .026 ? 6 : 7; }
        const k = vi * NIVELES + nivel; C[k]++; this.eK[n] = k; this.eI[n] = (t.base + i) | (vi << 20); this.eG[n++] = g;
      }
    }
    if (n > l.cap) { l.buf.destroy(); this.listas.set(v, l = this.hazLista(Math.ceil(n * 1.5))); } l.tramos.length = 0; let s = 0; for (let k = 0; k < C.length - 1; k++) { const c = C[k]; C[k] = s; if (c) l.tramos.push({ v: Math.floor(k / NIVELES), nivel: k % NIVELES, base: s, n: c }); s += c; }
    for (let i = 0; i < n; i++) { const at = C[this.eK[i]]++; l.datos[at * 2] = this.eI[i]; l.reales[at * 2 + 1] = this.eG[i]; } if (n) this.R.gpu.queue.writeBuffer(l.buf, 0, l.datos, 0, n * 2);
    if (v.target === 'main') { this.cuenta.plantas = n; this.cuenta.dibujos = l.tramos.reduce((a, q) => a + (q.nivel === DIBUJO ? q.n : 0), 0); this.cuenta.triangulos = l.tramos.reduce((a, q) => a + q.n * (q.nivel === DIBUJO ? 2 : this.piezas(this.meta[q.v], q.nivel).reduce((b, [g, c]) => b + c * (this.lamina(this.meta[q.v], g) ? 2 : TRI[g.forma][q.nivel]), 0)), 0); }
  }
  private mas(n: number) { const a = (n * 3) >> 1, k = new Uint16Array(a), i = new Uint32Array(a), g = new Float32Array(a); k.set(this.eK); i.set(this.eI); g.set(this.eG); this.eK = k; this.eI = i; this.eG = g; }
  /** Cuantas piezas de cada grupo se pintan en un nivel. */
  private piezas(m: Variante, nivel: number): [Grupo, number][] { return m.grupos.map((g): [Grupo, number] => [g, g.forma === PLACA || m.brote ? g.count : nivel === 7 ? g.fijas : Math.min(g.count, Math.ceil(g.count * (PARTE[nivel] + 1 / 256)))]).filter(q => q[1] > 0); }

  // ---------------------------------------------------------------- pintar
  private llave(q: string, a: number, b: number) { return `${q} ${a} ${b}`; }
  private receta(q: string, forma: number, t: number, horno = false): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.modulo, palo = q.startsWith('palo') || q === 'horno_palo', constants: Record<string, number> = palo ? { LADOS: t } : q === 'dibujo' ? {} : { FORMA: forma, T: t }, color = !q.endsWith('sombra'), bola = forma === BOLA && q === 'hoja', fs = horno ? 'horno_fs' : bola ? 'bola_fs' : q + '_fs';
    return { label: 'verde: ' + this.llave(q, forma, t), layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.uno, this.dos] }), vertex: { module, entryPoint: (bola ? 'bola' : q) + '_vs', constants }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: depthState(), ...(horno ? { multisample: { count: 4 }, fragment: { module, entryPoint: fs, constants: palo ? {} : { FORMA: forma }, targets: FORMATOS.map(format => ({ format })) } } : color ? { fragment: { module, entryPoint: fs, targets: [{ format: HDR }] } } : {}) };
  }
  private pipe(q: string, a: number, b: number) { const k = this.llave(q, a, b); let p = this.pipes.get(k); if (!p) this.pipes.set(k, p = this.R.gpu.device.createRenderPipeline(this.receta(q, a, b, q.startsWith('horno')))); return p; }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    const l = this.listas.get(v); if (!this.ready || !this.total || !l?.tramos.length || v.target === 'mirror') return; const sombra = !v.format; p.setBindGroup(1, this.grupo); p.setBindGroup(2, l.grupo);
    for (const q of l.tramos) { if (q.nivel === DIBUJO) { p.setPipeline(this.pipe('dibujo', 0, 2)); p.draw(6, q.n, 0, q.base); } else this.pinta(p, this.meta[q.v], q.nivel, q.n, q.base, sombra ? 'palo_sombra' : 'palo', sombra ? 'sombra' : 'hoja', v.target === 'main'); }
  }
  /** Una lamina son cuatro esquinas, no seis: con indices, el sombreador de vertices trabaja un tercio menos. */
  private cuatro!: GPUBuffer; pocos = true;
  private esquinas() { const n = Math.max(1, ...this.meta.flatMap(m => m.grupos.filter(g => this.lamina(m, g)).map(g => g.count))), o = new Uint32Array(n * 6); for (let i = 0; i < n; i++) o.set([0, 1, 2, 0, 2, 5].map(k => k + 6 * i), i * 6); this.cuatro = bufferOf(this.R.gpu.device, o, GPUBufferUsage.INDEX, 'verde: esquinas'); }
  private pinta(p: GPURenderPassEncoder, m: Variante, nivel: number, n: number, base: number, palo: string, hoja: string, principal = false) {
    if (m.cortes.length && nivel < 7) { const c = CARAS[nivel], s = m.cortes[CORTE[nivel]] - 1; p.setPipeline(this.pipe(palo, 0, c)); p.draw(6 * c * s, n, 6 * c * m.palos, base); }
    for (const [g, k] of this.piezas(m, nivel)) { if (g.forma === BOLA && hoja === 'sombra') continue; const lam = principal ? this.lamina(m, g) : 0; if (lam) { p.setPipeline(this.pipe('lamina', lam, 2)); if (this.pocos) { p.setIndexBuffer(this.cuatro, 'uint32'); p.drawIndexed(6 * k, n, 0, 6 * g.first, base); } else p.draw(6 * k, n, 6 * g.first, base); continue; } const t = (hoja === 'sombra' && this.pocos ? TRI_SOMBRA : TRI)[g.forma][nivel]; p.setPipeline(this.pipe(hoja, g.forma, t)); p.draw(3 * t * k, n, 3 * t * g.first, base); }
  }

  // ---------------------------------------------------------------- los dibujos de lejos
  /** Pinta cada arbol desde ocho lados en tres laminas: color, normal y luz propia, y sol propio. Va multiplicado por lo que tapa, para que al encoger no salgan bordes. */
  private async dibujos() {
    const d = this.R.gpu.device, T = GPUTextureUsage, con = this.meta.map((m, i) => ({ m, i })).filter(q => q.m.dibujo > 0), W = 2048; let x = 0, y = 0, fila = 0; this.marcos = this.meta.map(() => [0, 0, 0, 0]);
    for (const { m, i } of con.sort((a, b) => b.m.alto - a.m.alto)) { const s = m.alto > 5 ? 256 : 128; if (x + s * 8 > W) { x = 0; y += fila; fila = 0; } this.marcos[i] = [x, y, s, DE_LEJOS[m.especie] ?? 1]; x += s * 8; fila = Math.max(fila, s); } const H = Math.max(256, Math.ceil((y + fila) / 256) * 256), niveles = 7;
    const f = new Float32Array(this.meta.length * 36); this.meta.forEach((m, i) => { const c = COPA[m.especie] ?? COPA_RESTO; f.set([...m.lo, m.alto, ...m.size, m.ancho, ...m.tinte[0], m.modulo, ...m.tinte[1], m.radio, ...m.corteza[0], m.viento, ...m.corteza[1], m.crece ?? (m.modulo ? 2.2 : 6), ...this.marcos[i], m.radio * 1.02, m.techo * 1.02 - m.suelo, m.suelo, c[4], ...c.slice(0, 4)], i * 36); }); this.variantes = bufferOf(d, f, GPUBufferUsage.STORAGE, 'verde: variantes');
    this.atlas = FORMATOS.map((format, k) => d.createTexture({ size: [W, H], format, mipLevelCount: niveles, usage: T.TEXTURE_BINDING | T.RENDER_ATTACHMENT | T.COPY_DST, label: 'verde: dibujos ' + k })); const nada = FORMATOS.map(format => d.createTexture({ size: [1, 1], format, usage: T.TEXTURE_BINDING | T.COPY_DST }));
    const ocho = d.createBuffer({ size: this.meta.length * 8 * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }), g1 = this.junta(ocho, nada), l = this.hazLista(this.meta.length * 8), vista = this.R.addView({ name: 'dibujos', target: 'shadow', format: null, far: 100, scatter: null }), cam = mat4.create(); cam.set([-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
    for (const { m, i } of con) {
      const s = this.marcos[i][2], a = m.radio * 1.02, h = m.techo * 1.02 - m.suelo, P = new Float32Array(64), tam: GPUExtent3D = [s * 8, s], hace = (format: GPUTextureFormat, sampleCount: number, usage: number) => d.createTexture({ size: tam, format, sampleCount, usage }); for (let k = 0; k < 8; k++) { P.set([-(k - 3.5) * 2 * a, 0, 0, m.alto, m.ancho, k * Math.PI / 4, m.especie, .5], k * 8); l.datos[(i * 8 + k) * 2] = (i * 8 + k) | (i << 20); l.reales[(i * 8 + k) * 2 + 1] = this.tope; } d.queue.writeBuffer(ocho, i * 256, P); d.queue.writeBuffer(l.buf, i * 64, l.datos, i * 16, 16);
      const c = mat4.create(); c.set([-1 / (8 * a), 0, 0, 0, 0, 0, .25 / a, 0, 0, 2 / h, 0, 0, 0, -1 - 2 * m.suelo / h, .5, 1]); vista.data.set(cam, { tanX: 1, tanY: 1, near: .1 }, s * 8, s, 0, 0, 3, 1, null, c); this.R.writeView(vista.slot);
      const ms = FORMATOS.map(q => hace(q, 4, T.RENDER_ATTACHMENT)), uno = FORMATOS.map(q => hace(q, 1, T.RENDER_ATTACHMENT | T.COPY_SRC)), z = hace(DEPTH, 4, T.RENDER_ATTACHMENT), e = d.createCommandEncoder({ label: 'verde: dibujos' }), p = e.beginRenderPass({ colorAttachments: ms.map((t, k) => ({ view: t.createView(), resolveTarget: uno[k].createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] })), depthStencilAttachment: { view: z.createView(), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'discard' } });
      p.setBindGroup(0, this.R.group, [vista.slot * VIEW_BYTES]); p.setBindGroup(1, g1); p.setBindGroup(2, l.grupo); this.pinta(p, m, 1, 8, i * 8, 'horno_palo', 'horno'); p.end(); uno.forEach((t, k) => e.copyTextureToTexture({ texture: t }, { texture: this.atlas[k], origin: this.marcos[i].slice(0, 2) }, tam)); d.queue.submit([e.finish()]); for (const t of [...ms, ...uno, z]) t.destroy();
    }
    const e = d.createCommandEncoder(); this.atlas.forEach((x, k) => reduce(d, e, x, tuboMitad(d, FORMATOS[k]))); d.queue.submit([e.finish()]);
    this.grupo = this.junta(this.plantas, this.atlas);
  }
}
const FORMATOS: GPUTextureFormat[] = ['rgba8unorm-srgb', 'rgba8unorm', 'rgba8unorm'];
void AGUJAS;
