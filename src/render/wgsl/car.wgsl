// The car: vertices, light, materials. Needs car_common in front of it.
struct SetU { prt: array<vec4f, 6>, ind: array<vec4f, 6>, fill: f32, emit: f32, inside: f32, plain: f32, morphFirst: u32, morphCount: u32, morphScale: f32, morphAngles: u32, gripFirst: u32, gripCount: u32, luz: f32, chapa: u32, piloto: f32 }          // luz: mayor que 0 = luz cocinada por punto (Tesla), lo que vale el 255; chapa: cuántos puntos llevan sitio en la plantilla; piloto: 1 = el conductor sentado en el Tesla
@group(2) @binding(0) var tBase: texture_2d<f32>;
@group(2) @binding(1) var tNrm: texture_2d<f32>;
@group(2) @binding(2) var tOrm: texture_2d<f32>;
@group(2) @binding(3) var tPrt: texture_2d_array<f32>;
@group(2) @binding(4) var tInd: texture_2d_array<f32>;
@group(2) @binding(5) var tEmit: texture_2d<f32>;
@group(2) @binding(6) var tFill: texture_2d<f32>;
@group(2) @binding(7) var<uniform> U: SetU;
@group(2) @binding(8) var<storage, read> morphPos: array<vec2u>;
@group(2) @binding(9) var<storage, read> morphNrm: array<u32>;
// ---- Tesla (pipeline/tesla): luz por punto, plantilla del vinilo y pintura
@group(2) @binding(10) var<storage, read> luz: array<u32>;                 // 9 palabras por punto: 24 bytes de luz que llega desde cada dirección, sqrt(T / U.luz), y 24 medios bytes con lo que se ve del mundo hacia cada una
@group(2) @binding(11) var<storage, read> uv1: array<u32>;                 // sitio en la plantilla, dos unorm16
@group(2) @binding(12) var tVinilo: texture_2d<f32>;                       // color ya multiplicado por el alfa
@group(2) @binding(13) var sVinilo: sampler;
struct Pintura { color: vec3f, metal: f32, vinilo: vec4f, hay: f32, gotas: f32, barro: f32, gana: f32, relleno: f32, hasta: f32, farola: array<vec4f, 2> }       // vinilo: rugosidad, laca, rugosidad de la laca, perla; farola: las dos más cercanas, sitio en el espacio del coche y fuerza (src/tesla/farolas.ts)
@group(2) @binding(14) var<uniform> P: Pintura;

struct CarIn { @builtin(vertex_index) vi: u32, @builtin(instance_index) id: u32, @location(0) pos: vec4f, @location(1) nrm: vec2f, @location(2) tan: vec4f, @location(3) uv: vec2f }
struct CarOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) tangent: vec4f, @location(3) uv: vec2f, @location(4) @interpolate(flat) id: u32, @location(5) rel: vec3f, @location(6) was: vec3f, @location(7) soft: vec3f, @location(8) see: vec2f, @location(9) uv1: vec2f, @location(10) golpe: vec2f }   // was: where this point has been one frame ago, car space of then; golpe (Tesla): lo rozado y lo arrugado, de tesla/golpes.ts

fn apply(n: Node, p: vec3f) -> vec3f { let q = vec4f(p, 1); return vec3f(dot(n.m0, q), dot(n.m1, q), dot(n.m2, q)); }
fn turn(n: Node, v: vec3f) -> vec3f { return vec3f(dot(n.m0.xyz, v), dot(n.m1.xyz, v), dot(n.m2.xyz, v)); }
struct Local { p: vec3f, n: vec3f }
fn morphs(v: CarIn) -> bool { return U.morphCount > 0u && v.vi >= U.morphFirst && v.vi < U.morphFirst + U.morphCount; }
/** The driver hangs on bones: x = number of the first of two, y = share of the second one; x = 0: a part of the car. */
fn bone(v: CarIn) -> vec2f { let c = u32(v.pos.w * 65535 + .5); let k = c >> 13u; if (k == 0u) { return vec2f(0); } let s = min(f32(c & 8191u) / 1024, 6.999); return vec2f(56 + f32(k) * 8 + floor(s), fract(s)); }
/** Steering shape of this point: the right sleeve leaves the wheel with the hand, from the shoulder on more and more. */
fn shape(v: CarIn, steer: f32, arm: f32) -> f32 { let c = u32(v.pos.w * 65535 + .5); return clamp(select(steer, mix(steer, arm, smoothstep(1.0, 3.0, f32(c & 8191u) / 1024)), (c >> 13u) == 1u), 0, f32(U.morphAngles) - 1.001); }
fn offset(i: u32) -> vec3f { let a = morphPos[i]; return vec3f(f32(i32(a.x << 16u) >> 16u), f32(i32(a.x) >> 16u), f32(i32(a.y << 16u) >> 16u)); }
fn normal_at(i: u32) -> vec3f { return oct_decode(unpack4x8snorm(morphNrm[i >> 1u] >> ((i & 1u) * 16u)).xy); }
fn grips(v: CarIn) -> bool { return U.gripCount > 0u && v.vi >= U.gripFirst && v.vi < U.gripFirst + U.gripCount; }
fn grip_at(v: CarIn, k: u32) -> u32 { return U.morphAngles * U.morphCount + k * U.gripCount + v.vi - U.gripFirst; }
/** Place before the bones: sleeves, gloves and belts follow the steering wheel, the right glove also what the hand holds. */
fn posed(v: CarIn, N: Node, steer: f32, arm: f32, grip: vec4f) -> vec3f {
  let p = N.lo.xyz + N.size.xyz * v.pos.xyz; if (!morphs(v)) { return p; }
  let k = shape(v, steer, arm); let a = u32(k); let i = a * U.morphCount + v.vi - U.morphFirst; var d = mix(offset(i), offset(i + U.morphCount), k - f32(a));
  if (grips(v)) { let w = grip.x + grip.y + grip.z; if (w > 0) { d = d * (1 - w) + offset(grip_at(v, 0u)) * grip.x + offset(grip_at(v, 1u)) * grip.y + offset(grip_at(v, 2u)) * grip.z; } } return p + d * U.morphScale;
}
fn local(v: CarIn, N: Node) -> Local {
  var o: Local; o.p = posed(v, N, C.steer, C.arm, C.grip); o.n = oct_decode(v.nrm); if (!morphs(v)) { return o; }
  let k = shape(v, C.steer, C.arm); let a = u32(k); let i = a * U.morphCount + v.vi - U.morphFirst; var n = mix(normal_at(i), normal_at(i + U.morphCount), k - f32(a)); let g = C.grip; let w = g.x + g.y + g.z;
  if (w > 0 && grips(v)) { n = n * (1 - w) + normal_at(grip_at(v, 0u)) * g.x + normal_at(grip_at(v, 1u)) * g.y + normal_at(grip_at(v, 2u)) * g.z; } o.n = normalize(n); return o;
}
fn placed(v: CarIn, N: Node, p: vec3f) -> vec3f { let b = bone(v); if (b.x == 0) { return apply(N, p); } let i = u32(b.x); return mix(apply(nodes[i], p), apply(nodes[i + 1u], p), b.y); }
fn turned(v: CarIn, N: Node, n: vec3f) -> vec3f { let b = bone(v); if (b.x == 0) { return turn(N, n); } let i = u32(b.x); return normalize(mix(turn(nodes[i], n), turn(nodes[i + 1u], n), b.y)); }
fn back(n: Node, p: vec3f) -> vec3f { let q = vec4f(p, 1); return vec3f(dot(n.p0, q), dot(n.p1, q), dot(n.p2, q)); }
/** Where the point was one frame ago, car space of then. */
fn was(v: CarIn, N: Node, p: vec3f) -> vec3f {
  var a = p; if (morphs(v) && (C.steerPrev != C.steer || C.armPrev != C.arm || any(C.gripPrev != C.grip))) { a = posed(v, N, C.steerPrev, C.armPrev, C.gripPrev); }
  let b = bone(v); if (b.x == 0) { return back(N, apply(N, a)); } let i = u32(b.x); return mix(back(nodes[i], a), back(nodes[i + 1u], a), b.y);
}
@vertex fn car_vertex(v: CarIn) -> CarOut {
  let N = nodes[v.id & 255u]; let l = local(v, N); var o: CarOut; o.p = placed(v, N, l.p); o.normal = turned(v, N, l.n); o.tangent = vec4f(turned(v, N, oct_decode(v.tan.xy)), sign(v.tan.z)); o.uv = v.uv; o.id = v.id; o.rel = to_world(o.p - C.cam); if (V.kind == 1) { o.rel = to_world(o.p) + (F.carPos - V.cam); } o.pos = V.viewProj * vec4f(o.rel, 1);
  o.was = was(v, N, l.p); if (U.luz > 0) { o.was = l.p;                                      /* en el Tesla: el sitio del punto con el coche parado y el volante recto (detalle) */
     let e = normalize(to_car(-o.rel)); let q = luz_punto(v.vi, reflect(-e, o.normal)); o.soft = q.soft; o.see = q.see; if (v.vi < U.chapa) { o.uv1 = unpack2x16unorm(uv1[v.vi]); } let k = u32(v.pos.w * 65535 + .5); o.golpe = vec2f(f32(k & 63u), f32((k >> 6u) & 63u)) / 63;
     if (((v.id >> 8u) & 255u) == 12u) { o.golpe = vec2f(hueco(v.vi, normalize(P.farola[0].xyz - o.p)), hueco(v.vi, normalize(P.farola[1].xyz - o.p))); } } return o;                 // dentro no hay golpes: ahí va lo que el punto ve de cada farola
}
struct Punto { soft: vec3f, see: vec2f }
fn ve(o: u32, i: u32) -> f32 { return f32((luz[o + 6u + (i >> 3u)] >> ((i & 7u) * 4u)) & 15u) / 15.0; }
/** Cuánto se ve de la calle desde el punto vi hacia r (unitario). */
fn hueco(vi: u32, r: vec3f) -> f32 {
  let o = vi * 9u; let az = atan2(r.x, r.y) * 1.2732395; let j = floor(az); let j0 = u32(i32(j) & 7); let j1 = (j0 + 1u) & 7u; let s = sin((az - j) * 1.5707963); let w = s * s; let el = asin(clamp(r.z, -1, 1)) * 57.29578; var b = 0u; var h = sat((el + 25) / 33); if (el > 8) { b = 8u; h = sat((el - 8) / 37); } h = sin(1.5707963 * h); h *= h;
  return mix(mix(ve(o, b + j0), ve(o, b + j1), w), mix(ve(o, b + 8u + j0), ve(o, b + 8u + j1), w), h);
}
/** Luz suave de las 24 direcciones en un punto (con los rebotes y las sombras del propio coche), cuánto se ve del mundo hacia r y cuánto en total. */
fn luz_punto(vi: u32, r: vec3f) -> Punto {
  let o = vi * 9u; var p: Punto; var open = 0.0;
  for (var k = 0u; k < 6u; k++) { let q = unpack4x8unorm(luz[o + k]); let T = q * q * U.luz; let i = k * 4u; p.soft += lobes[i].rgb * T.x + lobes[i + 1u].rgb * T.y + lobes[i + 2u].rgb * T.z + lobes[i + 3u].rgb * T.w; open += T.x + T.y + T.z + T.w; }
  p.see = vec2f(hueco(vi, r), sat(open)); return p;
}
/** Second target of the cabin: how far the point has moved in the picture since the last frame, without the jitter. */
struct Two { @location(0) color: vec4f, @location(1) step: vec2f }
fn moved(i: CarOut) -> vec2f { let a = V.viewProjStill * vec4f(i.rel, 1); let b = C.prevClip * vec4f(i.was, 1); if (b.w <= 0) { return vec2f(0); } return vec2f(a.x / a.w - b.x / b.w, b.y / b.w - a.y / a.w) * .5; }
@vertex fn car_depth(v: CarIn) -> @builtin(position) vec4f { let N = nodes[v.id & 255u]; return C.shadow * vec4f(placed(v, N, local(v, N).p), 1); }

