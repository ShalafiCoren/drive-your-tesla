// Al lado de cada fichero que se le da, su .gz y su .br, si ganan. Los vuelve a abrir y compara antes de dejarlos.
//   node herramientas/comprime.mjs FICHERO [FICHERO ...]
import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib';
os.setPriority(0, 10);
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f), c = zlib.constants, gz = zlib.gzipSync(b, { level: 9 }), br = zlib.brotliCompressSync(b, { params: { [c.BROTLI_PARAM_QUALITY]: 11, [c.BROTLI_PARAM_LGWIN]: 24, [c.BROTLI_PARAM_SIZE_HINT]: b.length } });
  if (!zlib.gunzipSync(gz).equals(b) || !zlib.brotliDecompressSync(br).equals(b)) throw new Error('no vuelve igual: ' + f);
  for (const [x, z] of [['.gz', gz], ['.br', br]]) if (z.length < b.length * .97) fs.writeFileSync(f + x, z);
  console.log(`${f.split(/[\\/]/).pop()}: ${b.length} -> gz ${gz.length}, br ${br.length}`);
}
