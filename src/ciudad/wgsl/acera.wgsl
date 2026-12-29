// Aceras de panot, losas del paseo, bordillos de granito y pianos rojos y blancos. Todo mojado: el agua se queda en las juntas y en las losas hundidas.
struct AceraIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,                             // metros; en la acera, respecto al origen de su trozo
  @location(3) @interpolate(flat) mat: vec4u,         // 0 acera, 1 bordillo, 2 piano; tipo de suelo
  @location(4) @interpolate(flat) origen: vec2f,
}
@vertex fn acera_vs(v: CiudadVertex, @builtin(instance_index) id: u32) -> AceraIn {
  var o: AceraIn; o.rel = v.pos - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = oct_decode(v.nrm); o.uv = v.uv; o.mat = vec4u(v.mat * 255 + .5); o.origen = celdas[id].xy; return o;
}

/** Parte de un pixel de ancho w que cae en la raya [0, a) de cada unidad. x, w en unidades. */
fn rayas(x: f32, a: f32, w: f32) -> f32 { let f = max(w, 1e-4); let p = x + .5 * f; let q = x - .5 * f; return mix(sat((floor(p) * a + min(fract(p), a) - floor(q) * a - min(fract(q), a)) / f), a, smoothstep(.30, .75, w)); }
/** Pendiente media de los cantos de una junta de ancho a: hacia abajo a un lado, hacia arriba al otro. */
fn cantos(x: f32, a: f32, w: f32) -> f32 { return rayas(x + a * .8, a * .8, w) - rayas(x - a, a * .8, w); }

