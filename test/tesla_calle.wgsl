// Calle inventada para la prueba del coche: suelo mojado, dos aceras, fachadas con ventanas y escaparates, farolas cálidas y cielo azul oscuro. Todo son planos y cajas, así que cada rayo se resuelve con cuentas. Va detrás de SHARED_GROUND.
override SECO: f32 = 0;
const FACHADA: f32 = 11.5;
struct CalleOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn calle_vs(@builtin(vertex_index) i: u32) -> CalleOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: CalleOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }

fn azar2(a: f32, b: f32) -> f32 { return hash1(u32(i32(a) + 4000) * 7919u + u32(i32(b) + 4000) * 104729u); }
fn ruido(p: vec2f) -> f32 { let i = floor(p); let f = p - i; let u = f * f * (3 - 2 * f); return mix(mix(azar2(i.x, i.y), azar2(i.x + 1, i.y), u.x), mix(azar2(i.x, i.y + 1), azar2(i.x + 1, i.y + 1), u.x), u.y); }
/** Farola k: a la izquierda cada 24 m, a la derecha las mismas corridas 12 m. */
fn farola(k: i32) -> vec3f { let lado = select(-1.0, 1.0, (k & 1) == 1); return vec3f(lado * 5.9, f32(k) * 12 + 5, 6.6); }
const CALIDA = vec3f(1, .70, .40);
/** Luz de las farolas (irradiancia / pi) en p con la normal n. */
fn de_farolas(p: vec3f, n: vec3f) -> vec3f { var e = 0.0; let k0 = i32(floor((p.y - 5) / 12)); for (var k = k0 - 4; k <= k0 + 5; k++) { let d = farola(k) - p; let r2 = dot(d, d) + .3; let l = d / sqrt(r2); let abajo = max(l.z, 0); e += max(dot(n, l), 0) * abajo * (.35 + 1.1 * (1 - abajo * abajo)) * 21 / (PI * r2); } return CALIDA * e; }
fn cielo(d: vec3f) -> vec3f { let h = max(d.z, 0); return mix(vec3f(.0062, .0125, .036), vec3f(.075, .052, .060), exp(-h * 6.5)); }
fn alto(b: f32, lado: f32) -> f32 { return 12 + floor(azar2(b, lado * 7) * 4) * 3.1; }

