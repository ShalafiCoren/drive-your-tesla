// Un movimiento de la biblioteca en el esqueleto de la página del avatar. Lee los clips de al lado, que ya van ajustados a su cuerpo, a sus zapatos y a su falda.
// Usa el lector de siempre, clip.mjs, y la tabla esqueleto.json. Solo números, sin three.js.
//
//   const M = new Mueve(esqueleto, clipJson);
//   const { gira, cadera, cara } = M.en(segundos);
//     gira.Head   = [x, y, z, w]   lo que gira ese hueso respecto a su padre, desde el reposo, en los ejes del cuerpo: lo mismo que `pose`, pero en cuaternión
//     cadera      = [x, y, z]      metros que se mueve la cadera desde su reposo
//     cara        = { sonrisa, ojo_i, … }   los canales que traiga, o vacío
//     palo        = { p: [x, y, z], q: [x, y, z, w] }   solo si lleva algo en la mano (una bandera): dónde está el centro del puño y hacia dónde va el palo, que es su +Y,
//                   en los ejes del avatar (los de sus huesos). M.objeto dice su medida: de y a, los metros que asoma por abajo y por arriba del puño, y radio.
//                   Si la página suma giros propios al tronco o a los brazos, el palo se saca del hueso ya colocado: con g, lo que ha girado M.objeto.hueso en el mundo
//                   desde su reposo, y h, dónde está, el palo va en h + g·M.objeto.p con el giro g·M.objeto.q
//     bultos      = [[x, y, z, x, y, z, radio], …]   solo con el palo: la cabeza con su pelo, el tronco, la falda, las piernas y los brazos, para que la tela no los
//                   atraviese (tela.mjs). En los mismos ejes que el palo
//     formas      = { mouthSmileLeft, … }   esa cara con los nombres de la malla, para sumarla con cara(). Sin parpadeo ni mirada: esos los lleva la página
//
// En la página, dentro de aplicaPose(), el giro de cada hueso pasa a ser el de `pose` por el del movimiento. Así la mirada, la respiración y los gestos de la
// página se suman encima y nada fija la cabeza:
//
//     qa.setFromEuler(eu); if (mov) qa.multiply(qc.fromArray(mov.gira[n]));
//     … y la cadera: huesos.Hips.position.copy(repP.Hips).add(v3(mov.cadera).applyQuaternion(qPadre.Hips));
//
// Con un movimiento puesto, caidos() y pisa() no se llaman: los brazos y las piernas los lleva él.
import { Clip, Cuerpo, qconj, qmul, qrot } from './clip.mjs';

// de los canales del clip a las formas de ARKit, con las mismas cantidades que cara.mjs (el taller); prueba_pagina.mjs avisa si se separan
export const FORMAS = {
  sonrisa: { mouthSmileLeft: .85, mouthSmileRight: .85, cheekSquintLeft: .30, cheekSquintRight: .30 },
  abre: { jawOpen: .80, mouthUpperUpLeft: .35, mouthUpperUpRight: .35 },
  feliz: { eyeSquintLeft: .70, eyeSquintRight: .70 },
  ceja: { browInnerUp: .70, browOuterUpLeft: .45, browOuterUpRight: .45 },
};
export function formas(cara) {
  const r = {};
  for (const c in FORMAS) if (cara[c] > 0) for (const n in FORMAS[c]) r[n] = Math.min(1, (r[n] ?? 0) + cara[c] * FORMAS[c][n]);
  return r;
}

export class Mueve {
  constructor(esqueleto, json, { quieta = true } = {}) {       // quieta: anda sin moverse del sitio, para que no se salga del cuadro
    this.clip = new Clip(json);
    this.cuerpo = Cuerpo.deJson(esqueleto, json.cuerpo);
    this.quieta = quieta;
    this.dur = this.clip.dur;
    const o = json.notas?.objeto, i = o && this.cuerpo.huesos.indexOf(o.hueso), a = o && qconj(this.cuerpo.A[i]);
    this.objeto = o ? { ...o, p: qrot(a, o.p), q: qmul(a, o.q) } : null;      // el clip lo da respecto a la mano en cruz; aquí, respecto al reposo de este cuerpo
    this.suelo = this.cuerpo.suelo;                            // dónde está el suelo con esos zapatos: el mismo que -VEST.alza
  }

  en(t) {
    const { clip, cuerpo } = this, { giros, cadera } = clip.en(t);
    if (this.quieta && clip.bucle) cadera[2] -= clip.avance * t / clip.dur;
    const { R, X } = cuerpo.coloca(giros, cadera), gira = {};
    cuerpo.huesos.forEach((n, i) => { gira[n] = cuerpo.padre[i] < 0 ? R[i] : qmul(qconj(R[cuerpo.padre[i]]), R[i]); });
    const cara = Object.fromEntries(clip.escalares.map((n) => [n, clip.escalar(n, t)]));
    const r = { gira, cadera: [X[0][0] - cuerpo.H[0][0], X[0][1] + this.suelo - cuerpo.H[0][1], X[0][2] - cuerpo.H[0][2]], cara, formas: formas(cara) };
    if (this.objeto) {
      const i = cuerpo.huesos.indexOf(this.objeto.hueso), d = qrot(R[i], this.objeto.p);
      r.bultos = this.#bultos(R, X);
      r.palo = { p: [X[i][0] + d[0], X[i][1] + d[1] + this.suelo, X[i][2] + d[2]], q: qmul(R[i], this.objeto.q) };
    }
    return r;
  }

  #bultos(R, X) {                                              // el cuerpo en salchichas: de un punto a otro y con qué radio, a escala de este esqueleto
    const { H, huesos } = this.cuerpo, i = (n) => huesos.indexOf(n), k = Math.abs(H[i('LeftArm')][0] - H[i('RightArm')][0]) / .2624;
    const en = (n, x = 0, y = 0, z = 0) => { const p = X[i(n)], d = qrot(R[i(n)], [x * k, y * k, z * k]); return [p[0] + d[0], p[1] + d[1] + this.suelo, p[2] + d[2]]; };
    return [
      [...en('Head', 0, .02, -.02), ...en('Head', 0, .12, .01), .128 * k],                // la cabeza con el pelo
      [...en('Neck', 0, -.03, -.03), ...en('Neck', 0, .06, -.02), .10 * k],
      [...en('Spine1'), ...en('Spine2', 0, .07, .03), .135 * k],
      [...en('Hips', 0, .05, 0), ...en('Hips', 0, -.05, 0), .17 * k],
      [...en('Hips', 0, -.10, 0), ...en('Hips', 0, -.20, 0), .22 * k],                    // la falda
      ...['Left', 'Right'].flatMap((l) => [
        [...en(l + 'UpLeg', 0, -.12, 0), ...en(l + 'Leg'), .085 * k], [...en(l + 'Leg'), ...en(l + 'Foot'), .065 * k],
        [...en(l + 'Arm'), ...en(l + 'ForeArm'), .055 * k], [...en(l + 'ForeArm'), ...en(l + 'Hand'), .045 * k], [...en(l + 'Hand'), ...en(l + 'HandMiddle1'), .042 * k]]),
    ];
  }
}
