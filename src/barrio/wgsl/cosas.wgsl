// Las cosas de la calle de dia (cosas.ts): coches aparcados (tu-barrio/coches/haz.py) y farolas, semaforos, contenedores, senales y lo demas (tu-barrio/mundo/haz_cosas.py). Una fila por cosa a la vista.
struct Cosa { a: vec4f, b: vec4f }                                          // x, y, z, rumbo · cuesta (delante arriba), vuelco (izquierda arriba), azar, tinte
@group(2) @binding(0) var<storage, read> cosas: array<Cosa>;
@group(2) @binding(1) var letrasM: texture_2d<f32>;                       // cifras y letras: cuanto falta para el borde de cada una (letras() en haz_cosas.py)

struct CosaIn { @location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) mat: vec4f, @builtin(instance_index) k: u32 }
struct CosaOut { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) n: vec3f, @location(2) local: vec3f, @location(3) uva: vec3f, @location(4) @interpolate(flat) que: vec3u, @location(5) ojo: vec3f /* de aqui a la camara, en los ejes de la cosa */ }
/** Derecha, delante y arriba de una cosa, con su rumbo, su cuesta y su vuelco. */
fn cosa_ejes(c: Cosa) -> mat3x3f {
  let s = sin(c.a.w); let k = cos(c.a.w); let R = vec3f(k, -s, 0); let U = vec3f(s, k, 0); let Z = vec3f(0, 0, 1); let sp = sin(c.b.x); let cp = cos(c.b.x); let sr = sin(c.b.y); let cr = cos(c.b.y);
  let U1 = U * cp + Z * sp; let Z1 = Z * cp - U * sp; return mat3x3f(R * cr - Z1 * sr, U1, Z1 * cr + R * sr);
}
@vertex fn cosa_vs(v: CosaIn) -> CosaOut {
  // las cosas llevan en el tinte los centimetros que pasan de la altura de su malla (se alarga el poste: lo de arriba sube entero) y, en un semaforo de baculo, los palmos que sale el brazo (4,4 m en la malla)
  let c = cosas[v.k]; let E = cosa_ejes(c); let mat = u32(v.mat.x * 255 + .5); let talla = u32(c.b.w + .5) >> 4u; var p = v.pos; var n = oct_decode(v.nrm);
  // las ruedas de los que circulan giran: en la goma y en la llanta, las uv dicen donde esta el centro de su rueda (metros / 2,55 por delante o por detras, y metros / 0,5 de alto)
  if (mat == 4u || mat == 5u) { let g = f32((u32(c.b.w + .5) >> 7u) & 1023u) * .0061359; let e = vec2f(sign(p.y) * v.mat.z * 2.55, v.mat.w * .5); let R = mat2x2f(cos(g), -sin(g), sin(g), cos(g)); if (g > 0) { p = vec3f(p.x, e + R * (p.yz - e)); n = vec3f(n.x, R * n.yz); } }
  if (mat >= 16u) { let brazo = talla >> 12u; p.z += select(0.0, f32(i32(talla & 4095u) - 2048) * .01, p.z > select(1.62, 3.8, brazo > 0u)); p.x -= select(0.0, f32(brazo) * .1 - 4.4, brazo > 0u && p.x < -2.32); }
  var o: CosaOut; o.rel = c.a.xyz + E * p - V.cam; o.n = E * n; o.local = v.pos;
  o.pix = V.viewProj * vec4f(o.rel * select(1.0, .985, mat == 34u || mat == 39u || mat == 40u), 1);      // lo que va a ras de suelo, un poco mas cerca por el mismo rayo: gana al asfalto aunque este tenga ahi un par de centimetros de lomo
  o.uva = vec3f(v.mat.z, v.mat.w, v.mat.y); o.ojo = -o.rel * E; o.que = vec3u(mat, u32(c.b.w + .5), u32(c.b.z * 65535)); return o;
}

const PINTURA = array<vec3f, 8>(vec3f(.62, .63, .63), vec3f(.075, .080, .086), vec3f(.012, .012, .014), vec3f(.012, .045, .19), vec3f(.29, .008, .010), vec3f(.34, .35, .36), vec3f(.11, .008, .014), vec3f(.040, .075, .060));
/** Tapas de los contenedores: verde oscuro, amarilla, azul, gris. */
const TAPAS = array<vec3f, 4>(vec3f(.027, .069, .061), vec3f(.60, .37, .015), vec3f(.018, .070, .26), vec3f(.10, .105, .11));
const LUCES = array<vec3f, 5>(vec3f(1, .035, .012), vec3f(1, .36, .010), vec3f(.03, .85, .36), vec3f(1, .035, .012), vec3f(.03, .85, .36));
/** Lo que refleja una chapa en la calle: cielo por arriba, casas claras a los lados, asfalto por abajo. */
fn reflejo_dia(r: vec3f, ancho: f32, L: AmbientCube) -> vec3f {
  let suelo = ambient_eval(L, vec3f(r.xy * .4, -1)); let casas = ambient_eval(L, normalize(vec3f(r.xy, .05))) * .62; let cielo = sky_color(normalize(vec3f(r.xy, max(r.z, .03))));
  let a = atan2(r.y, r.x); let alto = .16 + .05 * sin(a * 5.0 + 1.3) + .03 * sin(a * 13.0); let w = max(ancho, .05); return mix(mix(suelo, casas, smoothstep(-.16, .10, r.z)), cielo, smoothstep(alto - w, alto + w, r.z));
}

