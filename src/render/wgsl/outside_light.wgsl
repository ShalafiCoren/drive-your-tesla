// What the car does to the light around it: it hides a part of the sky from the ground. Closed forms, no textures; needs only frame.wgsl, so every shader of the world can call it (docs/outside.md).
// Car space: X right, Y forward, Z up, origin on the ground between the axles.
// Medidas del Tesla Model 3: las mismas que src/tesla/medidas.ts (test/tesla.ts avisa si se separan).
const T_EJE: f32 = 1.4375;                                                 // mitad de la batalla
const T_VIA: f32 = .79;                                                    // mitad de la vía
const T_BUJE: f32 = .332;                                                  // altura del buje
const T_MORRO: f32 = 2.312;
const T_COLA: f32 = -2.407;
const T_FARO = vec3f(.655, 1.985, .687);                                   // centro del faro y del piloto del lado derecho
const T_PILOTO = vec3f(.70, -2.14, .875);
const BESIDE_R: f32 = .3353;                                               // tyre: radius, half width
const BESIDE_W: f32 = .1175;

/** Place in car space of a point relative to the camera. */
fn beside(rel: vec3f) -> vec3f { let q = rel + (V.cam - F.carPos); return vec3f(dot(q, F.carX), dot(q, F.carY), dot(q, F.carZ)); }
/** Arc tangent, right to .004. */
fn beside_atan(x: vec4f) -> vec4f { let a = abs(x); let far = a > vec4f(1); let t = select(a, 1 / max(a, vec4f(1e-6)), far); let p = t * (1.0583982 - .273 * t); return sign(x) * select(p, 1.5707963 - p, far); }
/** Share of the light of a closed sky that a standing wall takes from a level place at the distance a: the wall reaches from b.x to b.y sideways and from c.x to c.y above the place. */
fn beside_wall(a: f32, b: vec2f, c: vec2f) -> f32 { let h = max(c, vec2f(0)); let k = a / sqrt(a * a + h * h); let t = beside_atan(vec4f(b.y * k.x, b.x * k.x, b.y * k.y, b.x * k.y) / a); return (k.x * (t.x - t.y) - k.y * (t.z - t.w)) * .15915494; }
/** The same for a level plate at the height h above the place, corners from lo to hi. */
fn beside_plate(lo: vec2f, hi: vec2f, h: f32) -> f32 {
  let q = h * h; let r = 1 / sqrt(vec4f(lo * lo, hi * hi) + q); let A = beside_atan(vec4f(hi.y * r.z, hi.y * r.x, lo.y * r.z, lo.y * r.x)); let B = beside_atan(vec4f(hi.x * r.w, lo.x * r.w, hi.x * r.y, lo.x * r.y));
  return (hi.x * r.z * (A.x - A.z) - lo.x * r.x * (A.y - A.w) + hi.y * r.w * (B.x - B.y) - lo.y * r.y * (B.z - B.w)) * .15915494;
}
/** 0 .. 1: how much of the sky the car hides from a level place p (car space). Body = a box over the ground, each wheel = a cylinder that stands on it (and leaves it in a jump); sizes fitted to the traced shade of the real car (pipeline/tesla/sombra.py, rms .014). */
fn beside_shade(p: vec3f) -> f32 {
  let x = abs(p.x); let y = p.y; let tail = -2.249; let nose = 2.189; let half = .839; let w0 = .111; if (x > 4.4 || y > 6 || y < -6) { return 0; }
  // the wheels follow the ground as far as their springs let them
  let gap = max(-.085 - p.z, 0); let below = .198 - p.z;
  var body = 0.0; if (below > 0) { body = beside_plate(vec2f(-half - x, tail - y), vec2f(half - x, nose - y), max(below, .02)); }
  if (x > half) { body += beside_wall(x - half + .002, vec2f(tail - y, nose - y), vec2f(below, .961 - p.z)); }
  if (y > nose) { body += beside_wall(y - nose + .002, vec2f(-half - x, half - x), vec2f(below, .584 - p.z)); } else if (y < tail) { body += beside_wall(tail - y + .002, vec2f(-half - x, half - x), vec2f(below, .934 - p.z)); }
  let w = abs(vec2f(x - T_VIA, abs(y) - T_EJE)); let H = BESIDE_R + gap; let d2 = w.y * w.y + H * H; let s = 1.6 * (sqrt(d2) - BESIDE_R) + .004;
  let u = vec2f(w.x + w0, w.x - w0) / s; let g = u / (1 + u * u) + beside_atan(u.xyxy).xy; var tyre = BESIDE_R * H / d2 * (g.x - g.y) * .31830989;
  if (w.x > w0) { let side = beside_wall(w.x - w0 + .002, vec2f(-.33 - w.y, .33 - w.y), vec2f(gap, gap + .6)); tyre = side + tyre * (1 - 2 * side); }
  // below the floor the wheels close what the body leaves open, beside the car both hide the same part
  let a = sat(body); let b = sat(tyre); let edge = smoothstep(5.0, 6.0, abs(y)) + smoothstep(3.4, 4.4, x); return (a + mix(b * (1 - a), max(b - a, 0), smoothstep(.819, .919, x))) * (1 - sat(edge));
}
/** Share of the soft light that is left on level ground near the car. */
fn beside_sky(rel: vec3f) -> f32 { let p = beside(rel); if (p.z > .9 || p.z < -2.5) { return 1; } return 1 - .97 * beside_shade(p); }

