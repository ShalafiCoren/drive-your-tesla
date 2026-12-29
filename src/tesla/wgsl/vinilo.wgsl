// Prepara el dibujo del vinilo al ponerlo (src/tesla/pintura.ts): lo amplía al doble siguiendo los bordes, afila las líneas y hace los niveles pequeños. Colores ya multiplicados por el alfa, guardados con la curva sRGB.
@group(0) @binding(0) var de: texture_2d<f32>;
@group(0) @binding(1) var a: texture_storage_2d<rgba8unorm, write>;
fn lin(c: vec3f) -> vec3f { return select(pow((c + .055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(.04045)); }
fn enc(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(0)), vec3f(1 / 2.4)) - .055, c * 12.92, c <= vec3f(.0031308)); }
fn lee(p: vec2i) -> vec4f { return textureLoad(de, clamp(p, vec2i(0), vec2i(textureDimensions(de)) - 1), 0); }
fn claro(c: vec4f) -> f32 { return dot(c, vec4f(.30, .59, .11, .5)); }

/** La imagen tal como viene a un tamaño que sea potencia de dos, con el color multiplicado por el alfa. */
@compute @workgroup_size(8, 8) fn entra(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(a); if (any(id.xy >= n)) { return; } let s = vec2f(textureDimensions(de)) / vec2f(n); let q = (vec2f(id.xy) + .5) * s; var c = vec4f(0);
  if (all(s == vec2f(1))) { let t = lee(vec2i(id.xy)); c = vec4f(lin(t.rgb) * t.a, t.a); }
  else { let k = vec2i(max(ceil(s), vec2f(1))) * 2; for (var y = 0; y < k.y; y++) { for (var x = 0; x < k.x; x++) { let p = q + (vec2f(vec2i(x, y)) + .5 - vec2f(k) * .5) / vec2f(k) * s - .5; let f = floor(p); let w = p - f; let i = vec2i(f); for (var j = 0; j < 4; j++) { let o = vec2i(j & 1, j >> 1); let t = lee(i + o); let g = mix(1 - w, w, vec2f(o)); c += vec4f(lin(t.rgb) * t.a, t.a) * g.x * g.y; } } } c /= f32(k.x * k.y); }
  textureStore(a, id.xy, vec4f(enc(c.rgb), c.a));
}

// ---- al doble: interpolación cúbica a lo largo del borde (DCCI, Zhou y Shen 2012). Primero los puntos en diagonal, luego los que quedan
fn cubica(p: vec4f, q: vec4f, r: vec4f, s: vec4f) -> vec4f { return clamp((9 * (q + r) - p - s) / 16, min(q, r) - .02, max(q, r) + .02); }
fn elige(d1: f32, d2: f32, p1: vec4f, p2: vec4f) -> vec4f {               // d = cuánto cambia el dibujo en esa dirección (de 0 a 255 por paso); gana la que menos
  if ((1 + d1) > 1.15 * (1 + d2)) { return p2; } if ((1 + d2) > 1.15 * (1 + d1)) { return p1; }
  let w1 = 1 / (1 + pow(d1, 5.0)); let w2 = 1 / (1 + pow(d2, 5.0)); return (p1 * w1 + p2 * w2) / max(w1 + w2, 1e-30);
}
@compute @workgroup_size(8, 8) fn diagonales(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(a))) { return; } let i = vec2i(id.xy); let b = i >> vec2u(1);
  if (all((i & vec2i(1)) == vec2i(0))) { textureStore(a, i, lee(b)); return; }
  if (any((i & vec2i(1)) == vec2i(0))) { textureStore(a, i, vec4f(0)); return; }
  var c: array<array<vec4f, 4>, 4>; var l: array<array<f32, 4>, 4>; for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) { let t = lee(b + vec2i(x - 1, y - 1)); c[y][x] = t; l[y][x] = claro(t) * 255; } }
  var d1 = 0.0; var d2 = 0.0; for (var y = 0; y < 3; y++) { for (var x = 0; x < 3; x++) { d1 += abs(l[y][x + 1] - l[y + 1][x]); d2 += abs(l[y][x] - l[y + 1][x + 1]); } }
  textureStore(a, i, elige(d1, d2, cubica(c[0][3], c[1][2], c[2][1], c[3][0]), cubica(c[0][0], c[1][1], c[2][2], c[3][3])));
}
@compute @workgroup_size(8, 8) fn rectas(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(a))) { return; } let i = vec2i(id.xy); let k = i & vec2i(1); if (k.x == k.y) { textureStore(a, i, lee(i)); return; }
  // los vecinos conocidos están a los lados, arriba y abajo y en un rombo alrededor
  var h = 0.0; var v = 0.0;
  for (var y = -2; y <= 2; y++) { for (var x = -3; x <= 1; x++) { if (((x + y) & 1) != 0 && abs(y) + abs(x + 1) <= 3) { h += abs(claro(lee(i + vec2i(x, y))) - claro(lee(i + vec2i(x + 2, y)))) * 255; } } }
  for (var x = -2; x <= 2; x++) { for (var y = -3; y <= 1; y++) { if (((x + y) & 1) != 0 && abs(x) + abs(y + 1) <= 3) { v += abs(claro(lee(i + vec2i(x, y))) - claro(lee(i + vec2i(x, y + 2)))) * 255; } } }
  textureStore(a, i, elige(h, v, cubica(lee(i - vec2i(3, 0)), lee(i - vec2i(1, 0)), lee(i + vec2i(1, 0)), lee(i + vec2i(3, 0))), cubica(lee(i - vec2i(0, 3)), lee(i - vec2i(0, 1)), lee(i + vec2i(0, 1)), lee(i + vec2i(0, 3)))));
}

