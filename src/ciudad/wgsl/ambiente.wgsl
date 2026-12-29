// Luz suave, cielo y bruma de la ciudad al anochecer. Datos: ciudad/luz.pack (pipeline/ciudad/luz.py). Ocupa el sitio de ambient.wgsl y ends.wgsl de RallyBench y da las mismas funciones, para que el coche, el agua y los reflejos
// funcionen sin cambios. Diferencia: donde el original pide metros de tramo (s, d), aqui se da la posicion x, y del mundo.
//
// Grupo 0:  10 uniform AmbientParams
//           11 volumen de luz     texture_3d  rgb9e5   seis caras +X -X +Y -Y +Z -Z y su media, una encima de otra
//           12 libre
//           13 cielo              texture_2d  rgb9e5   u = rumbo (.5 = norte), v = de 90 grados hacia abajo
//           14 luz del suelo      texture_2d  rgb9e5   irradiancia / pi a ras de suelo
struct AmbientParams {
  vol: vec4f,          // x0, y0, 1 / ancho, 1 / alto del volumen en metros
  suelo: vec4f,        // lo mismo del mapa del suelo
  capas: vec4f,        // capas por cara, 1 / capas en total, grados de arriba del cielo, 1 / grados que cubre
  bruma: vec4f,        // densidad por metro, altura a la que se queda en la mitad, cuanta luz de la calle recoge, libre
}
@group(0) @binding(10) var<uniform> A: AmbientParams;
@group(0) @binding(11) var ambientVolume: texture_3d<f32>;
@group(0) @binding(12) var openMap: texture_2d<f32>;
@group(0) @binding(13) var skyMap: texture_2d<f32>;
@group(0) @binding(14) var groundMap: texture_2d<f32>;

// ---- lo que en el bosque dependia del final del tramo y de sus dos soles
fn world_fold(p: vec3f) -> vec3f { return p; }
fn stage_fold(s: f32) -> f32 { return s; }
fn evening() -> f32 { return 0.0; }
fn sun_glitter() -> f32 { return 1.0; }
fn shot_tone(k: f32) -> f32 { return 1.0; }
fn closed_gain() -> f32 { return 1.0; }
fn haze() -> f32 { return 0.0; }
fn sun_tint() -> vec3f { return vec3f(1, .72, .44); }
fn openness(xy: vec2f) -> f32 { return .7; }

// ---------------------------------------------------------------- luz de los seis lados
struct AmbientCube { xp: vec3f, xn: vec3f, yp: vec3f, yn: vec3f, zp: vec3f, zn: vec3f }
/** Capa (0 .. 7) de una altura sobre la calle: las alturas del volumen crecen un 61 % cada vez. */
fn capa(height: f32) -> f32 { return clamp(1.4556 * log2(max(height, 0.0) + .9) - .1025, 0.0, A.capas.x - 1); }
fn volume_uv(xy: vec2f) -> vec2f { return (xy - A.vol.xy) * A.vol.zw; }
/** xy = lugar en el mundo, height = metros sobre la calle. */
fn ambient_fetch(xy: vec2f, height: f32) -> AmbientCube {
  let uv = volume_uv(xy); let z = (capa(height) + .5) * A.capas.y; let k = A.capas.x * A.capas.y; var c: AmbientCube;
  c.xp = textureSampleLevel(ambientVolume, linearClamp, vec3f(uv, z), 0.0).rgb * F.sky; c.xn = textureSampleLevel(ambientVolume, linearClamp, vec3f(uv, z + k), 0.0).rgb * F.sky; c.yp = textureSampleLevel(ambientVolume, linearClamp, vec3f(uv, z + 2 * k), 0.0).rgb * F.sky;
  c.yn = textureSampleLevel(ambientVolume, linearClamp, vec3f(uv, z + 3 * k), 0.0).rgb * F.sky; c.zp = textureSampleLevel(ambientVolume, linearClamp, vec3f(uv, z + 4 * k), 0.0).rgb * F.sky; c.zn = textureSampleLevel(ambientVolume, linearClamp, vec3f(uv, z + 5 * k), 0.0).rgb * F.sky; return c;
}
/** Media de los seis lados con una sola lectura. */
fn ambient_here(p: vec3f) -> vec3f { return textureSampleLevel(ambientVolume, linearClamp, vec3f(volume_uv(p.xy), (capa(p.z) + .5 + 6 * A.capas.x) * A.capas.y), 0.0).rgb * F.sky; }
/** Irradiancia / pi para la normal n, de Matthew Abides (ambient.wgsl). */
fn ambient_eval(c: AmbientCube, n: vec3f) -> vec3f {
  let p = max(n, vec3f(0)) * n; let m = min(n, vec3f(0)) * n; let e = (n - n * abs(n)) * .5;
  let s = c.xp * p.x + c.xn * m.x + c.yp * p.y + c.yn * m.y + c.zp * p.z + c.zn * m.z; let q = s + (c.xp - c.xn) * e.x + (c.yp - c.yn) * e.y + (c.zp - c.zn) * e.z;
  let y = q - s * .4; return (y + sqrt(y * y + s * s * .09)) * .5 + s * .36459;
}
fn ambient_cube(world: vec3f, xy: vec2f, height: f32, n: vec3f) -> vec3f { return ambient_eval(ambient_fetch(xy, height), n); }
fn ambient_mean(c: AmbientCube) -> vec3f { return (c.xp + c.xn + c.yp + c.yn + c.zp + c.zn) / 6.0; }