// ---- lamps. LED: cruce con corte europeo (sube 15 grados hacia la derecha), largas sin corte. Luz por estereorradián en la escala de la calle: 1 lux = .028, así que el punto más fuerte del cruce, unas 32.000 candelas, son 900.
const BESIDE_WARM = vec3f(.93, .97, 1);
const BESIDE_RED = vec3f(1, .030, .012);
const BESIDE_FRONT = array<vec4f, 4>(vec4f(-.655, 1.985, .687, 0), vec4f(-.655, 1.985, .687, 1), vec4f(.655, 1.985, .687, 1), vec4f(.655, 1.985, .687, 0));   // cada faro dos veces: cruce y largas
/** Un faro en la dirección d (espacio del coche, cualquier largo): cruce (pod = 0) o largas (pod = 1). */
fn beside_beam(d: vec3f, pod: f32) -> f32 {
  if (d.y < .02) { return 0; } let x = d.x / d.y; let y = d.z / d.y + .0105; let q = x * x;
  if (pod > .5) { return 2100 * F.lamps.y * (exp(-q * 190 - y * y * 420) + .16 * exp(-q * 14 - y * y * 60) + .003 * exp(-q * .8 - y * y * 3)); }
  // y = altura sobre el corte: a la izquierda es recto, a la derecha sube hasta alumbrar la acera
  let v = y - clamp(x * .268, 0, .040); let bajo = smoothstep(.0045, -.0075, v); let hondo = v + .012;
  return 900 * F.lamps.x * (bajo * (exp(-q * 34 - hondo * hondo * 1500) + .34 * exp(-q * 4.2 - v * v * 110) + .085 * exp(-q * .62 - v * v * 9)) + .0016 * exp(-q * .5 - v * v * 4));
}
const BESIDE_GAIN = 1.0;
const BESIDE_SHINE = .13;                                                   // share of it in the reflections: their peaks would burn out
/** Tail lamp: light per steradian straight behind the car. */
fn beside_tail() -> f32 { return .30 * F.lamps.w + 2.4 * F.lamps.z; }
/** Is this point (car space) one that the lamps can reach at all? 1 = in front of the car, -1 = behind it, 0 = no. */
fn beside_reach(p: vec3f) -> i32 {
  if (p.y > 2.1) { return select(0, 1, F.lamps.x + F.lamps.y > 0 && p.y < 90 && abs(p.x) < 3 + 1.6 * p.y && abs(p.z) < 2 + p.y * .7); }
  return select(0, -1, F.lamps.w + F.lamps.z > 0 && p.y < -2.25 && p.y > -16 && abs(p.x) < 7);
}
/** Light of the lamps that the ground at rel sends to the eye (v). n, albedo: the matt body; m, coat, rough: the film of water; w, sheet, still: normal, share and roughness of standing water. */
fn beside_lamps_ground(rel: vec3f, v: vec3f, n: vec3f, albedo: vec3f, m: vec3f, coat: f32, rough: f32, w: vec3f, sheet: f32, still: f32) -> vec3f {
  let p = beside(rel); let where_ = beside_reach(p); if (where_ == 0) { return vec3f(0); } var sum = vec3f(0); var brillo = 0.0; let count = select(2, 4, where_ > 0);
  let NcV = max(dot(m, v), .02); let NwV = max(dot(w, v), .02);
  for (var k = 0; k < count; k++) {
    var at = vec3f(T_PILOTO.x * (2 * f32(k) - 1), T_PILOTO.y - .06, T_PILOTO.z); var pod = 0.0; if (where_ > 0) { let q = BESIDE_FRONT[k]; at = q.xyz; pod = q.w; }
    let d = p - at; let d2 = dot(d, d) + .01; let far = sqrt(d2); var e = 0.0; if (where_ > 0) { e = beside_beam(d, pod); } else { e = beside_tail() * max(-d.y / far, 0); } e /= d2; if (e < .0008) { continue; }
    let l = -(F.carX * d.x + F.carY * d.y + F.carZ * d.z) / far; let h = normalize(l + v); let f = fresnel1(.02, sat(dot(v, h))); let NoL = max(dot(n, l), 0); let NcL = max(dot(m, l), 0); let NwL = max(dot(w, l), 0);
    let soft = .018 / far;                                                   // size of the lens as an angle: it widens the shine a little
    sum += e * (NoL * lum(albedo) * .31830989 * (1 - sheet) * select(.45, 1.0, where_ > 0)); brillo += e * f * select(1.0, BESIDE_SHINE, where_ > 0) * (NcL * coat * (1 - sheet) * ggx(sat(dot(m, h)), NcL, NcV, sqrt(rough * rough + soft)) + NwL * sheet * ggx(sat(dot(w, h)), NwL, NwV, sqrt(still * still + soft)));
  }
  // de cara a los faros, el agua del suelo saldria blanca del todo: el centro del reguero se dobla en .44 y los bordes se quedan como son. Pegado al morro no llega luz: lo tapa el paragolpes
  // y entra poco a poco: con un borde corto se veia una raya recta delante del coche, y detras un bloque rojo
  if (where_ > 0) { brillo = .32 * (1 - exp(-brillo * .27)) * smoothstep(2.3, 6.8, p.y); sum *= smoothstep(2.3, 5.2, p.y); }
  else { brillo = .13 * (1 - exp(-brillo * 3)) * smoothstep(2.25, 5.5, -p.y); sum *= smoothstep(2.25, 3.8, -p.y); } return (sum + brillo) * select(BESIDE_RED, BESIDE_WARM, where_ > 0);
}
/** Light of the lamps on other things (plants, stones, posts): irradiance / pi for the normal n, soft = 1 for leaves that take light from everywhere. Multiply it by the albedo. */
fn beside_lamps(rel: vec3f, n: vec3f, soft: f32) -> vec3f {
  let p = beside(rel); let where_ = beside_reach(p); if (where_ == 0) { return vec3f(0); } let ahead = where_ > 0; let d = p - select(vec3f(0, T_PILOTO.yz), vec3f(0, T_FARO.yz), ahead); let d2 = dot(d, d) + .15; let far = sqrt(d2);
  let l = -(F.carX * d.x + F.carY * d.y + F.carZ * d.z) / far; let g = max(mix(dot(n, l), .5, soft * .6), 0) * .31830989 / d2;
  if (ahead) { return BESIDE_WARM * (g * 2 * (beside_beam(d, 0) + beside_beam(d, 1))); } return BESIDE_RED * (g * 2 * beside_tail() * max(-d.y / far, 0));
}

