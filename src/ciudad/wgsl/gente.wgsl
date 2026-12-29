// El publico, segunda parte: pintarlo (gente.ts). gente_mueve.wgsl deja los huesos puestos; aqui se dobla la malla, se tine la ropa y se le da la luz de la calle.
// gentes: 1 talla, modelo, dos azares · 2 movimiento tranquilo, animado, sus fases · 3 cosa en la mano (1 paraguas, 2 movil, 3 banderin, 4 movil haciendo una foto), metros de mas, dibujo, apretura
//         4 lo que le tapan los vecinos por +X -X +Y -Y · 5 eje de la cosa en la mano · 6 sexo, papel, reloj, animo · 7-9 color de arriba · 10-12 color de abajo · 13 color del pelo y uno partido por la luz del suyo (0 = el suyo) · 14 color del paraguas y lo que deja ver · 15 que hace (0 publico, 1 parado, 2 sentado, 3 andando). El sitio y el rumbo estan en la fila 147 de sus huesos
@group(2) @binding(0) var<storage, read> gentes: array<array<vec4f, 16>>;
@group(2) @binding(1) var<storage, read> huesos: array<vec4f>;
@group(2) @binding(2) var<storage, read> lista: array<u32>;
@group(2) @binding(3) var geMuestra: sampler;
@group(2) @binding(4) var geColor: texture_2d_array<f32>;
@group(2) @binding(5) var geRelieve: texture_2d_array<f32>;

struct GeIn { @location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) uv: vec2f, @location(3) hue: vec4u, @location(4) pes: vec4f, @location(5) extra: vec4u }
struct GeOut { @builtin(position) pix: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) ao: f32, @location(4) @interpolate(flat) que: vec3u }
@vertex fn gente_vs(v: GeIn, @builtin(instance_index) k: u32) -> GeOut {
  let id = lista[k]; var o: GeOut; var q = vec4f(v.pos, 1); var n = vec4f(oct_decode(v.nrm), 0); let clase = v.extra.z; let e = f32(v.extra.x) / 255; o.ao = e;
  if (clase > 2) {
    o.ao = 1; if (gentes[id][3].x < 2) { q.z += e * gentes[id][3].y; }        // paraguas mas alto
    if (clase == 7) {                                                        // la tela del banderin: ondas que crecen al alejarse del palo
      let f = huesos[id * 148 + 146].w * 8.5 + gentes[id][1].z * 40; let a = e * 9 - f; let b = e * 5.3 + v.uv.y * 2.1 - f * .63; q.y += e * (.045 * sin(a) + .030 * sin(b)); q.z -= .05 * e * e; q.x -= .03 * e * e; let dx = (.045 * (sin(a) + e * 9 * cos(a)) + .030 * (sin(b) + e * 5.3 * cos(b))) / .34; n = vec4f(normalize(vec3f(-dx, 1, -.03 * e * 2.1 * cos(b) / .255)), 0);
    }
  }
  let b = id * 148; var p = vec3f(0); var m = vec3f(0); for (var i = 0; i < 4; i++) { let w = v.pes[i]; if (w > 0) { let h = b + v.hue[i] * 3; let A = huesos[h]; let B = huesos[h + 1]; let C = huesos[h + 2]; p += w * vec3f(dot(A, q), dot(B, q), dot(C, q)); m += w * vec3f(dot(A, n), dot(B, n), dot(C, n)); } }
  o.p = p; o.normal = m; o.uv = v.uv; o.que = vec3u(id, v.extra.y, clase); o.pix = V.viewProj * vec4f(p + (huesos[id * 148 + 147].xyz - V.cam), 1); return o;
}

