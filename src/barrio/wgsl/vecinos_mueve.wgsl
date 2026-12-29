// La gente del barrio, primera parte: donde esta cada hueso de cada persona (vecinos.ts, tu-barrio/mundo/haz_gente.py). Se calcula en la tarjeta una vez por imagen y solo para los que estan cerca. Sale de la gente de la ciudad (ciudad/wgsl/gente_mueve.wgsl).
struct Marco { reloj: vec4f }                                               // segundos del mundo
@group(0) @binding(0) var<uniform> M: Marco;
@group(0) @binding(1) var<storage, read> gentes: array<array<vec4f, 16>>;    // ver vecinos.wgsl
@group(0) @binding(2) var<storage, read> reposo: array<array<vec4f, 3>>;     // por modelo y hueso: giro, sitio y distancia al padre con la persona quieta
@group(0) @binding(3) var<storage, read> clips: array<vec2u>;                // 41 por postura: 40 giros en el mundo y la cadera
@group(0) @binding(4) var<storage, read> tabla: array<f32>;                  // por movimiento, primera postura y cuantas son; detras, por modelo y movimiento, metros que hay que subirle para que pise
@group(0) @binding(5) var<storage, read_write> huesos: array<vec4f>;         // 48 por persona, tres filas: del reposo a la calle, desde sus pies. Y cuatro mas: pie izquierdo, pie derecho (sitio, hacia donde), cadera con el reloj, y donde esta (x, y, z, rumbo)

