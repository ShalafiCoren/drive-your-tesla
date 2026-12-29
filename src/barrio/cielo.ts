/** Cielo despejado, calculado: aire (Rayleigh), calima (Mie) y ozono, con la luz que rebota varias veces dentro del aire (metodo de Hillaire, 2020). Solo cuentas: no toca la tarjeta, y se prueba con Node.
 *  Un cielo entero tarda unas centesimas, asi que la altura del sol se puede cambiar en marcha. El rumbo no cuesta nada: el mapa va contado desde el sol. */
export type RGB = [number, number, number];

/** Tamano del mapa: rumbo desde el sol (0 a 180 grados) por altura (el cenit arriba, el horizonte abajo; mas filas cerca del horizonte). */
export const CIELO_W = 128, CIELO_H = 96;
const R0 = 6360e3, RT = 6460e3, OJO = 12, H = Math.sqrt(RT * RT - R0 * R0), PI = Math.PI, RAD = PI / 180;
/** dispersion del aire a ras de mar por metro, lo que absorbe el ozono, y la calima por metro para `calima` = 1: visibilidad de unos 32 km, la de un dia bueno en la costa */
const RAY = [5.802e-6, 13.558e-6, 33.1e-6], OZO = [.65e-6, 1.881e-6, .085e-6], MIE = [.9e-4, 1e-4, 1.12e-4], HR = 8000, HM = 1200, ALBEDO = .94, G = .77;
/** Lo que devuelve el suelo (tierra, casas y mar) a la luz que vuelve a subir. */ const SUELO = .22;
/** Fuerza del sol antes de entrar en el aire: con el sol a 58 grados deja 3,2 en una superficie que lo mira de frente. */ const FUERA = 4.25;

const TW = 128, TH = 32, T = new Float32Array(TW * TH * 3);
/** Lo que deja pasar el aire desde la altura r hasta fuera, segun el coseno con la vertical. No depende del sol: se hace una vez por calima. */
let hecha = -1;
function transmite(calima: number) {
  if (hecha === calima) return; hecha = calima;
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const rho = H * j / (TH - 1), r = Math.sqrt(rho * rho + R0 * R0), d0 = RT - r, d = d0 + (rho + H - d0) * i / (TW - 1), mu = d === 0 ? 1 : Math.min(1, Math.max(-1, (H * H - rho * rho - d * d) / (2 * r * d))), N = 48; let a = 0, b = 0, c = 0;
    for (let k = 0; k < N; k++) { const t0 = d * (k / N) ** 2, t1 = d * ((k + 1) / N) ** 2, t = (t0 + t1) / 2, h = Math.sqrt(r * r + t * t + 2 * r * mu * t) - R0, w = t1 - t0; a += Math.exp(-h / HR) * w; b += Math.exp(-h / HM) * w; c += Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * w; }
    for (let q = 0; q < 3; q++) T[(j * TW + i) * 3 + q] = Math.exp(-(RAY[q] * a + MIE[q] * calima * b + OZO[q] * c));
  }
}
const o: RGB = [0, 0, 0];
/** Lee la tabla. Por debajo del horizonte, nada, con el borde suave que da el disco del sol. */
function pasa(r: number, mu: number): RGB {
  const seno = R0 / r, hor = -Math.sqrt(Math.max(0, 1 - seno * seno)), ve = Math.min(1, Math.max(0, (mu - hor) / .0093 + .5)); if (ve <= 0) { o[0] = o[1] = o[2] = 0; return o; } const m = Math.max(mu, hor + 1e-5), rho = Math.sqrt(Math.max(0, r * r - R0 * R0)), d = Math.max(0, -r * m + Math.sqrt(Math.max(0, r * r * (m * m - 1) + RT * RT))), d0 = RT - r;
  const x = Math.min(TW - 1.001, Math.max(0, (d - d0) / (rho + H - d0) * (TW - 1))), y = Math.min(TH - 1.001, rho / H * (TH - 1)), i = x | 0, j = y | 0, fx = x - i, fy = y - j, a = (j * TW + i) * 3, b = a + TW * 3;
  for (let q = 0; q < 3; q++) o[q] = ve * ((T[a + q] * (1 - fx) + T[a + 3 + q] * fx) * (1 - fy) + (T[b + q] * (1 - fx) + T[b + 3 + q] * fx) * fy); return o;
}
const rayleigh = (c: number) => 3 / (16 * PI) * (1 + c * c), mie = (c: number) => 3 / (8 * PI) * (1 - G * G) * (1 + c * c) / ((2 + G * G) * (1 + G * G - 2 * G * c) ** 1.5);

