/** Pictures to GPU textures: decode, mip-maps and block compression (BC7, BC5, BC4) in compute shaders at load time. */
import type { Gpu } from './gpu';
import { shader } from './gpu';

/** What the picture means:  'color' sRGB, 'data' linear RGBA, 'normal' xy in RG (z is rebuilt), 'gray' one channel (red). */
export type Kind = 'color' | 'data' | 'normal' | 'gray';

const MIP = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>; @group(0) @binding(1) var dst: texture_storage_2d<rgba8unorm, write>; @group(0) @binding(2) var<uniform> mode: vec4u;
fn lin(c: vec3f) -> vec3f { return select(pow((c + .055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(.04045)); }
fn enc(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1 / 2.4)) - .055, c * 12.92, c <= vec3f(.0031308)); }
@compute @workgroup_size(8, 8) fn mip(@builtin(global_invocation_id) id: vec3u) {
  let d = textureDimensions(dst); if (any(id.xy >= d)) { return; } let m = textureDimensions(src) - 1u; let p = id.xy * 2u; var s = vec4f(0);
  for (var i = 0u; i < 4u; i++) { var c = textureLoad(src, min(p + vec2u(i & 1u, i >> 1u), m), 0); if (mode.x == 1u) { c = vec4f(lin(c.rgb), c.a); } if (mode.x == 2u) { c = vec4f(c.rg * 2 - 1, c.ba); } s += c * .25; }
  if (mode.x == 1u) { s = vec4f(enc(s.rgb), s.a); } if (mode.x == 2u) { s = vec4f(s.rg * .5 + .5, s.ba); }
  textureStore(dst, id.xy, s);
}`;

const BC = /* wgsl */`
struct Trozo { p: vec4u, desde: vec4u }                                                    // p: blocks per row (padded), kind, block rows of this piece, blocks per row; desde.x: its first block row
@group(0) @binding(0) var src: texture_2d<f32>; @group(0) @binding(1) var<storage, read_write> out: array<vec4u>; @group(0) @binding(2) var<uniform> T: Trozo;
fn texel(b: vec2u, i: u32) -> vec4f { let m = textureDimensions(src) - 1u; return textureLoad(src, min(b * 4u + vec2u(i & 3u, i >> 2u), m), 0) * 255.0; }
const W = array<f32, 16>(0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64);
var<private> px: array<vec4f, 16>; var<private> idx: array<u32, 16>;

fn put(v: ptr<function, vec4u>, at: u32, n: u32, x: u32) { let w = at >> 5u; let s = at & 31u; (*v)[w] |= x << s; if (s + n > 32u) { (*v)[w + 1u] |= x >> (32u - s); } }
fn weight(i: u32) -> f32 { var w = W; return w[i]; }