// ---- the burning front lamps themselves: a reflector behind ribbed glass. Only for fragment shaders.
/** Light of the lens at p (car space) towards the eye (unit vector in car space). The nearer the eye is to the beam, the brighter the hot place on the reflector, which wanders with the eye; around it one sees the dim ribbed glass. */
fn beside_lens(p: vec3f, eye: vec3f) -> vec3f {
  let head = abs(p.x) > .43; let side = sign(p.x); let middle = select(vec2f(side * select(.0975, .292, abs(p.x) > .195), .6395), vec2f(side * .5575, .6065), head); let half = select(vec2f(.072), vec2f(.110, .060), head);
  let q = (vec2f(p.x, p.z) - middle) / half; let t = vec2f(eye.x, eye.z + .03 * eye.y) / max(eye.y, .08); let off = dot(t, t); let r = length(q);
  // ribs of the glass, as long as they are wider than a pixel; each one bends the light a little differently
  let x = (p.x - middle.x) / select(.0118, .0092, head); let fine = 1 - smoothstep(.25, .6, fwidth(x)); let rib = i32(floor(x)) + 64; let u = fract(x) * 2 - 1; let own = hash1(u32(rib) + select(0u, 97u, head) + select(0u, 31u, side > 0)) - .5;
  let d = q - clamp(t * 1.5, vec2f(-.85), vec2f(.85)) + vec2f((u * .16 + own * .20) * fine, 0); let hot = exp(-dot(d, d) * select(4.6, 3.6, head)) + .8 * exp(-dot(d, d) * 24);
  let power = 6 * exp(-off * 60) + 4.2 * exp(-off * 2.2) + .9 / (1 + off * .4);
  let c = u - clamp(t.x * 1.6, -.7, .7); let line = mix(1.0, .42 + 1.5 * exp(-c * c * 7), fine) * (1 + .8 * own * fine);
  // the rest of the reflector: rings of the paraboloid, brighter towards the rim that faces the eye
  let ring = .75 + .25 * cos(r * 19 + own * 2 * fine); let rest = (.16 + .55 * exp(-off * 1.1)) * ring * line * (.75 + .35 * dot(q, t / (1 + sqrt(off))));
  // bulb with its shield in the middle, dark rim
  let bulb = .30 + .70 * smoothstep(.13, .21, length(vec2f(q.x * select(1.0, 1.83, head), q.y))); let edge = select(1 - smoothstep(.88, 1.0, r), (1 - smoothstep(.92, 1.0, abs(q.x))) * (1 - smoothstep(.87, 1.0, abs(q.y))), head);
  return (mix(vec3f(1, .74, .42), vec3f(1, .90, .72), sat(hot)) * (power * hot * mix(1.0, line, .55)) + vec3f(1, .86, .66) * rest) * (bulb * (.10 + .90 * edge));
}
