// Desenfoque de lente: lo que no esta a la distancia enfocada se abre en un circulo. Va despues del movimiento y del agua, y antes de la pelicula. Detras de SHARED y FULLSCREEN.
struct Lente { size: vec4f, k: vec4f }                                       // ancho, alto, 1 / ancho, 1 / alto · radio en pixeles por cada 1/m de diferencia, 1 / metros enfocados, radio mayor, puntos
@group(1) @binding(0) var color: texture_2d<f32>;                             // la imagen, con sus niveles
@group(1) @binding(1) var motion: texture_2d<f32>;                            // z = metros hasta cada punto (taa.wgsl)
@group(1) @binding(2) var<uniform> P: Lente;
@group(1) @binding(3) var bloques: texture_2d<f32>;                           // de cada bloque de 16 x 16, el circulo mayor de lo que esta delante del foco
const LADO = 16;

/** Radio del circulo en pixeles: positivo detras del foco, negativo delante. */
fn radio(d: f32) -> f32 { return clamp(P.k.x * (P.k.y - 1 / max(d, .05)), -P.k.z, P.k.z); }

@fragment fn enfoque_bloque(i: FsOut) -> @location(0) vec4f {
  let b = vec2i(i.pos.xy) * LADO; let hi = vec2i(P.size.xy) - 1; var m = 0.0;
  for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) { let d = textureLoad(motion, min(b + vec2i(x, y) * 4 + 2, hi), 0).z; if (d > 0) { m = max(m, -radio(d)); } } } return vec4f(m, 0, 0, 1);
}
/** Lo de delante se sale de su silueta: cada bloque sabe si le llega el circulo de un vecino. */
@fragment fn enfoque_reparte(i: FsOut) -> @location(0) vec4f {
  let c = vec2i(i.pos.xy); let hi = vec2i(textureDimensions(bloques)) - 1; var m = 0.0;
  for (var y = -3; y < 4; y++) { for (var x = -3; x < 4; x++) { let r = textureLoad(bloques, clamp(c + vec2i(x, y), vec2i(0), hi), 0).r; let hueco = f32(max(max(abs(x), abs(y)) - 1, 0) * LADO); if (r > hueco) { m = max(m, r); } } } return vec4f(m, 0, 0, 1);
}
@fragment fn enfoque(i: FsOut) -> @location(0) vec4f {
  let p = vec2i(i.pos.xy); var d0 = textureLoad(motion, p, 0).z; var c0 = select(0.0, radio(d0), d0 > 0); let centro = textureLoad(color, p, 0); let delante = textureLoad(bloques, p / LADO, 0).r; var R = max(abs(c0), delante);
  // en el borde de lo enfocado, la distancia va a saltos de un pixel: se cuenta cuanto fondo hay alrededor, y el fondo borroso entra en esa parte
  var fondo = 1.0; var propio = 1.0;
  if (delante < .7) {
    let hi = vec2i(P.size.xy) - 1; var q = 0.0; var cm = 0.0; var dm = d0;
    for (var y = -1; y < 2; y++) { for (var x = -1; x < 2; x++) { let d = textureLoad(motion, clamp(p + vec2i(x, y), vec2i(0), hi), 0).z; let c = select(0.0, radio(d), d > 0); q += f32((2 - abs(x)) * (2 - abs(y))) / 16 * smoothstep(.4, 2.4, c); if (c > cm) { cm = c; dm = d; } } }
    if (cm > 2.4 && q < .999) { fondo = q; propio = select(.02, 1.0, c0 > .5 * cm); d0 = dm; c0 = cm; R = cm; }
  }
  if (R < .7) { return centro; }
  let n = P.k.w; let paso = R * sqrt(3.14159 / n); let nivel = clamp(log2(paso), 0, 3.0); let giro = 6.2831853 * fract(52.9829189 * fract(dot(vec2f(p), vec2f(.06711056, .00583715)))); var sum = centro.rgb * propio; var w = propio;
  for (var k = 1.0; k <= n; k += 1) {
    let r = sqrt((k - .5) / n) * R; let a = k * 2.39996323 + giro; let uv = i.uv + vec2f(cos(a), sin(a)) * r * P.size.zw; if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { continue; }
    let d = textureLoad(motion, vec2i(uv * P.size.xy), 0).z; var c = select(0.0, abs(radio(d)), d > 0); if (d > d0 * 1.02) { c = min(c, abs(c0) * 1.6); }          // lo de detras no mancha lo que esta enfocado
    let m = smoothstep(r - paso * .5 - .5, r + paso * .5 + .5, c); sum += mix(sum / w, textureSampleLevel(color, linearClamp, uv, min(nivel, log2(max(c, 1)))).rgb, m); w += 1;
  }
  return vec4f(mix(centro.rgb, sum / w, fondo), centro.a);
}
