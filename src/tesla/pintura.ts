/** Pintura y vinilo del coche. El dibujo vive siempre en la misma textura (4096 x 4096 con sus niveles; 2048 en una tarjeta floja): cambiarlo es prepararlo aparte y copiarlo entre dos fotogramas, sin tocar grupos ni tuberías.
 *
 *    const P = new Pintura(gpu); await P.vinilo(imagen, 'brillo'); P.color('rojo');
 *
 *  La imagen es la plantilla de Tesla (1024 x 1024 o cualquier otro tamaño cuadrado) con su alfa: donde es transparente se ve la pintura. Se amplía siguiendo los bordes del dibujo, para que de cerca se vea nítido.
 *  Todos los dibujos están en la plantilla del Model 3 de 2024. Si el coche es otro trae su mapa (`traspasa`) y el dibujo pasa solo a la suya. */
import type { Gpu } from '../core/gpu';
import { shader } from '../core/gpu';
import { Tubos } from '../render/tubos';
import vinilo from './wgsl/vinilo.wgsl?raw';

export type Acabado = 'brillo' | 'satinado' | 'mate' | 'perla';
export type Dibujo = ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | ImageData | Blob | string;
type RGB = [number, number, number];

const NIVELES = 8;
/** Pinturas de Tesla: color lineal y cuánta partícula metálica llevan. */
export const PINTURAS: Record<string, { color: RGB; metal: number }> = {
  blanco: { color: [.76, .765, .755], metal: 0 }, negro: { color: [.0036, .0037, .0042], metal: .10 }, gris: { color: [.060, .064, .070], metal: .60 }, azul: { color: [.0040, .0165, .078], metal: .55 }, rojo: { color: [.165, .0022, .0045], metal: .45 }, plata: { color: [.36, .37, .38], metal: .70 },
};
/** rugosidad del vinilo, laca, rugosidad de la laca, perla. Los números de las fotos del taller (fuente_coche/bl/foto.py). */
const ACABADOS: Record<Acabado, [number, number, number, number]> = { brillo: [.30, 1, .012, 0], satinado: [.36, .5, .30, 0], mate: [.62, 0, .5, 0], perla: [.30, 1, .012, 1] };

const lineal = (x: number) => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
/** 'rojo', '#a0b0c0' o tres números lineales. */
export function pintura(c: string | RGB): { color: RGB; metal: number } {
  if (typeof c !== 'string') return { color: c, metal: 0 }; const q = PINTURAS[c.toLowerCase()]; if (q) return q; const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()); if (!m) { console.warn('pintura desconocida:', c); return PINTURAS.blanco; }
  const n = parseInt(m[1], 16); return { color: [lineal((n >> 16) / 255), lineal((n >> 8 & 255) / 255), lineal((n & 255) / 255)], metal: 0 };
}

