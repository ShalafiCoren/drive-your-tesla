/** El volante que se ve. Las ruedas delanteras contestan a la tecla al momento; unas manos no pueden: arrancan suave, no giran el aro más deprisa de `speed` y hacen despacio las correcciones pequeñas.
 *  Solo es para la imagen: el coche nunca lo lee, así que nada de aquí retrasa la dirección. */
import { DT } from './params.ts';

export const RIM = {
  /** ángulo mayor, grados: 2,14 vueltas de tope a tope (2,00 en el anterior: cada coche dice el suyo) */
  most: 385,
  /** giro más rápido, °/s, y lo deprisa que puede cambiar, °/s² */
  speed: 760, push: 5200,
  /** parte del ángulo que falta que se recupera por segundo, en una corrección pequeña y en un giro grande; qué es pequeño y qué es grande, grados */
  calm: 7, quick: 11, small: 12, large: 90,
};

/** Grados del aro para un ángulo de las ruedas delanteras: el Model 3 lleva una cremallera de paso fijo, unas 11 vueltas de grado por grado (algo más corta en el anterior). */
export function rimAngle(steer: number, steerMax: number, most = RIM.most): number { return Math.max(-1, Math.min(1, steer / steerMax)) * most; }

export class Rim {
  /** grados, + = derecha, y grados por segundo */
  x = 0; v = 0;
  /** El coche se ha puesto en otro sitio. */
  set(x = 0) { this.x = x; this.v = 0; }
  /** Un paso de la física; objetivo en grados. */
  step(goal: number) {
    const miss = goal - this.x, far = Math.abs(miss), t = Math.min(1, Math.max(0, (far - RIM.small) / (RIM.large - RIM.small))), rate = RIM.calm + (RIM.quick - RIM.calm) * t * t * (3 - 2 * t);
    // no más deprisa de lo que se puede parar antes del objetivo
    const want = Math.sign(miss) * Math.min(RIM.speed, far * rate, Math.sqrt(1.4 * RIM.push * far)), most = RIM.push * DT; this.v += Math.min(most, Math.max(-most, want - this.v)); this.x += this.v * DT; return this.x;
  }
}
