// Lector de clips de movimiento en JavaScript. Hace lo mismo que clip.py, que es de donde salen los clips; prueba_lectores.py compara los dos.
// Sin dependencias: solo números. Vale en el navegador y en node.
//
//   import { Clip, Cuerpo } from "./clip.mjs";
//   const cl = new Clip(json), cu = new Cuerpo(esqueleto, reposo);      // esqueleto: esqueleto.json; reposo: {Hips: [x, y, z], ...} en metros
//   const { giros, cadera } = cl.en(3.2);
//   const { R, X } = cu.coloca(giros, cadera);                          // R[i]: giro del reposo a la pose, en el mundo; X[i]: sitio del hueso i
//
// Ejes: Y arriba, +Z delante, +X la izquierda del personaje. Metros. Giros [x, y, z, w], como glTF y three.js.
// El orden de los huesos es el de esqueleto.json: cu.huesos[i] es el nombre del hueso i, cu.indice[nombre] su número.

// ------------------------------------------------------------------------------------------------ giros y vectores

const resta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const suma = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const por = (a, k) => a.map((x) => x * k);
const punto = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const largo = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0));
const unidad = (a) => por(a, 1 / Math.max(largo(a), 1e-12));

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (a) => [-a[0], -a[1], -a[2], a[3]];
export const qrot = (q, v) => {
  const t = por(cruz(q, v), 2), c = cruz(q, t);
  return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]];
};

// Base ortonormal por columnas: la primera es e1, la segunda lo más cerca posible de e2.
function marco(e1, e2) {
  const a = unidad(e1), b = unidad(resta(e2, por(a, punto(e2, a))));
  return [a, b, cruz(a, b)];
}

// Giro que lleva la pareja (de1, de2) a (a1, a2): el primero exacto, el segundo lo más cerca posible.
function lleva(de1, de2, a1, a2) {
  const A = marco(a1, a2), B = marco(de1, de2);
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[0][i] * B[0][j] + A[1][i] * B[1][j] + A[2][i] * B[2][j]));
  const t = [m[0][0] - m[1][1] - m[2][2], m[1][1] - m[0][0] - m[2][2], m[2][2] - m[0][0] - m[1][1], m[0][0] + m[1][1] + m[2][2]];
  let k = 0;
  for (let i = 1; i < 4; i++) if (t[i] > t[k]) k = i;
  const s = Math.sqrt(t[k] + 1) * 2;
  const xy = (m[0][1] + m[1][0]) / s, xz = (m[0][2] + m[2][0]) / s, yz = (m[1][2] + m[2][1]) / s;
  const wx = (m[2][1] - m[1][2]) / s, wy = (m[0][2] - m[2][0]) / s, wz = (m[1][0] - m[0][1]) / s;
  return unidad([[s / 4, xy, xz, wx], [xy, s / 4, yz, wy], [xz, yz, s / 4, wz], [wx, wy, wz, s / 4]][k]);
}

// ------------------------------------------------------------------------------------------------ el personaje

// "mixamorig:Hips", "mixamorigHips" (como lo deja three.js) o "Hips": el mismo hueso.
export const sinPrefijo = (n) => n.replace(/^mixamorig\d*[:_]?/i, "");

const DEDOS = ["Index", "Middle", "Ring", "Pinky"];