fn qmul(a: vec4f, b: vec4f) -> vec4f { return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
fn qinv(q: vec4f) -> vec4f { return vec4f(-q.xyz, q.w); }
fn qrot(q: vec4f, v: vec3f) -> vec3f { let t = 2 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
fn qeje(a: vec3f, t: f32) -> vec4f { return vec4f(a * sin(t * .5), cos(t * .5)); }
fn qmez(a: vec4f, b: vec4f, u: f32) -> vec4f { return normalize(mix(a, select(-b, b, dot(a, b) >= 0), u)); }
fn lee(k: u32) -> vec4f { let v = clips[k]; return vec4f(unpack2x16snorm(v.x), unpack2x16snorm(v.y)); }
/** Las dos posturas entre las que esta un movimiento, y cuanto lleva de una a otra. */
struct Paso { a: u32, b: u32, u: f32 }
fn pisa(modelo: u32, c: u32) -> f32 { return tabla[TROZOS * 2 + modelo * TROZOS + c]; }
/** v = por donde va del movimiento, en vueltas */
fn paso_de(c: u32, v: f32) -> Paso { let q = vec2f(tabla[c * 2], tabla[c * 2 + 1]); let f = fract(v) * q.y; let k = min(floor(f), q.y - 1); return Paso(u32(q.x + k) * 41, u32(q.x + select(k + 1, 0, k + 1 >= q.y)) * 41, f - k); }
/** Lo mismo para un perro, que lleva dos filas por postura: 32 giros y 32 sitios. */
fn paso_perro(c: u32, v: f32) -> Paso { let q = vec2f(tabla[c * 2], tabla[c * 2 + 1]); let f = fract(v) * q.y; let k = min(floor(f), q.y - 1); return Paso(u32(q.x + k * 2) * 41, u32(q.x + select(k + 1, 0, k + 1 >= q.y) * 2) * 41, f - k); }
fn giro(p: Paso, h: u32) -> vec4f { return qmez(lee(p.a + h), lee(p.b + h), p.u); }
fn cadera(p: Paso) -> vec3f { return mix(lee(p.a + 40).xyz, lee(p.b + 40).xyz, p.u) * 2; }
/** angulo entre -pi y pi */
fn vuelta(a: f32) -> f32 { return a - 6.2831853 * round(a / 6.2831853); }

/** Un perro: del reposo a la postura, hueso a hueso. Deja donde pisa (entre las manos, entre los pies), donde tiene el cuerpo y donde el collar. */
fn perro(id: u32) {
  let P = gentes[id]; let R0 = u32(P[1].y) * 47; let A = paso_perro(u32(P[2].x), P[2].z); let B = paso_perro(u32(P[2].y), P[2].w); let w = P[3].x; let s = sin(P[0].w); let c = cos(P[0].w); let e = P[1].x; let o = id * 148; var x: array<vec3f, 32>;
  for (var h = 0u; h < 32; h++) {
    let g = qmez(qmez(lee(A.a + h), lee(A.b + h), A.u), qmez(lee(B.a + h), lee(B.b + h), B.u), w); let p = 2 * mix(mix(lee(A.a + 41 + h).xyz, lee(A.b + 41 + h).xyz, A.u), mix(lee(B.a + 41 + h).xyz, lee(B.b + 41 + h).xyz, B.u), w);
    let u = qrot(g, vec3f(1, 0, 0)); let v = qrot(g, vec3f(0, 1, 0)); escribe(o + h * 3, u, v, cross(u, v), p, s, c, e); x[h] = qrot(g, reposo[R0 + h][1].xyz) + p;
  }
  let manos = (x[14] + x[19]) * .5; let pies = (x[23] + x[27]) * .5; let en = array<vec3f, 3>(manos, pies, vec3f((manos.xy + pies.xy) * .5, x[0].z)); for (var l = 0u; l < 3; l++) { let p = en[l]; huesos[o + 144 + l] = vec4f((p.x * c + p.y * s) * e, (p.y * c - p.x * s) * e, p.z * e, P[0].w); }
  huesos[o + 147] = P[0]; escribe(o + 141, vec3f(1, 0, 0), vec3f(0, 1, 0), vec3f(0, 0, 1), mix(x[5], x[6], .5) + vec3f(0, -.02, .05), s, c, e);
}

@compute @workgroup_size(1) fn mueve(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x; let P = gentes[id]; let modelo = u32(P[1].y); let h1 = P[1].z; let h2 = P[1].w; let tipo = u32(P[4].z); let t = M.reloj.x; let sitio = P[0]; let R0 = modelo * 47;
  if (tipo == 4) { perro(id); return; }
  var q: array<vec4f, 48>; var x: array<vec3f, 48>;
  // ---- dos movimientos: el B se mezcla en todo el cuerpo o solo en la cabeza y el brazo derecho (quien anda mirando el movil)
  let cA = u32(P[2].x); let cB = u32(P[2].y); let A = paso_de(cA, P[2].z); let B = paso_de(cB, P[2].w); let w = P[3].x;
  for (var h = 0u; h < 40; h++) { var g = giro(A, h); let e = max(w, select(0.0, P[3].y, ARRIBA_D[h] > 0)); if (e > .001) { g = qmez(g, giro(B, h), e); } q[h] = g; }
  x[0] = mix(cadera(A) + vec3f(0, 0, pisa(modelo, cA)), cadera(B) + vec3f(0, 0, pisa(modelo, cB)), w);
  // ---- los mayores van un poco encorvados: el tronco cede y la cabeza se queda mirando al frente
  let enc = P[3].z; if (enc > 0) { for (var h = 1u; h < 40; h++) { let k = ENCORVA[h]; if (k > 0) { q[h] = qmul(qeje(vec3f(1, 0, 0), -enc * k), q[h]); } } x[0].y -= enc * .07; }
  // ---- la mirada: tronco, cuello y cabeza se vuelven hacia lo que mira
  let s = sin(sitio.w); let c = cos(sitio.w); let hacia = P[15].xy - sitio.xy; let d = length(hacia); let ve = vec2f(hacia.x * c - hacia.y * s, hacia.x * s + hacia.y * c); let quiere = atan2(ve.x, ve.y); let alarma = P[3].w > 1.5; let caso = select(P[3].w, P[3].w - 2, alarma) * smoothstep(.2, .5, d) * select(smoothstep(2.45, 1.9, abs(quiere)), smoothstep(.0, .22, abs(abs(quiere) - 2.4)), alarma); let tope = 1.25 * select(1.0, select(-1.0, 1.0, h1 > .5) * sign(quiere), alarma && abs(quiere) > 2.4);      // con dos de mas se mira aunque quede detras: por encima del hombro, y siempre del mismo
  var resto = 0.0; let z = vec3f(0, 0, 1);
  if (caso > 0) {
    let f0 = qrot(q[CABEZA], vec3f(0, 1, 0)); let gira = -vuelta(clamp(quiere, -abs(tope), abs(tope)) * sign(tope) - atan2(f0.x, f0.y)) * caso; for (var h = 1u; h < 40; h++) { var k = TUERCE[h]; if (tipo > 0) { k = select(0.0, .5, h == CUELLO) + select(0.0, 1.0, h == CABEZA); } if (k > 0) { q[h] = qmul(qeje(z, gira * k), q[h]); } }
    let f1 = qrot(q[CABEZA], vec3f(0, 1, 0)); let sube = (atan2(P[15].z - 1.5, max(d, 1.0)) * .8 - asin(clamp(f1.z, -1, 1))) * caso * .7; let lado = normalize(vec3f(f1.y, -f1.x, 0) + vec3f(1e-5, 0, 0)); q[CUELLO] = qmul(qeje(lado, sube * .4), q[CUELLO]); q[CABEZA] = qmul(qeje(lado, sube), q[CABEZA]);
    let f2 = qrot(q[CABEZA], vec3f(0, 1, 0)); resto = clamp(vuelta(quiere - atan2(f2.x, f2.y)), -.5, .5) * caso;
  }
  for (var h = 1u; h < 40; h++) { let p = u32(PADRES[h]); x[h] = x[p] + qrot(q[p], reposo[R0 + h][2].xyz); }
  // el giro de la muneca se reparte: la mitad lo hace el antebrazo entero, y la manga no se retuerce como un caramelo
  for (var l = 0; l < 2; l++) { let f = select(BRAZO_I, BRAZO_DE, l == 1) + 1; let a = qmul(qinv(q[f]), q[f + 1]); let b = qmul(qinv(reposo[R0 + f][0]), reposo[R0 + f + 1][0]); q[f] = qmul(q[f], qeje(vec3f(1, 0, 0), vuelta(2 * atan2(a.x, a.w) - 2 * atan2(b.x, b.w)) * .55)); }
  // ---- la cara: ojos y parpadeo. Quien esta tumbado los tiene cerrados
  let qc = q[CABEZA]; let ic = qinv(reposo[R0 + CABEZA][0]); let lat = qrot(qc, vec3f(0, 0, 1)); let guino = max(smoothstep(.985, .995, sin(t * (1.1 + h1) + h2 * 50) * .5 + .5), select(0.0, 1.0, tipo == 3));
  for (var h = 40u; h < 47; h++) {
    let r = reposo[R0 + h]; var g = qmul(qc, qmul(ic, r[0])); let o = r[2].xyz + select(vec3f(0), vec3f(.0014, -.0006, select(-.0010, .0010, h == 41)) * h1, h == 41 || h == 42); if (h == 43 || h == 44) { g = qmul(qeje(lat, .9 * guino), g); } else if (h > 44) { g = qmul(qeje(z, -resto), g); }
    q[h] = g; x[h] = x[CABEZA] + qrot(qc, o);
  }
  // ---- de su sitio a la calle
  let talla = P[1].x; let o = id * 148;
  for (var h = 0u; h < 47; h++) { let r = reposo[R0 + h]; let g = qmul(q[h], qinv(r[0])); let u = qrot(g, vec3f(1, 0, 0)); let v = qrot(g, vec3f(0, 1, 0)); let n = cross(u, v); escribe(o + h * 3, u, v, n, x[h] - (u * r[1].x + v * r[1].y + n * r[1].z), s, c, talla); }
  for (var l = 0u; l < 2; l++) { let h = select(PIE_I, PIE_D, l == 1); let r = reposo[R0 + h]; let g = qmul(q[h], qinv(r[0])); let f = qrot(g, vec3f(0, 1, 0)); let e = x[h] + qrot(g, vec3f(0, .068, -r[1].z)); huesos[o + 144 + l] = vec4f((e.x * c + e.y * s) * talla, (e.y * c - e.x * s) * talla, e.z * talla, atan2(f.x * c + f.y * s, f.y * c - f.x * s)); }
  huesos[o + 146] = vec4f((x[0].x * c + x[0].y * s) * talla, (x[0].y * c - x[0].x * s) * talla, x[0].z * talla, t); huesos[o + 147] = sitio;
  if (P[4].x == 3) { escribe(o + 141, vec3f(1, 0, 0), vec3f(0, 1, 0), vec3f(0, 0, 1), x[MANO_D] + qrot(q[MANO_D], vec3f(.085, .025, 0)), s, c, talla); }      // la correa: por donde la agarra
  // ---- el movil, en la mano derecha y mirando a los ojos
  if (P[4].x == 2) {
    let ojos = x[CABEZA] + qrot(qc, vec3f(.10, .07, 0)); let en = x[MANO_D] + qrot(q[MANO_D], vec3f(.098, .026, .004)); let palma = qrot(q[MANO_D], vec3f(0, 1, 0)); let Y = normalize(normalize(ojos - en) * .45 + palma); let e = qrot(q[MANO_D], vec3f(1, 0, .25)); let Z = normalize(e - Y * dot(e, Y)); escribe(o + 141, cross(Y, Z), Y, Z, en, s, c, talla);
  }
}
fn escribe(k: u32, u: vec3f, v: vec3f, n: vec3f, p: vec3f, s: f32, c: f32, e: f32) {
  huesos[k] = vec4f(u.x * c + u.y * s, v.x * c + v.y * s, n.x * c + n.y * s, p.x * c + p.y * s) * e; huesos[k + 1] = vec4f(u.y * c - u.x * s, v.y * c - v.x * s, n.y * c - n.x * s, p.y * c - p.x * s) * e; huesos[k + 2] = vec4f(u.z, v.z, n.z, p.z) * e;
}