export class Pintura {
  private lado: number;
  readonly textura: GPUTexture; readonly vista: GPUTextureView; readonly muestra: GPUSampler; readonly uniforme: GPUBuffer; private d: GPUDevice; private datos = new Float32Array(24); private tubos: Tubos<GPUComputePipeline>; private receta: (paso: string) => GPUComputePipelineDescriptor; private turno = 0; /** lo que hay puesto */ hay = false;
  constructor(gpu: Gpu) {
    const LADO = this.lado = gpu.floja ? 2048 : 4096, d = this.d = gpu.device; this.textura = d.createTexture({ size: [LADO, LADO], format: 'rgba8unorm-srgb', mipLevelCount: NIVELES, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'vinilo' }); this.vista = this.textura.createView();
    this.muestra = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 16, label: 'vinilo' }); this.uniforme = d.createBuffer({ size: this.datos.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'pintura' });
    const m = shader(d, vinilo, 'vinilo'); this.tubos = new Tubos(d); this.receta = k => ({ label: 'vinilo ' + k, layout: 'auto', compute: { module: m, entryPoint: k } });
    this.color('blanco'); this.acabado('brillo'); this.mojado(.55, .3); this.luz(0, .6, .12);
  }
  /** Encarga lo que prepara los dibujos, todo a la vez. */
  adelanta(): Promise<void>[] { return ['entra', 'diagonales', 'rectas', 'afila', 'nivel', ...(this.mapa ? ['traspasa'] : [])].map(k => this.tubos.pide(k, () => this.receta(k))); }
  private mapa: GPUTexture | null = null;
  /** Este coche tiene otra plantilla: qué sitio de la de los dibujos le toca a cada punto de la suya, dos números de 16 bits (traspaso.pack). Se pone una vez, antes del primer dibujo. */
  traspasa(mapa: Uint8Array, lado: number) { this.mapa = this.d.createTexture({ size: [lado, lado], format: 'rg16uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'traspaso' }); this.d.queue.writeTexture({ texture: this.mapa }, mapa as BufferSource, { bytesPerRow: lado * 4 }, [lado, lado]); void Promise.allSettled(this.adelanta()); }
  private paso(k: string) { return this.tubos.da(k, () => this.receta(k)); }
  private gana = 0; private segun = 1.3;
  /** Lo que le toca a un dibujo según lo claro que es de media: uno oscuro necesita más luz para leerse de noche, uno claro se quemaría. */
  private mide(b: ImageBitmap) {
    const n = 64, c = new OffscreenCanvas(n, n), x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, n, n); const p = x.getImageData(0, 0, n, n).data; let s = 0, w = 0;
    for (let i = 0; i < p.length; i += 4) { const a = p[i + 3] / 255; s += a * (.2126 * lineal(p[i] / 255) + .7152 * lineal(p[i + 1] / 255) + .0722 * lineal(p[i + 2] / 255)); w += a; } return 1.65 - .55 * Math.min(1, Math.max(0, ((w ? s / w : .5) - .12) / .38));
  }
  private sube() { this.d.queue.writeBuffer(this.uniforme, 0, this.datos); }
  color(c: string | RGB) { const q = pintura(c); this.datos.set(q.color, 0); this.datos[3] = q.metal; this.sube(); }
  /** Gotas de lluvia posadas (se ven de cerca) y velo de barro en los bajos, de 0 a 1. Con 0 y 0, recién lavado y seco. */
  mojado(gotas: number, barro: number) { this.datos[9] = gotas; this.datos[10] = barro; this.sube(); }
  /** El dibujo es el protagonista: gana = cuánto más recibe el vinilo de la luz suave de la calle (0 = según el dibujo: 1,65 los oscuros, 1,1 los claros); relleno = luz de reflector de fotógrafo desde la cámara, que solo entra donde a la chapa le falta luz para llegar a `hasta`. Con 1 y 0, lo que hay. */
  luz(gana: number, relleno: number, hasta: number) { this.gana = gana; this.datos[11] = gana || this.segun; this.datos[12] = relleno; this.datos[13] = hasta; this.sube(); }
  /** Las dos farolas más cercanas, espacio del coche y fuerza (farolas.ts): barren la cabina. */
  farolas(o: Float32Array) { this.datos.set(o, 16); this.sube(); }
  acabado(a: Acabado) { this.datos.set(ACABADOS[a] ?? ACABADOS.brillo, 4); this.sube(); }

  /** Pone un dibujo, o lo quita con null. Vuelve cuando ya se ve. */
  async vinilo(dibujo: Dibujo | null, acabado: Acabado = 'brillo') {
    const turno = ++this.turno, LADO = this.lado, d = this.d, U = GPUTextureUsage; if (!dibujo) { this.datos[8] = 0; this.hay = false; this.sube(); return; }
    let src: any = dibujo; if (typeof src === 'string') { const r = await fetch(src); if (!r.ok) throw new Error(`vinilo: ${r.status} ${src}`); src = await r.blob(); }
    const bmp = await createImageBitmap(src, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); if (turno !== this.turno) { bmp.close(); return; } const segun = this.mide(bmp);
    // 1024 -> 2048 -> 4096: cada vuelta dobla el tamaño siguiendo los bordes
    const n0 = Math.min(LADO, Math.max(bmp.width, bmp.height)), T = (n: number, label: string, mips = 1) => d.createTexture({ size: [n, n], format: 'rgba8unorm', mipLevelCount: mips, usage: U.TEXTURE_BINDING | U.STORAGE_BINDING | U.COPY_DST | U.COPY_SRC | U.RENDER_ATTACHMENT, label }), basura: GPUTexture[] = [], v = (t: GPUTexture, m = 0) => t.createView({ baseMipLevel: m, mipLevelCount: 1 });
    const imagen = d.createTexture({ size: [bmp.width, bmp.height], format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT, label: 'imagen' }); d.queue.copyExternalImageToTexture({ source: bmp }, { texture: imagen, premultipliedAlpha: false }, [bmp.width, bmp.height]); bmp.close(); basura.push(imagen);
    const corre = (paso: string, de: GPUTextureView, a: GPUTextureView, n: number, mapa?: GPUTexture) => { const enc = d.createCommandEncoder({ label: 'vinilo ' + paso }), p = enc.beginComputePass(); p.setPipeline(this.paso(paso)); p.setBindGroup(0, d.createBindGroup({ layout: this.paso(paso).getBindGroupLayout(0), entries: [{ binding: 0, resource: de }, { binding: 1, resource: a }, ...(mapa ? [{ binding: 2, resource: mapa.createView() }] : [])] })); p.dispatchWorkgroups(Math.ceil(n / 8), Math.ceil(n / 8)); p.end(); d.queue.submit([enc.finish()]); };
    let base = 256; while (base * 2 <= n0) base *= 2; base = Math.min(base, LADO); let t = T(base, 'vinilo 1:1'); basura.push(t); corre('entra', v(imagen), v(t), base);
    for (let n = base; n < LADO; n *= 2) { const a = T(n * 2, 'vinilo diagonales'), b = T(n * 2, 'vinilo doble'); basura.push(a, b); corre('diagonales', v(t), v(a), n * 2); corre('rectas', v(a), v(b), n * 2); t = b; await d.queue.onSubmittedWorkDone(); }
    if (this.mapa) { const a = T(LADO, 'vinilo traspasado'); basura.push(a); corre('traspasa', v(t), v(a), LADO, this.mapa); t = a; }
    const fin = T(LADO, 'vinilo nuevo', NIVELES); basura.push(fin); corre('afila', v(t), v(fin), LADO); for (let m = 1; m < NIVELES; m++) corre('nivel', v(fin, m - 1), v(fin, m), LADO >> m); await d.queue.onSubmittedWorkDone();
    if (turno === this.turno) { const enc = d.createCommandEncoder({ label: 'vinilo puesto' }); for (let m = 0; m < NIVELES; m++) enc.copyTextureToTexture({ texture: fin, mipLevel: m }, { texture: this.textura, mipLevel: m }, [LADO >> m, LADO >> m]); d.queue.submit([enc.finish()]); this.datos[8] = 1; this.hay = true; this.segun = segun; this.datos[11] = this.gana || segun; this.acabado(acabado); }
    await d.queue.onSubmittedWorkDone(); for (const x of basura) x.destroy();
  }
}
