// Las plantas del barrio (verde.ts). Va detras de SHARED.
// Una planta es una lista de piezas (plantas.pack, la hace tu-barrio/mundo/plantas/planta.py). El sombreador de vertices saca de cada pieza sus triangulos: 3 * T vertices, segun su FORMA.
// Lejos se pintan solo las primeras piezas de la lista, mas grandes: `guarda` = que parte queda. Las que se van, encogen: nada aparece ni desaparece de golpe.
struct Planta { p: vec3f, alto: f32, ancho: f32, rumbo: f32, especie: f32, tono: f32 }
struct Variante { lo: vec3f, alto: f32, size: vec3f, ancho: f32, tinte0: vec3f, modulo: f32, tinte1: vec3f, radio: f32, corteza0: vec3f, viento: f32, corteza1: vec3f, crece: f32, marco: vec4f, caja: vec4f, copa: vec4f }      // marco: dibujo de lejos: x, y, lado del cuadro, 0 (texels). caja: media anchura, alto, altura de abajo (m), lustre de la hoja. copa: del color de la hoja al de la copa, y cuanto mas claras salen las que dan al sol (COPA, en verde.ts)
@group(1) @binding(0) var<storage, read> hojas: array<array<vec4u, 2>>;
@group(1) @binding(1) var<storage, read> palos: array<vec4u>;
@group(1) @binding(2) var<storage, read> plantas: array<Planta>;
@group(1) @binding(3) var<storage, read> variantes: array<Variante>;
@group(1) @binding(4) var dibColor: texture_2d<f32>;
@group(1) @binding(5) var dibNormal: texture_2d<f32>;
@group(1) @binding(6) var dibSol: texture_2d<f32>;
@group(1) @binding(7) var mechones: texture_2d_array<f32>;                     // mechones.py: 0-3 mechon de pino de lado, 4-5 de punta, 6-8 y 9 mata de cinco o seis, 10-12 y 13 mata de veinte, 14-15 ramita de cipres, 16-17 mata, 18-19 ramo de olivo, 20-29 hierbas de un palmo (en ellas el verde es lo seco y el azul la flor). Rojo, lo claro; verde, madera; alfa, cuanto tapa
const PINO_LADO = array<vec2f, 3>(vec2f(0, 4), vec2f(6, 3), vec2f(10, 3)); const PINO_PUNTA = array<vec2f, 3>(vec2f(4, 2), vec2f(9, 1), vec2f(13, 1)); const CIPRES = array<vec2f, 3>(vec2f(14, 2), vec2f(16, 2), vec2f(16, 2));      // la primera y cuantas hay
@group(2) @binding(0) var<storage, read> lista: array<vec2u>;                // planta (20 bits) y variante (12), parte de las piezas que queda

override FORMA: u32 = 0u;      // 0 manojo de agujas, 1 hoja, 2 tira, 3 bola, 4 abanico, 5 placa, 6 pluma (hoja de muchos foliolos). Laminas, solo en la imagen principal: 7 mechon de pino, 8 ramita de cipres, 9 ramo de olivo, 10 hierba de un palmo
override T: u32 = 3u;          // triangulos por pieza
override LADOS: u32 = 6u;      // caras de un palo
/** Lo que cambia la luz al atravesar una hoja: mas amarilla si es verde, casi igual si es una flor. */
fn trasluz(b: vec3f) -> vec3f { return mix(vec3f(1.16, 1.0, 1.12), vec3f(1.42, 1.34, .62), sat((b.g - max(b.r, b.b) * .85) * 6 / max(b.g, .001))); }

/** c = coseno y seno del rumbo. El +Y de la planta mira hacia el rumbo. */
fn gira(p: vec3f, c: vec2f) -> vec3f { return vec3f(p.x * c.x + p.y * c.y, p.y * c.x - p.x * c.y, p.z); }
fn desgira(p: vec3f, c: vec2f) -> vec3f { return vec3f(p.x * c.x - p.y * c.y, p.x * c.y + p.y * c.x, p.z); }

/** Brisa de costa. h = altura del punto en la planta, H = alto de la planta, flex = lo suelto que esta. */
fn brisa(pie: vec2f, h: f32, H: f32, flex: f32, fase: f32) -> vec3f {
  if (V.kind == 3 && V.planes[0].w > 12) { return vec3f(0); }               // los mapas de sombra grandes no se pintan en cada imagen: con las hojas quietas, la sombra de lejos no da saltos
  let t = F.time; let ph = pie.x * .37 + pie.y * .29; let racha = .55 + .45 * sin(t * .43 + pie.x * .021 + pie.y * .033) * sin(t * .19 + pie.x * .009); let k = h / max(H, 1);
  let tronco = vec2f(.86, .5) * (k * k * H * .0032 * racha * (1 + .8 * sin(t * 1.15 + ph)));
  let rama = vec3f(sin(t * 2.1 + fase * 6.28 + ph), cos(t * 1.7 + fase * 9.1), .6 * sin(t * 2.6 + fase * 4)) * (flex * .020 * racha);
  let hoja = vec3f(sin(t * 6.1 + fase * 40), cos(t * 5.3 + fase * 31), sin(t * 7.3 + fase * 23)) * (flex * flex * .005 * racha); return vec3f(tronco, 0) + rama + hoja;
}