/** La sombra de contacto: una mancha bajo cada zapato y otra, muy suave, bajo el cuerpo. */
struct GeMancha { @builtin(position) pix: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: f32 }
@vertex fn gente_mancha_vs(@builtin(vertex_index) n: u32, @builtin(instance_index) k: u32) -> GeMancha {
  let id = lista[k]; let cual = n / 6; let e = array<vec2f, 6>(vec2f(-1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, -1), vec2f(1), vec2f(-1, 1)); let q = e[n % 6]; let b = huesos[id * 148 + 144 + cual]; let g = select(b.w, huesos[id * 148 + 147].w, cual == 2); let c = cos(g); let s = sin(g); let m = q * select(vec2f(.125, .215), vec2f(.46, .40), cual == 2); var o: GeMancha;
  o.uv = q; o.k = select(.80 * sat(1 - b.z * 7), .34, cual == 2); let p = huesos[id * 148 + 147].xyz + vec3f(b.x + m.x * c + m.y * s, b.y + m.y * c - m.x * s, .004); o.pix = V.viewProj * vec4f(p - V.cam, 1); return o;
}
@fragment fn gente_mancha_fs(i: GeMancha) -> @location(0) vec4f { let r = dot(i.uv, i.uv); let a = sat(1 - r); return vec4f(0, 0, 0, i.k * a * a * (3 - 2 * a)); }

/** Farolas en lo mojado: una fila junto al bordillo, cada 26 m, a 8,6 m del suelo. */
fn ge_farolas(p: vec3f, r: vec3f, rumbo: f32, ancho: f32) -> vec3f {
  let c = cos(rumbo); let s = sin(rumbo); let y = (8.6 - p.z) / max(r.z, .05); let a = p.xy + r.xy * y; let e = vec2f((r.x * s + r.y * c) * y - 3.0, (fract((a.x * c - a.y * s) / 26 + .31) - .5) * 26); return vec3f(1, .76, .47) * (1.45 / ancho * exp(-dot(e, e) / ancho) * smoothstep(.05, .12, r.z));
}
fn ge_tinte(a: vec4f, b: vec4f, c: vec4f, k: vec3f) -> vec3f { return max(vec3f(dot(a.rgb, k), dot(b.rgb, k), dot(c.rgb, k)), vec3f(0)); }