export class Cuerpo {
  // reposo: {hueso: [x, y, z]}, dónde está cada articulación en la postura de reposo; admite el prefijo de Mixamo y huesos de más.
  // suelo: altura de la suela. Si no se da, la bola del pie menos 3,4 cm, como en clip.py.
  constructor(esqueleto, reposo, { suelo } = {}) {
    if (esqueleto?.formato !== "esqueleto-T/1") throw new Error("esto no es un esqueleto-T/1");
    this.huesos = esqueleto.huesos.map((h) => h.n);
    this.indice = Object.fromEntries(this.huesos.map((n, i) => [n, i]));
    this.padre = esqueleto.huesos.map((h) => (h.p ? this.indice[h.p] : -1));
    const sitios = Object.fromEntries(Object.entries(reposo).map(([n, p]) => [sinPrefijo(n), p]));
    const faltan = this.huesos.filter((n) => !sitios[n]);
    if (faltan.length) throw new Error("al reposo le faltan huesos: " + faltan.join(", "));
    this.H = this.huesos.map((n) => Array.from(sitios[n], Number));
    this.A = esqueleto.huesos.map((h) => this.#alinea(h));
    this.suelo = suelo ?? Math.min(this.H[this.indice.LeftToeBase][1], this.H[this.indice.RightToeBase][1]) - 0.034;
    this.altura = this.H[0][1] - this.suelo; // de la suela a la cadera: la medida con la que se escalan los clips
  }

  // Desde una ficha de personajes\*.cuerpo.json
  static deJson(esqueleto, ficha) {
    return Object.assign(new Cuerpo(esqueleto, ficha.reposo, { suelo: ficha.suelo }), { suela: ficha.suela, cabeza: ficha.cabeza });
  }

  // Giro que lleva el reposo de un hueso a la postura canónica (brazos en cruz, palmas abajo, piernas a plomo).
  #alinea({ n, p, regla, hijo }) {
    if (regla === "fijo") return [0, 0, 0, 1];
    const s = n.startsWith("Left") ? 1 : -1, l = s > 0 ? "Left" : "Right";
    const H = (x) => this.H[this.indice[x]];
    const X = [s, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
    if (regla === "brazo") {
      const a = unidad(resta(H(l + "ForeArm"), H(l + "Arm"))), b = unidad(resta(H(l + "Hand"), H(l + "ForeArm")));
      const e = n.endsWith("ForeArm") ? b : a;
      let c = cruz(a, b);
      if (!(largo(c) > 0.14)) c = cruz(e, Z); // codo casi recto: su plano no se ve, se supone que dobla hacia delante
      return lleva(e, c, X, [0, -s, 0]);
    }
    if (regla === "mano" || regla === "dedo" || regla === "pulgar") {
      const lat = resta(H(l + "HandIndex1"), H(l + "HandPinky1"));
      if (regla !== "dedo") {
        const nud = por(DEDOS.map((d) => H(l + "Hand" + d + "1")).reduce(suma), 1 / 4);
        return lleva(resta(nud, H(l + "Hand")), lat, X, Z);
      }
      return lleva(hijo ? resta(H(hijo), H(n)) : resta(H(n), H(p)), lat, X, Z);
    }
    const f = resta(H(l + "ToeBase"), H(l + "Foot"));
    f[1] = 0;
    if (regla === "pierna") return lleva(resta(H(hijo), H(n)), f, [0, -1, 0], Z);
    if (regla === "pie") return lleva(f, Y, Z, Y);
    throw new Error("regla desconocida: " + regla);
  }

  // giros (52 x 4) locales de la postura canónica y cadera [x, y, z] en alturas de cadera, tal como los da Clip.en
  // -> R (52 x 4): giro del reposo a la pose, en el mundo; X (52 x 3): sitio de cada articulación, en metros.
  coloca(giros, cadera) {
    const G = [], R = [], X = [];
    for (let i = 0; i < this.huesos.length; i++) {
      const p = this.padre[i];
      G[i] = p < 0 ? Array.from(giros[i]) : qmul(G[p], giros[i]);
      R[i] = qmul(G[i], this.A[i]);
      X[i] = p < 0 ? por(Array.from(cadera), this.altura) : suma(X[p], qrot(R[p], resta(this.H[i], this.H[p])));
    }
    return { R, X };
  }

  // Lo que hay que poner en los nodos de un GLB para que el personaje haga la pose: el giro local de cada hueso.
  // reposoMundo[i]: giro en el mundo del nodo del hueso i, en reposo. padreMundo[i]: el de su nodo padre, sea hueso o no.
  // El sitio de la cadera es X[0], en el mundo; los demás huesos no cambian de sitio respecto a su padre.
  paraNodos(R, reposoMundo, padreMundo) {
    return this.huesos.map((_, i) => {
      const p = this.padre[i], de = p < 0 ? padreMundo[i] : qmul(R[p], padreMundo[i]);
      return unidad(qmul(qconj(de), qmul(R[i], reposoMundo[i])));
    });
  }
}

// ------------------------------------------------------------------------------------------------ el clip

export class Clip {
  // json: un clip-movimiento/1 ya leído.
  constructor(json) {
    if (json?.formato !== "clip-movimiento/1") throw new Error("esto no es un clip-movimiento/1");
    this.nombre = json.nombre;
    this.personaje = json.personaje;
    this.hz = json.hz;
    this.dur = json.dur;
    this.bucle = json.bucle ?? false; // el final empalma con el principio: t puede pasar de dur y sigue andando
    this.avance = json.avance ?? 0; // lo que se desplaza hacia delante (+Z) en cada vuelta, en alturas de cadera
    this.marcas = json.marcas ?? []; // [{t, n, nombre}]: las posturas con nombre y su instante
    this.apoyos = json.apoyos ?? []; // [{que, de, a, sitio}]: qué pisa o toca el suelo, y cuándo
    this.huesos = json.huesos;
    this.escalares = Object.keys(json.escalares ?? {});
    this.colgantes = Object.keys(json.colgantes ?? {});
    this.json = json;
  }

