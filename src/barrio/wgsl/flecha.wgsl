// La flecha del camino (flecha.ts): un cuerpo gordo de cantos redondos, seguido con pasos por su distancia. La forma plana es la union de la cola, un arco y la cabeza; se dobla cambiando el arco.
struct Flecha { sitio: vec4f, x: vec4f, y: vec4f, n: vec4f, centro: vec4f, color: vec4f, orla: vec4f }      // sitio: centro y metros por unidad; x, y, n: sus ejes en el mundo, y en w el radio de la curva (+ = derecha), su angulo y la cola; centro: xy, largo de la curva, hora; color: y ancho del borde
@group(1) @binding(0) var<uniform> G: Flecha;
const PALO = .36; const CABEZA = vec2f(.96, 1.08); const CUELLO = .12; const GORDA = .20; const CANTO = .14;
struct Sale { @builtin(position) pix: vec4f, @location(0) rel: vec3f }
@vertex fn flecha_vs(@builtin(vertex_index) i: u32) -> Sale {
  let c = G.sitio.xyz - V.cam; let q = (vec2f(f32(i & 1u), f32(i >> 1u)) * 2 - 1) * 2.5 * G.sitio.w; var o: Sale; o.rel = c + V.right * q.x + V.up * q.y; o.pix = V.viewProj * vec4f(o.rel, 1); return o;
}
fn tramo(p: vec2f, a: vec2f, b: vec2f) -> f32 { let e = b - a; let t = clamp(dot(p - a, e) / max(dot(e, e), 1e-6), 0.0, 1.0); return length(p - a - e * t); }
/** Triangulo de base 2·b y alto h, con la base en y = 0 y la punta arriba. */
fn cabeza(p0: vec2f, b: f32, h: f32) -> f32 {
  let p = vec2f(abs(p0.x), h - p0.y); let q = vec2f(b, h); let a = p - q * clamp(dot(p, q) / dot(q, q), 0.0, 1.0); let c = p - q * vec2f(clamp(p.x / q.x, 0.0, 1.0), 1); let d = min(dot(a, a), dot(c, c)); let s = max(p.x * q.y - p.y * q.x, p.y - q.y); return sqrt(d) * sign(s);
}
/** Lo que falta para el borde de la forma plana; negativo, dentro. */
fn forma(p0: vec2f) -> f32 {
  let p = p0 + G.centro.xy; let r = abs(G.x.w); let s = sign(G.x.w); let a = G.y.w; let v = vec2f(p.x - s * r, p.y); let e = atan2(v.y, -s * v.x); var t = clamp(e, 0.0, a); if (e < 0 && e + 2 * PI - a < -e) { t = a; }
  let arco = length(v - r * vec2f(-s * cos(t), sin(t))); let fin = vec2f(s * r * (1 - cos(a)), r * sin(a)); let d = vec2f(s * sin(a), cos(a)); let cuello = fin + d * (CUELLO + .1);
  let palo = min(min(tramo(p, vec2f(0, -G.n.w), vec2f(0)), arco), tramo(p, fin, cuello)) - PALO; let h = p - fin - d * CUELLO; let m = vec2f(dot(h, vec2f(d.y, -d.x)), dot(h, d)); let punta = cabeza(m - vec2f(0, .09), CABEZA.x - .13, CABEZA.y - .22) - .09;
  let k = max(.10 - abs(palo - punta), 0.0) / .10; return min(palo, punta) - k * k * .025;
}
fn cuerpo(q: vec3f) -> f32 { let w = vec2f(forma(q.xy) + CANTO, abs(q.z) - (GORDA - CANTO)); return min(max(w.x, w.y), 0.0) + length(max(w, vec2f(0))) - CANTO; }
struct Pinta { @location(0) color: vec4f, @builtin(frag_depth) fondo: f32 }
@fragment fn flecha_fs(i: Sale) -> Pinta {
  let k = 1 / G.sitio.w; let c = V.cam - G.sitio.xyz; let rd = normalize(i.rel); let o = vec3f(dot(c, G.x.xyz), dot(c, G.y.xyz), dot(c, G.n.xyz)) * k; let d = vec3f(dot(rd, G.x.xyz), dot(rd, G.y.xyz), dot(rd, G.n.xyz));
  // solo entre sus dos caras
  let z = select(d.z, 1e-4 * sign(d.z + 1e-9), abs(d.z) < 1e-4); let t0 = (GORDA - o.z) / z; let t1 = (-GORDA - o.z) / z; var t = max(min(t0, t1), 0.0); let fin = max(t0, t1); var dista = 1.0;
  for (var j = 0; j < 40; j++) { dista = cuerpo(o + d * t); if (dista < .002 || t > fin) { break; } t += max(dista * .92, .002); }
  if (dista > .006 || t > fin + .01) { discard; }
  let q = o + d * t; let e = vec2f(1, -1) * .006; let m = normalize(e.xyy * cuerpo(q + e.xyy) + e.yyx * cuerpo(q + e.yyx) + e.yxy * cuerpo(q + e.yxy) + e.xxx * cuerpo(q + e.xxx)); let n = normalize(G.x.xyz * m.x + G.y.xyz * m.y + G.n.xyz * m.z);
  // el color por dentro y el borde blanco; el cambio, de un punto de ancho
  let rel = rd * (t * G.sitio.w); let punto = length(rel) * V.tanY * 2 * V.size.w * k; let dentro = smoothstep(-G.color.w + punto, -G.color.w - punto, forma(q.xy)) * step(0.0, m.z); let base = mix(G.orla.rgb, G.color.rgb, dentro);
  // luz propia: la de una chapa a pleno sol, haya o no sombra; un poco de relieve y un brillo, solo en los cantos: en la cara plana lavaria el color
  let sol = max(F.sun * lum(F.sunColor) / PI, .12); let l = .78 + .34 * dot(n, normalize(F.sunDir + G.n.xyz * 1.2)); let h = normalize(F.sunDir - rd); let brillo = pow(max(dot(n, h), 0.0), 40.0) * .35 * smoothstep(.97, .75, abs(m.z));
  var s: Pinta; s.color = vec4f((base * max(l, .35) + brillo) * sol * 1.12, 1); let x = V.viewProj * vec4f(rel, 1); s.fondo = x.z / x.w; return s;
}
