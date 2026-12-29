/** Reader for the binary data files of the game, see pipeline/lib/pack.py for the format. */
import { MeshoptDecoder } from 'meshoptimizer/decoder';

export type Typed = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array;
type Dtype = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f16';
export interface Entry { dtype: Dtype; shape: number[]; offset: number; bytes: number; rawBytes: number; codec: 'raw' | 'gz' | 'mvgz' | 'migz' | 'planos' | 'luz'; count?: number; stride?: number; /** codec luz: bits por color; caras que lleva una detrás de otra, y la última es la media de las demás */ bits?: number; caras?: number; /** las filas llevan enteros de paso fijo en lugar de decimales: el paso de cada número de la fila, 0 = se queda como está (herramientas/encoge_barrio.mjs) */ fijo?: number[] }
const CTOR: Record<Dtype, any> = { u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, i32: Int32Array, f32: Float32Array, f16: Uint16Array };

async function gunzip(b: Uint8Array): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

/** Filas de `ancho` bytes que venían por planos (todos los primeros bytes, todos los segundos…) y como diferencia con la fila de antes. */
async function planos(z: Uint8Array, ancho: number): Promise<Uint8Array> { const n = z.length / ancho, out = new Uint8Array(z.length); let t = performance.now(); for (let k = 0; k < ancho; k++) { plano(out, z, k * n, n, k, ancho); if (performance.now() - t > 12) { await respiro(); t = performance.now(); } } return out; }
function plano(out: Uint8Array, z: Uint8Array, at: number, n: number, k: number, ancho: number) { let v = 0; for (let i = 0, o = k; i < n; i++, o += ancho) out[o] = v = v + z[at + i] & 255; }
/** Suelta el hilo un momento, para que la barra de la carga no se pare. */
const respiro = () => new Promise<void>(ok => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); });

/** Enteros de paso fijo que vuelven a ser decimales. Por tandas: con el juego en marcha, una tesela gorda son veinte megas. */
async function decimales(b: Uint8Array, e: Entry): Promise<Uint8Array> {
  const n = e.stride! >> 2, I = new Int32Array(b.buffer, b.byteOffset, b.byteLength >> 2), F = new Float32Array(b.buffer, b.byteOffset, I.length), tanda = n * 8192; let t = performance.now();
  for (let a = 0; a < I.length; a += tanda) { const z = Math.min(I.length, a + tanda); for (let c = 0; c < n; c++) if (e.fijo![c]) columna(I, F, a + c, z, n, e.fijo![c]); if (performance.now() - t > 3) { await respiro(); t = performance.now(); } } return b;
}
function columna(I: Int32Array, F: Float32Array, a: number, z: number, n: number, paso: number) { for (let i = a; i < z; i += n) F[i] = I[i] * paso; }

// De fila en fila: una función corta que se llama mil veces la optimiza el navegador; un solo bucle de cuatro millones de vueltas, no (2,7 s en vez de 0,1)
/** Una fila de un canal: lo que dicen los vecinos más el error que viene en z. alto = a cuántos bytes está la otra mitad de cada número, 0 = cabe en uno. */
function fila(x: Int32Array, i0: number, w: number, z: Uint8Array, at: number, alto: number, tope: number) {
  let L = i0 ? x[i0 - w] : 0, D = L; for (let i = i0, fin = i0 + w; i < fin; i++) {
    const U = i0 ? x[i - w] : L, hi = L > U ? L : U, lo = L > U ? U : L, p = D >= hi ? lo : D <= lo ? hi : L + U - D, c = alto ? z[at + i] | z[at + alto + i] << 8 : z[at + i]; L = x[i] = p + ((c >> 1) ^ -(c & 1)) & tope; D = U;
  }
}
function junta(out: Uint32Array, b: number, i0: number, fin: number, E: Int32Array, G: Int32Array, R: Int32Array, B: Int32Array, tope: number, q: number) { for (let i = i0; i < fin; i++) { const g = G[i]; out[b + i] = (E[i] << 27 | (B[i] + g & tope) << q + 18 | g << q + 9 | (R[i] + g & tope) << q) >>> 0; } }

/**
 * Luz cocida en rgb9e5 (herramientas/recorta.mjs): exponente, verde, rojo menos verde y azul menos verde, cada uno en su plano y como error frente a lo que dicen los puntos de la izquierda, de arriba y del cruce.
 * Son diez millones de puntos: va por capas y suelta el hilo cada pocos milisegundos, para que la barra de la carga no se pare.
 */
