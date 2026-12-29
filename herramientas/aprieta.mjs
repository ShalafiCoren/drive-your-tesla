// Encoge un paquete de datos sin perder un solo bit: cada tabla en crudo se prueba con gzip solo y con el codificador de mallas de meshoptimizer (que también va bien con imágenes de 4 bytes por punto), y se queda lo más pequeño.
// El juego ya sabe leer los dos. Cada tabla se vuelve a abrir y se compara con la de partida.
//   node herramientas/aprieta.mjs entra.pack sale.pack [carpeta del juego, con node_modules; si no se dice, la raíz]
import fs from 'fs'; import zlib from 'zlib'; import path from 'path'; import { pathToFileURL, fileURLToPath } from 'url';
const M = p => import(pathToFileURL(path.join(process.argv[4] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), 'node_modules/meshoptimizer', p)).href), { MeshoptEncoder } = await M('meshopt_encoder.js').catch(() => M('meshopt_encoder.mjs')), { MeshoptDecoder } = await M('meshopt_decoder.js').catch(() => M('meshopt_decoder.mjs')); await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const SIZE = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f16: 2 }, [, , src, dst] = process.argv, d = fs.readFileSync(src); if (d.toString('latin1', 0, 4) !== 'VPK1') throw new Error('no es un paquete: ' + src);
const n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), base = 8 + n, blobs = []; let off = 0;
for (const [k, e] of Object.entries(h.arrays)) {
  let b = d.subarray(base + e.offset, base + e.offset + e.bytes);
  if (e.codec === 'raw' && b.length > 4096) {
    const a = new Uint8Array(b), fila = e.shape.slice(1).reduce((p, q) => p * q, 1) * SIZE[e.dtype], pasos = new Set([4, 8, 16, 32].filter(s => a.length % s === 0)); if (fila >= 4 && fila <= 256 && fila % 4 === 0) pasos.add(fila);
    let mejor = zlib.gzipSync(a, { level: 9 }), codec = 'gz', stride = 0; const imagen = a.length > 8 && (a[0] === 0xff && a[1] === 0xd8 || String.fromCharCode(...a.subarray(4, 8)) === 'ftyp' || String.fromCharCode(...a.subarray(0, 4)) === 'RIFF' || a[1] === 0x50 && a[2] === 0x4e);
    if (!imagen) for (const s of pasos) { const m = zlib.gzipSync(MeshoptEncoder.encodeVertexBuffer(a, a.length / s, s), { level: 9 }); if (m.length < mejor.length) { mejor = m; codec = 'mvgz'; stride = s; } }
    if (mejor.length < a.length * .97) {
      let z = new Uint8Array(zlib.gunzipSync(mejor)); if (codec === 'mvgz') { const o = new Uint8Array(a.length); MeshoptDecoder.decodeVertexBuffer(o, a.length / stride, stride, z); z = o; e.count = a.length / stride; e.stride = stride; } if (Buffer.compare(Buffer.from(z), Buffer.from(a))) throw new Error(`${k}: no vuelve igual`);
      if (a.length > 1e6) console.log(`   ${k}: ${(a.length / 1e6).toFixed(1)} -> ${(mejor.length / 1e6).toFixed(1)} MB (${codec} ${stride})`); e.codec = codec; b = mejor;
    }
  }
  Object.assign(e, { offset: off, bytes: b.length }); delete e.hint; const pad = Buffer.alloc((8 - b.length % 8) % 8); blobs.push(b, pad); off += b.length + pad.length;
}
let j = Buffer.from(JSON.stringify(h)); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const head = Buffer.alloc(8); head.write('VPK1', 'latin1'); head.writeUInt32LE(j.length, 4);
fs.writeFileSync(dst, Buffer.concat([head, j, ...blobs])); console.log(`${path.basename(src)}: ${(d.length / 1e6).toFixed(1)} -> ${((8 + j.length + off) / 1e6).toFixed(1)} MB`);
