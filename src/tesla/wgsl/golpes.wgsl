// Abolladuras del Tesla: empuja hacia dentro la chapa donde ha dado algo y la arruga alrededor. Corre en la tarjeta solo cuando cambia algún golpe y deja los puntos doblados en otra copia con el mismo formato, así que el resto del dibujo no se entera.
// `alcance` y `empuja` son las cuentas de damage/field.ts (reach, press) y render/wgsl/dent.wgsl: si cambia una, cambian todas. Necesita noise3 delante.
struct Golpe { at: vec4f, n: vec4f, u: vec4f, s: vec4f }                      // sitio y hondura | hacia dónde empuja y radio de lo que da | su eje y hasta dónde llega (< 0 = el suelo) | lo que ha resbalado y pintura que se ha llevado
struct Caja { lo: vec4f, size: vec4f }
struct Tarea { puntos: u32, golpes: u32, a: u32, b: u32, cajas: array<Caja, 32> }
@group(0) @binding(0) var<uniform> J: Tarea;
@group(0) @binding(1) var<storage, read> golpes: array<Golpe>;
@group(0) @binding(2) var<storage, read> nuevo: array<u32>;                   // los puntos como vienen en el paquete, 5 palabras cada uno
@group(0) @binding(3) var<storage, read> cede: array<u32>;                    // por punto, 16 bits: pieza (5), si es cristal o va por dentro (1: no se arruga) y milímetros que puede moverse (10)
@group(0) @binding(4) var<storage, read_write> doblado: array<u32>;

fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn unoct(e: vec2f) -> vec3f { var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0); n.y += select(t, -t, n.y >= 0); return normalize(n); }
fn oct(v: vec3f) -> vec2f { let n = v / (abs(v.x) + abs(v.y) + abs(v.z)); return select((1 - abs(n.yx)) * select(vec2f(-1), vec2f(1), n.xy >= vec2f(0)), n.xy, n.z >= 0); }

fn alcance(p: vec3f, n: vec3f) -> f32 { let rueda = smoothstep(.42, .62, abs(p.x)) * (1 - smoothstep(.64, .84, p.z)); return select(.75 - .45 * rueda, 1.15 - .69 * rueda, n.y < 0) * n.y * n.y + .42 * n.x * n.x + .5 * n.z * n.z; }
struct Empuje { m: f32, /** cuánto se aprieta la chapa */ apreton: f32, /** lo que ha dado ha estado justo aquí */ roce: f32 }
fn empuja(D: Golpe, q: vec3f) -> Empuje {
  let n = D.n.xyz; let hondo = D.at.w; let r = D.n.w; let l = normalize(cross(D.u.xyz, n)); var w = q - D.at.xyz; let ss = dot(D.s.xyz, D.s.xyz); if (ss > 1e-6) { w -= D.s.xyz * clamp(dot(w, D.s.xyz) / ss, 0, 1); }
  let a = dot(w, n); var b = abs(dot(w, l)); let h = dot(w, D.u.xyz); let redondo = D.u.w < 0; if (redondo) { b = length(vec2f(b, h)); }
  let W = .30 + .95 * hondo + .35 * min(r, .6); let f = 1 - min(b / W, 1); let falda = hondo * f * sqrt(sqrt(f)); let tubo = select(0.0, hondo - r + sqrt(max(r * r - b * b, 0)), b < r); var T = max(falda, tubo); let arriba = select(1 - smoothstep(0, .10 + .5 * hondo, h - D.u.w), 1.0, redondo); T *= arriba; if (T <= 0) { return Empuje(0, 0, 0); }
  let roce = arriba * smoothstep(-.03, .012, max(tubo, select(0.0, T, redondo)) - a); if (a <= 0) { return Empuje(T - .85 * a * min(1, T / .03), T / .3, roce); }
  let S = alcance(q, n); let k = 1 - a / S; if (k <= 0) { return Empuje(0, 0, 0); } return Empuje(T * pow(k, 1.15), T / S * smoothstep(0, .25, k), roce);
}

