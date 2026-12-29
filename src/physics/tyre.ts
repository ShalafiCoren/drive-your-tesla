/** Agarre de un neumático de calle: una sola curva sobre el deslizamiento combinado, así que frenar o acelerar quita fuerza de lado, y al revés.
 *  El suelo cambia la curva: seco, película de agua, charco que levanta la rueda, pintura, acera y piano. */
import type { TyreSet } from './params.ts';
import { asin, atan, sin, tan } from './num.ts';

/** Lo que da el suelo debajo de una rueda en este instante. */
export class Grip { muX = 1; muY = 1; peakX = .1; peakY = .13; shape = 1.46; stiff = 2; }

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Agua en metros hasta la que la goma sigue tocando el asfalto áspero (mojado sin película) y desde la que la película ya es entera. */
const DAMP = .00005, FILM = .0009;
/** Lo que baja el agarre en mojado por cada m/s de más sobre los 60 km/h: el agua necesita tiempo para salir del dibujo. */
const SPEED = .0072;
/** Un charco levanta la rueda (aquaplaning): m/s a los que empieza con 2 mm y con 8 mm o más. Con 2,9 bar la regla de la NASA da 108 km/h. */
const FLOAT_THIN = 29, FLOAT_DEEP = 20.5;
/** Suelos que no son asfalto (kind 1 pintura, 2 acera, 3 piano; y en el barrio 4 tierra, 5 hierba, 6 arena): agarre en seco y, además de lo que quita el agua, en mojado. */
const KIND_DRY = [1, .93, .92, .96, .62, .52, .42], KIND_WET = [1, .58, .84, .66, .60, .45, .55];

/** 0 = seco … 1 = calle mojada del todo. */
export const wetness = (water: number) => sst(DAMP, FILM, water);
/** 0 … 1: cuánto lleva el agua a la rueda en vez del suelo. */
export function floating(water: number, speed: number): number { if (water < .0016) return 0; const deep = clamp((water - .002) / .006, 0, 1), from = FLOAT_THIN + (FLOAT_DEEP - FLOAT_THIN) * deep; return clamp((water - .0016) / .0026, 0, 1) * sst(from * .72, from * 1.25, speed); }

/** Curva del neumático `t` sobre un suelo: agua en metros, tipo de suelo, velocidad en m/s. */
export function groundGrip(t: TyreSet, water: number, kind: number, speed: number, o: Grip) {
  const w = wetness(water), k = kind | 0, late = 1 - SPEED * w * clamp(speed - 16.7, -12, 30), lift = 1 - .82 * floating(water, speed), dry = KIND_DRY[k] ?? 1, wet = KIND_WET[k] ?? 1, base = (dry + (wet - dry) * w) * late * lift;
  o.muX = t.muX * (1 + (t.wetX - 1) * w) * base; o.muY = t.muY * (1 + (t.wetY - 1) * w) * base;
  // en mojado el mejor deslizamiento es algo menor, y pasarse se paga más
  o.peakX = t.peakX * (1 - .12 * w); o.peakY = t.peakY * (1 - .10 * w); o.shape = t.shape + .08 * w; o.stiff = tan(Math.PI / 2 / o.shape);
}

/** Fuerza a lo largo (out[0]) y de lado (out[1]) para los deslizamientos sx, sy con la carga N. slide = velocidad de la goma sobre el suelo, m/s: al resbalar de verdad se calienta y agarra algo menos. */
export function tyreForce(t: TyreSet, g: Grip, sx: number, sy: number, N: number, slide: number, out: Float64Array) {
  const over = clamp(N / t.ref - 1, -.9, 3), load = 1 - t.fade * over, grow = 1 + .08 * clamp(over, -.8, 2); let px = g.peakX * grow, py = g.peakY * grow, mx = g.muX, my = g.muY, a = sx / px, b = sy / py, r = Math.sqrt(a * a + b * b); if (r < 1e-9) { out[0] = out[1] = 0; return; }
  // una rueda que ya resbala empuja justo contra su movimiento, sin distinguir largo y ancho
  if (r > 1) { const k = Math.min(1, (r - 1) * .30), p = (px + py) * .5, m = (mx + my) * .5; px += (p - px) * k; py += (p - py) * k; mx += (m - mx) * k; my += (m - my) * k; const q = 1 - .0045 * k * Math.min(slide, 40); mx *= q; my *= q; a = sx / px; b = sy / py; r = Math.sqrt(a * a + b * b); }
  const F = load * N * sin(g.shape * atan(g.stiff * r)) / r; out[0] = F * a * mx; out[1] = F * b * my;
}

/** Al revés: deslizamiento, en partes del mejor, que da la parte `k` (−1 … 1) de la fuerza máxima. */
export function slipFor(k: number, shape = 1.46): number { const x = Math.min(Math.abs(k), .995); return (k < 0 ? -1 : 1) * tan(asin(x) / shape) / tan(Math.PI / 2 / shape); }
