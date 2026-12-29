// La mascota hinchable (rex.ts; pipeline/ciudad/rex.py y rex_pinta.py). Va detras de azafata.wgsl y usa lo suyo: luces, huesos, sombra. Una sola textura para todo: nailon, dientes, zapatillas y la cara de quien va dentro.
// Textura de color: su cuarto canal es cuanta luz deja pasar. orm: oclusion de las arrugas, aspereza, ventanilla. Color de cada punto: sitio en la ventanilla (rojo, verde), cuanto tiembla (azul).
// AZ.formas[0]: temblor del ventilador (m), onda del salto (m), reloj (s). AZ.formas[1]: la cara, corrida a un lado y arriba (m), y el parpadeo. AZ.cuerpo: las cuatro ultimas salchichas son la persona de dentro (AZ.torreColor.w dice cuantas).
struct RexOut { @builtin(position) pix: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) col: vec4f, @location(4) ao: f32 }

/** La tela llena de aire no se esta quieta: tres ondas cortas del ventilador y dos largas que corren por ella despues de un golpe. xyz = pendiente, w = alto. */
fn rex_onda(q: vec3f) -> vec4f {
  let a = AZ.formas[0]; let k1 = vec3f(31, 17, 12); let k2 = vec3f(-14, 29, 22); let k3 = vec3f(9, -21, 33); let j1 = vec3f(4, 9, 5); let j2 = vec3f(-6, 7, -8);
  let f = vec3f(dot(k1, q) + a.z * 57, dot(k2, q) - a.z * 71, dot(k3, q) + a.z * 64); let g = vec2f(dot(j1, q) - a.z * 21, dot(j2, q) + a.z * 27); let s = a.x / 3;
  return vec4f(s * (k1 * cos(f.x) + k2 * cos(f.y) + k3 * cos(f.z)) + a.y * (.6 * j1 * cos(g.x) + .4 * j2 * cos(g.y)), s * (sin(f.x) + sin(f.y) + sin(f.z)) + a.y * (.6 * sin(g.x) + .4 * sin(g.y)));
}
fn rex_pone(v: AzIn) -> RexOut {
  var o: RexOut; let n0 = oct_decode(v.nrm); let w = rex_onda(v.pos) * v.col.b; let q = vec4f(v.pos + n0 * w.w, 1); let m = vec4f(n0 - (w.xyz - n0 * dot(w.xyz, n0)), 0);
  let G = azHuesos[153]; let E = azHuesos[154];                              // la manga de la bandera: el codo en reposo y que hueso es; el eje hasta la muneca, partido por su largo al cuadrado, y cuanto gira la mano
  for (var k = 0; k < 4; k++) {
    let e = v.pes[k]; if (e <= 0) { continue; } var a = q; var b = m;
    if (v.hue[k] == u32(G.w)) { let d = q.xyz - G.xyz; let g = E.w * smoothstep(.02, .9, dot(d, E.xyz)); let x = normalize(E.xyz); let c = cos(g); let s = sin(g); a = vec4f(G.xyz + d * c + cross(x, d) * s + x * dot(x, d) * (1 - c), 1); b = vec4f(m.xyz * c + cross(x, m.xyz) * s + x * dot(x, m.xyz) * (1 - c), 0); }
    o.p += e * az_hueso(v.hue[k], a); o.normal += e * az_hueso(v.hue[k], b);
  } o.uv = v.uv; o.col = v.col; o.ao = f32(v.extra.x) / 255; return o;
}
@vertex fn rex_vs(v: AzIn) -> RexOut { var o = rex_pone(v); o.pix = V.viewProj * vec4f(o.p + (AZ.sitio.xyz - V.cam), 1); return o; }
@vertex fn rex_sombra_vs(v: AzIn) -> @builtin(position) vec4f { return AZ.sombra * vec4f(rex_pone(v).p, 1); }

/** La persona de dentro tapa la luz que cruza la funda: se adivina su sombra en la tela. */
fn rex_dentro(o: vec3f, d: vec3f) -> f32 {
  var s = 1.0; for (var k = 17 - i32(AZ.torreColor.w); k < 17; k++) {
    let A = AZ.cuerpo[k * 2]; let ba = AZ.cuerpo[k * 2 + 1].xyz - A.xyz; let oa = o - A.xyz; let od = dot(oa, d); let db = dot(d, ba); let bb = dot(ba, ba); let ob = dot(oa, ba); let e = max(bb - db * db, 1e-6);
    let t = max((db * ob - od * bb) / e, .03); let h = clamp((ob - od * db) / e, 0, 1); s *= smoothstep(0, 1, 2.2 * (length(A.xyz + ba * h - o - d * t) - A.w) / t + .5);
  } return s;
}

