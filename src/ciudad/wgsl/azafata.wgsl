// La azafata de la salida (azafata.ts, pipeline/ciudad/azafata.py): piel, pelo de laminas, ojos y ropa, con la luz de la calle, el foco del portico (con sombra) y las dos torres del podio a contraluz.
struct Az { sitio: vec4f, foco: vec4f, focoColor: vec4f, torreA: vec4f, torreB: vec4f, torreColor: vec4f, sombra: mat4x4f, formas: array<vec4f, 2>, tela: vec4f, cuerpo: array<vec4f, 34>, ojos: array<vec4f, 2> }      // tela.yz: giro de los ojos, radianes a su izquierda y arriba; ojos: centro de cada uno en reposo; en su cuarto numero, el aire (este, norte), m/s. tela.w: que materiales son falda, un bit por cada uno
struct AzMat { base: vec4f, laca: vec4f, brillo: vec4f }                    // color, rugoso | laca, su rugosidad, metal, corte | brillo de media, tipo
@group(2) @binding(0) var<uniform> AZ: Az;                                  // sitio: pies en el mundo; foco y torres: lugar respecto a los pies, fuerza
@group(2) @binding(1) var<storage, read> azHuesos: array<vec4f>;            // tres filas por hueso: del reposo al mundo, desde los pies
@group(2) @binding(2) var<storage, read> azMats: array<AzMat>;
@group(2) @binding(3) var azMuestra: sampler;
@group(2) @binding(4) var azSombra: texture_depth_2d;
@group(2) @binding(5) var<storage, read> azFormas: array<u32>;              // expresiones: por punto que se mueve, 6 veces (sitio, normal) en medios flotantes
@group(3) @binding(0) var azColor: texture_2d<f32>;
@group(3) @binding(1) var azRelieve: texture_2d<f32>;
@group(3) @binding(2) var azOrm: texture_2d<f32>;

