// Lo demas: hierro de las farolas, barreras de plastico, pretil; las luces mismas; y el agua del puerto.
struct ObjetoIn { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) @interpolate(flat) mat: vec4u }
@vertex fn objeto_vs(v: CiudadVertex) -> ObjetoIn {
  var o: ObjetoIn; o.rel = v.pos - V.cam; let m = vec4u(v.mat * 255 + .5);
  // las hojas de palmera se mecen: uv.x = lo lejos que esta del tronco
  if (m.x == 8u) { let k = v.uv.x * v.uv.x + .25 * v.uv.y * v.uv.x; let f = f32(m.y) * .37 + v.pos.x * .13; let t = F.time; o.rel += vec3f(sin(t * 1.1 + f) * .11 + sin(t * 2.7 + f * 2.1) * .035, sin(t * .9 + f * 1.3) * .08, sin(t * 1.6 + f * .7) * .09) * k; }
  o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = oct_decode(v.nrm); o.uv = v.uv; o.mat = m; return o; }
const LONAS = array<vec3f, 8>(vec3f(.30, .030, .025), vec3f(.030, .085, .20), vec3f(.035, .13, .065), vec3f(.36, .19, .035), vec3f(.05, .05, .055), vec3f(.22, .06, .03), vec3f(.50, .46, .38), vec3f(.33, .016, .020));
const PIEDRAS = array<vec3f, 4>(vec3f(.40, .37, .32), vec3f(.52, .50, .46), vec3f(.34, .30, .24), vec3f(.44, .42, .39));
const ESMALTES = array<vec3f, 8>(vec3f(.028), vec3f(.60), vec3f(.33, .02, .02), vec3f(.02, .05, .16), vec3f(.035, .040, .038), vec3f(.42, .30, .02), vec3f(.02, .07, .22), vec3f(.02, .13, .05));
fn objeto_color(i: ObjetoIn, front: bool) -> vec3f {
  var s = surface_default(); let pos = i.rel + V.cam; let n = normalize(i.normal) * select(-1.0, 1.0, front); let w = max(fwidth(i.uv.x), fwidth(i.uv.y)); let wz = max(fwidth(pos.z), 1e-4); let nf = textureSampleLevel(noiseTex, softRepeat, i.uv / 1.3 + pos.xy * .11, N_ROAD, log2(w * 550)); s.normal = n; s.geo = n; s.coatNormal = n; s.f0 = .04; s.coat = .35 * nf.x; s.coatRough = .12;
  switch i.mat.x {
    case 0u: { s.albedo = vec3f(.022, .026, .025); s.rough = .42; }
    case 1u: { s.albedo = vec3f(.42, .42, .43); s.metal = 1; s.rough = .38 + .2 * nf.y; }
    case 2u: { s.albedo = vec3f(.24, .225, .20) * (.7 + .5 * nf.x); s.rough = .8; s.coat = .5 * nf.y; s.coatRough = .25; }
    case 3u: { s.albedo = vec3f(.50, .030, .022) * (.75 + .35 * nf.x); s.rough = .40; }
    case 4u: { s.albedo = vec3f(.60, .59, .57) * (.72 + .36 * nf.x); s.rough = .42; }
    case 6u: {                                                                // toldo: lona a rayas; por debajo la luz la atraviesa
      var L = LONAS; let c = L[i.mat.y & 7u]; let raya = tramo(fract(i.uv.x / .36), 0, .5, w / .36); s.albedo = mix(c, mix(vec3f(.56, .53, .47), c, step(6.5, f32(i.mat.y & 7u))), raya * step(f32(i.mat.y & 7u), 5.5)) * (.75 + .35 * nf.x); s.rough = .9; s.coat = .08; s.trans = .35;
    }
    case 7u: { s.albedo = vec3f(.17, .085, .04) * (.55 + .75 * nf.x); s.rough = .5; s.coat = .6; }
    case 8u: { s.albedo = mix(vec3f(.055, .095, .026), vec3f(.13, .14, .045), f32(i.mat.y) / 255 * .6 + .4 * i.uv.x) * (.7 + .5 * nf.y); s.rough = .5; s.trans = .30; s.coat = .25; }
    case 9u: { let r = fract(pos.z / .17 + .3 * nf.x); s.albedo = mix(vec3f(.13, .10, .07), vec3f(.055, .042, .030), smoothstep(.55, 1.0, r)) * (.6 + .7 * nf.y); s.rough = .9; s.coat = .15; }
    case 10u: { var L = PIEDRAS; s.albedo = L[i.mat.y & 3u] * (.70 + .40 * nf.x) * mix(.78, 1.0, smoothstep(.0, .25, nf.z)); s.rough = .8; s.coat = .12; }
    case 11u: { var L = ESMALTES; s.albedo = L[i.mat.y & 7u] * (.70 + .45 * nf.x); s.rough = .38; s.coat = .55; }
    case 12u: {                                                               // aire acondicionado: caja de chapa blanca; por delante, la rejilla redonda con su ventilador. 2 = maquina de azotea, con lamas
      let viejo = f32(i.mat.z) / 255; s.albedo = vec3f(.50, .49, .45) * (.62 + .42 * nf.x) * mix(1.0, .72, viejo); s.rough = .5; s.coat = .3;
      if (i.mat.y == 1u) { let q = (i.uv - vec2f(.40, .5)) * vec2f(.80, .54); let r = length(q); let pr = max(w * .67, 1e-4); let aro = tramo(r / .034 - floor(r / .034), .0, .30, pr / .034); let hueco = 1 - smoothstep(.225 - pr, .225 + pr, r); let fino = smoothstep(.010, .030, pr); s.albedo = mix(s.albedo, mix(vec3f(.012), vec3f(.22), mix(aro, .32, fino)), hueco); let lama = tramo(fract(i.uv.y / .07), 0, .35, w / .07) * step(.74, i.uv.x) * step(abs(i.uv.x - .85), .09) * step(abs(i.uv.y - .5), .36); s.albedo = mix(s.albedo, vec3f(.05), lama * .8); }
      if (i.mat.y == 2u) { let l = tramo(fract(pos.z / .11), 0, .45, wz / .11); s.albedo = vec3f(.20, .20, .205) * mix(1.0, .35, l * step(abs(n.z), .5)) * (.7 + .4 * nf.x); }
    }
    case 13u: {                                                               // pizarra de bar: marco de madera, un titulo y renglones de tiza con su precio
      let q = i.uv; let marco = 1 - tramo(q.x, .07, .93, w) * tramo(q.y, .13, .95, w); let fila = floor(q.y * 11); let fy = fract(q.y * 11); let hs = u32(max(fila, 0.0)) * 7u + i.mat.y * 131u; let h = hash1(hs + 5u); let trazo = step(.20, fract(q.x * 17 + h * 9)) * (.65 + .35 * nf.x);
      var tiza = tramo(fy, .32, .60, w * 11) * max(tramo(q.x, .14, .24 + .36 * h, w) * trazo, tramo(q.x, .74, .86, w)) * step(1.5, fila) * step(fila, 7.5); tiza = max(tiza, tramo(q.y, .80, .89, w) * tramo(abs(q.x - .5), -1, .14 + .14 * hash1(i.mat.y + 77u), w) * step(.25, fract(q.x * 11 + h)));
      s.albedo = mix(mix(vec3f(.016, .019, .017) * (1 + .8 * nf.x), vec3f(.60, .58, .52), tiza * .8), vec3f(.17, .088, .040) * (.7 + .5 * nf.x), marco); s.rough = .8;
    }
    default: { s.albedo = vec3f(.03, .12, .06); s.rough = .5; }
  }
  if (i.mat.x == 3u || i.mat.x == 4u) { s.albedo *= mix(.45, 1.0, smoothstep(0.0, .35, pos.z + .15 * nf.y)); }
  let L = ambient_fetch(pos.xy, pos.z); let r = reflect(normalize(i.rel), n); var m = ambient_eval(L, r); if (V.kind == 0) { m = cube_at(i.rel, r, 1.2); } s.ao = mix(1.0, .55, smoothstep(.25, 0.0, pos.z)); return shade(s, i.rel, L, 0, m) + s.albedo * beside_lamps(i.rel, n, 0);
}
/** Barrotes y hojas: una sola cara pintada por los dos lados. */
@fragment fn reja_fs(i: ObjetoIn, @builtin(front_facing) f: bool) -> @location(0) vec4f { return vec4f(objeto_color(i, dot(normalize(i.normal), i.rel) < 0), 1); }
@fragment fn objeto_fs(i: ObjetoIn, @builtin(front_facing) f: bool) -> @location(0) vec4f { return vec4f(objeto_color(i, true), 1); }