struct Punto { rel: vec3f, viva: f32, n: vec3f, cielo: f32, base: vec3f, tras: f32, ajuste: vec4f, uv: vec2f, c: vec2f, radio: f32, copa: vec4f, lustre: f32, capa: u32, vale: f32 }
fn punto(vi: u32, ii: u32) -> Punto {
  var o: Punto; let L = lista[ii]; let P = plantas[L.x & 0xfffffu]; let W = &variantes[L.x >> 20u]; let guarda = bitcast<f32>(L.y); let h = hojas[vi / (3u * T)]; let tri = (vi / 3u) % T; let q = vi % 3u;
  let orden = f32((h[1].w >> 8u) & 255u) / 256; var viva = 1.0; var g = 1.0; if (guarda < 1) { viva = sat((guarda - orden) / (guarda * .25)); let queda = guarda * (1 - .125 * sat((1 - guarda) * 8)); g = select(min(inverseSqrt(queda), (*W).crece), 1.0, orden == 0); } o.viva = viva; if (viva <= 0) { return o; }
  let xy = unpack2x16unorm(h[0].x); let zl = unpack2x16unorm(h[0].y); let l5 = unpack4x8unorm(h[1].y); let c4 = unpack4x8unorm(h[1].x); var esc = vec3f(P.ancho / (*W).ancho, P.ancho / (*W).ancho, P.alto / (*W).alto); if ((*W).modulo > 0) { esc.x = 1; } let t3 = pow(esc.x * esc.y * esc.z, .3333); let talla = select(clamp(t3, .8, 1.3), t3, (*W).alto < .25);
  let c = vec2f(cos(P.rumbo), sin(P.rumbo)); let sitio = ((*W).lo + (*W).size * vec3f(xy, zl.x)) * esc; let el = oct_decode(unpack2x16snorm(h[0].z)); let nl = oct_decode(unpack2x16snorm(h[0].w)); let e = gira(el, c); let s = normalize(cross(e, gira(nl, c))); let m = cross(s, e); let nor = gira(nl, c);
  let pie = P.p - V.cam; let rel = pie + gira(sitio, c) + brisa(P.p.xy, sitio.z, P.alto, l5.z, l5.w) * (*W).viento; let curva = f32(h[1].w & 255u) / 127.5 - 1; let mira = select(normalize(-rel), -V.forward, V.kind == 3);
  var largo = zl.y * 8 * talla * viva; let ancho = c4.w; let fase = l5.w; var d = vec3f(0); var n = nor; var claro = 1.0; let ft = f32(tri);
  if (FORMA == 0u) {                                                           // aciculas: palas finas alrededor del brote, siempre de canto a nadie
    largo *= g; let kf = ft + fase * 7; let a = kf * 2.39996; let r = cos(a) * s + sin(a) * m; let b = normalize(e * (.60 + .32 * fract(kf * .37)) + r * .62); let w = normalize(cross(b, mira)) * (largo * ancho * .5 * pow(9 / f32(T), .8)); let t0 = e * (largo * .42 * fract(kf * .618));
    d = t0 + select(select(-w, w, q == 1u), b * (largo * .66), q == 2u); n = normalize(nor + r * .55 + b * .2); claro = select(.80, 1.16, q == 2u);
  } else if (FORMA == 1u) {                                                    // hoja en rombo, doblada por el nervio
    largo *= g;
    if (T == 4u) {                                                             // de cerca, ovalada: base, dos anchos y punta
      let k = array<u32, 12>(0u, 1u, 2u, 2u, 1u, 3u, 2u, 3u, 4u, 4u, 3u, 5u)[tri * 3u + q]; let u = array<f32, 6>(0, .32, .32, .70, .70, 1)[k]; let z = array<f32, 6>(0, 1, -1, .72, -.72, 0)[k]; let lomo = largo * ancho * .16 * abs(z);
      d = e * (largo * u) + s * (largo * ancho * .42 * z) + m * (lomo - largo * curva * .34 * u * u); n = normalize(m - s * (z * .42) + e * (curva * .65 * (u - .15))); claro = .90 + .14 * u;
    } else {
    let w = s * (largo * ancho * .5); let medio = e * (largo * .44) + m * (largo * ancho * .16); let punta = e * largo - m * (largo * curva * .3); let z = select(-1.0, 1.0, tri == 0u);
    if (q == 0u) { d = vec3f(0); } else if ((q == 1u) == (tri == 0u)) { d = medio + w * z; } else { d = punta; } n = normalize(m - s * (z * .36) + e * select(0.0, .22, q == 2u) * curva); claro = select(1.0, .9, q == 0u); }
  } else if (FORMA == 2u) {                                                    // tira: foliolo de palmera, brizna
    let w = s * (largo * ancho * .5 * min(g * g, 5.0)); let cae = vec3f(0, 0, -1) * (largo * curva); let p1 = e * (largo * .55) + cae * .30; let p2 = e * largo + cae;
    if (T == 1u) { d = select(select(-w, w, q == 1u) * 1.25, p2, q == 2u); }
    else if (tri == 0u) { d = select(select(-w, w, q == 1u), p1 + w * .8, q == 2u); } else if (tri == 1u) { d = select(select(-w, p1 + w * .8, q == 1u), p1 - w * .8, q == 2u); } else { d = select(select(p1 - w * .8, p1 + w * .8, q == 1u), p2, q == 2u); }
    n = normalize(m + select(0.0, .3, q == 2u) * e * curva); claro = select(.92, 1.08, q == 2u);
  } else if (FORMA == 3u) {                                                    // fruta: un disco que mira a la camara; la bola la hace el pixel
    let k = tri * 3u + q; let u = vec2f(select(-1.0, 1.0, k == 1u || k == 2u || k == 4u), select(-1.0, 1.0, k == 2u || k == 4u || k == 5u)); let x = normalize(cross(vec3f(0, 0, 1), mira + vec3f(0, 1e-4, 0))); let y = cross(mira, x); d = (x * u.x + y * u.y) * (largo * .5 * min(g, 1.5)); o.uv = u; n = mira;
  } else if (FORMA == 4u) {                                                    // ramita plana de cipres
    largo *= g; let a = (ft - f32(T - 1u) * .5) * .58; let b = cos(a) * e + sin(a) * s; let w = (cos(a) * s - sin(a) * e) * (largo * ancho * .5 * min(3 / f32(T), 2.0)); d = select(select(-w, w, q == 1u), b * (largo * (1 - .24 * abs(ft - f32(T - 1u) * .5))), q == 2u) + m * (largo * .10 * (fract(fase * 7 + ft * .37) - .5)); n = normalize(nor + s * (sin(a) * .5)); claro = select(.84, 1.14, q == 2u);
  } else if (FORMA == 6u) {                                                    // pluma: foliolos finos a los dos lados de un nervio que cuelga
    largo *= g; let F6 = f32(T); let par = floor(ft * .5); let z = select(-1.0, 1.0, (tri & 1u) == 0u); let u = (par + .5 + .22 * z) / ceil(F6 * .5); let mas = sqrt(14 / F6); let cae = vec3f(0, 0, -1) * (largo * curva); let hacia = normalize(e + vec3f(0, 0, -curva * 2 * u)); let gira = .35 * sin(fase * 40 + u * 5);
    let b = normalize(hacia * (.62 + .25 * u) + (s * cos(gira) + m * sin(gira)) * (z * .72)); let l = largo * .26 * mas * (1 - .55 * abs(u * 1.5 - .62)); let w = normalize(cross(b, mira)) * (largo * ancho * .5 * mas); let t0 = e * (largo * u * .92) + cae * (u * u);
    d = t0 + select(select(-w, w, q == 1u) + b * (l * .18), b * l, q == 2u); n = normalize(nor + m * .4 + b * .25 * z); claro = select(.90, 1.10, q == 2u);
  } else if (FORMA == 10u) {                                                   // hierba de un palmo: tarjetas quietas, cruzadas y abiertas. La lamina la dice la propia pieza; la luz, la del suelo donde crece
    let k = tri * 3u + q; let u = vec2f(select(0.0, 1.0, k == 1u || k == 2u || k == 4u), select(0.0, 1.0, k == 2u || k == 4u || k == 5u)); let x = u.x * 2 - 1; let nace = select(0.0, 1.0, abs(e.z) > .5); d = e * (largo * u.y) + s * (x * largo * ancho); o.uv = vec2f(u.x, 1 - u.y); o.capa = (h[1].w & 255u) >> 2u; o.vale = guarda;
    n = normalize(vec3f(0, 0, 1) + (s * (x * .55) + e * .1) * nace); claro = mix(1.0, mix(.52, 1.10, smoothstep(0.0, .55, u.y)), nace);      // al pie, mas oscuro: es la sombra que se da la mata a si misma
  } else if (FORMA >= 7u) {                                                    // lamina: un mechon dibujado aguja a aguja. Gira sobre su rama hacia quien mira; si viene de frente, se ve de punta
    // De lejos quedan menos piezas y mas grandes: en vez de agrandar el mechon se pone una mata con mas mechones de su tamano
    largo *= g; let mide = largo * (.84 + .32 * fract(fase * 53.0)) / select(mix(.27, .17, sat(g * 2 - 2)), .15, FORMA == 8u); let mata = select(select(0u, 1u, mide > 1), 2u, mide > 2); let k = tri * 3u + q; let u = vec2f(select(0.0, 1.0, k == 1u || k == 2u || k == 4u), select(0.0, 1.0, k == 2u || k == 4u || k == 5u)); let x = u * 2 - 1; let az = fract(fase * 37.0); o.uv = vec2f(select(u.x, 1 - u.x, fract(fase * 91.0) < .5), 1 - u.y); var c0 = vec2f(18, 2);
    if (FORMA == 7u && abs(dot(e, mira)) > .80) { let a = normalize(cross(mira, s)); let b = cross(mira, a); let r = a * x.x + b * x.y; d = e * (largo * .35) + r * (largo * .43); n = normalize(nor + r * .45); c0 = PINO_PUNTA[mata]; claro = 1.04; }
    else { let w = select(normalize(cross(e, mira)), s, FORMA == 8u); d = e * (largo * u.y) + w * (x.x * largo * select(.385, .34, FORMA == 8u)); n = normalize(nor + w * (x.x * select(.50, .22, FORMA == 8u)) + e * (u.y * .30 - .10)); if (FORMA == 7u) { c0 = PINO_LADO[mata]; } else if (FORMA == 8u) { c0 = CIPRES[mata]; } claro = mix(.84, 1.12, u.y); }
    o.capa = u32(c0.x + floor(az * c0.y));
  } else {                                                                     // placa
    let k = tri * 3u + q; let sl = abs(desgira(s, c)); let u = vec2f(select(-1.0, 1.0, k == 1u || k == 2u || k == 4u), select(-1.0, 1.0, k == 2u || k == 4u || k == 5u)); d = s * (u.x * zl.y * 8 * ancho * 2 * dot(sl, esc)) + e * (u.y * zl.y * 4 * dot(abs(el), esc)); claro = mix(.30, .92, smoothstep(.30, .05, guarda));      // de cerca es el hueco oscuro entre las hojas; de lejos, el seto entero
  }
  o.rel = rel + d; o.n = n; o.cielo = l5.x; o.tras = l5.y; o.ajuste = unpack4x8snorm(h[1].z); o.c = c; o.radio = (*W).radio * esc.y; o.copa = (*W).copa; o.lustre = (*W).caja.w * select(1.0, .12, FORMA == 1u && zl.y * 8 > .20);      // las hojas grandes del centro de una copa solo tapan: con brillo se veian grises
  o.base = srgb_to_linear(c4.rgb) * mix((*W).tinte0, (*W).tinte1, sat(P.tono)) * (claro * (.92 + .16 * fract(P.p.x * 1.7 + P.p.y * 2.3))); return o;
}
fn nada() -> vec4f { return vec4f(2, 2, 2, 1); }

