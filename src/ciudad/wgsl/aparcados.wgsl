// Coches aparcados (pipeline/ciudad/aparcados.py): otros Tesla, sin interior. Un sitio por coche; la lista dice cuales se pintan en cada vista.
@group(2) @binding(0) var<storage, read> coches: array<array<vec4f, 2>>;     // x, y, z, rumbo · color, azar, centro de la caja, 1 = circula y lleva las luces puestas
@group(2) @binding(1) var<storage, read> lista: array<u32>;
struct CocheIn { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) normal: vec3f, @location(2) local: vec3f, @location(3) ao: f32, @location(4) @interpolate(flat) que: vec3u }
@vertex fn aparcado_vs(@location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) mat: vec4f, @builtin(instance_index) k: u32) -> CocheIn {
  let id = lista[k]; let q = coches[id]; let c = cos(q[0].w); let s = sin(q[0].w); let R = vec3f(c, -s, 0); let U = vec3f(s, c, 0); let p = pos - vec3f(0, q[1].z, 0); let n = oct_decode(nrm);
  var o: CocheIn; o.rel = q[0].xyz + R * p.x + U * p.y + vec3f(0, 0, p.z) - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = R * n.x + U * n.y + vec3f(0, 0, n.z); o.local = pos; o.ao = mat.y; o.que = vec3u(u32(mat.x * 255 + .5), u32(q[1].x + .5), id); return o;
}
const PINTURAS_AP = array<vec3f, 8>(vec3f(.56, .57, .58), vec3f(.055, .058, .062), vec3f(.012, .012, .014), vec3f(.012, .045, .19), vec3f(.33, .010, .014), vec3f(.30, .31, .32), vec3f(.095, .006, .012), vec3f(.040, .075, .060));
/** Lo que refleja una chapa en la calle: las casas de cada lado con sus ventanas y sus tiendas, la fila de farolas, el cielo por encima de los tejados y el suelo. No son las casas de verdad: son unas que cuadran. */
fn reflejo_calle(p: vec3f, r: vec3f, rumbo: f32, mate: f32) -> vec3f {
  let c = cos(rumbo); let s = sin(rumbo); let R = vec2f(c, -s); let U = vec2f(s, c); let rx = dot(r.xy, R); let ry = dot(r.xy, U); let cerca = rx > 0;
  let t = select(20.0, 6.0, cerca) / max(abs(rx), .06); let h = p.z + r.z * t; let a = dot(p.xy, U) + ry * t; let lado = select(0u, 977u, cerca);
  let q = vec2f(a / 3.1, (h - 4.3) / 3.15); let w = clamp(max(fwidth(q.x), fwidth(q.y)) + mate, .02, 4.0); let k = vec2u(vec2i(floor(q)) + 4096); let f = abs(fract(q) - .5); let on = step(.58, hash1(k.x * 1217u + k.y * 7919u + lado)); let liso = smoothstep(.35, 1.3, w);
  let vent = mix(on * (1 - smoothstep(.20, .20 + w, f.x)) * (1 - smoothstep(.26, .26 + w, f.y)), .10, liso);
  let ks = u32(i32(floor(a / 6.4)) + 4096); let wa = w * .48; let hs = hash1(ks * 331u + lado); let tienda = mix(step(.28, hs) * (1 - smoothstep(.41, .41 + wa, abs(fract(a / 6.4) - .5))), .58, smoothstep(.35, 1.3, wa)) * smoothstep(.15, .5, h) * (1 - smoothstep(3.1, 3.5, h));
  let casa = ambient_here(vec3f(p.xy + r.xy * min(t, 11.0), clamp(h, .5, 14.0))) * .30; var col = casa + mix(vec3f(1, .70, .40), vec3f(.85, .92, 1), hash1(k.x * 97u + k.y)) * vent * .55 * step(0, q.y) + mix(vec3f(1, .76, .48), vec3f(.80, .92, 1), step(.72, hs)) * tienda * 1.15;
  let alto = select(24.0, 19.0, cerca) + 5 * hash1(u32(i32(floor(a / 17)) + 4096) * 31u + lado); let borde = max(fwidth(h), .3); col = mix(col, sky_color(normalize(vec3f(r.xy, max(r.z, .02)))), smoothstep(alto - borde, alto + borde, min(h, 400.0)));
  let suelo = ambient_here(vec3f(p.xy + r.xy * min(p.z / max(-r.z, .06), 9.0), .4)) * .22; col = mix(suelo, col, smoothstep(-.03, .03, r.z));
  // farolas: una fila junto al bordillo, cada 26 m, a 8,6 m del suelo
  let y = (8.6 - p.z) / max(r.z, .05); let e = vec2f(rx * y - 2.0, (fract((dot(p.xy, U) + ry * y) / 26 + .31) - .5) * 26); let an = .22 + sq(clamp(max(fwidth(e.x), fwidth(e.y)) + mate * 3, 0, 4)); return col + vec3f(1, .76, .47) * (6.5 * .22 / an * exp(-dot(e, e) / an) * smoothstep(.05, .12, r.z));
}
fn aparcado_color(i: CocheIn, lejos: bool) -> vec3f {
  var P = PINTURAS_AP; var s = surface_default(); let pos = i.rel + V.cam; let n = normalize(i.normal); let v = normalize(-i.rel); let az = hash1(i.que.z * 7919u); s.normal = n; s.geo = n; s.coatNormal = n; s.f0 = .04; s.coat = 0; s.coatRough = .04; var acero = 0.0;
  // polvo de calle: por abajo, y mas en unos que en otros
  let sucio = sat(smoothstep(.75, .15, i.local.z) * .55 + .12) * az;
  switch i.que.x {
    case 0u: { s.albedo = mix(P[i.que.y & 7u], vec3f(.10, .09, .075), sucio * .7); s.rough = .42; s.coat = 1 - sucio * .6; s.coatRough = mix(.035, .22, sucio); if (i.que.y == 7u) { s.albedo = vec3f(.27, .27, .275); s.rough = .40; s.coat = 0; acero = 1.0; } }
    case 1u: { s.albedo = vec3f(.003); s.rough = .6; s.f0 = .0; s.coat = 1; s.coatRough = .02 + sucio * .1; }
    case 2u: { s.albedo = vec3f(.018); s.rough = .55; }
    case 3u: { s.albedo = vec3f(.30); s.metal = 1; s.rough = .25; }
    case 4u: { s.albedo = vec3f(.016); s.rough = .85; }
    case 5u: { s.albedo = vec3f(.30, .30, .31) * (.35 + .65 * az); s.metal = .5; s.rough = .30; s.coat = .6; s.coatRough = .12; }
    case 6u: { s.albedo = vec3f(.20, .006, .006); s.rough = .25; s.coat = 1; s.coatRough = .03; }
    case 7u: { s.albedo = vec3f(.10, .105, .11); s.rough = .2; s.coat = 1; s.coatRough = .02; }
    default: { s.albedo = vec3f(.5); }
  }
  s.ao = i.ao; let L = ambient_fetch(pos.xy, pos.z); let r = reflect(-v, n); var m = ambient_eval(L, r); m = mix(reflejo_calle(pos, r, coches[i.que.z][0].w, .45 * step(6.5, f32(i.que.y)) * step(f32(i.que.x), .5)), m, sucio * .5);
  m *= mix(.25, 1.0, smoothstep(.15, .75, i.ao)); let faros = beside_lamps(i.rel, n, 0); s.emit = select(vec3f(0), vec3f(.9, .03, .02) * lum(faros) * .8, i.que.x == 6u);
  if (coches[i.que.z][1].w > .5) { let ru = coches[i.que.z][0].w; let cara = dot(v, vec3f(sin(ru), cos(ru), 0)); if (i.que.x == 6u) { s.emit = vec3f(2.4, .07, .035); } if (i.que.x == 7u && i.local.y > 0) { s.emit = vec3f(1, .96, .88) * (1.2 + 26 * pow(sat(cara), 3.0)); } } return shade(s, i.rel, L, 0, m) + s.albedo * faros * (1 - s.metal) + m * vec3f(.50, .50, .51) * acero;
}
@fragment fn aparcado_fs(i: CocheIn) -> @location(0) vec4f { return vec4f(aparcado_color(i, false), 1); }
@fragment fn aparcado_far(i: CocheIn) -> @location(0) vec4f { return vec4f(aparcado_color(i, true), 1); }

