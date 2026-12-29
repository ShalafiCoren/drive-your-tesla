// Una tela con muelles colgada de un palo: una bandera. Solo números, sin three.js, para copiarla tal cual. No sabe nada del avatar: se le dice dónde está el palo.
//
//   const tela = new Tela({ ancho: .80, alto: .60 });          // metros. El lado de `alto` va atado al palo; el de `ancho` vuela
//   tela.pon(palo);                                            // la cuelga del palo de golpe: al empezar, o si el avatar ha saltado de sitio
//   tela.avanza(dt, palo, viento, bultos);                     // en cada fotograma. palo = { p: [x, y, z], q: [x, y, z, w] }; viento en m/s: [x, y, z]
//
// palo y bultos, en los ejes en los que se dibuje la tela; la gravedad tira hacia -Y. Si el avatar va dentro de un grupo que se mueve o gira por la ciudad, se pasan a los
// ejes del mundo y la tela se dibuja suelta en la escena: así la arrastra también el paso del avatar.
// bultos: lo que la tela no atraviesa, cada uno [x, y, z, x, y, z, radio]: una salchicha de un punto a otro. M.en(t).bultos, de mueve.mjs, trae la cabeza con el pelo, el
// tronco, la falda y el brazo que agarra.
//
// tira, cizalla, dobla: lo que cede la tela, en metros por newton: a lo largo del hilo casi nada, en diagonal bastante y al doblarse mucho, como un poliéster de bandera.
//
// Con three.js:
//   const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(tela.puntos, 3), nor = new THREE.BufferAttribute(tela.normales, 3);
//   g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('uv', new THREE.BufferAttribute(tela.uv, 2)); g.setIndex(new THREE.BufferAttribute(tela.caras, 1));
//   const malla = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: cuadros, side: THREE.DoubleSide, roughness: .85 })); malla.frustumCulled = false; malla.castShadow = true;
//   … en cada fotograma: tela.avanza(dt, palo, viento, bultos); pos.needsUpdate = nor.needsUpdate = true;
//   cuadros: un DataTexture o un lienzo de 8 × 6 cuadros (10 cm cada uno), con magFilter = THREE.NearestFilter.
//
// Cómo está hecha: una rejilla de puntos con masa, unidos por muelles a lo largo, en diagonal y de dos en dos (los que la doblan). Cada fotograma se parte en pasos de 1/480 de
// segundo y en cada paso cada muelle se resuelve una vez: así es firme sin estallar, vaya el juego a 30 o a 144. El aire empuja cada triángulo según le dé de cara.

const PASO = 1 / 480, ROCE = .35, GRUESO = .006;

