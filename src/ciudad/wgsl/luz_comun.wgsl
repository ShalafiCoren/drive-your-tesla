// Luz sobre las cosas de la ciudad. La primera mitad es la forma corta de la luz de un sitio (hojas, corteza); la segunda, `shade`, es la de RallyBench (light.wgsl).
/** light(n) = e (1 + g.xyz n + g.w (n.z^2 - 1/3)); tint queda a cero: en la calle la luz de arriba y la de los lados tienen colores que ya van en e. */
struct Soft { e: vec3f, g: vec4f, tint: vec2f }
fn soft_fetch(xy: vec2f, height: f32) -> Soft {
  let c = ambient_fetch(xy, height); let e = ambient_mean(c); let k = .5 / max(lum(e), 1e-5); let up = lum(c.zp); let down = lum(c.zn);
  return Soft(e, vec4f((lum(c.xp) - lum(c.xn)) * k, (lum(c.yp) - lum(c.yn)) * k, (up - down) * k, ((up + down) * k - 1) * 1.5), vec2f(0));
}
fn soft_eval(e: vec3f, g: vec4f, n: vec3f) -> vec3f { return e * max(1 + dot(g, vec4f(n, n.z * n.z - .3333)), .15); }

/** All light on a surface with a water film. mirror: what a smooth surface would show in the direction of reflection (already blurred for the roughness of the film). */
fn shade(s: Surface, rel: vec3f, a: AmbientCube, sun: f32, mirror: vec3f) -> vec3f {
  let v = normalize(-rel); let NoV = max(abs(dot(s.normal, v)), .02); let F0 = mix(vec3f(s.f0), s.albedo, s.metal); let body = s.albedo * (1 - s.metal);
  var c = body * ambient_eval(a, s.normal) * (1 - s.trans); if (s.trans > 0) { c += body * s.trans * ambient_eval(a, -s.normal); }
  let eb = env_brdf(s.rough, NoV); let r = reflect(-v, s.normal); c += ambient_eval(a, normalize(mix(r, s.normal, s.rough * s.rough))) * (F0 * eb.x + eb.y); c *= s.ao;
  let l = F.sunDir; let h = normalize(l + v); let e = F.sunColor * F.sun * sun;
  if (sun > 0 && F.sun > 0) {
    let NoL = dot(s.normal, l); if (NoL > 0) { c += e * NoL * (body * (1 - s.trans) / PI + fresnel(F0, sat(dot(v, h))) * ggx(sat(dot(s.normal, h)), NoL, NoV, s.rough)); } else { c += e * -NoL * body * s.trans / PI; }
  }
  if (s.coat > 0) {
    let n = s.coatNormal; let NcV = max(dot(n, v), .02); let f = fresnel1(.02, NcV) * s.coat; var w = mirror;
    c = c * (1 - f) + w * f;
    let NoL = dot(n, l); if (sun > 0 && NoL > 0) { c += e * NoL * s.coat * fresnel1(.02, sat(dot(v, h))) * ggx(sat(dot(n, h)), NoL, NcV, s.coatRough); }
  }
  return c + s.emit;
}
