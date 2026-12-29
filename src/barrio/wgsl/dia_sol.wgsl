// El sol de dia: cuatro mapas de sombra alrededor de la camara, cada uno el cuadruple de grande que el anterior, y el del coche. Los pinta y los numera dia.ts (Sombras). Ocupa el sitio de sun.wgsl de RallyBench con las mismas funciones.
//
// Grupo 0:  6 sunMap   capas 0 .. 3: el mundo visto desde el sol, profundidad al reves (1 = junto al sol). Capa 4: el coche, en el cuarto de arriba a la izquierda
//           7 S        SolU, 256 bytes
// El borde de la sombra se abre con la distancia a lo que la hace, como la abre el disco del sol: medio centimetro por metro a cada lado. Al pie de las cosas queda cortado.
@group(0) @binding(6) var sunMap: texture_depth_2d_array;
struct SolU {
  derecha: vec4f,                  // ejes del mapa en el mundo; w = mapas que hay (0 = todavia ninguno)
  arriba: vec4f,                   //   w = 2 / puntos por lado
  hacia: vec4f,                    // hacia el sol; w = tangente del radio del disco
  mapa: array<vec4f, 4>,           // centro (derecha, arriba), medio lado y tope hacia el sol, en metros
  hondo: vec4f,                    // metros de fondo de cada mapa
  coche: mat4x4f,                  // del mundo al mapa del coche
  cocheT: vec4f,                   // lado y fondo en metros, 1 = hay coche, parte de la capa que ocupa
}
@group(0) @binding(7) var<uniform> S: SolU;

fn sol_ejes(p: vec3f) -> vec3f { return vec3f(dot(p, S.derecha.xyz), dot(p, S.arriba.xyz), dot(p, S.hacia.xyz)); }
/** El mapa mas fino en el que cae el sitio, -1 = ninguno. */
fn sol_mapa(q: vec2f, borde: f32) -> i32 { let n = i32(S.derecha.w); for (var k = 0; k < n; k++) { let d = abs(q - S.mapa[k].xy); if (max(d.x, d.y) < S.mapa[k].z * borde) { return k; } } return -1; }
/** Punto k de n en un disco, girado cs. */
fn sol_disco(k: f32, n: f32, cs: vec2f) -> vec2f { let b = k * 2.399963; let r = sqrt(k / n); let v = vec2f(cos(b), sin(b)) * r; return vec2f(v.x * cs.x - v.y * cs.y, v.x * cs.y + v.y * cs.x); }
fn sol_giro(x: f32) -> vec2f { let a = x * 2 * PI; return vec2f(cos(a), sin(a)); }

/** Sombra del mundo en p: 0 = sombra, 1 = sol. n = normal lisa de lo que recibe la luz (0 = no se sabe: el coche, que no esta en estos mapas). */
fn sol_mundo(p: vec3f, n: vec3f, pix: vec2f) -> f32 {
  let nz = noise4(pix, F.frame); let q0 = sol_ejes(p); let k = sol_mapa(q0.xy, .985 - .10 * nz.w); if (k < 0) { return 1; }
  let m = S.mapa[k]; let hondo = S.hondo[k]; let punto = m.z * S.arriba.w; let g = sol_ejes(n); let q = q0 + g * (punto * 1.6);                 // un pelo hacia fuera: una pared que el sol roza no se tapa a si misma a rayas
  let recta = max(g.z, .16); let cae = clamp(-g.xy / recta, vec2f(-5), vec2f(5));          // cuanto sube la superficie hacia el sol por metro del mapa: asi no se tapa a si misma y la sombra llega al pie de las cosas
  let uv = vec2f(q.x - m.x, m.y - q.y) / (2 * m.z) + .5; let z = 1 - (m.w - q.z) / hondo; let cs = sol_giro(nz.x); let paso = 1 / (2 * m.z); let holgura = (punto * (.6 + .6 * (abs(cae.x) + abs(cae.y))) + .002) / hondo;
  // un pixel visto de refilon abarca un buen trozo de suelo: las lecturas se reparten por toda su huella, y lo moteado de lejos no tiembla
  var h1 = vec2f(0); var h2 = vec2f(0); if (dot(n, n) > .5) { let ojo = p - V.cam; let lejos = length(ojo); let nv = dot(n, ojo) / max(lejos, .01); let px = 1.7 * V.tanY * V.size.w * lejos; let a = normalize(ojo / max(lejos, .01) - n * nv + vec3f(1e-5, 0, 0)); h1 = sol_ejes(a * min(px / max(abs(nv), .04), 3.0)).xy; h2 = sol_ejes(cross(n, a) * px).xy; }
  var r = punto * .8;
  if (k < 2) {                                                               // cuanto se abre el borde: media de lo que tapa, en un disco de lo que abarcaria el sol a 20 m
    let ancho = max(S.hacia.w * 20, punto * 2); let lado = vec2f(textureDimensions(sunMap)); var suma = 0.0; var n = 0.0;
    for (var i = 0.0; i < 7; i += 1) { let o = sol_disco(i + nz.y, 7, cs) * ancho + h1 * (fract((i + nz.z) / 7) - .5) + h2 * (fract(i * .618 + nz.w) - .5); let d = textureLoad(sunMap, vec2i(clamp((uv + vec2f(o.x, -o.y) * paso) * lado, vec2f(0), lado - 1)), k, 0); if (d > z + dot(o, cae) / hondo + holgura) { suma += d; n += 1; } }
    if (n < .5) { return 1; } r = clamp((suma / n - z) * hondo * S.hacia.w, punto * select(.7, 1.6, k == 1), ancho * 1.5);
  }
  var luz = 0.0; let N = select(5.0, 9.0, k < 2); for (var i = 0.0; i < N; i += 1) { let o = sol_disco(i + nz.z, N, cs) * r + h1 * (fract((i * 4 + nz.y) / N) - .5) + h2 * (fract(i * .618 + nz.w) - .5); luz += textureSampleCompareLevel(sunMap, shadowCompare, uv + vec2f(o.x, -o.y) * paso, k, z + dot(o, cae) / hondo + holgura); } return luz / N;
}
/** Una sola lectura: vertices, humo y cuentas. */
fn sol_mundo_corto(p: vec3f) -> f32 { let q = sol_ejes(p); let k = sol_mapa(q.xy, .96); if (k < 0) { return 1; } let m = S.mapa[k]; return textureSampleCompareLevel(sunMap, shadowCompare, vec2f(q.x - m.x, m.y - q.y) / (2 * m.z) + .5, k, 1 - (m.w - q.z - m.z * S.arriba.w * 2 - .02) / S.hondo[k]); }

