// Hierba seca y matas de los solares (hierba.ts). Va detras de SHARED. No hay lista de matas: salen de una reja que cubre todo el barrio, y cada sitio da siempre la misma. Lo que crece lo dice el mapa (campo.webp, rojo).
// Cerca se pintan todas; lejos, una de cada cuatro, de cada dieciseis... y mas anchas, para tapar lo mismo. La que sobra se encoge hasta el suelo antes de dejar de pintarse.
@group(1) @binding(0) var<storage, read> bloques: array<vec4f>;              // esquina suroeste, nivel
@group(1) @binding(1) var campoM: texture_2d<f32>;
@group(1) @binding(2) var alturaM: texture_2d<f32>;                          // metros sobre A.bruma.w, un punto cada 2 m
const C0 = .2; const R0 = 13.0; const NIVELES = 4u;                          // los mismos que en hierba.ts

fn suerte(p: vec2i, k: u32) -> f32 { return hash1((bitcast<u32>(p.x) * 73856093u) ^ (bitcast<u32>(p.y) * 19349663u) ^ (k * 83492791u)); }
struct O { @builtin(position) pos: vec4f, @location(0) color: vec3f }
/** Siete puntos por brizna: pie, medio, cuello (dos de cada) y punta. */
@vertex fn hierba_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> O {
  var o: O; o.pos = vec4f(2, 2, 2, 1); let b = bloques[ii / 256u]; let j = ii % 256u; let nivel = u32(b.z); let paso = C0 * f32(1u << nivel);
  let c = (vec2i(round(b.xy / paso)) + vec2i(i32(j & 15u), i32(j >> 4u))) * i32(1u << nivel); let clase = min(countTrailingZeros(bitcast<u32>(c.x | c.y)), NIVELES - 1); let hueco = f32(1u << clase);
  let h = vec4f(suerte(c, 1u), suerte(c, 2u), suerte(c, 3u), suerte(c, 4u)); let W = (vec2f(c) + .5 + (h.xy - .5) * hueco) * C0; let d = length(W - V.cam.xy); let R = R0 * hueco;
  let uv = W * A.abierto.xy; let cm = textureSampleLevel(campoM, linearRepeat, uv, 0.0); let hay = cm.r; let bajo = cm.a < .75;        // bajo: matojos verdes de un palmo, no hierba alta
  let vive = (1 - smoothstep(.55 * R, .97 * R, d)) * smoothstep(.06 + 1.05 * h.z, .16 + 1.05 * h.z, hay); if (vive < .10) { return o; }
  let k = vi / 7u; let q = vi % 7u; let g = hash_u((bitcast<u32>(c.x) * 73856093u) ^ (bitcast<u32>(c.y) * 19349663u) ^ (k * 2654435761u)); let f = vec4f(vec4u(g, g >> 8u, g >> 16u, g >> 24u) & vec4u(255u)) / 255; let ancha = max(1.0, d / (.55 * R0));
  let a0 = f.x * 6.2832; let a1 = f.y * 6.2832 + a0; let sale = vec2f(cos(a0), sin(a0)); let fuera = vec2f(cos(a1), sin(a1));                                                  // donde nace y hacia donde se vence: cada una a lo suyo
  let verde = 1 - seco(W); var alta = mix(.12, .27, hay) * mix(.70, 1.18, manchas(W * .11 + 31)) * (.70 + .30 * h.x) * mix(1.0, .70, verde); if (bajo) { alta = mix(.20, .50, hay) * (.62 + .38 * h.x); } let r2 = fract(f.z * 5.7 + f.y); let H = alta * (.34 + .66 * r2) * smoothstep(.10, .5, vive); let espiga = !bajo && r2 > .50 + .4 * verde && f.w > .25 && H > .10; if (H < .025) { return o; }
  let t = array<f32, 7>(0, 0, .45, .45, .82, .82, 1)[q]; let lado = array<f32, 7>(-1, 1, -1, 1, -1, 1, 0)[q]; let cae = select(select(.10 + .85 * f.w * f.w, .10 + .40 * f.w, espiga), .25 + .75 * f.w, bajo);
  let racha = .6 + .4 * sin(F.time * .7 + W.x * .13 + W.y * .09); let mece = vec2f(sin(F.time * 1.9 + W.x * 1.3 + f.x * 3), cos(F.time * 1.6 + W.y * 1.1 + f.y * 3)) * (.045 * t * t * racha) + vec2f(-.07, .02) * (t * t * racha);
  let pie = vec3f(W, A.bruma.w + textureSampleLevel(alturaM, linearRepeat, uv, 0.0).r - .04) - V.cam; let r = pie + vec3f(sale * (C0 * 1.05 * ancha * sqrt(f.z)), 0) + vec3f(fuera * (H * cae * t * t) + mece * H, H * t * (1 - .38 * cae * t * t));
  let recta = normalize(vec3f(fuera * (cae * 2 * t), 1)); let s = normalize(cross(recta, -r)); let grueso = max(select(.0024, .0014, espiga), d * .00046) * select(array<f32, 3>(1, .85, .5)[min(q / 2u, 2u)], array<f32, 3>(.8, .65, select(1.7, 2.5, d < 9))[min(q / 2u, 2u)], espiga);
  let rel = r + s * (lado * grueso); let n = normalize(vec3f(fuera * .45, .80) + s * (lado * .35)); let P = rel + V.cam;
  // paja al sol; las manchas verdes, hierbajos que aun aguantan
  let tono = fract(f.x * 3.1 + f.w * 2.3); let paja = mix(vec3f(.185, .137, .082), vec3f(.355, .292, .190), tono) * mix(.70, 1.10, t); let mata = mix(vec3f(.075, .092, .030), vec3f(.170, .175, .070), f.x) * mix(.8, 1.15, t);
  let base = mix(select(paja, mix(vec3f(.118, .122, .056), vec3f(.175, .160, .086), tono) * mix(.75, 1.15, t), bajo), mata, sat(verde * select(1.0, .45, espiga) + step(.80, fract(tono * 7.3)) * .6) * select(1.0, .5, bajo)) * (.84 + .32 * h.y);
  let hondo = mix(.22, 1.0, smoothstep(0.0, .75, t * H / max(alta * .75, .05))); let luz = ambient_fetch(P.xy, P.z + .5); var color = base * ambient_eval(luz, n) * hondo;
  let sol = F.sun * sun_visible_vertex(rel + F.sunDir * .12); if (sol > 0) { let NoL = dot(n, F.sunDir); let v = normalize(-rel); let contra = pow(sat(dot(-v, F.sunDir)), 3.0); color += base * F.sunColor * (sol / PI) * hondo * (sat((NoL + .35) / 1.35) * .80 + .18 + .8 * contra * t); }
  o.pos = V.viewProj * vec4f(rel, 1); o.color = color; return o;
}
@fragment fn hierba_fs(i: O) -> @location(0) vec4f { return vec4f(i.color, 1); }
