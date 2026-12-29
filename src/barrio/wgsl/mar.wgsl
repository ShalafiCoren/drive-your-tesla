// El agua del mar (mar.ts). Va detras de SHARED. Mar de poco fondo y casi sin olas: cerca de la orilla se ve la arena a traves; lejos, el cielo reflejado.
@group(1) @binding(0) var<uniform> M: vec4f;                                 // altura del agua
struct O { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) d: f32 }
/** p = x, y del mundo y metros hasta la orilla. */
@vertex fn mar_vs(@location(0) p: vec3f) -> O { var o: O; let rel = vec3f(p.xy, M.x) - V.cam; o.rel = rel; o.d = p.z; o.pos = V.viewProj * vec4f(rel, 1); return o; }

fn azarM(i: vec2i) -> f32 { return hash1((bitcast<u32>(i.x) * 73856093u) ^ (bitcast<u32>(i.y) * 19349663u)); }
fn nubeM(p: vec2f) -> f32 { let i = vec2i(floor(p)); let f = fract(p); let w = f * f * (3 - 2 * f); return mix(mix(azarM(i), azarM(i + vec2i(1, 0)), w.x), mix(azarM(i + vec2i(0, 1)), azarM(i + vec2i(1, 1)), w.x), w.y); }

@fragment fn mar_fs(i: O) -> @location(0) vec4f {
  let W = i.rel.xy + V.cam.xy; let v = normalize(-i.rel); let huella = max(length(dpdx(W)), length(dpdy(W))) + 1e-4; let t = F.time; let racha = nubeM(W * vec2f(.0052, .0145) + t * .006) * .62 + nubeM(W * vec2f(.021, .047) - t * .010) * .38; let calma = mix(.35, 1.0, smoothstep(2.0, 60.0, i.d)) * mix(1.0, .45 + 1.35 * smoothstep(.30, .70, racha), smoothstep(12.0, 90.0, i.d));      // junto a la arena casi no hay ola; mas alla, el viento riza a manchas
  // siete ondas de rumbos parecidos: largo, rumbo y pendiente. La que ya no cabe en un pixel deja de moverse y se vuelve brillo mas ancho
  let L = array<f32, 8>(7.9, 4.7, 2.9, 1.83, 1.09, .64, .39, .23); let R = array<f32, 8>(.35, -.25, .80, .05, 1.25, -.70, .55, -.15); let S = array<f32, 8>(.022, .030, .036, .042, .046, .050, .050, .045);
  var g = vec2f(0); var perdida = .0006; let W2 = W + vec2f(nubeM(W * .13) * 1.7, nubeM(W * .13 + 40) * 1.7);
  for (var k = 0; k < 8; k++) { let l = L[k]; let a = 2.6 + R[k]; let d = vec2f(cos(a), sin(a)); let q = 6.2832 / l; let se_ve = 1 - smoothstep(.16, .45, huella / l); let s = S[k] * calma * (.55 + .9 * nubeM(W * (.21 / l) + f32(k) * 17 + t * .05)); g += d * (s * cos(dot(W2, d) * q - t * sqrt(9.81 * q)) * se_ve); perdida += .5 * s * s * (1 - se_ve * se_ve); }
  let n = normalize(vec3f(-g, 1)); let NoV = max(dot(n, v), .02); var r = reflect(-v, n); r.z = abs(r.z) + sqrt(perdida) * .55; r = normalize(r); let f = .02 + .98 * pow(1 - NoV, 5.0) / (1 + 9 * sqrt(perdida));
  // turquesa sobre la arena, azul mar adentro (`agua`). Lo que hay debajo: arena, manchas de alga y el agua, que se come el rojo
  let hondo = min(i.d * .03, 2.0) + i.d * .0022; let paso = exp(-vec3f(.95, .26, .30) * hondo * 2.1); let agua = mix(vec3f(.016, .074, .078), vec3f(.0075, .036, .062), smoothstep(25.0, 420.0, i.d)) * (.88 + .24 * racha); let luz_arriba = ambient_eval(ambient_fetch(W, M.x + 3), vec3f(0, 0, 1)); let luz = luz_arriba + F.sunColor * (F.sun * max(F.sunDir.z, 0) / PI);
  let algas = smoothstep(.50, .66, nubeM(W * .075) * .65 + nubeM(W * .31) * .35) * smoothstep(9.0, 40.0, i.d); let red = 1 - abs(nubeM(W * 1.9 + g * 6 + t * .23) + nubeM(W * 2.7 - t * .19) - 1); let caustica = 1 + .55 * pow(red, 7.0) * exp(-hondo * 1.2) * smoothstep(.02, .3, hondo) * (1 - smoothstep(.1, .5, huella));
  let fondo = mix(vec3f(.40, .335, .235) * (.86 + .28 * nubeM(W * .6)), vec3f(.055, .070, .036), algas) * caustica; var color = (fondo * paso + agua * (1 - paso)) * luz * (1 - f);
  color += sky_color(r) * f;
  // el sol en las olas
  if (F.sun > 0) { let h = normalize(v + F.sunDir); let m = h.xy / h.z + g; let s2 = perdida + .0011; let D = exp(-dot(m, m) / (2 * s2)) / (6.2832 * s2 * h.z * h.z * h.z * h.z); let fh = .02 + .98 * pow(1 - max(dot(v, h), 0.0), 5.0); color += F.sunColor * F.sun * min(D * fh / (4 * max(v.z, .06)), 14.0); }
  // la espuma de la orilla: una lengua que va y viene, y las que llegan detras
  let u = i.d + (nubeM(W * .22 + t * .03) - .5) * 2.2; let lengua = .55 + .45 * sin(t * .55 + nubeM(W * .05) * 6.0); let borde = smoothstep(.55, .05, abs(u - lengua)); let olita = pow(.5 + .5 * sin(u * 1.5 + t * .55), 18.0) * smoothstep(7.0, 1.5, u) * smoothstep(.0, 1.2, u); let encaje = smoothstep(.34, .72, nubeM(W * 5.1 + t * .2) * .5 + nubeM(W * 13.0 - t * .3) * .5);
  let espuma = sat((borde * .85 + olita * .7) * mix(encaje, .5, smoothstep(.05, .3, huella))); color = mix(color, vec3f(.74) * luz, espuma);
  return vec4f(fog_apply(color, i.rel, 0.0), 1);
}