struct AzIn { @location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) uv: vec2f, @location(3) hue: vec4u, @location(4) pes: vec4f, @location(5) col: vec4f, @location(6) extra: vec4u }
struct AzOut { @builtin(position) pix: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) col: vec4f, @location(4) ao: f32, @location(5) @interpolate(flat) mat: u32 }
fn az_hueso(i: u32, p: vec4f) -> vec3f { let k = i * 3u; return vec3f(dot(azHuesos[k], p), dot(azHuesos[k + 1u], p), dot(azHuesos[k + 2u], p)); }
fn az_pone(v: AzIn) -> AzOut {
  var o: AzOut; var q = vec4f(v.pos, 1); var m = vec4f(oct_decode(v.nrm), 0); let fi = v.extra.z | (v.extra.w << 8u);
  if (azMats[v.extra.y].brillo.w == 2.0) {                                    // el ojo gira en su sitio: se adelanta a la cabeza
    let c = AZ.ojos[select(0, 1, v.pos.x < 0)].xyz; let g = AZ.tela.yz; let cy = cos(g.x); let sy = sin(g.x); let cp = cos(g.y); let sp = sin(g.y); let d = q.xyz - c;
    let e = vec3f(d.x, d.y * cp + d.z * sp, d.z * cp - d.y * sp); let f = vec3f(m.x, m.y * cp + m.z * sp, m.z * cp - m.y * sp); q = vec4f(c + vec3f(e.x * cy + e.z * sy, e.y, e.z * cy - e.x * sy), 1); m = vec4f(f.x * cy + f.z * sy, f.y, f.z * cy - f.x * sy, 0);
  }
  if (fi > 0u) { for (var k = 0u; k < 6u; k++) { let w = AZ.formas[k >> 2u][k & 3u]; if (w > .001) { let e = ((fi - 1u) * 6u + k) * 3u; let a = unpack2x16float(azFormas[e]); let b = unpack2x16float(azFormas[e + 1u]); let c = unpack2x16float(azFormas[e + 2u]); q += w * vec4f(a, b.x, 0); m += w * vec4f(b.y, c, 0); } } } for (var k = 0; k < 4; k++) { let w = v.pes[k]; if (w > 0) { o.p += w * az_hueso(v.hue[k], q); o.normal += w * az_hueso(v.hue[k], m); } }
  o.uv = v.uv; o.col = v.col; o.ao = f32(v.extra.x) / 255; o.mat = v.extra.y; az_aire(v, &o); return o;
}
/** La falda y los mechones sueltos se mueven con el aire: el bajo se va con el viento y ondea por tablas; hacia las piernas cede poco. Lo que da un coche al pasar se frena: no se levanta. */
fn az_aire(v: AzIn, o: ptr<function, AzOut>) {
  let W = vec2f(AZ.ojos[0].w, AZ.ojos[1].w); let L = length(W); let t = F.time;
  if (((u32(AZ.tela.w) >> v.extra.y) & 1u) == 1u) {
    let h = sat((1.10 - v.pos.y) / .27); let e = normalize(vec2f(v.pos.x, v.pos.z - .035) + vec2f(1e-5, 0)); let a = atan2(e.x, e.y); var fuera = vec3f(0); for (var k = 0; k < 4; k++) { if (v.pes[k] > 0) { fuera += v.pes[k] * az_hueso(v.hue[k], vec4f(e.x, 0, e.y, 0)); } }
    let onda = .55 * sin(t * 2.6 + a * 3) + .35 * sin(t * 4.1 - a * 5 + 1.7); var d = vec3f(W / (1 + .35 * L) * (.022 * (1 + .4 * sin(t * 1.9 + a))), 0) + fuera * (onda * .012 * min(L, 2.0));
    let hacia = dot(d, fuera); if (hacia < -.016) { d -= fuera * (hacia + .016); } d.z += .25 * length(d.xy); (*o).p += d * (h * h); (*o).normal += (vec3f(0, 0, 1) * (dot(d, fuera) * 4) + cross(vec3f(0, 0, 1), fuera) * (cos(t * 2.6 + a * 3) * -.10 * min(L, 2.0))) * h;
  } else if (azMats[v.extra.y].brillo.w == 1.0) {
    let h = 1 - smoothstep(1.50, 1.65, v.pos.y); (*o).p += vec3f(W / (1 + .3 * L), 0) * (h * .011 * (1 + .7 * sin(t * 3.1 + v.pos.x * 40) + .4 * sin(t * 5.3 + v.pos.y * 30)));
  }
}
@vertex fn azafata_vs(v: AzIn) -> AzOut { var o = az_pone(v); o.pix = V.viewProj * vec4f(o.p + (AZ.sitio.xyz - V.cam), 1); return o; }
@vertex fn azafata_sombra_vs(v: AzIn) -> AzOut { var o = az_pone(v); o.pix = AZ.sombra * vec4f(o.p, 1); return o; }
@fragment fn azafata_sombra_fs(i: AzOut) { let a = textureSample(azColor, azMuestra, i.uv).a; let m = azMats[i.mat]; if (m.laca.w > 0 && a < .45) { discard; } }

/** Cuanto foco llega: ocho lecturas del mapa en espiral, giradas en cada punto y en cada imagen. */
fn az_visto(p: vec3f, n: vec3f, l: vec3f, pix: vec2f) -> f32 {
  let c = AZ.sombra * vec4f(p + n * (.004 + .008 * (1 - sat(dot(n, l)))), 1); let q = c.xyz / c.w; let uv = q.xy * vec2f(.5, -.5) + .5; let r = noise4(pix, F.frame); var s = 0.0;
  for (var k = 0; k < 8; k++) { let a = r.x * 6.2832 + f32(k) * 2.39996; let d = sqrt((f32(k) + r.y) / 8) * .0026; s += textureSampleCompareLevel(azSombra, shadowCompare, uv + vec2f(cos(a), sin(a)) * d, q.z + .00025); } return s / 8;
}
/** Luz de alrededor a la altura del pecho, para todo el cuerpo: el volumen de la calle ya lleva las torres del podio, y mas arriba son casi lo unico que tiene. Aqui las torres van aparte. */
fn az_alrededor() -> AmbientCube { var c = ambient_fetch(AZ.sitio.xy, AZ.sitio.z + .7); let k = AZ.focoColor.w; c.xp *= k; c.xn *= k; c.yp *= k; c.yn *= k; c.zp *= k; c.zn *= k; return c; }
struct AzLuz { l: vec3f, e: vec3f }                                          // hacia la luz; irradiancia / pi de frente
fn az_luz(p: vec3f, q: vec4f, color: vec3f) -> AzLuz { let d = q.xyz - p; let r2 = dot(d, d); return AzLuz(d / sqrt(r2), color * (q.w / r2)); }

