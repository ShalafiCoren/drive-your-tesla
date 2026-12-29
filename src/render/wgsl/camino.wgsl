// Cuánto se ha movido en la imagen cada punto de lo que anda por su cuenta: la mascota, la gente, el tráfico (WorldPart.camino). El suavizado junta trece imágenes, y para eso tiene que saber dónde estaba antes cada punto:
// lo que hace la cámara ya lo sabe; lo que hacen ellos, no, y su contorno salía a escalones. Quien se mueve pinta aquí otra vez su malla con dos sitios por punto, el de ahora y el de la imagen anterior.
// Se pega detrás del sombreador de cada uno. El grupo 1 es la profundidad de la imagen ya pintada; el 0 y el 2, los de siempre.
@group(1) @binding(0) var caZ: texture_depth_2d;
struct Camino { @builtin(position) pix: vec4f, @location(0) ahora: vec3f, @location(1) antes: vec3f }
/** Los dos sitios, respecto a la cámara de ahora (sitio en el mundo - V.cam). Si entre uno y otro hay más de medio metro no ha andado: es que acaba de salir, o ha saltado de sitio. */
fn camino_de(ahora: vec3f, antes: vec3f) -> Camino {
  var o: Camino; let a = select(ahora, antes, dot(ahora - antes, ahora - antes) < 1.0); o.pix = V.viewProj * vec4f(ahora, 1); o.ahora = (V.viewProjStill * vec4f(ahora, 1)).xyw; o.antes = (V.prevViewProj * vec4f(a + V.camStep, 1)).xyw; return o;
}
@fragment fn camino_fs(i: Camino) -> @location(0) vec4f {
  let z = textureLoad(caZ, vec2i(i.pix.xy), 0); if (abs(i.pix.z - z) > z * .004 || i.antes.z <= 0) { discard; }                      // no es lo que se ve: lo tapa algo, o es el hueco entre dos mechones
  let d = i.ahora.xy / i.ahora.z - i.antes.xy / i.antes.z; return vec4f(d.x * .5, d.y * -.5, 0, 0);
}
