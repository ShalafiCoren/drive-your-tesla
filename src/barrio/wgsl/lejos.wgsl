// Lo que se ve mas alla de las teselas cargadas (lejos.ts): terreno basto con su foto aerea, casas en cajas, arboles, islas y sierras. Va detras de SHARED. Todo por partida: sin vertices guardados, menos la malla suelta.
struct Caja { p: vec3f, h: f32, a: f32, b: f32, g: f32, c: u32 }             // sitio, alto, medio largo, medio ancho, giro; color del tejado y de la pared en 5 bits por canal, y 1 = a dos aguas
struct Arbol { p: vec3f, h: f32, w: f32, clase: f32, tono: f32, x: f32 }     // clase: 0 copa, 1 palmera, 2 cipres
@group(1) @binding(0) var<uniform> T: vec4f;                                 // x0, y0 y paso del terreno, puntos por lado
@group(1) @binding(1) var<storage, read> alto: array<f32>;
@group(1) @binding(2) var<storage, read> cajas: array<Caja>;
@group(1) @binding(3) var<storage, read> arboles: array<Arbol>;
@group(1) @binding(4) var<storage, read> puestas: array<u32>;                // un bit por tesela cargada: 64 x 64, la 0_0 en medio
@group(1) @binding(5) var foto: texture_2d<f32>;
@group(1) @binding(6) var fina: sampler;

fn al_sol(c: vec3f) -> vec3f { let l = srgb_to_linear(c); let y = max(lum(l), .02); return l * (.256 * pow(y, -.449) + 1.553 * pow(max(y - .259, 0), 2.0)); }
fn en_pared(c: vec3f) -> vec3f { let l = srgb_to_linear(c); let y = max(lum(l), .02); return l * min(.375 * pow(y, -.449) + 2.278 * pow(max(y - .259, 0), 2.0), 1.0); }
fn luz(a: vec3f, n: vec3f, W: vec2f) -> vec3f { return a * (ambient_eval(ambient_fetch(W, 1e4), n) + F.sunColor * (F.sun * max(dot(n, F.sunDir), 0) / PI)); }
fn puesta(t: vec2i) -> bool { let q = t + 32; if (any(q < vec2i(0)) || any(q > vec2i(63))) { return false; } return ((puestas[q.y * 2 + (q.x >> 5u)] >> u32(q.x & 31)) & 1u) == 1u; }

// ---------------------------------------------------------------- terreno
struct SO { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) n: vec3f }
fn cota(q: vec2i) -> f32 { let m = i32(T.w) - 1; let p = clamp(q, vec2i(0), vec2i(m)); return alto[p.y * i32(T.w) + p.x]; }
/** Debajo de una tesela cargada el terreno lejano se hunde; en su borde se queda, para que no haya rendija. */
fn hundido(q: vec2i) -> f32 {
  let W = vec2f(T.xy) + vec2f(q) * T.z; let a = vec2i(floor((W - 1) / 250.0)); let b = vec2i(floor((W + 1) / 250.0));
  return select(.06, 7.0, puesta(a) && puesta(b) && puesta(vec2i(a.x, b.y)) && puesta(vec2i(b.x, a.y)));
}
@vertex fn suelo_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SO {
  let m = u32(T.w) - 1; let c = vec2i(vec2u(i % m, i / m)); let e = array<vec2i, 6>(vec2i(0, 0), vec2i(1, 0), vec2i(1, 1), vec2i(0, 0), vec2i(1, 1), vec2i(0, 1))[v]; let q = c + e;
  let W = vec3f(vec2f(T.xy) + vec2f(q) * T.z, cota(q) - hundido(q)); var o: SO; o.rel = W - V.cam; o.n = normalize(vec3f(cota(q - vec2i(1, 0)) - cota(q + vec2i(1, 0)), cota(q - vec2i(0, 1)) - cota(q + vec2i(0, 1)), 2 * T.z)); o.pos = V.viewProj * vec4f(o.rel, 1); return o;
}
@fragment fn suelo_fs(i: SO) -> @location(0) vec4f {
  let W = i.rel.xy + V.cam.xy; let lado = T.z * (T.w - 1); let uv = vec2f((W.x - T.x) / lado, 1 - (W.y - T.y) / lado); let c = textureSample(foto, fina, uv).rgb; let r = length(i.rel);
  let grano = .80 + .22 * manchas(W * 1.3) + .18 * manchas(W * .31);
  let a = clamp(c * vec3f(.70, .68, .64), vec3f(.012), vec3f(.5)) * mix(grano, 1.0, smoothstep(30.0, 160.0, r)); return vec4f(fog_apply(luz(a, normalize(i.n), W), i.rel, 0.0), 1);
}