// ---------------------------------------------------------------- light
struct Lit { diffuse: vec3f, spec: vec3f, open: f32 }
/** The same for a set without light maps (meta.plain): every lobe that the surface faces lights it, less the occlusion ao (blue of the normal map). */
fn plain_light(n: vec3f, g: vec3f, v: vec3f, rough: f32, NoV: f32, ao: f32) -> Lit {
  var o: Lit; let a2 = min(rough * rough * rough * rough + .035, 1.0); var W = 0.0;
  for (var i = 0u; i < 24u; i++) {
    let l = lobes[24u + i].xyz; let T = max(.7 * dot(n, l) + .3 * dot(g, l) + .12, 0) * array<f32, 3>(1.0, 1.25, 1.0)[i >> 3u]; if (T <= 0) { continue; } W += T; let e = lobes[72u + i].rgb * T; o.diffuse += e;
    let NoL = max(dot(n, l), .08); let h = normalize(l + v); let NoH = sat(dot(n, h)); let d = (NoH * a2 - NoH) * NoH + 1; let G = .5 / (NoL * sqrt(NoV * NoV * (1 - a2) + a2) + NoV * sqrt(NoL * NoL * (1 - a2) + a2)); let m = 1 - sat(dot(v, h)); let m2 = m * m; o.spec += e * (a2 / (d * d) * G) * (1 + (24.0 * m2 * m2 * m));
  }
  let k = ao / max(W, 1e-4); o.diffuse *= k; o.spec *= k; o.open = ao; return o;
}
/** Cuánto más borrosas se leen las hojas de luz: las del casco traen grano, y de noche se nota. */
var<private> grano: f32 = 0;
/** Light from the 24 lobes: soft part and wide highlights. n with bump, g without. */
fn lobe_light(uv: vec2f, n: vec3f, g: vec3f, v: vec3f, rough: f32, NoV: f32) -> Lit {
  var o: Lit; let a2 = min(rough * rough * rough * rough + .035, 1.0); var D = vec3f(0); var W = 0.0; var open = 0.0; let first = select(72u, 0u, U.inside > .5);
  for (var k = 0u; k < 8u; k++) {
    let q = textureSampleBias(tPrt, linearClamp, uv, k, grano).rgb;
    for (var c = 0u; c < 3u; c++) {
      let i = k * 3u + c; let T = q[c] * q[c] * U.prt[i >> 2u][i & 3u]; let L = lobes[first + i]; let l = lobes[24u + i].xyz; let e = L.rgb * T; o.diffuse += e; let w = L.w * T; D += l * w; W += w; open += T;
      let NoL = max(dot(n, l), .08); let h = normalize(l + v); let NoH = sat(dot(n, h)); let d = (NoH * a2 - NoH) * NoH + 1; let G = .5 / (NoL * sqrt(NoV * NoV * (1 - a2) + a2) + NoV * sqrt(NoL * NoL * (1 - a2) + a2)); let m = 1 - sat(dot(v, h)); let m2 = m * m;
      o.spec += e * (a2 / (d * d) * G) * (1 + (24.0 * m2 * m2 * m));                                     // PI of the irradiance and 1 / PI of D cancel; the bracket is Fresnel relative to f0 = .04
    }
  }
  // the bump turns the surface towards or away from where the light comes from
  let len = length(D); let f = len / max(W, 1e-6); if (len > 1e-7) { let d = D / len; o.diffuse *= max((1 - f) + f * max(dot(n, d), 0), .05) / max((1 - f) + f * max(dot(g, d), 0), .15); }
  o.open = open; return o;
}
fn indirect_sun(uv: vec2f) -> vec3f { var s = vec3f(0); for (var k = 0u; k < 8u; k++) { let q = textureSample(tInd, linearClamp, uv, k).rgb; let t = q * q; s += lobes[48u + k * 3u].rgb * (t.r * U.ind[(k * 3u) >> 2u][(k * 3u) & 3u]) + lobes[49u + k * 3u].rgb * (t.g * U.ind[(k * 3u + 1u) >> 2u][(k * 3u + 1u) & 3u]) + lobes[50u + k * 3u].rgb * (t.b * U.ind[(k * 3u + 2u) >> 2u][(k * 3u + 2u) & 3u]); } return s; }

