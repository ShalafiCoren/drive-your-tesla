/** «Ayuda para no salirse»: una mano floja sobre el volante, para que conduzca un niño pequeño.
 *  Es el hermano del que se pasea solo (piloto.ts). Hace el mismo camino por delante, pero manda el niño:
 *  - si no toca el volante, la ayuda lleva el coche por su carril, sigue recto en los cruces y toma las curvas frenando lo justo;
 *  - si gira, la ayuda se aparta. Al soltar mira hacia dónde iba, y sigue por esa calle;
 *  - si lo que hace el niño lleva a salirse, a una casa o a un coche aparcado, la ayuda tira del volante hacia el hueco más parecido a lo que él quería, y si aun así no llega, frena suave.
 *  No hace nada marcha atrás ni por debajo de 5 km/h. Fuera de la calzada ayuda a volver los dos primeros segundos, y después solo si la tiene a menos de 6 m y va hacia ella. Los números medidos, en docs/fisica_tesla.md. */
import type { Car, Controls } from '../physics/car.ts';
import type { Driver } from '../physics/driver.ts';
import { DT } from '../physics/params.ts';
import type { DriveInput } from '../types.ts';
import type { Ayudante, Solid, Wall } from '../world/track.ts';
import { Piloto, type Ritmo } from './piloto.ts';
import type { Suelo, Tramo } from './suelo.ts';

