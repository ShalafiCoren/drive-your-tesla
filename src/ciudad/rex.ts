/** La mascota de la salida: un T-Rex hinchable con una persona dentro. Datos: ciudad/rex.pack (pipeline/ciudad/rex.py y rex_pinta.py). Se coloca, se ilumina y lleva la bandera como la azafata (azafata.ts).
 *  Lo suyo es como se mueve: no hay nada grabado. La persona hace cosas (`Mando`: pisa, se agacha, salta, levanta la bandera), cada una una cuenta del reloj, y la funda la sigue tarde, con muelles:
 *  la cabeza cabecea, la cola va detras, la quijada baila, el cuerpo se aplasta al caer y la tela tiembla. Asi la repeticion lo ve igual, y al saltar en el tiempo basta con recalcular el segundo de antes.
 *  Ejes: x su izquierda, y arriba, z delante; metros desde el centro de la tarima. Los huesos van del reposo a su sitio: tres filas de cuatro. */
import { Azafata, type Acto, type Postura, type Sitio } from './azafata';
import type { FrameInput } from '../render/parts';
import type { Renderer } from '../render/renderer';
import codigo from './wgsl/rex.wgsl?raw';

type M = number[]; type V = number[];
const { sin, cos, abs, min, max, hypot, exp, sqrt, atan2, PI } = Math, DOS = 2 * PI;
const por = (a: M, b: M): M => { const o: M = new Array(12); for (let r = 0; r < 12; r += 4) { const x = a[r], y = a[r + 1], z = a[r + 2]; for (let k = 0; k < 4; k++) o[r + k] = x * b[k] + y * b[4 + k] + z * b[8 + k] + (k === 3 ? a[r + 3] : 0); } return o; };
const hacia = (a: M, d: V): V => [a[0] * d[0] + a[1] * d[1] + a[2] * d[2], a[4] * d[0] + a[5] * d[1] + a[6] * d[2], a[8] * d[0] + a[9] * d[1] + a[10] * d[2]];
const en = (a: M, p: V): V => { const q = hacia(a, p); return [q[0] + a[3], q[1] + a[7], q[2] + a[11]]; };
const mas = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], punto = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cruz = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const largo = (a: V) => hypot(a[0], a[1], a[2]), uno = (a: V): V => { const l = largo(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, quita = (a: V, e: V): V => mas(a, e, -punto(a, e));
/** Gira alrededor del punto r: de lado (z, + = a su derecha), adelante (x) y en redondo (y, + = a su izquierda), en ese orden; con escala. */
const gira = (r: V, x: number, y: number, z: number, ex = 1, ey = 1, ez = 1): M => {
  const a = cos(x), b = sin(x), c = cos(y), s = sin(y), d = cos(z), e = sin(z), o: M = [(c * d + s * b * e) * ex, (-c * e + s * b * d) * ey, s * a * ez, 0, a * e * ex, a * d * ey, -b * ez, 0, (-s * d + c * b * e) * ex, (s * e + c * b * d) * ey, c * a * ez, 0];
  for (let k = 0; k < 12; k += 4) o[k + 3] = r[k >> 2] - o[k] * r[0] - o[k + 1] * r[1] - o[k + 2] * r[2]; return o;
};
/** De tres ejes de reposo a otros tres, llevando r a p. */
const encaja = (r: V, a: V[], p: V, b: V[], estira = 1): M => { const o: M = new Array(12); for (let f = 0; f < 3; f++) { for (let k = 0; k < 3; k++) o[f * 4 + k] = b[0][f] * a[0][k] * estira + b[1][f] * a[1][k] + b[2][f] * a[2][k]; o[f * 4 + 3] = p[f] - o[f * 4] * r[0] - o[f * 4 + 1] * r[1] - o[f * 4 + 2] * r[2]; } return o; };
const ejes = (a: V, f: V): V[] => { const x = uno(a), z = uno(quita(f, x)); return [x, cruz(z, x), z]; };
/** Un hueso de r0 a r1 (su frente, f0) puesto de p0 a p1 (su frente, f1). Si no llega, se estira: es de aire. */
const hueso = (r0: V, r1: V, f0: V, p0: V, p1: V, f1: V): M => { const a = mas(r1, r0, -1), b = mas(p1, p0, -1); return encaja(r0, ejes(a, f0), p0, ejes(b, f1), largo(b) / largo(a)); };
/** La articulacion de en medio, doblando hacia f. */
const dobla = (a: V, b: V, l1: number, l2: number, f: V): V => { const d = mas(b, a, -1), l = min(largo(d), (l1 + l2) * .9995), e = uno(d), x = (l1 * l1 - l2 * l2 + l * l) / (2 * l); return mas(mas(a, e, x), uno(quita(f, e)), sqrt(max(l1 * l1 - x * x, 0))); };
/** Pares de tiempo y valor; entre ellos, suave. */
const rampa = (t: number, ...k: number[]): number => { if (t <= k[0]) return k[1]; for (let i = 2; i < k.length; i += 2) if (t < k[i]) { const u = (t - k[i - 2]) / (k[i] - k[i - 2]); return k[i - 1] + (k[i + 1] - k[i - 1]) * u * u * (3 - 2 * u); } return k[k.length - 1]; };
const pasa = (t: number, a: number, b: number, c: number, d: number) => rampa(t, a, 0, b, 1, c, 1, d, 0);

/** Lo que hace la persona de dentro en un momento. */
interface Mando {
  /** sitio en la tarima y hacia donde anda */ px: number; pz: number; rum: number; /** la cadera respecto a sus pies */ hx: number; hy: number; hz: number;
  /** el tronco: adelante, a su derecha, en redondo; cuanto se estira */ cab: number; lad: number; gir: number; est: number;
  /** pie izquierdo y derecho: donde pisa, cuanto lo alza, hacia donde apunta y cuanto levanta el talon */ ix: number; iz: number; ia: number; ig: number; it: number; dx: number; dz: number; da: number; dg: number; dt: number;
  /** la mano de la bandera, respecto al pecho, y hacia donde va el palo */ bx: number; by: number; bz: number; vx: number; vy: number; vz: number; /** la otra mano */ lx: number; ly: number; lz: number;
  /** la cabeza: abajo, a su izquierda, ladeada; la boca; la cola: arriba, a su izquierda; cuanto tiembla de esfuerzo; cuanto mira al coche */ cp: number; cy: number; cr: number; bo: number; cop: number; coy: number; tem: number; mira: number;
}
type Llave = keyof Mando;
const PIE = .195, quieto = (): Mando => ({ px: 0, pz: 0, rum: 0, hx: 0, hy: -.012, hz: 0, cab: 0, lad: 0, gir: 0, est: 0, ix: PIE, iz: .10, ia: 0, ig: .16, it: 0, dx: -PIE, dz: .10, da: 0, dg: -.16, dt: 0, bx: -.335, by: 1.30, bz: .50, vx: -.55, vy: .85, vz: .30, lx: .312, ly: 1.232, lz: .50, cp: 0, cy: 0, cr: 0, bo: 0, cop: 0, coy: 0, tem: 0, mira: 1 }), CERO = quieto(), LLAVES = Object.keys(CERO) as Llave[];
/** El mismo gesto, vuelto hacia su izquierda. */ const vira = (m: Mando, t: number): Mando => { const c = cos(t), s = sin(t), g = (x: number, z: number) => [c * x + s * z, c * z - s * x], [px, pz] = g(m.px, m.pz), [ix, iz] = g(m.ix, m.iz), [dx, dz] = g(m.dx, m.dz); return { ...m, px, pz, ix, iz, dx, dz, rum: m.rum + t, ig: m.ig + t, dg: m.dg + t }; };
const mezcla = (a: Mando, b: Mando, u: number): Mando => { const o = quieto(); for (const k of LLAVES) o[k] = a[k] + (b[k] - a[k]) * u; return o; };
/** Lleva la otra mano a un sitio. */ const mano = (m: Mando, u: number, x: number, y: number, z: number) => { m.lx += (x - m.lx) * u; m.ly += (y - m.ly) * u; m.lz += (z - m.lz) * u; };

/** Esperar: el peso de un pie a otro, y cada poco algo de quien se aburre: se mira la muneca, da con el pie en el suelo, se recoloca el traje. */
function espera(t: number): Mando {
  const m = quieto(), w = t * 2.75, a = sin(w); m.hx = .052 * a; m.lad = -.075 * a; m.hy -= .010 * (1 + cos(2 * w)); m.it = .20 * max(0, -a) ** 2; m.dt = .20 * max(0, a) ** 2; m.gir = .07 * sin(w * .5 + .7); m.coy = -.10 * sin(w - .5); m.ly += .012 * sin(w * 1.3); m.vx += .10 * sin(w * .5);
  const c = ((t % 13) + 13) % 13, reloj = pasa(c, 3.6, 4.1, 5.8, 6.2), pie = pasa(c, 7.6, 7.9, 9.9, 10.2), traje = pasa(c, 11.0, 11.2, 12.1, 12.4);
  mano(m, reloj, .085, 1.395, .540); m.cp += .40 * reloj; m.cy += .16 * reloj; m.cab += .08 * reloj; m.mira -= .85 * reloj; m.bo += .10 * reloj;
  m.dt -= pie * .42 * max(0, sin(c * DOS * 2.6)); m.hx += (.05 - m.hx) * pie; m.lad += (-.05 - m.lad) * pie; m.cr += .06 * pie * sin(c * DOS * 2.6); m.it *= 1 - pie;
  m.gir += .17 * traje * sin(c * DOS * 2.4); m.hy += .03 * traje * abs(sin(c * DOS * 2.4)); m.tem += traje; m.by -= .10 * traje; mano(m, traje, .36, 1.17, .44); return m;
}

/** La salida. v = segundos desde el verde; antes, negativo. De frente saluda; de espaldas menea la cola; se agacha, sube la bandera de puntillas y tiembla; la baja con todo el cuerpo, que los brazos no le dan, justo en verde; y tres saltitos. */
function salida(v: number): Mando {
  const e = espera(v + 28.2), q = rampa(v, -4.1, 1, -3.6, 0, 3.4, 0, 4.8, 1), m = mezcla(CERO, e, q), F = DOS * v;
  const hola = pasa(v, -8.8, -8.45, -7.75, -7.35); mano(m, hola, .415 + .060 * sin(F * 3), 1.50, .40); m.hy += hola * (.028 * abs(sin(F * 1.5)) - .012); m.cr += .11 * hola * sin(F * 1.5); m.gir += .06 * hola * sin(F * 1.5 + 1); m.bo += .11 * hola; m.cp -= .05 * hola;
  const posa = pasa(v, -7.75, -7.35, -6.72, -6.55); mano(m, posa, .285, 1.215, .50); m.cp -= .20 * posa; m.bo -= .34 * posa; m.hy -= .6 * posa * hola * .028 * abs(sin(F * 1.5));      // la camara llega a la ventanilla: levanta el morro para que se le vea
  const meneo = pasa(v, -6.75, -6.45, -4.6, -4.25); m.hx += meneo * .062 * sin(F * 1.35); m.lad -= meneo * .10 * sin(F * 1.35); m.gir += meneo * .22 * sin(F * 1.35 + 1.1); m.coy += meneo * .27 * sin(F * 1.35 - .5); m.it += meneo * .25 * max(0, -sin(F * 1.35)); m.dt += meneo * .25 * max(0, sin(F * 1.35));
  // arriba, y abajo de golpe
  const arriba = pasa(v, -2.95, -2.55, -.24, -.06), tr = pasa(v, -2.7, -2.2, -.45, -.2);
  m.hy += rampa(v, -3.6, 0, -3.15, -.105, -2.6, .050, -.42, .052, -.25, .062, -.03, -.115, .13, -.120, .44, -.035, .58, 0); m.it += .74 * arriba + .05 * tr * sin(F * 6.8); m.dt += .74 * arriba + .05 * tr * sin(F * 6.8 + 2);
  m.cab += rampa(v, -3.6, 0, -3.15, .34, -2.6, -.13, -.42, -.12, -.26, -.25, -.02, .98, .11, 1.10, .46, .12, .60, 0); m.hz += rampa(v, -3.15, 0, -2.6, .03, -.26, .02, -.02, -.12, .12, -.13, .48, 0); m.est += rampa(v, -3.15, 0, -2.6, .035, -.26, .05, 0, -.05, .3, 0);
  m.hx += tr * (.016 * sin(F * 1.7) + .005 * sin(F * 6.8)); m.lad += tr * .035 * sin(F * 1.7 + .8); m.tem += tr; m.cp += rampa(v, -3.15, .10, -2.6, -.16, -.30, -.20, -.02, -.10, .15, .12, .5, 0); m.bo += rampa(v, -3.0, 0, -2.5, .10, -.32, .14, -.05, .40, .25, .34, .6, .05, 2.4, .05, 3, 0);
  m.cop += rampa(v, -3.15, 0, -2.6, -.16, -.26, -.24, .02, .34, .2, .42, .6, 0);
  const B = (k: Llave, ...p: number[]) => { const u = pasa(v, -3.6, -3.2, .42, .75); m[k] += (rampa(v, ...p) - m[k]) * u; }, j = tr * .010;
  B('bx', -3.15, -.33, -2.6, -.40, -.28, -.39, -.02, -.315, .12, -.32, .5, -.40); B('by', -3.15, 1.16, -2.6, 1.655, -.26, 1.675, -.10, 1.55, .0, 1.27, .12, 1.23, .5, 1.50); B('bz', -3.15, .50, -2.6, .300, -.26, .245, -.10, .50, .0, .580, .12, .57, .5, .40); m.by += j * sin(F * 6.8 + 1); m.bx += j * sin(F * 5.9);
  B('vx', -3.15, -.45, -2.6, -.38, -.26, -.36, .0, -.13, .12, -.16, .5, -.72); B('vy', -3.15, .80, -2.6, .74, -.30, .70, -.13, .86, .0, -.26, .12, -.36, .5, .7); B('vz', -3.15, .30, -2.6, -.68, -.28, -.80, -.13, .30, .0, .95, .12, .90, .5, -.10); m.vx += tr * .05 * sin(F * 1.7);
  mano(m, pasa(v, -3.2, -2.7, -.2, .3), .37, 1.30, .40);
  // los saltitos
  for (const [t0, h] of [[.64, .150], [1.09, .125], [1.53, .095]]) {
    const u = (v - t0) / .33, y = u > 0 && u < 1 ? 4 * h * u * (1 - u) : 0, aire = u > 0 && u < 1 ? sin(PI * u) : 0; m.hy += y - .060 * exp(-(((v - t0 + .045) / .055) ** 2)) - .070 * exp(-(((v - t0 - .385) / .055) ** 2));
    m.ia += y; m.da += y; m.it += .55 * aire; m.dt += .55 * aire; m.by += .13 * aire; m.vy += .3 * aire; m.lx += .10 * aire; m.ly += .22 * aire; m.lz -= .10 * aire; m.bo += .12 * aire;
  }
  const agita = pasa(v, .6, .95, 3.5, 4.3); m.by += .27 * agita; m.bx -= .07 * agita; m.bz -= .21 * agita; m.vx += agita * (-.20 + .42 * sin(F * 1.45)); m.vy += .05 * agita; m.vz -= 1.0 * agita; const adios = pasa(v, 2.2, 2.6, 3.9, 4.3); mano(m, adios, .415 + .06 * sin(F * 3), 1.50, .40); return m;
}

/** La meta: anda como un pato por la tarima, de lado a lado, agitando la de cuadros. t = segundos desde que se le ve venir. */
const PASO = .43, ANCHA = DOS / 6.6, donde = (t: number) => { const a = min(1, max(0, t) / 1.2); return { x: .52 * a * sin(ANCHA * t), z: .05 * a * sin(2 * ANCHA * t), r: .66 * a * cos(ANCHA * t) }; };
function meta(t: number): Mando {
  const m = quieto(), u = max(0, t) / PASO, k = Math.floor(u), f = u - k, vuela = k % 2 ? -1 : 1, g = min(1, t / .7), D = donde(t), F = DOS * t, onda = sin(PI * f);
  const pisa = (n: number, s: number) => { const q = donde((n + .5) * PASO), x = s * PIE, z = .085; return [q.x + cos(q.r) * x + sin(q.r) * z, q.z - sin(q.r) * x + cos(q.r) * z, q.r + s * (.16 + .30 * g)]; };
  for (const s of [1, -1]) { let p = pisa(k, s), alza = 0, talon = 0; if (s === vuela) { const a = pisa(k - 1, s), b = pisa(k + 1, s), w = f * f * (3 - 2 * f); p = a.map((x, i) => x + (b[i] - x) * w); alza = .105 * g * onda ** .8; talon = g * (.62 * (1 - f) ** 2 - .42 * f * f * (f < .93 ? 1 : (1 - f) / .07)); } else talon = g * .30 * max(0, f - .72) / .28; if (s > 0) { [m.ix, m.iz, m.ig] = p; m.ia = alza; m.it = talon; } else { [m.dx, m.dz, m.dg] = p; m.da = alza; m.dt = talon; } }
  m.px = D.x; m.pz = D.z; m.rum = D.r; m.hx = -vuela * .062 * g * onda; m.lad = vuela * .19 * g * onda; m.hy = -.040 * g + .040 * g * onda - .012; m.gir = -vuela * .20 * g * (2 * f - 1); m.coy = vuela * .26 * g * (2 * f - 1); m.cab = -.06 * g + .05 * g * cos(DOS * f);
  m.cp = -.05 + .13 * g * sin(DOS * f + .5); m.cr = -vuela * .07 * g * onda; m.bo = .14 * g + .10 * g * max(0, sin(F * .8)); const s = sin(F * 1.02);
  m.bx = -.38 - .07 * g; m.by = 1.30 + .27 * g; m.bz = .50 - .16 * g; m.vx = -.42 - .18 * g + .36 * g * s; m.vy = .82; m.vz = .08 - .80 * g; mano(m, g, .40, 1.36 + .13 * sin(DOS * u), .40); m.mira = .55; return m;
}
/** En la portada: quiere salir en la foto. Saluda, presume de coche, se pone de perfil para ensenar la cola y se recoloca el traje. */
function posa(t: number): Mando {
  const m = espera(((t % 3.4) + 3.4) % 3.4), c = ((t % 12.5) + 12.5) % 12.5, F = DOS * t, hola = pasa(c, .3, .65, 2.7, 3.1), coche = pasa(c, 4.2, 4.6, 6.3, 6.7), cola = pasa(c, 7.6, 8.1, 9.7, 10.2), traje = pasa(c, 11.2, 11.4, 12.0, 12.3); m.vx = -.95; m.vy = .80; m.vz = .16;
  mano(m, hola, .415 + .060 * sin(F * 2.9), 1.50, .40); m.hy += hola * (.026 * abs(sin(F * 1.45)) - .012); m.cr += .11 * hola * sin(F * 1.45); m.bo += .14 * hola;
  mano(m, coche, .10, 1.26, .60); m.cp += coche * (.20 + .12 * sin(F * 1.3)); m.mira -= .5 * coche; m.cab += .16 * coche; m.bx += .10 * coche;
  m.gir += .55 * cola; m.coy += cola * .45 * sin(F * 1.35); m.hx += cola * .05 * sin(F * 1.35 + .5); m.cop += .14 * cola; m.bo += .10 * cola; m.gir += .17 * traje * sin(F * 2.4); m.hy += .03 * traje * abs(sin(F * 2.4)); m.tem += traje; mano(m, traje, .36, 1.17, .44); return m;
}

/** Lo mismo con la otra mano. Todo lo de arriba esta escrito con la bandera en la derecha; las camaras de la repeticion lo ven por su izquierda, y ahi la lleva. */
const espejo = (m: Mando): Mando => ({ ...m, px: -m.px, rum: -m.rum, hx: -m.hx, lad: -m.lad, gir: -m.gir, bx: -m.bx, vx: -m.vx, lx: -m.lx, cy: -m.cy, cr: -m.cr, coy: -m.coy, ix: -m.dx, iz: m.dz, ia: m.da, ig: -m.dg, it: m.dt, dx: -m.ix, dz: m.iz, da: m.ia, dg: -m.ig, dt: m.it }), LLEVA = 'i';
const HACE: Record<string, (t: number) => Mando> = { espera: t => espejo(espera(t)), salida: t => espejo(salida(t)), meta: t => espejo(meta(t)) };

/** Alrededor del coche: media elipse a lo largo y a lo ancho; lo que da cada pasito de lado; y cuanto se asoma por la izquierda de la imagen, rad. */
const LARGO = 3.55, ANCHO = 2.15, PASITO = .15, ASOMA = .95, vuelta = (a: number) => a - DOS * Math.round(a / DOS);
/** Un muelle flojo: va a su sitio pasandose. */
class Muelle { x = 0; v = 0; constructor(private w: number, private z: number, private tope = 9) {} va(a: number, h: number, empuja = 0) { this.v += (this.w * this.w * (a - this.x) - 2 * this.z * this.w * this.v + empuja) * h; this.x += this.v * h; if (abs(this.x) > this.tope) { this.x = this.tope * Math.sign(this.x); this.v *= -.3; } return this.x; } pon(a: number) { this.x = a; this.v = 0; } }
/** La derivada segunda de un numero que llega a pasos: lo que empuja a lo que cuelga de el. */
class Tiron { private x = 0; private v = 0; a = 0; private n = 0; va(x: number, h: number, tope: number) { const v = this.n ? (x - this.x) / h : 0, a = this.n > 1 ? (v - this.v) / h : 0; this.x = x; this.v = v; this.n++; return this.a += (max(-tope, min(tope, a)) - this.a) * .6; } borra() { this.n = 0; this.a = 0; this.v = 0; } }

const H = 1 / 120, PREVIO = 1.6, R_COLA_FIN: V = [0, .985, -1.49], /** el hueso de sobra que lleva el giro de la manga */ MANGA = 51;

export class Rex extends Azafata {
  protected override readonly paquete = 'ciudad/rex.pack'; protected override readonly entrada = { vs: 'rex_vs', fs: 'rex_fs', sombraVs: 'rex_sombra_vs', sombraFs: '' }; protected override readonly foco = { medio: 1.80, alto: 1.22 }; protected override dentro = 4; /** sopla siempre hacia la mano de la bandera: hacia el otro lado le taparia la cara */ protected override readonly brisa = [0, 0]; /** mas firme que la de ella: de lejos, las arrugas parecen roturas */ protected override readonly pano = { ancho: .80, alto: .60, suelo: .02, dobla: .22, rachas: .15 };
  private r: Record<string, V> = {}; private num: Record<string, number> = {};
  private S = { cp: new Muelle(9.2, .20, .75), cy: new Muelle(8.0, .26, 1.3), cr: new Muelle(8.6, .20, .5), bo: new Muelle(15, .17, .62), est: new Muelle(14.5, .16, .16), mi: new Muelle(16, .20, .14), md: new Muelle(19, .28, .07), fx: new Muelle(17, .35, .035), fy: new Muelle(19, .30, .030) };
  private T = { x: new Tiron(), y: new Tiron(), z: new Tiron(), g: new Tiron(), c: new Tiron(), l: new Tiron() }; private cola: { p: V; v: V; o: V }[] = []; private giros: M[] = []; private onda = 0; private tuerce = 0; private ultimo: { que: string; t: number } | null = null; private previa: { que: string; t: number } | null = null; private cambio = 1; private guino = 2; private dt = 0; private ve = [0, 0];

  /** la tarima, y su sitio en la portada */ private readonly tarima: Sitio; private readonly suelto: Sitio = { x: 0, y: 0, z: 0, mira: 0 }; private portada: { x: number; y: number; yaw: number; cam: V } | null = null; private ronda = { g: [] as number[], h: [] as number[], u: 1, anda: false, brio: 0 }; private va: [Mando, Mando] = [CERO, CERO]; /** cuanto se vuelve hacia quien lo mira, y cuanto querria */ private vuelto = 0; private quiere = 0; private cuesta = [0, 0];

  constructor(R: Renderer, private circuito: { meta: { podio?: Sitio }; project(x: number, y: number): { s: number; d: number }; height(s: number, d: number): number }) { super(R, circuito, '\n' + codigo); this.tarima = this.sitio; Object.assign(this.opciones, { foco: .74, torres: .58 }); }      // el nailon claro se quema con la luz que pide una cara

  /** En la portada anda alrededor del coche a pasitos de lado, siempre detras de el visto desde la camara, y mirandola. Los pies se quedan donde pisan. */
  private rodea(dt: number) {
    const P = this.portada!, R = this.ronda, Z = this.suelto, S1 = sin(P.yaw), C1 = cos(P.yaw), radio = (g: number) => 1 / hypot(cos(g) / LARGO, sin(g) / ANCHO), sitio = (g: number): V => { const r = radio(g), a = r * cos(g), b = r * sin(g); return [P.x + S1 * a + C1 * b, P.y + C1 * a - S1 * b]; };
    const mirada = (g: number) => { const p = sitio(g); return atan2(P.cam[0] - p[0], P.cam[1] - p[1]); }, quiere = atan2(P.x - P.cam[0], P.y - P.cam[1]) - P.yaw - ASOMA;
    if (R.g.length && abs(vuelta(quiere - R.g[R.g.length - 1])) > 1.45) this.salto = true;      // la camara ha saltado al otro lado: ya esta alli
    if (this.salto || !R.g.length) { const g = vuelta(quiere); R.g = [g, g, g, g]; R.h = R.g.map(mirada); R.u = 1; R.anda = false; R.brio = 0; }
    const falta = () => { const g = R.g[R.g.length - 1]; return vuelta(quiere - g) * radio(g); }, G = R.g, k0 = Math.floor(R.u), quieto_ = R.u === k0 && G[k0 - 1] === G[k0] && G[k0] === G[k0 + 1] && G[k0 + 1] === G[k0 + 2];
    if (!quieto_ || abs(falta()) > .42) R.u += dt * (2.7 + min(6, abs(falta()) * 2.2)); let k = Math.floor(R.u);
    while (G.length < k + 4) { const g = G[G.length - 1], e = falta(); if (abs(e) > (R.anda ? .05 : .42)) { const a = sitio(g), b = sitio(g + .01 * Math.sign(e)), n = g + Math.sign(e) * .01 * min(PASITO + .07 * min(1, max(0, abs(e) - .6)), abs(e)) / hypot(b[0] - a[0], b[1] - a[1]); G.push(n); const h = R.h[R.h.length - 1]; R.h.push(h + vuelta(mirada(n) - h)); R.anda = true; } else { G.push(g); R.h.push(R.h[R.h.length - 1]); R.anda = false; } }
    if (k > k0 && G[k - 1] === G[k] && G[k] === G[k + 1] && G[k + 1] === G[k + 2]) R.u = k; if (k > 60) { G.splice(0, 50); R.h.splice(0, 50); R.u -= 50; k -= 50; }
    const camino = (n: number) => { const i = Math.floor(n), w = n - i, p = sitio(G[i] + (G[i + 1] - G[i]) * w); return [p[0], p[1], R.h[i] + (R.h[i + 1] - R.h[i]) * w]; }, D = camino(R.u), ds = sin(D[2]), dc = cos(D[2]), f = R.u - k, vuela = k % 2 ? -1 : 1, onda = sin(PI * f);
    const alto = (x: number, y: number) => { const q = this.circuito.project(x, y); return this.circuito.height(q.s, q.d); }; Z.x = D[0]; Z.y = D[1]; Z.z = alto(D[0], D[1]); Z.mira = D[2] * 180 / PI; this.cuesta = [(alto(D[0] + .6, D[1]) - alto(D[0] - .6, D[1])) / 1.2, (alto(D[0], D[1] + .6) - alto(D[0], D[1] - .6)) / 1.2]; const T = this.tarima; this.corre = [T.x - Z.x, T.y - Z.y, T.z - Z.z];
    // ---- la postura: quieto posa; andando, se menea de un pie a otro
    const anda = G[k] !== G[k + 1] || G[k - 1] !== G[k] || G[k + 1] !== G[k + 2]; R.brio += ((anda ? 1 : 0) - R.brio) * (1 - exp(-dt * 7)); const g = R.brio, q = quieto(); q.hx = -vuela * .050 * onda; q.lad = vuela * .16 * onda; q.hy = -.045 + .035 * onda; q.gir = -vuela * .12 * (2 * f - 1); q.coy = vuela * .24 * (2 * f - 1); q.cr = -vuela * .07 * onda; q.bo = .12; q.cp = .08 * sin(DOS * f); q.lx = .40; q.ly = 1.36 + .12 * sin(DOS * R.u); q.lz = .42; q.by = 1.42; q.vx = -.35 + .2 * vuela * (2 * f - 1);
    const m = espejo(mezcla(posa(this.reloj), q, g)), pisa = (n: number, s: number): V => { const e = camino(n + .5), a = sin(e[2]), c = cos(e[2]), x = e[0] - c * s * PIE + a * .10 - D[0], y = e[1] + a * s * PIE + c * .10 - D[1]; return [-dc * x + ds * y, ds * x + dc * y, D[2] - e[2] + s * .20]; };
    for (const s of [1, -1]) { let p = pisa(k, s), alza = 0; if (s === vuela) { const a = pisa(k - 1, s), b = pisa(k + 1, s), w = f * f * (3 - 2 * f); alza = min(1, hypot(b[0] - a[0], b[1] - a[1]) / .08) * .075 * onda ** .8; p = a.map((x, i) => x + (b[i] - x) * w); } if (s > 0) { [m.ix, m.iz, m.ig] = p; m.ia = alza; m.it = m.it * (1 - g) + alza * 3; } else { [m.dx, m.dz, m.dg] = p; m.da = alza; m.dt = m.dt * (1 - g) + alza * 3; } }
    this.va = this.salto ? [m, m] : [this.va[1], m];
  }
  override prepare(i: FrameInput) {
    if (this.portada && this.ready) this.rodea(min(.1, max(0, i.dt)));
    if (this.portada) this.vuelto = this.quiere = 0; else if (i.cut || this.salto) { if (abs(this.quiere - this.vuelto) > .12) this.salto = true; this.vuelto = this.quiere; } else this.vuelto += (this.quiere - this.vuelto) * (1 - exp(-min(.1, max(0, i.dt)) * 1.8));
    const g = this.sitio.mira * PI / 180, s = sin(g), c = cos(g), t = this.vuelto, l = 1.1 * cos(t) - .12 * sin(t), f = -.12 * cos(t) - 1.1 * sin(t); this.brisa[0] = -c * l + s * f; this.brisa[1] = s * l + c * f; super.prepare(i);
  }

  override carrera(r: { verde: number | null; meta: boolean; desde: number; reloj: number; menu?: boolean }, coche: { x: number; y: number; z: number; vx: number; vy: number; yaw: number }, camara: ArrayLike<number>) {
    if (r.menu) { const cam = [camara[0], camara[1], camara[2]]; if (!this.portada) { this.salto = true; this.ronda.g = []; } this.portada = { x: coche.x, y: coche.y, yaw: coche.yaw, cam }; this.sitio = this.suelto; this.relojAntes = r.reloj; this.acto = { que: 'portada', t: r.reloj, mira: cam, aire: [0, 0], cuadros: false, cerca: true }; return; }
    if (this.portada) { this.portada = null; this.salto = true; this.sitio = this.tarima; this.corre = [0, 0, 0]; this.cuesta = [0, 0]; }
    const S = this.sitio, v = r.verde, dx = coche.x - S.x, dy = coche.y - S.y, d2 = dx * dx + dy * dy, a = .4 * exp(-d2 / 42), cx = camara[0] - S.x, cy = camara[1] - S.y, cerca = hypot(cx, cy, camara[2] - S.z - 1.4) < 6.8 && cx * sin(S.mira * PI / 180) + cy * cos(S.mira * PI / 180) > 0;
    const ahora = v ?? r.reloj; if (abs(ahora - this.relojAntes) > .5) this.salto = true; this.relojAntes = ahora; const que = v !== null && v < 5 ? 'salida' : r.meta ? 'meta' : 'espera';
    this.acto = { que, t: que === 'salida' ? v! : que === 'meta' ? r.desde : r.reloj, mira: cerca ? [camara[0], camara[1], camara[2]] : d2 < 6400 ? [coche.x, coche.y, coche.z + 1.1] : null, aire: [coche.vx * a, coche.vy * a], cuadros: v !== null && v > 30, cerca };
    // da la cara a la camara que lo mira, sin dejar de mirar al coche; en las dos tomas de presentacion esta quieto en su sitio
    const gs = sin(S.mira * PI / 180), gc = cos(S.mira * PI / 180), w = atan2(gs * cy - gc * cx, gs * cx + gc * cy); this.quiere = (que === 'salida' && v! < -4.35) || hypot(cx, cy) > 70 ? 0 : abs(w) > 2.5 ? this.quiere : max(-.82, min(.82, .62 * w));
  }

  /** El mando en un momento, con el cambio de una cosa a otra fundido en medio segundo. */
  private mando(A: { que: string; t: number }, atras: number): Mando { const m = this.gesto(A, atras); return this.portada || !this.vuelto ? m : vira(m, this.vuelto); }
  private gesto(A: { que: string; t: number }, atras: number): Mando { if (this.portada) return atras > 0 && this.dt > 0 ? mezcla(this.va[1], this.va[0], min(1, atras / this.dt)) : this.va[1]; const m = HACE[A.que](A.que === 'meta' ? max(0, A.t - atras) : A.t - atras); if (this.cambio >= 1 || !this.previa) return m; const u = min(1, max(0, this.cambio - atras / .45)); return mezcla(HACE[this.previa.que](this.previa.t + this.cambio * .45 - atras), m, u * u * (3 - 2 * u)); }

  /** Un paso de reloj de la funda detras de la persona. mira: hacia donde queda lo que mira, en redondo y arriba; aire: el que le llega, en sus ejes, m/s. */
  private sigue(m: Mando, h: number, mira: V, aire: V): M {
    const S = this.S, T = this.T, c = cos(m.rum), s = sin(m.rum), x = m.px + c * m.hx + s * m.hz, z = m.pz - s * m.hx + c * m.hz, ax = T.x.va(x, h, 60), ay = T.y.va(m.hy, h, 90), az = T.z.va(z, h, 60), lx = c * ax - s * az, lz = s * ax + c * az, gg = T.g.va(m.rum + m.gir, h, 120), gc = T.c.va(m.cab, h, 160), gl = T.l.va(m.lad, h, 120), w = m.mira;
    S.cp.va(m.cp - .45 * w * mira[1], h, .50 * ay - .22 * lz - .34 * gc + .5 * aire[2]); S.cy.va(m.cy + .70 * w * mira[0], h, -.35 * lx - .45 * gg + .5 * aire[0]); S.cr.va(m.cr, h, .30 * lx - .40 * gl); S.bo.va(m.bo, h, 1.15 * ay - .5 * lz - .3 * gc); S.est.va(m.est, h, -.42 * ay);
    S.mi.va(0, h, -.36 * ay); S.md.va(0, h, -.20 * ay); S.fx.va(0, h, -.10 * lx - .05 * gg); S.fy.va(0, h, -.075 * ay); this.onda = max(this.onda * exp(-h / .42), min(1, abs(ay) / 60)); const K = this.cadera(m);
    // ---- la cola: cada tramo quiere seguir al de antes, y llega tarde
    const r = this.r, N = [1, 2, 3, 4, 5, 6].map(k => r['cola' + k]), fin = [...N.slice(1), R_COLA_FIN]; let p = en(K, N[0]), Q = por(K, gira(N[0], -m.cop * .5, m.coy * .4, 0)); if (!this.cola.length) this.cola = fin.map(q => { const o = en(K, q); return { p: o, v: [0, 0, 0], o }; });
    for (let k = 0; k < 6; k++) {
      const C = this.cola[k], d = mas(fin[k], N[k], -1), L = largo(d), giro = k < 3 ? gira([0, 0, 0], -m.cop * .22, m.coy * .28, 0) : null, D = hacia(Q, giro ? hacia(giro, d) : d), quiere = mas(p, D), wk = 20 - 1.75 * k, vo = mas(quiere, C.o, -1); C.o = quiere;
      for (let e = 0; e < 3; e++) { C.v[e] += (wk * wk * (quiere[e] - C.p[e]) + 2 * .30 * wk * (vo[e] / h * .55 - C.v[e]) + aire[e] * (.5 + .4 * k)) * h; C.p[e] += C.v[e] * h; } if (C.p[1] < .13) { C.p[1] = .13; C.v[1] = max(0, C.v[1]); }
      const u = uno(mas(C.p, p, -1)), n = mas(p, u, L); C.v = mas(C.v, mas(n, C.p, -1), .3 / h * .02); C.p = n;
      // el giro mas corto que lleva el tramo de donde queria a donde esta
      const a = uno(D), b = u, e = cruz(a, b), co = punto(a, b), f = 1 / (1 + max(co, -.9)), G: M = [co + e[0] * e[0] * f, e[0] * e[1] * f - e[2], e[0] * e[2] * f + e[1], 0, e[1] * e[0] * f + e[2], co + e[1] * e[1] * f, e[1] * e[2] * f - e[0], 0, e[2] * e[0] * f - e[1], e[2] * e[1] * f + e[0], co + e[2] * e[2] * f, 0];
      Q = por(G, giro ? por([Q[0], Q[1], Q[2], 0, Q[4], Q[5], Q[6], 0, Q[8], Q[9], Q[10], 0], giro) : [Q[0], Q[1], Q[2], 0, Q[4], Q[5], Q[6], 0, Q[8], Q[9], Q[10], 0]); const t = hacia(Q, N[k]); this.giros[k] = [Q[0], Q[1], Q[2], p[0] - t[0], Q[4], Q[5], Q[6], p[1] - t[1], Q[8], Q[9], Q[10], p[2] - t[2]]; p = n;
    } return K;
  }
  /** La pelvis sin aplastar, que es la de la persona. */ private pelvis(m: Mando): M { const c = cos(m.rum), s = sin(m.rum), P = gira(this.r.cadera, m.cab * .42, m.rum + m.gir * .35, m.lad * .60); P[3] += m.px + c * m.hx + s * m.hz; P[7] += m.hy; P[11] += m.pz - s * m.hx + c * m.hz; return P; }
  private cadera(m: Mando): M { const e = 1 + this.S.est.x, a = 1 / sqrt(e), b = this.r.cadera; return por(this.pelvis(m), gira([b[0], b[1] - .35, b[2]], 0, 0, 0, a, e, a)); }

  protected override postura(i: FrameInput, dt: number, s: number, c: number): Postura {
    const A: Acto = this.acto, P0 = this.sitio, B = this.huesos, S = this.S; if (!this.r.cadera) this.meta.huesos.forEach((n, k) => { this.r[n] = [...this.H.subarray(k * 3, k * 3 + 3)]; this.num[n] = k; }); const r = this.r;
    this.dt = this.salto ? 0 : dt;
    // ---- que toca; al cambiar, se funde con lo de antes
    if (this.salto) { this.previa = null; this.cambio = 1; } else if (this.ultimo && this.ultimo.que !== A.que) { this.previa = { ...this.ultimo }; this.cambio = 0; } this.ultimo = { que: A.que, t: A.t }; this.cambio = min(1, this.cambio + dt / .45);
    // ---- lo que mira, en sus ejes, y el aire que le llega
    let mira = [0, 0]; if (A.mira) { const x = A.mira[0] - P0.x, y = A.mira[1] - P0.y, z = A.mira[2] - P0.z - 2.05, a = -c * x + s * y, b = s * x + c * y, m = this.mando(this.ultimo, 0), g = atan2(a, b) - m.rum, w = atan2(sin(g), cos(g)); mira = [abs(w) > 2.4 ? 0 : max(-1.15, min(1.15, w)), max(-.45, min(.35, atan2(z, hypot(a, b))))]; }
    const suave = i.cut || this.salto ? 1 : 1 - exp(-dt * 5); this.ve[0] += (mira[0] - this.ve[0]) * suave; this.ve[1] += (mira[1] - this.ve[1]) * suave; const W = A.aire ?? [0, 0], aire = [-c * W[0] + s * W[1], 0, s * W[0] + c * W[1]];
    // ---- el reloj, a pasos fijos; si ha saltado, se rehace el segundo y medio de antes
    if (this.salto || !this.cola.length) { for (const k of Object.values(S)) k.pon(0); for (const k of Object.values(this.T)) k.borra(); this.cola = []; this.onda = 0; S.cy.pon(.7 * this.ve[0]); for (let t = PREVIO; t > 0; t -= H) this.sigue(this.mando(this.ultimo, t), H, this.ve, aire); }
    const n = max(1, Math.round(dt / H)); let m = this.mando(this.ultimo, 0); for (let k = n - 1; k >= 0; k--) { m = this.mando(this.ultimo, k * dt / n); if (dt > 0) this.sigue(m, dt / n, this.ve, aire); }
    // ---- el tronco, el cuello y la cabeza
    const K: Record<string, M> = {}, pel = this.pelvis(m), look = this.ve[0] * m.mira; K.cadera = this.cadera(m); K.tronco = por(K.cadera, gira(r.tronco, m.cab * .20, m.gir * .25 + look * .08, m.lad * .2)); K.pecho = por(K.tronco, gira(r.pecho, m.cab * .20, m.gir * .25 + look * .22, m.lad * .2));
    const bo = max(-.16, S.bo.x), cae = S.cp.x - m.cab * .22 + bo - .06, alza = .5 * (cae + sqrt(cae * cae + .006)); K.cuello = por(K.pecho, gira(r.cuello, m.cab * .10 + S.cp.x * .35 - .30 * alza, S.cy.x * .38, S.cr.x * .4)); K.cabeza = por(K.cuello, gira(r.cabeza, -m.cab * .32 + S.cp.x * .65 - .70 * alza, S.cy.x * .62, S.cr.x * .6)); K.quijada = por(K.cabeza, gira(r.quijada, bo, 0, 0)); for (let k = 0; k < 6; k++) K['cola' + (k + 1)] = this.giros[k];
    // ---- las piernas: los pies clavados mandan
    for (const [l, x, z, alza, giro, talon] of [['i', m.ix, m.iz, m.ia, m.ig, m.it], ['d', m.dx, m.dz, m.da, m.dg, m.dt]] as [string, number, number, number, number, number][]) {
      const to = r['punta_' + l], tb = r['pie_' + l], ro = r['pierna_' + l], ca = r['muslo_' + l], bola = [x, to[1] + alza + max(0, -talon) * .10, z], G = gira([0, 0, 0], talon, giro, 0), tob = mas(bola, hacia(G, mas(tb, to, -1))), cad = en(pel, ca), f = uno(mas(hacia(pel, [0, 0, 1]), [sin(giro), 0, cos(giro)])), rod = dobla(cad, tob, largo(mas(ro, ca, -1)), largo(mas(tb, ro, -1)), f);
      K['muslo_' + l] = hueso(ca, ro, [0, 0, 1], cad, rod, f); K['pierna_' + l] = hueso(ro, tb, [0, 0, 1], rod, tob, f); const llevar = (g: M, a: V, b: V): M => { const t = hacia(g, a); return [g[0], g[1], g[2], b[0] - t[0], g[4], g[5], g[6], b[1] - t[1], g[8], g[9], g[10], b[2] - t[2]]; }; K['pie_' + l] = llevar(G, tb, tob); K['punta_' + l] = llevar(gira([0, 0, 0], talon < 0 ? talon : talon * min(.5, alza * 5), giro, 0), to, bola);
    }
    // ---- los brazos: cortos. La mano va donde se le dice, si llega
    let agarra: { p: V; q: number[] } | null = null; for (const l of ['i', 'd']) {
      const e = l === 'i' ? 1 : -1, ho = r['brazo_' + l], co = r['codo_' + l], ma = r['mano_' + l], hom = en(K.pecho, ho), l1 = largo(mas(co, ho, -1)), l2 = largo(mas(ma, co, -1)); let mun = en(K.pecho, l === LLEVA ? [m.bx, m.by + S.md.x, m.bz] : [m.lx, m.ly + S.mi.x, m.lz]); const d = mas(mun, hom, -1), lt = min(largo(d), (l1 + l2) * .985); mun = mas(hom, uno(d), lt);
      const cod = dobla(hom, mun, l1, l2, hacia(K.pecho, l === LLEVA ? [e * .80, -.60, -.10] : [e * .42, -.90, -.10])), f0 = mas(co, mas(ho, ma), -.5), f1 = mas(cod, mas(hom, mun), -.5); const Bz = K['brazo_' + l] = hueso(ho, co, f0, hom, cod, f1); K['hombro_' + l] = medio(K.pecho, Bz, ho, hom); const an = uno(mas(mun, cod, -1));
      if (l !== LLEVA) { const C = K['codo_' + l] = hueso(co, ma, f0, cod, mun, f1); K['mano_' + l] = por(C, gira(ma, .10 + .5 * S.mi.x, 0, 0)); continue; }
      const D = uno(hacia(K.pecho, uno([m.vx, m.vy, m.vz]))), fr = uno(quita(mas(an, hacia(K.pecho, [0, -.15, .4])), D)), R = encaja(ma, [[-e, 0, 0], cruz([0, 0, 1], [-e, 0, 0]), [0, 0, 1]], mun, [D, cruz(fr, D), fr]), eje = mas(ma, co, -1), F = encaja(co, ejes(eje, f0), cod, ejes(an, f1)), giro = cuaternion(...[0, 1, 2].map(j => hacia(R, [F[j * 4], F[j * 4 + 1], F[j * 4 + 2]])) as [V, V, V]), fi = 2 * atan2(giro[0] * an[0] + giro[1] * an[1] + giro[2] * an[2], giro[3]); K['mano_' + l] = R; K['codo_' + l] = hueso(co, ma, f0, cod, mun, f1);
      // lo que gira la mano sobre su brazo se reparte por la manga (rex_pone, en rex.wgsl): todo en la muneca la estrangula. Va en un hueso de sobra, y sin dar la vuelta de golpe
      this.tuerce = fi + DOS * Math.round(((this.salto ? 0 : this.tuerce) - fi) / DOS); const l3 = punto(eje, eje); B.set([co[0], co[1], co[2], this.num['codo_' + l], eje[0] / l3, eje[1] / l3, eje[2] / l3, this.tuerce], MANGA * 12);
      const X = cruz(D, fr); agarra = { p: en(R, [e * .306, 1.213, .620]), q: cuaternion(X, D, fr) };
    }
    for (const n of this.meta.huesos) { const k = K[n], o = this.num[n] * 12; for (let j = 0; j < 4; j++) { B[o + j] = -c * k[j] + s * k[8 + j]; B[o + 4 + j] = s * k[j] + c * k[8 + j]; B[o + 8 + j] = k[4 + j]; } }
    // ---- la tela y la cara de la ventanilla
    this.guino -= dt; if (this.guino < -.18) this.guino = 1.4 + 3.1 * abs(sin(this.reloj * 12.9898)); const F = this.cara; F[0] = .0008 + .0016 * min(1, m.tem); F[1] = .0085 * this.onda; F[2] = this.reloj % 600; F[3] = this.cuesta[0]; F[4] = S.fx.x; F[5] = S.fy.x - .008; F[6] = this.guino < 0 ? sin(PI * min(1, -this.guino / .18)) : 0; F[7] = this.cuesta[1];
    const q = (n: string, x: number, y: number, z: number) => en(K[n], [x, y, z]), sal = (a: V, b: V, ra: number) => [...a, ...b, ra]; return { palo: agarra, mide: { de: -.09, a: .86, radio: .0115 }, bultos: [
      sal(q('cabeza', 0, 2.11, .08), q('cabeza', 0, 2.10, .66), .175), sal(q('quijada', 0, 1.82, .16), q('quijada', 0, 1.725, .58), .10), sal(q('cuello', 0, 1.60, .10), q('cabeza', 0, 1.94, .10), .225), sal(q('pecho', 0, 1.36, .065), q('cuello', 0, 1.56, .09), .285), sal(q('cadera', 0, .90, .02), q('pecho', 0, 1.22, .055), .385),
      sal(q('cola1', 0, .97, -.30), q('cola3', 0, .885, -.70), .25), sal(q('cola4', 0, .84, -.92), q('cola6', 0, .93, -1.40), .13), ...['i', 'd'].flatMap(l => { const e = l === 'i' ? 1 : -1; return [sal(q('muslo_' + l, e * .205, .76, .02), q('pierna_' + l, e * .20, .40, .04), .195), sal(q('pierna_' + l, e * .19, .36, .03), q('pie_' + l, e * .172, .12, 0), .115), sal(q('pie_' + l, e * .171, .055, -.03), q('punta_' + l, e * .195, .035, .17), .046)]; }),
      // la persona: tronco, cabeza y piernas
      sal(en(pel, [0, .98, 0]), q('pecho', 0, 1.36, .02), .165), sal(q('cuello', 0, 1.50, .06), q('cuello', 0, 1.60, .06), .105), ...['i', 'd'].map(l => { const e = l === 'i' ? 1 : -1; return sal(en(pel, [e * .10, .88, 0]), q('pierna_' + l, e * .185, .30, .02), .080); })] };
  }
}
/** A medio camino entre dos giros, llevando r a p. */
function medio(a: M, b: M, r: V, p: V): M {
  const q = (m: M) => { const x = uno([m[0], m[4], m[8]]), y = uno(quita([m[1], m[5], m[9]], x)); return cuaternion(x, y, cruz(x, y)); }, u = q(a), v = q(b), g = u[0] * v[0] + u[1] * v[1] + u[2] * v[2] + u[3] * v[3] < 0 ? -1 : 1, s = u.map((e, k) => e + g * v[k]), l = hypot(...s) || 1, [x, y, z, w] = s.map(e => e / l);
  const o: M = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 0, 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 0, 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y), 0], t = hacia(o, r); o[3] = p[0] - t[0]; o[7] = p[1] - t[1]; o[11] = p[2] - t[2]; return o;
}
/** De tres ejes (columnas) a cuaternion. */
function cuaternion(x: V, y: V, z: V): number[] {
  const t = x[0] + y[1] + z[2]; let q: number[]; if (t > 0) { const s = 2 * sqrt(t + 1); q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; } else if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * sqrt(1 + x[0] - y[1] - z[2]); q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (y[1] > z[2]) { const s = 2 * sqrt(1 + y[1] - x[0] - z[2]); q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; } else { const s = 2 * sqrt(1 + z[2] - x[0] - y[1]); q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; } const l = hypot(...q); return q.map(v => v / l);
}
