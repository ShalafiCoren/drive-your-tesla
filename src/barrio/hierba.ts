/** Hierba seca de solares, cunetas y campos. Que crece y donde: campo.webp (tu-barrio/mundo/haz_cielo.py); la altura del suelo, altura.f16. Aqui se elige que bloques de 16 x 16 matas se pintan; las matas las saca el sombreador (wgsl/hierba.wgsl).
 *  Los bloques se parten en cuatro segun se acercan: 3,2 m de lado junto a la camara, 25,6 m a mas de cincuenta metros. Asi en pantalla hay siempre las mismas matas, haya el campo que haya. */
import { shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { HDR, depthState, entry, layoutOf } from '../render/layouts';
import type { WorldPart, WorldView } from '../render/parts';
import type { Renderer } from '../render/renderer';
import { SHARED } from '../render/shared';
import { laminaSuelo } from './marcas';
import { SITIO } from './sitio';
import codigo from './wgsl/hierba.wgsl?raw';

/** C0, R0 y NIVELES: los mismos que en hierba.wgsl. BRIZNAS por mata en cada nivel */
const C0 = .2, R0 = 13, NIVELES = 4, BRIZNAS = [34, 24, 17, 12], LADO = 16 * C0, CELDA = 4, PLANOS = 92, MAX = 2048;

export class Hierba implements WorldPart {
  readonly name = 'hierba'; ready = false; cuenta = { bloques: 0, triangulos: 0 };
  private capa: GPUBindGroupLayout; private pipe!: GPURenderPipeline; private grupo!: GPUBindGroup; private lista: GPUBuffer; private datos = new Float32Array(MAX * 4); private indices!: GPUBuffer; private n = [0, 0, 0, 0]; private hay = new Uint8Array(0); private nx = 0; private ny = 0; private alto = new Float32Array(0); private ax = 0; private ay = 0; private z0 = 0;
  constructor(private R: Renderer) { const { sto, tex } = entry; this.capa = layoutOf(R.gpu, 'hierba', [sto(0), tex(1, 'float', '2d', 1), tex(2, 'float', '2d', 1)].map(q => ({ ...q, visibility: GPUShaderStage.VERTEX }))); this.lista = R.gpu.device.createBuffer({ size: MAX * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'hierba' }); }

  async load(_: Loader) {
    const d = this.R.gpu.device, u = SITIO.base + 'cielo/', pide = (n: string) => fetch(u + n, { cache: 'no-cache' }).then(r => r.ok ? r : null, () => null), [j, w, a] = await Promise.all([pide('cielo.json'), pide('campo.webp'), pide('altura.f16')]); if (!j || !w || !a) return;
    const m: { ancho: number; alto: number; z0: number } = await j.json(), foto = await createImageBitmap(await w.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = new OffscreenCanvas(foto.width, foto.height).getContext('2d', { willReadFrequently: true })!; c.drawImage(foto, 0, 0); foto.close(); const px = c.getImageData(0, 0, m.ancho, m.alto).data;
    // donde crece algo, en casillas de 4 m
    this.nx = Math.ceil(m.ancho / CELDA); this.ny = Math.ceil(m.alto / CELDA); this.hay = new Uint8Array(this.nx * this.ny); for (let y = 0; y < m.alto; y++) for (let x = 0; x < m.ancho; x++) if (px[(y * m.ancho + x) * 4] > 28) this.hay[(y / CELDA | 0) * this.nx + (x / CELDA | 0)] = 1;
    this.z0 = m.z0; this.ax = m.ancho / 2; this.ay = m.alto / 2; const medios = new Uint16Array(await a.arrayBuffer()); if (medios.length !== this.ax * this.ay) return; this.alto = new Float32Array(medios.length); for (let i = 0; i < medios.length; i++) { const h = medios[i], e = h >> 10 & 31, f = h & 1023; this.alto[i] = (h & 0x8000 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * f / 1024); }
    const t = d.createTexture({ size: [this.ax, this.ay], format: 'r16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'altura del suelo' }); d.queue.writeTexture({ texture: t }, medios, { bytesPerRow: this.ax * 2 }, [this.ax, this.ay]);
    const I: number[] = []; for (let b = 0; b < BRIZNAS[0]; b++) for (const q of [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]) I.push(b * 7 + q); this.indices = d.createBuffer({ size: I.length * 2 + 2 & ~3, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(this.indices, 0, new Uint16Array(I.length + 1 & ~1).fill(0).map((_, i) => I[i] ?? 0));
    this.grupo = d.createBindGroup({ layout: this.capa, label: 'hierba', entries: [{ binding: 0, resource: { buffer: this.lista } }, { binding: 1, resource: (await laminaSuelo(d, SITIO.base, 'campo', [0, 255, 0])).createView() }, { binding: 2, resource: t.createView() }] });
    const module = shader(d, SHARED + '\n' + codigo, 'hierba'); this.pipe = await d.createRenderPipelineAsync({ label: 'hierba', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.capa] }), vertex: { module, entryPoint: 'hierba_vs' }, fragment: { module, entryPoint: 'hierba_fs', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: depthState() }); this.ready = true;
  }
  private crece(x: number, y: number, l: number): boolean { const a = Math.floor(x / CELDA), b = Math.floor((x + l - 1e-3) / CELDA), c = Math.floor(y / CELDA), e = Math.floor((y + l - 1e-3) / CELDA), { nx, ny } = this; for (let j = c; j <= e; j++) for (let i = a; i <= b; i++) if (this.hay[(j % ny + ny) % ny * nx + (i % nx + nx) % nx]) return true; return false; }
  private suelo(x: number, y: number): number { const { ax, ay } = this, i = Math.floor(x / 2), j = Math.floor(y / 2); return this.z0 + this.alto[(j % ay + ay) % ay * ax + (i % ax + ax) % ax]; }

  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready || v.target !== 'main') return; const f = v.data.f, cx = f[64], cy = f[65], cz = f[66], S: number[][] = [[], [], [], []], tope = R0 * 2 ** (NIVELES - 1);
    const puestas = (this.R.parts.find(q => q.name === 'barrio') as unknown as { teselas?: ReadonlyMap<string, unknown> } | undefined)?.teselas;      // el mapa se repite: fuera de las teselas no hay hierba que valga
    const mira = (k: number, i: number, j: number) => {
      const l = LADO * 2 ** k, x = i * l, y = j * l, dx = Math.max(x - cx, cx - x - l, 0), dy = Math.max(y - cy, cy - y - l, 0), d = Math.hypot(dx, dy); if (d > tope || puestas && !puestas.has(Math.floor((x + l / 2) / 250) + '_' + Math.floor((y + l / 2) / 250)) || !this.crece(x - 1, y - 1, l + 2)) return; const z = this.suelo(x + l / 2, y + l / 2) - cz, ax = x - cx - 1, ay = y - cy - 1, bx = ax + l + 2, by = ay + l + 2, az = z - 1 - l * .06, bz = z + 1.6 + l * .06;
      for (let e = PLANOS; e < PLANOS + 20; e += 4) if ((f[e] > 0 ? bx : ax) * f[e] + (f[e + 1] > 0 ? by : ay) * f[e + 1] + (f[e + 2] > 0 ? bz : az) * f[e + 2] + f[e + 3] < 0) return;
      if (k > 0 && d < R0 * 2 ** (k - 1)) { for (let q = 0; q < 4; q++) mira(k - 1, i * 2 + (q & 1), j * 2 + (q >> 1)); return; } S[k].push(x, y);
    }, L = LADO * 2 ** (NIVELES - 1), r = Math.ceil(tope / L) + 1, i0 = Math.floor(cx / L), j0 = Math.floor(cy / L); for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) mira(NIVELES - 1, i, j);
    let n = 0; this.cuenta.triangulos = 0; S.forEach((s, k) => { const m = Math.min(s.length / 2, MAX - n); this.n[k] = m; for (let q = 0; q < m; q++, n++) { this.datos[n * 4] = s[q * 2]; this.datos[n * 4 + 1] = s[q * 2 + 1]; this.datos[n * 4 + 2] = k; } this.cuenta.triangulos += m * 256 * BRIZNAS[k] * 5; }); this.cuenta.bloques = n; if (n) this.R.gpu.queue.writeBuffer(this.lista, 0, this.datos, 0, n * 4);
  }
  draw(p: GPURenderPassEncoder, v: WorldView) {
    if (!this.ready || v.target !== 'main' || !this.cuenta.bloques) return; p.setPipeline(this.pipe); p.setBindGroup(1, this.grupo); p.setIndexBuffer(this.indices, 'uint16'); let de = 0; this.n.forEach((n, k) => { if (n) p.drawIndexed(BRIZNAS[k] * 15, n * 256, 0, 0, de * 256); de += n; });
  }
}
