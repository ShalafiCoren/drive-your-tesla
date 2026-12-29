// Las teselas lejanas (anillo.ts; las hace tu-barrio/mundo/haz_anillo.py). Va detras de SHARED_GROUND y de barrio.wgsl: el suelo es el mismo suelo_fs de cerca, para que la calle no cambie de color al cruzar. Aqui, los vertices cortos y las casas con sus ventanas dibujadas.
@group(3) @binding(4) var bordeT: texture_2d<f32>;
@group(3) @binding(5) var usoT: texture_2d<u32>;                           // cada metro, que fila de USOS
@group(3) @binding(6) var<uniform> USOS: array<vec4f, 256>;                // uso (haz_anillo.py, USOS), rumbo de las filas, metros entre ellas, tono
@group(3) @binding(3) var<uniform> TO: vec4f;                              // 128 m antes de la esquina suroeste, altura de base, metros de mas hacia la camara

struct CortoIn { @location(0) p: vec4u, @location(1) q: u32, @location(2) uv: vec2i, @location(3) w: vec4u }
fn corto_sitio(p: vec4u) -> vec3f { return TO.xyz - V.cam + vec3f(p.xyz) / 128; }
fn corto_normal(q: u32) -> vec3f { let s = bitcast<i32>(q); return oct_decode(vec2f(f32(extractBits(s, 0u, 8u)), f32(extractBits(s, 8u, 8u))) / 127); }
fn corto_color(q: u32) -> vec3f { return vec3f(f32(extractBits(q, 27u, 5u)) / 31, f32(extractBits(q, 21u, 6u)) / 63, f32(extractBits(q, 16u, 5u)) / 31); }

