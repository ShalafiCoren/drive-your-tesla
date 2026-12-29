/** Las cuentas del anillo que pesan: abrir los paquetes de las teselas lejanas (tu-barrio/mundo/haz_anillo.py: alli esta escrito que lleva cada tabla) y levantar con ellos lo que se ve y lo que se pisa.
 *  `nucleo` no usa nada de fuera de ella: su texto se le pasa a un hilo aparte, y en Node se llama tal cual. */
type Tablas = Record<string, Uint8Array>;
/** Arboles en filas (haz_anillo.py, meta.huertos) */
export interface Huerto { p: number[]; e: number; r: number; f: number; a: number; h: number; c: number; l: number; o: [number, number] }
export interface DeVista { zb: number; huertos: Huerto[]; /** paredes que son de casas; las demas son tapias */ casas: number; x0: number; y0: number; s: Tablas; a: Tablas }
export interface DeLosa { zb: number; x0: number; y0: number; s: Tablas }

export function nucleo() {
  const NZ = 126, NB = 1001, NA = 501, NT = 251, CORTO = 20, FALDON = .4, TAPIA = 3, SETO = 4, BIONDA = 15, ALAMBRE = 16, /** uso (haz_anillo.py, USOS) -> suelo de la fisica (haz_suelo.py, TIPO) */ PISA = [1, 2, 2, 2, 2, 2, 5, 5, 4, 3, 2, 2, 1, 0, 0, 3, 2], ACERA = 12;
  // ---------------------------------------------------------------- abrir: el reves de filas, filas16 y diferencias
  const zz = (e: number) => (e >> 1) ^ -(e & 1), s16 = (v: number) => v << 16 >> 16, u16 = (b: Uint8Array) => new Uint16Array(b.slice().buffer);
  /** Filas de `c` numeros u16; suma: cada una es la diferencia con la de antes. */
  const filas16 = (b: Uint8Array, c: number, suma = true): Uint16Array => { const t = b.length >> 1, n = t / c, o = new Uint16Array(t); for (let k = 0; k < c; k++) { let v = 0; for (let i = 0, p = k * n; i < n; i++, p++) { v = (suma ? v : 0) + zz(b[p] | b[t + p] << 8) & 65535; o[i * c + k] = v; } } return o; };
  /** Filas de `c` bytes. */
  const filas8 = (b: Uint8Array, c: number): Uint8Array => { const n = b.length / c, o = new Uint8Array(b.length); for (let k = 0; k < c; k++) { let v = 0; for (let i = 0, p = k * n, q = k; i < n; i++, p++, q += c) o[q] = v = v + b[p] & 255; } return o; };
  /** La malla de alturas, en metros. */
  const alturas = (b: Uint8Array, zb: number): Float32Array => { const t = NZ * NZ, q = new Uint16Array(t), z = new Float32Array(t); for (let j = 0, i = 0; j < NZ; j++) for (let k = 0; k < NZ; k++, i++) { const v = zz(b[i] | b[t + i] << 8) + (k ? q[i - 1] : 0) + (j ? q[i - NZ] : 0) - (k && j ? q[i - NZ - 1] : 0) & 65535; q[i] = v; z[i] = zb + v / 128; } return z; };
  /** Altura del suelo en un punto de la tesela, en metros desde su esquina. */
  const altura = (z: Float32Array, x: number, y: number): number => { const u = Math.max(0, x * .5), v = Math.max(0, y * .5), i = Math.min(u | 0, NZ - 2), j = Math.min(v | 0, NZ - 2), a = Math.min(1, u - i), b = Math.min(1, v - j), o = j * NZ + i, r = o + NZ; return (z[o] * (1 - a) + z[o + 1] * a) * (1 - b) + (z[r] * (1 - a) + z[r + 1] * a) * b; };

  // ---------------------------------------------------------------- el vertice corto (haz_anillo.py): sitio en 1/128 m, textura en 1/64 m
  interface Lista { n: number; b: Uint8Array; h: Uint16Array; i: Int16Array }
  const lista = (cabe: number): Lista => { const b = new ArrayBuffer(Math.max(4, cabe) * CORTO); return { n: 0, b: new Uint8Array(b), h: new Uint16Array(b), i: new Int16Array(b) }; };
  const pon = (V: Lista, x: number, y: number, z: number, m: number, sem: number, ox: number, oy: number, col: number, u: number, v: number, W: number, f: number, h: number, luz: number) => {
    if ((V.n + 1) * CORTO > V.b.length) { const q = lista(V.n * 2 + 64); q.b.set(V.b); V.b = q.b; V.h = q.h; V.i = q.i; } const k = V.n++, a = k * 10, e = k * 20;
    V.h[a] = x; V.h[a + 1] = y; V.h[a + 2] = z < 0 ? 0 : z; V.b[e + 6] = m; V.b[e + 7] = sem; V.b[e + 8] = ox; V.b[e + 9] = oy; V.h[a + 5] = col; V.i[a + 6] = u; V.i[a + 7] = v; V.b[e + 16] = W; V.b[e + 17] = f; V.b[e + 18] = h; V.b[e + 19] = luz; };
  const color = (r: number, g: number, b: number) => r >> 3 << 11 | g >> 2 << 5 | b >> 3, corta = (V: Lista) => V.b.slice(0, V.n * CORTO);

  /** La malla del suelo: i, j, altura y normal; detras, los cuatro faldones. */
  const malla = (z: Float32Array): Uint8Array => {
    const b = new ArrayBuffer((NZ * NZ + 4 * NZ) * 12), r8 = new Uint8Array(b), rf = new Float32Array(b), rn = new Int16Array(b), en = (i: number, j: number) => z[Math.min(NZ - 1, Math.max(0, j)) * NZ + Math.min(NZ - 1, Math.max(0, i))];
    const p = (o: number, i: number, j: number, baja: number) => { const gx = -(en(i + 1, j) - en(i - 1, j)) / 4, gy = -(en(i, j + 1) - en(i, j - 1)) / 4, s = Math.abs(gx) + Math.abs(gy) + 1; r8[o * 12] = i; r8[o * 12 + 1] = j; rf[o * 3 + 1] = z[j * NZ + i] - baja; rn[o * 6 + 4] = gx / s * 32767; rn[o * 6 + 5] = gy / s * 32767; };
    for (let j = 0, o = 0; j < NZ; j++) for (let i = 0; i < NZ; i++, o++) p(o, i, j, 0); for (let q = 0, t = NZ * NZ; q < NZ; q++) { p(t + q, q, 0, FALDON); p(t + NZ + q, NZ - 1, q, FALDON); p(t + 2 * NZ + q, q, NZ - 1, FALDON); p(t + 3 * NZ + q, 0, q, FALDON); } return r8;
  };

  /** Aceras (con su altura), bordillos con su cara y su piedra, y rayas pintadas. */
  const llano = (z: Float32Array, zb: number, a: Tablas): { v: Uint8Array; i: Uint32Array } => {
    const pm = a.p_m, P = filas16(a.p_xy, 2), Q = filas16(a.p_i, 3, false), np = pm.length, V = lista(np + a.b_xy.length * 2 + 4096), I: number[] = [], alto = (x: number, y: number) => (altura(z, x / 128 - 128, y / 128 - 128) - zb) * 128, H = 18;
    for (let i = 0, visto = 0; i < Q.length; i++) { if (Q[i]) I.push(visto - Q[i]); else I.push(visto++); }
    for (let i = 0; i < np; i++) { const x = P[2 * i], y = P[2 * i + 1], m = pm[i]; pon(V, x, y, alto(x, y) + H, 1, m === 11 ? 2 : m === 12 ? 3 : 0, 0, 0, color(150, 146, 138), x / 2 - 8192, y / 2 - 8192, 0, 0, 0, 255); }
    const B = filas16(a.b_xy, 2), bn = u16(a.b_n), C = color(176, 166, 149); for (let k = 0, o = 0; k < bn.length; o += bn[k++]) {      // la calzada queda a la derecha: la piedra, hacia la izquierda
      const base = V.n, n = bn[k]; let s = 0; for (let i = 0; i < n; i++) {
        const x = B[2 * (o + i)], y = B[2 * (o + i) + 1], p = Math.max(0, i - 1) + o, q = Math.min(n - 1, i + 1) + o, tx = B[2 * q] - B[2 * p], ty = B[2 * q + 1] - B[2 * p + 1], l = Math.hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l, e = Math.abs(nx) + Math.abs(ny), h = alto(x, y); if (i) s += Math.hypot(x - B[2 * (o + i) - 2], y - B[2 * (o + i) - 1]) / 2; if (s > 32000) s -= 32000;
        const ox = -nx / e * 127, oy = -ny / e * 127; pon(V, x, y, h - 6, 1, 1, ox, oy, C, s, 0, 0, 0, 0, 255); pon(V, x, y, h + H, 1, 1, ox, oy, C, s, 10, 0, 0, 0, 255); pon(V, x, y, h + H + .5, 1, 1, 0, 0, C, s, 0, 0, 0, 0, 255); pon(V, x + nx * 19, y + ny * 19, h + H + .5, 1, 1, 0, 0, C, s, 10, 0, 0, 0, 255);
        if (i) { const g = base + 4 * i, f = g - 4; I.push(f, g, g + 1, f, g + 1, f + 1, f + 2, g + 2, g + 3, f + 2, g + 3, f + 3); }
      }
    }
    const R = filas16(a.r_xy, 4), rq = filas16(a.r_q, 3), blanca = color(240, 239, 234); for (let k = 0; k < R.length / 4; k++) {      // rayas: a trozos de cuatro metros para que sigan el suelo; las discontinuas, trazo a trazo
      const x0 = R[4 * k], y0 = R[4 * k + 1], dx = R[4 * k + 2] - x0, dy = R[4 * k + 3] - y0, l = Math.hypot(dx, dy) / 128; if (l < .05) continue; const ux = dx / l, uy = dy / l, s0 = rq[3 * k] / 100, w = rq[3 * k + 1] / 200, pinta = (rq[3 * k + 2] & 255) / 4, salta = (rq[3 * k + 2] >> 8) / 4, T = pinta + salta;
      const raya = (de: number, a_: number) => { const n = Math.max(1, Math.ceil((a_ - de) / 4)); for (let i = 0; i <= n; i++) { const s = de + (a_ - de) * i / n; for (const e of [w, -w]) { const x = x0 + ux * s - uy * e, y = y0 + uy * s + ux * e; pon(V, x, y, alto(x, y) + .8, 4, 25, 0, 0, blanca, s * 64, 0, 0, 0, 0, 255); } if (i) { const q = V.n; I.push(q - 4, q - 3, q - 1, q - 4, q - 1, q - 2); } } };
      if (!salta) raya(0, l); else for (let b = Math.floor(s0 / T) * T - s0; b < l; b += T) if (b + pinta > .05) raya(Math.max(0, b), Math.min(l, b + pinta));
    }
    return { v: corta(V), i: new Uint32Array(I) };
  };

  /** Levanta las paredes: las clases, en haz_anillo.py (m_b). Cada cara son cuatro vertices. */
  const paredes = (P: Uint16Array, Z: Uint16Array, B: Uint8Array, casas: number): { v: Uint8Array; casas: number } => {
    const n = B.length / 7, V = lista(n * 9); let hasta = 0, qx = 0, qy = 0;
    const cara = (ax: number, ay: number, a0: number, a1: number, bx: number, by: number, b0: number, b1: number, ox: number, oy: number, m: number, sem: number, col: number, u0: number, u1: number, va: number, vA: number, vb: number, vB: number, W: number, f: number, h: number, luz: number) => {
      pon(V, ax, ay, a0, m, sem, ox, oy, col, u0, va, W, f, h, luz); pon(V, bx, by, b0, m, sem, ox, oy, col, u1, vb, W, f, h, luz); pon(V, bx, by, b1, m, sem, ox, oy, col, u1, vB, W, f, h, luz); pon(V, ax, ay, a1, m, sem, ox, oy, col, u0, vA, W, f, h, luz); };
    const tapa = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, gx: number, gy: number, m: number, sem: number, col: number, L: number, g: number) => { pon(V, x0, y0, z0, m, sem, 0, 0, col, 0, 0, 0, 0, 0, 255); pon(V, x1, y1, z1, m, sem, 0, 0, col, L, 0, 0, 0, 0, 255); pon(V, x1 - gx, y1 - gy, z1, m, sem, 0, 0, col, L, g, 0, 0, 0, 255); pon(V, x0 - gx, y0 - gy, z0, m, sem, 0, 0, col, 0, g, 0, 0, 0, 255); };
    for (let i = 0; i < n; i++) {
      if (i === casas) hasta = V.n / 4; const x0 = qx + P[i * 4] & 65535, y0 = qy + P[i * 4 + 1] & 65535, dx = s16(P[i * 4 + 2]), dy = s16(P[i * 4 + 3]), x1 = qx = x0 + dx, y1 = qy = y0 + dy, base = Z[i * 6 + 3], za = base + s16(Z[i * 6]), zb = za + s16(Z[i * 6 + 1]), z2 = Z[i * 6 + 2], col = Z[i * 6 + 4], ex = Z[i * 6 + 5];
      const e = i * 7, m = B[e], sem = B[e + 1], f = B[e + 3], h = B[e + 4], luz = B[e + 5], clase = B[e + 6], l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l, s = Math.abs(nx) + Math.abs(ny), ox = Math.round(nx / s * 127), oy = Math.round(ny / s * 127), W = B[e + 2] || Math.min(255, Math.round(l / 32)), L = l / 2;
      if (clase <= 1) { const z0 = base - s16(z2), u0 = clase ? 0 : ex / 2, v0 = (z0 - base) / 2; cara(x0, y0, z0, za, x1, y1, z0, zb, ox, oy, m, sem, col, u0, u0 + L, v0, (za - base) / 2, v0, (zb - base) / 2, W, f, h, luz);
        if (clase) { const gx = nx * 20.5, gy = ny * 20.5; tapa(x0, y0, za, x1, y1, za, gx, gy, TAPIA, sem, col, L, 10); cara(x1 - gx, y1 - gy, za - ex, za, x0 - gx, y0 - gy, za - ex, za, -ox, -oy, TAPIA, sem, col, 0, L, 0, ex / 2, 0, ex / 2, 0, 0, 0, 200); }
      } else if (clase === 3) cara(x0, y0, za - z2, za, x1, y1, zb - z2, zb, ox, oy, m, sem, col, 0, L, 0, z2 / 2, 0, z2 / 2, 0, 0, 0, luz);
      else { const g = m === SETO ? 28 : m >= BIONDA ? 3 : 11.5, gx = nx * g, gy = ny * g, v1 = (za - base) / 2, v0 = v1 - z2 / 2; cara(x0 + gx, y0 + gy, za - z2, za, x1 + gx, y1 + gy, zb - z2, zb, ox, oy, m, sem, col, 0, L, v0, v1, v0, v1, 0, 0, 0, 255); cara(x1 - gx, y1 - gy, zb - z2, zb, x0 - gx, y0 - gy, za - z2, za, -ox, -oy, m, sem, col, 0, L, v0, v1, v0, v1, 0, 0, 0, 225); if (m !== ALAMBRE) tapa(x0 + gx, y0 + gy, za, x1 + gx, y1 + gy, zb, 2 * gx, 2 * gy, m === SETO ? SETO : TAPIA, sem, col, L, g); }
    }
    return { v: corta(V), casas: casas >= n ? V.n / 4 : hasta };
  };
  /** Tejados y azoteas: cada cara es un plano y sus triangulos. La teja corre cuesta arriba. */
  const tejados = (C: Uint16Array, B: Uint8Array, P: Uint16Array, I: Uint8Array): Uint8Array => {
    const n = B.length / 4, nt = I.length / 3, V = lista(nt * 3); let v0 = 0, t = 0; for (let i = 0; i < n; i++) {
      const z = C[i * 4], a = s16(C[i * 4 + 1]) / 8192, b = s16(C[i * 4 + 2]) / 8192, col = C[i * 4 + 3], m = B[i * 4], sem = B[i * 4 + 1], w = Math.hypot(a, b), s = Math.abs(a) + Math.abs(b) + 1, ox = Math.round(-a / s * 127), oy = Math.round(-b / s * 127), dx = w > .004 ? a / w : 0, dy = w > .004 ? b / w : 1, cs = Math.hypot(1, w) / 2, X = P[v0 * 2], Y = P[v0 * 2 + 1];
      for (let e = 0; e < B[i * 4 + 3]; e++, t++) for (let c = 0; c < 3; c++) { const o = v0 + I[c * nt + t], x = P[o * 2] - X, y = P[o * 2 + 1] - Y; pon(V, X + x, Y + y, z + a * x + b * y, m, sem, ox, oy, col, (x * dy - y * dx) / 2, (x * dx + y * dy) * cs, 0, 0, 0, 255); } v0 += B[i * 4 + 2]; }
    return corta(V);
  };

  /** El borde de la calzada cada 25 cm: 128 en la raya, un punto por centimetro, menos hacia dentro. Y lo que levanta la acera en el lado mas cercano. */
  const bordes = (XY: Uint16Array, n: Uint16Array, H: Uint8Array): { borde: Uint8Array; alto: Uint8Array } => {
    const dist = new Float32Array(NB * NB).fill(99), alto = new Uint8Array(NB * NB), cruces: number[][] = Array.from({ length: NB }, () => []), R = 5.3; let o = 0;
    for (const c of n) { for (let k = 0; k < c; k++) {
      const a = o + k, b = o + (k + 1) % c, ax = XY[2 * a] / 32 - 512, ay = XY[2 * a + 1] / 32 - 512, dx = XY[2 * b] / 32 - 512 - ax, dy = XY[2 * b + 1] / 32 - 512 - ay, l = Math.hypot(dx, dy); if (!l) continue;
      if (dy) for (let j = Math.max(0, Math.ceil(Math.min(ay, ay + dy))), J = Math.min(NB - 1, Math.ceil(Math.max(ay, ay + dy)) - 1); j <= J; j++) cruces[j].push(ax + (j - ay) * dx / dy);
      const N = Math.max(1, Math.ceil(l / 14)), L = l / N, ux = dx / l, uy = dy / l; for (let t = 0; t < N; t++) { const px = ax + ux * L * t, py = ay + uy * L * t, qx = px + ux * L, qy = py + uy * L, i0 = Math.max(0, Math.ceil(Math.min(px, qx) - R)), i1 = Math.min(NB - 1, Math.floor(Math.max(px, qx) + R)), j0 = Math.max(0, Math.ceil(Math.min(py, qy) - R)), j1 = Math.min(NB - 1, Math.floor(Math.max(py, qy) + R));
        for (let j = j0; j <= j1; j++) for (let i = i0, e = j * NB + i0; i <= i1; i++, e++) { const vx = i - px, vy = j - py; let s = vx * ux + vy * uy; s = s < 0 ? 0 : s > L ? L : s; const gx = vx - s * ux, gy = vy - s * uy, d = gx * gx + gy * gy; if (d < dist[e]) { dist[e] = d; alto[e] = H[a]; } } }
    } o += c; }
    const borde = new Uint8Array(NB * NB); for (let j = 0, e = 0; j < NB; j++) { const f = cruces[j].sort((p, q) => p - q); let k = 0, dentro = false; for (let i = 0; i < NB; i++, e++) { while (k < f.length && f[k] <= i) { dentro = !dentro; k++; } const d = Math.sqrt(dist[e]) * 25, v = Math.round(128 + (dentro ? -d : d)); borde[e] = v < 1 ? 1 : v > 255 ? 255 : v; } } return { borde, alto };
  };
  /** Las copias a la mitad de una lamina de un byte, hasta 1 x 1. */
  const mitades = (b: Uint8Array, n: number): Uint8Array[] => { const r = [b]; while (n > 1) { const m = n >> 1, q = new Uint8Array(m * m); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const o = 2 * j * n + 2 * i; q[j * m + i] = b[o] + b[o + 1] + b[o + n] + b[o + n + 1] + 2 >> 2; } r.push(q); b = q; n = m; } return r; };

  /** Todo lo que se pinta de una tesela, listo para subir a la tarjeta. */
  const vista = (d: DeVista) => {
    const { a, s, zb } = d, z = alturas(s.z, zb), suelo = llano(z, zb, a), muros = paredes(filas16(a.m_p, 4, false), filas16(a.m_z, 6), filas8(a.m_b, 7), d.casas), techos = tejados(filas16(a.t_c, 4), filas8(a.t_b, 4), filas16(a.t_v, 2), a.t_i), modelos = a.sitios?.length ?? 0, tejas = modelos ? new Uint8Array(techos.length + modelos) : techos, borde = mitades(bordes(filas16(s.a_xy, 2), u16(s.a_n), s.a_h).borde, NB);
    if (modelos) { tejas.set(techos); tejas.set(a.sitios, techos.length); }      // los sitios modelados vienen ya como vertices
    const v = filas8(a.v, 8), nv = v.length / 8, P: number[] = []; for (let i = 0; i < nv; i++) { const o = i * 8, x = (v[o] | v[o + 1] << 8) / 256, y = (v[o + 2] | v[o + 3] << 8) / 256; P.push(d.x0 + x, d.y0 + y, altura(z, x, y) + .02, v[o + 4] / 10, v[o + 5] / 10, i * 2.399963 % 6.28, v[o + 6], v[o + 7] / 255); }
    for (const q of d.huertos) filasDeArboles(q, z, d.x0, d.y0, P); const usos = new Float32Array(1024); for (let i = 0; i < s.u_t.length; i += 4) usos.set([s.u_t[i], s.u_t[i + 1] * Math.PI / 256, s.u_t[i + 2] / 10, s.u_t[i + 3] / 255], i);
    return { malla: malla(z), llano: suelo.v, indices: suelo.i, caras: muros.v, casas: muros.casas, tejas, borde, uso: s.u, usos, plantas: new Float32Array(P) };
  };
  /** Un huerto: arboles en filas desde un punto donde hay uno de verdad. El azar sale del sitio, para que sea siempre el mismo. */
  const filasDeArboles = (q: Huerto, z: Float32Array, x0: number, y0: number, P: number[]) => {
    const n = q.p.length / 2, sn = Math.sin(q.r), cs = Math.cos(q.r); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (let i = 0; i < n; i++) { const x = q.p[2 * i] - q.o[0], y = q.p[2 * i + 1] - q.o[1], a = (x * sn + y * cs) / q.a, b = (x * cs - y * sn) / q.f; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    for (let j = Math.ceil(b0); j <= b1; j++) for (let i = Math.ceil(a0); i <= a1; i++) { const x = q.o[0] + i * q.a * sn + j * q.f * cs, y = q.o[1] + i * q.a * cs - j * q.f * sn; if (x < 0 || y < 0 || x >= 250 || y >= 250) continue; let dentro = false; for (let k = 0, m = n - 1; k < n; m = k++) { const ay = q.p[2 * k + 1], by = q.p[2 * m + 1]; if (ay > y !== by > y && x < (q.p[2 * m] - q.p[2 * k]) * (y - ay) / (by - ay) + q.p[2 * k]) dentro = !dentro; } if (!dentro) continue;
      const g = Math.abs(Math.sin(i * 127.1 + j * 311.7) * 43758.5453) % 1, e = g * 7.31 % 1, c = g * 13.77 % 1; if (g > q.l) continue; const u = x + (e - .5) * .5, w = y + (c - .5) * .5; P.push(x0 + u, y0 + w, altura(z, u, w) + .02, q.h * (.86 + .28 * e), q.c * (.86 + .28 * c), g * 6.28, q.e, c); }
  };

  const suave = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  /** Lo que pisa el coche: la losa de mundo/suelo, los muros y los objetos (haz_suelo.py). */
  const losa = (d: DeLosa) => {
    const { s, zb, x0, y0 } = d, z = alturas(s.z, zb), { borde, alto } = bordes(filas16(s.a_xy, 2), u16(s.a_n), s.a_h), uso = s.u, codigo = (e: number) => s.u_t[uso[e] * 4]; let l = new Float32Array(NA * NA), q = new Float32Array(NA * NA);
    for (let j = 0, e = 0; j < NA; j++) for (let i = 0; i < NA; i++, e++) l[e] = codigo((j + 1 >> 1) * NT + (i + 1 >> 1)) === ACERA ? 14 : 0;
    for (const paso of [1, NA, 1, NA]) { for (let j = 0; j < NA; j++) for (let i = 0; i < NA; i++) { const e = j * NA + i, c = paso === 1 ? i : j, a = Math.min(2, c), b = Math.min(2, NA - 1 - c); let t = 0; for (let k = -a; k <= b; k++) t += l[e + k * paso]; q[e] = t / (a + b + 1); } [l, q] = [q, l]; }      // alisado: dos pasadas de dos metros y medio
    const acera = new Uint8Array(NA * NA); for (let j = 0, e = 0; j < NA; j++) for (let i = 0; i < NA; i++, e++) { const k = 2 * j * NB + 2 * i, v = borde[k]; if (v <= 1) continue; if (v >= 255) { acera[e] = Math.round(l[e]); continue; } const b = (v - 128) / 100, h = alto[k], w = suave(.75, 1.25, b); acera[e] = Math.round((h ? h + (Math.max(14, h) - h) * suave(0, 1.15, Math.max(b, 0)) : 0) * (1 - w) + l[e] * w); }
    const tipo = new Uint8Array(NT * NT); for (let j = 0, e = 0; j < NT; j++) for (let i = 0; i < NT; i++, e++) tipo[e] = borde[4 * (j * NB + i)] < 128 ? 0 : PISA[codigo(e)] ?? 2;
    // los muros, encadenados: que hay en cada punta, como haz_suelo.puntas (1 suelta, 2 pico con el siguiente, 0 nada)
    const W = filas16(s.w_xy, 2), wn = u16(s.w_n), K = filas8(s.w_k, 2), N = W.length / 2 - wn.length, muros = new Float32Array(N * 5), clase = new Uint8Array(N), de = new Uint8Array(N), a = new Uint8Array(N), sigue = new Int32Array(N); let m = 0, o = 0;
    for (const n of wn) { const M = m, cerrada = n > 2 && W[2 * o] === W[2 * (o + n - 1)] && W[2 * o + 1] === W[2 * (o + n - 1) + 1]; for (let i = 0; i < n - 1; i++, m++) { const p = 2 * (o + i), ax = W[p] / 128 - 128, ay = W[p + 1] / 128 - 128, bx = W[p + 2] / 128 - 128, by = W[p + 3] / 128 - 128, otro = i < n - 2 ? p + 2 : cerrada ? 2 * o : -1; muros.set([x0 + ax, y0 + ay, x0 + bx, y0 + by, altura(z, (ax + bx) / 2, (ay + by) / 2) + .14 + K[p + 1] / 10], m * 5); clase[m] = K[p]; de[m] = i || cerrada ? 0 : 1; sigue[m] = otro < 0 ? -1 : i < n - 2 ? m + 1 : M;
      if (otro < 0) a[m] = 1; else { const ux = bx - ax, uy = by - ay, vx = (W[otro + 2] - W[otro]) / 128, vy = (W[otro + 3] - W[otro + 1]) / 128; a[m] = (ux * vy - uy * vx) / ((Math.hypot(ux, uy) || 1) * (Math.hypot(vx, vy) || 1)) > .003 ? 2 : 0; } } o += n; }
    const O = filas16(s.o_xy, 2), k3 = filas8(s.o_k, 3), no = k3.length / 3, objetos = new Float32Array(no * 5); for (let i = 0; i < no; i++) { const x = O[2 * i] / 128 - 128, y = O[2 * i + 1] / 128 - 128; objetos.set([x0 + x, y0 + y, k3[3 * i] / 100, altura(z, x, y) + k3[3 * i + 1] / 10, k3[3 * i + 2]], i * 5); }
    return { z, borde, acera, tipo, muros, clase, de, a, sigue, objetos, puentes: s.puentes?.length ? new Float32Array(s.puentes.slice().buffer) : undefined };
  };
  return { vista, losa };
}