/** Luz que ha rebotado dos veces o mas en un punto del aire, por altura del sol y altura sobre el mar. */
const MW = 24, MH = 12, M = new Float32Array(MW * MH * 3); let rebotes = -1;
function rebota(calima: number) {
  if (rebotes === calima) return; rebotes = calima; const N = 14, A = 8, B = 6;
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    const h0 = 5 + (RT - R0 - 10) * (j / (MH - 1)) ** 2, r0 = R0 + h0, ms = -.3 + 1.3 * i / (MW - 1), ss = Math.sqrt(Math.max(0, 1 - ms * ms)), L = [0, 0, 0], F = [0, 0, 0];
    for (let b = 0; b < B; b++) for (let a = 0; a < A; a++) {
      const mv = 1 - 2 * (b + .5) / B, sv = Math.sqrt(1 - mv * mv), nu = mv * ms + sv * ss * Math.cos(PI * (a + .5) / A), q0 = r0 * r0 * (mv * mv - 1) + R0 * R0, suelo = mv < 0 && q0 > 0, d = suelo ? -r0 * mv - Math.sqrt(q0) : -r0 * mv + Math.sqrt(r0 * r0 * (mv * mv - 1) + RT * RT); let t0 = 0; const V = [1, 1, 1];
      for (let k = 0; k < N; k++) {
        const t1 = d * ((k + 1) / N) ** 1.6, t = (t0 + t1) / 2, w = t1 - t0, r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * mv * t), h = r - R0, dr = Math.exp(-h / HR), dm = Math.exp(-h / HM) * calima, dz = Math.max(0, 1 - Math.abs(h - 25e3) / 15e3), S = pasa(r, (r0 * ms + t * nu) / r); t0 = t1;
        for (let q = 0; q < 3; q++) { const s = RAY[q] * dr + MIE[q] * ALBEDO * dm, e = RAY[q] * dr + MIE[q] * dm + OZO[q] * dz, tr = Math.exp(-e * w), g = V[q] * s * (1 - tr) / Math.max(e, 1e-12); L[q] += g * S[q] / (4 * PI); F[q] += g; V[q] *= tr; }
      }
      if (suelo) { const mg = (r0 * ms + d * nu) / R0, S = pasa(R0 + 1, mg); for (let q = 0; q < 3; q++) L[q] += V[q] * S[q] * Math.max(0, mg) * SUELO / PI; }
    }
    for (let q = 0; q < 3; q++) M[(j * MW + i) * 3 + q] = L[q] / (A * B) / (1 - F[q] / (A * B));
  }
}
const p: RGB = [0, 0, 0];
function varios(h: number, ms: number): RGB { const x = Math.min(MW - 1.001, Math.max(0, (ms + .3) / 1.3 * (MW - 1))), y = Math.min(MH - 1.001, Math.sqrt(Math.max(0, (h - 5) / (RT - R0 - 10))) * (MH - 1)), i = x | 0, j = y | 0, fx = x - i, fy = y - j, a = (j * MW + i) * 3, b = a + MW * 3; for (let q = 0; q < 3; q++) p[q] = (M[a + q] * (1 - fx) + M[a + 3 + q] * fx) * (1 - fy) + (M[b + q] * (1 - fx) + M[b + 3 + q] * fx) * fy; return p; }

export interface Cielo {
  /** radiancia, rgba, fila 0 = cenit; columna 0 = hacia el sol */ mapa: Float32Array;
  /** irradiancia del sol en una superficie que lo mira de frente, ya con el aire de por medio */ sol: RGB;
  /** grados sobre el horizonte */ altura: number;
}
/** Altura (radianes) del centro de la fila y. La ultima es el horizonte justo. */
export const alturaDe = (y: number) => PI / 2 * (1 - y / (CIELO_H - 1)) ** 2;