// ---------------------------------------------------------------- suelo: la malla de alturas, y encima calzadas, aceras, bordillos y rayas
struct RejaIn { @location(0) ij: vec4u, @location(1) z: f32, @location(2) n: vec2f }
@vertex fn rejilla_vs(v: RejaIn) -> BaOut {
  var o: BaOut; let p = vec3f(TO.xy + 128 + vec2f(v.ij.xy) * 2, v.z); o.rel = p - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); o.n = oct_decode(v.n); o.uv = p.xy; o.col = vec4f(.5, .5, .5, 1); o.ex = vec4u(2, 0, 0, 0); return o;
}
/** Lo que no es calle, segun su uso: la foto da el color de cada parcela y encima van surcos, matas, agua... q, metros dentro de la tesela. */
fn campo_de(i: BaOut, q: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
  let rel = i.rel; let W = rel.xy + V.cam.xy; let geo = normalize(i.n); let lejos = length(rel); let w = max(length(dx), length(dy)); let cerca = 1 - smoothstep(25.0, 90.0, lejos); let v = normalize(rel);
  let uf = vec2f(q.x, 250 - q.y) / 250; let k = vec2f(1, -1) / 250; let f1 = textureSampleGrad(foto, fija, uf, dx * k, dy * k).rgb; let fb = textureSampleLevel(foto, fija, uf, 4.5).rgb;
  let n1 = textureSampleGrad(ruido, fina, donde(rel.xy, 7.3), 0, dx / 7.3, dy / 7.3); let n2 = textureSampleGrad(ruido, fina, donde(rel.xy, 1.13) + .31, 0, dx / 1.13, dy / 1.13); let big = textureSampleGrad(ruido, fina, donde(rel.xy, 61.0), 3, dx / 61, dy / 61);
  let c = clamp(vec2i(round(q + (n1.xy - .5) * 1.5 + (n2.xy - .5) * .6)), vec2i(0), vec2i(250)); let u = USOS[textureLoad(usoT, c, 0).r]; let uso = u32(u.x + .5);
  let e3 = vec2f(1, -1) / 3; let q3 = donde(rel.xy, 3.0) * vec2f(1, -1); let sc = textureSampleGrad(muroC, fina, q3, 9, dx * e3, dy * e3).rgb; let sn = textureSampleGrad(muroN, fina, q3, 9, dx * e3, dy * e3); let grano = mix(1.0, clamp(lum(sc) / .35, .62, 1.35), cerca);
  let f = clamp(mix(f1, fb, .3) * vec3f(.62, .55, .47), vec3f(.02), vec3f(.42)); let tierra = mix(f, lum(f) * vec3f(1.24, .97, .72), .45); let verdor = smoothstep(-.010, .035, fb.g - fb.r * .96);
  var a = tierra * grano * (.90 + .2 * n1.x); var g = (sn.xy * 3 - 1.5) * cerca * .8; var s = surface_default(); s.rough = .93; s.f0 = .03; var agua = 0.0; let paja = vec3f(.300, .244, .152) * (.70 + .5 * n2.x); let monte = vec3f(.135, .140, .066) * (.65 + .7 * n2.y);
  let ralo = n2.x * .5 + n1.y * .38 + big.y * .22;                           // donde sale mata y donde no
  if (uso == 1u || uso == 2u || uso == 3u) {
    let d = vec2f(sin(u.y), cos(u.y)); let t = vec2f(d.y, -d.x); let paso = max(u.z, .5); let x = dot(rel.xy, t) / paso + fract(dot(V.cam.xy, t) / paso) + (n1.z - .5) * .16; let se = 1 - smoothstep(.16, .48, w / paso); let on = cos(6.28318 * x);
    if (uso == 2u) {                                                        // hortalizas: caballones con su fila verde
      let m = mix(1 - smoothstep(.24, .34, abs(fract(x) - .5)), .56, 1 - se); let hoja = mix(vec3f(.060, .110, .026), vec3f(.105, .165, .050), n2.x) * mix(1.0, 1.25, u.w); let falta = smoothstep(.2, .45, n2.z + n1.x * .4); a = mix(a * .82, hoja * mix(1.0, .75, cerca * n2.y), m * mix(.30, .96, max(verdor, u.w * .6)) * falta); g += t * sin(6.28318 * x) * .55 * se * cerca; s.trans = .1 * m;
    } else {
      let hondo = select(.24, .10, uso == 3u); a *= 1 + hondo * on * se; g += t * sin(6.28318 * x) * hondo * 1.9 * se; a = mix(a, a * vec3f(1.06, .94, .84), .5 * big.x); let h = smoothstep(.60, .74, ralo) * .65; a = mix(a, mix(paja, monte, smoothstep(.35, .65, n1.z)), h);
    }
  } else if (uso == 4u || uso == 5u || uso == 10u || uso == 16u) {          // monte bajo, solar con hierba seca, pinar
    let cubre = array<f32, 4>(.50, .46, .52, .60)[select(select(select(3, 2, uso == 10u), 1, uso == 5u), 0, uso == 4u)]; let h = smoothstep(cubre - .06, cubre + .09, ralo) * select(.88, .75, uso == 5u); var m = mix(paja, monte, smoothstep(.40, .62, n1.z * .7 + big.z * .3 + select(0.0, -.10, uso == 5u))); if (uso == 10u) { m = vec3f(.150, .098, .056) * (.7 + .6 * n2.x); } a = mix(a, m, h); g += (n2.yz - .5) * 1.6 * h * cerca;
  } else if (uso == 6u || uso == 7u) {                                      // salinas y balsas: agua quieta, con costra de sal en la orilla
    var orilla = 0.0; for (var o = 0u; o < 4u; o++) { let e = array<vec2i, 4>(vec2i(2, 0), vec2i(-2, 0), vec2i(0, 2), vec2i(0, -2))[o]; let z = USOS[textureLoad(usoT, clamp(c + e, vec2i(0), vec2i(250)), 0).r].x; orilla = max(orilla, select(0.0, 1.0, abs(z - u.x) > .5)); }
    if (uso == 6u) { a = mix(vec3f(.115, .090, .084), clamp(fb * vec3f(.62, .50, .48), vec3f(.03), vec3f(.30)), .7); if (orilla > 0) { a = mix(vec3f(.56, .54, .51), tierra, smoothstep(.4, .6, n1.x)); } } else { a = mix(vec3f(.030, .055, .050), fb * .35, .5); if (orilla > 0) { a = tierra * .8; } }
    agua = 1 - orilla; if (agua > 0) { g = (n1.yz - .5) * .035 + (n2.yz - .5) * .03 * cerca; s.rough = .10; s.f0 = .02; } else { g *= .5; }
  } else if (uso == 8u) { a = vec3f(.50, .425, .315) * grano * (.92 + .14 * n1.x); g += (n2.yz - .5) * .8 * cerca; }
  else if (uso == 9u) { let h = mix(vec3f(.062, .098, .026), vec3f(.125, .140, .052), n2.x * .6 + n1.x * .4) * (.8 + .4 * big.x); a = mix(a, h, smoothstep(.0, .5, verdor + (n1.y - .5) * .5 + .15)); g += (n2.yz - .5) * 1.4 * cerca; s.trans = .1; }
  else if (uso == 11u) { a = tierra * mix(1.0, grano, .7) * 1.10 * (.94 + .12 * n1.x); g *= .6; }
  else if (uso == 12u) { a = mix(vec3f(lum(f)) * vec3f(1.04, 1.0, .93), f, .3) * (.92 + .14 * n1.x); g *= .15; }
  else if (uso == 13u || uso == 14u) { a = mix(vec3f(lum(f)) * vec3f(1.03, 1.0, .95), f, .25) * (.88 + .2 * n1.x) * (.95 + .1 * n2.x); g *= .25; s.rough = .85; }
  else if (uso == 15u) { a = clamp(f1 * .62, vec3f(.02), vec3f(.45)); g *= .1; }
  else if (uso == 0u) { a = mix(tierra, vec3f(lum(tierra)) * vec3f(1.06, 1.0, .91) * 1.10, .55) * mix(1.0, grano, .6) * (.92 + .14 * n1.x) * (.95 + .08 * n2.y); g *= .4; }      // entre casas: tierra apisonada y cemento viejo
  s.albedo = a; s.geo = geo; s.normal = inclina(geo, g); let sun = sun_visible_ground(rel, geo, i.pix.xy); var o = shade(s, rel, ambient_fetch(W, 1e4), sun, vec3f(0));
  if (agua > 0) { let r = reflect(v, s.normal); o += sky_color(normalize(vec3f(r.xy, max(r.z, .015)))) * fresnel1(.02, max(-dot(s.normal, v), 0)); }
  return o;
}
/** La calzada va en la propia malla, para que ruede por donde se ve: `bordeT` dice a cuanto esta la raya del bordillo (cada 25 cm, un punto por centimetro, 128 en la raya). */
@fragment fn rejilla_fs(i: BaOut) -> @location(0) vec4f {
  let dx = dpdx(i.rel.xy); let dy = dpdy(i.rel.xy); let ux = dpdx(i.uv); let uy = dpdy(i.uv); let q = (i.rel.xy + (V.cam.xy - TO.xy - 128)) * 4 + .5; let g = 4.0 / 1001; let d = (textureSampleGrad(bordeT, fija, q / 1001, dx * g, dy * g).r * 255 - 128) * .01;
  let w = clamp(max(length(dx), length(dy)) * .5, .012, 1.27); let n = textureSampleGrad(ruido, fina, donde(i.rel.xy, 1.13), 0, dx / 1.13, dy / 1.13).y - .5; let c = sat(.5 - (d + n * .10) / (2 * w)); ORILLA = select(d, -2.0, d < -1.25); var o = vec3f(0);
  if (c > 0) { o = suelo_de(i, 0u, dx, dy, ux, uy).rgb * c; } if (c < 1) { o += campo_de(i, (q - .5) / 4, dx, dy) * (1 - c); } return vec4f(o, 1);
}
@fragment fn llano_fs(i: BaOut) -> @location(0) vec4f { return suelo_de(i, i.ex.x, dpdx(i.rel.xy), dpdy(i.rel.xy), dpdx(i.uv), dpdy(i.uv)); }
/** Lo llano va pegado a la malla: se le acerca un pelo a la camara, mas cuanto mas lejos, para que gane siempre. */
@vertex fn llano_vs(v: CortoIn) -> BaOut {
  var o: BaOut; o.rel = corto_sitio(v.p); o.pix = V.viewProj * vec4f(o.rel, 1); let pinta = (v.p.w & 255u) == 4u; o.pix.z *= 1 + select(.0012, .0022, pinta); o.n = corto_normal(v.q); o.uv = vec2f(v.uv) / 64; o.col = vec4f(corto_color(v.q), 1); o.ex = vec4u(v.p.w & 255u, v.p.w >> 8u, v.w.x, 0); return o;
}

