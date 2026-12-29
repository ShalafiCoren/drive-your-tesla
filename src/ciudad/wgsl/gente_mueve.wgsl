// El publico, primera parte: donde esta cada hueso de cada persona (gente.ts, pipeline/ciudad/gente.py). Se calcula en la tarjeta una vez por imagen.
// Todo sale del reloj del mundo y de donde esta el coche: la misma imagen da siempre lo mismo.
struct Marco { coche: vec4f, reloj: vec4f }                                  // coche: sitio y rapidez · reloj: segundos, y hacia donde va el coche (metros por segundo, x e y)
@group(0) @binding(0) var<uniform> M: Marco;
@group(0) @binding(1) var<storage, read> gentes: array<array<vec4f, 16>>;    // ver gente.wgsl
@group(0) @binding(2) var<storage, read> reposo: array<array<vec4f, 3>>;     // por modelo y hueso: giro, sitio y distancia al padre con la persona quieta
@group(0) @binding(3) var<storage, read> clips: array<vec2u>;                // 41 por postura: 40 giros en el mundo y la cadera
@group(0) @binding(4) var<storage, read> tabla: array<f32>;                  // por movimiento, primera postura y cuantas son; detras, por modelo y movimiento, metros que hay que subirle para que pise
@group(0) @binding(5) var<storage, read> sitios: array<vec4f>;               // dos por persona: x, y, z, rumbo · por que parte del paso va quien anda (0 a 1)
@group(0) @binding(6) var<storage, read> puno: array<vec4f>;                 // por sexo: los diez dedos de cada mano cerrados
@group(0) @binding(7) var<storage, read> activos: array<u32>;
@group(0) @binding(8) var<storage, read_write> huesos: array<vec4f>;         // 48 por persona, tres filas: del reposo a la calle, desde sus pies. Y cuatro mas: pie izquierdo, pie derecho (sitio, hacia donde), cadera con el reloj, y donde esta (x, y, z, rumbo)