/** n = normal with bump, g = without, r = the one for which the light maps were baked (differs from g only where the metal is bent) */
struct Mat { base: vec3f, coat: f32, n: vec3f, rough: f32, g: vec3f, metal: f32, cavity: f32, r: vec3f, luce: f32 }          // luce: luz propia (los símbolos de los botones)
fn material(i: CarOut) -> Mat {
  var m: Mat; let b = textureSampleBias(tBase, linearClamp, i.uv, -.5); let q = textureSampleBias(tNrm, linearClamp, i.uv, -.5); let o = textureSampleBias(tOrm, linearClamp, i.uv, -.5); m.base = b.rgb; m.coat = o.r; m.rough = clamp(o.g, .03, 1); m.metal = o.b; m.cavity = q.b; m.luce = 0;
  m.g = normalize(i.normal); m.r = m.g; let t = normalize(i.tangent.xyz - m.g * dot(m.g, i.tangent.xyz)); let bt = cross(m.g, t) * i.tangent.w; let k = q.rg * 2 - 1; let z = sqrt(max(1 - dot(k, k), .02)); m.n = normalize(t * k.x + bt * k.y + m.g * z); return m;
}
/** Everything that reaches the eye from a point of the car. */
fn car_shade(i: CarOut, m: Mat) -> vec3f {
  let v = normalize(to_car(-i.rel)); var n = m.n; if (dot(n, v) < .02) { n = normalize(n + v * (.02 - dot(n, v)) * 1.02); } let NoV = max(dot(n, v), .02); let F0 = mix(vec3f(.04), m.base, m.metal); let body = m.base * (1 - m.metal);
  var L: Lit; if (U.plain > .5) { L = plain_light(n, m.g, v, m.rough, NoV, m.cavity); } else { L = lobe_light(i.uv, n, m.r, v, m.rough, NoV); } var soft = L.diffuse; let inside = U.inside > .5; let fq = textureSample(tFill, linearClamp, i.uv).rgb; soft += fq * fq * U.fill * C.fill;
  if (C.sun > 0) { soft += indirect_sun(i.uv) * C.sun; }
  let r = reflect(-v, n); let hor = sat(1 + 1.2 * dot(r, m.g)); let eb = env_brdf(m.rough, NoV); var mirror: vec3f; let occ = m.cavity * hor * hor;
  if (inside) { mirror = inside_mirror(i.p, r, m.rough) * occ; } else { mirror = outside_mirror(r, m.rough) * occ * sat(L.open * 1.15 + .05); }
  let film = select(.04 + .65 * (1 - m.coat), .06, inside);                                                      // outside the clear coat gets dull where mud lies on it
  // sharp reflections from the picture of the surroundings, wide ones from the lobes, which know what is hidden from this very point
  let wide = smoothstep(.28, .5, m.rough) * select(.0, 1.0, inside); let F1 = F0 * eb.x + eb.y; var c = body * soft * mix(1, m.cavity, .6) + mix(mirror * F1, L.spec * F0 * mix(1, m.cavity, .8) + mirror * F1 * .35, wide);
  if (m.coat > .01) { let gn = normalize(mix(m.n, m.g, .7)); let rc = reflect(-v, gn); let NgV = max(dot(gn, v), .02); let f = fresnel1(.04, NgV) * m.coat; var w: vec3f; if (inside) { w = inside_mirror(i.p, rc, film); } else { w = outside_mirror(rc, film) * sat(L.open * 1.3 + .1); } c = c * (1 - f) + w * f * sat(1 + dot(rc, m.g)); }
  if (C.sun > 0) {
    let l = C.sunDir; let NoL = dot(n, l); if (NoL > 0 && dot(m.g, l) > -.05) {
      let sh = own_shadow(i.p, m.g, i.pos.xy); if (sh > .002) { let h = normalize(l + v); let e = C.sunColor * C.sun * sh * NoL * sun_visible(i.rel, vec3f(0), i.pos.xy); c += e * (body / PI + fresnel(F0, sat(dot(v, h))) * ggx(sat(dot(n, h)), NoL, NoV, max(m.rough, .09))); if (m.coat > .01) { let hc = sat(dot(m.g, h)); c += e * m.coat * fresnel1(.04, sat(dot(v, h))) * ggx(hc, max(dot(m.g, l), .01), NoV, max(film, .1)); } }
    }
  }
  return c;
}
// ---------------------------------------------------------------- Tesla, visto desde fuera
/** Nivel del cubo para lo que abarca un punto de la imagen: en las curvas cerradas el reflejo se lee más borroso y no centellea. Los niveles son rugosidades (nivel = 6 r) y una rugosidad r abre el reflejo unos r * r radianes. */
fn nivel(r: vec3f) -> f32 { let d = max(length(dpdx(r)), length(dpdy(r))); return max(6 * sqrt(min(d, 1)) - .75, 0); }
/** Todo menos la chapa: plásticos, goma, llantas, interior. La luz suave ya viene del punto. */
// ---- agua, barro y la luz de la matrícula
/** Ejes del plano al que más mira la cara: sirven para repartir gotas y manchas sin plantilla. */
fn plano(n: vec3f) -> mat2x3f { let a = abs(n); if (a.z >= max(a.x, a.y)) { return mat2x3f(1, 0, 0, 0, 1, 0); } if (a.x >= a.y) { return mat2x3f(0, 1, 0, 0, 0, 1); } return mat2x3f(1, 0, 0, 0, 0, 1); }
/** Gotas posadas: dos rejillas con una gota por celda, como mucho. q = sitio en el plano (m), paso = metros por punto de la imagen. xy = hacia dónde cae la gota, z = la hay, w = su radio (m). De lejos no se dibujan. talla = 1 en la chapa; viva = las del cristal, que caen, se quedan unos segundos y se van. */
fn gotas(q: vec2f, paso: f32, cuantas: f32, talla: f32, viva: bool) -> vec4f {
  var o = vec4f(0);
  for (var k = 0u; k < 2u; k++) {
    let lado = select(.0150, .0068, k == 0u) * talla; let nitido = 1 - smoothstep(lado * .09, lado * .24, paso); if (nitido <= 0) { continue; }
    let g = q / lado + f32(k) * 17.31 + 4096; let c = vec2u(floor(g)); var h = hash_u((c.x * 73856093u) ^ (c.y * 19349663u) ^ k); var queda = 1.0;
    if (viva) { let w = F.time / (4 + f32((h >> 4u) & 7u)) + f32(h >> 20u) / 4096; h = hash_u(h ^ u32(w)); let e = fract(w); queda = smoothstep(0, .012, e) * smoothstep(1.0, .55, e); }
    if (f32(h & 255u) > cuantas * 255 || queda < .2) { continue; } let r = queda * .16 + queda * .28 * pow(f32((h >> 8u) & 255u) / 255, 1.7); let d = (fract(g) - r - (1 - 2 * r) * vec2f(f32((h >> 16u) & 255u), f32(h >> 24u)) / 255) / r; let l = length(d); if (l < 1) { o = vec4f(d * (.4 + .6 * l), 1 - smoothstep(.84, 1.0, l), r * lado) * vec4f(nitido, nitido, nitido, 1); }
  }
  return o;
}
/** Manchas suaves de 0 a 1. */
fn mancha(q: vec2f) -> f32 { let i = floor(q); let f = q - i; let w = f * f * (3 - 2 * f); let c = vec2u(vec2i(i) + 4096); let h = vec4f(hash1(c.x * 7919u + c.y * 104729u), hash1((c.x + 1) * 7919u + c.y * 104729u), hash1(c.x * 7919u + (c.y + 1) * 104729u), hash1((c.x + 1) * 7919u + (c.y + 1) * 104729u)); return mix(mix(h.x, h.y, w.x), mix(h.z, h.w, w.x), w.y); }
/** Las dos luces de la matrícula de atrás: alumbran la placa y la chapa de alrededor. */
fn luz_placa(p: vec3f, n: vec3f) -> vec3f {
  if (p.y > -2.18 || F.lamps.w <= 0 || p.z > .87) { return vec3f(0); } var e = 0.0;
  for (var k = -1.0; k < 2; k += 2) { let d = vec3f(.135 * k, -2.345, .835) - p; let r2 = dot(d, d) + .006; e += max(dot(n, d), 0) / (r2 * sqrt(r2)); } return vec3f(.93, .96, 1) * (e * .0045 * F.lamps.w);
}
/** Reflector de fotógrafo junto a la cámara: entra solo lo que le falta a la luz para llegar a P.hasta, más de frente que de lado para que la forma se siga leyendo. */
fn relleno(soft: vec3f, NoV: f32) -> vec3f { return soft + vec3f(1.04, 1, .93) * (max(P.hasta - lum(soft), 0) * P.relleno * (1 - C.sun) * (.3 + .7 * NoV * NoV)); }
// ---------------------------------------------------------------- el sol de dia (dia.ts). En la ciudad C.sun vale 0 y nada de esto corre
/** Parte del sol que llega a un punto del coche: las sombras del propio coche y las de la calle. g = normal lisa. */
fn sol_llega(i: CarOut, g: vec3f) -> f32 { if (dot(g, C.sunDir) < -.04) { return 0; } let s = own_shadow(i.p, g, i.pos.xy); if (s < .003) { return 0; } return s * sun_visible(i.rel, vec3f(0), i.pos.xy); }
/** Reflejo del disco del sol, ya con el coseno. En lo mas liso se abre un poco: el revelado lo quema igual y asi no centellea. */
fn sol_brillo(n: vec3f, v: vec3f, NoV: f32, rough: f32) -> f32 { let l = C.sunDir; let NoL = dot(n, l); if (NoL <= 0) { return 0; } return NoL * ggx(sat(dot(n, normalize(l + v))), NoL, NoV, max(rough, .085)); }
/** Lo que dejan pasar los cristales hacia el sol: como `cristales`, pero el del techo es casi negro. */
fn sol_cristal(p: vec3f) -> f32 { let l = C.sunDir; let t = cristales(p, l, .008); let e = p + l * (max(1.41 - p.z, .01) / max(l.z, .02)); return select(t, min(t, .09), l.z > .05 && abs(e.x) < .62 && e.y > -1.25 && e.y < .17); }
/** Sol en un material: mate y brillo. */
fn sol_material(e: vec3f, base: vec3f, F0: vec3f, n: vec3f, v: vec3f, NoV: f32, rough: f32) -> vec3f { let l = C.sunDir; return e * (base * (sat(dot(n, l)) / PI) + fresnel(F0, sat(dot(v, normalize(l + v)))) * sol_brillo(n, v, NoV, rough)); }
// ---------------------------------------------------------------- la luz de dentro
/** Por dónde va la tira de luz del salpicadero (y, z) a cada x, y cuánto queda hasta ella o hasta la de la puerta de ese lado, delante o detrás. */
fn tira(p: vec3f) -> vec3f { let x = clamp(abs(p.x), 0, .672); let x2 = x * x; let a = vec3f(p.x - sign(p.x) * x, p.y - (.986 - .22 * x2 - 3.9 * x2 * x2 * x2 * x2), p.z - (.941 - .045 * x2)); let atras = p.y < -.25; let b = vec3f(p.x - sign(p.x) * select(.706, .698, atras), p.y - select(clamp(p.y, -.08, .71), clamp(p.y, -1.03, -.43), atras), p.z - select(.906, .949, atras)); return select(b, a, dot(a, a) < dot(b, b)); }
/** Lo que dejan pasar los cristales desde p hacia r: parabrisas, lunas de los lados, techo y luneta, cada uno con su sitio y su tinte. b = metros que se difumina el borde: poco para una farola, que está lejos y recorta su sombra; mucho para un reflejo ancho. */
fn cristales(p: vec3f, r: vec3f, b: f32) -> f32 {
  let nw = vec3f(0, .461, .887); let sube = dot(r, nw); let a = p + r * (max(1.327 - dot(p, nw), .01) / max(sube, .02)); let delante = .75 * smoothstep(0, .06, sube) * smoothstep(.68 + b, .68 - b, abs(a.x)) * smoothstep(.31 - b, .31 + b, a.y) * smoothstep(1.08 + b, 1.08 - b, a.y);
  let c = p + r * (max(.74 - sign(r.x) * p.x, .01) / max(abs(r.x), .02)); let lado = smoothstep(.955 - b, .955 + b, c.z) * smoothstep(1.31 + b, 1.31 - b, c.z) * max(.55 * smoothstep(-.31 - b, -.31 + b, c.y) * smoothstep(.56 + b, .56 - b, c.y), .42 * smoothstep(-1.40 - b, -1.40 + b, c.y) * smoothstep(-.44 + b, -.44 - b, c.y));
  let e = p + r * (max(1.41 - p.z, .01) / max(r.z, .02)); let techo = .36 * smoothstep(0, .08, r.z) * smoothstep(.52 + b, .52 - b, abs(e.x)) * max(smoothstep(-.57 - b, -.57 + b, e.y) * smoothstep(.12 + b, .12 - b, e.y), smoothstep(-1.16 - b, -1.16 + b, e.y) * smoothstep(-.70 + b, -.70 - b, e.y));
  let nl = vec3f(0, -.290, .957); let cae = dot(r, nl); let f = p + r * (max(1.659 - dot(p, nl), .01) / max(cae, .02)); let detras = .40 * smoothstep(0, .06, cae) * smoothstep(.50 + b, .50 - b, abs(f.x)) * smoothstep(-1.98 - b, -1.98 + b, f.y) * smoothstep(-1.12 + b, -1.12 - b, f.y); return max(max(delante, lado), max(techo, detras));
}
struct Foco { difusa: vec3f, brillo: vec3f }
/** Las dos farolas más cercanas, por los cristales. Con el coche en marcha son manchas de luz con la forma de las ventanas que corren por asientos, salpicadero y conductor, y un destello que cada material estira a su manera. abre = lo que ve el punto de cada una: las sombras de asientos y montantes. */
fn farolas(p: vec3f, n: vec3f, v: vec3f, NoV: f32, rough: f32, abre: vec2f) -> Foco {
  var o: Foco; for (var k = 0u; k < 2u; k++) {
    let L = P.farola[k]; let d = L.xyz - p; let d2 = max(dot(d, d), 1); let l = d / sqrt(d2); let q = sat((l.z - .20) / .22); let e = L.w * q * q * (3 - 2 * q) * (.55 + .75 * (1 - l.z * l.z)) * abre[k] * F.sky / d2; if (e <= .0002) { continue; }
    let c = vec3f(1, .74, .46) * (e * cristales(p, l, .035)); let NoL = dot(n, l); o.difusa += c * (sat(NoL * .88 + .12) / PI); if (NoL > .01) { o.brillo += c * (ggx(sat(dot(n, normalize(l + v))), NoL, NoV, max(rough, .14)) * NoL); }
  } return o;
}
/** La pantalla del centro es un rectángulo de luz suave de 34 x 22 cm que mira hacia atrás. Alumbra según lo que enseña: su media está en el último nivel de su textura. */
fn luz_pantalla(p: vec3f, n: vec3f) -> vec3f {
  let ns = vec3f(0, -.960, .280); let uy = vec3f(0, .280, .960); let d = p - vec3f(0, .503, .892); let q = clamp(vec2f(d.x, dot(d, uy)), vec2f(-.135, -.085), vec2f(.135, .085)); let s = vec3f(q.x, uy.yz * q.y) - d; let r2 = dot(s, s) + 1e-4; let l = s / sqrt(r2);
  return textureSampleLevel(screenTex, linearClamp, vec2f(.5), 10.0).rgb * vec3f(.78, .93, 1.18) * (LUZ_PANTALLA * smoothstep(-.10, .75, -dot(l, ns)) * sat(dot(n, l) * .82 + .18) / (r2 + .055) * mix(.3, 1, smoothstep(-.66, -.48, p.x)));                       // pegado a la puerta del conductor, el propio conductor la tapa
}
const LUZ_PANTALLA = .88; const LUZ_FAROLA = 2.7;
/** Todo lo que alumbra dentro, de noche: la calle entera por los cristales (soft), la de delante por el parabrisas, las farolas, la pantalla, la tira azul y una pizca de luz de cámara para que lo negro tenga forma. */
fn luz_cabina(p: vec3f, n: vec3f, v: vec3f, soft: vec3f, NoV: f32, rough: f32, abre: vec2f) -> Foco {
  var o = farolas(p, n, v, NoV, rough, abre); o.difusa *= LUZ_FAROLA; o.difusa /= 1 + 7 * lum(o.difusa); o.brillo *= LUZ_FAROLA;       /* con tope suave: el salpicadero, pegado al cristal, no se quema al pasar justo debajo */ let w = vec3f(p.x * .5, .80, 1.17) - p; let calle = (lobes[8].rgb * 2 + lobes[9].rgb + lobes[15].rgb + lobes[16].rgb * .7) * .21; let entra = sat(dot(n, normalize(w)) * .75 + .25) * .30 / (.30 + dot(w, w));
  let w2 = vec3f(p.x * .5, -1.35, 1.34) - p; let zaga = (lobes[12].rgb * 2 + lobes[11].rgb + lobes[13].rgb + lobes[20].rgb * .7) * .21; let sale = sat(dot(n, normalize(w2)) * .8 + .2) * .30 / (.30 + dot(w2, w2));
  let t = tira(p); let q = length(t) + .008; o.difusa += soft * 3.0 + calle * (entra * .70) + (zaga * 1.9 + vec3f(.020, .022, .028)) * sale + luz_pantalla(p, n) + vec3f(.09, .26, .90) * ((.35 + .65 * max(-dot(n, t) / q, 0)) * .0115 / (q + .015) * (1 - .96 * C.sun)) + vec3f(.022, .023, .027) * (.25 + .75 * NoV); return o;
}
// ---------------------------------------------------------------- materiales de dentro, dibujados con cuentas: no hay hojas que cargar y de cerca no se emborronan
/** Grano de cuero o de plástico moldeado: celdas redondeadas. xy = hacia dónde sube, z = 1 en el lomo y 0 en el surco. */
fn grano_piel(q: vec2f, celda: f32) -> vec3f {
  let g = q / celda; let c = floor(g); var d1 = 9.0; var d2 = 9.0; var v1 = vec2f(1, 0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let k = c + vec2f(f32(x), f32(y)); let u = vec2u(vec2i(k) + 8192); let h = hash_u((u.x * 73856093u) ^ (u.y * 19349663u)); let v = k + .15 + .7 * vec2f(f32(h & 65535u), f32(h >> 16u)) / 65535 - g; let d = dot(v, v); if (d < d1) { d2 = d1; d1 = d; v1 = v; } else if (d < d2) { d2 = d; } } }
  let lomo = smoothstep(0, .36, sqrt(d2) - sqrt(d1)); return vec3f(v1 / max(sqrt(d1), .05) * (1 - lomo), lomo);
}
/** Sarga: cada hilo pasa por encima de dos y por debajo de dos. xy = hacia dónde sube, z = 1 en lo alto del hilo. */
fn sarga(q: vec2f, hilo: f32) -> vec3f { let g = q / hilo; let c = vec2i(floor(g)); let e = fract(g) - .5; let ancho = ((c.x + c.y) & 3) < 2; let t = select(e.x, e.y, ancho); return vec3f(select(vec2f(-2 * t, 0), vec2f(0, -2 * t), ancho), (1 - 4 * t * t) * select(.72, 1.0, ancho)); }
/** Pespunte: a = a lo largo, d = a través (m). x = el hilo, y = lo que se hunde alrededor. */
fn pespunte(a: f32, d: f32, paso: f32) -> vec2f { let f = fract(a / .0058) - .5; let e = abs(d - f * .0010); let w = max(.0006, paso * .5); return vec2f((1 - smoothstep(w, w * 1.7, e)) * (1 - smoothstep(.33, .43, abs(f))) * min(1, .0010 / w), 1 - smoothstep(.0012, .0040 + paso, abs(d))); }
/** Raya fina de ancho w (m) alrededor de d = 0, sin escalones. */
fn raya(d: f32, w: f32, paso: f32) -> f32 { let b = max(paso, .0003); return (1 - smoothstep(w, w + b, abs(d))) * min(1, (w + b * .5) / b); }
/** Símbolos de los botones del volante, en milímetros desde el centro del aro (x a la derecha, y arriba): flechas y luces a la izquierda, voz, cámara y limpiaparabrisas a la derecha. */
fn botones(p: vec2f, paso: f32) -> f32 {
  let b = max(paso * 800, .25); var o = 0.0; let izq = p.x < 0; let a = vec2f(abs(p.x), p.y);
  if (izq) {
    for (var k = 0; k < 2; k++) { let c = select(vec2f(118, 31), vec2f(118, 11), k == 1); let s = select(1.0, -1.0, k == 1); let q = vec2f((a.x - c.x) * s, a.y - c.y); let punta = max(abs(q.y) - (4.2 - q.x) * .95, -q.x + .2); let palo = max(abs(q.y) - 1.2, abs(q.x + 2.0) - 2.4); o = max(o, 1 - smoothstep(-b * .5, b * .5, min(punta, palo))); }                     // la de arriba mira hacia fuera y la de abajo hacia dentro
    let q = a - vec2f(83, 33); let faro = max(length(q * vec2f(1, .85)) - 3.4, q.x - .3); let rayos = max(abs(fract((q.y + 9) / 2.4) - .5) * 2.4 - .45, max(abs(q.x - 3.4) - 1.9, abs(q.y) - 3.5)); o = max(o, 1 - smoothstep(-b * .5, b * .5, min(faro, rayos)));
  } else {
    let q = a - vec2f(118, 31); let mic = length(vec2f(q.x, q.y - clamp(q.y, -.4, 2.2))) - 1.7; let arco = max(abs(length(q - vec2f(0, .2)) - 3.6) - .45, q.y + .2); let pie = max(abs(q.x) - .45, abs(q.y + 4.4) - .8); o = max(o, 1 - smoothstep(-b * .5, b * .5, min(mic, min(arco, pie))));
    let r = a - vec2f(118, 11); let caja = max(abs(r.x) - 4.2, abs(r.y) - 2.8); let lente = abs(length(r) - 1.6) - .45; o = max(o, 1 - smoothstep(-b * .5, b * .5, max(max(caja, -(caja + .9)) * 1.0, -9) * 1.0)); o = max(o, 1 - smoothstep(-b * .5, b * .5, lente));
    let t = a - vec2f(83, 33); let abanico = max(abs(length(t + vec2f(0, 3)) - 6.0) - .45, abs(atan2(t.x, t.y + 3)) - .72); let brazo = max(abs(dot(t + vec2f(0, 3), vec2f(.94, -.34))) - .45, abs(length(t + vec2f(0, 3)) - 3.2) - 2.8); o = max(o, 1 - smoothstep(-b * .5, b * .5, min(abanico, brazo)));
  } return o;
}
/** Materiales de dentro. Cuál es cada uno lo dice su sitio en la hoja de colores (el orden de MATERIALES en pipeline/tesla/comun.py); las medidas salen del modelo (obra_coche/planas.py). q = el punto con el volante recto, así que el dibujo va pegado a cada pieza. */
fn detalle(i: CarOut, m0: Mat, paso: f32) -> Mat {
  var m = m0; if (paso > .008) { return m; } let u = vec2u(i.uv * vec2f(64, 32)); let k = u.x + u.y * 64u; let q = i.was; let M = plano(i.normal); let s = q * M; let n0 = m.n;
  if (C.sun > 0 && (k == 3u || k == 29u) && abs(q.x) < .15 && q.y > .26 && q.y < .54 && q.z > 1.20 && q.z < 1.288) { m.base = vec3f(.012); m.rough = .55; m.metal = 0; return m; }      // la funda de las cámaras, encima del espejo: de día, toda negra, que por dentro la cruza otra pieza negra y el corte se veía deshilachado
  let nube = mancha(s * 21 + 40) * .6 + mancha(s * 57 + 90) * .4;                          // manoseo y desgaste: manchas de 5 y de 2 cm
  if (k == 34u) {                                                                         // cuero del volante
    let c = q - vec3f(-.37509, .35084, .88015); let p = vec2f(c.x, dot(c, vec3f(0, .32958, .94413))); let h = dot(c, vec3f(0, .94413, -.32958)); let r = length(p); let se = p.y / max(r, .001);
    let R = .1635 - .013 * smoothstep(.5, 1.05, -se); let aro = smoothstep(.134, .141, r); let an = atan2(p.y, p.x); let fi = atan2(-(h + .003), R - r);            // fi: vuelta al tubo, 0 = mirando al centro, + hacia el conductor
    let g = grano_piel(mix(p, vec2f(an * R, fi * .0165), aro), .0014); let cerca = 1 - smoothstep(.0005, .0012, paso); m.cavity *= 1 - .26 * (1 - g.z) * cerca; m.n = normalize(m.n - M * g.xy * (.24 * cerca));
    let mano = exp(-pow((abs(p.x) - .150) / .040, 2.0)) * smoothstep(-.06, .02, p.y) * aro; m.rough = mix(.47, .33, clamp(mano + nube * .5 - .2, 0, 1)); m.base *= .86 + .3 * nube;           // donde se agarra está más pulido
    let t = pespunte(an * R, (fi - .62) * .0165, paso) * aro; m.cavity *= 1 - .45 * t.y; m.base = mix(m.base, vec3f(.17, .17, .175), t.x); m.rough = mix(m.rough, .7, t.x); return m;
  }
  if (k == 24u) {                                                                         // asientos: cuero sintético, perforado en el centro
    let g = grano_piel(s, .0014); let cerca = 1 - smoothstep(.0004, .0011, paso); m.cavity *= 1 - .24 * (1 - g.z) * cerca; m.n = normalize(m.n - M * g.xy * (.20 * cerca)); m.rough = .44 + .20 * nube; m.base *= .84 + .32 * nube;
    if (q.y > -.56) {
      let x = abs(abs(q.x) - .375); let zz = q.z - select(0.0, .10, q.x > 0); let y = q.y - select(0.0, .07, q.x > 0); var t = vec2f(0); var dentro = 0.0;
      if (n0.y > .45) {                                                                   // respaldo: la costura de los riñones, las dos de los lados y el canesú
        t = max(t, pespunte(q.x, zz - .653, paso) * step(x, .15)); t = max(t, pespunte(q.x, zz - .637, paso) * step(x, .15)); t = max(t, pespunte(zz, x - .143, paso) * step(zz, .632)); let arco = zz - (.849 - .10 * smoothstep(.07, .19, x)); t = max(t, pespunte(q.x, arco, paso) * step(x, .165) * step(.70, zz)); dentro = step(x, .134) * step(arco, -.012) * step(.44, zz) * step(.008, abs(zz - .645));
      } else if (n0.y < -.45) {                                                           // la espalda: una costura por lado, el canesú y la boca de la bolsa
        t = max(t, pespunte(zz, x - .150, paso) * step(.20, zz) * step(zz, .80)); t = max(t, pespunte(q.x, zz - (.800 - .05 * smoothstep(.06, .15, x)), paso) * step(x, .150)); let boca = zz - (.560 - .012 * smoothstep(.12, 0, x)); t = max(t, pespunte(q.x, boca - .009, paso) * step(x, .146)); m.cavity *= 1 - .8 * raya(boca, .0022, paso) * step(x, .148);
      } else if (n0.z > .5) { let borde = .143 + .093 * (y + .17); t = max(t, pespunte(q.y, x - borde, paso) * step(-.15, y) * step(y, .27)); t = max(t, pespunte(q.x, y + .013, paso) * step(x, borde)); dentro = step(x, borde - .010) * step(-.14, y) * step(y, .22) * step(.010, abs(y + .005)); }
      let a = fract(vec2f(s.x + select(0.0, .0035, (i32(floor(s.y / .0035)) & 1) == 1), s.y) / vec2f(.0070, .0035)) - .5; let hoyo = (1 - smoothstep(.0007, .0010 + paso * .6, length(a * vec2f(.0070, .0035)))) * dentro * (1 - smoothstep(.0014, .0030, paso)); m.cavity *= 1 - .8 * hoyo; m.base *= 1 - .7 * hoyo;
      m.cavity *= 1 - .45 * t.y; m.base = mix(m.base, vec3f(.085, .085, .09), t.x); m.rough = mix(m.rough, .75, t.x);
    } return m;
  }
  if (k == 26u || k == 25u || k == 3u || k == 2u) {                                       // plásticos moldeados: salpicadero, traseras de los asientos, mandos
    let frente = k == 26u && q.y > .52 && q.y < .70 && abs(q.x) < .715;
    if (frente && q.z > .7785 && q.z < .8535 && n0.y < -.3) {                             // la tira ancha, de tela: sarga gris con hebras más claras
      let g = sarga(s, .0021); let cerca = 1 - smoothstep(.0007, .0016, paso); let hebra = mancha(vec2f(s.x * 190, s.y * 640)); let gorda = mancha(vec2f(s.x * 70, s.y * 260) + 9); m.base = vec3f(.052, .053, .057) * (.62 + .55 * hebra + .45 * gorda) * mix(1, .60 + .55 * g.z, cerca); m.n = normalize(m.n - M * g.xy * (.35 * cerca) + M * (vec2f(hebra, gorda) - .5) * .14); m.rough = .93; m.cavity *= smoothstep(.7785, .7815, q.z) * (1 - smoothstep(.8505, .8535, q.z)) * .5 + .5; return m;
    }
    let g = grano_piel(s, select(.0012, .0015, k == 26u)); let cerca = 1 - smoothstep(.0004, .0012, paso); m.cavity *= 1 - .30 * (1 - g.z) * cerca; m.n = normalize(m.n - M * g.xy * (.24 * cerca) + M * (vec2f(mancha(s * 330), mancha(s * 330 + 77)) - .5) * (.10 * (1 - smoothstep(.0015, .0035, paso)))); m.rough = clamp(m.rough + .22 * (nube - .55), .3, .8); m.base *= .88 + .24 * nube;
    if (k == 26u && q.y > .5 && abs(q.x) < .72) {
      let junta = max(raya(q.z - .7770, .0011, paso) * step(n0.y, -.3), raya(q.x - .1855, .0010, paso) * step(q.z, .777) * step(.655, q.z)); m.cavity *= 1 - .75 * junta;
      if (abs(q.x) < .637 && q.z > .8765 && q.z < .9005 && n0.y < .2 && q.y < .66) { let hueco = smoothstep(.8765, .8785, q.z); let lama = smoothstep(.0009, .0009 + max(paso, .0008), abs(fract(q.x / .0115) - .5) * .0115); m.base *= 1 - .75 * hueco * lama; m.cavity *= 1 - .65 * hueco * lama; m.rough = mix(m.rough, .32, hueco * (1 - lama)); }          // la salida del aire: una ranura con lamas de lado a lado
    }
    if (k == 3u && q.x < -.23 && q.x > -.52 && q.y < .42 && q.z > .84) { let c = q - vec3f(-.37509, .35084, .88015); let p = vec2f(c.x, dot(c, vec3f(0, .32958, .94413))) * 1000; if (n0.y < 0) { let b = botones(p, paso); let a = vec2f(abs(p.x), p.y); let corte = max(raya((a.y - 21) * .001, .0003, paso) * step(104, a.x), raya((a.x - 105) * .001, .0003, paso) * step(a.y, 44)) + raya((length(a - vec2f(97.2, 20.4)) - 9.5) * .001, .0005, paso); m.cavity *= 1 - .6 * min(corte, 1); m.base = mix(m.base, vec3f(.5), b); m.luce = b * .050; } }
    return m;
  }
  if (k >= 27u && k <= 29u) {                                                             // tejidos: puertas, consola, montantes y techo
    let hilo = select(.0019, .0015, k == 29u); let g = sarga(s, hilo); let cerca = 1 - smoothstep(hilo * .33, hilo * .8, paso); let hebra = mancha(vec2f(s.x * 420, s.y * 150)) * .5 + mancha(vec2f(s.x * 110, s.y * 380) + 31) * .5; let fuerte = select(1.0, .45, k == 29u); m.base *= mix(1, (.72 + .56 * hebra), fuerte) * mix(1, .74 + .36 * g.z, cerca * fuerte); m.n = normalize(m.n - M * g.xy * (.30 * cerca * fuerte) + M * (vec2f(hebra, nube) - .5) * (.12 * fuerte)); m.rough = .92; m.base *= (.92 + .16 * nube) * select(select(1.0, .74, k == 28u), .36, k == 29u); return m;
  }
  if (k == 30u) { let f = mancha(s * 520) * .5 + mancha(s * 190 + 13) * .5; let cerca = 1 - smoothstep(.002, .005, paso); m.base *= mix(1, .45 + 1.1 * f, cerca); m.n = normalize(m.n + M * (vec2f(f, mancha(s * 430 + 55)) - .5) * (.9 * cerca)); m.rough = 1; return m; }                  // moqueta
  if (k == 31u) { let g = sarga(s, .0018); let cerca = 1 - smoothstep(.0007, .0016, paso); m.base *= mix(1, .6 + .55 * g.z, cerca); m.n = normalize(m.n - M * g.xy * (.3 * cerca)); m.rough = .62; return m; }                                                                                    // cinturón
  if (k == 14u) { let a = fract(vec2f(s.x + select(0.0, .0019, (i32(floor(s.y / .0033)) & 1) == 1), s.y) / vec2f(.0038, .0033)) - .5; let hoyo = 1 - smoothstep(.0009, .0012 + paso * .6, length(a * vec2f(.0038, .0033))); m.base = mix(vec3f(.034), vec3f(.003), hoyo * (1 - smoothstep(.002, .004, paso))); m.rough = .42; m.metal = .3; return m; }          // altavoz
  if (k == 32u || k == 33u) { let l = mancha(vec2f(s.x * 60, s.y * 1900)); m.rough = clamp(m.rough + .14 * (l - .5) + .1 * (nube - .5), .16, .6); m.base *= .9 + .2 * l; if (q.x < -.26 && q.x > -.49 && q.y < .42) { let c = q - vec3f(-.37509, .35084, .88015); let p = vec2f(abs(c.x), dot(c, vec3f(0, .32958, .94413))); if (abs(p.x - .0972) < .009 && abs(p.y - .0204) < .009) { m.cavity *= .55 + .45 * smoothstep(-.2, .5, cos(p.y * 4400)); } } return m; }          // aluminio cepillado; las ruedecillas, con sus dientes
  return m;
}
/** Rueda (luz 13). La llanta: cara pulida a torno, con surcos en círculo que estiran el brillo hacia fuera, y fondo pintado en gris. Detrás, disco y pinza. La goma: flanco con sus anillos. Nada de esto va pegado al giro, así que vale parada y en marcha.
 *  Lo hondo recibe más de lo que dice la cuenta: de noche, sin eso, la rueda es un agujero. */
