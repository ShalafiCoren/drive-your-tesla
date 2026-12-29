// El asfalto mojado de la ciudad, con su pintura. Es road.wgsl de RallyBench (Matthew Abides, MIT): todo se decide por alturas en milimetros sobre la punta de las piedras; betun, arena, pintura y agua son niveles que las van tapando.
// Cambios para la ciudad: las texturas van por la posicion en el mundo, asi casan el circuito, las calles de al lado y los cruces; no hay borde roto, musgo ni agujas; hay pintura, junto al bordillo corre el agua y los charcos salen de un ruido grande.

/** Vertice de 32 bytes de toda la ciudad, ver pipeline/ciudad/malla.py. */
struct CiudadVertex { @location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) uv: vec2f, @location(3) lm: vec2f, @location(4) mat: vec4f }

struct CalleIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,                            // lugar respecto a la camara
  @location(1) ds: vec2f,                             // metros a la derecha del centro del circuito y metros a lo largo; x = 1e4 fuera del circuito
  @location(2) borde: f32,                            // metros hasta el bordillo
  @location(3) @interpolate(flat) pintura: u32,       // 0 = nada, 1 blanco, 2 amarillo, 3 rojo, 4 negro
}
@vertex fn calzada_vs(v: CiudadVertex, @builtin(instance_index) id: u32) -> CalleIn {
  var o: CalleIn; o.rel = v.pos - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); let m = vec4u(v.mat * 255 + .5); o.ds = select(v.uv + celdas[id].xy, vec2f(1e4, 0), m.x == 1u); o.borde = v.mat.z * 6.375; o.pintura = m.y; return o;
}

/** Coordenada de una textura que se repite cada T metros del mundo, sin perder decimales lejos del origen. */
fn sitio(rel: vec2f, T: f32) -> vec2f { return rel / T + fract(V.cam.xy / T); }

/** Lo que han hecho los neumaticos: la tira va con el coche y el circuito da vueltas. */
fn huellas(ds: vec2f) -> vec4f {
  if (abs(ds.x) > 5.9) { return vec4f(0); }
  let L = CI.dibujo.x; let q = ds.y - F.carSD.x; let far = q - L * round(q / L); let k = smoothstep(6.0, 4.5, far) * smoothstep(-90.0, -70.0, far); if (k <= 0) { return vec4f(0); }
  return textureSampleLevel(trackTex, softRepeat, vec2f(ds.x / 12 + .5, (F.carSD.x + far) / 102.4), 0) * k;
}
const PINTURAS = array<vec3f, 5>(vec3f(0), vec3f(.60, .60, .58), vec3f(.62, .36, .035), vec3f(.44, .035, .028), vec3f(.016));