fn ge_color(i: GeOut, frente: bool, corta: bool, lejos: bool, clara: bool) -> vec4f {
  let id = i.que.x; let zona = i.que.y; let clase = i.que.z; let sitio = huesos[id * 148 + 147]; let G1 = gentes[id][1]; let G3 = gentes[id][3]; let P = i.p + sitio.xyz; let rel = P - V.cam; let v = normalize(-rel); let capa = i32(G1.y + .5);
  let dux = dpdx(i.uv); let duy = dpdy(i.uv); let grano = abs(dux) + abs(duy); let dpx = dpdx(i.p); let dpy = dpdy(i.p); let tx = textureSample(geColor, geMuestra, i.uv, capa); let az = noise4(i.pix.xy, F.frame);
  if (corta) {
    if (clase == 2) { let q = vec2f(1024, 1536); let lod = max(.5 * log2(max(dot(dux * q, dux * q), dot(duy * q, duy * q)) + 1e-9), 0); if (tx.a * (1 + .7 * lod) < .12 + .36 * az.z) { discard; } }
    if (clase == 3 && gentes[id][14].w > .01 && !clara && az.w < gentes[id][14].w) { discard; }
  }
  var n = normalize(i.normal + vec3f(0, 0, 1e-5)); if (!frente) { n = -n; } let ng = n; let z = i.p.z; var s = surface_default(); s.geo = ng; var brillo = vec3f(0); var ao = i.ao; var piel = 0.0; var pelusa = 0.0;
  // luz del sitio, menos lo que tapan los de al lado: por abajo casi todo, por encima de los hombros nada
  var L = ambient_fetch(P.xy, P.z); let T = gentes[id][4] * smoothstep(1.72, 1.05, z); L.xp *= 1 - T.x; L.xn *= 1 - T.y; L.yp *= 1 - T.z; L.yn *= 1 - T.w; L.zn *= 1 - .6 * G3.w; ao *= mix(1.0, mix(.55, 1.0, smoothstep(.0, 1.3, z)), G3.w);
  let seco = G3.x == 1; var moja = 0.0;
  if (clase < 3) {
    if (!lejos) {                                                            // relieve de la tela y de la cara
      let nt = textureSampleGrad(geRelieve, geMuestra, i.uv, capa, dux, duy).xy * 2 - 1; let det = dux.x * duy.y - dux.y * duy.x; var Tg = dpx * duy.y - dpy * dux.y; var B = dpy * dux.x - dpx * duy.x; let sg = select(-1.0, 1.0, det >= 0); Tg = Tg * sg; Tg -= n * dot(n, Tg); B = B * sg; B -= n * dot(n, B); let k = 1 / sqrt(max(max(dot(Tg, Tg), dot(B, B)), 1e-20));
      if (clase < 2) { n = normalize(n * sqrt(max(1 - dot(nt, nt), .05)) + Tg * k * nt.x - B * k * nt.y); }
    }
    let m = select(sat((tx.a - .25) * 1.3333), 1.0, clase == 2); var col = tx.rgb;
    if (zona == 0) { col = mix(col, ge_tinte(gentes[id][7], gentes[id][8], gentes[id][9], tx.rgb), m); } else if (zona == 1) { col = mix(col, ge_tinte(gentes[id][10], gentes[id][11], gentes[id][12], tx.rgb), m); } else if (zona > 3 && gentes[id][13].w > 0) { let r = lum(tx.rgb) * gentes[id][13].w; col = mix(col, gentes[id][13].rgb * (.12 + 1.06 * r / (1 + .16 * r)), m); }
    piel = select(0.0, 1 - m, clase == 1); if (zona == 3) { piel = 1; } if ((zona == 0 || zona == 1) && m < .5) { piel = 0; } let pelo = f32(zona > 3) * (1 - piel); if (zona == 11) { col = col * 1.5 + vec3f(.085, .017, .016); }      // la lamina trae el interior de la boca casi negro
    s.albedo = min(col, vec3f(.82)); s.rough = mix(.88, .56, piel); s.rough = mix(s.rough, .74, pelo); s.f0 = mix(mix(.035, .030, piel), .022, pelo); pelusa = 1 - max(piel, pelo); if (zona == 2) { s.rough = .5; pelusa = 0; }
    // mojado por donde cae la lluvia: hombros, pelo y brazos en alto
    if (!seco) { moja = smoothstep(.15, .85, ng.z) * smoothstep(.9, 1.35, z) * (.55 + .45 * G1.z) * (1 - .6 * piel); s.albedo *= 1 - .42 * moja * (1 - piel); s.rough = mix(s.rough, .38, moja * .8); s.coat = moja * mix(.5, .05, pelo); s.coatRough = .30; s.coatNormal = n; }
    if (zona == 10) { s.rough = .12; s.coat = 1; s.coatRough = .05; s.coatNormal = ng; piel = 0; } else if (zona == 11) { s.rough = .30; s.coat = 0; piel = .5; }      // ojos y boca, humedos
  } else if (clase == 3) {
    s.albedo = gentes[id][14].rgb; let k = u32(G3.z + .5); let panel = u32(i.uv.x * 8); if (k == 1 && (panel & 1) == 1) { s.albedo = vec3f(.62); } if (k == 2) { let c = array<vec3f, 8>(vec3f(.55, .03, .03), vec3f(.62, .20, .02), vec3f(.66, .50, .04), vec3f(.06, .30, .06), vec3f(.02, .22, .36), vec3f(.02, .05, .32), vec3f(.18, .03, .26), vec3f(.50, .04, .18)); s.albedo = c[panel]; }
    s.trans = .30; s.rough = .55; s.coat = 1; s.coatRough = .13; let gota = vec2f(hash1(u32(i.uv.x * 420) * 731 + u32(i.uv.y * 60)), hash1(u32(i.uv.x * 420) * 97 + u32(i.uv.y * 60) * 13)) - .5; let fino = sat(1.4 - length(grano * vec2f(420, 60)) * 1.6); s.coatNormal = normalize(n + (vec3f(gota, 0) - n * dot(vec3f(gota, 0), n)) * .30 * fino); if (!frente) { s.coat = .25; s.coatRough = .4; ao *= .8; } moja = 1;
    let costura = smoothstep(.02, .0, abs(fract(i.uv.x * 8 + .5) - .5)); s.albedo *= 1 - .25 * costura;
  } else if (clase == 4) { s.albedo = vec3f(.42, .43, .45); s.metal = 1; s.rough = .32; } else if (clase == 5) { s.albedo = vec3f(.016); s.rough = .34; } else if (clase == 6) {
    let q = i.uv; let f = floor(huesos[id * 148 + 146].w * .5 + G1.z * 9); let fila = floor(q.y * 9); let r = hash1(u32(fila) * 31 + u32(f) * 7 + id); let c = mix(vec3f(.55, .70, 1), vec3f(1, .93, .85), step(.6, r)); s.albedo = vec3f(.01); s.rough = .15; brillo = c * (.35 + .95 * step(.16, fract(q.y * 9)) * step(q.x, .25 + .7 * r) + .5 * step(.86, q.y)) * 1.15;
  } else if (clase == 7) { let w = max(grano, vec2f(1e-4)); let q = i.uv * vec2f(6, 4); let d = (.5 - abs(fract(q) - .5)) / max(w * vec2f(6, 4), vec2f(1e-4)); let c = (i32(floor(q.x)) + i32(floor(q.y))) & 1; s.albedo = vec3f(mix(.34, select(.72, .012, c == 0), sat(min(d.x, d.y) + .5))); s.trans = .35; s.rough = .7; }
  else { s.albedo = vec3f(.6); let e = fract(huesos[id * 148 + 146].w * (.31 + .22 * G1.z) + G1.w * 7); brillo = vec3f(1, 1.02, 1.1) * 260 * step(e, .022) * step(length(F.carPos.xy - sitio.xy), 34.0); }
  s.normal = n; s.ao = ao; let NoV = clamp(dot(n, v), .03, 1.0); let r = reflect(-v, n); var espejo = ambient_eval(L, r); if (s.coat > 0) { espejo += ge_farolas(P, reflect(-v, s.coatNormal), sitio.w, .22 + sq(s.coatRough * 5)) * smoothstep(1.2, 1.8, z); }
  if (piel > 0) { s.trans = .06 * piel; }
  var c = shade(s, rel, L, 0, espejo * ao);
  // pelusa de la tela a contraluz: lo que entra por detras, del escaparate, se queda en el borde
  c += ambient_eval(L, normalize(r - v * .4)) * (.05 + .55 * s.albedo) * pelusa * (1 - moja * .7) * pow(1 - NoV, 3.2) * ao;
  c += ambient_eval(L, -n) * s.albedo * vec3f(.09, .03, .015) * piel;
  if (clase < 3 && zona > 3 && zona < 10) { c += ambient_eval(L, -v) * s.albedo * (1 - piel) * pow(1 - NoV, 2.2) * .8 * ao; }      // el pelo a contraluz deja pasar luz de su color
  let fa = beside_lamps(rel, n, .12); c += s.albedo * (1 - s.metal) * fa * mix(.6, 1.0, ao); if (s.coat > 0) { c += fa * s.coat * .03; }
  // la pantalla del movil alumbra la cara de quien lo mira
  if (clase < 3 && (G3.x == 2 || G3.x == 4)) { let b = id * 148 + 141; let en = vec3f(huesos[b].w, huesos[b + 1].w, huesos[b + 2].w); let ny = vec3f(huesos[b].y, huesos[b + 1].y, huesos[b + 2].y); let d = en + ny * .01 - i.p; let d2 = dot(d, d); let l = d / sqrt(d2 + 1e-5); c += s.albedo * vec3f(.62, .78, 1) * (.0085 / (d2 + .012)) * sat(dot(n, l)) * sat(-dot(ny, l) + .15); }
  // un paraguas transparente: mas tapa cuanto mas de lado se mira, y el ribete
  let ver = select(0.0, gentes[id][14].w * (1 - .55 * pow(1 - NoV, 2.5)) * (1 - .7 * smoothstep(.945, .965, i.uv.y)), clara && clase == 3); return vec4f(clamp(c + brillo, vec3f(0), vec3f(900)), 1 - ver);          // un solo numero malo aqui se extiende por los reflejos y deja la calle negra
}
@fragment fn gente_fs(i: GeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ge_color(i, f, false, false, false); }
@fragment fn gente_corta_fs(i: GeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ge_color(i, f, true, false, false); }
@fragment fn gente_clara_fs(i: GeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ge_color(i, f, false, false, true); }
@fragment fn gente_lejos(i: GeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ge_color(i, f, false, true, false); }
@fragment fn gente_corta_lejos(i: GeOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return ge_color(i, f, true, true, false); }