/** Dibujo de la banda de rodar: cuatro canales alrededor y tacos cortados en diagonal, más finos en los hombros. x = cuánto de hondo hay en ese punto (0 el taco, 1 el fondo), y = hacia dónde cae la pared del canal. En el sitio del punto con la rueda quieta, así que gira con ella. */
fn banda_de_rodar(q: vec3f, paso: f32) -> vec2f {
  let x = abs(q.x) - T_VIA; let l = abs(x); let w = max(paso * .75, .0010); let giro = atan2(q.z - T_BUJE, (q.y - sign(q.y) * T_EJE)) * .3353; var o = vec2f(0);
  for (var k = 0; k < 2; k++) { let d = l - array<f32, 2>(.0235, .0665)[k]; let h = 1 - smoothstep(.0044 - w, .0044 + w, abs(d)); o.x = max(o.x, h); o.y += (smoothstep(.0044 + w * 2, .0044, abs(d)) - h) * sign(d) * sign(x) * -1; }
  let hombro = smoothstep(.074, .078, l) * (1 - smoothstep(.112, .117, l)); let medio = smoothstep(.030, .033, l) * (1 - smoothstep(.057, .060, l)); let u = giro + l * mix(.55, -.35, hombro) * sign(x); let p = mix(.0310, .0207, hombro); let f = abs(fract(u / p) - .5) * p; let ancho = mix(.0011, .0017, hombro);
  let corte = (1 - smoothstep(ancho - w, ancho + w, f)) * min(1.0, ancho * 2.4 / w) * max(hombro, medio); return vec2f(max(o.x, corte * .9), o.y);
}
fn rueda(i: CarOut, m: Mat, paso: f32, fino: f32) -> vec3f {                       // paso = metros por punto de la imagen; fino = nivel del cubo que abarca un punto
  let v = normalize(to_car(-i.rel)); let e = vec3f(0, i.p.y - sign(i.p.y) * T_EJE, i.p.z - T_BUJE); let a = max(length(e), 1e-4); let rad = e / a; let goma = 1 - smoothstep(.03, .10, m.metal + max(m.base.r - .06, 0) * 4);
  let cara = smoothstep(.70, .95, abs(m.n.x)); let cerca = 1 - smoothstep(.0012, .0040, paso);
  // goma: tres dientes junto a la llanta, un resalte a media altura y el canto del flanco
  let anillo = sin((a - .262) * 740) * smoothstep(.262, .266, a) * (1 - smoothstep(.284, .288, a)) * .30 + (exp(-pow((a - .2995) / .0016, 2.0)) - exp(-pow((a - .3035) / .0016, 2.0))) * .55; var n = normalize(m.n + rad * (goma * cara * cerca * anillo));
  let banda = goma * smoothstep(.322, .330, a) * (1 - smoothstep(.45, .75, abs(m.n.x))); var dibujo = vec2f(0); if (banda > .01) { dibujo = banda_de_rodar(i.was, paso) * banda; n = normalize(n + vec3f(dibujo.y * .8, 0, 0)); }      // mojada: los tacos brillan y los canales se quedan negros
  let g = dot(n, v); if (g < .02) { n = normalize(n + v * (.02 - g) * 1.02); } let NoV = max(dot(n, v), .02); let F0 = mix(vec3f(.04), m.base, m.metal); let rough = mix(m.rough, mix(.46, .34, banda), goma); let eb = env_brdf(rough, NoV);
  let pulida = smoothstep(.40, .52, m.base.g) * smoothstep(.5, .9, m.metal); let surco = 1 + pulida * .16 * (1 - smoothstep(.0003, .0011, paso)) * (mancha(vec2f(a * 1500, 3.7)) - .5) * 2;
  let hondo = 1 - smoothstep(.06, .50, i.see.y); let luz = relleno(i.soft, NoV); let suelta = mix(i.soft, luz, max(i.see.y, .55)) * (1 + 1.3 * hondo); let ve = max(mix(i.see.x, i.see.y, rough * rough), .16) * m.cavity; let ancho = max(rough * 6, fino);
  var brillo = reflejo_en(i.p, reflect(-v, n), ancho); if (pulida > .01) { brillo = (brillo * 2 + reflejo_en(i.p, reflect(-v, normalize(n + rad * .20)), ancho) + reflejo_en(i.p, reflect(-v, normalize(n - rad * .20)), ancho) + reflejo_en(i.p, reflect(-v, normalize(n + rad * .42)), ancho + .6) + reflejo_en(i.p, reflect(-v, normalize(n - rad * .42)), ancho + .6)) / 6; }
  var c = m.base * (1 - m.metal * mix(.72, .48, pulida)) * suelta * mix(1, 1.25, goma) + brillo * (F0 * eb.x + eb.y) * (ve * surco * mix(1, 1.2, pulida));
  if (C.sun > 0) { let s = sol_llega(i, normalize(i.normal)); if (s > 0) { c += sol_material(C.sunColor * (C.sun * s), m.base * (1 - m.metal * mix(.72, .48, pulida)), F0, n, v, NoV, max(rough, .16)) * m.cavity; } }
  if (banda > .01) { c = (c * (1 + .9 * banda) + banda * .010 * relleno(i.soft, NoV)) * (1 - .86 * dibujo.x); }
  if (m.coat > .01) { let f = fresnel1(.04, NoV) * m.coat; c = c * (1 - f) + reflejo_en(i.p, reflect(-v, n), max(.25, fino)) * f * ve; } return c;
}
fn solido(i: CarOut, m0: Mat) -> vec3f {
  let paso = max(length(dpdx(i.p)), length(dpdy(i.p))); var m = m0; if (((i.id >> 8u) & 255u) == 12u) { m = detalle(i, m0, paso); }
  let v = normalize(to_car(-i.rel)); var n = m.n; let g = dot(n, v); if (g < .02) { n = normalize(n + v * (.02 - g) * 1.02); } let NoV = max(dot(n, v), .02); let r = reflect(-v, n); let ancho = nivel(r); if (((i.id >> 8u) & 255u) == 13u) { return rueda(i, m, paso, ancho); } let F0 = mix(vec3f(.04), m.base, m.metal); let eb = env_brdf(m.rough, NoV);
  if (((i.id >> 8u) & 255u) == 12u) {                                                    // lo de dentro
    let negro = 1 - smoothstep(.05, .22, lum(m.base)); var L = luz_cabina(i.p, n, v, i.soft, NoV, m.rough, i.golpe); L.difusa *= mix(vec3f(1), vec3f(1.10, 1, .84), C.sun);        // de día el blanco es el del sol, y a la sombra del coche todo saldría azul: el ojo de quien va dentro ya se ha hecho a esa sombra
    let f0 = F0 * eb.x + eb.y;        // negro: 1 = plástico y cuero negros; de noche el ojo se hace a ellos y se tienen que leer
    let cuadro = vec2u(i.uv * vec2f(64, 32)); let canto = pow(1 - NoV, 2.3) * select(.32, 1.7, cuadro.y == 0u && (cuadro.x == 24u || cuadro.x == 25u)) * m.rough;        // borde de luz: la calle de delante asoma por el canto de los asientos; en lo demás, poco, que el salpicadero se ve siempre de refilón
    var o = m.base * (1 - m.metal * .85) * L.difusa * ((1 + 1.5 * negro) * mix(1, m.cavity, .6)) + (reflejo_en(i.p, r, max(m.rough * 6, ancho)) * (cristales(i.p, r, .04 + m.rough * .30) * mix(.25, 1, sat(i.see.x * 1.6)) * (1 + negro)) * (f0 + canto) + L.brillo * f0) * m.cavity + vec3f(.95, .98, 1) * m.luce;
    if (C.sun > 0) { let s = sol_llega(i, normalize(i.normal)); if (s > 0) { o += sol_material(C.sunColor * (C.sun * s * sol_cristal(i.p)), m.base * (1 - m.metal * .85), F0, n, v, NoV, max(m.rough, .2)) * mix(1, m.cavity, .6); } } return o;
  }
  let suelta = mix(i.soft, relleno(i.soft, NoV), i.see.y);
  var ve = mix(i.see.x, i.see.y, m.rough * m.rough) * m.cavity; if (((i.id >> 8u) & 255u) == 9u || ((i.id >> 8u) & 255u) == 10u) { ve = cristales(i.p, r, .05) * mix(.25, 1, sat(i.see.x * 1.6)); } var c = m.base * (1 - m.metal * .85) * (suelta * mix(1, m.cavity, .6) + luz_placa(i.p, n)) + reflejo_en(i.p, r, max(m.rough * 6, ancho)) * (F0 * eb.x + eb.y) * ve;
  var sol = 0.0; if (C.sun > 0) { sol = C.sun * sol_llega(i, normalize(i.normal)); let q = (i.id >> 8u) & 255u; if (q == 9u || q == 10u) { sol *= sol_cristal(i.p); } if (sol > 0) { c += sol_material(C.sunColor * sol, m.base * (1 - m.metal * .85), F0, n, v, NoV, max(m.rough, ancho / 6)) * mix(1, m.cavity, .6); } }
  if (m.coat > .01) { let f = fresnel1(.04, NoV) * m.coat; c = c * (1 - f) + reflejo_en(i.p, r, max(.25, ancho)) * f * ve; if (sol > 0) { c += C.sunColor * (sol * f * sol_brillo(n, v, NoV, max(.10, ancho / 6))); } } return c;
}
/** El conductor dentro del Tesla (pipeline/tesla/piloto.py). Los pliegues y las sombras del mono vienen cocinados en sus hojas (lobe_light); la luz es la de esta cabina: calle, pantalla y tira azul. */
fn piloto(i: CarOut, m: Mat) -> vec3f {
  let v = normalize(to_car(-i.rel)); var n = m.n; if (dot(n, v) < .02) { n = normalize(n + v * (.02 - dot(n, v)) * 1.02); } let NoV = max(dot(n, v), .02); let r = reflect(-v, n); let gn = normalize(mix(m.n, m.g, .7)); let rc = reflect(-v, gn); let ancho = nivel(r); let ancho2 = max(nivel(rc), .25);
  grano = 1.6; let L = lobe_light(i.uv, n, m.r, v, m.rough, NoV); let hueco = m.cavity * mix(.35, 1, sat(L.open * 3)); let nt = normalize(mix(m.g, n, .55)); let F0 = mix(vec3f(.04), m.base, m.metal); let eb = env_brdf(m.rough, NoV); let f0 = F0 * eb.x + eb.y; let negro = 1 - smoothstep(.05, .22, lum(m.base));
  let D = luz_cabina(i.p, nt, v, L.diffuse, NoV, m.rough, vec2f(1)); let canto = pow(1 - NoV, 2.3) * 1.2 * m.rough;
  let calle = smoothstep(0, .5, length(max(abs(C.cam - vec3f(0, -.15, .95)) - vec3f(.72, 1.05, .42), vec3f(0))));                                                      // 1 = se le mira desde la calle: el mono negro detrás del parabrisas se perdía, y se tienen que adivinar hombros y brazos
  var c = m.base * (1 - m.metal) * (D.difusa * 1.8 + vec3f(.030, .031, .036) * (1 + 2.4 * (1 - negro))) * (hueco * (1 + .9 * negro) * (1 + calle * mix(.35, 1.9, negro))) + vec3f(.0085, .0090, .0110) * (calle * negro * hueco * (.3 + .7 * NoV)) + (reflejo_en(i.p, r, max(m.rough * 6, ancho)) * (cristales(i.p, r, .04 + m.rough * .3) * (f0 + canto)) + D.brillo * f0) * hueco;
  if (C.sun > 0) { let s = sol_llega(i, normalize(i.normal)); if (s > 0) { c += sol_material(C.sunColor * (C.sun * s * sol_cristal(i.p)), m.base * (1 - m.metal), F0, n, v, NoV, max(m.rough, .2)) * m.cavity; } }
  let f = fresnel1(.04, max(dot(gn, v), .02)) * m.coat; if (m.coat > .01) { let K = farolas(i.p, gn, v, max(dot(gn, v), .02), .14, vec2f(1)); c = c * (1 - f) + reflejo_en(i.p, rc, ancho2) * (f * cristales(i.p, rc, .04)) + K.brillo * (f * hueco); } return c;
}
/** Pintura de coche: color con partícula metálica debajo, vinilo encima donde lo haya, y la laca que lo refleja todo nítido. */
fn shade_paint(i: CarOut) -> vec4f {
  let w0 = textureSampleBias(tVinilo, sVinilo, i.uv1, -.35) * P.hay; let v = normalize(to_car(-i.rel)); var n = normalize(i.normal); let g = dot(n, v); if (g < .02) { n = normalize(n + v * (.02 - g) * 1.02); } var NoV = max(dot(n, v), .02); var r = reflect(-v, n); var ancho = nivel(r); let paso = max(length(dpdx(i.p)), length(dpdy(i.p)));
  let gira = pow(1 - NoV, 1.6) * P.vinilo.w * .9; let w = vec4f(mix(w0.rgb, w0.gbr * .85 + .05 * w0.a, gira), w0.a); let libre = 1 - w.a;                             // perla: el tono se corre al mirar de lado
  var rough = mix(.30, P.vinilo.x, w.a); var laca = mix(1, P.vinilo.y, w.a); var seda = mix(.008, P.vinilo.z, w.a); let metal = P.metal * libre; var color = P.color * libre + w.rgb; let ejes = plano(n); let q = i.p * ejes;
  // velo de barro: en los bajos y detrás de cada rueda, nunca más de un tercio
  if (P.barro > 0 && i.p.z < .7) { let rueda = exp(-pow((abs(i.p.y + .55) - T_EJE) * 2.4, 2.0)); let b = P.barro * smoothstep(.60 + .08 * rueda, .14, i.p.z + .10 * mancha(q * 9) - .05) * (.45 + .35 * mancha(q * 31) + .45 * rueda); color = mix(color, vec3f(.055, .050, .044), min(b, .4)); laca *= 1 - min(b * 1.5, .7); }
  // donde ha rozado: rayas finas a lo largo del coche hasta la imprimación y, las más hondas, hasta el metal. El dibujo se tiene que seguir leyendo: nunca falta más de un tercio
  if (i.golpe.x > .02) {
    let u = select(q, q.yx, abs(n.z) > max(abs(n.x), abs(n.y))); let raya = mancha(vec2f(u.x * 2.3, u.y * 110)) * .62 + mancha(vec2f(u.x * 7 + 31, u.y * 300 + 7)) * .38; let falta = i.golpe.x * (.14 + .30 * mancha(u * vec2f(1.7, 4) + 3));
    let quita = mix(smoothstep(falta + .05, falta - .03, raya), falta * .5, smoothstep(.002, .007, paso)) * .9; color = mix(color, mix(vec3f(.42, .42, .41), vec3f(.24, .25, .27), smoothstep(falta - .03, falta - .16, raya)), quita); laca *= 1 - quita; rough = mix(rough, .42, quita);
  }
  // gota posada: una lente. Refleja la calle entera en pequeño y oscurece su borde
  if (P.gotas > 0) { let o = gotas(q, paso, P.gotas * select(.42, .85, n.z > .5), 1, false); if (o.z > 0) { let t = ejes * o.xy; n = normalize(n + (t - n * dot(n, t)) * 1.15 * o.z); NoV = max(dot(n, v), .02); r = reflect(-v, n); ancho = max(6 * sqrt(min(1.6 * paso / o.w, 1)) - .75, 0); let l = dot(o.xy, o.xy); color *= mix(1, 1.16 - .62 * l * l - .30 * o.y, o.z); laca = max(laca, o.z); seda = mix(seda, .008, o.z); } }
  let eb = env_brdf(rough, NoV); let suave = outside_mirror(r, rough) * i.see.x; let chispa = env_brdf(.42, NoV); let soft = i.soft * mix(1, P.gana, w.a * (1 - C.sun));
  var c = color * (1 - metal * .75) * (mix(soft, relleno(soft, NoV), i.see.y) + luz_placa(i.p, n)) + suave * ((.04 * eb.x + eb.y) * w.a * (1 - .5 * laca));
  if (metal > .001) { c += outside_mirror(r, .42) * i.see.x * min(color * 2.6 + .004, vec3f(1)) * (metal * (chispa.x + chispa.y)); }
  var sol = 0.0; if (C.sun > 0) { sol = sol_llega(i, normalize(i.normal)); if (sol > 0) { let e = C.sunColor * (C.sun * sol); c += sol_material(e, color * (1 - metal * .75), vec3f(.04 * w.a * (1 - .5 * laca)), n, v, NoV, rough); if (metal > .001) { c += e * min(color * 2.6 + .004, vec3f(1)) * (metal * sol_brillo(n, v, NoV, .42)); } } }
  if (laca > .001) { let f = fresnel1(.04, NoV) * laca; c = c * (1 - f) + reflejo_en(i.p, r, max(seda * 6, ancho)) * (f * i.see.x); if (sol > 0) { c += C.sunColor * (C.sun * sol * laca * fresnel1(.04, sat(dot(v, normalize(C.sunDir + v)))) * sol_brillo(n, v, NoV, max(seda, ancho / 6))); } }
  return vec4f(c, tag(i));
}

