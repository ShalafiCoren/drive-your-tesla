/** Texturas y numeros de ambiente.wgsl: el volumen de luz de la ciudad, la luz del suelo y el cielo. Los hace pipeline/ciudad/luz.py. */
import type { Gpu } from '../core/gpu';
import type { Loader } from '../core/loader';
import type { Textures } from '../core/textures';

export interface Ambient { params: GPUBuffer; numbers: Float32Array; volume: GPUTexture; open: GPUTexture; sky: GPUTexture; ground: GPUTexture; meta: LuzMeta; haze: number; /** cuanto cielo ve un sitio, 0..1 */ openAt(x: number, y: number): number }
export interface LuzMeta { suelo: { x0: number; y0: number; texel: number; w: number; h: number }; volumen: { x0: number; y0: number; paso: number; nx: number; ny: number; z: number[] }; cielo: { arriba: number; abajo: number }; atlas: [number, number]; bruma: [number, number, number] }

/** Numeros RGB9E5 a textura. */
export function rgb9e5(d: GPUDevice, dimension: GPUTextureDimension, size: [number, number, number], data: ArrayBufferView, label: string): GPUTexture {
  const t = d.createTexture({ size, format: 'rgb9e5ufloat', dimension, usage: 6, label }); d.queue.writeTexture({ texture: t }, data as unknown as BufferSource, { bytesPerRow: size[0] * 4, rowsPerImage: size[1] }, size); return t;
}

export async function loadAmbient(gpu: Gpu, loader: Loader, _textures: Textures): Promise<Ambient> {
  const d = gpu.device, p = await loader.pack<LuzMeta>('ciudad/luz.pack'), m = p.meta, v = m.volumen, s = m.suelo, capas = v.z.length, [z, y, x] = p.shape('volumen'), [ch, cw] = p.shape('cielo');
  // el centro del primer punto del volumen esta en x0, y0: la textura empieza medio paso antes
  const numbers = new Float32Array([v.x0 - v.paso / 2, v.y0 - v.paso / 2, 1 / (v.nx * v.paso), 1 / (v.ny * v.paso), s.x0, s.y0, 1 / (s.w * s.texel), 1 / (s.h * s.texel), capas, 1 / z, m.cielo.arriba, 1 / (m.cielo.arriba - m.cielo.abajo), ...m.bruma, 0]);
  const params = d.createBuffer({ size: numbers.byteLength, usage: 72, label: 'ambient' }); d.queue.writeBuffer(params, 0, numbers);
  const white = d.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: 6, label: 'white' }); d.queue.writeTexture({ texture: white }, new Uint8Array(4).fill(255), { bytesPerRow: 4 }, [1, 1]);
  return { params, numbers, meta: m, haze: 0, openAt: () => .7, open: white, volume: rgb9e5(d, '3d', [x, y, z], await p.get<Uint32Array>('volumen'), 'light volume'), sky: rgb9e5(d, '2d', [cw, ch, 1], await p.get<Uint32Array>('cielo'), 'sky'), ground: rgb9e5(d, '2d', [s.w, s.h, 1], await p.get<Uint32Array>('suelo'), 'ground light') };
}
