// Paso 4, la parte de meshoptimizer: tres niveles de detalle por grupo. Cuentan la posición, la normal, el sitio en la plantilla del vinilo y la luz cocinada.
//   node pipeline/tesla/niveles.mjs entra.pack sale.pack      (lo llama niveles.py)
import fs from 'fs'; import { MeshoptSimplifier as S } from 'meshoptimizer/simplifier';
await S.ready;
const [, , src, dst] = process.argv, d = fs.readFileSync(src), n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), base = 8 + n;
const lee = (k, T) => { const e = h.arrays[k]; return new T(d.buffer.slice(d.byteOffset + base + e.offset, d.byteOffset + base + e.offset + e.bytes)); };
const pos = lee('pos', Float32Array), atr = lee('atr', Float32Array), idx = lee('idx', Uint32Array), K = h.meta.atributos, sale = [];
for (const g of h.meta.grupos) {
  const sitio = new Map(), lista = [], I = new Uint32Array(g.count);
  for (let i = 0; i < g.count; i++) { const v = idx[g.first + i]; let q = sitio.get(v); if (q === undefined) { q = lista.length; sitio.set(v, q); lista.push(v); } I[i] = q; }
  const P = new Float32Array(lista.length * 3), A = new Float32Array(lista.length * K); lista.forEach((v, i) => { for (let c = 0; c < 3; c++) P[i * 3 + c] = pos[v * 3 + c]; for (let c = 0; c < K; c++) A[i * K + c] = atr[v * K + c]; });
  // puntos con el mismo sitio, aunque lleven otra normal o caigan en otra parte de la plantilla
  const mismo = new Int32Array(lista.length), vistos = new Map(); for (let i = 0; i < lista.length; i++) { const k = P[i * 3] + ' ' + P[i * 3 + 1] + ' ' + P[i * 3 + 2]; let q = vistos.get(k); if (q === undefined) vistos.set(k, q = vistos.size); mismo[i] = q; }
  // un punto fijo cada g.malla metros: el que esté más cerca del centro de su cubo
  const fijo = new Uint8Array(vistos.size); if (g.malla) { const mejor = new Map(); for (let i = 0; i < lista.length; i++) { let k = '', d = 0; for (let c = 0; c < 3; c++) { const x = P[i * 3 + c] / g.malla, m = Math.floor(x); k += m + ' '; d += (x - m - .5) ** 2; } const q = mejor.get(k); if (!q || d < q[0]) mejor.set(k, [d, mismo[i]]); } for (const [, v] of mejor.values()) fijo[v] = 1; }
  /** El simplificador cuenta en coma flotante corta y a la medida de lo que recibe: con el coche entero, un error de una décima de milímetro se pierde en el redondeo. Por eso va por celdas, con lo que tocan dos celdas quieto; en cada pasada las celdas empiezan en otro sitio. */
  const celdas = (L, lado, pasada, e, pesos, marcas, malla) => {
    const t = [0, .5, .25, .75][pasada & 3] * lado, de = new Int32Array(vistos.size).fill(-1), trozos = new Map(), nt = L.length / 3, c = new Int32Array(nt);
    for (let f = 0; f < nt; f++) { let k = 0; for (let x = 0; x < 3; x++) { const m = (P[L[f * 3] * 3 + x] + P[L[f * 3 + 1] * 3 + x] + P[L[f * 3 + 2] * 3 + x]) / 3; k = k * 64 + Math.floor((m + 8 + t) / lado); } let q = trozos.get(k); if (!q) trozos.set(k, q = { id: trozos.size, f: [] }); q.f.push(f); c[f] = q.id; for (let v = 0; v < 3; v++) { const m = mismo[L[f * 3 + v]]; de[m] = de[m] === -1 || de[m] === q.id ? q.id : -2; } }
    const fin = []; for (const q of trozos.values()) {
      const m = new Map(), l = [], J = new Uint32Array(q.f.length * 3); q.f.forEach((f, i) => { for (let v = 0; v < 3; v++) { const a = L[f * 3 + v]; let b = m.get(a); if (b === undefined) { b = l.length; m.set(a, b); l.push(a); } J[i * 3 + v] = b; } });
      const p = new Float32Array(l.length * 3), a = new Float32Array(l.length * K), quieto = new Uint8Array(l.length); l.forEach((v, i) => { p.set(P.subarray(v * 3, v * 3 + 3), i * 3); a.set(A.subarray(v * K, v * K + K), i * K); quieto[i] = de[mismo[v]] === -2 || malla && fijo[mismo[v]] ? 1 : 0; });
      const ext = S.getScale(p, 3) || 1, r = J.length < 9 ? J : S.simplifyWithAttributes(J, p, 3, a, K, pesos.map(w => w * e / ext), quieto, 0, e, marcas)[0]; for (const i of r) fin.push(l[i]);
    } return Uint32Array.from(fin);
  };
  const niveles = []; let L = I;
  for (const [e, ...pesos] of g.pasos) {                                   // un error e en la posición pesa lo mismo que un cambio de 1 / peso en el atributo
    const lado = Math.min(2, e * 3500); for (let k = 0; k < 4 && L.length >= 90; k++) { const antes = L.length; L = celdas(L, lado, k, e, pesos, ['ErrorAbsolute', 'Prune'], !niveles.length); if (L.length > antes * .985 && k) break; } niveles.push(L);
  }
  sale.push(niveles.map(L => Uint32Array.from(L, i => lista[i])));
}
let off = 0; const tabla = {}, trozos = []; const pon = (k, a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((8 - b.length % 8) % 8); tabla[k] = { dtype: 'u32', shape: [a.length], offset: off, rawBytes: b.length, bytes: b.length, codec: 'raw' }; trozos.push(b, pad); off += b.length + pad.length; };
for (const l of [0, 1, 2]) { const t = sale.reduce((s, o) => s + o[l].length, 0), a = new Uint32Array(t), c = new Uint32Array(sale.length); let p = 0; sale.forEach((o, i) => { a.set(o[l], p); p += o[l].length; c[i] = o[l].length; }); pon('lod' + l, a); pon('cuantos' + l, c); }
let j = Buffer.from(JSON.stringify({ meta: {}, arrays: tabla })); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const head = Buffer.alloc(8); head.write('VPK1', 'latin1'); head.writeUInt32LE(j.length, 4); fs.writeFileSync(dst, Buffer.concat([head, j, ...trozos]));