// ---------------------------------------------------------------- senales
/** PROHIBIDO APARCAR EN LA PINADA, a nueve letras por linea; 99 = nada. */
const CARTEL = array<u32, 36>(21u, 22u, 30u, 15u, 33u, 10u, 33u, 12u, 30u, 31u, 21u, 31u, 22u, 11u, 31u, 22u, 99u, 99u, 32u, 20u, 99u, 18u, 31u, 99u, 99u, 99u, 99u, 21u, 33u, 20u, 31u, 12u, 31u, 99u, 99u, 99u);
/** Una letra o una cifra en p (5 de ancho por 7 de alto, y hacia abajo): 1 dentro, 0 fuera; w = lo que mide ahi un punto de la imagen. Orden: 0-9, BCDFGHJKLMNPRSTVWXYZ, O, A, E, I, U, Q. */
fn letra(k: u32, p: vec2f, w: f32) -> f32 {
  if (k > 35u || any(p < vec2f(-.7)) || p.x > 5.7 || p.y > 7.7) { return 0; } let uv = (vec2f(f32(k % 9u), f32(k / 9u)) * vec2f(40, 52) + 5 + p * 6) / vec2f(360, 208);
  let d = (textureSampleLevel(letrasM, linearClamp, uv, 0.0).r * 255 - 128) / 76.2; let b = clamp(w * .6, .05, 1.2); return smoothstep(-b, b, d);
}
/** Lo que falta para un palo redondo de a a b; negativo, dentro. */
fn palo(p: vec2f, a: vec2f, b: vec2f, r: f32) -> f32 { let e = b - a; return length(p - a - e * clamp(dot(p - a, e) / dot(e, e), 0, 1)) - r; }
fn caja(p: vec2f, h: vec2f, r: f32) -> f32 { let q = abs(p) - h + r; return length(max(q, vec2f(0))) + min(max(q.x, q.y), 0.0) - r; }
/** Color de una senal en p (−1 … 1, y hacia arriba), por numero: 0 ceda el paso, 1 stop, 2 direccion prohibida, 3 limite de 30, 4 prohibido adelantar, 5 paso de peatones, 6 placa azul, 7 no aparcar en la pinada, 8 curva a la derecha, 9 curva a la izquierda, 10 al ecoparque. */
fn senal(cual: u32, p: vec2f, w: f32) -> vec3f {
  let rojo = vec3f(.45, .012, .015); let blanco = vec3f(.72); let negro = vec3f(.015); let azul = vec3f(.010, .060, .32); let r = length(p);
  switch cual {
    case 0u: { let d = max(p.y, max(dot(p, vec2f(.866, -.5)), dot(p, vec2f(-.866, -.5)))); return mix(blanco, rojo, smoothstep(.29 - w, .29 + w, d)); }
    case 1u: { let q = abs(p); let d = max(max(q.x, q.y), (q.x + q.y) * .7071); let c = vec2f(p.x + .62, .27 - p.y) * vec2f(23 / 1.24, 7 / .54); let k = u32(clamp(floor(c.x / 6), 0, 3)); let t = letra(array<u32, 4>(23u, 24u, 30u, 21u)[k], vec2f(c.x - f32(k) * 6, c.y), w * 15); return mix(rojo, blanco, max(t, smoothstep(.83 - w, .83 + w, d))); }
    case 2u: { let barra = (1 - smoothstep(.17 - w, .17 + w, abs(p.y))) * (1 - smoothstep(.74 - w, .74 + w, abs(p.x))); return mix(rojo, blanco, max(barra, smoothstep(.95 - w, .95 + w, r))); }
    case 3u: { let c = vec2f(p.x + .46, .40 - p.y) * vec2f(11 / .92, 7 / .80); let k = u32(clamp(floor(c.x / 6), 0, 1)); let t = letra(3u - 3u * k, vec2f(c.x - f32(k) * 6, c.y), w * 10); return mix(mix(blanco, negro, t), rojo, smoothstep(.72 - w, .72 + w, r)); }
    case 5u: {                                                               // paso de peatones: triangulo blanco y alguien que cruza andando hacia la izquierda, con las rayas debajo
      let d = max(-p.y - .62, dot(vec2f(abs(p.x), p.y), vec2f(.866, .5)) - .42); let raya = smoothstep(.25 + w * 3, .25 - w * 3, abs(fract(p.x * 3.1 + .5) - .5)) * smoothstep(-.37 + w, -.37 - w, p.y) * smoothstep(-.575 - w, -.575 + w, p.y);
      var q = min(length(p - vec2f(-.045, .395)) - .082, palo(p, vec2f(-.015, .215), vec2f(.030, .02), .078));      // cabeza y tronco, echado hacia delante
      q = min(q, min(palo(p, vec2f(-.035, .245), vec2f(-.150, .115), .032), palo(p, vec2f(-.150, .115), vec2f(-.235, .165), .028)));      // brazos
      q = min(q, min(palo(p, vec2f(.020, .245), vec2f(.135, .120), .032), palo(p, vec2f(.135, .120), vec2f(.150, .010), .028)));
      q = min(q, min(palo(p, vec2f(.012, .0), vec2f(-.100, -.135), .046), min(palo(p, vec2f(-.100, -.135), vec2f(-.150, -.295), .037), palo(p, vec2f(-.150, -.300), vec2f(-.215, -.300), .028))));      // la pierna de delante, con su pie
      q = min(q, min(palo(p, vec2f(.045, .0), vec2f(.105, -.150), .046), min(palo(p, vec2f(.105, -.150), vec2f(.225, -.255), .036), palo(p, vec2f(.225, -.255), vec2f(.215, -.310), .026))));      // la de detras, empujando con la punta
      let orla = smoothstep(.935 - w, .935 + w, max(abs(p.x), abs(p.y))); return mix(mix(azul, mix(blanco, negro, max(raya, smoothstep(w, -w, q))), smoothstep(w, -w, d)), blanco, orla);
    }
    case 11u: {                                                              // prohibido girar a la derecha: la flecha que tuerce, tachada
      let x = p * .58 - vec2f(.0, .035); let c = x - vec2f(.045, -.085); let arco = max(abs(length(c) - .155) - .055, max(c.x, -c.y)); let tallo = min(palo(x, vec2f(-.110, -.235), vec2f(-.110, -.085), .055), max(arco, -.2)); let e = x - vec2f(.045, .070);
      let q = min(tallo, max(-e.x - .02, max(dot(e, vec2f(.55, .835)), dot(e, vec2f(.55, -.835))) - .118)); return mix(mix(blanco, negro, smoothstep(w, -w, q)), rojo, max(smoothstep(.80 - w, .80 + w, r), smoothstep(.075 + w, .075 - w, abs(dot(p, vec2f(.707, .707))))));
    }
    case 7u: {
      let l = u32(clamp(floor((.66 - p.y) / .33), 0, 3)); var C = CARTEL; let largo = array<f32, 4>(53, 41, 29, 35)[l]; let c = vec2f(p.x / .0262 + largo * .5, (.66 - p.y - f32(l) * .33) / .0262 - 2.8); let k = u32(clamp(floor(c.x / 6), 0, 8)); let t = letra(C[l * 9 + k], vec2f(c.x - f32(k) * 6, c.y), w * 38);
      // de lejos no se leen las letras, pero se ve que hay cuatro renglones; y de muy lejos, un gris
      let renglon = .42 * step(0.0, c.y) * step(c.y, 7.0) * step(0.0, c.x) * step(c.x, largo); let gris = .17 * step(abs(p.y), .66) * step(abs(p.x), .70); let texto = mix(mix(t, renglon, smoothstep(.022, .050, w)), gris, smoothstep(.09, .17, w));
      let e = max(abs(p.x) - .745, abs(p.y) - .925); return mix(vec3f(.80), negro, max(texto, smoothstep(-.012 - w, 0.0, e) * smoothstep(.028 + w, .016, e)));
    }
    case 4u: {                                                               // dos coches vistos por detras: rojo el que adelanta, negro el otro
      let q = vec2f(abs(p.x) - .31, p.y + .03); let techo = max(caja(q - vec2f(0, .13), vec2f(.17, .13), .05), dot(vec2f(abs(q.x), q.y), vec2f(.93, .37)) - .215); let ruedas = caja(vec2f(abs(q.x) - .155, q.y + .235), vec2f(.050, .070), .02);
      let luna = max(caja(q - vec2f(0, .135), vec2f(.115, .055), .02), dot(vec2f(abs(q.x), q.y), vec2f(.93, .37)) - .16); let coche = smoothstep(w, -w, min(min(caja(q + vec2f(0, .07), vec2f(.235, .125), .05), techo), ruedas)) * (1 - smoothstep(w, -w, luna));
      return mix(mix(blanco, select(negro, rojo, p.x < 0), coche), rojo, smoothstep(.80 - w, .80 + w, r));
    }
    case 8u, 9u: {                                                           // triangulo de peligro con una flecha que tuerce
      let d = max(-p.y, max(dot(p, vec2f(.866, .5)), dot(p, vec2f(-.866, .5)))); let x = vec2f(select(p.x, -p.x, cual == 9u), p.y); let c = x - vec2f(.045, -.085); let arco = max(abs(length(c) - .155) - .055, max(c.x, -c.y));
      let tallo = min(palo(x, vec2f(-.110, -.235), vec2f(-.110, -.085), .055), max(arco, -.2)); let e = x - vec2f(.045, .070); let punta = max(-e.x - .02, max(dot(e, vec2f(.55, .835)), dot(e, vec2f(.55, -.835))) - .118); let q = min(tallo, punta);
      return mix(mix(blanco, negro, smoothstep(w, -w, q)), rojo, smoothstep(.33 - w, .33 + w, d));
    }
    case 10u: { let c = vec2f((p.x + .86) / .0245, (.085 - p.y) / .0245); let k = u32(clamp(floor(c.x / 6), 0, 8)); let t = letra(array<u32, 9>(32u, 11u, 30u, 21u, 31u, 22u, 35u, 34u, 32u)[k], vec2f(c.x - f32(k) * 6, c.y), w * 41); let q = vec2f(p.x - .66, abs(p.y)); let f = max(step(abs(q.x), .20) * step(q.y, .03), step(.04, q.x) * step(q.x + q.y * 1.3, .24)); let e = max(abs(p.x) - .965, abs(p.y) - .185); return mix(blanco, negro, max(max(mix(t, .3, smoothstep(.02, .05, w)), f), smoothstep(-w, w, e))); }
    default: { return azul; }
  }
}