/** Alpha of the picture = which part of the car this is, for the anti-aliasing: (node + 1) / 64. Parts that hang loose (nodes from 64 on) go with the bodywork, those on the road (bit 22) belong to the world. */
fn tag(i: CarOut) -> f32 { let k = i.id & 255u; return select(select(f32(k + 1u) / 64.0, .5, k >= 64u), 1.0, ((i.id >> 22u) & 1u) == 1u); }

fn shade_opaque(i: CarOut) -> vec4f { let m = material(i); if (U.luz > 0) { return vec4f(solido(i, m), tag(i)); } if (U.piloto > 0) { return vec4f(piloto(i, m), tag(i)); } var c = car_shade(i, m); if (U.emit > 0) { c += textureSample(tEmit, linearClamp, i.uv).rgb * U.emit; } return vec4f(c, tag(i)); }
fn shade_cutout(i: CarOut) -> vec4f { let m = material(i); let a = textureSample(tBase, linearClamp, i.uv).a; let c = car_shade(i, m); if (a < .5) { discard; } return vec4f(c, tag(i)); }
fn shade_emissive(i: CarOut) -> vec4f { let m = material(i); return vec4f(car_shade(i, m) + textureSample(tEmit, linearClamp, i.uv).rgb * max(U.emit, 1), tag(i)); }
fn shade_screen(i: CarOut) -> vec4f { let c = textureSample(screenTex, linearClamp, i.uv).rgb; let v = normalize(C.cam - i.p); let n = normalize(i.normal); let f = fresnel1(.04, max(dot(n, v), .02)); return vec4f(c * C.screenGain + inside_mirror(i.p, reflect(-v, n), .12) * f, tag(i)); }
fn shade_led(i: CarOut) -> vec4f {
  let k = (i.id >> 8u) & 255u; let on = f32((C.leds >> k) & 1u); let col = select(select(vec3f(2.2, .033, .011), vec3f(1.8, .576, .018), k < 8u), vec3f(.032, 1.6, .096), k < 5u); let v = normalize(C.cam - i.p); let n = normalize(i.normal); let f = max(dot(n, v), 0.0);
  return vec4f(col * (on * (.35 + .65 * f) + .004) + inside_mirror(i.p, reflect(-v, n), .2) * .05, tag(i));
}
/** Los tres espejos del Tesla con imagen propia (espejos.ts, mismos sitios y lentes). Cada uno se supone bien puesto para quien mira, y abre mas que uno plano. xyz = lo que se ve; w = 0: sin imagen. */
fn espejo_vivo(k: i32, v: vec3f) -> vec4f {
  let de = array<vec3f, 3>(vec3f(-.006, .30, 1.226), vec3f(-.94, .57, .985), vec3f(.94, .57, .985))[k]; let mira = normalize(array<vec3f, 3>(vec3f(0, -1, -.015), vec3f(-.21, -1, -.05), vec3f(.21, -1, -.05))[k]); let lente = array<vec2f, 3>(vec2f(.445, .115), vec2f(.25, .20), vec2f(.25, .20))[k];
  let nm = normalize(normalize(C.cam - de) + mira); let r = normalize(mira + (reflect(-v, nm) - mira) * select(4.6, 2.5, k == 0)); let der = normalize(cross(vec3f(0, 0, 1), mira)); let arr = cross(mira, der);
  return retrovisor(k, vec2f(dot(r, der), -dot(r, arr)) / (max(dot(r, mira), .05) * lente) * .5 + .5);
}
fn shade_mirror(i: CarOut) -> vec4f { let v = normalize(to_car(-i.rel)); let n = normalize(i.normal); if (U.luz > 0) {
    if (((i.id >> 8u) & 255u) != 9u) { let e = espejo_vivo(select(1, 2, i.p.x > 0), v); if (e.w > .5) { return vec4f(e.rgb * .80, tag(i)); } return vec4f(reflejo_en(i.p, reflect(-v, n), 0) * (.85 * i.see.x), tag(i)); }
    // el retrovisor de dentro, puesto a la altura de quien mira: por él se ve la luneta, y alrededor el techo, los montantes y los asientos
    // abre dos veces y media más que uno plano, como un espejo panorámico: así cabe la luneta entera y la calle se reconoce
    let hacia = normalize(C.cam - vec3f(-.006, .30, 1.226)); let nm = normalize(hacia + vec3f(0, -1, -.015)); let r0 = reflect(-hacia, nm); let r = normalize(r0 + (reflect(-v, nm) - r0) * 2.5); let vivo = espejo_vivo(0, v); let c = select(outside_mirror(r, .02), vivo.rgb, vivo.w > .5) * .5;
    let q = i.p + r * ((-1.9 - i.p.y) / min(r.y, -.05)); let hueco = smoothstep(.60, .54, abs(q.x)) * smoothstep(1.03, 1.06, q.z) * smoothstep(1.40, 1.36, q.z); return vec4f(c * .8 * hueco + vec3f(.0022, .0022, .0026), tag(i));
  } return vec4f(outside_mirror(reflect(-v, n), .03) * .75, tag(i)); }