/** Sol que llega a un punto de una planta: el mapa de sombras dice lo de cerca (rama a rama) y lo de fuera (casas, otros arboles); lo de dentro, lejos, el ajuste que trae la pieza. */
fn sol_planta(rel: vec3f, ajuste: vec4f, c: vec2f, radio: f32) -> f32 {
  let l = F.sunDir; let fuera = sun_visible_vertex(rel + l * max(radio * .9, min(.35, radio * 1.5))); if (fuera <= 0) { return 0; } let propio = sat(ajuste.x + dot(ajuste.yzw, desgira(l, c))); let lejos = length(rel); if (V.kind != 0 || lejos > 60) { return fuera * propio; }
  return fuera * mix(propio, sun_visible_vertex(rel + l * .14), .62 * (1 - smoothstep(28.0, 60.0, lejos)));
}
/** La copa ya trae contado lo que se tapa a si misma (cielo): del mapa del suelo se toma lo de unos metros mas arriba, para no contarlo dos veces. */
fn luz_hoja(rel: vec3f, n0: vec3f, color: vec3f, cielo: f32, tras: f32, sol: f32, copa: vec4f, lustre: f32) -> vec3f {
  let flor = smoothstep(1.05, 1.5, max(color.r, color.b) / max(color.g, .001)); let base = color * mix(copa.rgb, vec3f(1.15), flor); let v = normalize(-rel); let n = select(-n0, n0, dot(n0, v) >= 0); let P = rel + V.cam; let a = ambient_fetch(P.xy, P.z + 3.5); let e0 = ambient_eval(a, n); let e1 = ambient_eval(a, -n); let tl = trasluz(base); var o = base * mix(e0, e1 * tl, tras) * cielo;
  if (F.sun > 0 && sol > 0) { let l = F.sunDir; let NoL = dot(n, l); let e = F.sunColor * (F.sun * sol / PI); o += base * mix(vec3f(1.05, 1, .80), vec3f(1), flor) * mix(copa.w, 1.0, flor) * e * ((1 - tras) * sat((NoL + .22) / 1.22) + tras * tl * sat((.22 - NoL) / 1.22) * 1.25);
    let h = normalize(l + v); if (NoL > 0 && FORMA != 5u) { o += e * (PI * NoL * .34 * lustre * fresnel1(.035, sat(dot(v, h))) * ggx(sat(dot(n, h)), NoL, max(dot(n, v), .08), .60)); } }
  return o;
}