fn qmul(a: vec4f, b: vec4f) -> vec4f { return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
fn qinv(q: vec4f) -> vec4f { return vec4f(-q.xyz, q.w); }
fn qrot(q: vec4f, v: vec3f) -> vec3f { let t = 2 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
fn qeje(a: vec3f, t: f32) -> vec4f { return vec4f(a * sin(t * .5), cos(t * .5)); }
fn qmez(a: vec4f, b: vec4f, u: f32) -> vec4f { return normalize(mix(a, select(-b, b, dot(a, b) >= 0), u)); }
fn lee(k: u32) -> vec4f { let v = clips[k]; return vec4f(unpack2x16snorm(v.x), unpack2x16snorm(v.y)); }
/** Las dos posturas entre las que esta un movimiento, y cuanto lleva de una a otra. */
struct Paso { a: u32, b: u32, u: f32 }
fn trozo(c: u32) -> vec2f { return vec2f(tabla[c * 2], tabla[c * 2 + 1]); }
fn pisa(modelo: u32, c: u32) -> f32 { return tabla[TROZOS * 2 + modelo * TROZOS + c]; }
fn paso(c: u32, t: f32) -> Paso { return paso_de(c, t * 15 / trozo(c).y); }
/** f = por donde va del movimiento, en vueltas */
fn paso_de(c: u32, v: f32) -> Paso { let q = trozo(c); let f = fract(v) * q.y; let k = min(floor(f), q.y - 1); return Paso(u32(q.x + k) * 41, u32(q.x + select(k + 1, 0, k + 1 >= q.y)) * 41, f - k); }
fn giro(p: Paso, h: u32) -> vec4f { return qmez(lee(p.a + h), lee(p.b + h), p.u); }
fn cadera(p: Paso) -> vec3f { return mix(lee(p.a + 40).xyz, lee(p.b + 40).xyz, p.u) * 2; }
fn es(lo: u32, hi: u32, h: u32) -> bool { return ((select(lo, hi, h > 31) >> (h & 31)) & 1) == 1; }
/** angulo entre -pi y pi */
fn vuelta(a: f32) -> f32 { return a - 6.2831853 * round(a / 6.2831853); }

fn qde(u: vec3f, v: vec3f) -> vec4f { return normalize(vec4f(cross(u, v), 1.0001 + dot(u, v))); }
/** Donde va el codo para que la mano llegue a `fin` sin cambiar hacia donde dobla. */
fn codo_en(h: vec3f, c: vec3f, m: vec3f, fin: vec3f) -> vec3f { let a = distance(h, c); let b = distance(c, m); let v = fin - h; let d = clamp(length(v), abs(a - b) + .01, a + b - .004); let u = normalize(v); let k = (a * a + d * d - b * b) / (2 * a); var w = c - h; w = normalize(w - u * dot(w, u)); return h + u * k * a / d + w * sqrt(max(a * a - k * k * a * a / (d * d), 0)); }

@compute @workgroup_size(1) fn mueve(@builtin(global_invocation_id) gid: vec3u) {
  let id = activos[gid.x]; let P = gentes[id]; let modelo = u32(P[1].y); let h1 = P[1].z; let h2 = P[1].w; let cosa = u32(P[3].x); let sexo = u32(P[6].x); let papel = u32(P[6].y); let t = M.reloj.x * P[6].z; let sitio = sitios[id * 2]; let tipo = u32(P[15].x);      // 0 publico, 1 parado en la calle, 2 sentado, 3 andando
  var q: array<vec4f, 48>; var x: array<vec3f, 48>; let R0 = modelo * 47;
  // ---- cuanto se anima: el coche que se acerca, cada uno a su distancia; desde 60 metros, y hasta 80 si viene deprisa. Con el coche parado, a ratos
  let s = sin(sitio.w); let c = cos(sitio.w); let hacia = M.coche.xy - sitio.xy; let d = length(hacia); let viene = max(-dot(M.reloj.yz, hacia) / max(d, 1.0), 0.0); let desde = 60 + min(viene * .7, 20.0); let cerca = smoothstep(desde - 27 * h1, desde - 27 * h1 - 18 - viene * .45, d);
  let rato = smoothstep(.15, .55, sin(t * (.42 + .25 * h2) + h1 * 40) + P[6].w); let animo = select(0.0, cerca * mix(rato, 1.0, smoothstep(2.0, 8.0, M.coche.w)), tipo == 0);
  var A = paso(u32(P[2].x), t + P[2].z); if (tipo == 3) { A = paso_de(u32(P[2].x), sitios[id * 2 + 1].x); } let B = paso(u32(P[2].y), t * 1.04 + P[2].w); let solo_brazo = cosa == 1; let w = animo;
  for (var h = 0u; h < 40; h++) {
    var g = giro(A, h); var e = select(w, 0.0, solo_brazo && !es(BRAZO_D.x, BRAZO_D.y, h));
    if (tipo == 3) { e = select(0.0, 1.0, (cosa == 1 && es(BRAZO_IZ.x, BRAZO_IZ.y, h)) || (cosa == 2 && (h == CABEZA || h == CUELLO || es(BRAZO_D.x, BRAZO_D.y, h)))); }       // andando: las piernas por su lado, y el brazo del paraguas o del movil por el suyo
    if (e > .001) { g = qmez(g, giro(B, h), e); } q[h] = g; }
  let wc = select(w, 0.0, solo_brazo); x[0] = mix(cadera(A), cadera(B), wc); x[0].z += mix(pisa(modelo, u32(P[2].x)), pisa(modelo, u32(P[2].y)), wc);
  // ---- la mirada: tronco, cuello y cabeza se vuelven hacia el coche
  let ve = vec2f(hacia.x * c - hacia.y * s, hacia.x * s + hacia.y * c); let quiere = atan2(ve.x, ve.y); let foto = cosa == 4; let f0 = qrot(q[CABEZA], vec3f(0, 1, 0)); let ahora = select(atan2(f0.x, f0.y), 0.0, foto);
  var caso = smoothstep(desde + 12 - 18 * h2, desde - 10 - 18 * h2, d) * smoothstep(2.35, 1.75, abs(quiere)); if (cosa == 2) { caso *= smoothstep(46 - 14 * h1, 26.0, d); } if (foto) { caso *= mix(.35, 1.0, w); }
  if (tipo == 3) { caso = smoothstep(46 - 14 * h1, 24.0, d) * step(.35, h2) * smoothstep(1.9, 1.3, abs(quiere)) * select(1.0, 0.0, cosa == 2); } else if (tipo > 0) { caso *= smoothstep(50 - 14 * h1, 26.0, d); }
  let tope = select(select(1.3, 1.0, foto), 1.0, tipo > 1); let gira = -vuelta(clamp(quiere, -tope, tope) - ahora) * caso; let z = vec3f(0, 0, 1);
  for (var h = 1u; h < 40; h++) { var k = select(TUERCE[h], TUERCE_FOTO[h], foto); if (tipo > 1) { k = select(0.0, .5, h == CUELLO) + select(0.0, 1.0, h == CABEZA); } if (k > 0) { q[h] = qmul(qeje(z, gira * k), q[h]); } }
  // la vista a la altura del coche, y no al suelo ni al movil
  let f1 = qrot(q[CABEZA], vec3f(0, 1, 0)); let sube = (-atan2(.75, max(d, 3.0)) * .8 - asin(clamp(f1.z, -1, 1))) * caso * select(.8, .25, foto); let lado = normalize(vec3f(f1.y, -f1.x, 0) + vec3f(1e-5, 0, 0)); q[CUELLO] = qmul(qeje(lado, sube * .4), q[CUELLO]); q[CABEZA] = qmul(qeje(lado, sube), q[CABEZA]);
  // ---- la mano que agarra: puno cerrado
  if (cosa == 1) { for (var k = 0u; k < 10; k++) { q[DEDO_I + k] = qmul(q[MANO_I], puno[sexo * 20 + k]); } } if (cosa == 3) { for (var k = 0u; k < 10; k++) { q[DEDO_D + k] = qmul(q[MANO_D], puno[sexo * 20 + 10 + k]); } }
  for (var h = 1u; h < 40; h++) { let p = u32(PADRES[h]); x[h] = x[p] + qrot(q[p], reposo[R0 + h][2].xyz); }
  if (foto) {                                                                // el movimiento es de una camara pegada al ojo: con un movil los brazos van mas estirados
    let de = qrot(q[TRONCO], vec3f(0, 1, 0)); let e = (normalize(vec3f(de.xy, 0)) * .19 - z * .115) * w; for (var l = 0; l < 2; l++) { let br = select(BRAZO_I, BRAZO_DE, l == 1); let mu = br + 2; let fin = x[mu] + e; let co = codo_en(x[br], x[br + 1], x[mu], fin); q[br] = qmul(qde(normalize(x[br + 1] - x[br]), normalize(co - x[br])), q[br]); q[br + 1] = qmul(qde(normalize(x[mu] - x[br + 1]), normalize(fin - co)), q[br + 1]); }
    for (var h = 1u; h < 40; h++) { let p = u32(PADRES[h]); x[h] = x[p] + qrot(q[p], reposo[R0 + h][2].xyz); }
  }
  // el giro de la muneca se reparte: la mitad lo hace el antebrazo entero, y la manga no se retuerce como un caramelo
  for (var l = 0; l < 2; l++) { let f = select(BRAZO_I, BRAZO_DE, l == 1) + 1; let a = qmul(qinv(q[f]), q[f + 1]); let b = qmul(qinv(reposo[R0 + f][0]), reposo[R0 + f + 1][0]); q[f] = qmul(q[f], qeje(vec3f(1, 0, 0), vuelta(2 * atan2(a.x, a.w) - 2 * atan2(b.x, b.w)) * .55)); }
  // ---- la cara: boca, ojos y parpadeo
  let grita = w * select(0.0, 1.0, papel == 1) * (.35 + .65 * smoothstep(-.3, .8, sin(t * 5.3 + h2 * 30) + .5 * sin(t * 2.1 + h1 * 20))); let qc = q[CABEZA]; let ic = qinv(reposo[R0 + CABEZA][0]); let lat = qrot(qc, vec3f(0, 0, 1)); let f2 = qrot(qc, vec3f(0, 1, 0));
  let resto = clamp(vuelta(quiere - atan2(f2.x, f2.y)), -.5, .5) * caso; let guino = smoothstep(.985, .995, sin(t * (1.1 + h1) + h2 * 50) * .5 + .5);
  for (var h = 40u; h < 47; h++) {
    let r = reposo[R0 + h]; var g = qmul(qc, qmul(ic, r[0])); var o = r[2].xyz; if (h == 40) { g = qmul(qeje(lat, ABRE * grita), g); } else if (h < 43) { o += vec3f(.0035, -.0015, select(-.0025, .0025, h == 41)) * (w + .25 * h1); o.x -= .004 * grita; } else if (h < 45) { g = qmul(qeje(lat, CIERRA * guino), g); } else { g = qmul(qeje(z, -resto), g); }
    q[h] = g; x[h] = x[CABEZA] + qrot(qc, o);
  }
  // ---- de su sitio a la calle
  let talla = P[1].x; let o = id * 148;
  for (var h = 0u; h < 47; h++) { let r = reposo[R0 + h]; let g = qmul(q[h], qinv(r[0])); let u = qrot(g, vec3f(1, 0, 0)); let v = qrot(g, vec3f(0, 1, 0)); let n = cross(u, v); escribe(o + h * 3, u, v, n, x[h] - (u * r[1].x + v * r[1].y + n * r[1].z), s, c, talla); }
  for (var l = 0u; l < 2; l++) { let h = select(PIE_I, PIE_D, l == 1); let r = reposo[R0 + h]; let g = qmul(q[h], qinv(r[0])); let f = qrot(g, vec3f(0, 1, 0)); let e = x[h] + qrot(g, vec3f(0, .068, -r[1].z)); huesos[o + 144 + l] = vec4f((e.x * c + e.y * s) * talla, (e.y * c - e.x * s) * talla, e.z * talla, atan2(f.x * c + f.y * s, f.y * c - f.x * s)); }
  huesos[o + 146] = vec4f((x[0].x * c + x[0].y * s) * talla, (x[0].y * c - x[0].x * s) * talla, x[0].z * talla, M.reloj.x); huesos[o + 147] = sitio;
  // ---- lo que lleva en la mano: X, Y, Z de la cosa y su origen
  if (cosa == 0) { return; } var X = vec3f(1, 0, 0); var Y = vec3f(0, 1, 0); var Z = vec3f(0, 0, 1); var en = vec3f(0); let ojos = x[CABEZA] + qrot(qc, vec3f(.10, .07, 0));
  if (cosa == 1 || cosa == 3) {
    let mano = select(MANO_I, MANO_D, cosa == 3); Z = qrot(q[mano], P[5].xyz); en = x[mano] + qrot(q[mano], vec3f(.083, .019, 0)); let a = P[5].w; let k = normalize(cross(vec3f(cos(a), sin(a), 0), Z)); Y = k; X = cross(Y, Z);
  } else if (cosa == 2) { en = x[MANO_D] + qrot(q[MANO_D], vec3f(.098, .026, .004)); let palma = qrot(q[MANO_D], vec3f(0, 1, 0)); Y = normalize(normalize(ojos - en) * .45 + palma); let e = qrot(q[MANO_D], vec3f(1, 0, .25)); Z = normalize(e - Y * dot(e, Y)); X = cross(Y, Z); }
  else { let a = x[MANO_I] + qrot(q[MANO_I], vec3f(.115, .030, 0)); let b = x[MANO_D] + qrot(q[MANO_D], vec3f(.115, .030, 0)); en = (a + b) * .5; let e = normalize(b - a); let v = normalize(ojos - en); Y = normalize(v - e * dot(v, e)); Z = e; X = cross(Y, Z); }
  escribe(o + 141, X, Y, Z, en, s, c, talla);
}
fn escribe(k: u32, u: vec3f, v: vec3f, n: vec3f, p: vec3f, s: f32, c: f32, e: f32) {
  huesos[k] = vec4f(u.x * c + u.y * s, v.x * c + v.y * s, n.x * c + n.y * s, p.x * c + p.y * s) * e; huesos[k + 1] = vec4f(u.y * c - u.x * s, v.y * c - v.x * s, n.y * c - n.x * s, p.y * c - p.x * s) * e; huesos[k + 2] = vec4f(u.z, v.z, n.z, p.z) * e;
}