/** Una matricula inventada, cuatro cifras y tres letras, en q = metros desde su esquina de arriba a la izquierda. punto = lo que mide un punto de la imagen. */
fn matricula(q: vec2f, seed: u32, punto: f32) -> vec3f {
  let blanco = vec3f(.66); if (q.x < .044) {                                 // la banda azul: doce estrellas y una E
    let e = q - vec2f(.022, .036); let g = atan2(e.y, e.x) * 12 / (2 * PI); let estrella = 1 - smoothstep(.0014, .0014 + max(punto, .0004), length(vec2f((fract(g + .5) - .5) * .0058, length(e) - .0110))); let E = letra(32u, vec2f((q.x - .0135) / .0034, (q.y - .070) / .0038), punto / .0036);
    return mix(mix(vec3f(.010, .045, .30), vec3f(.75, .52, .02), estrella * (1 - smoothstep(.002, .006, punto))), blanco, E); } let x = (q.x - .054) / .0100; let sitio = x - select(0.0, 3.0, x >= 24); let k = u32(clamp(floor(sitio / 6), 0, 6)); var t = 0.0;
  if (x < 24 || x >= 27) { let h = fract(sin(f32(seed) * .137 + f32(k) * 4.71) * 43758.5); let cual = select(10u + u32(h * 19.99), u32(h * 9.99), k < 4u); t = letra(cual, vec2f(sitio - f32(k) * 6, (q.y - .0165) / .0110), punto / .0105); }
  let borde = min(min(q.x, .52 - q.x), min(q.y, .11 - q.y)); return mix(blanco, vec3f(.012), max(mix(t, .30 * step(.017, q.y) * step(q.y, .093), smoothstep(.006, .016, punto)), step(borde, .003)));
}
/** Ruido suave, 0 … 1. */
fn mancha(p: vec2f) -> f32 { let c = floor(p); let f = p - c; let u = f * f * (3 - 2 * f); let g = vec2u(vec2i(c) + 32768); let k = g.x * 7919u + g.y * 104729u; return mix(mix(hash1(k), hash1(k + 7919u), u.x), mix(hash1(k + 104729u), hash1(k + 112648u), u.x), u.y); }
/** Una tapa de hierro colado: lo que sobresale en cada sitio, 0 o 1. Aro, junta, y dentro un dibujo de losanges con un disco en medio; p = −1 … 1. */
fn tapa_alto(p: vec2f) -> f32 {
  let r = length(p); let g = abs(fract(vec2f(p.x + p.y, p.x - p.y) * 3.1) - .5); let losange = smoothstep(.40, .34, max(g.x, g.y)) * smoothstep(.27, .30, r) * smoothstep(.79, .76, r);
  return max(losange, max(smoothstep(.86, .885, r), smoothstep(.22, .19, r) * (1 - .8 * smoothstep(.02, .0, abs(r - .12) - .012))));
}
/** El cartel de la parada: un helado y tres renglones, inventado. q = metros desde la esquina de abajo a la izquierda (1,20 x 1,80); w = un punto de la imagen, m. */
fn cartel_parada(q: vec2f, w: f32) -> vec3f {
  let e = max(w, .002); let borde = min(min(q.x, 1.2 - q.x), min(q.y, 1.8 - q.y)); let p = q - vec2f(.60, .74); var c = mix(vec3f(.95, .55, .16), vec3f(.03, .42, .50), smoothstep(.30, .36, q.y + .035 * sin(q.x * 9)));
  let rayo = step(.5, fract(atan2(p.y - .22, p.x) * 14 / (2 * PI))); c = mix(c, vec3f(.10, .54, .60), rayo * smoothstep(.34, .40, q.y + .035 * sin(q.x * 9)) * (1 - smoothstep(.20, .60, w)));
  // el cucurucho, con su rejilla, y dos bolas
  let k = max(abs(p.x) * .92 - (p.y + .46) * .39, p.y - .02); let reja = max(smoothstep(.40, .46, abs(fract((p.x + p.y * .45) * 9) - .5)), smoothstep(.40, .46, abs(fract((p.x - p.y * .45) * 9) - .5)));
  c = mix(c, mix(vec3f(.62, .31, .07), vec3f(.36, .15, .03), reja * .8), 1 - smoothstep(-e, e, k));
  let b1 = length((p - vec2f(0, .10)) * vec2f(1, 1.08)) - .215; let gota = min(b1, max(abs(abs(p.x) - .12) - .035, abs(p.y + .06) - .06)); c = mix(c, vec3f(.80, .22, .30) * (1.08 - .5 * smoothstep(-.1, .2, p.x)), 1 - smoothstep(-e, e, gota));
  let b2 = length(p - vec2f(.01, .36)) - .185; c = mix(c, vec3f(.86, .74, .50) * (1.08 - .45 * smoothstep(-.1, .2, p.x)), 1 - smoothstep(-e, e, b2)); c = mix(c, vec3f(.55, .01, .02), 1 - smoothstep(-e, e, length(p - vec2f(.03, .575)) - .05));
  // HELADOS, y debajo SABOR A VERANO
  let a = vec2f((q.x - .60) / .0225 + 20.5, (1.70 - q.y) / .0225); let n = u32(clamp(floor(a.x / 6), 0, 6)); let t = letra(array<u32, 7>(15u, 32u, 18u, 31u, 12u, 30u, 23u)[n], vec2f(a.x - f32(n) * 6, a.y), w / .0225);
  let d = vec2f((q.x - .60) / .0105 + 41.5, (.205 - q.y) / .0105); let m = u32(clamp(floor(d.x / 6), 0, 13)); let u = letra(array<u32, 14>(23u, 31u, 10u, 30u, 22u, 99u, 31u, 99u, 25u, 32u, 22u, 31u, 20u, 30u)[m], vec2f(d.x - f32(m) * 6, d.y), w / .0105);
  c = mix(c, vec3f(.86, .85, .80), max(t, u)); return mix(vec3f(.80), c, smoothstep(.028, .028 + e, borde));
}
/** Las dos opticas de cada faro, por modelo: metros del medio a cada una, su radio, y metros que cae hacia fuera el medio de las dos. Radio 0 = una tira de luz (coches\haz.py). */
const TONOS = array<vec3f, 6>(vec3f(1), vec3f(.553, .478, .439), vec3f(.627, .525, .455), vec3f(.478, .416, .384), vec3f(.420, .396, .376), vec3f(.541, .522, .471));      // colores de tapa vistos en las aceras (haz_cosas.py)
const FAROS = array<vec3f, 10>(vec3f(.105, .062, -.03), vec3f(.105, .062, -.03), vec3f(0), vec3f(.115, .080, 0), vec3f(.115, .066, 0), vec3f(0), vec3f(.115, .070, 0), vec3f(0), vec3f(.100, .062, 0), vec3f(.095, .050, 0));
/** Lo que se ve dentro de un coche por una ventanilla: p, d = sitio y rayo en los ejes del coche (derecha, delante, arriba); talla = delante, detras y alto del habitaculo; calle = lo que hay fuera, por el otro lado. */
fn habitaculo(p: vec3f, d: vec3f, talla: vec3f, calle: vec3f, tela: vec3f) -> vec3f {
  let g = select(d, vec3f(1e-4), abs(d) < vec3f(1e-4)); let sale = max((vec3f(-.70, talla.y, .42) - p) / g, (vec3f(.70, talla.x, talla.z - .07) - p) / g); var t = max(min(sale.x, min(sale.y, sale.z)), 0.0); let q = p + g * t;
  let cristal = step(sale.x, sale.z) * smoothstep(talla.z * .60, talla.z * .60 + .03, q.z) * smoothstep(talla.z - .10, talla.z - .14, q.z) * max(step(sale.y, sale.x), smoothstep(.06, .09, abs(q.y + .12))); var c = mix(tela * (.4 + .5 * smoothstep(.4, talla.z, q.z)), calle, cristal * .34);
  for (var k = 0; k < 2; k++) {                                              // respaldos y reposacabezas de las dos filas, de esquinas redondas
    let u = (mix(talla.x, talla.y, .42 + .42 * f32(k)) - p.y) / g.y; if (u <= 0 || u >= t) { continue; } let s = p + g * u; let h = talla.z; let x = abs(abs(s.x) - .36);
    let cabeza = length(max(vec2f(x, abs(s.z - h * .745)) - vec2f(.075, .035), vec2f(0))) - .055; let espalda = length(max(vec2f(x, abs(s.z - h * .33)) - vec2f(.155, h * .33 - .09), vec2f(0))) - .09; let hay = min(cabeza, min(espalda, max(x - .03, abs(s.z - h * .67) - .05)));
    if (hay < 0) { c = tela * (.35 + .55 * smoothstep(h * .3, h * .85, s.z)) * (.75 + .25 * smoothstep(.0, -.05, hay)); t = u; }
  }
  return c;
}
/** Habitaculo de cada modelo, en el orden de coches.pack: delante, detras y alto, m. */
const HABITACULO = array<vec3f, 10>(vec3f(.95, -1.75, 1.60), vec3f(1.0, -1.55, 1.42), vec3f(1.0, -1.2, 1.75), vec3f(.80, -1.45, 1.50), vec3f(.75, -1.50, 1.44), vec3f(.70, -1.60, 1.62), vec3f(1.0, -1.9, 1.80), vec3f(.75, -1.50, 1.52), vec3f(.75, -1.40, 1.39), vec3f(.75, -1.35, 1.42));
/** La otra cara de cada color: cada coche queda en algun punto entre las dos. */
const PINTURA2 = array<vec3f, 8>(vec3f(.56, .55, .50), vec3f(.13, .15, .17), vec3f(.022, .022, .030), vec3f(.022, .095, .26), vec3f(.17, .006, .012), vec3f(.36, .33, .27), vec3f(.10, .045, .022), vec3f(.075, .10, .045));
/** Cuanto tiene de metalizada cada pintura: el blanco y el rojo, nada; debajo del barniz solo hay color, y con brillo propio salian rosas. */
fn metalico(k: u32) -> f32 { return array<f32, 8>(0, 1, .4, .7, 0, 1, .5, .7)[k]; }
fn cosa_color(i: CosaOut, simple: bool) -> vec3f {
  var P = PINTURA; var luz = vec3f(0); let P0 = i.rel + V.cam; let geo = normalize(i.n); let v = normalize(-i.rel); let az = f32(i.que.z) / 65535; var s = surface_default(); s.normal = geo; s.geo = geo; s.coatNormal = geo; s.f0 = .04; s.coatRough = .05; s.ao = i.uva.z; let mat = i.que.x; let refl = reflect(-v, geo); let ancho = fwidth(refl.z); let talla = max(fwidth(i.local.x), fwidth(i.local.z)); let punto = 2 * max(fwidth(i.uva.x), fwidth(i.uva.y));
  let pa = vec4f(dpdx(i.rel), dpdx(i.local.x)); let pb = vec4f(dpdy(i.rel), dpdy(i.local.x)); let pc = vec2f(dpdx(i.local.y), dpdy(i.local.y));
  let polvo = sat(smoothstep(.75, .15, i.local.z) * .5 + .10) * az;          // polvo de la calle, por abajo y mas en unos que en otros
  switch mat {
    case 0u: { var P2 = PINTURA2; let otra = fract(az * 37.7); s.albedo = mix(mix(P[i.que.y & 7u], P2[i.que.y & 7u], otra * otra), vec3f(.20, .17, .13), polvo * .45); let brilla = metalico(i.que.y & 7u); s.f0 = .04 * brilla; s.rough = mix(.95, .42, brilla); s.coat = 1 - polvo * .6; s.coatRough = mix(.035, .22, polvo); }
    case 1u: { s.albedo = vec3f(.006); s.rough = .6; s.f0 = 0; s.coat = 1; s.coatRough = .03; s.ao *= .2; }
    case 2u: { s.albedo = vec3f(.020); s.rough = .55; }
    case 3u: { s.albedo = vec3f(.42); s.metal = 1; s.rough = .25; }
    case 4u: { s.albedo = mix(vec3f(.019), vec3f(.080, .072, .060), polvo * .45); s.rough = .88; }
    case 5u: { s.albedo = vec3f(.37, .37, .365) * mix(.20, 1.0, smoothstep(.12, .34, fract(az * 7.3))) * mix(1.0, .72, polvo); s.metal = .35; s.rough = .38; s.coat = .4; s.coatRough = .10; }
    case 6u: {                                                               // piloto: detras del plastico rojo, un reflector de rayas finas
      let q = fract(vec2f(i.local.x + i.local.y * .3, i.local.z) * vec2f(26, 62)); let r = mix(smoothstep(.0, .5, q.y) * smoothstep(1.0, .5, q.y) * (.6 + .4 * smoothstep(.1, .4, abs(q.x - .5))), .42, smoothstep(.004, .014, talla));
      s.albedo = mix(vec3f(.13, .003, .003), vec3f(.46, .022, .016), r); s.rough = .3; s.coat = 1; s.coatRough = .03; if (((i.que.y >> 17u) & 1u) == 1u) { luz = vec3f(1, .02, .008) * (.35 + .65 * r) * max(F.sun * lum(F.sunColor) / PI, .25) * .62; } }
    case 7u: { s.albedo = vec3f(.050, .052, .055); s.rough = .3; s.coat = 1; s.coatRough = .02; }
    case 8u: { s.albedo = matricula(i.uva.xy * vec2f(.52, .11), i.que.z, talla); s.rough = .4; s.coat = .4; s.coatRough = .15; }
    case 16u: { s.albedo = vec3f(.34, .35, .36) * (.88 + .16 * az); s.metal = .25; s.rough = .48; }
    case 17u: { let g = fract(sin(floor(atan2(i.local.y, i.local.x) * 7.0) * 12.99 + az * 78.2) * 43758.5); let seco = smoothstep(1.2, 0.0, i.local.z); s.albedo = mix(vec3f(.150, .098, .058), vec3f(.235, .175, .120), g * .7) * (.8 + .3 * az) * (1 - .35 * seco); s.rough = .88; }
    case 18u: { s.albedo = vec3f(.62, .61, .58); s.rough = .35; }
    case 19u: { let nervio = 1 - .16 * smoothstep(.40, .46, abs(fract(i.local.x * 4.2) - .5)) * step(i.local.z, 1.10); s.albedo = mix(vec3f(.109, .133, .138), vec3f(.159, .178, .198), az) * nervio * mix(1.0, .75, polvo); s.rough = .55; }
    case 20u: { s.albedo = vec3f(.022); s.rough = .7; }
    case 21u: { s.albedo = senal(i.que.y & 15u, i.uva.xy * 2 - 1, punto); s.rough = .32; s.ao = 1; }
    case 22u: { s.albedo = vec3f(.40, .41, .42); s.metal = .3; s.rough = .4; }
    case 23u: { let franja = step(abs(i.local.z - .72), .07); s.albedo = mix(vec3f(.62, .40, .008), vec3f(.012, .035, .16), franja); s.rough = .4; }
    case 24u: { s.albedo = vec3f(.46, .44, .39); s.rough = .25; s.coat = .6; }
    case 25u: { s.albedo = vec3f(.17, .175, .18); s.rough = .55; }
    case 26u: { s.albedo = vec3f(.212, .223, .238) * (.92 + .16 * az); s.metal = .2; s.rough = .5; }
    case 27u: { s.albedo = vec3f(.012, .032, .125); s.rough = .42; s.coat = .35; s.coatRough = .25; }
    case 28u: { s.albedo = vec3f(.085, .27, .50); s.rough = .5; }
    case 29u: {                                                              // un cristal de semaforo: cual es viaja en la oclusion; se enciende segun el estado (0 verde, 1 ambar, 2 rojo)
      let k = min(u32(i.uva.z * 255 + .5), 4u); let e = i.que.y & 3u; let on = (k == 0u && e == 2u) || (k == 1u && e == 1u) || (k == 2u && e == 0u) || (k == 3u && e != 2u) || (k == 4u && e == 2u); let p = i.uva.xy * 2 - 1; var forma = 1.0;
      if (k > 2u) { let pie = select(step(abs(p.x), .15), step(abs(abs(p.x - .04) + .42 * (p.y + .08)), .10), k == 4u) * step(-.72, p.y) * step(p.y, -.05); forma = max(max(step(length(p - vec2f(0, .56)), .17), step(abs(p.x), .19) * step(-.08, p.y) * step(p.y, .36)), pie); }
      let led = mix(.35 + .9 * smoothstep(.48, .26, length(fract(p * 5.5) - .5)), .80, smoothstep(.05, .16, punto)); var C = LUCES; s.ao = 1; s.albedo = vec3f(.014); s.rough = .35; s.coat = .8; s.coatRough = .08;
      if (on) { luz = C[k] * forma * led * max(F.sun * lum(F.sunColor) / PI, .25) * 2.4; }
    }
    case 30u: { let franja = step(abs(i.local.z - .445), .045) + step(abs(i.local.z - .61), .045); s.albedo = mix(select(vec3f(.0137, .195, .124), vec3f(.018, .098, .352), (i.que.y & 15u) == 1u), vec3f(.74, .79, .76), min(franja, 1)) * (.8 + .3 * az) * mix(1.0, .7, smoothstep(.12, .0, i.local.z)); s.rough = .6; }
    case 31u: { s.albedo = vec3f(.50, .49, .45); s.rough = .45; }
    case 32u: { var T = TAPAS; s.albedo = T[i.que.y & 3u] * (.9 + .3 * az); s.rough = .5; }
    case 33u: { s.albedo = vec3f(.060, .310, .082) * (.85 + .25 * az) * mix(1.0, .7, polvo); s.rough = .5; }
    case 43u: { let a = u32(i.uva.x * 255 + .5); let b = u32(i.uva.y * 255 + .5); let c = vec3f(f32(a >> 3u) / 31, f32(((a & 7u) << 3u) | (b >> 5u)) / 63, f32(b & 31u) / 31); s.albedo = pow(c, vec3f(2.2)) * (.90 + .14 * mancha(vec2f(i.local.x + i.local.y, i.local.z) * 2.3 + az * 50)) * mix(1.0, .8, polvo); s.rough = .55; }          // pintado del color que se vio (haz_cosas.py, `pinta`)
    case 34u: { let p = abs(i.uva.xy - .5); let g = step(.5, fract(i.uva.x * 6)) * step(.5, fract(i.uva.y * 6)); s.albedo = mix(vec3f(.100, .085, .077), vec3f(.122, .084, .067), az) * mix(.82 + .36 * g, 1.0, smoothstep(.04, .12, punto)) * mix(1.0, .55, step(.462, max(p.x, p.y))); var T = TONOS; let k = min(i.que.y & 15u, 5u); if (k > 0u) { s.albedo *= pow(T[k], vec3f(2.2)) / vec3f(.20, .165, .150); } s.rough = .72; }
    case 39u: {                                                              // asfalto nuevo de alrededor de una tapa: cortado a sierra, algo mas oscuro que el de la calle, que viene en el dibujo
      let p = i.uva.xy * 2 - 1; let k = f32(i.que.z & 255u); let junta = max(abs(p.x), abs(p.y)); let grano = mix(mancha(p * 150 + k) * .55 + mancha(p * 70 + k) * .25 + step(.80, mancha(p * 190 - k)) * .6, .5, smoothstep(.012, .05, punto));
      s.albedo = (.04 + .01 * f32(i.que.y & 15u)) * vec3f(1.07, 1.0, .84) * (.52 + .50 * grano + .14 * mancha(p * 2.3 + k)) * mix(1.0, .45, smoothstep(.955 - punto, .97, junta)); s.rough = .9; }
    case 40u: {                                                              // hierro colado: lo alto, pulido por las ruedas; lo hondo, con tierra
      let p = i.uva.xy * 2 - 1; let e = .012; let h = tapa_alto(p); let ve = 1 - smoothstep(.03, .14, punto); let dh = vec2f(tapa_alto(p + vec2f(e, 0)) - h, tapa_alto(p + vec2f(0, e)) - h) * ve;
      let det = pa.w * pc.y - pb.w * pc.x; let T = normalize((pa.xyz * pc.y - pb.xyz * pc.x) * sign(det) + vec3f(0, 0, 1e-7)); let B = normalize((pb.xyz * pa.w - pa.xyz * pb.w) * sign(det) + vec3f(0, 0, 1e-7)); s.normal = normalize(geo - (T * dh.x + B * dh.y) * 1.5);
      let r = length(p); s.albedo = mix(vec3f(.046, .039, .031), vec3f(.112, .105, .096), mix(.55, h, ve)) * (.85 + .3 * mancha(p * 6 + az * 90)) * mix(1.0, .35, smoothstep(.022 + punto, .010, abs(r - .845))); s.metal = .3 * mix(.5, h, ve); s.rough = mix(.8, .42, mix(.5, h, ve)); s.ao = mix(1.0, .65 + .35 * h, ve); }
    case 41u: { s.albedo = vec3f(.430, .425, .405) * (.92 + .14 * az) * mix(.93, 1.05, mancha(vec2f(atan2(i.local.y, i.local.x) * 3, i.local.z * 2.2) + az * 50)); s.metal = .12; s.rough = .5; }
    case 42u: { s.albedo = cartel_parada(i.uva.xy * vec2f(1.2, 1.8), max(talla, max(abs(pc.x), abs(pc.y)))); s.rough = .5; s.coat = .8; s.coatRough = .04; s.ao = 1; }
    case 35u, 36u: { s.albedo = senal(select(5u, 10u, mat == 36u), i.uva.xy * 2 - 1, punto); s.rough = .32; s.ao = 1; }
    case 37u: { s.albedo = vec3f(.075, .105, .060) * (.9 + .2 * az); s.rough = .5; }
        default: { s.albedo = vec3f(.4); }
  }
  let L = ambient_fetch(P0.xy, P0.z); let suelo = smoothstep(-.02, .55, i.local.z); if (mat < 9u) { s.ao *= mix(.35, 1.0, suelo); }          // los bajos de un coche ven poco cielo
  var m = vec3f(0); if (s.coat > 0) { m = reflejo_dia(refl, ancho, L) * mix(.4, 1.0, smoothstep(.15, .75, i.uva.z)); if (mat == 1u) {                                                            // un cristal: por fuera, la calle, menos azul que el cielo; por dentro, asientos y lo que se ve por la ventanilla de enfrente
      m = mix(vec3f(lum(m)) * vec3f(.97, 1.0, 1.03), m, .28) * 1.6; let d = -normalize(i.ojo); let dia = ambient_eval(L, vec3f(0, 0, 1)); var H = HABITACULO; let q = min((i.que.y >> 3u) & 15u, 9u);
      if (!simple && length(i.rel) < 34) { let mira = reflejo_dia(-v, .08, L); luz = habitaculo(i.local, d, H[q], mix(vec3f(lum(mira)), mira, .6) * vec3f(.62, .68, .64), dia * mix(vec3f(.028, .027, .026), vec3f(.060, .054, .046), step(.75, fract(az * 5.3)))) * (1 - pow(1 - max(dot(geo, v), 0.0), 4.0)); } else { luz = dia * .020; } } if (mat == 5u || mat == 3u) { m = mix(vec3f(lum(m)), m, .25) * .5; } }          // un cristal, menos azul que el cielo que refleja: detras hay un coche oscuro
  if (mat == 0u) {                                                           // pintura al sol de la calle: un 4 % de frente y la mitad de lo que daria un espejo de refilon, que delante hay de todo, claro y oscuro. Con mas, los costados salian blancos
    let k = pow(1 - max(dot(geo, v), .02), 5.0); let a = atan2(refl.y, refl.x); let bultos = mix(.45, 1.0, smoothstep(.30, .62, mancha(vec2f(a * 7 + 40, 3.7)))); m *= (.04 + .48 * k) / (.02 + .98 * k) * mix(bultos * .62, 1.0, smoothstep(.10, .24, refl.z)); }
  if (mat == 7u && !simple) {                                                // faro: un cristal liso y, detras, dos opticas redondas: aro cromado, cuenco y lente. Las uv, metros desde el centro del faro (coches\haz.py); en los pequenos, un reflector liso
    var T = FAROS; let f = T[min((i.que.y >> 3u) & 15u, 9u)]; let arriba = vec3f(0, 0, 1); let amb = lum(ambient_eval(L, arriba)); let gris = vec3f(.25, .5, .25);
    if (i.uva.x < .002 || f.y <= 0) { let b = reflejo_dia(reflect(-v, normalize(geo + vec3f(0, 0, .3))), .3, L); luz = mix(vec3f(lum(b)), b, .3) * .30 + amb * .02; } else {
      let q = (i.uva.xy - .5) * vec2f(.8, .4); let k = select(-1.0, 1.0, q.x > f.z); let c = (q - vec2f(f.z + k * f.x, 0)) / f.y; let r = length(c); let w = talla / f.y + .03;
      let fuera = normalize(cross(arriba, geo) + vec3f(1e-5)) * -sign(i.local.x); let cuna = (fuera * c.x + cross(geo, fuera) * -sign(i.local.x) * c.y);
      let hondo = reflejo_dia(reflect(-v, normalize(geo - cuna * .75)), .16, L); let lente = reflejo_dia(reflect(-v, normalize(geo + cuna * 1.5)), .04, L); let aro = reflejo_dia(reflect(-v, normalize(geo + cuna * .4)), .2, L); let caja = vec3f(amb) * .012;
      let cuenco = mix(vec3f(lum(hondo)), hondo, .3) * mix(.10, .42, smoothstep(.45, .95, r)); let bola = vec3f(amb) * .006 + mix(vec3f(lum(lente)), lente, .5) * .22;
      luz = mix(bola, mix(vec3f(lum(aro)), aro, .3) * .5, smoothstep(.50 - w, .50 + w, r)); luz = mix(luz, cuenco, smoothstep(.57 - w, .57 + w, r)); luz = mix(luz, mix(vec3f(lum(aro)), aro, .3) * .42, smoothstep(.93 - w, .93 + w, r)); luz = mix(luz, caja, smoothstep(1.02 - w, 1.02 + w, r));
    }
  }
  if (dot(s.normal, v) < 0) { s.normal = normalize(s.normal - v * dot(s.normal, v) * 1.02); s.coatNormal = s.normal; }
  // la sombra de un coche la da una malla mas basta que la que se ve: se mira 5 cm por fuera
  var sun = 0.0; if (simple) { sun = sun_visible_vertex(i.rel); } else { sun = sun_visible(i.rel + geo * select(0.0, .05, mat < 8u), geo, i.pix.xy); } return shade(s, i.rel, L, sun, m) + luz;
}
@fragment fn cosa_fs(i: CosaOut) -> @location(0) vec4f { return vec4f(cosa_color(i, false), 1); }
@fragment fn cosa_lejos(i: CosaOut) -> @location(0) vec4f { return vec4f(cosa_color(i, true), 1); }

