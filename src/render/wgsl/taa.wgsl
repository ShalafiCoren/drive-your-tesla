// Temporal anti-aliasing of the world layer, with upscaling: the history has the size of the output.
//
// El coche está quieto en la imagen y el fondo corre. En un punto que el coche tapa a medias, una media de trece imágenes guarda el fondo de hace un rato, y el borde sale dentado. Por eso esos puntos guardan solo el color
// del coche y, aparte, cuánto tapa; el fondo de ahora se pone detrás al desenfocar (motion.wgsl).
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var depth: texture_depth_2d;
@group(1) @binding(2) var history: texture_2d<f32>;
struct T { reset: f32, sharp: f32, outSize: vec2f, carStep: mat4x4f }       // carStep: position relative to the camera now -> relative to the camera of the last frame, for things that move with the car
@group(1) @binding(3) var<uniform> P: T;
@group(1) @binding(4) var cover: texture_2d<f32>;                          // how much of each point the car covered in the last picture

fn ycc(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(.25, .5, .25)), c.r - c.b, dot(c, vec3f(-.5, 1, -.5))); }
fn rgb(c: vec3f) -> vec3f { let t = c.x - c.z * .5; return vec3f(t + c.y * .5, c.x + c.z * .5, t - c.y * .5); }

/** Catmull-Rom with five bilinear reads. */
fn history_at(uv: vec2f, size: vec2f) -> vec4f {
  let p = uv * size; let c = floor(p - .5) + .5; let f = p - c; let w0 = f * (-.5 + f * (1 - .5 * f)); let w1 = 1 + f * f * (-2.5 + 1.5 * f); let w2 = f * (.5 + f * (2 - 1.5 * f)); let w3 = f * f * (-.5 + .5 * f);
  let w12 = w1 + w2; let t0 = (c - 1) / size; let t3 = (c + 2) / size; let t12 = (c + w2 / w12) / size;
  var s = textureSampleLevel(history, linearClamp, vec2f(t12.x, t0.y), 0) * (w12.x * w0.y); s += textureSampleLevel(history, linearClamp, vec2f(t0.x, t12.y), 0) * (w0.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t12.x, t12.y), 0) * (w12.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t3.x, t12.y), 0) * (w3.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t12.x, t3.y), 0) * (w12.x * w3.y);
  return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}

/** Where was the thing at this pixel one frame ago? xy = its way through the picture (uv), z = distance, w = 1 when it was in front of the camera. */
fn way(p: vec2i, z: f32, size: vec2f, car: bool) -> vec4f {
  let rel = rel_from_depth((vec2f(p) + .5) / size, max(z, 1e-7)); let prev = select(rel + V.camStep, (P.carStep * vec4f(rel, 1)).xyz, car);
  let c0 = V.viewProjStill * vec4f(rel, 1); let c1 = V.prevViewProj * vec4f(prev, 1); return vec4f((vec2f(c0.x, -c0.y) / c0.w - vec2f(c1.x, -c1.y) / max(c1.w, 1e-4)) * .5, length(rel), select(0.0, 1.0, c1.w > 0));
}