// ---------------------------------------------------------------- manchas de contacto: donde algo pisa el suelo hay menos luz
struct SombraIn { @builtin(position) pix: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) m: vec4f }
@vertex fn sombra_vs(v: CiudadVertex) -> SombraIn { var o: SombraIn; o.pix = V.viewProj * vec4f(v.pos - V.cam, 1); o.uv = v.uv; o.m = v.mat * 255; return o; }
@fragment fn sombra_fs(i: SombraIn) -> @location(0) vec4f { let b = max(i.m.z / 200, .02); let q = max(abs(i.uv) - i.m.xy / 50, vec2f(0)) / b; let k = sat(1 - length(q)); return vec4f(vec3f(1 - i.m.w / 255 * k * k * (1.6 - .6 * k)), 1); }

// ---------------------------------------------------------------- luces
struct LuzIn { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) uv: vec2f, @location(2) @interpolate(flat) mat: vec4u }
@vertex fn luz_vs(v: CiudadVertex) -> LuzIn { var o: LuzIn; o.rel = v.pos - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); o.uv = v.uv; o.mat = vec4u(v.mat * 255 + .5); return o; }
const TONOS = array<vec3f, 6>(vec3f(1, .72, .43), vec3f(1, .82, .60), vec3f(.85, .93, 1.0), vec3f(1, .06, .03), vec3f(.10, 1, .42), vec3f(1, .55, .08));
@fragment fn luz_fs(i: LuzIn) -> @location(0) vec4f {
  var t = TONOS; let du = length(vec2f(dpdx(i.uv.x), dpdy(i.uv.x))); let dv = length(vec2f(dpdx(i.uv.y), dpdy(i.uv.y))); if (i.mat.x == 7u) {                                       // rotulo de la salida
    let c = textureSampleLevel(letreros, linearClamp, vec2f((i.uv.x - .5) * 1.46 + .5, 1 - i.uv.y), 0, 0).r * step(abs(i.uv.x - .5), .34); let raya = step(.5, fract((i.uv.x + i.uv.y * .085) * 14)) * step(.36, abs(i.uv.x - .5)); return vec4f(vec3f(1, .97, .92) * c * 2.6 + vec3f(1, .10, .06) * raya * 1.1 + .006, 1);
  }
  if (i.mat.x == 9u) { let on = step(.5, fract(CI.salida.z * .72)) * f32(i.mat.y == 1u); return vec4f(mix(vec3f(.004, .003, .002), vec3f(6.5, 2.6, .18), on), 1); }     // semaforo de cruce: ambar que parpadea
  if (i.mat.x == 10u) { let g = vec2f(textureDimensions(carteles).xy); let q = vec2f(du, dv) * g; let c = textureSampleLevel(carteles, linearClamp, vec2f(i.uv.x, 1 - i.uv.y), i32(i.mat.y), max(log2(max(min(q.x, q.y), 1e-4)), 0)).rgb; return vec4f(c * .62 + .01, 1); }
  if (i.mat.x == 11u) {                                                    // banderola de tienda: disco y aro
    let q = (i.uv - .5) * 2; let r = length(q); let w = max(du + dv, 1e-4); let c = t[i.mat.y % 6u]; let k = f32(i.mat.z) / 255; let forma = select(max(abs(q.x), abs(q.y)), r, k > .4); let aro = smoothstep(.92 + w, .92 - w, forma) * smoothstep(.76 - w, .76 + w, forma); let dibujo = smoothstep(.50 + w, .50 - w, select(abs(q.x) + abs(q.y), min(max(abs(q.x) * 3.2, abs(q.y)), max(abs(q.x), abs(q.y) * 3.2)), k > .7)); return vec4f(c * (max(aro, dibujo) * 2.2 + .05), 1);
  }
  if (i.mat.x == 8u) { let on = f32(i.mat.y) < CI.salida.x; let c = select(select(vec3f(.010, .004, .003), vec3f(9, .35, .12), on), vec3f(.35, 9, 2.2), CI.salida.y > .5); return vec4f(c, 1); }
  return vec4f(t[min(i.mat.x, 5u)] * f32(i.mat.y) * .16 * F.sky, 1);
}