fn shade_lamp(i: CarOut) -> vec4f { let m = material(i); let q = (i.id >> 8u) & 255u; if (U.luz > 0) { let c = textureSample(screenTex, linearClamp, (i.uv * vec2f(2048, 1024) - vec2f(1064.5, 48.5)) / vec2f(759, 447)).rgb; var k = m; k.base = select(m.base, vec3f(.001), q == 9u); let paso = max(length(dpdx(i.p)), length(dpdy(i.p))); var o = solido(i, k);
    if (q == 9u) { let h = huellas((i.uv * vec2f(2048, 1024) - vec2f(1064.5, 48.5)) / vec2f(759, 447) * vec2f(.341, .217), paso); let v = normalize(to_car(-i.rel)); let L = farolas(i.p, m.g, v, max(dot(m.g, v), .05), .5, vec2f(i.see.x * .5 + .5)); o += c * (.38 * (1 - .10 * h.x)) + (i.soft * 4 + L.difusa * LUZ_FAROLA + L.brillo * .04 + vec3f(.014, .018, .028)) * (h.x * .042 + h.y * .30); } else { o += tesla_lamp(i, q) * (1 - smoothstep(.45, .7, max(i.golpe.x, i.golpe.y))); } return vec4f(o, select(tag(i), .74, q == 9u)); }       /* .74: es la pantalla, y el suavizado no debe mezclar sus cifras con las de antes (taa.wgsl) */ var c = car_shade(i, m); let on = select(0.0, F.lamps[(q - 1u) & 3u], q > 0u && q < 5u); c += select(textureSample(tEmit, linearClamp, i.uv).rgb * max(U.emit, 1), beside_lens(i.p, normalize(C.cam - i.p)), q == 1u || q == 2u) * on; return vec4f(c, tag(i)); }
