// La gente del barrio, segunda parte: pintarla a pleno sol (vecinos.ts). vecinos_mueve.wgsl deja los huesos puestos; aqui se dobla la malla, se tine la ropa y se le da la luz del dia. Sale de la gente de la ciudad.
// gentes, una fila por persona o por cosa del suelo: 0 x, y, z, rumbo · 1 talla, modelo, dos azares · 2 dos movimientos y por donde va cada uno · 3 lo que pesa el segundo (cuerpo entero; cabeza y brazo derecho), lo encorvado que va, cuanto mira
//         4 lo que lleva en la mano (2 = movil), lo que se ve (1 = entero, 0 = nada), de pie 0, andando 1, sentado 2, tumbado 3, perro 4 · 5-7 color de arriba · 8-10 color de abajo · 11 color del pelo y uno partido por la luz del suyo (0 = el suyo) · 12 y 13 colores de la gorra o de la cosa
//         14 cuesta del suelo, metros por metro (x, y) · 15 hacia donde mira (x, y, altura)
// Las CABEN primeras son personas; detras van las cosas del suelo (toallas, sillas, neveras), que no se mueven
@group(2) @binding(0) var<storage, read> gentes: array<array<vec4f, 16>>;
@group(2) @binding(1) var<storage, read> huesos: array<vec4f>;
@group(2) @binding(2) var<storage, read> lista: array<u32>;
@group(2) @binding(3) var veMuestra: sampler;
@group(2) @binding(4) var veColor: texture_2d_array<f32>;
@group(2) @binding(5) var veRelieve: texture_2d_array<f32>;

struct VeIn { @location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) uv: vec2f, @location(3) hue: vec4u, @location(4) pes: vec4f, @location(5) extra: vec4u }
struct VeOut { @builtin(position) @invariant pix: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) ao: f32, @location(4) @interpolate(flat) que: vec3u, /** metros por debajo del borde del pantalon corto */ @location(5) corto: f32 }
struct VePunto { p: vec3f, n: vec3f }
/** Un punto de la malla ya en su sitio, en metros desde los pies. */
fn ve_punto(id: u32, pos: vec3f, nrm: vec3f, hue: vec4u, pes: vec4f) -> VePunto {
  let G0 = gentes[id][0]; var o: VePunto; if (id >= CABEN) { let s = sin(G0.w); let c = cos(G0.w); let k = gentes[id][1].x; o.p = vec3f(pos.x * c + pos.y * s, pos.y * c - pos.x * s, pos.z) * k; o.n = vec3f(nrm.x * c + nrm.y * s, nrm.y * c - nrm.x * s, nrm.z); }
  else { let q = vec4f(pos, 1); let n = vec4f(nrm, 0); let b = id * 148; for (var i = 0; i < 4; i++) { let w = pes[i]; if (w > 0) { let h = b + hue[i] * 3; let A = huesos[h]; let B = huesos[h + 1]; let C = huesos[h + 2]; o.p += w * vec3f(dot(A, q), dot(B, q), dot(C, q)); o.n += w * vec3f(dot(A, n), dot(B, n), dot(C, n)); } } }
  if (id >= CABEN || gentes[id][4].z > 1) { o.p.z += dot(gentes[id][14].xy, o.p.xy); } return o;
}
/** Quien esta en la playa va en pantalon corto y descalzo: de ahi para abajo la pierna se afina y es piel. Metros por debajo del borde; negativo = por encima, o no le toca. */
fn ve_corto(id: u32, z: f32, zona: u32, clase: u32) -> f32 { if (id >= CABEN || clase != 0 || zona < 1 || zona > 2) { return -9; } let h = gentes[id][4].w; if (h > 5) { return select(h - 10 - z, -9.0, zona == 2); } return select(-9.0, h - z, h > 0); }      // con diez de mas, lleva sus zapatos
@vertex fn vecino_vs(v: VeIn, @builtin(instance_index) k: u32) -> VeOut {
  let id = lista[k]; let nr = oct_decode(v.nrm); let e = ve_corto(id, v.pos.z, v.extra.y, v.extra.z); let q = ve_punto(id, v.pos - nr * select(0.0, mix(.007, .024, sat(e * 2.4)), e > 0 && v.extra.y == 1), nr, v.hue, v.pes); var o: VeOut; o.corto = e; o.p = q.p; o.normal = q.n; o.ao = f32(v.extra.x) / 255; o.uv = v.uv; o.que = vec3u(id, v.extra.y, v.extra.z); o.pix = V.viewProj * vec4f(q.p + (gentes[id][0].xyz - V.cam), 1); return o;
}
@vertex fn vecino_sombra_vs(v: VeIn, @builtin(instance_index) k: u32) -> @builtin(position) vec4f { let id = lista[k]; let q = ve_punto(id, v.pos, vec3f(0, 0, 1), v.hue, v.pes); return V.viewProj * vec4f(q.p + (gentes[id][0].xyz - V.cam), 1); }