/** Cómo lleva la ayuda el coche cuando nadie toca el volante: a la velocidad del niño, menos en las curvas. m/s y m/s². */
const LLEVA: Ritmo = { tope: 60, cruce: 60, minimo: 2.6, lado: 3, frena: 2.5, acelera: 4, tiron: 3, manos: 1.7, arranca: 60 };
export const AYUDA = {
  /** m/s: desde dónde actúa y desde dónde actúa entera */ desde: 5 / 3.6, entera: 9 / 3.6,
  /** cuánto volante del niño (0 … 1) hace falta para que se aparte: empieza y acaba */ toca: [.05, .35], /** y cuánto se queda si el niño gira hacia donde ya iba el camino */ acuerdo: .8,
  /** lo que gira el coche con el volante del niño a fondo: m/s² de lado, y 1/m */ lado: 5.6, vuelta: 1 / 5.6,
  /** segundos que tarda en apartarse y en volver */ aparta: .08, vuelve: .4,
  /** lo que puede contra el niño cuando va a salirse a la acera o al campo, 0 … 1, y segundos de insistir hasta que se rinde */ acera: .8, terco: [2.4, 4],
  /** segundos antes de salirse o de chocar: aquí empieza a tirar, y aquí tira del todo */ avisa: 1.4, seguro: .4,
  /** frenadas, m/s²: para una curva o la acera, y para un choque */ suave: 2.2, choque: 4, /** m/s a los que deja llegar a una acera, y a los que va después de un susto */ paso: 4.2, despacio: 7.5,
  /** metros de coche: del eje de atrás al de delante y al morro, y media anchura con algo de aire */ morro: 3.7, medio: .98,
};
const { sin, cos, atan2, atan, tan, hypot, sqrt, abs, min, max, PI, exp, sign } = Math, clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), gira = (a: number) => a - Math.round(a / (2 * PI)) * 2 * PI, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** El camino que haría la ayuda: el del piloto, pero siguiendo recto o hacia donde quiere el niño. */
class Guia extends Piloto {
  /** hacia dónde quiere ir el niño, −1 … 1, + = derecha: lo que ha girado este último rato, y lo que gira ahora */ ganas = 0; tecla = 0;
  /** segundos de reloj, y la última calle elegida estando cerca de una esquina: por qué nudo, cuál y cuándo */ reloj = 0; private dicho = { nudo: -1, e: -1, t: -9 };
  constructor(car: Car, suelo: Suelo) { super(car, suelo, 1, LLEVA, 80); }
  /** El carril que mejor sigue a lo que hace el coche: por rumbo, por cercanía y por ganas. Vale ir en contra dirección: a un niño no se le da la vuelta. */
  protected override empieza(x: number, y: number, h: number) {
    const M = this.mapa, S = this.suelo, v = max(this.car.speed, 0), l = min(5, 1 + v * .4), px = x + sin(h) * l, py = y + cos(h) * l; let mejor: { e: number; at: number } | null = null, nota = -1e9;
    for (const t of S.tramosCerca(px, py, 16)) {
      const va = M.vale[2 * t.i], viene = M.vale[2 * t.i + 1]; if (!va && !viene) continue; const q = S.calleEn(px, py, 16, z => z === t); if (!q) continue;
      for (let r = 0; r < 2; r++) { const e = 2 * t.i + r, d = gira(q.rumbo + r * PI - h); if (abs(d) > 1.9) continue; const n = -abs(d) - .1 * max(0, q.lejos - t.ancho * .35) - .03 * q.lejos + 1.8 * this.ganas * clamp(d / 1.2, -1, 1) - (M.vale[e] ? 0 : .35) - (M.lejos[e] ? .3 : 0); if (n > nota) { nota = n; const s = r ? t.largo - q.s : q.s; mejor = { e, at: max(s - l, 0) }; } }
    } return mejor;
  }
  /** El primer punto del carril al que se llega girando sin prisa. */
  protected override engancha(L: [number, number][], x: number, y: number, h: number) {
    const v = max(this.car.speed, 2), k = min(.14, 3.2 / (v * v)); for (let i = 0; i < L.length - 1; i++) { const dx = L[i][0] - x, dy = L[i][1] - y, d = hypot(dx, dy), a = gira(atan2(dx, dy) - h), b = gira(atan2(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]) - h); if (d > 4 + v * .35 && abs(a) < 1.1 && 2 * abs(sin(a)) / d < k && abs(gira(b - 2 * a)) < .7) return i; } return min(L.length - 2, Math.round(6 + v));
  }
  protected override elige(S: number[], h0: number) {
    const M = this.mapa, A = this.resto, c = this.car, t = M.T[this.e >> 1], nudo = this.e & 1 ? t.a : t.b, dicho = this.dicho.nudo === nudo && this.reloj - this.dicho.t < 2 ? this.dicho.e : -1, f = A[A.length - 1] ?? [c.pos[0], c.pos[1]], D = hypot(f[0] - c.pos[0], f[1] - c.pos[1]), cerca = D < 8 + 1.1 * max(c.speed, 0), h = D < 10 ? c.yaw : h0, g = !cerca ? 0 : abs(this.tecla) > .12 ? sign(this.tecla) * max(abs(this.ganas), .75 * abs(this.tecla)) : this.ganas; let mejor = -1, nota = -1e9;
    // recto, o hacia donde quiere; las calles sin salida, solo si se pide; y una esquina a la que ya no da tiempo a frenar, no
    const v = max(c.speed, 0); for (const q of S) { const d = gira(this.haciaDonde(q) - h), pasa = 4.8 / max(abs(sin(min(abs(gira(this.haciaDonde(q) - h0)), 1.57))), .1) ** .5, pide = abs(this.tecla) > .12 && d * this.tecla > 0, frena = (v * v - pasa * pasa) / (2 * max(pide ? D : D - 4, 2.5)), n = -abs(d) + .04 * sign(d) + 2.6 * g * clamp(d / 1.2, -1, 1) - (M.lejos[q] ? 2 * (1 - abs(g)) : 0) - 2.5 * (pide ? sst(6, 11, frena) : sst(2.8, 5, frena)) + (q === dicho ? .7 * (1 - abs(g)) : 0); if (n > nota) { nota = n; mejor = q; } } if (cerca) this.dicho = { nudo, e: mejor, t: this.reloj }; return mejor;
  }
  /** Rumbo de una calle a unos metros de su entrada. */
  private haciaDonde(e: number) { const t = this.mapa.T[e >> 1], l = min(9, t.largo), p = this.suelo.enTramo(t, e & 1 ? t.largo : 0), q = this.suelo.enTramo(t, e & 1 ? t.largo - l : l); return atan2(q.x - p.x, q.y - p.y); }
  protected override lento(_: Tramo) { return LLEVA.tope; }
  /** Pone al día dónde está del camino y hacia dónde hay que mirar. */
  sigue_() { this.mira(); } get angulo() { return this.meta; } get hay() { return !this.perdido && this.x.length > 2; }
  /** Lo que gira el camino en los próximos m metros, radianes. */
  gira(m: number) { const X = this.x, Y = this.y, n = X.length, i = clamp(this.i, 0, n - 2), j = min(i + m, n - 2); return gira(atan2(X[j + 1] - X[j], Y[j + 1] - Y[j]) - atan2(X[i + 1] - X[i], Y[i + 1] - Y[i])); }
  /** Rumbo del coche menos el del camino. */
  get torcido() { const i = clamp(this.i, 0, this.x.length - 2); return gira(this.car.yaw - atan2(this.x[i + 1] - this.x[i], this.y[i + 1] - this.y[i])); }
}