struct End { v: vec4u, p: u32 }
/** Endpoints with 7 bits + a shared low bit; tries both low bits. */
fn quant(e: vec4f, opaque_: bool) -> End {
  var best = vec4u(0); var bp = 0u; var be = 1e9;
  for (var p = select(0u, 1u, opaque_); p < 2u; p++) { let q = vec4u(clamp(round((e - f32(p)) * .5), vec4f(0), vec4f(127))); let r = vec4f(q * 2u + p) - e; let d = dot(r, r); if (d < be) { be = d; best = q; bp = p; } }
  return End(best, bp);
}
fn assign(a: vec4f, b: vec4f) -> f32 {
  let d = b - a; let l = dot(d, d); var err = 0.0;
  for (var i = 0u; i < 16u; i++) {
    var k = 0u; if (l > 0) { k = u32(clamp(round(dot(px[i] - a, d) / l * 15), 0, 15)); }
    idx[i] = k; let c = floor((a * (64 - weight(k)) + b * weight(k) + 32) / 64); let r = c - px[i]; err += dot(r, r);
  }
  return err;
}
fn bc7(b: vec2u) -> vec4u {
  var mean = vec4f(0); var lo = vec4f(255); var hi = vec4f(0); for (var i = 0u; i < 16u; i++) { px[i] = texel(b, i); mean += px[i]; lo = min(lo, px[i]); hi = max(hi, px[i]); } mean /= 16;
  let opaque_ = lo.a > 254.5; var ax = hi - lo; var c0 = vec4f(0); var c1 = vec4f(0); var c2 = vec4f(0); var c3 = vec4f(0);
  for (var i = 0u; i < 16u; i++) { let d = px[i] - mean; c0 += d * d.x; c1 += d * d.y; c2 += d * d.z; c3 += d * d.w; }
  // sign of the start vector from the covariance with its largest component
  let v = vec4f(c0.x, c1.y, c2.z, c3.w); if (v.y >= v.x && v.y >= v.z && v.y >= v.w) { ax = c1; } else if (v.x >= v.z && v.x >= v.w) { ax = c0; } else if (v.z >= v.w) { ax = c2; } else { ax = c3; }
  for (var k = 0; k < 6; k++) { let n = vec4f(dot(c0, ax), dot(c1, ax), dot(c2, ax), dot(c3, ax)); let m = max(max(abs(n.x), abs(n.y)), max(abs(n.z), abs(n.w))); if (m < 1e-6) { break; } ax = n / m; }
  let l = length(ax); var t0 = 0.0; var t1 = 0.0; if (l > 1e-6) { ax /= l; for (var i = 0u; i < 16u; i++) { let t = dot(px[i] - mean, ax); t0 = min(t0, t); t1 = max(t1, t); } } else { ax = vec4f(0); }
  var ea = clamp(mean + ax * t0, vec4f(0), vec4f(255)); var eb = clamp(mean + ax * t1, vec4f(0), vec4f(255));
  var bestErr = 1e12; var ba = vec4u(0); var bb = vec4u(0); var pa = 0u; var pb = 0u; var bi: array<u32, 16>;
  for (var k = 0; k < 3; k++) {
    let qa = quant(ea, opaque_); let qb = quant(eb, opaque_); let a = vec4f(qa.v * 2u + qa.p); let bq = vec4f(qb.v * 2u + qb.p); let err = assign(a, bq);
    if (err < bestErr) { bestErr = err; ba = qa.v; bb = qb.v; pa = qa.p; pb = qb.p; bi = idx; } else { break; }
    // least squares for the endpoints with these indices
    var aa = 0.0; var ab = 0.0; var b2 = 0.0; var xa = vec4f(0); var xb = vec4f(0);
    for (var i = 0u; i < 16u; i++) { let w = weight(idx[i]) / 64; let u = 1 - w; aa += u * u; ab += u * w; b2 += w * w; xa += px[i] * u; xb += px[i] * w; }
    let det = aa * b2 - ab * ab; if (abs(det) < 1e-5) { break; } ea = clamp((xa * b2 - xb * ab) / det, vec4f(0), vec4f(255)); eb = clamp((xb * aa - xa * ab) / det, vec4f(0), vec4f(255));
  }
  if (bi[0] >= 8u) { let t = ba; ba = bb; bb = t; let p = pa; pa = pb; pb = p; for (var i = 0u; i < 16u; i++) { bi[i] = 15u - bi[i]; } }
  var o = vec4u(0); put(&o, 6u, 1u, 1u); var at = 7u; for (var c = 0u; c < 4u; c++) { put(&o, at, 7u, ba[c]); put(&o, at + 7u, 7u, bb[c]); at += 14u; } put(&o, 63u, 1u, pa); put(&o, 64u, 1u, pb);
  put(&o, 65u, 3u, bi[0]); at = 68u; for (var i = 1u; i < 16u; i++) { put(&o, at, 4u, bi[i]); at += 4u; } return o;
}
/** One BC4 block (8 bytes) of channel c. */
fn bc4(c: u32) -> vec2u {
  var lo = 255.0; var hi = 0.0; for (var i = 0u; i < 16u; i++) { lo = min(lo, px[i][c]); hi = max(hi, px[i][c]); }
  var a = hi; var b = lo; var best = vec2u(0); var be = 1e12;
  for (var k = 0; k < 2; k++) {
    let r0 = u32(round(a)); let r1 = u32(round(b)); if (r0 <= r1) { if (k == 0) { return vec2u(r0 | (r1 << 8u), 0); } break; }
    var bits = vec4u(0); var err = 0.0; var aa = 0.0; var ab = 0.0; var bb = 0.0; var xa = 0.0; var xb = 0.0; let d = f32(r0) - f32(r1);
    for (var i = 0u; i < 16u; i++) {
      let t = u32(clamp(round((f32(r0) - px[i][c]) / d * 7), 0, 7)); let w = f32(t) / 7; let r = mix(f32(r0), f32(r1), w) - px[i][c]; err += r * r; aa += (1 - w) * (1 - w); ab += (1 - w) * w; bb += w * w; xa += px[i][c] * (1 - w); xb += px[i][c] * w;
      var code = t + 1u; if (t == 0u) { code = 0u; } else if (t == 7u) { code = 1u; } put(&bits, 16u + i * 3u, 3u, code);
    }
    if (err < be) { be = err; best = vec2u(bits.x | r0 | (r1 << 8u), bits.y); } else { break; }
    let det = aa * bb - ab * ab; if (abs(det) < 1e-5) { break; } a = clamp((xa * bb - xb * ab) / det, 0, 255); b = clamp((xb * aa - xa * ab) / det, 0, 255);
  }
  return best;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let P = T.p; if (id.x >= P.w || id.y >= P.z) { return; }
  let at = id.y * P.x + id.x; let b = vec2u(id.x, id.y + T.desde.x);
  if (P.y == 0u) { out[at] = bc7(b); return; }
  for (var i = 0u; i < 16u; i++) { px[i] = texel(b, i); }
  out[at] = vec4u(bc4(0u), bc4(1u));
}`;

export interface TextureOptions { kind: Kind; /** false = one level only */ mips?: boolean; /** false = keep 8 bit RGBA */ compress?: boolean; label?: string; /** several pictures stacked vertically become the layers of an array */ layers?: number }

/** Con el juego en marcha: un trozo por imagen pintada, para que una textura grande no se note. turno = espera a la siguiente; bloques = cuántos (de 4 × 4 puntos) comprime la tarjeta en cada una; chica = las grandes se quedan a la mitad de tamaño: una tarjeta integrada no pinta tan fino, y es un cuarto del trabajo y de la memoria. */
export interface Despacio { turno: () => Promise<void>; bloques: number; chica?: boolean }

/** Una imagen ya abierta: cuatro bytes por punto. */
interface Puntos { width: number; height: number; data: Uint8Array<ArrayBuffer> }
/** Abre imágenes en otro hilo y devuelve sus puntos. Con el lienzo opaco salen tal cual: por eso solo vale para las que no llevan transparencia. */
const HILO = `onmessage = async e => { const { n, b } = e.data; try { const m = await createImageBitmap(new Blob([b]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'none' }), g = new OffscreenCanvas(m.width, m.height).getContext('2d', { willReadFrequently: true, alpha: false }); g.drawImage(m, 0, 0); const q = g.getImageData(0, 0, m.width, m.height).data; postMessage({ n, width: m.width, height: m.height, data: new Uint8Array(q.buffer) }, [q.buffer]); m.close(); } catch (x) { postMessage({ n, mal: String(x) }); } };`;
/** Un JPEG, o un AVIF sin capa de transparencia. */
const opaca = (b: Uint8Array) => { if (b[0] === 0xff && b[1] === 0xd8) return true; const t = String.fromCharCode(...b.subarray(0, 4096)); return t.slice(4, 8) === 'ftyp' && !t.includes('auxiliary:alpha'); };

export class Textures {
  /** Al cargar, null: todo de una vez. */ despacio: Despacio | null = null;
  private hilo: Worker | null = null; private vez = 0; private piden = new Map<number, { ok: (p: Puntos) => void; mal: (e: Error) => void }>();
  private mipPipe: GPUComputePipeline; private bcPipe: GPUComputePipeline; private modes: Record<string, GPUBuffer> = {}; bytes = 0;
  constructor(private gpu: Gpu) {
    const d = gpu.device; this.mipPipe = d.createComputePipeline({ layout: 'auto', compute: { module: shader(d, MIP, 'mip') }, label: 'mip' }); this.bcPipe = d.createComputePipeline({ layout: 'auto', compute: { module: shader(d, BC, 'bc') }, label: 'bc' });
    for (const [k, v] of [['data', 0], ['gray', 0], ['color', 1], ['normal', 2]] as const) { const b = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(b, 0, new Uint32Array([v, 0, 0, 0])); this.modes[k] = b; }
  }

  /** File bytes (AVIF, WebP, PNG, JPEG) to a texture. */
  async image(bytes: Uint8Array, o: TextureOptions): Promise<GPUTexture> {
    const p = this.despacio && await this.aparte([bytes]); if (p) return this.poco(p[0], o, this.despacio!);
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'none' }); const t = this.source(bmp, o); bmp.close(); return t;
  }

  /** Several files of the same size become the layers of one array texture. */
  async array(files: Uint8Array[], o: TextureOptions): Promise<GPUTexture> {
    const p = this.despacio && await this.aparte(files); if (p) return this.poco(p, { ...o, layers: p.length }, this.despacio!);
    const b = await Promise.all(files.map(f => createImageBitmap(new Blob([f as BlobPart]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'none' }))); const t = this.source(b, { ...o, layers: b.length }); b.forEach(x => x.close()); return t;
  }

  /** Picture or raw RGBA8 pixels to a texture with mip-maps, block compressed when the device can do it. */
  source(src: ImageBitmap | ImageBitmap[] | { width: number; height: number; data: Uint8Array | Uint8ClampedArray }, o: TextureOptions): GPUTexture {
    const list = Array.isArray(src) ? src : null, img = list ? list[0] : src as ImageBitmap | { width: number; height: number; data: Uint8Array }, d = this.gpu.device, w = img.width, layers = o.layers ?? 1, h = list ? img.height : img.height / layers, big = Math.max(w, h), mips = o.mips === false ? 1 : Math.max(1, Math.floor(Math.log2(big)) + 1), U = GPUTextureUsage;
    if (h !== Math.floor(h)) throw new Error(`${o.label}: height ${img.height} is not divisible by ${layers}`);
    const { comp, fmt, salta } = this.forma(w, h, mips, o);
    // block compressed levels must be made of whole blocks at level 0 only; smaller levels are padded
    const out = d.createTexture({ size: [w >> salta, h >> salta, layers], format: fmt, mipLevelCount: mips - salta, usage: U.TEXTURE_BINDING | U.COPY_DST, label: o.label });
    const tmp = d.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount: mips, usage: U.TEXTURE_BINDING | U.STORAGE_BINDING | U.COPY_DST | U.COPY_SRC | U.RENDER_ATTACHMENT, label: 'staging' });
    const trash: GPUBuffer[] = []; let bytes = 0;
    for (let layer = 0; layer < layers; layer++) {
      if ('data' in img) d.queue.writeTexture({ texture: tmp }, img.data as BufferSource, { offset: layer * h * w * 4, bytesPerRow: w * 4, rowsPerImage: h }, [w, h]);
      else d.queue.copyExternalImageToTexture({ source: list ? list[layer] : img, origin: [0, list ? 0 : layer * h] }, { texture: tmp, premultipliedAlpha: false }, [w, h]);
      const enc = d.createCommandEncoder();
      for (let m = 1; m < mips; m++) this.mitad(enc, tmp, m, w, h, o.kind);
      for (let m = salta; m < mips; m++) { const mw = Math.max(1, w >> m), mh = Math.max(1, h >> m); if (!comp) { enc.copyTextureToTexture({ texture: tmp, mipLevel: m }, { texture: out, mipLevel: m - salta, origin: [0, 0, layer] }, [mw, mh]); bytes += mw * mh * 4; } else bytes += this.bloques(enc, tmp, out, o.kind, m, salta, layer, mw, mh, 0, Math.ceil(mh / 4), trash); }
      d.queue.submit([enc.finish()]);
    }
    tmp.destroy(); d.queue.onSubmittedWorkDone().then(() => trash.forEach(b => b.destroy())); this.bytes += bytes; return out;
  }

  /** Lo mismo que source(), a trozos: una franja que se sube, un nivel que se encoge o unas filas de bloques que se comprimen por cada imagen pintada. Sale igual, punto por punto. */
  private poco(src: Puntos | Puntos[], o: TextureOptions, a: Despacio): Promise<GPUTexture> { const p = this.antes.then(() => this.unaAUna(src, o, a)); this.antes = p.then(() => {}, () => {}); return p; }
  private antes: Promise<void> = Promise.resolve(); /** la auxiliar de la última: las siguientes suelen medir lo mismo, y pedir y soltar 85 MB por cada una se nota */ private mesa: GPUTexture | null = null;
  private async unaAUna(src: Puntos | Puntos[], o: TextureOptions, a: Despacio): Promise<GPUTexture> {
    const list = Array.isArray(src) ? src : null, img = list ? list[0] : src as Puntos, d = this.gpu.device, w = img.width, layers = o.layers ?? 1, h = list ? img.height : img.height / layers, mips = o.mips === false ? 1 : Math.max(1, Math.floor(Math.log2(Math.max(w, h))) + 1), U = GPUTextureUsage, { comp, fmt, salta } = this.forma(w, h, mips, o);
    const out = d.createTexture({ size: [w >> salta, h >> salta, layers], format: fmt, mipLevelCount: mips - salta, usage: U.TEXTURE_BINDING | U.COPY_DST, label: o.label }), trash: GPUBuffer[] = [], ALTO = Math.max(4, Math.floor((1 << 20) / w)); let bytes = 0;
    await a.turno(); let tmp = this.mesa; if (!tmp || tmp.width !== w || tmp.height !== h || tmp.mipLevelCount !== mips) { tmp?.destroy(); tmp = this.mesa = d.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount: mips, usage: U.TEXTURE_BINDING | U.STORAGE_BINDING | U.COPY_DST | U.COPY_SRC, label: 'staging' }); }
    const haz = async (f: (enc: GPUCommandEncoder) => void) => { await a.turno(); const enc = d.createCommandEncoder(); f(enc); d.queue.submit([enc.finish()]); };
    for (let layer = 0; layer < layers; layer++) {
      for (let y = 0; y < h; y += ALTO) { await a.turno(); d.queue.writeTexture({ texture: tmp, origin: [0, y] }, (list ? list[layer] : img).data, { offset: ((list ? 0 : layer * h) + y) * w * 4, bytesPerRow: w * 4 }, [w, Math.min(ALTO, h - y)]); }
      if (mips > 1) await haz(e => this.mitad(e, tmp, 1, w, h, o.kind)); if (mips > 2) await haz(e => { for (let m = 2; m < mips; m++) this.mitad(e, tmp, m, w, h, o.kind); });
      let enc: GPUCommandEncoder | null = null, van = 0; const manda = () => { if (enc) d.queue.submit([enc.finish()]); enc = null; van = 0; };
      for (let m = salta; m < mips; m++) {
        const mw = Math.max(1, w >> m), mh = Math.max(1, h >> m), bw = Math.ceil(mw / 4), bh = Math.ceil(mh / 4); for (let y = 0; y < bh;) {
          if (!enc) { await a.turno(); enc = d.createCommandEncoder(); } const n = Math.min(bh - y, Math.max(1, Math.floor((a.bloques - van) / bw)));
          if (comp) bytes += this.bloques(enc, tmp, out, o.kind, m, salta, layer, mw, mh, y, n, trash); else { const f = y * 4, k = Math.min(n * 4, mh - f); enc.copyTextureToTexture({ texture: tmp, mipLevel: m, origin: [0, f] }, { texture: out, mipLevel: m - salta, origin: [0, f, layer] }, [mw, k]); bytes += mw * k * 4; } y += n; van += n * bw; if (van >= a.bloques) manda();
        }
      }
      manda();
    }
    d.queue.onSubmittedWorkDone().then(() => trash.forEach(b => b.destroy())); this.bytes += bytes; return out;
  }

  /** Los puntos de unas imágenes, sacados en otro hilo, una detrás de otra: abrir y copiar 64 MB en este pararía el juego (picos de 303 ms; así, 7). null = aquí no se puede, y se hace como al cargar. */
  private async aparte(files: Uint8Array[]): Promise<Puntos[] | null> {
    if (!files.every(opaca)) return null; try {
      if (!this.hilo) { this.hilo = new Worker(URL.createObjectURL(new Blob([HILO], { type: 'text/javascript' }))); const todos = (e: Error) => { for (const q of this.piden.values()) q.mal(e); this.piden.clear(); }; this.hilo.onerror = e => todos(new Error(e.message)); this.hilo.onmessage = e => { const q = this.piden.get(e.data.n); this.piden.delete(e.data.n); if (e.data.mal) q?.mal(new Error(e.data.mal)); else q?.ok(e.data); }; }
      return await Promise.all(files.map(b => new Promise<Puntos>((ok, mal) => { const n = ++this.vez; this.piden.set(n, { ok, mal }); this.hilo!.postMessage({ n, b }); })));
    } catch (e) { console.warn('las texturas, en este hilo:', String(e)); return null; }
  }

  /** Ya está todo: la auxiliar y el hilo se sueltan. */
  acaba() { this.despacio = null; this.antes.then(() => { this.mesa?.destroy(); this.mesa = null; this.hilo?.terminate(); this.hilo = null; }); }

  /** En qué formato queda. Sin comprimir gastan cuatro veces más memoria, y eso les pasa a las tarjetas que no saben leerlas (las de los móviles) y a las que se cuelgan al copiarlas (gpu.ts): ahí las grandes se quedan a la mitad. Una de Intel de las buenas tiene memoria de sobra y las guarda enteras. salta = cuántos niveles se tiran por arriba. */
  private forma(w: number, h: number, mips: number, o: TextureOptions) {
    const comp = o.compress !== false && this.gpu.bc && w % 4 === 0 && h % 4 === 0, srgb = o.kind === 'color', raw: GPUTextureFormat = srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', fmt: GPUTextureFormat = !comp ? raw : o.kind === 'normal' ? 'bc5-rg-unorm' : o.kind === 'gray' ? 'bc4-r-unorm' : srgb ? 'bc7-rgba-unorm-srgb' : 'bc7-rgba-unorm';
    const lado = Math.min(w, h); return { comp, fmt, salta: mips > 1 && (!this.gpu.bc ? (this.gpu.floja || !this.gpu.delicada) && lado >= 512 : !!this.despacio?.chica && lado >= 1024 && w % 8 === 0 && h % 8 === 0) ? 1 : 0 };
  }
  /** Un nivel, a partir del de encima. */
  private mitad(enc: GPUCommandEncoder, tmp: GPUTexture, m: number, w: number, h: number, kind: Kind) {
    const p = enc.beginComputePass(); p.setPipeline(this.mipPipe); p.setBindGroup(0, this.gpu.device.createBindGroup({ layout: this.mipPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: tmp.createView({ baseMipLevel: m - 1, mipLevelCount: 1 }) }, { binding: 1, resource: tmp.createView({ baseMipLevel: m, mipLevelCount: 1 }) }, { binding: 2, resource: { buffer: this.modes[kind] } }] }));
    p.dispatchWorkgroups(Math.ceil(Math.max(1, w >> m) / 8), Math.ceil(Math.max(1, h >> m) / 8)); p.end();
  }
  /** Comprime `n` filas de bloques de un nivel, desde la fila `y`, y las deja en su sitio. Devuelve los bytes que ocupan. */
  private bloques(enc: GPUCommandEncoder, tmp: GPUTexture, out: GPUTexture, kind: Kind, m: number, salta: number, layer: number, mw: number, mh: number, y: number, n: number, trash: GPUBuffer[]): number {
    const d = this.gpu.device, unit = kind === 'gray' ? 8 : 16, bw = Math.ceil(mw / 4), row = Math.ceil(bw / 16) * 16, st = d.createBuffer({ size: row * n * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), u = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); trash.push(st, u);
    d.queue.writeBuffer(u, 0, new Uint32Array([row, unit === 8 || kind === 'normal' ? 1 : 0, n, bw, y, 0, 0, 0])); const p = enc.beginComputePass(); p.setPipeline(this.bcPipe);
    p.setBindGroup(0, d.createBindGroup({ layout: this.bcPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: tmp.createView({ baseMipLevel: m, mipLevelCount: 1 }) }, { binding: 1, resource: { buffer: st } }, { binding: 2, resource: { buffer: u } }] })); p.dispatchWorkgroups(Math.ceil(bw / 8), Math.ceil(n / 8)); p.end();
    if (unit === 16) enc.copyBufferToTexture({ buffer: st, bytesPerRow: row * 16, rowsPerImage: n }, { texture: out, mipLevel: m - salta, origin: [0, y * 4, layer] }, [bw * 4, n * 4]); else this.copyHalf(enc, st, out, m - salta, layer, row, bw, n, trash, y); return bw * n * unit;
  }

  /** BC4 uses 8 byte blocks, the compressor writes 16: keep the first half. */
  private copyHalf(enc: GPUCommandEncoder, st: GPUBuffer, out: GPUTexture, m: number, layer: number, row: number, bw: number, bh: number, trash: GPUBuffer[], y = 0) {
    const d = this.gpu.device; this.halfPipe ??= d.createComputePipeline({ layout: 'auto', compute: { module: shader(d, `@group(0) @binding(0) var<storage, read> a: array<vec4u>; @group(0) @binding(1) var<storage, read_write> b: array<vec2u>; @group(0) @binding(2) var<uniform> P: vec4u; @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) { let y = id.x / P.y; let x = id.x % P.y; if (y < P.z) { b[y * P.x + x] = a[id.x].xy; } }`, 'half') } });
    const r8 = Math.ceil(bw / 32) * 32, b = d.createBuffer({ size: r8 * bh * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), u = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); trash.push(b, u); d.queue.writeBuffer(u, 0, new Uint32Array([r8, row, bh, 0]));
    const p = enc.beginComputePass(); p.setPipeline(this.halfPipe); p.setBindGroup(0, d.createBindGroup({ layout: this.halfPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: st } }, { binding: 1, resource: { buffer: b } }, { binding: 2, resource: { buffer: u } }] })); const n = Math.ceil(row * bh / 64); p.dispatchWorkgroups(Math.min(n, 65535)); p.end();
    enc.copyBufferToTexture({ buffer: b, bytesPerRow: r8 * 8, rowsPerImage: bh }, { texture: out, mipLevel: m, origin: [0, y * 4, layer] }, [bw * 4, bh * 4]);
  }
  private halfPipe?: GPUComputePipeline;
}