/** Dedos y polvo en la pantalla. x = grasa: yemas donde se toca de verdad (la barra de abajo) y arrastres por el plano; y = motas. q = metros desde la esquina de arriba a la izquierda. */
fn huellas(q: vec2f, paso: f32) -> vec2f {
  var o = vec2f(0); for (var k = 0u; k < 14u; k++) {
    let h = hash_u(k * 7919u + 13u); let a = vec2f(f32(h & 1023u), f32((h >> 10u) & 1023u)) / 1023; let abajo = k < 6u; let c = select(vec2f(.130 + a.x * .190, .035 + a.y * .130), vec2f(.030 + a.x * .285, .200 + a.y * .010), abajo); let g = -1.15 + .7 * a.y; let d = q - c; let e = vec2f(dot(d, vec2f(cos(g), sin(g))), dot(d, vec2f(-sin(g), cos(g)))); let largo = select(.0088, .021, !abajo && (h >> 29u) < 2u);
    o.x = max(o.x, (1 - smoothstep(.45, 1.0, length(e / vec2f(largo, .0072)))) * (.45 + .55 * a.x) * (.75 + .25 * mancha(e * 900))); }
  o.x = max(o.x, .35 * smoothstep(.52, .80, mancha(q * vec2f(26, 19) + 5)));
  let g = q / .0045; let c = vec2u(vec2i(floor(g)) + 64); let h = hash_u((c.x * 73856093u) ^ (c.y * 19349663u)); if ((h & 7u) < 3u) { let r = .00010 + .00016 * f32((h >> 3u) & 31u) / 31; let b = max(paso * .7, r); o.y = (1 - smoothstep(b * .6, b * 1.3, length((fract(g) - .2 - .6 * vec2f(f32((h >> 8u) & 255u), f32((h >> 16u) & 255u)) / 255) * .0045))) * min(1, r * r / (b * b)); } return o;
}
/** El 9 es la pantalla del centro (arriba, en shade_lamp): enseña lo que dibuja src/tesla/pantalla.ts con la luz baja, como de noche. Su zona en la hoja es PANTALLA, en pipeline/tesla/comun.py. */
/** Luz propia de cada pieza encendida: módulos LED del faro, tira de día, pilotos, freno e intermitentes. Las medidas son las del faro del modelo (fuente_coche/bl/coche.py); la fuerza, la de sus fotos. */
fn tesla_lamp(i: CarOut, q: u32) -> vec3f {
  let v = normalize(to_car(-i.rel)); let n = normalize(i.normal); let x = abs(i.p.x); let z = i.p.z; let lado = select(1u, 2u, i.p.x > 0); let mio = (u32(C.spare) & lado) != 0u; let late = select(0.0, 1.0, mio && fract(F.time * 1.45) < .52); let frente = max(dot(n, v), 0); var e = vec3f(0);
  if (q == 1u) {
    // cinco lentes por lado; de frente y por debajo del corte deslumbran, de lado se ve el reflector encendido
    var m = array<vec4f, 5>(vec4f(.545, .680, .026, .020), vec4f(.608, .682, .026, .022), vec4f(.672, .685, .026, .024), vec4f(.745, .696, .017, .025), vec4f(.783, .702, .013, .022)); var a = 0.0; var halo = 0.0;
    for (var k = 0; k < 5; k++) { let d = abs(vec2f(x, z) - m[k].xy) - m[k].zw; let s = max(d.x, d.y); a = max(a, 1 - smoothstep(-.004, .0015, s)); halo += exp(-max(s, 0) * 60); }
    let recto = max(v.y, .1); let off = vec2f(v.x, v.z - .03) / recto; let r2 = dot(off, off); let haz = exp(-r2 * 9); let ancho = exp(-r2 * .8);
    e = vec3f(.93, .97, 1) * ((a * (1.6 + 5 * ancho + (26 + 9 * F.lamps.y) * haz) + halo * .10 * (.4 + ancho)) * smoothstep(-.1, .25, v.y) * max(F.lamps.x, F.lamps.y));
  } else if (q == 7u) { e = mix(vec3f(.95, .975, 1) * (7.5 * max(F.lamps.x, .30 * C.sun)) * select(1.0, .06, mio), vec3f(1, .42, .03) * 9, late) * (.45 + .55 * frente); }
  else if (q == 4u) { e = vec3f(1, .012, .006) * ((1.7 * F.lamps.w + 2.6 * F.lamps.z) * (.5 + .5 * frente)); }
  else if (q == 8u) { e = mix(vec3f(1, .012, .006) * (.16 * F.lamps.w + 3.4 * F.lamps.z), vec3f(1, .30, .012) * 4, late) * (.5 + .5 * frente); }
  else if (q == 3u) { e = vec3f(1, .012, .006) * ((.22 * F.lamps.w + 3.4 * F.lamps.z) * (.5 + .5 * frente)); }
  else if (q == 5u) { e = vec3f(1, .012, .006) * (.035 * F.lamps.w) * frente; }
  else if (q == 10u) { e = vec3f(.13, .34, 1) * (.30 - .24 * C.sun); }                         // tira de luz del interior
  else if (q == 11u) { e = vec3f(1, .012, .006) * (11 * F.lamps.z); }          // tercera luz de freno, detrás de la luneta
  if (V.kind == 1) { e *= select(.55, .22, q == 11u); }                        // en el espejo del suelo: con toda su fuerza, los tres rojos del freno se juntaban en un bloque
  return e;
}
/** Iridium visor of the helmet: an opaque mirror whose colour changes with the angle. The atlas holds the colour seen straight on, with dust and scratches. */
fn iridium(facing: f32) -> vec3f { return mix(mix(vec3f(.27, .285, .31), vec3f(.30, .33, .40), sat(facing / .45)), mix(vec3f(.40, .40, .54), vec3f(.62, .60, .66), sat((facing - .78) / .22)), smoothstep(.45, .78, facing)); }
fn shade_visor(i: CarOut) -> vec4f {
  var m = material(i); let v = normalize(C.cam - i.p); let k = iridium(1 - pow(max(dot(m.n, v), 0), .84)) / vec3f(.27, .285, .31); m.base = min(m.base * k, vec3f(1)); m.metal = 1; m.coat = 0; if (U.piloto > 0) { return vec4f(piloto(i, m), tag(i)); } return vec4f(car_shade(i, m), tag(i));
}
/** Panes. Seen from outside they carry dirt and stickers: orm.r = how much of the glass is covered, base = the colour of that. */
/** Cuánto falta para el borde del trozo más cercano: 0 en la raja. */
fn rajas(q: vec2f) -> f32 {
  let i = floor(q); let f = q - i; var a = 9.0; var b = 9.0; for (var k = 0; k < 9; k++) { let g = vec2f(f32(k % 3) - 1, f32(k / 3) - 1); let c = vec2u(vec2i(i + g) + 65536); let h = hash_u((c.x * 73856093u) ^ (c.y * 19349663u)); let v = g + vec2f(f32(h & 0xffffu), f32(h >> 16u)) / 65535 - f; let d = dot(v, v); if (d < a) { b = a; a = d; } else if (d < b) { b = d; } } return sqrt(b) - sqrt(a);
}
/** Cristal con un golpe encima: x = lo que blanquea, y = 1 donde ya no queda. El parabrisas se raja y aguanta; los demás se hacen granos y se caen. */
fn roto(i: CarOut, paso: f32) -> vec2f {
  let g = max(i.golpe.x * .7, i.golpe.y); let n = normalize(i.normal); let q = i.p * plano(n); let parabrisas = i.p.y > .25 && n.z * sign(n.z) > .3; let escala = select(95.0, 11.0, parabrisas); let ancho = paso * escala * .8; let linea = 1 - smoothstep(.01 + ancho * .3, .05 + ancho, rajas(q * escala) + rajas(q * escala * .37) * select(0.0, .3, parabrisas));
  return vec2f(linea * smoothstep(.12, .35, g) * select(.55, .8, parabrisas) / (1 + ancho * 2), select(step(1.18, g + mancha(q * 7) * .55 + mancha(q * 31) * .25), 0.0, parabrisas));
}
/** Limpiaparabrisas: dos escobillas que giran a la vez, una ida y vuelta cada CADA segundos. El modelo no las trae y en el coche real, paradas, se esconden bajo el capó: se dibujan en el propio cristal.
 *  x = segundos desde que una barrió este punto (9: no llega ninguna), y = escobilla o brazo delante (0..1), z = metros al eje, para el rastro. */