// ---------------------------------------------------------------- casas y tapias
struct ObOut { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) @interpolate(flat) n: vec3f, @location(2) uv: vec2f, @location(3) @interpolate(flat) col: vec3f, @location(4) @interpolate(flat) m: vec4u, @location(5) @interpolate(flat) h: vec3f }
@vertex fn obra_vs(v: CortoIn) -> ObOut {
  var o: ObOut; o.rel = corto_sitio(v.p); o.pix = V.viewProj * vec4f(o.rel, 1); o.n = corto_normal(v.q); o.uv = vec2f(v.uv) / 64; o.col = corto_color(v.q); o.m = vec4u(v.p.w & 255u, v.p.w >> 8u, v.w.y & 15u, v.w.y >> 4u); o.h = vec3f(f32(v.w.x) * .25, f32(v.w.z) * .02, f32(v.w.w) / 255); return o;
}

/** Para las sombras: lo que es casi todo aire no da la de una pared. */
@vertex fn sombra_vs(v: CortoIn) -> @builtin(position) vec4f {
  let m = v.p.w & 255u; var r = corto_sitio(v.p); if (m == 16u) { return vec4f(0, 0, 9, 1); } if (m == 15u && v.uv.y < 13) { r.z += .43; } return V.viewProj * vec4f(r, 1);
}

