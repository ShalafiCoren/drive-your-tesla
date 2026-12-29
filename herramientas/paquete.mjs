// Abrir y cerrar los paquetes de datos del juego (VPK1, los lee juego/src/core/pack.ts), y guardar cada tabla con el mejor de sus codificadores. Lo usaban las herramientas de la versión para la web, que no vienen en esta copia.
//   import { prepara } from './paquete.mjs'; const { abre, cierra, encoge, E, D, gz, mb } = await prepara(CARPETA_DEL_JUEGO);
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { pathToFileURL } from 'node:url';
export async function prepara(JUEGO) {
const mod = p => import(pathToFileURL(path.join(JUEGO, 'node_modules/meshoptimizer', p)).href), { MeshoptEncoder: E } = await mod('meshopt_encoder.js'), { MeshoptDecoder: D } = await mod('meshopt_decoder.mjs'); await E.ready; await D.ready;
const SIZE = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f16: 2 }, mb = n => (n / 1e6).toFixed(2), gz = b => zlib.gzipSync(b, { level: 9 }), igual = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.length), Buffer.from(b.buffer, b.byteOffset, b.length)) === 0;

// ---------------------------------------------------------------- abrir y cerrar
function abre(f) {
  const d = fs.readFileSync(f); if (d.toString('latin1', 0, 4) !== 'VPK1') throw new Error('no es un paquete: ' + f); const n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), t = {};
  for (const [k, e] of Object.entries(h.arrays)) t[k] = { e, b: desempaqueta(e, new Uint8Array(d.subarray(8 + n + e.offset, 8 + n + e.offset + e.bytes))) }; return { meta: h.meta, t, antes: d.length };
}
function desempaqueta(e, b) {
  if (e.codec === 'raw') return b; const z = new Uint8Array(zlib.gunzipSync(b)); if (e.codec === 'gz') return z; const o = new Uint8Array(e.count * e.stride); if (e.codec === 'mvgz') D.decodeVertexBuffer(o, e.count, e.stride, z); else if (e.codec === 'migz') D.decodeIndexBuffer(o, e.count, e.stride, z); else if (e.codec === 'planos') { for (let k = 0, n = z.length / e.stride; k < e.stride; k++) for (let i = 0, v = 0; i < n; i++) o[i * e.stride + k] = v = v + z[k * n + i] & 255; } else throw new Error('codec ' + e.codec); return o;
}
const imagen = a => a.length > 12 && (a[0] === 0xff && a[1] === 0xd8 || String.fromCharCode(...a.subarray(4, 8)) === 'ftyp' || String.fromCharCode(...a.subarray(0, 4)) === 'RIFF' || a[1] === 0x50 && a[2] === 0x4e);
/** Cada byte, menos el de la fila de antes, y todos los primeros bytes juntos, todos los segundos… El gzip encuentra así las piezas repetidas de la ciudad. */
function planos(b, s) { const n = b.length / s, o = new Uint8Array(b.length); for (let k = 0; k < s; k++) for (let i = 0, p = 0; i < n; i++) { const v = b[i * s + k]; o[k * n + i] = v - p; p = v; } return o; }
/** Los mismos triángulos en el mismo orden, aunque alguno empiece por otra de sus esquinas: es lo que hace el codificador de triángulos. */
function mismos(a, b) { const p = new Uint32Array(a.buffer, a.byteOffset, a.length / 4), q = new Uint32Array(b.buffer, b.byteOffset, b.length / 4); if (p.length !== q.length) return false; for (let i = 0; i < p.length; i += 3) { const [x, y, z] = [q[i], q[i + 1], q[i + 2]], [u, v, w] = [p[i], p[i + 1], p[i + 2]]; if (!(u === x && v === y && w === z || u === y && v === z && w === x || u === z && v === x && w === y)) return false; } return true; }
/** Lo más pequeño de: tal cual, gzip, por planos, y el codificador de vértices, con varios anchos de fila. */
function encoge(k, e, b) {
  const base = { dtype: e.dtype, shape: e.shape, rawBytes: b.length }; let mejor = { b, codec: 'raw' }; if (b.length < 256 || imagen(b)) return { ...base, ...mejor };
  const prueba = (z, codec, mas = {}) => { if (z.length < mejor.b.length * (mejor.codec === 'raw' ? .97 : 1)) mejor = { b: z, codec, ...mas }; }; prueba(gz(b), 'gz');
  const fila = e.shape.slice(1).reduce((p, q) => p * q, 1) * SIZE[e.dtype], pasos = new Set([4, 8, 16, 32].filter(s => b.length % s === 0)); if (fila >= 4 && fila <= 256 && fila % 4 === 0) pasos.add(fila); if (e.stride && e.codec === 'mvgz') pasos.add(e.stride);
  for (const s of pasos) for (const version of [0, 1]) prueba(gz(E.encodeVertexBufferLevel(b, b.length / s, s, version ? 3 : 2, version)), 'mvgz', { count: b.length / s, stride: s });
  for (const s of pasos) prueba(gz(planos(b, s)), 'planos', { count: b.length / s, stride: s });
  // las listas de triángulos que ya venían con su codificador se quedan con él: puede girar un triángulo, y eso solo vale donde ya se había decidido
  if (e.codec === 'migz') prueba(gz(E.encodeIndexBuffer(b, e.count, e.stride)), 'migz', { count: e.count, stride: e.stride });
  const v = { ...base, ...mejor }; if (!(v.codec === 'migz' ? mismos : igual)(desempaqueta(v, v.b), b)) throw new Error(`${k}: no vuelve igual`); return v;
}
function cierra(f, meta, t, antes) {
  const arrays = {}, blobs = []; let off = 0; for (const [k, v] of Object.entries(t)) { const { b, ...e } = v; arrays[k] = { ...e, offset: off, bytes: b.length }; const pad = Buffer.alloc((8 - b.length % 8) % 8); blobs.push(Buffer.from(b.buffer, b.byteOffset, b.length), pad); off += b.length + pad.length; }
  let j = Buffer.from(JSON.stringify({ meta, arrays })); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const head = Buffer.alloc(8); head.write('VPK1', 'latin1'); head.writeUInt32LE(j.length, 4); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.nuevo', Buffer.concat([head, j, ...blobs])); fs.renameSync(f + '.nuevo', f);
  console.log(`${path.basename(f)}: ${mb(antes)} -> ${mb(8 + j.length + off)} MB`);
}

return { E, D, SIZE, mb, gz, igual, abre, desempaqueta, imagen, planos, mismos, encoge, cierra };
}
