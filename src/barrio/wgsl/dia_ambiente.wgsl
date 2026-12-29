// Luz de alrededor, cielo y bruma de un dia despejado en la costa. Los numeros los pone dia.ts; el cielo lo calcula cielo.ts. Ocupa el sitio de ciudad/wgsl/ambiente.wgsl y da las mismas funciones con las mismas firmas, asi que el
// coche, los cristales y los reflejos no se enteran del cambio. Nada va calculado por sitio: la luz sale del cielo entero, de lo que devuelven el suelo y las paredes al sol, y de cuanto cielo ve cada sitio.
//
// Grupo 0:  10 uniform AmbientParams
//           11 retrovisores: 3d de un piso (espejos.ts)
//           12 mapa del suelo, 1 m por punto (tu-barrio/mundo/haz_cielo.py): rojo = cielo que ve, verde = pinocha, azul = altura. Se repite: el punto (x, y) cae en xy * A.abierto.xy sin parte entera. Sin mapa vale A.abierto.w
//           13 cielo            texture_2d  u = rumbo desde el sol (0 = hacia el, 1 = de espaldas), v = 1 - sqrt(altura / 90): cenit arriba, horizonte abajo. Dos, uno encima de otro (sky_map)
//           14 nubes: dos panoramas, uno encima de otro (nubes.ts, nubes.wgsl)
struct AmbientParams {
  campo: array<vec4f, 6>,          // irradiancia / pi de las caras +X -X +Y -Y +Z -Z donde se ve todo el cielo
  cerrado: array<vec4f, 6>,        // lo mismo donde no se ve nada de cielo: portal, fondo de patio
  sol: vec4f,                      // hacia el sol en el plano (x, y); ancho y alto del mapa del cielo
  abierto: vec4f,                  // 1 / metros que cubre el mapa (x, y), 1 = hay mapa, lo que vale cuando no lo hay
  bruma: vec4f,                    // por metro a ras de suelo, metros a los que se queda en la mitad, tope de metros; altura del suelo donde el azul del mapa vale 0
  tinte: vec4f,                    // color de la bruma cercana respecto a la del horizonte: el aire de cerca es mas azul; w = metros que abarca el azul del mapa
  lejos: vec4f,                    // lo que se ve por debajo del horizonte donde ya no hay mundo: tierra y mar con calima
  nubes_va: vec4f,                 // metros que se ha movido todo desde que se pinto cada panorama de nubes (x, y del primero; x, y del segundo)
  nubes: vec4f,                    // parte del segundo panorama, altura media de las nubes, 1 = hay; 1 = los retrovisores tienen imagen
  mapa: vec4f,                     // donde empieza el mapa del suelo (x, y), en veces lo que mide: fuera de ahi se repite y no vale; 1 = se sabe donde empieza
}
@group(0) @binding(10) var<uniform> A: AmbientParams;
@group(0) @binding(11) var ambientVolume: texture_3d<f32>;
@group(0) @binding(12) var openMap: texture_2d<f32>;
@group(0) @binding(13) var skyMap: texture_2d<f32>;
@group(0) @binding(14) var nubesMap: texture_2d<f32>;

// ---- lo que en el bosque de RallyBench dependia del final del tramo y de sus dos soles
fn world_fold(p: vec3f) -> vec3f { return p; }
fn stage_fold(s: f32) -> f32 { return s; }
fn evening() -> f32 { return 0.0; }
fn sun_glitter() -> f32 { return 1.0; }
fn shot_tone(k: f32) -> f32 { return 1.0; }
fn closed_gain() -> f32 { return 1.0; }
fn haze() -> f32 { return 0.0; }
fn sun_tint() -> vec3f { return vec3f(1, .93, .84); }