struct HojaOut { @builtin(position) pos: vec4f, @location(0) color: vec3f }
@vertex fn hoja_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> HojaOut {
  var o: HojaOut; let p = punto(vi, ii); if (p.viva <= 0) { o.pos = nada(); return o; } o.pos = V.viewProj * vec4f(p.rel, 1); o.color = luz_hoja(p.rel, p.n, p.base, p.cielo, p.tras, sol_planta(p.rel, p.ajuste, p.c, p.radio), p.copa, p.lustre); return o;
}
@fragment fn hoja_fs(i: HojaOut) -> @location(0) vec4f { return vec4f(i.color, 1); }
struct LamOut { @builtin(position) pos: vec4f, @location(0) color: vec3f, @location(1) uv: vec2f, @location(2) @interpolate(flat) capa: u32, @location(3) @interpolate(flat) vale: f32 }
@vertex fn lamina_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> LamOut {
  var o: LamOut; let p = punto(vi, ii); if (p.viva <= 0) { o.pos = nada(); return o; } o.pos = V.viewProj * vec4f(p.rel, 1); o.color = luz_hoja(p.rel, p.n, p.base, p.cielo, p.tras, sol_planta(p.rel, p.ajuste, p.c, p.radio), p.copa, p.lustre); o.uv = p.uv; o.capa = p.capa; o.vale = p.vale; return o;
}
/** El corte es al azar por punto y por imagen: de lejos, donde una aguja ya no llega a un punto, tapa de media lo que tiene que tapar. */
@fragment fn lamina_fs(i: LamOut) -> @location(0) vec4f {
  let cerca = max(length(dpdx(i.uv)), length(dpdy(i.uv))) * 128; let t = textureSampleBias(mechones, linearClamp, i.uv, i.capa, -1.5); let lejos = smoothstep(1.2, 5.0, cerca);      // lejos: cuantos puntos de la lamina caen en uno de la pantalla
  if (i.capa >= 20u) {                                                         // una hierba: lo seco, paja; la flor, amarilla. Se va fundida
    if (sat(t.a * 1.15) * i.vale < clamp(noise4(i.pos.xy, F.frame).x, .06, .94)) { discard; } return vec4f(i.color * (t.r * 1.32) * mix(mix(vec3f(1), vec3f(2.7, 1.85, 2.5), t.g), vec3f(5.0, 2.9, .5), t.b), 1);
  }
  let a = mix(t.a, sat((t.a - .06) * 1.35), select(0.0, lejos, i.capa < 14u)); if (a < clamp(noise4(i.pos.xy, F.frame).x, .06, .94)) { discard; }                                                              // y al pino se le afila el borde: con la media a secas, los mechones de lejos eran manchas redondas
  return vec4f(mix(i.color * (t.r * 1.32), vec3f(1.12, .96, .78) * dot(i.color, vec3f(.36, .40, .10)), t.g * .85), 1);
}
@vertex fn sombra_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f { let p = punto(vi, ii); if (p.viva <= 0) { return nada(); } return V.viewProj * vec4f(p.rel, 1); }

