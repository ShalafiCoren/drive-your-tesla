/** Un coche inventado para el sintetizador: rellena una fila de mandos (controls.ts) sin juego ni física. Lo usan el banco de medidas (Node) y la página de escucha (navegador). */
import { C } from '../src/audio/controls.ts';

/** Sitio de los oídos de cada cámara vistos desde el coche: derecha, delante, arriba; mano derecha x, y; dentro; plantada. */
export const CAMARAS: Record<string, number[]> = { chase: [0, -5.9, 1.95, 1, 0, 0, 0], ras: [0, -4.6, .5, 1, 0, 0, 0], bonnet: [0, .9, 1.15, 1, 0, 0, 0], lado2m: [2, 2.05, 1.2, 0, 1, 0, 1], lado7m: [7.5, 0, 1.2, 0, 1, 0, 1], acera: [6, 0, 1.6, 0, 1, 0, 1], cockpit: [-.37, .1, 1.15, 1, 0, 1, 0] };

export interface Falso {
  /** km/h */ v: number; /** −1 … 1 */ par: number; cam: string; /** mm */ agua: number; /** 1 adelante, −1 atrás, 0 aparcado */ marcha: number;
  /** goma: cuánto está al límite 0 … 1 y m/s que desliza */ limite: number; desliza: number; /** piano, acera, pintura o nada */ piso: string; /** 0 … 1 */ mar: number; /** el aviso a peatones puede sonar */ aviso: number; /** sin motor delante */ trasera: boolean; /** el Model 3 de antes */ anterior: boolean;
  /** volumen: motor (con el aviso) y lo demás */ motor: number; resto: number;
}
export const FALSO: Falso = { v: 50, par: .12, cam: 'chase', agua: .35, marcha: 1, limite: 0, desliza: 0, piso: '', mar: 0, aviso: 1, trasera: false, anterior: false, motor: 1, resto: 1 };

/** Vueltas por segundo del motor: rueda de 0,335 m y reducción de 9,036. */
export const giro = (v: number) => v / (2 * Math.PI * .335) * 9.0363;

export function fila(x: Float32Array, q: Falso, salto: number, corte = 1): Float32Array {
  const c = CAMARAS[q.cam], v = q.v / 3.6; x.fill(0); x[C.speed] = v; x[C.turnsR] = giro(v); x[C.turnsF] = q.trasera ? 0 : giro(v); x[C.torqueR] = q.par; x[C.torqueF] = q.trasera ? 0 : q.par * .8; x[C.gear] = q.marcha; x[C.warn] = q.marcha ? q.aviso : 0; x[C.anterior] = q.anterior ? 1 : 0; x[C.jump] = salto; x[C.shot] = corte; x[C.rate] = 1;
  x[C.lx] = c[0]; x[C.ly] = c[1]; x[C.lz] = c[2]; x[C.rx] = c[3]; x[C.ry] = c[4]; x[C.inside] = c[5]; x[C.still] = c[6]; x[C.master] = .8; x[C.engine] = q.motor; x[C.effects] = q.resto; x[C.wallL] = x[C.wallR] = 9; x[C.traffic] = .8; x[C.alongC] = 1; x[C.sea] = q.mar; x[C.seaSide] = 1; x[C.open] = q.mar ? .8 : 0;
  for (let w = 0; w < 4; w++) { x[C.load + w] = x[C.touch + w] = 1; x[C.water + w] = q.agua; x[C.shake + w] = .04; x[C.limit + w] = q.limite; x[C.slide + w] = q.desliza; if (w & 1) { if (q.piso === 'piano') x[C.kerb + w] = 1; if (q.piso === 'acera') x[C.walk + w] = 1; } if (q.piso === 'pintura') x[C.paint + w] = 1; }
  return x;
}