async function luz(z: Uint8Array, e: Entry): Promise<Uint8Array> {
  const [h, w] = e.shape.slice(-2), capa = w * h, total = e.rawBytes / 4, caras = e.caras ?? 0, n = caras ? total / caras * (caras - 1) : total, bits = e.bits!, M = 1 << bits, q = 9 - bits, dos = bits > 8 ? 2 : 1, out = new Uint32Array(total), P = [0, 1, 1 + dos, 1 + 2 * dos].map(() => new Int32Array(capa)); let t = performance.now();
  const plano = (x: Int32Array, at: number, m: number, base: number) => { for (let y = 0; y < h; y++) fila(x, y * w, w, z, at + base, m > 256 ? n : 0, m - 1); };
  const respira = async () => { if (performance.now() - t < 12) return; await respiro(); t = performance.now(); };
  for (let b = 0; b < n; b += capa) { const [E, G, R, B] = P; plano(E, 0, 32, b); await respira(); plano(G, n, M, b); await respira(); plano(R, n * (1 + dos), M, b); await respira(); plano(B, n * (1 + 2 * dos), M, b); for (let i = 0; i < capa; i += w) junta(out, b, i, i + w, E, G, R, B, M - 1, q); await respira(); }
  if (caras) {
    const K = caras - 1, una = total / caras, pot = Float64Array.from({ length: 32 }, (_, k) => 2 ** (k - 24)); for (let i = 0; i < una; i++) {
      let r = 0, g = 0, b = 0; for (let k = 0; k < K; k++) { const v = out[k * una + i], s = pot[v >>> 27]; r += (v & 511) * s; g += (v >>> 9 & 511) * s; b += (v >>> 18 & 511) * s; } r /= K; g /= K; b /= K;
      const mx = Math.max(r, g, b); let x = mx > 0 ? Math.min(31, Math.max(0, Math.floor(Math.log2(mx)) + 16)) : 0; if (Math.round(mx / pot[x]) > 511) x++; const s = 1 / pot[x]; out[K * una + i] = (x << 27 | Math.round(b * s) << 18 | Math.round(g * s) << 9 | Math.round(r * s)) >>> 0; if ((i & 65535) === 0) await respira();
    }
  }
  return new Uint8Array(out.buffer);
}

/** Con el juego en marcha, las mallas grandes se abren en otro hilo: veinte megas de golpe son una imagen perdida. */
export const LECTOR = { aparte: false, enOtroHilo() { if (!this.aparte) { MeshoptDecoder.useWorkers(1); this.aparte = true; } } };

export class Pack<M = any> {
  readonly url: string; readonly meta: M; readonly entries: Record<string, Entry>; private data: Uint8Array; private base: number;
  constructor(url: string, meta: M, entries: Record<string, Entry>, data: Uint8Array, base: number) { this.url = url; this.meta = meta; this.entries = entries; this.data = data; this.base = base; }
  has(k: string) { return k in this.entries; }
  shape(k: string) { return this.entry(k).shape; }
  entry(k: string): Entry { const e = this.entries[k]; if (!e) throw new Error(`${this.url}: no array "${k}" (has ${Object.keys(this.entries)})`); return e; }
  /** Decoded bytes of an array. */
  async bytes(k: string): Promise<Uint8Array> {
    const e = this.entry(k), at = this.base + e.offset, b = this.data.subarray(at, at + e.bytes);
    if (e.codec === 'raw') return b.slice();
    const z = await gunzip(b); if (e.codec === 'gz') return z;
    if (e.codec === 'luz') return luz(z, e); if (e.codec === 'planos') return planos(z, e.stride!); await MeshoptDecoder.ready; let out: Uint8Array; if (LECTOR.aparte && e.rawBytes > 1e6) out = await MeshoptDecoder.decodeGltfBufferAsync(e.count!, e.stride!, z, e.codec === 'mvgz' ? 'ATTRIBUTES' : 'TRIANGLES'); else { out = new Uint8Array(e.count! * e.stride!); if (e.codec === 'mvgz') MeshoptDecoder.decodeVertexBuffer(out, e.count!, e.stride!, z); else MeshoptDecoder.decodeIndexBuffer(out, e.count!, e.stride!, z); }
    return e.fijo ? decimales(out, e) : out;
  }
  /** Decoded typed array; f16 comes as the raw 16 bit words. */
  async get<T extends Typed = Typed>(k: string): Promise<T> { const b = await this.bytes(k), C = CTOR[this.entry(k).dtype]; return new C(b.buffer, b.byteOffset, b.byteLength / C.BYTES_PER_ELEMENT) as T; }
  /** Several arrays at once. */
  async all<K extends string>(...ks: K[]): Promise<Record<K, Typed>> { const v = await Promise.all(ks.map(k => this.get(k))); return Object.fromEntries(ks.map((k, i) => [k, v[i]])) as Record<K, Typed>; }
}

export type Progress = (loaded: number, total: number, url: string) => void;

/** Download a file and report the progress. */
export async function fetchBytes(url: string, onProgress?: Progress): Promise<Uint8Array> {
  const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`);
  const total = Number(r.headers.get('content-length')) || 0; if (!r.body || !onProgress) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress(n, Math.max(total, n), url); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

export function parsePack<M = any>(d: Uint8Array, url = 'pack'): Pack<M> {
  if (String.fromCharCode(d[0], d[1], d[2], d[3]) !== 'VPK1') throw new Error(`not a data file: ${url}`);
  const n = new DataView(d.buffer, d.byteOffset).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(d.subarray(8, 8 + n))); return new Pack<M>(url, h.meta, h.arrays, d, 8 + n);
}

export async function loadPack<M = any>(url: string, onProgress?: Progress): Promise<Pack<M>> { return parsePack<M>(await fetchBytes(url, onProgress), url); }