struct BolaOut { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) uv: vec2f, @location(2) @interpolate(flat) base: vec3f, @location(3) @interpolate(flat) luz: vec2f }
@vertex fn bola_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BolaOut { var o: BolaOut; let p = punto(vi, ii); if (p.viva <= 0) { o.pos = nada(); return o; } o.pos = V.viewProj * vec4f(p.rel, 1); o.rel = p.rel; o.uv = p.uv; o.base = p.base; o.luz = vec2f(p.cielo, sol_planta(p.rel, p.ajuste, p.c, p.radio)); return o; }
@fragment fn bola_fs(i: BolaOut) -> @location(0) vec4f {
  let r = dot(i.uv, i.uv); if (r > 1) { discard; } let v = normalize(-i.rel); let x = normalize(cross(vec3f(0, 0, 1), v + vec3f(0, 1e-4, 0))); let n = normalize(x * i.uv.x + cross(v, x) * i.uv.y + v * sqrt(1 - r)); return vec4f(luz_hoja(i.rel, n, i.base, i.luz.x, 0, i.luz.y, vec4f(1.15, 1.15, 1.15, 1), 1), 1);
}

// ---------------------------------------------------------------- troncos y ramas
struct Nudo { p: vec3f, r: f32, tipo: u32, empieza: bool, flex: f32, cielo: f32, v: f32 }
fn nudo(i: u32, quien: u32, esc: vec3f) -> Nudo { let W = &variantes[quien]; let w = palos[i]; var o: Nudo; let b = unpack2x16unorm(w.y & 0xffffu).x; o.p = ((*W).lo + (*W).size * vec3f(unpack2x16unorm(w.x), b)) * esc; o.r = f32((w.y >> 16u) & 4095u) * .00025 * esc.y; o.tipo = (w.y >> 28u) & 7u; o.empieza = (w.y >> 31u) == 1u; o.flex = f32(w.z & 255u) / 255; o.cielo = f32((w.z >> 8u) & 255u) / 255; o.v = f32(w.z >> 16u) / 65535 * 32; return o; }
struct PaloOut { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) color: vec3f, @location(4) luz: vec2f, @location(5) t: vec3f, @location(6) @interpolate(flat) tipo: f32 }
fn palo(vi: u32, ii: u32, con: bool) -> PaloOut {
  var o: PaloOut; let L = lista[ii]; let P = plantas[L.x & 0xfffffu]; let W = &variantes[L.x >> 20u]; let k = vi / (6u * LADOS); let cara = (vi / 6u) % LADOS; let q = vi % 6u; let ex = vec3f(P.ancho / (*W).ancho, P.ancho / (*W).ancho, P.alto / (*W).alto);
  if (k + 1u >= arrayLength(&palos) || (palos[k + 1u].y >> 31u) == 1u) { o.pos = nada(); return o; } let fin = q == 2u || q == 4u || q == 5u; let lado = q == 1u || q == 2u || q == 4u; let i = select(k, k + 1u, fin); let A = nudo(i, L.x >> 20u, ex); var a = A.p; var b = A.p; if (i > 0u && !A.empieza) { a = nudo(i - 1u, L.x >> 20u, ex).p; } if (i + 1u < arrayLength(&palos) && (palos[i + 1u].y >> 31u) == 0u) { b = nudo(i + 1u, L.x >> 20u, ex).p; }
  let c = vec2f(cos(P.rumbo), sin(P.rumbo)); let t = gira(normalize(b - a + vec3f(0, 0, 1e-5)), c); let u = normalize(cross(t, vec3f(.267, .534, .802))); let w = cross(t, u); let g = (f32(cara) + select(0.0, 1.0, lado)) * (2 * PI / f32(LADOS)); let n = u * cos(g) + w * sin(g);
  let rel = P.p - V.cam + gira(A.p, c) + brisa(P.p.xy, A.p.z, P.alto, A.flex, .37) * (*W).viento + n * A.r; o.pos = V.viewProj * vec4f(rel, 1); if (!con) { return o; }
  o.rel = rel; o.n = n; o.t = t; o.tipo = f32(A.tipo); o.uv = vec2f(g * A.r, A.v); let ajuste = unpack4x8snorm(palos[i].w); o.color = mix((*W).corteza0, (*W).corteza1, smoothstep(.22, .55, A.p.z / P.alto)); o.luz = vec2f(A.cielo, sat(ajuste.x + dot(ajuste.yzw, desgira(F.sunDir, c)))); return o;
}
@vertex fn palo_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PaloOut { return palo(vi, ii, true); }
@vertex fn palo_sombra_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f { return palo(vi, ii, false).pos; }
fn azar2(p: vec2f) -> f32 { let i = vec2i(floor(p)); let f = p - floor(p); let w = f * f * (3 - 2 * f); let k = array<f32, 4>(hash1(u32(i.x * 7919 + i.y * 104729)), hash1(u32((i.x + 1) * 7919 + i.y * 104729)), hash1(u32(i.x * 7919 + (i.y + 1) * 104729)), hash1(u32((i.x + 1) * 7919 + (i.y + 1) * 104729))); return mix(mix(k[0], k[1], w.x), mix(k[2], k[3], w.x), w.y); }
/** Placas irregulares: distancia a la grieta mas cercana y un numero por placa. */
fn placas(p: vec2f) -> vec2f {
  let i = floor(p); let f = p - i; var a = 9.0; var b = 9.0; var id = 0.0;
  for (var y = -1; y < 2; y++) { for (var x = -1; x < 2; x++) { let g = vec2f(f32(x), f32(y)); let s = u32(i32(i.x + g.x) * 7919 + i32(i.y + g.y) * 104729); let r = g + vec2f(hash1(s), hash1(s ^ 0x5bd1e995u)) - f; let d = dot(r, r); if (d < a) { b = a; a = d; id = hash1(s ^ 0x2545f491u); } else if (d < b) { b = d; } } }
  return vec2f(sqrt(b) - sqrt(a), id);
}
/** Corteza en placas alargadas. */
fn corteza(uv: vec2f, tipo: f32) -> f32 {
  if (tipo > 1.5 && tipo < 2.5) { let v = uv.y * 9.5 + azar2(uv * vec2f(14, 3)) * .55; return smoothstep(.0, .22, fract(v)) * smoothstep(1.0, .80, fract(v)) * .62 + azar2(uv * vec2f(70, 14)) * .38; }      // palmera: anillos de las hojas caidas
  if (tipo > 2.5 && tipo < 3.5) { return .62 + .28 * azar2(uv * vec2f(12, 5)) + .10 * azar2(uv * vec2f(80, 30)); }                                                                                   // lisa
  if (tipo > 3.5) { let g = uv + vec2f(azar2(uv * vec2f(5, 2.5)) * .14, 0); return smoothstep(.10, .75, azar2(g * vec2f(26, 3.2))) * .66 + azar2(g * vec2f(80, 26)) * .34; }                                 // olivo: vetas largas
  let s = uv + vec2f(azar2(uv * vec2f(16, 9)), azar2(uv * vec2f(13, 7) + 31)) * vec2f(.035, .07); let hondo = select(1 - .70 * smoothstep(2.0, 6.5, uv.y), .25, tipo > .5);
  let g = placas(s * vec2f(24, 7.5)); return (1 - .82 * hondo * (1 - smoothstep(.02, .20, g.x))) * (1 - .30 * hondo * g.y) * (.78 + .22 * azar2(s * vec2f(120, 60))); }