/** Lo que se ve por la ventanilla: a un palmo, la cara de quien lo lleva, muy seria. Se mueve con la mirada porque esta detras, no pintada. w = 1 si hay cara. */
fn rex_cara(col: vec2f, d: vec3f, pie: vec2f) -> vec4f {
  let M = azMats[0]; let h = (col - .5) * .4 + d.xy / max(-d.z, .3) * .10 - AZ.formas[1].xy; var q = vec2f(h.x / .306 + .5, .5 - h.y / .288); if (any(q < vec2f(.01)) || any(q > vec2f(.99))) { return vec4f(0); }
  let ojo = vec2f(abs(q.x - .5) - .0941, q.y - .3784) / vec2f(.0547, .0366); let cierra = AZ.formas[1].z; if (cierra > 0 && dot(ojo, ojo) < 1 && ojo.y < cierra * 2 - 1) { q.y = .3306; }      // el parpado: la piel de encima del ojo
  let uv = M.base.xy + M.base.zw * q.x + M.laca.xy * q.y; let k = vec2f(textureDimensions(azColor)); let lod = max(log2(length(pie) * length(M.base.zw * k) / .306), 0); return textureSampleLevel(azColor, azMuestra, uv, lod);
}

fn rex_color(i: RexOut, frente: bool) -> vec4f {
  let P = i.p + AZ.sitio.xyz; let rel = P - V.cam; let v = normalize(-rel); let dpx = dpdx(i.p); let dpy = dpdy(i.p); let dux = dpdx(i.uv); let duy = dpdy(i.uv); let pie = vec2f(length(dpx), length(dpy));
  let tx = textureSample(azColor, azMuestra, i.uv); let nt = textureSample(azRelieve, azMuestra, i.uv).xy * 2 - 1; let orm = textureSample(azOrm, azMuestra, i.uv).rgb;
  let geo = normalize(i.normal); let ng = select(-geo, geo, frente); let det = dux.x * duy.y - dux.y * duy.x; let s = select(-1.0, 1.0, det >= 0); var T = (dpx * duy.y - dpy * dux.y) * s; var B = (dpy * dux.x - dpx * duy.x) * s; T -= ng * dot(ng, T); B -= ng * dot(ng, B);
  let k = 1 / sqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); var n = normalize(ng * sqrt(max(1 - dot(nt, nt), .05)) + T * k * nt.x - B * k * nt.y); let ven = smoothstep(.35, .65, orm.b);
  let rug = clamp(orm.g, .09, 1.0); let paso = tx.a; let ao = (.10 + .90 * i.ao) * orm.r; let NoV = max(dot(n, v), .03); let base = tx.rgb;
  let C = az_alrededor(); let Kf = az_luz(i.p, AZ.foco, AZ.focoColor.rgb); let A1 = az_luz(i.p, AZ.torreA, AZ.torreColor.rgb); let A2 = az_luz(i.p, AZ.torreB, AZ.torreColor.rgb); let sombra = az_visto(i.p + ng * .012, ng, Kf.l, i.pix.xy) * smoothstep(.0, .10, i.ao + .05); let tapa = smoothstep(.10, .55, i.ao);
  let F0 = vec3f(.045); var c = vec3f(0); var luz = vec3f(0); var brillo = vec3f(0); var frontal = vec3f(0);
  for (var q = 0; q < 3; q++) {
    var L = Kf; var vis = sombra; if (q == 1) { L = A1; vis = tapa; } else if (q == 2) { L = A2; vis = tapa; } let NL = dot(n, L.l); let E = L.e * vis; frontal += E * max(NL, 0);
    if (NL > 0) { let h = normalize(L.l + v); let f = fresnel(F0, sat(dot(v, h))); let NoH = sat(dot(n, h)); brillo += E * PI * NL * f * (.75 * ggx(NoH, NL, NoV, rug) + .25 * ggx(NoH, NL, NoV, min(rug * 1.7, 1.0))); }
    if (paso > .02) { luz += L.e * pow(sat(.5 - .5 * dot(ng, L.l)), 1.25) * rex_dentro(i.p, L.l); }                          // entra por el otro lado y sale por este
  }
  // la luz que hay dentro de la funda: lo que cruza la tela dos veces y rebota
  let medio = (C.xp + C.xn + C.yp + C.yn + C.zp) * .2; let tinte = pow(max(base, vec3f(.002)), vec3f(1.35)); let dentro = (luz * .24 + medio * .10) * paso;
  let mo = max(vec3f(ao), ((ao * (2.0404 * base - .3324) - (4.7951 * base - .6417)) * ao + (2.7552 * base + .6903)) * ao); let eb = env_brdf(rug, NoV); let R = reflect(-v, n); let vo = sat(pow(NoV + ao, exp2(-14 * rug - 1)) - 1 + ao);
  c = base * (1 - .30 * paso) * (frontal + ambient_eval(C, n) * mo) + tinte * dentro + brillo; var espejo = ambient_eval(C, R); if (V.kind == 0) { espejo = mix(espejo, cube_at(rel, R, 1.5 + rug * 6), .55); } c += espejo * (F0 * eb.x + eb.y) * vo;
  c += (frontal + ambient_eval(C, n) * ao) * base * paso * .10 * pow(1 - NoV, 3.0);                                              // el tejido, de refilon, coge algo mas de luz
  if (!frente) { c = base * (ambient_eval(C, n) * .10 * i.ao + dentro * .5); }                                                  // el bajo, por dentro
  if (ven > 0) {                                                             // ---- la ventanilla: plastico, y detras la cara
    let c0 = vec3f(azHuesos[9].x, azHuesos[10].x, azHuesos[11].x); let c1 = vec3f(azHuesos[9].y, azHuesos[10].y, azHuesos[11].y); let c2 = vec3f(azHuesos[9].z, azHuesos[10].z, azHuesos[11].z); let d = normalize(vec3f(dot(c0, -v), dot(c1, -v), dot(c2, -v)));
    let cara = rex_cara(i.col.rg, d, pie); let l = (i.col.rg - .5) * .4 / vec2f(.136, .108); let marco = 1 - .55 * pow(sat(max(abs(l.x), abs(l.y))), 4.0); let verde = vec3f(.16, .55, .20);
    let entra = (frontal * 1.05 + ambient_eval(C, ng) * .85) * marco; let sala = verde * (medio * .22 + luz * .30); var w = verde * .11 * (entra + sala) * (1 - cara.a) + cara.rgb * (entra * 1.02 + sala * .50);
    let onda = vec3f(sin(i.col.g * 150 + sin(i.col.r * 70) * 1.5), sin(i.col.r * 120 + i.col.g * 60), 0); let np = normalize(ng + (onda.x * c1 + onda.y * c0) * .018); let rp = reflect(-v, np); let nv = max(dot(np, v), .03); let fr = fresnel1(.05, nv);
    var e = ambient_eval(C, rp); if (V.kind == 0) { e = mix(e, cube_at(rel, rp, 1.2), .7); } e = min(e, vec3f(1.6 * dot(entra, vec3f(.2126, .7152, .0722)) + .01)); w = w * (1 - .7 * fr) * 1.05 + e * fr * (.16 + .20 * i.ao) + frontal * .008;
    for (var q = 0; q < 3; q++) { var L = Kf; var vis = sombra; if (q == 1) { L = A1; vis = tapa; } else if (q == 2) { L = A2; vis = tapa; } let NL = dot(np, L.l); if (NL > 0) { let h = normalize(L.l + v); w += L.e * vis * PI * NL * fresnel1(.05, sat(dot(v, h))) * ggx(sat(dot(np, h)), NL, nv, .30) * .35; } } c = mix(c, w, ven);
  }
  let dep = u32(AZ.sitio.w + .5); if (dep > 0u) {                             // para las pruebas: 1 color, 2 luz de frente, 3 luz de dentro, 4 luz de alrededor, 5 normal, 6 oclusion, 7 sombra del foco
    if (dep == 1u) { return vec4f(base, 1); } if (dep == 2u) { return vec4f(frontal, 1); } if (dep == 3u) { return vec4f(tinte * dentro, 1); } if (dep == 4u) { return vec4f(ambient_eval(C, n) * mo, 1); } if (dep == 5u) { return vec4f(n * .25 + .25, 1); } if (dep == 6u) { return vec4f(vec3f(ao) * .5, 1); } return vec4f(vec3f(sombra) * .5, 1);
  }
  return vec4f(c, 1);
}
@fragment fn rex_fs(i: RexOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return rex_color(i, f); }