fn azar1(k: u32) -> f32 { return hash1(k); }
/** Cuanto cubre un pixel de ancho w un rectangulo de medios lados b. */
fn cubre(p: vec2f, b: vec2f, w: f32) -> f32 { let q = b - abs(p); return sat(q.x / w + .5) * sat(q.y / w + .5); }

struct Vano { a: vec3f, n: vec3f, tapa: f32, sol: f32, rough: f32, espejo: f32, luz: f32 }
/** Que hay en este punto de una fachada: el hueco que le toca a su casilla, hundido de verdad (se mira por donde entra la vista) y con la sombra que le hace el sol. T = a lo largo de la pared, n = hacia fuera, w = metros por pixel. */
fn vano(uv: vec2f, W: f32, pisos: u32, clase: u32, h: f32, sem: u32, T: vec3f, n: vec3f, v: vec3f, w: f32, pared: vec3f) -> Vano {
  var o: Vano; o.a = pared; o.n = n; o.sol = 1; o.rough = .88; o.luz = 1;
  if (clase == 0u || W < 1.7 || uv.y < 0 || uv.y > h * f32(pisos)) { return o; }
  let paso = array<f32, 7>(3.2, 3.2, 3.6, 3.1, 4.4, 6.5, 2.5)[clase]; let N = max(1.0, round(W / paso)); let m = W / N; let ix = clamp(floor(uv.x / m), 0.0, N - 1); let iy = min(floor(uv.y / h), f32(pisos) - 1); let bajo = iy < .5;
  let k = hash_u(sem * 7919u + u32(ix) * 104729u + u32(iy) * 1299709u + u32(W * 4) * 31u); let r = azar1(k); let r2 = azar1(k ^ 0x9e3779b9u); let casa = azar1(sem * 131u + 7u); let casa2 = azar1(sem * 977u + 3u);
  var a = .55; var b0 = .95; var b1 = 2.12; var que = 0u;                    // medio ancho, de donde a donde, y que es: 0 ventana, 1 puerta de cristal, 2 puerta, 3 cochera, 4 escaparate
  if (clase == 1u || clase == 2u) {
    if (r > select(.86, .62, clase == 2u)) { return o; }
    a = select(.45, .75, casa > .45) * select(1.0, .8, clase == 2u); if (bajo) { if (clase == 1u && u32(ix) == u32(casa * N)) { que = 2u; a = .48; b0 = .0; b1 = 2.12; } else if (r2 > .62) { que = 1u; a = max(a, .8); b0 = .02; b1 = 2.15; } } else if (r2 > .5) { que = 1u; a = max(a, .7); b0 = .02; b1 = 2.12; }
  } else if (clase == 3u) {
    if (bajo && casa2 > .35) { que = 4u; a = m * .5 - .28; b0 = .12; b1 = 2.75; if (u32(ix) == u32(N * .5)) { que = 2u; a = .7; b0 = 0; b1 = 2.4; } } else if (u32(ix + select(0.0, 1.0, casa > .5)) % 2u == 0u) { que = 1u; a = .85; b0 = .02; b1 = 2.12; } else { a = .62; }
  } else if (clase == 4u) { if (bajo) { que = 4u; a = m * .5 - .22; b0 = .10; b1 = min(2.7, h - .5); } else { a = .8; } }
  else if (clase == 5u) { if (N > 1 && u32(ix) == u32(N * .5) && iy < .5) { que = 3u; a = 2.0; b0 = 0; b1 = min(4.2, h - .4); } else if (iy < f32(pisos) - 1 || r > .75) { return o; } else { a = m * .36; b0 = h - 1.5; b1 = h - .7; } }
  else { a = m * .5 - .38; b0 = 1.0; b1 = 2.35; if (bajo && u32(ix) == u32(N * .5)) { que = 1u; a = m * .5 - .2; b0 = 0; b1 = 2.3; } }
  a = min(a, m * .5 - .18); b1 = min(b1, h - .28); if (a < .2 || b1 - b0 < .4) { return o; }
  let p = vec2f(uv.x - (ix + .5) * m, uv.y - iy * h - (b0 + b1) * .5); let b = vec2f(a, (b1 - b0) * .5);
  let ventana = que == 0u || que == 1u; let recerco = casa2 > .62 && que < 3u;
  if (recerco) { let c = cubre(p, b + .13, w); o.a = mix(o.a, mix(pared * .78, vec3f(.62, .56, .46), step(.8, casa2)), c); }
  else if (que == 0u) { o.a = mix(o.a, pared * .86, cubre(p + vec2f(0, b.y + .03), vec2f(a + .08, .03), w)); }                          // el vierteaguas
  if (clase == 3u && que == 1u && !bajo) { o.a = mix(o.a, pared * 1.04, cubre(vec2f(p.x, p.y + b.y + .10), vec2f(a + .55, .10), w)); o.a = mix(o.a, pared * .45, cubre(vec2f(p.x, p.y + b.y + .25), vec2f(a + .55, .05), w) * .8); }      // el canto del balcon y su sombra
  let c = cubre(p, b, w); if (c <= 0) { return o; }
  let hondo = select(.16, .08, que == 2u || que == 3u); let vt = dot(v, T); let vz = v.z; let vn = max(-dot(v, n), .12); let lejos = smoothstep(.03, .12, w); let q = p + vec2f(vt, vz) * (hondo / vn) * (1 - lejos);
  let dentro = cubre(q, b, max(w, .004)); var d: vec3f; var rough = .5; var espejo = 0.0;
  // lo que hay al fondo del hueco
  let y = q.y + b.y; let H = 2 * b.y;
  if (que == 2u) { d = mix(vec3f(.62, .60, .56), select(vec3f(.12, .055, .03), vec3f(.05, .05, .055), casa > .5), step(.3, casa2)); let x = abs(q.x); d *= 1 - .35 * cubre(vec2f(x - a * .5, y - 1.0), vec2f(.012, .8), w); d *= 1 - .3 * cubre(vec2f(x, abs(y - 1.05) - .45), vec2f(a - .12, .012), w); rough = .45; }
  else if (que == 3u) { d = mix(vec3f(.60, .60, .58), vec3f(.18, .24, .30), step(.6, casa)) * (1 - .35 * raya(y / .5, .05, w / .5)); rough = .5; }
  else {
    let baja = select(clamp(casa * .9 + (r2 - .5) * .7, 0.0, 1.0), 0.0, que == 4u || clase >= 4u) * step(.22, r); let tope = H * (1 - baja); let per = sat((y - tope) / w + .5) * step(.001, baja);                                // la persiana, echada a medias
    let blanca = step(casa2, .72); let col = mix(vec3f(.13, .075, .04), vec3f(.70, .69, .66), blanca); let marco = mix(vec3f(.14, .08, .045), vec3f(.74, .74, .72), step(casa2, .78)) * select(1.0, .35, clase >= 5u);
    let g = min(a - abs(q.x), min(y, H - y)); let ma = max(sat((.055 - g) / w + .5), select(0.0, sat((.03 - abs(q.x)) / w + .5), a > .5)); let hondura = .035 + .05 * (1 - y / H) * r;
    d = mix(vec3f(hondura) * vec3f(1.0, 1.02, 1.05), marco, ma); espejo = 1 - ma; let l = 1 - .45 * raya(y / .05, .16, w / .05) * (1 - lejos); d = mix(d, col * l, per * (1 - ma * .0)); espejo *= 1 - per; rough = mix(.08, .55, max(ma, per));
    if (que == 4u) { d = mix(d, vec3f(.10, .09, .08) + .22 * vec3f(r, r2, casa) * step(.35, fract(q.x * .9 + r)), .6 * espejo); }
  }
  // el canto del hueco: la pared que se ve de lado
  let canto = pared * select(.80, .60, q.y > b.y); d = mix(canto, d, dentro); espejo *= dentro;
  // la sombra que el sol echa dentro
  let sn = dot(F.sunDir, n); if (sn > .02 && lejos < 1) { let s = q + vec2f(dot(F.sunDir, T), F.sunDir.z) * (hondo / max(sn, .15)); o.sol = mix(1.0, mix(1.0, cubre(s, b, .03), dentro), (1 - lejos) * c); }
  // la reja, delante
  if (bajo && ventana && clase < 3u && casa > .25 && que == 0u) { let x = fract((p.x + a) / .13) - .5; let re = max(sat((.007 - abs(x) * .13) / w + .5) * min(1.0, .015 / w), select(0.0, 1.0, abs(abs(p.y) - b.y * .62) < .010) * min(1.0, .02 / w)); let col = select(vec3f(.03), vec3f(.62), casa2 > .7); d = mix(d, col, re); espejo *= 1 - re; }
  if (que == 1u && !bajo) { let ba = y - 0.02; if (ba < 1.0) { let x = fract(p.x / .12) - .5; let maciza = clase == 3u && casa2 > .5; let re = select(max(sat((.008 - abs(x) * .12) / w + .5) * min(1.0, .016 / w), sat((.03 - abs(ba - .97)) / w + .5)), 1.0, maciza); d = mix(d, select(vec3f(.05), pared, maciza), re); espejo *= 1 - re; } }
  o.a = mix(o.a, d, c); o.rough = mix(.88, rough, c); o.espejo = espejo * c; o.luz = mix(1.0, mix(.75, .62, espejo), c); return o;
}