export class Tela {
  constructor({ ancho = .80, alto = .60, nx = 24, ny = 18, desde = .22, gramos = 95, tira = 1e-5, cizalla = 4e-2, dobla = 1.2, aire = 1.15, rachas = .30, freno = .35, suelo = -Infinity } = {}) {
    Object.assign(this, { ancho, alto, nx, ny, desde, aire, rachas, freno, suelo });  // desde: a cuántos metros del puño empieza, palo arriba
    const n = this.n = (nx + 1) * (ny + 1);
    this.puntos = new Float32Array(3 * n); this.normales = new Float32Array(3 * n); this.uv = new Float32Array(2 * n);
    this.x = new Float64Array(3 * n); this.a = new Float64Array(3 * n); this.v = new Float64Array(3 * n); this.f = new Float64Array(3 * n);
    const i = (c, r) => r * (nx + 1) + c, ca = [], m = [];
    for (let r = 0; r <= ny; r++) for (let c = 0; c <= nx; c++) { this.uv[2 * i(c, r)] = c / nx; this.uv[2 * i(c, r) + 1] = r / ny; }
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
      const [p, q, s, t] = [i(c, r), i(c + 1, r), i(c + 1, r + 1), i(c, r + 1)];
      ca.push(...((r + c) % 2 ? [p, q, s, p, s, t] : [p, q, t, q, s, t]));
    }
    this.caras = n > 65535 ? new Uint32Array(ca) : new Uint16Array(ca);
    const dx = ancho / nx, dy = alto / ny, une = (p, q, l, b) => m.push([p, q, l, b]), fino = (d) => dobla * (d / .05) ** 2;     // con más puntos, cada muelle que dobla es más corto y más firme
    for (let r = 0; r <= ny; r++) for (let c = 0; c <= nx; c++) {
      if (c < nx) une(i(c, r), i(c + 1, r), dx, tira);
      if (r < ny) une(i(c, r), i(c, r + 1), dy, tira);
      if (c < nx && r < ny) { une(i(c, r), i(c + 1, r + 1), Math.hypot(dx, dy), cizalla); une(i(c + 1, r), i(c, r + 1), Math.hypot(dx, dy), cizalla); }
      if (c < nx - 1) une(i(c, r), i(c + 2, r), 2 * dx, fino(dx));
      if (r < ny - 1) une(i(c, r), i(c, r + 2), 2 * dy, fino(dy));
    }
    this.muelles = new Int32Array(m.flatMap((x) => [x[0], x[1]])); this.largo = Float64Array.from(m, (x) => x[2]); this.blando = Float64Array.from(m, (x) => x[3] / (PASO * PASO));
    this.masa = (gramos / 1000) * ancho * alto / n;                                    // kilos por punto; 95 gramos por metro cuadrado es una tela de bandera
    this.w = new Float64Array(n).fill(1 / this.masa);
    for (let r = 0; r <= ny; r++) this.w[i(0, r)] = 0;                                 // el borde atado al palo no lo mueve nadie más que el palo
    this.sobra = 0; this.antes = null; this.t = 0;
  }

  #enPalo(p, s) {                                              // el punto del palo a s metros del puño
    const [x, y, z, w] = p.q;
    return [p.p[0] + 2 * (x * y - w * z) * s, p.p[1] + (1 - 2 * (x * x + z * z)) * s, p.p[2] + 2 * (y * z + w * x) * s];
  }

  pon(palo, hacia = [0, 0, -1], bultos = []) {                 // cuelga del palo: hacia abajo si está tumbado, hacia un lado si está de pie
    const { nx, ny, ancho, alto, desde, x } = this, a = this.#enPalo(palo, 0), b = this.#enPalo(palo, 1), u = b.map((v, e) => v - a[e]), k0 = Math.sqrt(Math.max(0, 1 - u[1] * u[1]));
    const d = [hacia[0] * .4, hacia[1] * .4 - k0, hacia[2] * .4], pu = d[0] * u[0] + d[1] * u[1] + d[2] * u[2], s = d.map((v, e) => v - pu * u[e]), l = Math.hypot(...s) || 1;
    for (let r = 0, k = 0; r <= ny; r++) {
      const o = this.#enPalo(palo, desde + alto * r / ny);
      for (let c = 0; c <= nx; c++, k += 3) for (let e = 0; e < 3; e++) x[k + e] = o[e] + s[e] / l * ancho * c / nx;
    }
    this.a.set(x); this.v.fill(0); this.antes = { p: [...palo.p], q: [...palo.q], b: bultos }; this.sobra = 0;
    this.#cierra();
    return this;
  }

  lleva(palo, bultos = []) {                                   // el palo ha saltado de sitio: la tela va con él, con la forma que tenía. No cuesta nada, y sigue cayendo sola
    const va = this.antes;
    if (!va) return this.pon(palo, undefined, bultos);
    const [a, b, c, d] = palo.q, [e, f, g, h] = [-va.q[0], -va.q[1], -va.q[2], va.q[3]], { x, n } = this;      // el giro que lleva el palo de antes al de ahora
    const X = d * e + a * h + b * g - c * f, Y = d * f - a * g + b * h + c * e, Z = d * g + a * f - b * e + c * h, W = d * h - a * e - b * f - c * g;
    for (let i = 0; i < 3 * n; i += 3) {
      const u = x[i] - va.p[0], v = x[i + 1] - va.p[1], w = x[i + 2] - va.p[2], tx = 2 * (Y * w - Z * v), ty = 2 * (Z * u - X * w), tz = 2 * (X * v - Y * u);
      x[i] = palo.p[0] + u + W * tx + Y * tz - Z * ty; x[i + 1] = palo.p[1] + v + W * ty + Z * tx - X * tz; x[i + 2] = palo.p[2] + w + W * tz + X * ty - Y * tx;
    }
    this.a.set(x); this.v.fill(0); this.antes = { p: [...palo.p], q: [...palo.q], b: bultos }; this.sobra = 0;
    this.#cierra();
    return this;
  }

  avanza(dt, palo, viento = [0, 0, 0], bultos = []) {
    if (!this.antes) this.pon(palo, undefined, bultos);
    const va = this.antes, lejos = Math.hypot(palo.p[0] - va.p[0], palo.p[1] - va.p[1], palo.p[2] - va.p[2]);
    if (lejos > 1.5) return this.pon(palo, undefined, bultos); // ha saltado de sitio: se vuelve a colgar
    this.sobra = Math.min(this.sobra + dt, .1);                // si el juego se para un momento, no se intenta recuperar entero
    const n = Math.floor(this.sobra / PASO), s = va.q[0] * palo.q[0] + va.q[1] * palo.q[1] + va.q[2] * palo.q[2] + va.q[3] * palo.q[3] < 0 ? -1 : 1;
    if (!n) return this;
    this.sobra -= n * PASO;
    const vb = va.b.length === bultos.length ? va.b : bultos;
    for (let k = 1; k <= n; k++) {                             // el palo y el cuerpo también se mueven dentro del fotograma
      const u = k / n, p = va.p.map((x, i) => x + (palo.p[i] - x) * u), q = va.q.map((x, i) => x + (s * palo.q[i] - x) * u), l = Math.hypot(...q);
      this.#paso({ p, q: q.map((x) => x / l) }, viento, bultos.map((b, j) => b.map((x, i) => vb[j][i] + (x - vb[j][i]) * u)));
    }
    this.antes = { p: [...palo.p], q: [...palo.q], b: bultos };
    this.#cierra();
    return this;
  }

  #paso(palo, viento, bultos) {
    const { nx, ny, n, x, a, v, f, w, caras, muelles, largo, blando, masa, alto, desde } = this, h = PASO;
    this.t += h;
    // el aire: cada triángulo, según cuánto le dé de cara. No es liso: lleva rachas pequeñas, más fuertes cuanto más deprisa va la tela, que son las que la arrugan
    f.fill(0);
    const [ux, uy, uz] = viento, T = this.t;
    for (let t = 0; t < caras.length; t += 3) {
      const i = 3 * caras[t], j = 3 * caras[t + 1], k = 3 * caras[t + 2];
      const ax = x[j] - x[i], ay = x[j + 1] - x[i + 1], az = x[j + 2] - x[i + 2], bx = x[k] - x[i], by = x[k + 1] - x[i + 1], bz = x[k + 2] - x[i + 2];
      let cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
      const d = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1e-12;
      cx /= d; cy /= d; cz /= d;
      let rx = ux - (v[i] + v[j] + v[k]) / 3, ry = uy - (v[i + 1] + v[j + 1] + v[k + 1]) / 3, rz = uz - (v[i + 2] + v[j + 2] + v[k + 2]) / 3;
      const px = x[i], py = x[i + 1], pz = x[i + 2];
      const ra = this.rachas * Math.sqrt(rx * rx + ry * ry + rz * rz) * (Math.sin(11 * px + 7 * py - 13 * T) * Math.sin(9 * pz - 8 * T + 1.3) + .5 * Math.sin(16 * (px + pz) + 5 * py - 21 * T));
      rx += ra * cx; ry += ra * cy; rz += ra * cz;
      const cara = rx * cx + ry * cy + rz * cz, e = .5 * 1.2 * this.aire * (d / 2) * Math.sqrt(rx * rx + ry * ry + rz * rz) * cara / 3;
      for (const q of [i, j, k]) { f[q] += e * cx; f[q + 1] += e * cy; f[q + 2] += e * cz; }
    }
    const fr = Math.exp(-this.freno * h);
    for (let i = 0; i < n; i++) if (w[i]) for (let e = 0; e < 3; e++) {
      const q = 3 * i + e;
      v[q] = v[q] * fr + h * (f[q] / masa - (e === 1 ? 9.81 : 0));
      a[q] = x[q]; x[q] += h * v[q];
    }
    for (let r = 0; r <= ny; r++) { const o = this.#enPalo(palo, desde + alto * r / ny), q = 3 * r * (nx + 1); for (let e = 0; e < 3; e++) { a[q + e] = x[q + e]; x[q + e] = o[e]; } }
    for (let v = 0; v < 2; v++) for (let m = 0; m < largo.length; m++) {                // los muelles
      const i = muelles[2 * m], j = muelles[2 * m + 1], wi = w[i], wj = w[j];
      if (wi + wj === 0) continue;
      const p = 3 * i, q = 3 * j, dx = x[q] - x[p], dy = x[q + 1] - x[p + 1], dz = x[q + 2] - x[p + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      const g = (l - largo[m]) / ((wi + wj + blando[m]) * l);
      x[p] += wi * g * dx; x[p + 1] += wi * g * dy; x[p + 2] += wi * g * dz;
      x[q] -= wj * g * dx; x[q + 1] -= wj * g * dy; x[q + 2] -= wj * g * dz;
    }
    // ningún punto se aleja del palo más de lo que da la tela: ni del que tiene enfrente ni de la esquina de arriba. Así no da de sí por muchos puntos que tenga
    const dx = this.ancho / nx, dy = alto / ny, e0 = 3 * ny * (nx + 1);
    for (let r = 0; r <= ny; r++) for (let c = 1; c <= nx; c++) for (const [o, t] of [[3 * r * (nx + 1), c * dx], [e0, Math.hypot(c * dx, (ny - r) * dy)]]) {
      const q = 3 * (r * (nx + 1) + c), ux = x[q] - x[o], uy = x[q + 1] - x[o + 1], uz = x[q + 2] - x[o + 2], l = Math.sqrt(ux * ux + uy * uy + uz * uz), z = t * 1.004 / l;
      if (z < 1) { x[q] = x[o] + ux * z; x[q + 1] = x[o + 1] + uy * z; x[q + 2] = x[o + 2] + uz * z; }
    }
    for (const b of bultos) this.#fuera(b, 0);                 // lo que no atraviesa: el cuerpo y el propio palo
    this.#fuera([...this.#enPalo(palo, desde - .30), ...this.#enPalo(palo, desde + alto + .02), .010], 1);
    for (let i = 0; i < n; i++) {
      const q = 3 * i;
      if (x[q + 1] < this.suelo) { x[q + 1] = this.suelo; a[q] += (x[q] - a[q]) * .5; a[q + 2] += (x[q + 2] - a[q + 2]) * .5; }
      v[q] = (x[q] - a[q]) / h; v[q + 1] = (x[q + 1] - a[q + 1]) / h; v[q + 2] = (x[q + 2] - a[q + 2]) / h;
      const vv = Math.hypot(v[q], v[q + 1], v[q + 2]) / 20;      // una bandera no va a más de 20 metros por segundo
      if (vv > 1) { v[q] /= vv; v[q + 1] /= vv; v[q + 2] /= vv; }
    }
  }

  #fuera([ax, ay, az, bx, by, bz, r0], desdeCol) {             // saca los puntos que han entrado en un bulto, y ahí rozan
    const { x, a, w, n, nx } = this, r = r0 + GRUESO, ex = bx - ax, ey = by - ay, ez = bz - az, ll = ex * ex + ey * ey + ez * ez || 1e-9;
    for (let i = 0; i < n; i++) {
      if (!w[i] || i % (nx + 1) < desdeCol) continue;
      const q = 3 * i, px = x[q] - ax, py = x[q + 1] - ay, pz = x[q + 2] - az, t = Math.min(1, Math.max(0, (px * ex + py * ey + pz * ez) / ll));
      const dx = px - ex * t, dy = py - ey * t, dz = pz - ez * t, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2) || 1e-9, ux = dx / d, uy = dy / d, uz = dz / d, s = r - d;
      x[q] += ux * s; x[q + 1] += uy * s; x[q + 2] += uz * s;
      const mx = x[q] - a[q], my = x[q + 1] - a[q + 1], mz = x[q + 2] - a[q + 2], mn = mx * ux + my * uy + mz * uz, de = Math.max(0, mn - PASO * .5);      // sale, pero no disparado
      a[q] += (mx - mn * ux) * ROCE + de * ux; a[q + 1] += (my - mn * uy) * ROCE + de * uy; a[q + 2] += (mz - mn * uz) * ROCE + de * uz;
    }
  }

  #cierra() {                                                  // lo que se dibuja: los puntos y hacia dónde mira cada uno
    const { x, puntos, normales: N, caras } = this;
    puntos.set(x); N.fill(0);
    for (let t = 0; t < caras.length; t += 3) {
      const [i, j, k] = [3 * caras[t], 3 * caras[t + 1], 3 * caras[t + 2]];
      const ax = x[j] - x[i], ay = x[j + 1] - x[i + 1], az = x[j + 2] - x[i + 2], bx = x[k] - x[i], by = x[k + 1] - x[i + 1], bz = x[k + 2] - x[i + 2];
      const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
      for (const q of [i, j, k]) { N[q] += cx; N[q + 1] += cy; N[q + 2] += cz; }
    }
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  }
}