export class Ayuda implements Ayudante {
  readonly guia: Guia; /** cuánto lleva la ayuda el volante porque el niño no lo toca, y cuánto porque va a salirse o a chocar; 0 … 1 */ w = 0; u = 0; /** m/s de los que no deja pasar ahora */ limite = Infinity;
  private volante = 0; private tic = 0; private nuevo = true; private tocaba = false; private terco = 0; private quita = 0; /** cuánto actúa la ayuda, 0 … 1 */ private act = 0; /** segundos fuera de la calzada */ private salio = 9; /** después de un susto, un rato más despacio: 0 … 1 */ private calma = 0; /** cuánto se queda porque el niño gira hacia donde va el camino */ private acuerdo = 0; private hace = 0; /** ángulo del hueco, y lo que se quiere apartar hacia él */ private hueco = 0; private tira = 0; private vuelve = 1; private pie = { gas: 1, brake: 0 }; private gas = 1; private freno = 0; private libreK = 0; private libreH = 0;
  private paredes: Wall[] = []; private cosas: Solid[] = [];
  private car: Car; private suelo: Suelo; private driver: Driver;
  constructor(car: Car, suelo: Suelo, driver: Driver) { this.car = car; this.suelo = suelo; this.driver = driver; this.guia = new Guia(car, suelo); }
  reset() { this.w = this.u = this.tira = this.terco = this.quita = this.salio = this.act = this.calma = this.acuerdo = this.hace = this.tic = 0; this.nuevo = true; this.tocaba = false; this.limite = Infinity; this.volante = this.driver.out.steer; this.gas = 1; this.freno = 0; this.guia.ganas = 0; }

  /** Un paso de la física: c son los mandos que salen de las manos del niño, y aquí se corrigen. */
  step(c: Controls, inp: DriveInput) {
    const car = this.car, v = car.speed, x = clamp(inp.steer, -1, 1), k = abs(x), antes = this.volante, g = this.guia, A = AYUDA; g.tecla = x; g.ganas += (x - g.ganas) * (1 - exp(-DT / (k > abs(g.ganas) ? .35 : .7)));
    const va = v > A.desde && !this.driver.reverse && car.drive.gear === 1; if (this.tic++ % 16 === 0) if (va) this.piensa(k, x); else { this.quita = this.tira = 0; this.limite = Infinity; this.nuevo = true; }
    const act = va ? this.quita * sst(A.desde, A.entera, v) : 0; this.act += clamp(act - this.act, -DT / .1, DT / .25);
    const quiere = g.hay ? max(1 - sst(A.toca[0], A.toca[1], k), this.acuerdo) : 0; this.w += clamp(quiere - this.w, -DT / A.aparta, DT / (this.tira > .3 ? .15 : A.vuelve)); this.u += clamp(this.tira - this.u, -DT / .12, DT / .10);
    // las manos del niño, la del carril y la que evita el golpe, en el mismo aro
    const a = this.act; if (a > .001) { const nino = this.nino(v), meta = nino + (g.angulo - nino) * this.w, fin = meta + (this.hueco - meta) * this.u, top = car.p.steerMax; c.steer = clamp(antes + (c.steer - antes) * (1 - a) + clamp((fin - antes) * (1 - exp(-DT / .07)), -LLEVA.manos * DT, LLEVA.manos * DT) * a, -top, top); } this.volante = c.steer;
    // el pie: solo quita gas y frena suave cuando hace falta
    let gas = 1, freno = 0; const limite = min(this.limite, this.calma > .05 ? A.despacio + 7 * (1 - this.calma) : Infinity); if (va && limite < v + 1.5) { const p = car.p, D = car.drive, masa = p.bodyMass + 4 * p.cornerMass, pide = clamp((limite - v) * 1.6, -(limite < this.limite ? A.suave : A.choque), 3); D.pedals(masa * pide + D.drag(v), v, this.pie); gas = this.pie.gas; freno = this.pie.brake < .004 ? 0 : this.pie.brake; }
    this.calma += (this.tira > .3 ? (this.tira - this.calma) / .25 : -this.calma / 3.5) * DT;
    const l = 1 - exp(-DT / .08); this.gas += (gas - this.gas) * l; this.freno += (freno - this.freno) * l; if (this.gas < .995) c.throttle = min(c.throttle, this.gas); if (this.freno > .002) c.brake = max(c.brake, this.freno);
  }