var<private> cerca: array<u32, 2>; var<private> hay: u32;                     // los golpes que llegan a este punto
struct Campo { d: vec3f, apreton: f32, rumbo: vec3f, roce: f32 }
fn campo(q: vec3f) -> Campo {
  var o: Campo; o.d = vec3f(0); o.apreton = 0; o.rumbo = vec3f(0); o.roce = 0;
  for (var g = 0u; g < 2u; g++) { var bits = cerca[g]; loop { if (bits == 0u) { break; } let i = firstTrailingBit(bits); bits &= bits - 1u; let D = golpes[g * 32u + i]; let p = empuja(D, q); let c = max(dot(o.d, D.n.xyz), 0); if (p.m > c) { o.d += D.n.xyz * (p.m - c); } o.apreton = max(o.apreton, p.apreton); o.rumbo += D.n.xyz * p.apreton; o.roce = max(o.roce, p.roce * D.s.w); } }
  return o;
}
/** 1 = chapa, que se arruga; menos en los cristales. */
var<private> arruga: f32 = 1;
/** A dónde va un punto, con las arrugas. */
fn movido(q: vec3f, da: f32) -> vec3f {
  let f = campo(q); var d = f.d; let l = length(d); if (l > 1e-5) { let k = l / max(da, 1e-4); let k2 = k * k; d *= pow(1 + k2 * k2, -.25); } let s = (1 - exp(-3.4 * f.apreton)) * sat(da / .05) * .85; if (s > .01) { d += outward(q) * creases(q, f.rumbo / max(length(f.rumbo), 1e-5), s).h * .55 * arruga; } return q + d;
}
@compute @workgroup_size(64) fn dobla(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= J.puntos) { return; } let o = v * 5u; for (var k = 0u; k < 5u; k++) { doblado[o + k] = nuevo[o + k]; }
  let c = (cede[v >> 1u] >> ((v & 1u) * 16u)) & 0xffffu; let da = f32(c & 1023u) * .001; arruga = select(1.0, .12, (c & 1024u) > 0u); if (da <= 0) { return; } let K = J.cajas[c >> 11u];
  let a = nuevo[o]; let b = nuevo[o + 1u]; let q = K.lo.xyz + K.size.xyz * vec3f(f32(a & 0xffffu), f32(a >> 16u), f32(b & 0xffffu)) / 65535.0;
  hay = 0; cerca[0] = 0; cerca[1] = 0; for (var i = 0u; i < J.golpes; i++) {
    let D = golpes[i]; let ss = dot(D.s.xyz, D.s.xyz); var w = q - D.at.xyz; if (ss > 1e-6) { w -= D.s.xyz * clamp(dot(w, D.s.xyz) / ss, 0, 1); } let e = dot(w, D.n.xyz); let l = select(abs(dot(w, normalize(cross(D.u.xyz, D.n.xyz)))), length(w - D.n.xyz * e), D.u.w < 0);
    // hasta dónde llega: la falda de la abolladura o, si lo que ha dado es ancho y plano como un muro, lo que ha tocado. Quedarse corto deja un escalón
    let toca = select(D.n.w, sqrt(max((2 * D.n.w - D.at.w) * D.at.w, 0)), D.n.w > D.at.w) + .04; if (l < max(.34 + .95 * D.at.w + .35 * min(D.n.w, .6), toca) && e < 1.2) { cerca[i >> 5u] |= 1u << (i & 31u); hay++; }
  }
  if (hay == 0u) { return; }
  let n = unoct(unpack2x16snorm(nuevo[o + 2u])); let t = normalize(select(cross(n, vec3f(1, 0, 0)), cross(n, vec3f(0, 0, 1)), abs(n.z) < .8)); let s = cross(n, t); let f = campo(q); let paso = .018;
  let sitio = movido(q, da); let N = cross(movido(q + t * paso, da) - movido(q - t * paso, da), movido(q + s * paso, da) - movido(q - s * paso, da)); let l = length(N);
  let p = vec3u(round(clamp((sitio - K.lo.xyz) / max(K.size.xyz, vec3f(1e-6)), vec3f(0), vec3f(1)) * 65535)); let frente = sat(.25 + dot(f.rumbo, -n) / max(length(f.rumbo), 1e-4));
  // lo rozado y lo arrugado van en los 12 bits de abajo del cuarto número, que en el Tesla no usa nadie
  let golpe = u32(round(sat(f.roce * frente * 1.15) * 63)) | (u32(round(sat(1 - exp(-3.4 * f.apreton)) * 63)) << 6u);
  doblado[o] = p.x | (p.y << 16u); doblado[o + 1u] = p.z | (golpe << 16u); if (l > 1e-9) { doblado[o + 2u] = pack2x16snorm(oct(N / l)); }
}