type Nucleo = ReturnType<typeof nucleo>;
let aqui: Nucleo | null = null, hilo: Worker | null = null, vez = 0; const piden = new Map<number, { ok: (r: any) => void; mal: (e: Error) => void }>();
/** Una de las dos cuentas, en un hilo aparte: a 60 imagenes por segundo no caben entre dos. Sin navegador, aqui mismo. */
export function aparte<K extends keyof Nucleo>(que: K, d: Parameters<Nucleo[K]>[0]): Promise<ReturnType<Nucleo[K]>> {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return Promise.resolve(((aqui ??= nucleo())[que] as (d: unknown) => any)(d));
  if (!hilo) {
    hilo = new Worker(URL.createObjectURL(new Blob([`const N=(${nucleo.toString()})();onmessage=e=>{const{n,que,d}=e.data;try{const r=N[que](d),t=new Set(),mira=o=>{if(ArrayBuffer.isView(o))t.add(o.buffer);else if(o&&typeof o==='object')Object.values(o).forEach(mira)};mira(r);postMessage({n,r},[...t])}catch(x){postMessage({n,mal:String(x&&x.stack||x)})}}`], { type: 'text/javascript' })));
    hilo.onmessage = e => { const q = piden.get(e.data.n); piden.delete(e.data.n); if (e.data.mal) q?.mal(new Error(e.data.mal)); else q?.ok(e.data.r); }; hilo.onerror = e => { for (const q of piden.values()) q.mal(new Error('hilo del anillo: ' + e.message)); piden.clear(); };
  }
  return new Promise((ok, mal) => { const n = ++vez; piden.set(n, { ok, mal }); hilo!.postMessage({ n, que, d }); });
}
