// Cumulos de buen tiempo, pintados de uno en uno en un panorama (nubes.ts). Cada nube es un monton de bolas aplastadas con la base llana, comido por ruido de volumen; se marcha por dentro y en cada paso se mira cuanta nube hay hasta el sol.
//
// Lo que sale (premultiplicado):  rojo = luz del sol   verde = luz del cielo   azul = luz que sube del suelo   alfa = cuanto tapa
// Panorama:  u = rumbo / 360 + .5 (0 = norte, horario)   v = 1 - sqrt(altura / 90)   dos en la misma lamina: el primero del cenit al horizonte, el segundo al reves, horizonte con horizonte
struct U { /** el ojo en el campo de nubes: x, y, z; 1 = segundo panorama */ ojo: vec4f, /** hacia el sol */ sol: vec4f }
struct Nube { /** centro x, y; altura de la base; medio largo, en metros */ c: vec4f, /** coseno y seno del giro; medio ancho y alto, contados en medios largos */ m: vec4f, /** de donde coge el ruido; cuantas bolas */ q: vec4f, /** x, y, z, radio, en medios largos */ b: array<vec4f, 12> }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> N: array<Nube>;
@group(0) @binding(2) var ruido: texture_3d<f32>;
@group(0) @binding(3) var repite: sampler;
const PI = 3.14159265;

struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: u32 }
/** El cuadro del panorama donde cabe la nube. vuelta = 0, -1 o 1: las que cruzan el borde se pintan dos veces. */
@vertex fn v(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> O {
  let k = n / 3u; let vuelta = f32(n % 3u) - 1; let q = N[k]; let c = vec3f(q.c.xy, q.c.z + q.m.w * q.c.w * .5) - u.ojo.xyz; let r = q.c.w * length(vec2f(1.12, q.m.w * .5)); let h = length(c.xy); let d = length(c);
  let el = asin(clamp(c.z / d, -1.0, 1.0)); let de = asin(min(1.0, r / d)); let az = atan2(c.x, c.y); let da = select(PI, asin(min(1.0, r / h)), h > r * 1.02);
  let u0 = (az - da) / (2 * PI) + .5; let u1 = (az + da) / (2 * PI) + .5; let v0 = 1 - sqrt(clamp(el + de, 0.0, PI / 2) / (PI / 2)); let v1 = 1 - sqrt(clamp(el - de, 0.0, PI / 2) / (PI / 2));
  let e = vec2f(f32(i & 1u), f32(i >> 1u)); let arriba = select(v0, 0.0, h < r * 1.02); let uv = vec2f(mix(u0, u1, e.x) + vuelta, mix(arriba, v1, e.y)); var o: O; o.uv = uv; o.k = k;
  let fuera = u1 + vuelta < 0 || u0 + vuelta > 1; o.p = select(vec4f(uv.x * 2 - 1, select(1 - uv.y, uv.y - 1, u.ojo.w > .5), 0, 1), vec4f(2, 2, 2, 1), fuera); return o;
}
@vertex fn todo(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { let q = vec2f(f32(i & 1u), f32(i >> 1u)); return vec4f(q.x * 2 - 1, select(q.y, -q.y, u.ojo.w > .5), 0, 1); }
@fragment fn borra() -> @location(0) vec4f { return vec4f(0); }

/** Medio ancho de la caja donde se marcha: las bolas y el ruido se salen del ancho de la nube, y con la caja justa quedaba cortada en plano por los lados. */
fn medio(k: u32) -> f32 { return min(1.05, N[k].m.z * .60 + .42); }
/** Cuanta nube hay en un punto, 0 .. 1. l = en medios largos desde el centro de la base, ya girado. fino = con los rizos pequenos y las hilachas de alrededor. */
fn densa(k: u32, l: vec3f, fino: bool) -> f32 {
  let lado = length(l.xy / vec2f(1.05, medio(k))); if (l.z < -.08 || lado >= 1) { return 0.0; } let n = u32(N[k].q.w); let R = N[k].c.w; let p = l * R / 1000 + N[k].q.xyz; let a = textureSampleLevel(ruido, repite, p, 0); let o = textureSampleLevel(ruido, repite, p * .83 + vec3f(.37, .11, .71), 0);
  let g = (l + (vec3f(a.r, o.r, o.g) - vec3f(.5, .5, .45)) * vec3f(.62, .62, .22)) * 1.20; var s = 0.0; var v = 0.0;                  // todo deformado por un ruido ancho: sin esto se ven las bolas
  for (var i = 0u; i < n; i++) { let b = N[k].b[i]; let e = (g - b.xyz) * vec3f(1, 1, 1.45); let h = dot(e, e) / (b.w * b.w); let x = 1 - h; if (x > 0) { s += x * x; } let y = 1 - h * .42; if (y > 0) { v += y * y * y; } }
  if (s <= .004 && (!fino || v <= .02)) { return 0.0; }
  let r = textureSampleLevel(ruido, repite, p * 2.3 + a.rbr * .12, 0); var e = .34 * a.g + .28 * r.g + .17; var hilacha = 0.0;
  if (fino) { let q = textureSampleLevel(ruido, repite, p * 5.9 + r.rbr * .16, 0); let z = textureSampleLevel(ruido, repite, p * 13.3 + q.rbr * .10, 0); e = .30 * a.g + .26 * r.g + .28 * q.g + .20 * z.g + .08 * textureSampleLevel(ruido, repite, p * 29.7 + z.rbr * .08, 0).g;
    let h = textureSampleLevel(ruido, repite, p * vec3f(1.7, 3.5, 4.3) + r.rbr * .24 + .4, 0).g; hilacha = smoothstep(.08, 1.1, v) * smoothstep(.45, .90, h * .60 + q.g * .40) * .22 * smoothstep(-.08, .10, l.z + (a.r - .5) * .34); }      // lo que se va deshaciendo alrededor: estirado y medio transparente
  let d = min(s * 1.12, 1.0) * smoothstep(1.0, .78, lado); let x = clamp((d - (1 - e) * (1.36 - .62 * d)) * 2.6 + .02, 0.0, 1.0); return max(x * smoothstep(-.05, .14, l.z + (a.r - .5) * .30), hilacha * .55 * smoothstep(1.0, .70, lado));      // el borde de un cumulo se cierra en pocos metros: con una rampa ancha era algodon
}
fn gira(k: u32, p: vec3f) -> vec3f { let m = N[k].m; return vec3f(p.x * m.x + p.y * m.y, -p.x * m.y + p.y * m.x, p.z); }
fn hg(c: f32, g: f32) -> f32 { return (1 - g * g) / pow(1 + g * g - 2 * g * c, 1.5); }

@fragment fn f(i: O) -> @location(0) vec4f {
  let az = (i.uv.x - .5) * 2 * PI; let el = (1 - i.uv.y) * (1 - i.uv.y) * PI / 2; let dir = vec3f(sin(az) * cos(el), cos(az) * cos(el), sin(el)); let k = i.k; let q = N[k]; let R = q.c.w;
  let o = gira(k, u.ojo.xyz - q.c.xyz) / R; let d = gira(k, dir); let sol = gira(k, u.sol.xyz); let id = 1 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); let t0 = (vec3f(-1.05, -medio(k), -.04) - o) * id; let t1 = (vec3f(1.05, medio(k), q.m.w * 1.12) - o) * id;
  let a = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), max(min(t0.z, t1.z), 0.0)); let b = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z)); if (b <= a) { discard; }
  let P = 84.0; let paso = (b - a) / P; let m = paso * R; let fina = .024 * mix(.24, 1.0, smoothstep(110.0, 420.0, R)) * (.70 + .30 * fract(q.q.x * 7.7)); let c = dot(dir, u.sol.xyz); let fase = .42 * hg(c, .72) + .58 * hg(c, -.12); var T = 1.0; var s = vec3f(0); let azar = fract(52.9829189 * fract(dot(i.p.xy, vec2f(.06711056, .00583715))));
  for (var j = 0.0; j < P; j += 1) {
    let l = o + d * (a + (j + azar) * paso); let n = densa(k, l, true); if (n <= .004) { continue; }
    var luz = 0.0; var antes = 0.0; for (var e = 1.0; e <= 5; e += 1) { let x = .055 * e * e * .9; luz += densa(k, l + sol * (x + antes) * .5, e < 3) * (x - antes); antes = x; }
    let tau = luz * R * .020; let sube = clamp(l.z / q.m.w, 0.0, 1.0); let x = exp(-n * m * fina * mix(.40, 1.0, smoothstep(-.70, .30, dot(l.xy, sol.xy) / max(length(sol.xy), .1) + l.z * 1.2))); let w = T * (1 - x); T *= x;
    let sol_llega = .66 * fase * exp(-tau) + .24 * mix(fase, 1.0, .6) * exp(-tau * .30) + .13 * exp(-tau * .08);
    s += w * vec3f(sol_llega, mix(.50, 1.0, sube) * (1 - .2 * n), mix(1.0, .25, sube) * (1 - .2 * n)); if (T < .012) { break; }
  }
  return vec4f(min(s, vec3f(1)), 1 - T);
}