// ---------------------------------------------------------------- casas
struct CO { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) @interpolate(flat) n: vec3f, @location(2) uv: vec2f, @location(3) @interpolate(flat) c: vec4u }
fn quinto(c: u32, k: u32) -> vec3f { return (vec3f(vec3u(c >> k, c >> (k + 5), c >> (k + 10)) & vec3u(31u)) * 8 + 4) / 255; }
/** 42 puntos: cuatro paredes, dos faldones (o la azotea en dos mitades) y los dos hastiales. */
@vertex fn caja_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> CO {
  let q = cajas[i]; let dos = ((q.c >> 30u) & 1u) == 1u; let sube = select(0.0, min(q.b * .42, 1.9), dos); let al = q.h - sube; let e = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(1, 1), vec2f(0, 0), vec2f(1, 1), vec2f(0, 1))[v % 6];
  var p = vec3f(0); var n = vec3f(0, 0, 1); var uv = vec2f(0); var que = 0u;
  if (v < 24) {
    let k = v / 6; let A = array<vec2f, 4>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, 1)); let a = A[k] * vec2f(q.a, q.b); let b = A[(k + 1) % 4] * vec2f(q.a, q.b); let s = mix(a, b, e.x); p = vec3f(s, e.y * al); n = array<vec3f, 4>(vec3f(0, -1, 0), vec3f(1, 0, 0), vec3f(0, 1, 0), vec3f(-1, 0, 0))[k]; uv = vec2f(length(b - a) * e.x, p.z - 1.2);
  } else if (v < 36) {
    let s = select(1.0, -1.0, v < 30); let vuelo = select(0.0, .25, dos); p = vec3f((e.x * 2 - 1) * (q.a + vuelo) * -s, s * (q.b + vuelo) * (1 - e.y), al + sube * e.y); n = normalize(vec3f(0, s * sube, q.b)); uv = p.xy; que = 1u;
  } else {
    let s = select(1.0, -1.0, v < 39); let c = array<vec2f, 3>(vec2f(-1, 0), vec2f(1, 0), vec2f(0, 1))[v % 3]; p = vec3f(s * q.a, c.x * q.b * s, al + c.y * sube); n = vec3f(s, 0, 0); uv = vec2f(-9, 0); if (!dos) { p = vec3f(0); }
  }
  let c = cos(q.g); let s = sin(q.g); let R = mat2x2f(c, s, -s, c); var o: CO; o.rel = vec3f(R * p.xy, p.z) + q.p - V.cam; o.n = vec3f(R * n.xy, n.z); o.uv = uv; o.c = vec4u(q.c, que, u32(max(q.h - 1.2, 0) / 2.9 + .3), i); o.pos = V.viewProj * vec4f(o.rel, 1); return o;
}
@fragment fn caja_fs(i: CO) -> @location(0) vec4f {
  let W = i.rel.xy + V.cam.xy; let w = max(fwidth(i.uv.x), fwidth(i.uv.y)); var a: vec3f; if (i.c.y == 1u) { a = al_sol(quinto(i.c.x, 0u)); } else {
    a = en_pared(quinto(i.c.x, 15u)); let pisos = f32(max(i.c.z, 1u)); if (i.uv.x > -1 && i.uv.y > 0 && i.uv.y < pisos * 3.05) {        // ventanas: manchas en su sitio, que de mas lejos se funden
      let q = vec2f(i.uv.x / 3.1 + .27, i.uv.y / 3.05); let f = abs(fract(q) - vec2f(.5, .52)) - vec2f(.20, .22); let d = max(f.x * 3.1, f.y * 3.05); let hueco = mix(sat(.5 - d / max(w, .02)), .17, smoothstep(.8, 2.4, w)); a = mix(a, vec3f(.085, .09, .10), hueco * .8); }
  }
  return vec4f(fog_apply(luz(a, i.n, W), i.rel, 0.0), 1);
}