@fragment fn obra_fs(i: ObOut) -> @location(0) vec4f {
  let dx = dpdx(i.uv); let dy = dpdy(i.uv); let px = dpdx(i.rel); let py = dpdy(i.rel);
  if (i.m.x == 13u || i.m.x == 14u) { var b: BaOut; b.pix = i.pix; b.rel = i.rel; b.n = i.n; b.uv = i.rel.xy; b.col = vec4f(.94, .94, .92, 1); b.ex = vec4u(0, 25, 0, 0); return suelo_de(b, select(0u, 4u, i.m.x == 14u), px.xy, py.xy, px.xy, py.xy); }      // el tablero de un puente: asfalto con sus rayas
  let rel = i.rel; let P = rel + V.cam; let v = normalize(rel); var geo = i.n; let revuelta = dot(geo, v) > 0; if (revuelta) { geo = -geo; }
  var s = surface_default(); s.geo = geo; s.normal = geo; s.rough = .88; s.f0 = .03; let mat = i.m.x; let sem = f32(i.m.y) / 255; let w = max(max(length(dx), length(dy)) * .7, .002); var sol = 1.0; var espejo = 0.0; var claro = vec3f(0);
  let n1 = textureSampleGrad(ruido, fina, i.uv / 7.3 + sem * 7, 0, dx / 7.3, dy / 7.3); let n2 = textureSampleGrad(ruido, fina, i.uv / 1.13 + sem * 3, 0, dx / 1.13, dy / 1.13); let cerca = 1 - smoothstep(30.0, 80.0, length(rel));
  var a = visto_en_foto(i.col, geo); s.ao = i.h.z;
  if (mat == 0u) {                                                          // pared de casa
    a *= (.955 + .06 * n1.x + .03 * n2.y); a *= mix(vec3f(1), vec3f(.80, .75, .66), exp(-max(i.uv.y, 0.0) * 2.6) * sat(.15 + .9 * n1.y)); let g = vec2f(.62, .055); let ch = textureSampleGrad(ruido, fina, i.uv * g + sem * 5, 0, dx * g, dy * g); a *= 1 - .08 * smoothstep(.50, .86, ch.x) * smoothstep(.40, .68, n1.y);
    if (i.m.w == 5u) { a *= 1 - .16 * raya(i.uv.x / .25, .3, w / .25); }      // la nave, de chapa
    let T = normalize(vec3f(-i.n.y, i.n.x, 0)); let q = vano(i.uv, i.h.x, i.m.z, i.m.w, max(i.h.y, 2.2), i.m.y, T, i.n, v, w, a); a = q.a; s.rough = q.rough; sol = q.sol; espejo = q.espejo; s.ao *= q.luz; if (espejo > 0) { s.f0 = .04; }
  } else if (mat == 1u) {                                                   // teja
    let o = obra(5u, 1.8, i.uv + vec2f(sem * 37, 0), dx, dy, px, py, teja(i.col), geo, 1); a = o.a * (.90 + .14 * n1.x + .06 * n2.y); s.normal = o.n; s.ao *= .8 + .2 * o.h; s.rough = .86; a *= mix(mix(.50, 1.46, smoothstep(.2, .7, o.h)), 1.0, smoothstep(.05, .20, w));
  } else if (mat == 2u) {                                                   // azotea: su color, con manchas y charcos secos
    a *= (.80 + .32 * n1.x) * (.92 + .16 * n2.y);
  } else if (mat == 3u || mat == 10u || mat == 12u) {                       // tapia, hormigon y cantos
    a *= .94 + .08 * n1.x + .04 * n2.y; if (abs(geo.z) < .5) { a *= mix(vec3f(1), vec3f(.76, .70, .60), exp(-max(i.uv.y, 0.0) * 3.2) * sat(.25 + .85 * n1.y)); } if (cerca > 0) { let o = obra(0u, 3.2, i.uv + vec2f(sem * 37, 0), dx, dy, px, py, vec3f(.5), geo, .3 * cerca); a *= mix(vec3f(1), o.a * 2, cerca * .35); s.normal = o.n; }
  } else if (mat == 4u) {                                                   // seto
    a *= .40 + 1.1 * n2.x * n1.y + .45 * n2.z; s.trans = .2; s.rough = .75; s.normal = normalize(geo + (vec3f(n2.x, n2.y, n2.z) - .5) * 1.3 * cerca);
  } else if (mat == 5u) {                                                   // puerta y cochera de chapa
    a *= 1 - .30 * raya(i.uv.x / .16, .06, w / .16); a *= .95 + .08 * n1.x; s.rough = .45; s.f0 = .04;
  } else if (mat == 6u) { a *= mix(.62 + .6 * azar2(vec2f(floor(i.uv.x / .013), floor(i.uv.y / .7))), .92, smoothstep(.004, .012, w)) * (1 - .3 * raya(i.uv.y / .42, .03, w / .42)); s.rough = .95; }      // brezo
  else if (mat == 7u) { let q = (fract(i.uv / .25) - .5) * .25; let l = length(vec2f(.125) - abs(q)); let hueco = sat((abs(l - .103) - .0115) / w + .5) * sat((.108 - max(abs(q.x), abs(q.y))) / w + .5); a *= 1 - .72 * mix(hueco, .45, smoothstep(.06, .16, w)); }      // bloque calado
  else if (mat == 11u) { let y = fract(i.uv.y / .115); a *= 1 - .75 * mix(step(y, .13), .13, smoothstep(.03, .08, w)); s.rough = .5; s.f0 = .04; }      // lamas
  else if (mat == 8u) { a *= 1 - .22 * raya(i.uv.x / .2, .35, w / .2); a *= .92 + .12 * n1.x; s.rough = .5; s.f0 = .05; }      // chapa
  else if (mat == 9u) {                                                     // invernadero: plastico tenso y blanquecino entre tubos, con la malla verde de abajo y polvo. La luz lo atraviesa: por la sombra tambien es claro
    let pared = abs(geo.z) < .5; let pli = textureSampleGrad(ruido, fina, i.uv * vec2f(.55, .035) + sem, 0, dx * vec2f(.55, .035), dy * vec2f(.55, .035)).x; a = mix(a, vec3f(.66, .68, .67), .45) * (.90 + .16 * pli) * (.97 + .05 * n1.x);
    let tubo = max(raya(i.uv.x / 2.5, .022, w / 2.5), select(0.0, sat((.028 - abs(i.uv.y - 1.95)) / w + .5) * min(1.0, .056 / w), pared)); let verde = select(0.0, 1 - smoothstep(-.02, .02, i.uv.y - .85), pared); a = mix(a, vec3f(.115, .160, .125), verde * .62); a *= 1 - .50 * tubo; if (pared) { a *= mix(vec3f(1), vec3f(.80, .70, .58), exp(-max(i.uv.y, 0.0) * 2.2) * .7); }
    claro = a * (.42 - .22 * verde) * (1 - .6 * tubo); s.trans = .30; s.rough = .30; s.f0 = .045; s.normal = normalize(geo + vec3f(n1.y - .5, n1.z - .5, 0) * .06);
  } else if (mat == 15u) {                                                  // quitamiedos: la onda de chapa arriba y un poste cada cuatro metros
    let poste = abs(fract(i.uv.x / 4 + sem) - .5) * 4 > 1.94; if (i.uv.y < .43 && !poste) { discard; } let y = (i.uv.y - .43) / .32; a *= select(.72 + .38 * abs(sin(y * 6.2832)), .62, i.uv.y < .43); s.rough = .45; s.f0 = .10;
  } else if (mat == 16u) {                                                  // valla de alambre: postes cada tres metros, rombos de siete centimetros y tres hilos de espino arriba. De lejos, un velo
    let u = i.uv.x; let y = i.uv.y; let poste = sat((.035 - abs(fract(u / 3) - .5) * 3 + 0) / w + .5) * 0 + sat((abs(fract(u / 3) - .5) * 3 - 1.465) / w + .5); let r = abs(fract(vec2f(u + y, u - y) / .0707) - .5) * .05; let hilo = max(sat((.0022 - min(.025 - r.x, .025 - r.y)) / w + .5), 0.0);
    let malla = select(select(0.0, sat((.003 - abs(fract((y - 2.2) / .15) - .5) * .15 + 0) / w + .5), y > 2.2), mix(hilo, .20, smoothstep(.002, .012, w)), y < 2.2); let hay = max(max(poste, malla), select(0.0, 1.0, y < .18)); let d = fract(52.9829189 * fract(dot(i.pix.xy, vec2f(.06711056, .00583715)))); if (hay < max(d, .02)) { discard; }
    a = mix(a * .8, select(vec3f(.30, .31, .30), vec3f(.44, .42, .38), y < .18), max(poste, select(0.0, 1.0, y < .18))); s.rough = .5; s.f0 = .06;
  }
  s.albedo = max(a, vec3f(0)); let sun = sun_visible(rel, geo, i.pix.xy) * sol; let luz = ambient_fetch(P.xy, 1e4); var c = shade(s, rel, luz, sun, vec3f(0)); c += claro * (ambient_eval(luz, vec3f(0, 0, 1)) + F.sunColor * F.sun * max(F.sunDir.z, 0) * .5 / PI);
  if (espejo > 0) { let r = reflect(v, geo); let f = min(fresnel1(.045, max(-dot(geo, v), 0)) * 1.3, .22); let cielo = sky_color(normalize(vec3f(r.xy, max(r.z, .02)))); c += mix(vec3f(lum(cielo)) * vec3f(.24, .23, .21), cielo, smoothstep(.04, .30, r.z)) * f * espejo; }      // un cristal es casi negro: devuelve la acera de enfrente, y cielo solo hacia arriba
  return vec4f(c, 1);
}