const CADA = 7.0;
fn limpia(p: vec3f, paso: f32) -> vec3f {
  let q = vec2f(p.x, (p.z - .886) * .461 - (p.y - 1.217) * .887); let t = fract(F.time / CADA) * CADA; let tope = 1.68; let va = t < 1.6; let a = select(0.0, tope * .5 * (1 - cos(PI * t / .8)), va); let giro = select(0.0, tope * .5 * PI / .8 * abs(sin(PI * t / .8)), va); var o = vec3f(9, 0, 0);
  for (var k = 0; k < 2; k++) {
    let d = q - select(vec2f(-.58, -.03), vec2f(-.02, -.03), k == 1); let r = length(d); let r0 = select(.16, .12, k == 1); let r1 = select(.86, .66, k == 1); let f = atan2(d.y, d.x); let falta = abs(f - a) * r;
    let corre = giro * r * .004; let grueso = select(.0065, .0085, r < (r0 + r1) * .5) + corre; if (r < r1 && d.y > -.03) { o.y = max(o.y, (1 - smoothstep(grueso, grueso + max(paso * 1.5, .0015), falta)) * mix(1, .0075 / (.0075 + corre), .45)); }          // el brazo llega hasta la mitad de la goma; corre = lo que se emborrona al girar
    if (r > r0 && r < r1 && f > 0 && f < tope) { let u = .8 * acos(1 - 2 * f / tope) / PI; var hace = t + CADA - 1.6 + u; if (t >= 1.6 - u) { hace = t - 1.6 + u; } else if (t >= u) { hace = t - u; } if (hace < o.x) { o.x = hace; o.z = r; } }
  }
  return o;
}
/** Lo mismo, solo si el cristal es el parabrisas y hay agua que quitar. */
fn barrido(i: CarOut, n: vec3f, paso: f32) -> vec3f { if (P.gotas <= 0 || i.p.y < .1 || abs(n.x) > .7 || abs(n.y) < .15) { return vec3f(9, 0, 0); } return limpia(i.p, paso); }
// ---- agua en los cristales. Todo devuelve lo mismo: xy = sitio dentro de la gota, de -1 a 1; z = cuánto tapa; w = su radio (m)
/** Una capa de gotas posadas: una por celda como mucho, casi todas cerca del radio menor. Cada una dura unos segundos y cae otra en otro sitio. La que no llega a un punto de la imagen no desaparece: se aclara según lo que tapa. */
fn posadas(o: vec4f, q: vec2f, paso: f32, lado: f32, radios: vec2f, cuantas: f32, vida: f32, k: u32) -> vec4f {
  let g = q / lado + f32(k) * 17.31 + 4096; let c = vec2u(floor(g)); var h = hash_u((c.x * 73856093u) ^ (c.y * 19349663u) ^ (k * 83492791u)); let t = F.time / (vida * (.7 + f32((h >> 4u) & 15u) / 16)) + f32(h >> 20u) / 4096; h = hash_u(h ^ u32(t)); if (f32(h & 255u) > cuantas * 255) { return o; }
  let e = fract(t); let a = f32((h >> 8u) & 255u) / 255; let r = mix(radios.x, radios.y, a * a * a) * smoothstep(0, .012, e) * smoothstep(1.0, .75, e); if (r < radios.x * .5) { return o; } let b = max(r, paso * .7);
  var d = (fract(g) - .5) * lado - (vec2f(f32((h >> 16u) & 255u), f32(h >> 24u)) / 255 - .5) * max(lado - 2.4 * b, 0); var forma = 1.0; let gorda = smoothstep(.0016, .0032, r); if (gorda > 0) { let f = atan2(d.y, d.x); forma = 1 + gorda * (.11 * sin(2 * f + a * 40) + .08 * sin(3 * f + a * 90)); d.y *= 1 - .15 * gorda; }           // las gordas pesan: un poco colgadas y de borde irregular
  let l = length(d) / (b * forma); let canto = min(paso / b, .9); let z = (1 - smoothstep(1 - canto * .6, 1 + canto * .5, l)) * min(1, r * r / (b * b)); return vec4f(mix(o.xy, d / (b * forma), z), max(o.z, z), mix(o.w, r, z));
}
/** Regueros: gotas gordas que corren y dejan detrás un hilo de agua que se va rompiendo en cuentas. Con el coche parado caen a plomo; con la velocidad se tumban hacia atrás. q = (adelante, arriba). */
fn regueros(o0: vec4f, q: vec2f, paso: f32, cuantos: f32) -> vec4f {
  var o = o0; let v = F.speed; let cae = normalize(vec2f(-v / 8, -1)); let cruza = vec2f(-cae.y, cae.x); let a = dot(q, cae); let b = dot(q, cruza);
  for (var k = 0u; k < 2u; k++) {
    let ancho = select(.034, .021, k == 0u); let largo = select(.62, .40, k == 0u); let carril = b / ancho + f32(k) * .37 + 512; let n = floor(carril); let h0 = hash_u((u32(n) * 73856093u) ^ (k * 19349663u)); let va = (.035 + .10 * f32(h0 & 255u) / 255) * (1 + min(abs(v), 40) / 7);
    let x = (a - va * F.time - .02 * sin(F.time * 1.3 + f32(n))) / largo - f32((h0 >> 8u) & 255u) / 255 + 65536; let h = hash_u(h0 ^ u32(floor(x))); if (f32(h & 255u) > cuantos * 255) { continue; } let f = fract(x);
    let r = mix(.0017, .0034, f32((h >> 8u) & 255u) / 255); let tras = (1 - f) * largo; let d = (fract(carril) - .5) * ancho - (mancha(vec2f(a * 23 + n * 7.1, n * 3.3)) - .5) * ancho * .6; let cola = largo * (.30 + .45 * f32((h >> 16u) & 255u) / 255);
    // el hilo: estrecho, más fino cuanto más viejo, y al final cuentas sueltas
    if (tras < cola) { let viejo = tras / cola; let w = max(r * (.62 - .34 * viejo), paso * .5); let cuentas = mix(1, smoothstep(.42, .62, mancha(vec2f(a * 260, n * 5.7))), smoothstep(.12, .45, viejo)); let z = (1 - smoothstep(1 - min(paso / w, .9) * .6, 1 + min(paso / w, .9) * .5, abs(d) / w)) * cuentas * (1 - viejo * viejo) * min(1, r * .5 / w) * .9; o = vec4f(mix(o.xy, cruza * (d / w), z), max(o.z, z), mix(o.w, w, z)); }
    // la gota que corre, alargada
    let u = select(-tras, f * largo, f < .5); let e = vec2f(u / (r * select(1.9, 1.15, u > 0)), d / r); let l = length(e); let z = 1 - smoothstep(1 - min(paso / r, .9) * .6, 1 + min(paso / r, .9) * .5, l); o = vec4f(mix(o.xy, cae * e.x + cruza * e.y, z), max(o.z, z), mix(o.w, r, z));
  } return o;
}
/** El agua que hay en este punto del cristal: muchas gotas menudas, pocas gordas y, en las ventanillas, regueros. hace = segundos desde la última pasada de la escobilla: las gotas vuelven poco a poco. */
fn gota_cristal(i: CarOut, paso: f32, hace: f32) -> vec4f {
  let n = normalize(i.normal); let q = i.p * plano(n); let lado = abs(n.x) > .6; let w = P.gotas * 1.8 * select(select(.75, .55, i.p.y > 0 && n.z > .3), 1.0, lado) * select(smoothstep(.2, 5.6, hace), 1.0, hace > 8.9); if (w <= 0) { return vec4f(0); }
  var o = posadas(vec4f(0), q, paso, .0042, vec2f(.0004, .0011), .62 * w, 23, 1u); o = posadas(o, q, paso, .0085, vec2f(.0009, .0022), .50 * w, 17, 2u); o = posadas(o, q, paso, .023, vec2f(.0020, .0040), .34 * w, 13, 3u); o = posadas(o, q, paso, .071, vec2f(.0036, .0058), .20 * w, 9, 4u); if (lado) { o = regueros(o, q, paso, .40 * w); } return o;
}
/** Lo que el parabrisas pone encima de la calle a pleno sol, visto desde dentro: el salpicadero reflejado y el polvo del cristal. El rayo baja hasta la tapa, que es casi plana (z .93, y de .61 a 1.05), y allí se mira si da el sol. Va el doble de claro que en la cuenta exacta: sobre lo oscuro se tiene que notar, y sobre la calzada apenas es un 5 %. */
fn velo_parabrisas(i: CarOut, n: vec3f, r: vec3f, NoV: f32) -> vec3f {
  let calle = sun_visible(i.rel, vec3f(0), i.pos.xy) * C.sun; var c = C.sunColor * (calle * step(0, dot(C.sunDir, vec3f(0, .461, .887))) * .0004 * (.6 + .8 * mancha(i.p.xy * vec2f(7, 11)))); if (r.z > -.05 || i.p.z < .935) { return c; }
  let h = i.p + r * ((.930 - i.p.z) / r.z); let tapa = smoothstep(.600, .650, h.y) * smoothstep(1.075, 1.045, h.y) * smoothstep(.70, .64, abs(h.x)); if (tapa <= 0) { return c; } let j = (h.y - (.986 - .22 * h.x * h.x)) / .007;
  let sol = calle * own_shadow(h, vec3f(0, 0, 1), i.pos.xy) * sol_cristal(h) * max(C.sunDir.z, 0) / PI; return c + (C.sunColor * sol + i.soft) * (.016 * 4.2 * fresnel1(.04, NoV) * tapa * (1 - .55 * exp(-j * j)));
}
/** Cuánta luz dejan pasar los cristales vistos desde fuera; lo cambia cada mundo (mundo.ts). */
const LUNAS = 1.0;
fn shade_glass(i: CarOut) -> vec4f {
  let paso = max(length(dpdx(i.p)), length(dpdy(i.p))); let v = normalize(to_car(-i.rel)); var n = normalize(i.normal); let dorso = dot(n, v) < 0; if (dorso) { n = -n; } let NoV = max(dot(n, v), .02); let t = textureSample(tBase, linearClamp, i.uv); let r = reflect(-v, n); let ancho = nivel(r);
  if (U.luz > 0) { var raja = 0.0; if (max(i.golpe.x, i.golpe.y) > .12) { let q = roto(i, paso); if (q.y > .5) { discard; } raja = q.x; }                                                        // luna del Tesla: tiñe lo de detrás (alfa de su cuadro = lo que deja pasar) y refleja por sus dos caras. Por dentro, al trasluz, solo tiñe
    let f = fresnel1(.04, NoV); let pasa = pow(max(t.a, .001), .6 + .4 / max(NoV, .3)) * select(LUNAS, 1.0, dorso); let dos = f * (1 + pasa * pasa * (1 - f)); var c = t.rgb * i.soft; if (dorso) { c += i.soft * f * .4; if (C.sun > 0 && i.p.y > .25 && abs(n.z) > .3) { c += velo_parabrisas(i, n, r, NoV); } } else { c += reflejo_en(i.p, r, ancho) * (dos * mix(i.see.x, 1, .15)); if (C.sun > 0) { let s = sol_llega(i, n); if (s > 0) { c += C.sunColor * (C.sun * s * dos * sol_brillo(n, v, NoV, max(.06, ancho / 6))); } } } var tapa = 1 - pasa * (1 - sat(dos));
    let w = barrido(i, n, paso);
    if (P.gotas > 0) {
      let o = gota_cristal(i, paso, w.x);
      if (o.z > 0) {                                                       // una gota es una lente: por dentro enseña la calle pequeña y del revés, muy doblada en el borde, y el canto es negro porque ahí la luz ya no sale; por fuera, un puntito que brilla sobre lo oscuro
        let t = plano(n) * o.xy; let l = min(length(o.xy), 1); let giro = t - n * dot(n, t); let abre = min(paso / max(o.w, 1e-4), 1);
        if (dorso) { let ve = reflejo_en(i.p, normalize(-v - giro * (.36 + .70 * l * l * l)), max(6 * sqrt(min((.36 + 1.6 * l * l * l) * abre * .22, 1)) - .75, 0)) * ((1.15 - 1.0 * smoothstep(.66, .98, l)) * mix(.3, 1, pasa));        // más nítida de lo que toca: así cada gota enseña un trozo distinto
          c = mix(c, ve, o.z * .94); tapa = mix(tapa, 1, o.z * .94); }
        else { let m = normalize(n + giro * 1.15); let g = fresnel1(.04, max(dot(m, v), .02)); c = mix(c, reflejo_en(i.p, reflect(-v, m), max(6 * sqrt(min(1.6 * abre, 1)) - .75, 0)) * g * 1.4 + i.soft * (.05 * (1 - .8 * o.y)), o.z); }
      }
    }
    if (w.x < 1.6) { let rastro = smoothstep(.5, .95, mancha(vec2f(w.z * 170, w.x * 2.3))) * pow(1 - w.x / 1.6, 1.5) * smoothstep(0, .05, w.x) * select(.45, 1.0, dorso); c += (i.soft + .010) * (.10 * rastro); tapa = mix(tapa, 1, .08 * rastro); }        // el velo de agua que deja la goma, y se seca
    c = mix(c, i.soft * .05 + .0012, w.y); tapa = mix(tapa, 1, w.y);
    return vec4f(mix(c, (i.soft + .02) * .55, raja), mix(tapa, .9, raja));
  }
  if (U.inside > .5) { let f = fresnel1(.04, NoV) * 1.8; var c: vec3f; if (dot(C.cam - C.panoPos, C.cam - C.panoPos) < 1.4) { c = inside_mirror(i.p, r, .04); } else { c = outside_mirror(r, .02); } return vec4f(c * f, sat(f + .08)); }
  let print = ((i.id >> 8u) & 255u) == 1u; let cover = textureSample(tOrm, linearClamp, i.uv).r; let f = fresnel1(.04, NoV) * select(1.8, 1.0, print); let L = lobe_light(i.uv, n, n, v, .6, NoV);
  var c = t.rgb * L.diffuse * cover + outside_mirror(r, .02 + .5 * cover) * f * sat(L.open * 1.3 + .1);
  if (C.sun > 0) { let l = C.sunDir; let NoL = dot(n, l); if (NoL > 0) { let e = C.sunColor * C.sun * NoL * sun_visible(i.rel, vec3f(0), i.pos.xy); let h = normalize(l + v); c += e * (t.rgb * cover / PI + f * ggx(sat(dot(n, h)), NoL, NoV, .06 + .4 * cover)); } }
  return vec4f(c, 1 - (1 - cover) * (1 - sat(f)) * select(.91, 1.0, print));
}

// every kind for one target (world, bonnet) and for two (cabin: colour and movement)
@fragment fn car_opaque(i: CarOut) -> @location(0) vec4f { return shade_opaque(i); }
@fragment fn car_opaque_two(i: CarOut) -> Two { return Two(shade_opaque(i), moved(i)); }
@fragment fn car_paint(i: CarOut) -> @location(0) vec4f { return shade_paint(i); }
@fragment fn car_paint_two(i: CarOut) -> Two { return Two(shade_paint(i), moved(i)); }
@fragment fn car_cutout(i: CarOut) -> @location(0) vec4f { return shade_cutout(i); }
@fragment fn car_cutout_two(i: CarOut) -> Two { return Two(shade_cutout(i), moved(i)); }
@fragment fn car_emissive(i: CarOut) -> @location(0) vec4f { return shade_emissive(i); }
@fragment fn car_emissive_two(i: CarOut) -> Two { return Two(shade_emissive(i), moved(i)); }
@fragment fn car_screen(i: CarOut) -> @location(0) vec4f { return shade_screen(i); }
@fragment fn car_screen_two(i: CarOut) -> Two { return Two(shade_screen(i), moved(i)); }
@fragment fn car_led(i: CarOut) -> @location(0) vec4f { return shade_led(i); }
@fragment fn car_led_two(i: CarOut) -> Two { return Two(shade_led(i), moved(i)); }
@fragment fn car_mirror(i: CarOut) -> @location(0) vec4f { return shade_mirror(i); }
@fragment fn car_mirror_two(i: CarOut) -> Two { return Two(shade_mirror(i), moved(i)); }
@fragment fn car_lamp(i: CarOut) -> @location(0) vec4f { return shade_lamp(i); }
@fragment fn car_lamp_two(i: CarOut) -> Two { return Two(shade_lamp(i), moved(i)); }
@fragment fn car_visor(i: CarOut) -> @location(0) vec4f { return shade_visor(i); }
@fragment fn car_visor_two(i: CarOut) -> Two { return Two(shade_visor(i), moved(i)); }
@fragment fn car_glass(i: CarOut) -> @location(0) vec4f { return shade_glass(i); }
/** Only the alpha of the picture: lettering and thick dirt on the panes move with the car, what one sees through the glass does not. */
@fragment fn car_print(i: CarOut) -> @location(0) vec4f {
  let paso = max(length(dpdx(i.p)), length(dpdy(i.p))); let c = textureSample(tOrm, linearClamp, i.uv).r;
  if (U.luz > 0) { let w = barrido(i, normalize(i.normal), paso); if (dot(i.normal, to_car(-i.rel)) > 0 || P.gotas <= 0 || (gota_cristal(i, paso, w.x).z < .35 && w.y < .5)) { discard; } } else if (c < .5) { discard; } return vec4f(0, 0, 0, .5);      // en el Tesla, las gotas y la escobilla vistas desde dentro: van con el coche, no con la calle
}