struct Toca { t: f32, que: i32, n: vec3f }
fn mira(o: vec3f, d: vec3f, suelo: bool) -> Toca {
  var q = Toca(1e5, 0, vec3f(0));
  if (suelo && d.z < -1e-5) { q = Toca(-o.z / d.z, 1, vec3f(0, 0, 1)); }
  if (abs(d.x) > 1e-5) { let lado = sign(d.x); let t = (lado * FACHADA - o.x) / d.x; let p = o + d * t; if (t > 0 && t < q.t && p.z > 0 && p.z < alto(floor(p.y / 13), lado)) { q = Toca(t, 2, vec3f(-lado, 0, 0)); } }
  // farolas: la luminaria es una caja plana, el poste un cilindro
  let k0 = i32(floor((o.y - 5) / 12)); let dir = select(-1, 1, d.y > 0);
  for (var j = -2; j < 9; j++) {
    let k = k0 + j * dir; let c = farola(k); let h = vec3f(.16, .34, .035); let inv = 1 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); let a = (c - h - o) * inv; let b = (c + h - o) * inv; let lo = min(a, b); let hi = max(a, b); let t0 = max(lo.x, max(lo.y, lo.z)); let t1 = min(hi.x, min(hi.y, hi.z));
    if (t1 > max(t0, 0) && t0 > 0 && t0 < q.t) { q = Toca(t0, select(4, 3, t0 == lo.z && d.z > 0), vec3f(0, 0, -1)); }
    let px = c.x + sign(c.x) * 1.5; let e = o.xy - vec2f(px, c.y); let A = dot(d.xy, d.xy); let B = dot(e, d.xy); let D = B * B - A * (dot(e, e) - .0064); if (D > 0) { let t = (-B - sqrt(D)) / A; let z = o.z + d.z * t; if (t > 0 && t < q.t && z > 0 && z < 6.7) { let m = (e + d.xy * t) / .08; q = Toca(t, 4, vec3f(m, 0)); } }
    let br = (c.z + .06 - o.z) / select(d.z, 1e-6, abs(d.z) < 1e-6); let bp = o + d * br; if (br > 0 && br < q.t && abs(bp.y - c.y) < .04 && (bp.x - c.x) * sign(c.x) > 0 && (bp.x - px) * sign(c.x) < 0) { q = Toca(br, 4, vec3f(0, 0, -1)); }
  }
  return q;
}
fn fachada(p: vec3f, n: vec3f, ancho: f32) -> vec3f {
  let lado = -n.x; let b = floor(p.y / 13); let u = p.y - b * 13; let tono = mix(vec3f(.30, .25, .20), vec3f(.22, .20, .20), azar2(b, lado * 3)); var c = tono * (de_farolas(p, n) + vec3f(.006, .008, .014) + CALIDA * .035 * exp(-p.z * .3)) * (.8 + .3 * ruido(p.yz * vec2f(1.2, .7)));
  let borde = max(ancho, .02);
  if (p.z < 3.7) {                                                         // bajos: escaparates y portales
    let v = floor(u / 4.333); let x = u - v * 4.333; let hay = azar2(b * 3 + v, lado * 11 + 5); let m = smoothstep(0, borde, x - .35) * smoothstep(0, borde, 3.98 - x) * smoothstep(0, borde, p.z - .45) * smoothstep(0, borde, 3.0 - p.z); let barra = smoothstep(0, borde, abs(x - 2.17) - .04); let col = mix(vec3f(1, .78, .50), vec3f(.80, .90, 1), step(.78, azar2(b + v, 3)));
    if (hay > .38) { c = mix(c, col * (.34 + .75 * exp(-sq((p.z - 2.3) * 1.1)) + .3 * ruido(p.yz * 2.1)) * barra, m); } else { c = mix(c, vec3f(.006, .007, .010), m); }
    let toldo = smoothstep(0, borde, x - .2) * smoothstep(0, borde, 4.13 - x) * smoothstep(0, borde, p.z - 3.08) * smoothstep(0, borde, 3.55 - p.z); if (hay > .62) { let r = azar2(b, v + 21); c = mix(c, select(select(vec3f(1, .10, .08), vec3f(.10, .55, 1), r > .33), vec3f(1, .85, .60), r > .66) * .9, toldo * .8); }
  } else { let f = floor((p.z - 3.7) / 3.1); let z = p.z - 3.7 - f * 3.1; let v = floor(u / 2.1667); let x = u - v * 2.1667; let m = smoothstep(0, borde, x - .55) * smoothstep(0, borde, 1.62 - x) * smoothstep(0, borde, z - .7) * smoothstep(0, borde, 2.35 - z); let r = azar2(b * 9 + v, f * 13 + lado * 5); let on = step(.66, r); let marco = smoothstep(0, borde, abs(x - 1.08) - .03);
    c = mix(c, mix(vec3f(.0045, .006, .010), mix(vec3f(1, .74, .42), vec3f(.75, .85, 1), step(.93, r)) * (.16 + .5 * (r - .66)) * (.7 + .5 * z / 2.35), on) * mix(.3, 1.0, marco), m); }
  return c;
}
fn suelo(p: vec3f, rel: vec3f, pix: vec2f) -> vec3f {
  let v = -normalize(rel); let far = length(rel); let ax = abs(p.x); let acera = smoothstep(6.98, 7.02, ax); let g = ruido(p.xy * 38) * .5 + ruido(p.xy * 90) * .5; let fino = exp(-far * .09);
  var alb = mix(vec3f(.040, .040, .042), vec3f(.13, .125, .12), acera) * (1 + (g - .5) * .7 * fino); let junta = min(abs(fract(p.x * 1.6667) - .5), abs(fract(p.y * 1.6667) - .5)); alb *= mix(1.0, .55, acera * smoothstep(.46, .5, .5 - junta) * fino);
  let raya = select(0.0, 1.0, abs(p.x + 1.95) < .06 && fract(p.y / 9) < .5) + select(0.0, 1.0, abs(ax - 5.0) < .05); alb = mix(alb, vec3f(.42), min(raya, 1) * (.75 + .25 * g));
  let charco = SECO_NO() * smoothstep(.50, .62, ruido(p.xy * vec2f(.33, .17) + 7) * .75 + ruido(p.xy * vec2f(1.3, .8)) * .25); let agua = SECO_NO() * mix(.72, 1.0, charco); let rough = mix(.27 - .06 * g, .035, charco); alb *= mix(1.0, .62, agua);
  let ola = (vec2f(ruido(p.xy * 21), ruido(p.xy * 21 + 31)) - .5) * (.055 * (1 - charco) + .002) * fino; let n = normalize(vec3f(ola, 1)); let N = vec3f(0, 0, 1);
  let luz = de_farolas(p, N) + vec3f(.014, .018, .034) + CALIDA * .02 * smoothstep(3, 11, ax); let sombra = beside_sky(rel); var c = alb * luz * sombra; let NoV = max(dot(n, v), .02); let f = fresnel1(.02, NoV);
  if (agua > 0) { let espejo = mirror_at(rel, n, N, rough, pix, vec2f(0)); c = c * (1 - f * agua) + espejo * f * agua; } else { c += alb * 0; }
  return c + beside_lamps_ground(rel, v, n, alb, n, agua * (1 - charco), max(rough, .12), N, charco, .05);
}
fn SECO_NO() -> f32 { return 1 - SECO; }

struct Calle { @location(0) c: vec4f, @builtin(frag_depth) z: f32 }
@fragment fn calle_fs(i: CalleOut) -> Calle {
  let d = ray_dir(i.uv - V.jitter.xy); let q = mira(V.cam, d, V.kind != 1); var c = cielo(d); var z = 0.0;
  if (q.que > 0 && q.t < 400) {
    let rel = d * q.t; let p = V.cam + rel; if (V.kind == 1 && p.z < 0) { return Calle(vec4f(0), 0); }
    if (q.que == 1) { c = suelo(p, rel, i.pos.xy); } else if (q.que == 2) { c = fachada(p, q.n, q.t * V.tanX * 2 * V.size.z * 1.2 / max(abs(dot(d, q.n)), .1)); } else if (q.que == 3) { c = CALIDA * 150; } else { c = vec3f(.02) * (de_farolas(p, q.n) + .02); }
    c = mix(c, cielo(normalize(vec3f(d.xy, .02))) * 1.1, 1 - exp(-q.t * .0045)); let k = V.viewProj * vec4f(rel, 1); z = k.z / k.w;
  }
  return Calle(vec4f(c * F.sky, 1), max(z, 1e-9));
}