  /** Ángulo al que lleva las ruedas el niño. Con la ayuda puesta, su volante a fondo da la vuelta a una esquina, y no un trompo. */
  private nino(v: number) { const p = this.car.p, k = min(AYUDA.vuelta, AYUDA.lado / max(v * v, 1)), t = atan(k * p.wheelbase * (1 + (v / 22) ** 2)); return clamp(this.driver.goal, -t, t); }

  /** 30 veces por segundo: el camino, el hueco por el que se cabe y la velocidad que aguanta. */
  private piensa(k: number, x: number) {
    const c = this.car, S = this.suelo, g = this.guia, A = AYUDA, p = c.p, v = max(c.speed, 1), h = c.yaw, X = c.pos[0], Y = c.pos[1], toca = k > .12;
    if (!S.lista(X, Y)) { this.quita = this.tira = 0; this.limite = Infinity; return; }
    // ---- fuera de la calzada no hay ayuda, salvo para volver
    const fuera = S.borde(X, Y) > .15; let fuerza = 1; this.salio = fuera ? this.salio + 1 / 30 : 0; if (fuera) { fuerza = this.salio < 2 && this.terco < 1 ? .7 : 0; for (const a of [0, -.35, .35, -.7, .7]) for (let l = 1; l <= 6 && !fuerza; l += 1) if (S.borde(X + sin(h + a) * (l + 2), Y + cos(h + a) * (l + 2)) < -.6) fuerza = .6; } this.quita = fuerza; if (!fuerza) { this.tira = 0; this.limite = Infinity; this.nuevo = true; return; }
    // ---- el camino: se hace de nuevo al soltar el volante, o si el coche ya no va por él
    // Con el volante en la mano se busca cuatro veces por segundo si hay una calle hacia donde gira: si la hay, se le ayuda a entrar
    this.hace += 1 / 30; g.reloj += 1 / 30; if (toca ? !this.tocaba || this.hace > .25 : this.nuevo || this.tocaba || !g.hay || abs(g.lado) > 1.6) { g.reset(); this.hace = 0; this.nuevo = false; } this.tocaba = toca; if (g.hay) g.sigue_();
    const largo = p.wheelbase, blando = 1 + (v / 22) ** 2, nino = this.nino(v); this.acuerdo = !toca || !g.hay ? 0 : A.acuerdo * max(g.angulo * x > 0 ? sst(.25, .6, g.angulo / nino) : 0, sst(.35, .7, g.gira(14) * sign(x))); const sigue = !toca && g.hay && this.w > .8 && abs(g.lado) < .7 && abs(g.torcido) < .3 && !this.roza(X, Y, h, tan(this.volante) / largo);
    let lim = Infinity; if (g.hay && g.v.length) { const V = g.v, i = min(g.i + v * .3, V.length - 1.001), j = i | 0; lim = V[j] + (V[j + 1] - V[j]) * (i - j) + .25; if (toca && this.acuerdo < .4) lim = lim * 1.2 + .5; }
    if (S.trafico) lim = min(lim, S.trafico.delante(X, Y, h));      // detrás de uno que circula: a su paso. Si el niño se echa a un lado, ya no lo tiene delante
    // ---- lo que va a pasar si se deja como está
    if (sigue) { this.tira = 0; this.terco = max(0, this.terco - .05); this.limite = lim; return; }
    const tope = min(tan(p.steerMax * .97) / largo, 7 / (v * v)), curva = (a: number) => clamp(tan(a) / largo / blando, -tope, tope), base = nino + (g.hay ? (g.angulo - nino) * (toca ? this.w : 1) : 0), k0 = curva(base), hasta = clamp(1.5 * v + 3, 7, 22);
    S.wallsNear(X + sin(h) * hasta * .4, Y + cos(h) * hasta * .4, hasta * .75 + 3, this.paredes); S.solidsNear(X + sin(h) * hasta * .4, Y + cos(h) * hasta * .4, hasta * .75 + 3, this.cosas);
    this.mide(k0, hasta); const K0 = this.libreK, H0 = this.libreH; if (K0 >= hasta && H0 >= hasta) { this.tira = 0; this.terco = max(0, this.terco - .05); this.limite = lim; return; }
    // ---- el arco más parecido que no se sale ni choca
    let mejor = k0, nota = -1e9, Kb = K0, Hb = H0; for (let j = -7; j <= 7; j++) { const q = j ? k0 + (j > 0 ? tope - k0 : tope + k0) * (abs(j) / 7) ** 1.4 * sign(j) : k0; if (j) this.mide(q, hasta, .95); const a = j ? this.libreK : K0, b = j ? this.libreH : H0, n = min(a, hasta) / hasta + 1.6 * min(b, hasta) / hasta - .45 * abs(q - k0) / tope; if (n > nota) { nota = n; mejor = q; Kb = a; Hb = b; } }
    this.hueco = clamp(atan(mejor * largo * blando), -p.steerMax, p.steerMax); const contra = toca && sign(k0 - mejor) === sign(x) && abs(k0 - mejor) > .003; this.terco = contra ? this.terco + 1 / 30 : max(0, this.terco - .05);
    const cuando = (l: number) => l >= hasta ? 0 : 1 - sst(A.seguro, A.avisa, l / v); this.tira = max(cuando(H0), cuando(K0) * A.acera * (1 - .75 * sst(A.terco[0], A.terco[1], this.terco)));
    // ---- y si ni así cabe, menos velocidad
    if (Hb < hasta) lim = min(lim, sqrt(2 * A.choque * .8 * max(Hb - 1.2, 0))); if (Kb < hasta && this.terco < A.terco[1]) lim = min(lim, sqrt(A.paso ** 2 + 2 * A.suave * Kb)); this.limite = lim;
  }