  // El segundo dentro de la vuelta, en muestras, y cuántas vueltas lleva. Sin bucle, fuera del clip se queda en el extremo.
  #vuelta(t) {
    const v = this.bucle ? Math.floor(t / this.dur) : 0;
    return [(t - v * this.dur) * this.hz, v];
  }

  // Curva B cúbica uniforme, en la muestra x.
  #lee(c, k, x) {
    const n = this.json.n;
    x = Math.min(Math.max(x, 0), n - 3);
    const i = Math.min(Math.floor(x), n - 4), f = x - i;
    const p = [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6];
    const s = [];
    for (let j = 0; j < k; j++) s[j] = p[0] * c[i * k + j] + p[1] * c[(i + 1) * k + j] + p[2] * c[(i + 2) * k + j] + p[3] * c[(i + 3) * k + j];
    return s;
  }

  // La pose en el segundo t: giros (52 x 4), locales de la postura canónica, y cadera [x, y, z] en alturas de cadera.
  // En un bucle, t puede pasar de dur: la cadera sigue avanzando. Para verlo sin moverse del sitio, resta avance * t / dur a cadera[2].
  en(t) {
    const [x, v] = this.#vuelta(t), cadera = this.#lee(this.json.cadera, 3, x);
    cadera[2] += v * this.avance;
    return { giros: this.json.giros.map((g) => unidad(this.#lee(g, 4, x))), cadera };
  }

  // Un canal suelto en el segundo t: la expresión de la cara y lo que traiga el clip (los nombres, en clip.escalares).
  escalar(nombre, t) {
    if (!this.json.escalares?.[nombre]) throw new Error("el clip no trae el escalar " + nombre);
    return this.#lee(this.json.escalares[nombre], 1, this.#vuelta(t)[0])[0];
  }

  // Algo que cuelga (pelo, bufanda), propio del personaje del clip: giro en el mundo y sitio en alturas de cadera (los nombres, en clip.colgantes).
  colgante(nombre, t) {
    if (!this.json.colgantes?.[nombre]) throw new Error("el clip no trae el colgante " + nombre);
    const [x, vu] = this.#vuelta(t), v = this.#lee(this.json.colgantes[nombre], 7, x);
    v[6] += vu * this.avance;
    return { giro: unidad(v.slice(0, 4)), sitio: v.slice(4) };
  }
}

export { resta, suma, por, punto, cruz, largo, unidad, lleva };