@fragment fn palo_fs(i: PaloOut) -> @location(0) vec4f {
  var n = normalize(i.n); let ancho = max(length(dpdx(i.uv)), length(dpdy(i.uv))); let nitida = 1 - smoothstep(.006, .030, ancho); let liso = select(.68, .86, i.tipo < 1.5); var k = liso; if (nitida > .01) { let h = corteza(i.uv, i.tipo); let hx = corteza(i.uv + vec2f(.004, 0), i.tipo) - h; let hy = corteza(i.uv + vec2f(0, .004), i.tipo) - h; k = mix(liso, h, nitida); let t = normalize(i.t); n = normalize(n - (cross(t, n) * hx + t * hy) * (1.5 * nitida)); }
  let base = srgb_to_linear(i.color) * select(mix(.46, 1.22, k), mix(.34, 1.14, k), i.tipo < 1.5); let P = i.rel + V.cam; let a = ambient_fetch(P.xy, P.z + 2.6); var o = base * ambient_eval(a, n) * (i.luz.x * mix(.55, 1.1, k)); let NoL = dot(n, F.sunDir);
  if (F.sun > 0 && NoL > 0) { let cerca = 1 - smoothstep(35.0, 70.0, length(i.rel)); o += base * F.sunColor * (F.sun * NoL / PI * sun_visible(i.rel, normalize(i.n), i.pos.xy) * mix(i.luz.y, 1, cerca)); } return vec4f(o, 1);
}