/** Los dibujos están hechos en la plantilla de un coche; aquí pasan a la de otro. mapa = para cada punto de esta plantilla, su sitio en aquella (pipeline/tesla/traspaso.py); 0, 0 = ahí no hay chapa. Se mezclan los vecinos solo si caen juntos: en la raya entre dos piezas, cada punto coge la suya. */
@group(0) @binding(2) var mapa: texture_2d<u32>;
@compute @workgroup_size(8, 8) fn traspasa(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(a); if (any(id.xy >= n)) { return; } let N = vec2f(textureDimensions(mapa)); let q = (vec2f(id.xy) + .5) * N / vec2f(n) - .5; let f = floor(q); let w = q - f; var s: array<vec2f, 4>; var g: array<f32, 4>; var mejor = 0u;
  for (var k = 0u; k < 4u; k++) { let o = vec2f(f32(k & 1u), f32(k >> 1u)); let t = textureLoad(mapa, vec2i(clamp(f + o, vec2f(0), N - 1)), 0).xy; let m = mix(1 - w, w, o); s[k] = vec2f(t) / 65535; g[k] = select(m.x * m.y + 1e-4, 0, all(t == vec2u(0))); if (g[k] > g[mejor]) { mejor = k; } }
  if (g[mejor] <= 0) { textureStore(a, id.xy, vec4f(0)); return; } var p = vec2f(0); var suma = 0.0; for (var k = 0u; k < 4u; k++) { if (all(abs(s[k] - s[mejor]) < vec2f(.003))) { p += s[k] * g[k]; suma += g[k]; } }
  let c = p / suma * vec2f(textureDimensions(de)) - .5; let e = floor(c); let r = c - e; let i = vec2i(e); textureStore(a, id.xy, mix(mix(lee(i), lee(i + vec2i(1, 0)), r.x), mix(lee(i + vec2i(0, 1)), lee(i + vec2i(1, 1)), r.x), r.y));
}

/** Al ampliar, un borde de un punto pasa a medir cuatro. Aquí se estrecha: cada punto coge su color un poco más lejos del borde, sin halos. */
fn fuerza(p: vec2i) -> f32 { let x = claro(lee(p + vec2i(2, 0))) - claro(lee(p - vec2i(2, 0))); let y = claro(lee(p + vec2i(0, 2))) - claro(lee(p - vec2i(0, 2))); return min(sqrt(x * x + y * y), .5); }
@compute @workgroup_size(8, 8) fn afila(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(a))) { return; } let i = vec2i(id.xy); var g = vec2f(0);
  for (var k = -1; k <= 1; k++) { g += vec2f(fuerza(i + vec2i(2, k * 2)) - fuerza(i + vec2i(-2, k * 2)), fuerza(i + vec2i(k * 2, 2)) - fuerza(i + vec2i(k * 2, -2))); }
  let q = vec2f(i) - clamp(g * 2.4, vec2f(-1.6), vec2f(1.6)); let f = floor(q); let w = q - f; let p = vec2i(f);
  textureStore(a, i, mix(mix(lee(p), lee(p + vec2i(1, 0)), w.x), mix(lee(p + vec2i(0, 1)), lee(p + vec2i(1, 1)), w.x), w.y));
}
@compute @workgroup_size(8, 8) fn nivel(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(a))) { return; } let p = vec2i(id.xy) * 2; var s = vec4f(0); for (var k = 0; k < 4; k++) { let c = lee(p + vec2i(k & 1, k >> 1)); s += vec4f(lin(c.rgb), c.a) * .25; } textureStore(a, id.xy, vec4f(enc(s.rgb), s.a));
}
