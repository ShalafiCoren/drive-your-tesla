// Descomprime un paquete ya apretado (pipeline/lib/squeeze.mjs) y deja sus tiras sin comprimir, para leerlo con pack.py:  node pipeline/tesla/abre.mjs entra.pack sale.pack
import fs from 'fs'; import zlib from 'zlib'; import { MeshoptDecoder } from 'meshoptimizer/decoder';
await MeshoptDecoder.ready; const [, , src, dst] = process.argv, d = fs.readFileSync(src), n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), base = 8 + n, trozos = []; let off = 0;
for (const [k, e] of Object.entries(h.arrays)) {
  const b = d.subarray(base + e.offset, base + e.offset + e.bytes); let r = b; if (e.codec !== 'raw') { const z = zlib.gunzipSync(b); if (e.codec === 'gz') r = z; else { r = new Uint8Array(e.count * e.stride); (e.codec === 'mvgz' ? MeshoptDecoder.decodeVertexBuffer : MeshoptDecoder.decodeIndexBuffer)(r, e.count, e.stride, z); } }
  r = Buffer.from(r.buffer, r.byteOffset, r.byteLength); const pad = Buffer.alloc((8 - r.length % 8) % 8); h.arrays[k] = { dtype: e.dtype, shape: e.shape, offset: off, rawBytes: r.length, bytes: r.length, codec: 'raw' }; trozos.push(r, pad); off += r.length + pad.length;
}
let j = Buffer.from(JSON.stringify(h)); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const c = Buffer.alloc(8); c.write('VPK1', 'latin1'); c.writeUInt32LE(j.length, 4); fs.writeFileSync(dst, Buffer.concat([c, j, ...trozos]));