struct Out { @location(0) color: vec4f, @location(1) motion: vec4f, @location(2) cover: vec4f }        // motion: way of the pixel since the last frame in uv, distance, how much of it the car covers
@fragment fn taa(i: FsOut) -> Out {
  let size = V.size.xy; let at = (i.uv + V.jitter.xy) * size; let base = vec2i(floor(at)); let hi = vec2i(size) - 1;
  // world (0) and car (1) apart. Cada suma con su nombre y no en una lista: elegir el sitio de una lista en cada lectura hacía que una Intel tardase tres veces más en todo esto
  var s0 = vec3f(0); var s1 = vec3f(0); var a0 = vec3f(0); var a1 = vec3f(0); var b0 = vec3f(0); var b1 = vec3f(0); var l0 = vec3f(1e9); var l1 = vec3f(1e9); var u0 = vec3f(-1e9); var u1 = vec3f(-1e9); var ws = vec2f(0); var n = vec2f(0); var zn = vec2f(-1); var z0 = base; var z1 = base; var luz = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let p = clamp(base + vec2i(x, y), vec2i(0), hi); let c = textureLoad(color, p, 0); if (c.a <= 0) { continue; } luz += select(0.0, 1.0, abs(c.a - .74) < .003);
    let q = ycc(squash(max(c.rgb, vec3f(0)))); let d = vec2f(p) + .5 - at; let w = exp(-dot(d, d) * P.sharp); let z = textureLoad(depth, p, 0);
    if (c.a < .75) { s1 += q * w; ws.y += w; a1 += q; b1 += q * q; n.y += 1; l1 = min(l1, q); u1 = max(u1, q); if (z > zn.y) { zn.y = z; z1 = p; } }
    else { s0 += q * w; ws.x += w; a0 += q; b0 += q * q; n.x += 1; l0 = min(l0, q); u0 = max(u0, q); if (z > zn.x) { zn.x = z; z0 = p; } }
  } }
  var o: Out; if (n.x + n.y < .5) { o.color = vec4f(0); o.motion = vec4f(0); o.cover = vec4f(0); return o; }
  let both = n.y > .5 && n.x > .5; let inside = P.reset < .5;
  // cuánto tapa el coche, media de las últimas imágenes en el mismo sitio del coche. Si lo que se cruza va por delante de él, el filo es de eso y corre: vale solo la imagen de ahora
  var tapa = 0.0; if (n.y > .5) {
    tapa = ws.y / (ws.x + ws.y); let c = way(z1, zn.y, size, true); let at0 = i.uv - c.xy;
    if (inside && c.w > 0 && all(at0 > vec2f(0)) && all(at0 < vec2f(1))) { let antes = textureSampleLevel(cover, linearClamp, at0, 0).r; if (both) { tapa = select(mix(antes, tapa, .075), tapa, antes < .01 || zn.x > zn.y); } else { tapa = max(mix(antes, 1, .075), .85); } }
  }
  let k = tapa > .03 || n.x < .5; let edge = both && k;     // de quién es el color que se guarda: tapado menos de un 3 %, del mundo
  let cuantos = select(n.x, n.y, k); let now = select(s0, s1, k) / max(select(ws.x, ws.y, k), 1e-5); let mean = select(a0, a1, k) / cuantos; let dev = sqrt(max(select(b0, b1, k) / cuantos - mean * mean, vec3f(0)));
  let m = way(select(z0, z1, k), select(zn.x, zn.y, k), size, k); let back = i.uv - m.xy; var a = 1.0; var h = now;
  if (inside && all(back > vec2f(0)) && all(back < vec2f(1)) && m.w > 0) {
    let old = history_at(back, P.outSize);
    if (old.a > .02) {
      let px = length(m.xy * P.outSize); let g = mix(1.35, 1.0, sat(px / 24)); let q = ycc(squash(max(old.rgb / old.a, vec3f(0)))); let e = max(dev * g, vec3f(select(1e-4, .006, edge))); let r = (q - mean) / e; let s = max(abs(r.x), max(abs(r.y), abs(r.z))); h = select(q, mean + (q - mean) / s, s > 1); if (!edge) { h = clamp(h, select(l0, l1, k), select(u0, u1, k)); }
      a = mix(.075, .2, sat(px / 40)); if (luz > 4.5) { a = .6; }          // la pantalla del coche: sus cifras cambian de golpe, y con más historia se ve la de antes debajo de la nueva
    }
  }
  o.color = vec4f(max(unsquash(rgb(mix(h, now, a))), vec3f(0)), 1); o.cover = vec4f(tapa); o.motion = vec4f(m.xyz, select(0.0, tapa, k));
  if (edge && tapa < .985) { o.motion = vec4f(way(z0, zn.x, size, false).xyz, tapa); } return o;
}