// ---------------------------------------------------------------- luz de los seis lados
struct AmbientCube { xp: vec3f, xn: vec3f, yp: vec3f, yn: vec3f, zp: vec3f, zn: vec3f }
/** El mapa del suelo en un sitio: cielo que ve, pinocha que hay, y altura del suelo en metros. */
fn mapa_suelo(xy: vec2f) -> vec3f { if (A.abierto.z <= 0) { return vec3f(A.abierto.w, 0, 0); } let m = textureSampleLevel(openMap, linearRepeat, xy * A.abierto.xy, 0.0); let q = xy * A.abierto.xy - A.mapa.xy; let b = min(q, 1 - q) / A.abierto.xy; let fuera = A.mapa.z * (1 - smoothstep(0.0, 14.0, min(b.x, b.y))); return vec3f(mix(m.rg, vec2f(1, 0), fuera), A.bruma.w + m.b * A.tinte.w); }      // mas alla del mapa, campo abierto: antes leia la sombra de otro sitio
/** Cuanto cielo ve el suelo en un sitio, 0 .. 1. */
fn openness(xy: vec2f) -> f32 { return mapa_suelo(xy).x; }
/** Lo mismo a cierta altura: por encima de los tejados se ve todo. height = altura del mundo (o metros sobre la calle, si son pocos: da lo mismo que a ras de suelo). */
fn open_at(xy: vec2f, height: f32) -> f32 { let m = mapa_suelo(xy); return mix(m.x, 1.0, smoothstep(2.2, 9.0, height - m.z)); }
/** xy = lugar en el mundo, height = altura en el mundo. */
fn ambient_fetch(xy: vec2f, height: f32) -> AmbientCube {
  let t = open_at(xy, height); var c: AmbientCube; c.xp = mix(A.cerrado[0].rgb, A.campo[0].rgb, t) * F.sky; c.xn = mix(A.cerrado[1].rgb, A.campo[1].rgb, t) * F.sky; c.yp = mix(A.cerrado[2].rgb, A.campo[2].rgb, t) * F.sky;
  c.yn = mix(A.cerrado[3].rgb, A.campo[3].rgb, t) * F.sky; c.zp = mix(A.cerrado[4].rgb, A.campo[4].rgb, t) * F.sky; c.zn = mix(A.cerrado[5].rgb, A.campo[5].rgb, t) * F.sky; return c;
}
/** Irradiancia / pi para la normal n, de Matthew Abides (ambient.wgsl). */
fn ambient_eval(c: AmbientCube, n: vec3f) -> vec3f {
  let p = max(n, vec3f(0)) * n; let m = min(n, vec3f(0)) * n; let e = (n - n * abs(n)) * .5;
  let s = c.xp * p.x + c.xn * m.x + c.yp * p.y + c.yn * m.y + c.zp * p.z + c.zn * m.z; let q = s + (c.xp - c.xn) * e.x + (c.yp - c.yn) * e.y + (c.zp - c.zn) * e.z;
  let y = q - s * .4; return (y + sqrt(y * y + s * s * .09)) * .5 + s * .36459;
}
fn ambient_cube(world: vec3f, xy: vec2f, height: f32, n: vec3f) -> vec3f { return ambient_eval(ambient_fetch(xy, height), n); }
fn ambient_mean(c: AmbientCube) -> vec3f { return (c.xp + c.xn + c.yp + c.yn + c.zp + c.zn) / 6.0; }
/** Media de los seis lados. */
fn ambient_here(p: vec3f) -> vec3f { return ambient_mean(ambient_fetch(p.xy, p.z)); }