// ---------------------------------------------------------------- de lejos: ocho vistas pintadas al cargar
struct HornoOut { @builtin(position) pos: vec4f, @location(0) color: vec3f, @location(1) n: vec3f, @location(2) luz: vec2f, @location(3) ajuste: vec4f, @location(4) uv: vec2f }
struct Horno { @location(0) color: vec4f, @location(1) normal: vec4f, @location(2) sol: vec4f }
fn oct(n: vec3f) -> vec2f { let q = n.xy / (abs(n.x) + abs(n.y) + abs(n.z)); return select(q, (1 - abs(q.yx)) * select(vec2f(-1), vec2f(1), q >= vec2f(0)), n.z < 0); }
@vertex fn horno_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> HornoOut { var o: HornoOut; let p = punto(vi, ii); if (p.viva <= 0) { o.pos = nada(); return o; } o.pos = V.viewProj * vec4f(p.rel, 1); o.color = p.base; let mira = -V.forward; o.n = desgira(select(-p.n, p.n, dot(p.n, mira) >= 0), p.c); o.luz = vec2f(p.cielo, p.tras); o.ajuste = p.ajuste; o.uv = p.uv; return o; }
@vertex fn horno_palo_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> HornoOut { let p = palo(vi, ii, true); var o: HornoOut; o.pos = p.pos; let P = plantas[lista[ii].x & 0xfffffu]; o.color = srgb_to_linear(p.color) * .95; o.n = desgira(p.n, vec2f(cos(P.rumbo), sin(P.rumbo))); o.luz = vec2f(p.luz.x, 0); o.ajuste = unpack4x8snorm(palos[vi / (6u * LADOS)].w); return o; }
@fragment fn horno_fs(i: HornoOut) -> Horno { if (FORMA == 3u && dot(i.uv, i.uv) > 1) { discard; } var o: Horno; o.color = vec4f(i.color, 1); o.normal = vec4f(oct(normalize(i.n)) * .5 + .5, i.luz); o.sol = i.ajuste * .5 + .5; return o; }