/** Lo oscuro de debajo: una mancha bajo cada zapato y otra, muy suave, bajo el cuerpo. La sombra del sol va aparte. */
struct VeMancha { @builtin(position) pix: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: f32 }
@vertex fn vecino_mancha_vs(@builtin(vertex_index) n: u32, @builtin(instance_index) k: u32) -> VeMancha {
  let id = lista[k]; let cual = n / 6; let e = array<vec2f, 6>(vec2f(-1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, -1), vec2f(1), vec2f(-1, 1)); let q = e[n % 6]; let b = huesos[id * 148 + 144 + cual]; let S = gentes[id][0]; let tipo = gentes[id][4].z; let g = select(b.w, S.w, cual == 2); let c = cos(g); let s = sin(g);
  var talla = select(vec2f(.105, .185), vec2f(.40, .36), cual == 2); var fuerza = select(.70 * sat(1 - b.z * 7), .30, cual == 2); var de = b.xy;
  if (tipo > 1) { talla = select(vec2f(.10, .17), select(vec2f(.36, .42), vec2f(.40, 1.05), tipo == 3), cual == 2); fuerza = select(.45 * sat(1 - (b.z - .06) * 9), select(.55, .50, tipo == 3) * sat(1.5 - b.z * 2.6), cual == 2); }
  if (tipo == 4) { talla = select(vec2f(.085, .10), vec2f(.17, .40), cual == 2) * (.6 + b.z * .8 * f32(cual == 2) + .25 * f32(cual < 2)); fuerza = select(.55, .42, cual == 2); }
  let m = q * talla; var o: VeMancha; o.uv = q; o.k = fuerza * gentes[id][4].y; let p = vec3f(de.x + m.x * c + m.y * s, de.y + m.y * c - m.x * s, 0); o.pix = V.viewProj * vec4f(p + vec3f(0, 0, dot(gentes[id][14].xy, p.xy) + .012) + S.xyz - V.cam, 1); return o;
}
@fragment fn vecino_mancha_fs(i: VeMancha) -> @location(0) vec4f { let r = dot(i.uv, i.uv); let a = sat(1 - r); return vec4f(0, 0, 0, i.k * a * a * (3 - 2 * a)); }

/** La correa: del puno del amo (la fila de antes) al collar del perro. Una cinta que mira a la camara, con la comba que le sobra. */
const CORREA = 16u;
struct VeCorrea { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) @interpolate(flat) que: vec2f }
fn ve_punta(id: u32) -> vec3f { let o = id * 148 + 141; return gentes[id][0].xyz - V.cam + vec3f(huesos[o].w, huesos[o + 1].w, huesos[o + 2].w); }
@vertex fn vecino_correa_vs(@builtin(vertex_index) n: u32, @builtin(instance_index) k: u32) -> VeCorrea {
  let id = lista[k]; let A = ve_punta(id - 1); let B = ve_punta(id); let e = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1)); let q = e[n % 6]; let t = f32(n / 6 + q.x) / f32(CORREA); let d = distance(A, B); let comba = clamp((1.32 - d) * .70, .03, .45); let suelo = min(gentes[id][0].z, gentes[id - 1][0].z) - V.cam.z + .02;
  var p = mix(A, B, t); p.z = max(p.z - 4 * t * (1 - t) * comba, suelo); var va = B - A; va.z -= 4 * (1 - 2 * t) * comba; let lado = normalize(cross(va, p)); p += lado * (f32(q.y) - .5) * max(.013, length(p) * .0011); var o: VeCorrea; o.rel = p; o.que = vec2f(min(gentes[id][4].y, gentes[id - 1][4].y), gentes[id][1].z); o.pix = V.viewProj * vec4f(p, 1); return o;
}
@fragment fn vecino_correa_fs(i: VeCorrea) -> @location(0) vec4f {
  let c = select(select(vec3f(.30, .03, .03), vec3f(.03, .07, .22), i.que.y > .4), vec3f(.03), i.que.y > .75); let P = i.rel + V.cam; let L = ambient_fetch(P.xy, P.z); let sun = sun_visible_vertex(i.rel);
  return vec4f(c * (ambient_eval(L, vec3f(0, 0, 1)) + F.sunColor * F.sun * sun * .22), i.que.x);
}