// ---------------------------------------------------------------- lo que un coche en marcha pone en el suelo: su sombra, el haz de los faros por delante y un poco de rojo por detras
struct CharcoIn { @builtin(position) pix: vec4f, @location(0) uv: vec2f, @location(1) dist: f32 }
@vertex fn charco_vs(@builtin(vertex_index) k: u32, @builtin(instance_index) id: u32) -> CharcoIn {
  let q = coches[id]; let c = cos(q[0].w); let s = sin(q[0].w); let u = vec2f(mix(-3.6, 3.6, f32(k & 1u)), mix(-7.0, 21.0, f32(k >> 1u))); var o: CharcoIn; let rel = q[0].xyz + vec3f(c, -s, 0) * u.x + vec3f(s, c, 0) * u.y + vec3f(0, 0, .016) - V.cam; o.pix = V.viewProj * vec4f(rel, 1); o.uv = u; o.dist = length(rel); return o;
}
@fragment fn charco_fs(i: CharcoIn) -> @location(0) vec4f {
  let d = i.uv.y - 2.2; let e = -i.uv.y - 2.3; let x = i.uv.x; let a = .62 + .10 * max(d, 0.0); let haz = (exp(-sq((x - .5) / a)) + exp(-sq((x + .5) / a))) * smoothstep(.1, 2.6, d) * exp(-max(d, 0.0) / 6.0) * smoothstep(18.8, 13.0, d); let rojo = exp(-sq(x / 1.0)) * smoothstep(0, .5, e) * exp(-max(e, 0.0) / 1.3) * smoothstep(4.7, 3.0, e);
  let b = max(abs(vec2f(x, i.uv.y)) - vec2f(.80, 2.15), vec2f(0)) / .42; let k = sat(1 - length(b)); return vec4f(vec3f(1, .93, .82) * haz * .048 + vec3f(1, .05, .025) * rojo * .030, 1 - .92 * k * k * (1.6 - .6 * k));
}