/** Reflejo de un pelo (Marschner, en la forma de Karis 2016): el que rebota fuera, el que lo cruza a contraluz, el que entra y sale tenido, y lo que va de pelo en pelo. */
fn az_campana(b: f32, t: f32) -> f32 { return exp(-.5 * t * t / (b * b)) / (2.5066283 * b); }
fn az_pelo(l: vec3f, v: vec3f, t: vec3f, col: vec3f, pasa: f32) -> vec3f {
  let b2 = .30 * .30; let sl = clamp(dot(t, l), -1, 1); let sv = clamp(dot(t, v), -1, 1); let cd = cos(.5 * abs(asin(sv) - asin(sl))); let Lp = l - sl * t; let Vp = v - sv * t;
  let cp = dot(Lp, Vp) * inverseSqrt(dot(Lp, Lp) * dot(Vp, Vp) + 1e-4); let ch = sqrt(sat(.5 + .5 * cp)); var s = vec3f(0);
  let sa = -.0699; let ca = .9976; let d = 2 * sa * (ca * ch * sqrt(1 - sv * sv) + sa * sv); s += az_campana(b2 * 1.41421 * max(ch, .05), sl + sv - d) * .14 * ch * fresnel1(.0465, sqrt(sat(.5 + .5 * dot(v, l))));
  let np = 1.19 / cd + .36 * cd; let a = 1 / np; let h = ch * (1 + a * (.6 - .8 * cp)); let f = fresnel1(.0465, sat(cd * sqrt(sat(1 - h * h))));
  s += az_campana(b2 * .5, sl + sv - .035) * 1.6 * exp(-3.65 * cp - 3.98) * (1 - f) * (1 - f) * pow(col, vec3f(sqrt(max(1 - h * h * a * a, 0)) * .5 / cd)) * pasa;
  let g = fresnel1(.0465, cd * .5); s += az_campana(b2 * 2, sl + sv - .14) * exp(17 * cp - 16.78) * (1 - g) * (1 - g) * g * pow(col, vec3f(.8 / cd));
  let n = normalize(v - t * sv + 1e-5); let nl = sat((dot(n, l) + 1) * .25); s += col * (.95 * .31831 * mix(nl, 1 - abs(sl), .33)) * pow(col / max(lum(col), 1e-4), vec3f(.4 * (1 - pasa))); return max(s, vec3f(0));
}