// ---------------------------------------------------------------- arboles: una lamina de cara a la camara con la luz de una bola
struct AO { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) uv: vec2f, @location(2) @interpolate(flat) d: vec4f, @location(3) @interpolate(flat) lado: vec2f }
@vertex fn arbol_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> AO {
  let q = arboles[i]; let e = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1))[v]; let c = q.p - V.cam; let l = normalize(vec2f(c.y, -c.x) + 1e-5); let w = max(q.w, 1.2) * .55;
  var o: AO; o.rel = c + vec3f(l * e.x * w, q.h * (e.y * .5 + .5)); o.uv = e; o.d = vec4f(q.clase, q.tono, q.h, w); o.lado = l; o.pos = V.viewProj * vec4f(o.rel, 1); return o;
}
@fragment fn arbol_fs(i: AO) -> @location(0) vec4f {
  let k = i.d.x; let y = i.uv.y * .5 + .5; let g = hash1(u32(i.d.y * 65535) ^ (u32(floor((i.uv.x + 1) * 5)) * 7919u) ^ (u32(floor(y * 9)) * 104729u)); var p = vec2f(0); var tronco = false;
  if (k == 1) { p = vec2f(i.uv.x, (y - .86) / .15); tronco = y < .84 && abs(i.uv.x) * i.d.w < .20; } else if (k == 2) { p = vec2f(i.uv.x * 1.5 / max(1 - y * .8, .1), y * 2 - 1); } else { p = vec2f(i.uv.x, (y - .60) / .40); tronco = y < .3 && abs(i.uv.x) * i.d.w < .14; }
  let r = length(p); if (r + (g - .5) * .42 > .98 && !tronco) { discard; }
  let fuera = normalize(vec3f(-i.lado.y, i.lado.x, 0)); let hacia = -normalize(vec3f(i.rel.xy, 0)); let n = normalize(vec3f(i.lado, 0) * p.x + vec3f(0, 0, 1) * p.y + hacia * sqrt(max(1 - r * r, .08)) + fuera * 0);
  var a = mix(vec3f(.034, .052, .020), vec3f(.075, .088, .036), i.d.y) * (.62 + .75 * g) * mix(.55, 1.15, sat(p.y * .5 + .5)); if (tronco) { a = vec3f(.10, .08, .06); } let W = i.rel.xy + V.cam.xy; return vec4f(fog_apply(luz(a, n, W), i.rel, 0.0), 1);
}

// ---------------------------------------------------------------- islas, La Manga y sierras
struct MO { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) c: vec3f }
@vertex fn malla_vs(@location(0) p: vec3f, @location(1) c: vec4f) -> MO { var o: MO; o.rel = p - V.cam; o.c = c.rgb; o.pos = V.viewProj * vec4f(o.rel, 1); return o; }
@fragment fn malla_fs(i: MO) -> @location(0) vec4f {
  var n = normalize(cross(dpdx(i.rel), dpdy(i.rel))); if (dot(n, i.rel) > 0) { n = -n; } if (abs(n.z) < .2) { n = normalize(n + vec3f(0, 0, .9)); }                  // las sierras son una lamina de pie: se alumbran como laderas
  return vec4f(fog_apply(luz(al_sol(i.c), n, i.rel.xy + V.cam.xy), i.rel, 0.0), 1);
}