/** El cielo con el sol a `altura` grados. calima: 1 = dia bueno en la costa, .4 = aire muy limpio, 3 = calima de verdad. */
export function cielo(altura: number, calima = 1): Cielo {
  transmite(calima); rebota(calima); const N = 28, r0 = R0 + OJO, ms = Math.sin(altura * RAD), ss = Math.cos(altura * RAD), mapa = new Float32Array(CIELO_W * CIELO_H * 4);
  for (let y = 0; y < CIELO_H; y++) {
    const el = alturaDe(y), mv = Math.sin(el), sv = Math.cos(el), d = -r0 * mv + Math.sqrt(r0 * r0 * (mv * mv - 1) + RT * RT), n = y === 0 ? 1 : CIELO_W;
    for (let x = 0; x < n; x++) {
      const nu = mv * ms + sv * ss * Math.cos(PI * x / (CIELO_W - 1)), fr = rayleigh(nu), fm = mie(nu); let t0 = 0, V0 = 1, V1 = 1, V2 = 1, L0 = 0, L1 = 0, L2 = 0;
      for (let k = 0; k < N; k++) {
        const t1 = d * ((k + 1) / N) ** 2, t = (t0 + t1) / 2, w = t1 - t0, r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * mv * t), h = r - R0, dr = Math.exp(-h / HR), dm = Math.exp(-h / HM) * calima, dz = Math.max(0, 1 - Math.abs(h - 25e3) / 15e3), m = (r0 * ms + t * nu) / r, S = pasa(r, m), Q = varios(h, m); t0 = t1;
        let a = RAY[0] * dr, b = MIE[0] * dm, e = a + b + OZO[0] * dz, tr = Math.exp(-e * w); L0 += V0 * (S[0] * (a * fr + b * ALBEDO * fm) + Q[0] * (a + b * ALBEDO)) * (1 - tr) / e; V0 *= tr;
        a = RAY[1] * dr; b = MIE[1] * dm; e = a + b + OZO[1] * dz; tr = Math.exp(-e * w); L1 += V1 * (S[1] * (a * fr + b * ALBEDO * fm) + Q[1] * (a + b * ALBEDO)) * (1 - tr) / e; V1 *= tr;
        a = RAY[2] * dr; b = MIE[2] * dm; e = a + b + OZO[2] * dz; tr = Math.exp(-e * w); L2 += V2 * (S[2] * (a * fr + b * ALBEDO * fm) + Q[2] * (a + b * ALBEDO)) * (1 - tr) / e; V2 *= tr;
      }
      const i = (y * CIELO_W + x) * 4; mapa[i] = L0 * FUERA; mapa[i + 1] = L1 * FUERA; mapa[i + 2] = L2 * FUERA; mapa[i + 3] = 1;
    }
    for (let x = n; x < CIELO_W; x++) for (let q = 0; q < 4; q++) mapa[(y * CIELO_W + x) * 4 + q] = mapa[y * CIELO_W * 4 + q];
  }
  const s = pasa(r0, ms); return { mapa, sol: [s[0] * FUERA, s[1] * FUERA, s[2] * FUERA], altura };
}

/** Color del cielo en una direccion: altura y rumbo desde el sol, en radianes. */
export function mira(c: Cielo, el: number, az: number, a: RGB = [0, 0, 0]): RGB {
  const y = Math.min(CIELO_H - 1.001, (1 - Math.sqrt(Math.max(0, el) / (PI / 2))) * (CIELO_H - 1)), v = Math.acos(Math.cos(az)) / PI * (CIELO_W - 1), x = Math.min(CIELO_W - 1.001, v), i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = (j * CIELO_W + i) * 4, l = k + CIELO_W * 4, m = c.mapa;
  for (let q = 0; q < 3; q++) a[q] = (m[k + q] * (1 - fx) + m[k + 4 + q] * fx) * (1 - fy) + (m[l + q] * (1 - fx) + m[l + 4 + q] * fx) * fy; return a;
}