fn calzada_ground(i: CalleIn) -> Ground {
  let rel = i.rel; let W = rel.xy + V.cam.xy; let d = i.ds.x; let near = 1 - REF; let dx = dpdx(rel.xy) * near; let dy = dpdy(rel.xy) * near; let foot = max(vec2f(length(vec2f(dx.x, dy.x)), length(vec2f(dx.y, dy.y))), vec2f(1e-6)); let lg = log2(foot); let dist = length(rel);
  let geo = vec3f(0, 0, 1); let T = vec3f(1, 0, 0); let B = vec3f(0, 1, 0); let far = max(foot.x, foot.y);

  // --- cuatro ruidos a dos tamanos, la pelicula de agua y los charcos
  let size = max(far, 1e-5) * .7 * f32(textureDimensions(noiseTex).x);
  let n1 = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 7.3) + vec2f(.13, .41), N_ROAD, log2(size / 7.3)); let n2 = textureSampleGrad(noiseTex, softRepeat, sitio(rel.xy, 1.13) + vec2f(.57, .29), N_ROAD, dx / 1.13, dy / 1.13);
  let n3 = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 29.0) + vec2f(.37, .11), N_ROAD, log2(size / 29)).xyz; let wv = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 11.3) + vec2f(.31, .77), N_WAVE, log2(size / 11.3));
  let v1 = VU * (1 - keep(lg, vec4f(1.03, 1.07, .96, .86), vec4f(-.45, -.35, -3.95, -1.77), vec4f(-.16, -.28, -3.95, .44))) * near; let v2 = VU * (1 - keep(lg, vec4f(1.03, 1.09, .92, .84), vec4f(-3.16, -3.06, -6.67, -4.49), vec4f(-2.84, -2.99, -6.67, -2.21))) * near;
  let vw = VU * (1 - keep(lg, vec4f(1, 1, 1.27, 1.44), vec4f(9, 9, .17, -3.35), vec4f(9, 9, 1.38, -3.35))).zw * near;
  let r1 = n1.x; let g1 = n1.y; let b1 = n1.z; let a1 = n1.w; let r2 = n2.x; let g2 = n2.y; let b2 = n2.z; let a2 = n2.w; let film = wv.z; let ws = (wv.xy * .16 - .08) * .7; let lod = mix(1, .42, smoothstep(9.0, 38.0, dist));
  let big = textureSampleLevel(noiseTex, softRepeat, sitio(rel.xy, 61.0), N_COARSE, log2(size / 61)); let mid = textureSampleLevel(noiseTex, softRepeat, sitio(rel.yx, 43.0) + .37, N_COARSE, log2(size / 43));

  // --- por donde pasan los coches: tres carriles en la avenida, dos en las demas calles
  let half = abs(d) + i.borde; let x = select(abs(d) - half * .5, d - 3.7 * clamp(round(d / 3.7), -1.0, 1.0), half > 5.0); let lat = abs(abs(x) - .78); let e2 = foot.x * foot.x * .0833; let on = select(0.0, 1.0, d < 1e3);
  let trk = max(cov(lat, .15, .08, e2) * .55, cov(abs(abs(x - (n3.x - .5) * .5) - .77), .19, .05, e2) * .5) * on; let tyre = huellas(i.ds); let ridge = 0.0;

  // --- parches de zanja: rectangulos sueltos, con el asfalto mas fino y mas negro
  let cel = floor(W / vec2f(19, 23)); let h0 = hash_u(u32(i32(cel.x) + 512) * 1973u + u32(i32(cel.y) + 512) * 9277u); let q0 = (W / vec2f(19, 23) - cel - .5) * vec2f(19, 23); let half0 = vec2f(.6 + 2.2 * hash1(h0), .5 + 3.4 * hash1(h0 + 1u)); let at0 = vec2f(hash1(h0 + 2u) - .5, hash1(h0 + 3u) - .5) * 9; let e0 = abs(q0 - at0) - half0;
  let patchd = select(4.0, max(e0.x, e0.y), hash1(h0 + 4u) < .42); let po = in_pixel(patchd);

  // --- piedras
  let pe = patchd + (b2 - .5) * .016; let pm = cov(pe, .0012, -.0012, .000256 * v2.z + po); let k = select(1 / 1.5, 1 / 1.04, pm > .5); let R = vec2f(.93232729, .36161543); let C = V.cam.xy;
  let au = vec2f(R.x * rel.x - R.y * rel.y, R.y * rel.x + R.x * rel.y) * k + fract(vec2f(R.x * C.x - R.y * C.y, R.y * C.x + R.x * C.y) * k); let ax = vec2f(R.x * dx.x - R.y * dx.y, R.y * dx.x + R.x * dx.y) * k; let ay = vec2f(R.x * dy.x - R.y * dy.y, R.y * dy.x + R.x * dy.y) * k;
  var cs = textureSampleGrad(aggColor, sharpRepeat, au, ax, ay).rgb; let an = textureSampleGrad(aggShape, sharpRepeat, au, ax, ay); let hs = an.w * 4 - 3; let idn = an.z; let gs = slope_of(an.xy); var g = vec2f(R.x * gs.x + R.y * gs.y, -R.y * gs.x + R.x * gs.y);
  let ls = lg + log2(k * 1.5); let ka = keep(ls, vec4f(1.52, 1.52, 1.22, 1.37), vec4f(-8.97, -7.68, -7.22, -7.28), vec4f(-7.68, -8.97, -7.22, -7.29)); let vh = .3015 * (1 - ka.w) * near; let vid = .0739 * (1 - ka.z) * near; let slost = .1419 * (1 - .5 * (ka.x + ka.y)) * near;

  // --- grietas y juntas: pocas
  let sev = .16 + .22 * smoothstep(.55, .9, big.x); let ck = textureSampleGrad(crackTex, sharpRepeat, rel.xy / vec2f(5.6, 22.4) + fract(C / vec2f(5.6, 22.4)), dx / vec2f(5.6, 22.4), dy / vec2f(5.6, 22.4)); let cD = ck.x * 80; let hw = ck.y * 14 * sev * (1 - pm); let blk = ck.z;
  let cw = cD - hw * (.72 + b2 * .30 + r2 * .35); let cm = cov(cw, .55, -.55, in_pixel(cw)) * smoothstep(.4, 1.0, hw); let prox = exp(-.115 * max(cD - hw, 0)) * smoothstep(.6, 2.6, hw);
  let seam = cov(abs(pe + .003), .020, .014, po + .000256 * v2.z) * cov(b1 + (r2 - .5) * .3, .20, .30, v1.z + .09 * v2.x);

  // --- el betun tapa las piedras
  let fat = .35 + .3 * (g1 - .5); let bit = mix(-1.5 + fat * .95 + trk * .30 + (r2 - .5) * .55, -.42 + (g1 - .5) * 1.15 + (r2 - .5) * .45, pm) + seam * .8 * (1.55 + (g2 - .5) * 1.6); let vb = mix(.30 * v2.x, 1.32 * v1.y + .2 * v2.x, pm);
  let sx = vh + vb; let ex = cov(hs - bit, -.05, .13, sx); { let t = (bit - hs) / sqrt(sx + 1e-4); cs *= 1 + .42 * sqrt(1 - ka.w) * near * .5 * (t + sqrt(t * t + 2.55)) * select(0.0, 1.0, sx > 1e-3); }
  var col = mix(mix(vec3f(.013, .0128, .0128), vec3f(.027, .0262, .0255), g2), saturate_color(cs, .45) * .80, ex); var h = soft_max(hs, bit, sx); var vt = vh * ex;
  let lx = prox * .72 + .006; let lost = mix(cov(lx - idn, -.004, .004, 0), sat(lx), 1 - ka.z) * ex; col = mix(col, vec3f(.020, .0185, .017), lost * .88); h = mix(h, -2, lost); var gk = mix(.16, 1, ex) * (1 - lost * 1.7) * (1 - trk * .38);
  col = mix(col, vec3f(.0045), cm); h -= cm * 4; vt += cm * (1 - cm) * 16; let old = mix(mix(1.10, .82, cov(r1 + (g2 - .5) * .3, .35, .75, v1.x + .09 * v2.y)) * mix(1, .74, cov(wv.w, .55, .95, vw.y)), mix(.58, .80, cov(g1, .2, .8, v1.y)), pm); col *= old * mix(1, .80, trk);

  // --- pintura: gruesa, gastada por donde ruedan los coches y en la punta de las piedras
  if (i.pintura > 0u) {
    var P = PINTURAS; let worn = .10 + .42 * trk + .30 * smoothstep(.45, .95, b1); let there = cov(hs - (.75 - 1.9 * worn) + (r2 - .5) * .9, .12, -.12, vh + .81 * v2.x) * (1 - cm); let q = mix(1, .72, sat(worn + (g2 - .5) * .5)) * (.90 + .16 * a2);
    col = mix(col, P[i.pintura] * q, there * .94); let lift = soft_max(h, -.35 + (r2 - .5) * .3, vt + .02); h = mix(h, lift, there); gk *= 1 - there * .62;
  }

  // --- arena fina en los huecos, sobre todo junto al bordillo
  let gut = 1 - smoothstep(.05, .75 + (r1 - .5) * .5, i.borde); let dirt = .05 + .30 * gut * smoothstep(.25, .75, r1) + .05 * smoothstep(.6, .95, mid.y); let lev = -3.4 + dirt * 4.9 + (g2 - .5) * 1.5 + (b2 - .5) * .5 - 1.3 * trk + (g1 - .5) * .9; let vl = vt + 2.25 * v2.y + .25 * v2.z + .81 * v1.y; let sm = cov(lev - h, -.10, .22, vl);
  col = mix(col, mix(vec3f(.050, .043, .035), vec3f(.100, .086, .068), b2 * .55 + r2 * .45), sm * .9); h = mix(h, soft_max(lev, h, vl), sat(sm + vl)); vt *= 1 - sm; gk *= 1 - sm * .88;

  // --- nivel del agua en milimetros: charcos grandes, la rodada y el agua que corre junto al bordillo
  let pool = smoothstep(.60, .95, big.y * .62 + mid.x * .38) * 9.0 + smoothstep(.70, .98, mid.y * .7 + big.x * .3) * 5.0; let wc = -2.7 + pool + trk * 1.1 + gut * (1.6 + 5.0 * smoothstep(.35, .8, n3.y)) + CI.dibujo.y;
  var w = wc + (r2 - .5) * 1.9 + (b2 - .5) * .8 + (film - .5) * 2.6; w += tyre.w * 1.4 - tyre.x * clamp(.5 * (w + 5), 2.0, 14.0);
  let dep = w - h; let vd = vt + 3.61 * v2.x + .64 * v2.z + 6.8 * vw.x; let wm = cov(dep, -.05, .09, vd); let full = cov(dep, .75, 1, vd);

  // --- lo mojado es mas oscuro
  let damp = cov(max(w, wc) + (idn - .5) * 1.3 + (r2 - .5) * 1.2 + (film - .5) * 5.0 + prox * 3, -5.2, -3.6, 1.69 * vid + 6 * v2.x + 40 * vw.x); col = pow(saturate_color(col, 1.05), vec3f(1.05)) * mix(.95, .50, damp); let under = mix(col, vec3f(.0085, .0088, .0090), .30 + smoothstep(.5, 14.0, dep) * .45); col = mix(col, under, wm);
  var st = mix(.30 + (g2 - .5) * .12, mix(.46, .30, trk) + (idn - .5) * .16, ex); st = mix(st, .74, sm); st = mix(st, .24, seam * .8);
  let wt = cov(cD - hw, 2.6, -1.6, in_pixel(cw)); let wall = 4 * wt * (1 - wt) * smoothstep(.5, 1.6, hw); let block = vec2f((blk - .5) * .05, sin((blk - .5) * 19) * .025) * sev;
  let vs = slost * gk * gk; let sl = g * gk * lod + block + ws; let gone = gk * gk * (1 - lod * lod); let shown = vs * lod * lod;

  var o: Ground; var u = surface_default(); let up = vec3f(0, 0, 1); u.geo = geo; u.normal = normalize(mix(tilt(geo, sl, T, B), up, wm)); u.coatNormal = normalize(mix(tilt(geo, sl * .52, T, B), up, wm)); u.albedo = col * (1 - .35 * wall); u.rough = wider(st * mix(1, .82, damp), gone * .168); u.f0 = .035 * 2 * mix(.24, .50, damp); u.coat = mix(mix(.20, 1, damp), .15, sm * .6) * (1 - wall * .85); u.coatRough = wider(mix(.30, .065, damp), gone * .0455); u.ao = 1 - .5 * min(shown, .5); o.lost = shown; o.coatLost = shown * .27;
  // --- agua quieta: un espejo con un soplo de viento y los anillos de la lluvia
  var wn = vec2f(0); var wz = 0.0; if (full > .001 || wm > .001) {
    let t = F.time * .22; let q = sitio(rel.xy, 2.0); let a = textureSampleGrad(noiseTex, softRepeat, q + vec2f(.35, .9) * t * .5, N_WATER, dx * .5, dy * .5); let b = textureSampleGrad(noiseTex, softRepeat, q + vec2f(-.31, .22) * t * .5 + .37, N_WATER, dx * .5, dy * .5); wn = (a.xy + b.zw - 1) * .7071 * .022;
    let fade = 1 - smoothstep(5.0, 12.0, dist); if (fade > 0 && F.rain > 0) { let m = rain_rings(W - 64 * floor(W / 64), dx, dy, F.time, F.rain); wn += m.xy * fade; wz = m.z * fade * fade; }
  }
  o.sheet = wm; o.sheetNormal = tilt(up, wn * sat(full), T, B); o.sheetRough = mix(.035, mix(.012, .045, smoothstep(8.0, 60.0, dist)), full); o.sheetRough = sqrt(sqrt(sq(o.sheetRough * o.sheetRough) + wz * full)); o.sheetF0 = mix(.035, .02, full);
  // --- detras del coche: espuma, goma y agua removida
  let foam = tyre.y * smoothstep(.38, .75, tyre.y * .55 + r2 * .5 + b2 * .25); u.albedo = mix(u.albedo * (1 - .5 * tyre.z), vec3f(.42, .43, .43), foam * .45); u.rough = mix(u.rough, .7, foam); u.coat *= 1 - foam * .6; o.sheet *= 1 - foam * .75; o.sheetRough = mix(o.sheetRough, .22, sat(tyre.x * 1.2) * .8); o.sheetNormal = normalize(o.sheetNormal + (T * (r2 - .5) + B * (b2 - .5)) * (.16 * sat(tyre.x + tyre.w)));
  o.s = u; o.glitter = 1; return o;
}
/** Color medio, para el espejo del suelo y el cubo de alrededor del coche. */
fn calzada_simple(i: CalleIn) -> vec3f {
  var P = PINTURAS; let c = select(vec3f(.026), P[i.pintura] * .42, i.pintura > 0u); let n = vec3f(0, 0, 1); let k = max(-normalize(i.rel).z, .03); let r = mix(.3, .5, smoothstep(5.0, 35.0, length(i.rel))); let w = film_share(k, r, .02) + .05;
  return c * ground_light(i.rel.xy + V.cam.xy, 1) * (1 - w) + shine_at(i.rel, n, n, r, .02) * w;
}
@fragment fn calzada_fs(i: CalleIn) -> @location(0) vec4f { return vec4f(shade_ground(calzada_ground(i), i.rel, i.rel.xy + V.cam.xy, i.pix.xy, 0), 1); }
@fragment fn calzada_far(i: CalleIn) -> @location(0) vec4f { return vec4f(calzada_simple(i), 1); }