fn ve_tinte(a: vec4f, b: vec4f, c: vec4f, k: vec3f) -> vec3f { return max(vec3f(dot(a.rgb, k), dot(b.rgb, k), dot(c.rgb, k)), vec3f(0)); }
/** Rayas de n colores con el borde liso: x en rayas, w = lo que abarca un punto. */
fn ve_raya(x: f32, w: f32) -> f32 { let f = abs(fract(x * .5) - .5) * 2; return smoothstep(.5 - w, .5 + w, f); }

/** ¿Hueco entre mechones? */
fn ve_hueco(i: VeOut, a: f32, dux: vec2f, duy: vec2f) -> bool { let q = vec2f(1024, 1536); let lod = max(.5 * log2(max(dot(dux * q, dux * q), dot(duy * q, duy * q)) + 1e-9), 0); return i.que.z == 2 && a * (1 + .7 * lod) < .12 + .36 * noise4(i.pix.xy, F.frame).z; }
fn ve_color(i: VeOut, frente: bool, corta: bool, simple: bool) -> vec4f {
  let id = i.que.x; let zona = i.que.y; let clase = i.que.z; let S = gentes[id][0]; let G1 = gentes[id][1]; let G4 = gentes[id][4]; let rel = i.p + S.xyz - V.cam; let P = rel + V.cam; let v = normalize(-rel); let capa = select(i32(G1.y + .5), i32(textureNumLayers(veColor)) - 2 + i32(zona), clase == 15);      // las piernas al aire tienen su propia lamina, una por sexo
  let dux = dpdx(i.uv); let duy = dpdy(i.uv); let grano = abs(dux) + abs(duy); let dpx = dpdx(i.p); let dpy = dpdy(i.p); let tx = textureSample(veColor, veMuestra, i.uv, capa);
  if (corta && ve_hueco(i, tx.a, dux, duy)) { discard; }
  var n = normalize(i.normal + vec3f(0, 0, 1e-5)); if (!frente) { n = -n; } let ng = n; let z = i.p.z; var s = surface_default(); s.geo = ng; var ao = i.ao; var piel = 0.0; var pelusa = 0.0; var luz = vec3f(0);
  if (clase < 3 || clase == 15) {
    if (!simple) {                                                           // relieve de la tela y de la cara
      let nt = textureSampleGrad(veRelieve, veMuestra, i.uv, capa, dux, duy).xy * 2 - 1; let det = dux.x * duy.y - dux.y * duy.x; var Tg = dpx * duy.y - dpy * dux.y; var B = dpy * dux.x - dpx * duy.x; let sg = select(-1.0, 1.0, det >= 0); Tg = Tg * sg; Tg -= n * dot(n, Tg); B = B * sg; B -= n * dot(n, B); let k = 1 / sqrt(max(max(dot(Tg, Tg), dot(B, B)), 1e-20));
      if (clase != 2) { n = normalize(n * sqrt(max(1 - dot(nt, nt), .05)) + Tg * k * nt.x - B * k * nt.y); }
    }
    let m = select(sat((tx.a - .25) * 1.3333), 1.0, clase == 2); var col = tx.rgb; let C = gentes[id][11];
    if (zona == 0) { col = mix(col, ve_tinte(gentes[id][5], gentes[id][6], gentes[id][7], tx.rgb), m); } else if (zona == 1) { col = mix(col, ve_tinte(gentes[id][8], gentes[id][9], gentes[id][10], tx.rgb), m); } else if (zona > 3 && C.w > 0) { let r = lum(tx.rgb) * C.w; let cana = smoothstep(.18, .42, lum(C.rgb)); col = mix(col, C.rgb * mix(.12 + 1.06 * r / (1 + .16 * r), .40 + .92 * r / (1 + r), cana), m); }      // el pelo blanco no tiene mechones negros
    piel = select(0.0, 1 - m, clase == 1); if (zona == 3) { piel = 1; } if ((zona == 0 || zona == 1) && m < .5) { piel = 0; } var pelo = f32(zona > 3) * (1 - piel); if (zona == 11) { col = col * 1.5 + vec3f(.085, .017, .016); }
    if (clase == 15) { col = tx.rgb * 2 * vec3f(gentes[id][14].zw, gentes[id][15].w); piel = 1; pelo = 0; } else if (i.corto > 0) { col = vec3f(gentes[id][14].zw, gentes[id][15].w) * mix(.90, .80, f32(zona == 2)); piel = 1; pelo = 0; n = normalize(mix(ng, n, .2)); ao = max(ao, .78); } else if (i.corto > -.018) { col *= .72; }
    s.albedo = min(col, vec3f(.78)); s.rough = mix(.88, .52, piel); s.rough = mix(s.rough, .62, pelo); s.f0 = mix(mix(.035, .028, piel), .030, pelo); pelusa = 1 - max(piel, pelo); if (zona == 2) { s.rough = .55; pelusa = 0; }
    if (zona == 10) { s.rough = .12; s.coat = 1; s.coatRough = .05; s.coatNormal = ng; piel = 0; } else if (zona == 11) { s.rough = .30; piel = .5; }
  } else {
    let C1 = gentes[id][12].rgb; let C2 = gentes[id][13].rgb; let dibujo = u32(gentes[id][13].w + .5); let w = max(grano, vec2f(1e-4)); s.rough = .8; ao = 1;
    switch clase {
      case 3u: { let costura = smoothstep(.0, .012 + w.x * 6, abs(fract(i.uv.x * 6 + .5) - .5)); s.albedo = select(C2, C1 * (.86 + .14 * costura), i.ao > .5); if (!frente) { s.albedo *= .5; } pelusa = 1; s.rough = .85; }                            // gorra: seis gajos, y la visera del segundo color
      case 4u: { let copa = i.ao > .5; let t = vec2f(i.uv.x * 150, i.uv.y * select(9.0, 26.0, copa)); let ve = sat(1.3 - max(w.x * 150, w.y * 20)); let trama = .5 + .5 * sin(t.x * 6.283 + floor(t.y) * 3.1416) * ve; let pajas = array<vec3f, 5>(vec3f(.66, .50, .27), vec3f(.70, .66, .56), vec3f(.34, .20, .10), vec3f(.17, .19, .24), vec3f(.52, .45, .35)); let paja = pajas[u32(G1.z * 4.99)]; s.albedo = paja * mix(vec3f(.60, .54, .43), vec3f(1), .35 + .5 * trama) * (.94 + .12 * G1.w); s.trans = .10; if (copa && i.uv.y < .20) { s.albedo = C1; s.trans = 0; } }      // sombrero de paja, con su cinta
      case 5u: { s.albedo = vec3f(.016); s.rough = .42; }
      case 6u: { s.albedo = vec3f(.02); s.rough = .10; s.coat = 1; s.coatRough = .04; s.coatNormal = n; luz = vec3f(.10, .13, .16); }
      case 7u: { let q = i.uv; let borde = smoothstep(.055 + w.y, .055, min(q.y, 1 - q.y)); var a = 0.0; if (dibujo == 0) { a = ve_raya(q.y * 13, w.y * 13); } else if (dibujo == 1) { a = ve_raya(q.x * 5, w.x * 5); } else { a = smoothstep(.0, w.y * 2 + .004, abs(q.y - .5) - .28); } s.albedo = mix(mix(C1, C2, a), C2, borde) * (.92 + .10 * hash1(u32(q.x * 190) * 71 + u32(q.y * 380) * 13) * sat(1.3 - w.x * 190)); s.rough = .95; pelusa = 1; }        // rizo de toalla
      case 8u: { let a = ve_raya(i.uv.x * 5, w.x * 5); s.albedo = mix(C1, C2, a); s.trans = .22; s.rough = .75; }
      case 9u: { s.albedo = vec3f(.56, .57, .58); s.metal = .3; s.rough = .35; }
      case 10u: { s.albedo = C1; s.rough = .5; s.coat = .35; s.coatRough = .22; s.coatNormal = n; if (dibujo == 1) { s.rough = .95; s.coat = 0; s.f0 = .02; } }      // plastico; con dibujo 1, tela
      case 11u: { s.albedo = vec3f(.60, .60, .58); s.rough = .5; }
      case 12u: { let k = u32(floor(i.uv.x * 6)) % 6; let c = array<vec3f, 6>(vec3f(.62, .03, .03), vec3f(.66), vec3f(.03, .12, .52), vec3f(.66), vec3f(.68, .48, .03), vec3f(.66)); s.albedo = c[k]; if (abs(i.uv.y - .5) > .455) { s.albedo = vec3f(.66); } s.rough = .4; s.coat = .8; s.coatRough = .12; s.coatNormal = n; }
      case 13u: { let t = vec2f(i.uv.x * 46, i.uv.y * 17); let ve = sat(1.3 - max(w.x * 46, w.y * 17)); let trama = .5 + .5 * sin(t.x * 6.283) * sin(t.y * 6.283 + floor(t.x) * 3.1416) * ve; s.albedo = mix(vec3f(.36, .25, .12), vec3f(.60, .46, .26), trama); if (i.uv.y > .60 && i.uv.y < .84) { s.albedo = C1; } }
      default: { s.albedo = tx.rgb * 1.08; s.rough = .78; s.f0 = .028; pelusa = .8; ao = i.ao; }                                    // el perro
    }
  }
  // de cerca, abajo da menos el cielo: el suelo y el propio cuerpo tapan
  if (id < CABEN) { ao *= mix(.62, 1.0, smoothstep(.0, 1.1, z)); }
  let L = ambient_fetch(P.xy, P.z); s.normal = n; s.ao = ao; let NoV = clamp(dot(n, v), .03, 1.0); let r = reflect(-v, n); if (piel > 0) { s.trans = .05 * piel; }
  // la malla que hace la sombra es mas basta que la que se ve: se mira un poco por fuera
  var sun = 0.0; if (simple) { sun = sun_visible_vertex(rel + ng * .05); } else { sun = sun_visible(rel + ng * mix(.012, .045, smoothstep(6.0, 26.0, length(rel))), ng, i.pix.xy); }
  var c = shade(s, rel, L, sun, ambient_eval(L, r) * ao); let rayo = F.sunColor * F.sun * sun;
  // la piel deja pasar un poco de luz junto a la sombra, y la tela tiene pelusa a contraluz
  let NoL = dot(ng, F.sunDir); c += rayo * s.albedo * vec3f(.55, .16, .07) * piel * .16 * smoothstep(-.35, .05, NoL) * smoothstep(.45, .05, NoL);
  c += (ambient_eval(L, normalize(r - v * .4)) * .30 + rayo * .05 * sat(NoL + .4)) * (.03 + .40 * s.albedo) * pelusa * pow(1 - NoV, 3.2) * ao;
  if (clase < 3 && zona > 3 && zona < 10) { c += rayo * s.albedo * (1 - piel) * .10 * pow(sat(dot(-v, F.sunDir) * .5 + .5), 4.0); }
  return vec4f(clamp(c + luz, vec3f(0), vec3f(900)), 1);
}
@fragment fn vecino_fs(i: VeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ve_color(i, f, false, false); }
@fragment fn vecino_corta_fs(i: VeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ve_color(i, f, true, false); }
@fragment fn vecino_lejos(i: VeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ve_color(i, f, false, true); }
@fragment fn vecino_corta_lejos(i: VeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ve_color(i, f, true, true); }
// Quien aparece o se desvanece, en dos vueltas: primero lo hondo que esta, y luego su color como un velo parejo. Asi no se le ve por dentro ni sale a trozos.
@fragment fn vecino_fondo_fs(i: VeOut) -> @location(0) vec4f { let a = textureSample(veColor, veMuestra, i.uv, i32(gentes[i.que.x][1].y + .5)).a; let dux = dpdx(i.uv); let duy = dpdy(i.uv); if (ve_hueco(i, a, dux, duy)) { discard; } return vec4f(0); }
@fragment fn vecino_velo_fs(i: VeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return vec4f(ve_color(i, f, true, false).rgb, gentes[i.que.x][4].y); }
@fragment fn vecino_velo_lejos(i: VeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return vec4f(ve_color(i, f, true, true).rgb, gentes[i.que.x][4].y); }