// ---------------------------------------------------------------- ruido
@group(0) @binding(0) var sale: texture_storage_3d<rgba8unorm, write>;
fn azar3(p: vec3i, lado: i32) -> vec3f { let q = vec3u(((p % lado) + lado) % lado) + vec3u(u32(lado) * 131u, 17u, 71u); var x = (q.x * 1597334673u) ^ (q.y * 3812015801u) ^ (q.z * 2798796415u); x ^= x >> 15u; x *= 2246822519u; x ^= x >> 13u; return vec3f(f32(x & 1023u), f32((x >> 10u) & 1023u), f32((x >> 20u) & 1023u)) / 1023; }
/** Bultos: 1 en el centro de cada celda, 0 en las juntas. */
fn bultos(p: vec3f, lado: i32) -> f32 { let q = p * f32(lado); let c = vec3i(floor(q)); let f = q - floor(q); var d = 9.0; for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let g = vec3i(x, y, z); let e = vec3f(g) + azar3(c + g, lado) - f; d = min(d, dot(e, e)); } } } return clamp(1 - sqrt(d) * 1.05, 0.0, 1.0); }
fn liso(p: vec3f, lado: i32) -> f32 { let q = p * f32(lado); let c = vec3i(floor(q)); let f = q - floor(q); let w = f * f * (3 - 2 * f); var s = 0.0; for (var i = 0; i < 8; i++) { let g = vec3i(i & 1, (i >> 1u) & 1, i >> 2u); let e = mix(1 - w, w, vec3f(g)); s += azar3(c + g, lado).x * e.x * e.y * e.z; } return s; }
@compute @workgroup_size(4, 4, 4) fn hace(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + .5) / vec3f(textureDimensions(sale)); let g = bultos(p, 5) * .55 + bultos(p, 11) * .29 + bultos(p, 22) * .16; let b = bultos(p, 16) * .6 + bultos(p, 32) * .4;
  textureStore(sale, id, vec4f(liso(p, 5) * .5 + liso(p, 10) * .3 + liso(p, 20) * .2, clamp(g * 1.7 - .12, 0.0, 1.0), clamp(b * 1.6 - .1, 0.0, 1.0), 1));
}