/** Los cristales de la parada, encima de lo ya pintado: dejan ver lo de detras, reflejan la calle, y llevan el canto verdoso y una fila de cuadros claros para que nadie choque. */
@fragment fn vidrio_fs(i: CosaOut) -> @location(0) vec4f {
  let largo = 2 * i.uva.z; let x = i.uva.x * largo; let u = fwidth(x) + fwidth(i.local.z); let v = normalize(-i.rel); var n = normalize(i.n); if (dot(n, v) < 0) { n = -n; } let P0 = i.rel + V.cam; let L = ambient_fetch(P0.xy, P0.z); let luz = ambient_eval(L, n) + F.sunColor * F.sun * max(dot(n, F.sunDir), 0.0) / PI * sun_visible_vertex(i.rel);
  let r = .07 + .93 * pow(1 - sat(dot(n, v)), 5.0); let m = reflejo_dia(reflect(-v, n), .02, L); var a = r + .05; var c = mix(vec3f(lum(m)), m, .7) * r + luz * .05 * vec3f(.50, .52, .50);
  let canto = 1 - smoothstep(.010, .016 + u, min(min(x, largo - x), min(i.local.z - .22, 2.20 - i.local.z))); let q = abs(fract(vec2f(x, i.local.z - 1.27) / .10) - .5); let cuadro = (1 - smoothstep(.25 - u * 4, .25 + u * 4, max(q.x, q.y))) * step(abs(i.local.z - 1.32), .05);
  let k = max(canto * .75, cuadro * .55); c = mix(c, luz * select(vec3f(.72), vec3f(.22, .42, .36), canto * .75 >= cuadro * .55), k); a = mix(a, 1.0, k); return vec4f(c / a, a);
}