fn acera_ground(i: AceraIn) -> Ground {
  let rel = i.rel; let W = rel.xy + V.cam.xy; let dx = dpdx(i.uv); let dy = dpdy(i.uv); let px = vec2f(length(vec2f(dx.x, dy.x)), length(vec2f(dx.y, dy.y))) + 1e-5; let wdx = dpdx(rel.xy); let wdy = dpdy(rel.xy); let far = max(length(wdx), length(wdy)) + 1e-6; let dist = length(rel); let geo = normalize(i.normal);
  let size = far * .7 * f32(textureDimensions(noiseTex).x); let n1 = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 7.3) + vec2f(.23, .61), N_ROAD, log2(size / 7.3)); let n2 = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 1.13) + .17, N_ROAD, log2(size / 1.13)); let big = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 53.0), N_COARSE, log2(size / 53));
  let grain = textureSampleGrad(aggShape, sharpRepeat, sitio(rel.xy, .61), wdx / .61, wdy / .61);
  var T = vec3f(1, 0, 0); var B = vec3f(0, 1, 0); if (abs(geo.z) < .8) { B = normalize(cross(geo, vec3f(-geo.y, geo.x, 0) + 1e-5)); T = cross(B, geo); }
  var col = vec3f(.2); var rough = .55; var sl = vec2f(0); var joint = 0.0; var low = 0.0; var hole = 0.0;
  if (i.mat.x == 0u) {
    let p = i.uv + fract(i.origen);
    if (i.mat.y == 2u) {
      // paseo: losas de 60 x 40 a rompejunta, piedra clara
      let row = floor(p.y / .4); let q = vec2f(p.x / .6 + .5 * (row - 2 * floor(row * .5)), p.y / .4); let id = vec2u(vec2i(floor(q)) + 4096); let r = hash1(id.x * 1217u + id.y * 7919u); let r2 = hash1(id.x * 331u + id.y * 5011u); let f = 1 - smoothstep(.15, .5, far);
      joint = max(rayas(q.x, .0085, px.x / .6), rayas(q.y, .0125, px.y / .4)); col = mix(vec3f(.215, .185, .150), vec3f(.150, .134, .114), r * f) * (.88 + .24 * n2.y); sl = (vec2f(r, r2) - .5) * .016 * f; low = (r2 - .5) * 1.2 * f; sl += vec2f(cantos(q.x, .02, px.x / .6), cantos(q.y, .02, px.y / .4)) * .12;
    } else {
      // panot: baldosa de 20 cm con nueve pastillas
      let q = p / .2; let id = vec2u(vec2i(floor(q)) + 65536); let r = hash1(id.x * 1217u + id.y * 7919u); let r2 = hash1(id.x * 331u + id.y * 5011u); let f = 1 - smoothstep(.05, .2, far); let s = q * 3; let ps = px / .2 * 3;
      let fine = max(rayas(s.x, .10, ps.x), rayas(s.y, .10, ps.y)); joint = max(fine * .8, max(rayas(q.x, .022, px.x / .2), rayas(q.y, .022, px.y / .2)));
      let nueva = step(.965, hash1((id.x >> 2u) * 97u + (id.y >> 2u) * 1031u)); col = mix(vec3f(.135, .131, .124), vec3f(.098, .096, .092), r * f) * (.84 + .3 * n2.y) * mix(.85, 1.15, n1.x) * (1 + .5 * nueva); sl = (vec2f(r, r2) - .5) * .020 * f; low = (r2 - .5) * 1.5 * f; sl += vec2f(cantos(s.x, .10, ps.x), cantos(s.y, .10, ps.y)) * .16;
    }
  } else if (i.mat.x == 1u) {
    // granito en piezas de un metro
    let q = i.uv.x; let id = u32(i32(floor(q)) + 65536); let r = hash1(id * 7919u); joint = rayas(q, .010, px.x); let e = textureSampleGrad(aggShape, sharpRepeat, i.uv / .42, dx / .42, dy / .42); col = mix(vec3f(.155, .150, .146), vec3f(.235, .228, .220), sat(e.z * .75 + r * .35)) * (.8 + .3 * n2.x); sl = slope_of(e.xy) * .05; rough = .42;
  } else {
    // piano: hormigon pintado con costillas
    let q = i.uv.y; let red = rayas(q * .5, .5, px.y * .5); col = mix(vec3f(.56, .55, .53), vec3f(.42, .026, .020), red) * (.80 + .28 * n2.x); let rib = i.uv.y / .125; sl.y = sin(rib * 2 * PI) * .16 * (1 - smoothstep(.02, .08, px.y)); let worn = cov(n2.y + n1.y * .5, 1.02, 1.3, .02); col = mix(col, vec3f(.16), worn * .7); rough = .45;
  }
  // --- agua: juntas, losas hundidas y charcos del ruido grande
  let level = -1.5 + 4.2 * smoothstep(.62, .97, big.y * .6 + n1.z * .4) + low + (n1.x - .5) * 1.4 + CI.dibujo.y * .5; let flat_ = smoothstep(.96, .995, geo.z); let wm = cov(level + joint * 1.6 + (n2.x - .5) * .5, .1, .5, .02 + sq(sat(far * 8)) * .2) * flat_; let damp = sat(.72 + .5 * (n1.y - .35) + wm);
  col *= mix(1.0, .42, damp) * (1 - .55 * joint);
  var o: Ground; var u = surface_default(); let up = vec3f(0, 0, 1); let n = tilt(geo, sl * (1 - .6 * joint) + slope_of(grain.xy) * .035 * (1 - smoothstep(.004, .02, far)), T, B);
  u.geo = geo; u.albedo = col; u.normal = normalize(mix(n, geo, wm)); u.coatNormal = normalize(mix(tilt(geo, sl * .7, T, B), geo, wm)); u.rough = rough; u.f0 = .034; u.coat = mix(.35, .95, damp); u.coatRough = mix(.34, .15, damp) + .06 * n2.w; u.ao = 1 - .35 * joint; o.lost = .0012; o.coatLost = .0006;
  o.sheet = wm; o.sheetRough = mix(.05, .015, wm); o.sheetF0 = .02; o.sheetNormal = geo; if (wm > .01) { let q = sitio(rel.xy, 2.0); let t = F.time * .11; let a = textureSampleGrad(noiseTex, softRepeat, q + vec2f(.35, .9) * t, N_WATER, wdx * .5, wdy * .5); o.sheetNormal = tilt(geo, (a.xy - .5) * .012, T, B); }
  o.s = u; o.glitter = 1; return o;
}
@fragment fn acera_fs(i: AceraIn) -> @location(0) vec4f { return vec4f(shade_ground(acera_ground(i), i.rel, i.rel.xy + V.cam.xy, i.pix.xy, 0), 1); }
@fragment fn acera_far(i: AceraIn) -> @location(0) vec4f {
  var c = vec3f(.062, .060, .057); if (i.mat.x == 1u) { c = vec3f(.10); } if (i.mat.x == 2u) { c = mix(vec3f(.35), vec3f(.28, .018, .014), step(.5, fract(i.uv.y * .5))); }
  let n = normalize(i.normal); let k = max(dot(n, normalize(-i.rel)), .03); let w = film_share(k, .3, .004) * .9; let l = ground_light(i.rel.xy + V.cam.xy, 1); return vec4f(c * l * (1 - w) + shine_at(i.rel, n, n, .3, .004) * w, 1);
}