// ---- cada farola otra vez como un punto que nunca es mas pequeno que un pixel y medio y lleva siempre la misma luz: para el cubo de alrededor del coche y el espejo del suelo
struct PuntoIn { @builtin(position) pix: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) c: vec3f }
@group(2) @binding(14) var<storage, read> luces: array<array<vec4f, 2>>;   // lugar, clase (0 calle, 1 globo, 2 farol) · color, fuerza
@vertex fn punto_vs(@builtin(vertex_index) k: u32, @builtin(instance_index) id: u32) -> PuntoIn {
  let L = luces[id]; let c = L[0].xyz - V.cam; let d = max(length(c), .3); let v = c / d; let e = vec2f(f32(k & 1u), f32(k >> 1u)) * 2 - 1; let real = select(select(.16, .20, L[0].w > .5), .16, L[0].w > 1.5); let r = max(real, .75 * d * V.tanX * 2 * V.size.z);
  var o: PuntoIn; let a = normalize(cross(v, V.up + V.right * .01)); let b = cross(a, v); let down = v.z; var shape = 1.0; if (L[0].w < .5) { let q = sat((down - .20) / .22); shape = q * q * (3 - 2 * q) * (.55 + .75 * (1 - down * down)); }
  o.q = e; o.c = L[1].xyz * (L[1].w * shape / (PI * r * r)) * F.sky; o.pix = V.viewProj * vec4f(c + (a * e.x + b * e.y) * r * 1.15, 1); if (shape <= 0) { o.pix = vec4f(2, 2, 2, 1); } return o;
}
@fragment fn punto_fs(i: PuntoIn) -> @location(0) vec4f { let d = dot(i.q, i.q); if (d > .87) { discard; } return vec4f(min(i.c, vec3f(2000)), 1); }