// ---------------------------------------------------------------- cielo
fn sky_map(dir: vec3f) -> vec3f {
  let l = max(length(dir.xy), 1e-5); let x = acos(clamp(dot(dir.xy, A.sol.xy) / l, -1.0, 1.0)) * .31830989; let y = 1 - sqrt(asin(clamp(dir.z, 0.0, 1.0)) * .63661977);
  let q = vec2f(x, y) * (A.sol.zw - 1) + .5 + vec2f(0, select(0.0, A.sol.w, V.kind == 2));                       // dos mapas: el que se ve, con el azul de las fotos, y el de las cuentas para el cubo del coche, que es la luz que entra por las ventanas
  return textureSampleLevel(skyMap, linearClamp, q / vec2f(A.sol.z, A.sol.w * 2), 0.0).rgb * F.sky;
}
fn azar_n(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn grano_n(p: vec2f) -> f32 { let i = floor(p); let f = p - i; let w = f * f * (3 - 2 * f); return mix(mix(azar_n(i), azar_n(i + vec2f(1, 0)), w.x), mix(azar_n(i + vec2f(0, 1)), azar_n(i + vec2f(1, 1)), w.x), w.y); }
/** Un panorama de nubes, mirado desde donde estamos ahora: se busca donde caia ese trozo de cielo cuando se pinto. */
fn nubes_en(dir: vec3f, va: vec2f, segundo: bool, lod: f32) -> vec4f {
  let h = A.nubes.y; let d = normalize(vec3f(dir.xy * (h / dir.z) + va, h)); let v = 1 - sqrt(asin(clamp(d.z, 0.0, 1.0)) * .63661977);
  let u = atan2(d.x, d.y) * .15915494 + .5; var n = textureSampleLevel(nubesMap, linearRepeat, vec2f(u, select(v * .5, 1 - v * .5, segundo)), lod);
  if (lod <= 0 && n.a > .015 && n.a < .985) {                                  // el panorama tiene la mitad de puntos que la pantalla: el borde se recorta aqui, con rizos mas pequenos que uno suyo
    let q = vec2f(u * 8192, v * 1536); let g = grano_n(q * .30) * .50 + grano_n(q * .72 + 17.3) * .32 + grano_n(q * 1.7 + 5.1) * .18; let vago = textureSampleLevel(nubesMap, linearRepeat, vec2f(u, select(v * .5, 1 - v * .5, segundo)), 3.0).a; let borde = smoothstep(.03, .20, abs(n.a - vago)); let a = smoothstep(.16, .80, n.a + (g - .5) * .50 * min(1, n.a * 4)); n *= mix(1, a / n.a, .75 * borde);      // solo en el borde: dentro de una nube fina, los rizos eran motas
  }
  return n;
}
/** Pone las nubes sobre el cielo c. */
fn con_nubes(c: vec3f, dir: vec3f, lod: f32) -> vec3f {
  if (A.nubes.z <= 0 || dir.z < .035) { return c; } var n = vec4f(0); let w = A.nubes.x; if (w < 1) { n += nubes_en(dir, A.nubes_va.xy, false, lod) * (1 - w); } if (w > 0) { n += nubes_en(dir, A.nubes_va.zw, true, lod) * w; }
  if (n.a < .002) { return c; } let aire = exp(-A.bruma.x * 720 / dir.z) * smoothstep(.035, .09, dir.z); let luz = n.r * mix(F.sunColor, vec3f(lum(F.sunColor)), .6) * F.sun * .60 + (n.g * A.campo[4].rgb * .95 + n.b * lum(A.campo[5].rgb) * vec3f(.62, .66, .70)) * F.sky;
  return c * (1 - n.a * aire) + luz * aire;
}
/** El cielo sin el disco del sol: es lo que alumbra y lo que se refleja. Por debajo del horizonte, tierra y mar lejanos. */
fn sky_color(dir: vec3f) -> vec3f { let c = sky_map(dir); if (dir.z >= 0) { return con_nubes(c, dir, 1.5); } return mix(c, A.lejos.rgb * F.sky, smoothstep(0.0, -.09, dir.z)); }
/** Lo que ve la camara: con el sol. En los reflejos no va, porque alli el sol lo pone cada material. */
fn sky_seen(dir: vec3f) -> vec3f {
  if (V.kind != 0) { return sky_color(dir); } var c = sky_map(dir); if (dir.z >= 0) { c = con_nubes(c, dir, 0.0); } else { c = sky_color(dir); } if (F.sun <= 0 || dot(dir, F.sunDir) < .99) { return c; }
  let r = length(cross(dir, F.sunDir)) / .00465; if (r > 14) { return c; } let disco = smoothstep(1.08, .92, r) * (.45 + .55 * sqrt(max(1 - r * r, 0.0)));
  return c + F.sunColor * F.sun * (30 * disco + .9 * exp(-r * .42));                     // el disco de verdad es mil veces mas claro: el revelado lo quema igual
}

// ---------------------------------------------------------------- bruma
struct Fog { amount: f32, sky: vec3f, sun: vec3f }
/** Calima: se come lo lejano hacia el color del horizonte en esa direccion. eye y p en el mundo. */
fn fog_between(eye: vec3f, p: vec3f) -> Fog {
  let v = p - eye; let len = max(length(v), 1e-4); let dir = v / len; let l = min(len, A.bruma.z); var f: Fog; let h = A.bruma.y;
  f.amount = 1.0 - exp(-A.bruma.x * l * F.fog * .5 * (exp2(-max(p.z, 0.0) / h) + exp2(-max(eye.z, 0.0) / h)));
  f.sky = sky_map(normalize(vec3f(dir.xy, clamp(dir.z, .015, .5)))) * mix(A.tinte.rgb, vec3f(1), f.amount); f.sun = vec3f(0); return f;
}
fn fog_apply(color: vec3f, rel: vec3f, shaft: f32) -> vec3f { let f = fog_between(V.cam, V.cam + rel); return mix(color, f.sky, f.amount); }

// ---------------------------------------------------------------- suelo
/** Luz del cielo y de las paredes en el suelo (irradiancia / pi). El sol va aparte, con sun_visible_ground. */
fn ground_light(xy: vec2f, lod: f32) -> vec3f { return mix(A.cerrado[4].rgb, A.campo[4].rgb, openness(xy)) * F.sky; }
// ---------------------------------------------------------------- manchas del campo, las mismas para la hierba y para el suelo que tiene debajo
/** Ruido suave, 0 .. 1, con dibujos de una unidad. */
fn manchas(p: vec2f) -> f32 { let i = vec2i(floor(p)); let f = p - floor(p); let w = f * f * (3 - 2 * f); var s = 0.0; for (var k = 0; k < 4; k++) { let g = vec2i(k & 1, k >> 1u); let e = mix(1 - w, w, vec2f(g)); let c = i + g; s += hash1((bitcast<u32>(c.x) * 1597334677u) ^ (bitcast<u32>(c.y) * 3812015801u)) * e.x * e.y; } return s; }
/** Lo seco que esta el campo: 1 = paja, 0 = hierbajos verdes. */
fn seco(xy: vec2f) -> f32 { return smoothstep(.36, .62, manchas(xy * .09) * .55 + manchas(xy * .37 + 17) * .45 + .06); }
// ---------------------------------------------------------------- retrovisores
/** Lo que se ve por un espejo del coche: k = 0 el de dentro, 1 el izquierdo, 2 el derecho; q = 0 .. 1 en su cuadro. w = 0: no hay imagen (desde fuera). */
fn retrovisor(k: i32, q: vec2f) -> vec4f {
  if (A.nubes.w <= 0) { return vec4f(0); } let c = array<vec4f, 3>(vec4f(0, 0, 1024, 264), vec4f(1024, 0, 512, 408), vec4f(1536, 0, 512, 408))[k];
  var o = vec4f(0); for (var i = 0; i < 4; i++) { let p = q * c.zw + vec2f(f32(i & 1), f32(i >> 1)) * 1.5 - .75; o += .25 * textureSampleLevel(ambientVolume, linearClamp, vec3f((clamp(p, vec2f(.6), c.zw - .6) + c.xy) / vec2f(2048, 408), .5), 0.0); }        // cuatro lecturas: en pantalla caben unos dos puntos de la imagen en cada uno
  return o;
}