// ---------------------------------------------------------------- lo oscuro que hay debajo de un coche: el cielo que tapa
struct BajoOut { @builtin(position) pix: vec4f, @location(0) uv: vec2f, @location(1) lejos: f32 }
@vertex fn bajo_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> BajoOut {
  let c = cosas[k]; let E = cosa_ejes(c); let q = vec2f(f32((0x32u >> i) & 1u), f32((0x2cu >> i) & 1u)) * 2 - 1; let u = q * vec2f(1.35, 2.85); var o: BajoOut; let rel = c.a.xyz + E[0] * u.x + E[1] * u.y + E[2] * .018 - V.cam; o.lejos = length(rel); o.pix = V.viewProj * vec4f(rel, 1); o.uv = u; return o;
}
@fragment fn bajo_fs(i: BajoOut) -> @location(0) vec4f { let b = max(abs(i.uv) - vec2f(.62, 2.0), vec2f(0)) / vec2f(.70, .80); let k = sat(1 - length(b)); return vec4f(vec3f(0), .62 * k * k * (1 - smoothstep(60.0, 110.0, i.lejos))); }

// ---------------------------------------------------------------- cables entre postes: una cinta por hebra, que siempre mira a la camara, nunca mas fina que un punto de la imagen. a, b: puntas y lo que cuelga; c: radio, m; negativo, de acero o de tubo gris
struct CableOut { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) @interpolate(linear) x: f32, @location(2) tapa: f32, @location(3) gris: f32 }
@vertex fn cable_vs(@builtin(vertex_index) i: u32, @location(0) a: vec3f, @location(1) b: vec4f, @location(2) c: f32) -> CableOut {
  let t = f32(i >> 1u) / 14; let lado = f32(i & 1u) * 2 - 1; let p = mix(a, b.xyz, t) - vec3f(0, 0, b.w * 4 * t * (1 - t)) - V.cam; let T = normalize(b.xyz - a - vec3f(0, 0, b.w * 4 * (1 - 2 * t))); let d = length(p); let w0 = abs(c); let w = max(w0, d * V.tanX / 1100); let n = normalize(cross(T, p));
  var o: CableOut; o.rel = p + n * lado * w * 1.4; o.pix = V.viewProj * vec4f(o.rel, 1); o.x = lado * 1.4; o.tapa = w0 / w; o.gris = step(c, 0.0); return o;
}
@fragment fn cable_fs(i: CableOut) -> @location(0) vec4f { let P0 = i.rel + V.cam; let b = sqrt(max(1 - i.x * i.x, 0.0)); let c = (ambient_eval(ambient_fetch(P0.xy, P0.z), vec3f(0, 0, 1)) + F.sunColor * F.sun * .22 * b) * mix(.032, .26, i.gris); return vec4f(c, sat(1.4 - abs(i.x)) * i.tapa); }