// ---------------------------------------------------------------- agua del puerto
struct AguaIn { @builtin(position) pix: vec4f, @location(0) rel: vec3f }
@vertex fn agua_vs(v: CiudadVertex) -> AguaIn { var o: AguaIn; o.rel = v.pos - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); return o; }
@fragment fn agua_fs(i: AguaIn) -> @location(0) vec4f {
  let d = length(i.rel); let v = -i.rel / d; let dx = dpdx(i.rel.xy); let dy = dpdy(i.rel.xy); let t = F.time; var g = vec2f(0); var lost = 0.0;
  for (var k = 0; k < 3; k++) { let T = array<f32, 3>(4.3, 11.0, 31.0)[k]; let a = array<f32, 3>(.10, .085, .05)[k]; let q = sitio(i.rel.xy, T); let s = vec2f(.031, .017) * t / sqrt(T) * 3; let n = textureSampleGrad(noiseTex, softRepeat, q + s, N_WATER, dx / T, dy / T); let m = textureSampleGrad(noiseTex, softRepeat, q.yx * .83 - s.yx + .4, N_WATER, dx.yx / T, dy.yx / T); g += (n.xy + m.zw - 1) * a; lost += a * a * .3 * smoothstep(.02, .3, length(dx) / T + length(dy) / T); }
  let n = normalize(vec3f(-g, 1)); let c = max(dot(n, v), .02); let f = film_share(c, .06, lost); var r = reflect(-v, n); r.z = max(r.z, .02); r = normalize(r); let e = smoothstep(.0, .35, r.z);
  let p = i.rel + V.cam; let sky = mix(sky_color(normalize(vec3f(r.xy, r.z + .06))), sky_color(r), e); return vec4f(sky * f + vec3f(.0022, .0040, .0048) * ambient_here(vec3f(p.xy, 2)) * 6 * (1 - f), 1);
}