fn az_color(i: AzOut, frente: bool) -> vec4f {
  let M = azMats[i.mat]; let tipo = u32(M.brillo.w + .5); let P = i.p + AZ.sitio.xyz; let rel = P - V.cam; let v = normalize(-rel); let dpx = dpdx(i.p); let dpy = dpdy(i.p); let dux = dpdx(i.uv); let duy = dpdy(i.uv);
  let tx = textureSample(azColor, azMuestra, i.uv); let nt = textureSample(azRelieve, azMuestra, i.uv).xy * 2 - 1; let orm = textureSample(azOrm, azMuestra, i.uv).rgb; let r = noise4(i.pix.xy, F.frame);
  if (M.laca.w > 0) {                                                        // de lejos, la media de un mechon fino no llega al corte: se le devuelve lo que ocupa
    let q = vec2f(textureDimensions(azColor)); let lod = max(.5 * log2(max(dot(dux * q, dux * q), dot(duy * q, duy * q)) + 1e-9), 0); if (tx.a * (1 + .75 * lod) < .10 + .34 * r.z) { discard; }
  }
  let geo = normalize(i.normal); var n = select(-geo, geo, frente || tipo == 0u || tipo == 2u); let det = dux.x * duy.y - dux.y * duy.x; var T = dpx * duy.y - dpy * dux.y; var B = dpy * dux.x - dpx * duy.x; let s = select(-1.0, 1.0, det >= 0);
  T = T * s; T -= n * dot(n, T); B = B * s; B -= n * dot(n, B); let k = 1 / sqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); let ng = n; if (tipo != 1u && tipo != 5u) { n = normalize(n * sqrt(max(1 - dot(nt, nt), .05)) + T * k * nt.x - B * k * nt.y); }
  var base = M.base.rgb * select(tx.rgb, vec3f(1), tipo == 5u); var rug = M.base.w * orm.g; let metal = M.laca.z * orm.b; let ao = (.10 + .90 * i.ao) * select(orm.r, 1.0, tipo != 3u); let NoV = max(dot(n, v), .03);
  let C = az_alrededor(); let Kf = az_luz(i.p, AZ.foco, AZ.focoColor.rgb); let A1 = az_luz(i.p, AZ.torreA, AZ.torreColor.rgb); let A2 = az_luz(i.p, AZ.torreB, AZ.torreColor.rgb); let sombra = az_visto(i.p, ng, Kf.l, i.pix.xy) * smoothstep(.0, .10, i.ao + .05);
  let tapa = smoothstep(.12, .62, i.ao);                                     // las torres no tienen mapa de sombra: lo hundido no las ve
  if (tipo == 5u && r.w > .86) { discard; }                                  // las pestanas vienen en laminas gruesas
  if (tipo == 1u) {                                                          // pelo
    let col = clamp(base * i.col.rgb * (.85 + .3 * r.y * r.y), vec3f(.004), vec3f(.9)); let t = normalize(B * k + ng * (r.x - .5) * .25); let n2 = normalize(v - t * dot(v, t));
    var c = (az_pelo(Kf.l, v, t, col, .35) * Kf.e * sombra + (az_pelo(A1.l, v, t, col, .45) * A1.e + az_pelo(A2.l, v, t, col, .45) * A2.e) * (.05 + .09 * tapa)) * PI;
    c = c * mix(.35, 1.0, ao) + ambient_eval(C, normalize(n2 + ng)) * col * 1.1 * ao + ambient_eval(C, reflect(-v, n2)) * .022 * ao; return vec4f(c, 1);
  }
  if (tipo == 0u && M.laca.y > .5) { base *= i.col.rgb; }                    // la oreja lleva el color en los puntos
  let F0 = mix(vec3f(select(.04, .028, tipo == 0u)), base, metal); let body = base * (1 - metal); let suave = select(vec3f(0), vec3f(.155, .085, .060), tipo == 0u); let rojo = select(vec3f(1), vec3f(.72, 1.12, 1.22), tipo == 0u);
  var c = vec3f(0); for (var q = 0; q < 3; q++) {
    var L = Kf; var vis = sombra; if (q == 1) { L = A1; vis = tapa; } else if (q == 2) { L = A2; vis = tapa; } let NL = dot(n, L.l); let E = L.e * pow(vec3f(vis), rojo);
    c += E * body * clamp((vec3f(NL) + suave) / (1 + suave), vec3f(0), vec3f(1)); let h = normalize(L.l + v); let NoL = max(NL, 0); if (NoL > 0) {
      let f = fresnel(F0, sat(dot(v, h))); let NoH = sat(dot(n, h)); var g = ggx(NoH, NoL, NoV, max(rug, .06)); if (tipo == 0u) { g = mix(g, ggx(NoH, NoL, NoV, max(rug * .66, .25)), .22) * .62; } c += E * PI * NoL * f * g;
      if (M.laca.x > 0 && tipo != 0u) { let NcL = max(dot(ng, L.l), 0); c += E * PI * NcL * M.laca.x * fresnel1(.04, sat(dot(v, h))) * ggx(sat(dot(ng, h)), NcL, max(dot(ng, v), .03), max(M.laca.y, .08)); }
      if (tipo == 2u) { c += E * PI * NoL * .03 * ggx(NoH, NoL, NoV, .10) * .6; }
    }
    c += E * M.brillo.rgb * pow(1 - NoV, 3.0) * (.25 + .75 * sat(NL + .4));
  }
  // luz de alrededor: con la oclusion, que en lo claro rebota y no llega a negro
  let mo = max(vec3f(ao), ((ao * (2.0404 * body - .3324) - (4.7951 * body - .6417)) * ao + (2.7552 * body + .6903)) * ao); let eb = env_brdf(rug, NoV); let R = reflect(-v, n); let vo = sat(pow(NoV + ao, exp2(-14 * rug - 1)) - 1 + ao);
  c += ambient_eval(C, normalize(n + select(vec3f(0), v * .15, tipo == 0u))) * body * mo; c += ambient_eval(C, R) * (F0 * eb.x + eb.y) * vo; c += ambient_eval(C, n) * M.brillo.rgb * pow(1 - NoV, 3.0) * 2 * ao;
  let lisa = select(M.laca.x, select(0.0, 1.0, tipo == 2u), tipo == 0u || tipo == 2u); if (lisa > 0 && V.kind == 0) { let rn = reflect(-v, ng); let lv = select(M.laca.y * 6, .5, tipo == 2u); var q = cube_at(rel, rn, lv); q = mix(q, ambient_eval(C, rn), .35); c += q * lisa * fresnel1(.04, max(dot(ng, v), 0)) * vo; }
  let dep = u32(AZ.sitio.w + .5); if (dep > 0u) {                             // para las pruebas: 1 color, 2 foco, 3 torres, 4 luz de alrededor, 5 normal, 6 oclusion, 7 sombra del foco
    if (dep == 1u) { return vec4f(body, 1); } if (dep == 2u) { return vec4f(Kf.e * max(dot(n, Kf.l), 0) * sombra, 1); } if (dep == 3u) { return vec4f((A1.e * max(dot(n, A1.l), 0) + A2.e * max(dot(n, A2.l), 0)) * tapa, 1); }
    if (dep == 4u) { return vec4f(ambient_eval(C, n) * mo, 1); } if (dep == 5u) { return vec4f(n * .25 + .25, 1); } if (dep == 6u) { return vec4f(vec3f(i.ao) * .5, 1); } return vec4f(vec3f(sombra) * .5, 1);
  }
  return vec4f(c, 1);
}
@fragment fn azafata_fs(i: AzOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return az_color(i, f); }