  /** ¿Va a rozar el bordillo una rueda de delante en el próximo metro y medio? */
  private roza(x: number, y: number, h: number, k: number) { const S = this.suelo, a = h + k * 1.5, d = this.car.p.yFront - this.car.p.cgY + 1.5, xf = x + sin(a) * d, yf = y + cos(a) * d; return max(S.borde(xf + cos(a) * .84, yf - sin(a) * .84), S.borde(xf - cos(a) * .84, yf + sin(a) * .84)) > -.12; }
  /** Metros que se pueden recorrer con esa curva hasta pisar la acera (libreK) y hasta tocar algo (libreH). */
  private mide(k: number, hasta: number, ancho = .84) {
    const c = this.car, S = this.suelo, p = c.p, h0 = c.yaw, lr = p.cgY - p.yRear, xr = c.pos[0] - sin(h0) * lr, yr = c.pos[1] - cos(h0) * lr, W = this.paredes, C = this.cosas, r = AYUDA.medio, paso = 1.1, b = p.wheelbase; let K = -1, H = -1, dentro = false;
    for (let s = 0; s <= hasta && H < 0; s += paso) {
      const h = h0 + k * s, x = abs(k) < 1e-4 ? xr + sin(h0) * s : xr + (cos(h0) - cos(h)) / k, y = abs(k) < 1e-4 ? yr + cos(h0) * s : yr + (sin(h) - sin(h0)) / k, sx = sin(h), sy = cos(h), xf = x + sx * b, yf = y + sy * b;
      if (K < 0) { const o = max(S.borde(xf + sy * ancho, yf - sx * ancho), S.borde(xf - sy * ancho, yf + sx * ancho), s > 0 ? max(S.borde(x + sy * ancho, y - sx * ancho), S.borde(x - sy * ancho, y + sx * ancho)) : -1); if (o < -.03) dentro = true; else if (dentro || s > 4) K = s; }
      if (s > 0) for (let q = 0; q < 3 && H < 0; q++) {
        const d = q === 0 ? AYUDA.morro - r * .75 : q === 1 ? 1.5 : -.3, cx = x + sx * d, cy = y + sy * d;
        for (const w of W) { const ex = w.x1 - w.x0, ey = w.y1 - w.y0, t = clamp(((cx - w.x0) * ex + (cy - w.y0) * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = cx - w.x0 - ex * t, dy = cy - w.y0 - ey * t; if (dx * dx + dy * dy < r * r) { H = s; break; } }
        if (H < 0) for (const o of C) { if (o.kind === 'bends') continue; const dx = cx - o.x, dy = cy - o.y, l = r + o.r; if (dx * dx + dy * dy < l * l) { H = s; break; } }
      }
    } this.libreK = K < 0 ? 1e3 : K; this.libreH = H < 0 ? 1e3 : H;
  }
}