export const luma = (c: ArrayLike<number>) => c[0] * .2126 + c[1] * .7152 + c[2] * .0722;

/** Lo que hay alrededor de la calle, para la luz que rebota: lo que devuelven suelo y paredes, que parte del suelo esta al sol, y hasta que altura (radianes) tapan el cielo las casas en campo abierto. */
export interface Entorno { suelo: RGB; pared: RGB; alSol: number }
export const COSTA: Entorno = { suelo: [.25, .225, .19], pared: [.60, .565, .50], alSol: .74 };

/** Luz de alrededor en las seis caras +X -X +Y -Y +Z -Z (irradiancia / pi): `campo` donde se ve el cielo entero, `cerrado` donde no se ve nada de cielo (un portal, el fondo de un patio). Lo de en medio se mezcla segun el cielo que ve cada sitio. rumbo del sol en grados, 0 = norte, horario. */
export function alrededor(c: Cielo, rumbo: number, e: Entorno = COSTA): { campo: RGB[]; cerrado: RGB[]; /** lo que sale del suelo */ suelo: RGB; /** luz del cielo en un suelo despejado */ arriba: RGB } {
  const NA = 48, NE = 20, normales = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], ms = Math.sin(c.altura * RAD), cs = Math.cos(c.altura * RAD), S = [Math.sin(rumbo * RAD) * cs, Math.cos(rumbo * RAD) * cs, ms], caras: RGB[] = normales.map(() => [0, 0, 0]), t: RGB = [0, 0, 0];
  for (let j = 0; j < NE; j++) for (let i = 0; i < NA; i++) {
    const z = (j + .5) / NE, h = Math.sqrt(1 - z * z), az = 2 * PI * (i + .5) / NA, d = [Math.sin(az) * h, Math.cos(az) * h, z], w = 2 * PI / (NA * NE) / PI; mira(c, Math.asin(z), az - rumbo * RAD, t);
    normales.forEach((n, k) => { const x = n[0] * d[0] + n[1] * d[1] + n[2] * d[2]; if (x > 0) for (let q = 0; q < 3; q++) caras[k][q] += t[q] * x * w; });
  }
  const arriba = caras[4], sol = c.sol, L = [0, 0, 0] as RGB, media = [0, 0, 0] as RGB;
  // el suelo: una parte al sol y toda bajo el cielo. Las paredes, al sol y con lo que les llega del suelo
  for (let q = 0; q < 3; q++) L[q] = e.suelo[q] * (sol[q] / PI * Math.max(0, ms) * e.alSol + arriba[q] * .85);
  const pared = (n: number[], q: number) => e.pared[q] * (sol[q] / PI * Math.max(0, n[0] * S[0] + n[1] * S[1]) * .72 + (caras[normales.indexOf(n)]?.[q] ?? arriba[q] * .5) * .6 + L[q] * .5);
  for (let q = 0; q < 3; q++) media[q] = [0, 1, 2, 3].reduce((s, k) => s + pared(normales[k], q), 0) / 4;
  // lo vertical recibe ademas lo que devuelven la acera y las fachadas de enfrente, que son claras y les da el sol: medido, una tapia blanca en sombra da 150 en las fotos de aqui y sin esto daba 115. En el suelo en sombra entra solo una pizca: en las fotos la sombra del asfalto es azulada (45, 58, 68)
  const gris = luma(arriba), campo = normales.map((n, k) => [0, 1, 2].map(q => k === 4 ? arriba[q] * .88 + gris * [1.04, 1, .92][q] * .12 : k === 5 ? L[q] : caras[k][q] + L[q] * .98) as RGB);
  // sin cielo: por arriba y por los lados, paredes; la que se tiene enfrente mira al reves
  const cerrado = normales.map((n, k) => [0, 1, 2].map(q => { const enfrente = k < 4 ? pared(normales[k ^ 1], q) : media[q]; return k === 5 ? L[q] * .62 : k === 4 ? media[q] * .55 : enfrente * .55 + media[q] * .13 + L[q] * .48; }) as RGB);
  return { campo, cerrado, suelo: L, arriba };
}