// ---------------------------------------------------------------- la bandera: tela.mjs mueve los puntos, aqui solo se pinta. uv.x < 0 = el palo
struct AzTela { @builtin(position) pix: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f }
@vertex fn azafata_tela_vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f) -> AzTela { return AzTela(V.viewProj * vec4f(pos + (AZ.sitio.xyz - V.cam), 1), pos, normal, uv); }
@vertex fn azafata_tela_sombra_vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f) -> @builtin(position) vec4f { return AZ.sombra * vec4f(pos, 1); }
@fragment fn azafata_tela_fs(i: AzTela, @builtin(front_facing) f: bool) -> @location(0) vec4f {
  let P = i.p + AZ.sitio.xyz; let rel = P - V.cam; let v = normalize(-rel); let palo = i.uv.x < 0; let w = max(fwidth(i.uv), vec2f(1e-4)); var n = normalize(i.normal); if (dot(n, v) < 0) { n = -n; } let NoV = max(dot(n, v), .03);
  // cuadros de 10 cm con el borde suave, o verde de salida con una banda de cuadros de 5 cm por el medio
  let q = i.uv * vec2f(8, 6); let d = abs(fract(q) - .5); let ds = (.5 - d) / max(w * vec2f(8, 6), vec2f(1e-4)); let c1 = (i32(floor(q.x)) + i32(floor(q.y))) & 1; let borde = sat(min(ds.x, ds.y) + .5); let cuadros = mix(.36, select(.80, .018, c1 == 0), borde);
  let q5 = i.uv * vec2f(16, 12); let w5 = max(w * vec2f(16, 12), vec2f(1e-4)); let s5 = (.5 - abs(fract(q5) - .5)) / w5; let c5 = (i32(floor(q5.x)) + i32(floor(q5.y))) & 1; let fino = mix(mix(.36, select(.80, .018, c5 == 0), sat(min(s5.x, s5.y) + .5)), .36, smoothstep(.35, 1.0, max(w5.x, w5.y)));
  let banda = sat((.08333 - abs(i.uv.y - .5)) / w.y + .5); let verde = mix(vec3f(.012, .27, .065), vec3f(fino), banda); let hilo = .94 + .06 * sin(i.uv.x * 2200) * sin(i.uv.y * 1700) * sat(1 - max(w.x * 700, w.y * 540)); let dobla = sat((.012 - min(min(i.uv.x, 1 - i.uv.x) * 1.33, min(i.uv.y, 1 - i.uv.y))) / max(w.x, w.y) + .5);
  var base = select(mix(vec3f(cuadros), verde, AZ.tela.x) * hilo * (1 - .18 * dobla), vec3f(.55, .56, .58), palo); let rug = select(.62, .28, palo); let F0 = select(vec3f(.04), vec3f(.5), palo); let tr = select(.42, 0.0, palo);
  let C = az_alrededor(); let Kf = az_luz(i.p, AZ.foco, AZ.focoColor.rgb); let A1 = az_luz(i.p, AZ.torreA, AZ.torreColor.rgb); let A2 = az_luz(i.p, AZ.torreB, AZ.torreColor.rgb); let sombra = az_visto(i.p, n * sign(dot(n, Kf.l) + 1e-4), Kf.l, i.pix.xy); var c = vec3f(0);
  for (var k = 0; k < 3; k++) { var L = Kf; var vis = sombra; if (k == 1) { L = A1; vis = 1; } else if (k == 2) { L = A2; vis = 1; } let NL = dot(n, L.l); let E = L.e * vis; c += E * base * (1 - tr) * max(NL, 0) + E * base * base * tr * 1.6 * max(-NL, 0); if (NL > 0) { let h = normalize(L.l + v); c += E * PI * NL * fresnel(F0, sat(dot(v, h))) * ggx(sat(dot(n, h)), NL, NoV, rug); } }
  let eb = env_brdf(rug, NoV); c += base * (ambient_eval(C, n) * (1 - tr) + ambient_eval(C, -n) * tr) + ambient_eval(C, reflect(-v, n)) * (F0 * eb.x + eb.y); return vec4f(c, 1);
}