// ---------------------------------------------------------------- sombra del coche en el mundo (de sun.wgsl)
fn sol_en_coche(p: vec3f) -> vec3f { let q = (S.coche * vec4f(p, 1)).xyz; return vec3f(q.x * .5 + .5, .5 - q.y * .5, q.z); }
/** El mapa acaba 3 m por detras del coche. Mas alla la sombra sigue: cuenta cualquier punto que no este vacio. */
fn sol_coche_no(q: vec3f) -> bool { return S.cocheT.z <= 0 || q.z >= 1 || q.z < -4 || any(q.xy <= vec2f(0)) || any(q.xy >= vec2f(1)); }
fn sol_coche_z(uv: vec2f) -> f32 { let n = vec2f(textureDimensions(sunMap)) * S.cocheT.w; return textureLoad(sunMap, vec2i(clamp(uv * n, vec2f(0), n - 1)), 4, 0); }
fn sol_coche(p: vec3f, pix: vec2f) -> f32 {
  let q = sol_en_coche(p); if (sol_coche_no(q)) { return 1; }
  let k = S.cocheT.y * S.hacia.w / S.cocheT.x; let z = max(q.z + .012 / S.cocheT.y, 0); let ancho = clamp((1 - q.z) * k, .003, .05); let nz = noise4(pix, F.frame); let cs = sol_giro(nz.x); var suma = 0.0; var n = 0.0;
  for (var i = 0.0; i < 6; i += 1) { let d = sol_coche_z(q.xy + sol_disco(i + nz.y, 6, cs) * ancho); if (d > z) { suma += d; n += 1; } }
  if (n < .5) { return 1; } let r = max((suma / n - q.z) * k, .0012); var s = 0.0; for (var i = 0.0; i < 9; i += 1) { s += step(sol_coche_z(q.xy + sol_disco(i + nz.z, 9, cs) * r), z); } return s / 9;
}
fn sol_coche_corto(p: vec3f) -> f32 { let q = sol_en_coche(p); if (sol_coche_no(q)) { return 1; } return step(sol_coche_z(q.xy), max(q.z + .02 / S.cocheT.y, 0)); }

// ---------------------------------------------------------------- para los materiales: 0 = sombra, 1 = todo el sol
/** Cosas macizas. rel = respecto a la camara, n = normal lisa (0 = el propio coche, que trae sus sombras aparte), pix = punto de la imagen. */
fn sun_visible(rel: vec3f, n: vec3f, pix: vec2f) -> f32 {
  if (F.sun <= 0) { return 0; } let p = rel + V.cam; let coche = dot(n, n) < .5; if (!coche && dot(n, F.sunDir) <= -.02) { return 0; }
  let v = sol_mundo(p, n, pix); if (v <= 0 || coche) { return v; } return v * sol_coche(p + n * .01, pix);
}
/** Hojas, hierba, polvo: por punto de la malla, una lectura. */
fn sun_visible_vertex(rel: vec3f) -> f32 { if (F.sun <= 0) { return 0; } let p = rel + V.cam; return sol_mundo_corto(p) * sol_coche_corto(p); }
/** Suelo y lo que hay pegado a el. */
fn sun_visible_ground(rel: vec3f, n: vec3f, pix: vec2f) -> f32 { return sun_visible(rel, n, pix); }
/** Sin el coche, para quien pregunte por el aire. */
fn sun_baked(p: vec3f) -> f32 { return sol_mundo_corto(p); }
fn sun_baked_mean(p: vec3f) -> f32 { return sol_mundo_corto(p); }
fn shaft_at(t: texture_2d<f32>, uv: vec2f, dist: f32) -> f32 { return 1.0; }