struct DibOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) vista: vec2f, @location(2) @interpolate(flat) marco: vec3f, @location(3) rel: vec3f, @location(4) fuera: f32, @location(5) @interpolate(flat) c: vec2f, @location(6) @interpolate(flat) tinte: vec3f, @location(7) @interpolate(flat) copa: vec4f, @location(8) @interpolate(flat) lustre: f32 }
@vertex fn dibujo_vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> DibOut {
  var o: DibOut; let L = lista[ii]; let P = plantas[L.x & 0xfffffu]; let W = &variantes[L.x >> 20u]; let u = vec2f(select(0.0, 1.0, vi == 1u || vi == 2u || vi == 4u), select(0.0, 1.0, vi == 2u || vi == 4u || vi == 5u)); let pie = P.p - V.cam; let c = vec2f(cos(P.rumbo), sin(P.rumbo)); let ancho = P.ancho / (*W).ancho; let alto = P.alto / (*W).alto;
  let hacia = normalize(-pie.xy + vec2f(1e-4, 0)); let z = ((*W).caja.z + (*W).caja.y * u.y) * alto; let rel = pie + vec3f(vec2f(-hacia.y, hacia.x) * ((*W).caja.x * ancho * (u.x * 2 - 1)) + hacia * ((*W).caja.x * ancho * .22), z); let q = desgira(vec3f(hacia, 0), c); let k = fract((atan2(q.y, q.x) - .5 * PI) / (2 * PI) + 2) * 8;
  o.pos = V.viewProj * vec4f(rel, 1); o.uv = vec2f(u.x, 1 - u.y); o.vista = vec2f(floor(k), fract(k)); o.marco = (*W).marco.xyz; o.rel = rel; o.fuera = sun_visible_vertex(pie + vec3f(0, 0, max(z, .5)) + F.sunDir * ((*W).radio * ancho)); o.c = c; o.tinte = mix((*W).tinte0, (*W).tinte1, sat(P.tono)) * ((.92 + .16 * fract(P.p.x * 1.7 + P.p.y * 2.3)) * (*W).marco.w); o.copa = (*W).copa; o.lustre = (*W).caja.w; return o;
}
@fragment fn dibujo_fs(i: DibOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(dibColor)); let nz = noise4(i.pos.xy, F.frame); let k = (u32(i.vista.x) + select(0u, 1u, nz.y < i.vista.y)) & 7u; let borde = 1.0 / i.marco.z; let uv = (i.marco.xy + (vec2f(f32(k), 0) + clamp(i.uv, vec2f(borde), vec2f(1 - borde))) * i.marco.z) / size; let dx = dpdx(i.uv) * i.marco.z / size; let dy = dpdy(i.uv) * i.marco.z / size;
  let q = textureSampleGrad(dibColor, linearClamp, uv, dx, dy); if (q.a < select(.45, clamp(nz.x, .08, .92), V.kind == 0)) { discard; } let m = textureSampleGrad(dibNormal, linearClamp, uv, dx, dy) / q.a; let s = textureSampleGrad(dibSol, linearClamp, uv, dx, dy) / q.a * 2 - 1;
  let n = gira(oct_decode(m.xy * 2 - 1), i.c); return vec4f(luz_hoja(i.rel, n, q.rgb / q.a * i.tinte * .91, m.z, m.w, i.fuera * sat(s.x + dot(s.yzw, desgira(F.sunDir, i.c))), i.copa, i.lustre), 1);
}