// ---------------------------------------------------------------- su sombra en la tarima: el cuerpo en 17 capsulas (dos puntos y un radio). Multiplica lo que ya esta pintado
struct AzSuelo { @builtin(position) pix: vec4f, @location(0) p: vec3f }
@vertex fn azafata_suelo_vs(@builtin(vertex_index) i: u32) -> AzSuelo {
  let q = vec2f(f32(i & 1u), f32(i >> 1u)) * 2 - 1; var p = vec3f(q.x * 1.35 - .3, q.y * 2.1, .004); if (AZ.torreColor.w > 0) { p.z += dot(vec2f(AZ.formas[0].w, AZ.formas[1].w), p.xy); } var o: AzSuelo; o.p = p; o.pix = V.viewProj * vec4f(p + (AZ.sitio.xyz - V.cam), 1); return o;
}
/** Sombra suave de una capsula hacia una luz (Inigo Quilez). */
fn az_capsula(o: vec3f, d: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let ba = b - a; let oa = o - a; let od = dot(oa, d); let db = dot(d, ba); let bb = dot(ba, ba); let ob = dot(oa, ba); let k = max(bb - db * db, 1e-6); let t = max((db * ob - od * bb) / k, .001); let h = clamp((ob - od * db) / k, 0, 1);
  return smoothstep(0, 1, 13 * (length(a + ba * h - o - d * t) - r) / t + .5);
}
@fragment fn azafata_suelo_fs(i: AzSuelo) -> @location(0) vec4f {
  let p = i.p; let a1 = normalize(AZ.torreA.xyz - p); let a2 = normalize(AZ.torreB.xyz - p); let kf = normalize(AZ.foco.xyz - p); var ao = 1.0; var s1 = 1.0; var s2 = 1.0;
  for (var k = 0; k < 17 - i32(AZ.torreColor.w); k++) {
    let A = AZ.cuerpo[k * 2]; let b = AZ.cuerpo[k * 2 + 1].xyz; let r = A.w; let ba = b - A.xyz; let h = clamp(dot(p - A.xyz, ba) / dot(ba, ba), 0, 1); let d = A.xyz + ba * h - p; let l = max(length(d), r); ao *= 1 - min(max(d.z, 0) * r * r / (l * l * l), .95);
    s1 *= az_capsula(p, a1, A.xyz, b, r); s2 *= az_capsula(p, a2, A.xyz, b, r);
  }
  let foco = az_visto(p, vec3f(0, 0, 1), kf, i.pix.xy); let borde = smoothstep(0, .12, min(1.35 - abs(p.x + .3), 2.1 - abs(p.y))); let c = ao * (1 - .34 * (1 - foco)) * (1 - .30 * (1 - s1)) * (1 - .30 * (1 - s2)); return vec4f(vec3f(mix(1, c, borde)), 1);
}