// ---------------------------------------------------------------- cielo
fn sky_color(dir: vec3f) -> vec3f {
  let el = asin(clamp(dir.z, -1.0, 1.0)) * 57.29577951; let v = clamp((A.capas.z - el) * A.capas.w, .001, .999); let u = atan2(dir.x, dir.y) * .15915494 + .5;
  return textureSampleLevel(skyMap, linearRepeat, vec2f(u, v), 0.0).rgb * F.sky;
}
fn sky_seen(dir: vec3f) -> vec3f { return sky_color(dir); }

// ---------------------------------------------------------------- bruma
struct Fog { amount: f32, sky: vec3f, sun: vec3f }
/** Bruma fina de ciudad: se ve en las distancias largas y coge la luz de la calle por la que pasa el rayo. eye y p en el mundo. */
fn fog_between(eye: vec3f, p: vec3f) -> Fog {
  let v = p - eye; let len = max(length(v), 1e-4); let dir = v / len; let l = min(len, 1600.0); var f: Fog;
  // espesor: exponencial con la altura, regla de Simpson
  let h = A.bruma.y; let a = p - dir * l; let e0 = exp2(-max(p.z, 0.0) / h); let e1 = exp2(-max(a.z, 0.0) / h); let em = exp2(-max((p.z + a.z) * .5, 0.0) / h); f.amount = 1.0 - exp(-A.bruma.x * l * (e0 + e1 + 4 * em) / 6.0 * F.fog);
  let near = min(l, 260.0); let far = sky_color(normalize(vec3f(dir.xy, max(dir.z, .03)))); let glow = (ambient_here(eye + dir * near * .22) + ambient_here(eye + dir * near * .55) + ambient_here(eye + dir * near * .88)) * (A.bruma.z / 3.0);
  f.sky = mix(glow, max(far * .8, glow * .5), smoothstep(150.0, 900.0, l)); f.sun = vec3f(0); return f;
}
fn fog_apply(color: vec3f, rel: vec3f, shaft: f32) -> vec3f { let f = fog_between(V.cam, V.cam + rel); return mix(color, f.sky, f.amount); }

// ---------------------------------------------------------------- suelo
/** Luz en el suelo, con las sombras de los edificios. */
fn ground_light(xy: vec2f, lod: f32) -> vec3f { return textureSampleLevel(groundMap, linearClamp, (xy - A.suelo.xy) * A.suelo.zw, 0.0).rgb * F.sky; }
/** Los retrovisores solo tienen imagen propia de dia (espejos.ts). */
fn retrovisor(k: i32, q: vec2f) -> vec4f { return vec4f(0); }
