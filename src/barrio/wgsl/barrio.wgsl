// El barrio de dia (barrio.ts; mallas de tu-barrio/mundo/haz_teselas.py): suelo con la foto aerea, asfalto y acera, y casas con sus huecos de verdad. La luz la ponen `shade` y las funciones de sol y cielo comunes.
@group(2) @binding(0) var fina: sampler;                                   // se repite, 16 x
@group(2) @binding(1) var fija: sampler;                                   // no se repite, 16 x
@group(2) @binding(2) var piedraC: texture_2d<f32>;                        // piedras y betun, 1.5 m: color
@group(2) @binding(3) var piedraN: texture_2d<f32>;                        //   pendiente u, v, numero de la piedra, altura
@group(2) @binding(4) var grietas: texture_2d<f32>;                        // 5.6 x 22.4 m
@group(2) @binding(5) var ruido: texture_2d_array<f32>;                    // 0: cuatro ruidos de calle (7.3 m), 3: manchas grandes (75 m)
@group(2) @binding(6) var tierraC: texture_2d_array<f32>;                  // 2 cesped, 4 grava
@group(2) @binding(7) var tierraN: texture_2d_array<f32>;
@group(2) @binding(8) var<uniform> BA: vec4f;                              // x: vista de diagnostico; y, z, w: esquina suroeste y 1 / metros de rayasFina
@group(2) @binding(9) var muroC: texture_2d_array<f32>;                    // tapias, tejados, aceras y tierra (mundo/haz_materiales.py): color; .5 = el del vertice
@group(2) @binding(10) var muroN: texture_2d_array<f32>;                   //   pendiente u, v, altura, cuanto lo tine el color del vertice
@group(2) @binding(11) var letras: texture_2d_array<f32>;                  // chapas con el nombre de cada calle (mundo/haz_letreros.py)
@group(2) @binding(12) var rayasFina: texture_2d<f32>;                      // las rayas blancas de 160 m alrededor de la camara, a 8 cm por punto (marcas.ts)
@group(2) @binding(13) var campoM: texture_2d<f32>;                        // un punto por metro (haz_cielo.py): rojo = hierba, verde = metros al bordillo * 5.28 - 4, azul = tierra suelta alrededor
@group(2) @binding(14) var calzadaM: texture_2d<f32>;                      // color del firme en cada franja de la calle, de la foto aerea y sin coches ni sombras
@group(3) @binding(0) var foto: texture_2d<f32>;                           // foto aerea de la tesela, norte arriba
@group(3) @binding(1) var<uniform> TE: vec4f;                              // esquina suroeste, 1 / lado, 1 = hay foto
@group(3) @binding(2) var rayas: texture_2d<f32>;                          // las rayas blancas de la tesela desde arriba, para verlas de lejos (marcas.ts)

const ENLUCIDO = 0u; const LISO = 1u; const CRISTAL = 2u; const TEJA = 3u; const AZOTEA = 4u; const PERSIANA = 5u; const MADERA = 6u; const HIERRO = 7u; const HORMIGON = 8u; const LADRILLO = 9u; const PIEDRA = 10u; const HOJA = 11u; const TELA = 12u; const MAMPUESTO = 13u; const LAJA = 14u; const BLOQUE = 15u; const LETRERO = 16u; const APLACADO = 17u; const VISTO = 18u;      // VISTO: los acabados medidos en las fotos (mundo/vistos.py), con su propio color; ex.z = cual
const TABLAS = 19u; const PAJA = 29u; const REJA = 20u; const CELOSIA = 21u; const BALAUSTRE = 22u; const MALLA = 23u; const CANIZO = 24u; const LAMAS = 25u; const CHAPA = 26u; const CHAPA_REJA = 27u; const ADORNO = 28u;
struct BaIn { @location(0) pos: vec3f, @location(1) nrm: vec2f, @location(2) uv: vec2f, @location(3) col: vec4f, @location(4) ex: vec4u }
struct BaOut { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec4f, @location(4) @interpolate(flat) ex: vec4u }
@vertex fn barrio_vs(v: BaIn) -> BaOut { var o: BaOut; o.rel = v.pos - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); o.n = oct_decode(v.nrm); o.uv = v.uv; o.col = v.col; o.ex = v.ex; return o; }

/** Coordenada de una textura que se repite cada T metros del mundo, sin perder decimales lejos del origen. */
fn donde(rel: vec2f, T: f32) -> vec2f { return rel / T + fract(V.cam.xy / T); }
/** Parte de un pixel de ancho w que cae en la raya [0, a) de cada unidad. */
fn raya(x: f32, a: f32, w: f32) -> f32 { let f = max(w, 1e-4); let p = x + .5 * f; let q = x - .5 * f; return mix(sat((floor(p) * a + min(fract(p), a) - floor(q) * a - min(fract(q), a)) / f), a, smoothstep(.30, .75, w)); }
fn inclina(n: vec3f, g: vec2f) -> vec3f { return normalize(n - vec3f(g, 0) + n * dot(n, vec3f(g, 0))); }

/** Luz de alrededor de una pared: la del sitio que tiene delante, un metro hacia fuera. */
fn delante(P: vec3f, n: vec3f) -> AmbientCube { return ambient_fetch(P.xy + n.xy * 1.1, P.z); }

// ---------------------------------------------------------------- texturas de obra
struct Obra { a: vec3f, n: vec3f, h: f32 }
/** Una capa de haz_materiales.py que se repite cada m metros, con su relieve. uv en metros, v hacia arriba. */
fn obra(capa: u32, m: f32, uv: vec2f, dx: vec2f, dy: vec2f, px: vec3f, py: vec3f, col: vec3f, n: vec3f, fuerza: f32) -> Obra {
  let f = vec2f(1, -1) / m; let c = textureSampleGrad(muroC, fina, uv * f, capa, dx * f, dy * f).rgb; let q = textureSampleGrad(muroN, fina, uv * f, capa, dx * f, dy * f); let g = (q.xy * 3 - 1.5) * fuerza;
  let a = cross(py, n); let b = cross(n, px); let t = a * dx.x + b * dy.x; let w = a * dx.y + b * dy.y; let e = inverseSqrt(max(max(dot(t, t), dot(w, w)), 1e-20)); var o: Obra; o.a = c * mix(vec3f(1), col * 2, q.a); o.n = normalize(n - (t * g.x + w * g.y) * e); o.h = q.z; return o;
}
fn azar2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }

/** Lo que se ve a traves: cuanto tapa este punto (0..1), hacia donde se curva (u, v) y su tono. H = alto del pano, w = metros por pixel. */
struct Calado { tapa: f32, curva: vec2f, tono: f32 }
fn borde(d: f32, w: f32) -> f32 { return sat(.5 - d / max(w, .0004)); }
/** Parte exacta de un pixel de ancho w que tapa una barra de medio grueso r cuyo centro queda a x. */
fn barra(x: f32, r: f32, w: f32) -> f32 { let a = abs(x); let f = max(w, .0004); return sat((min(a + .5 * f, r) - max(a - .5 * f, -r)) / f); }
/** est: 0 barrotes sin punta, 1 punta de lanza, 2 aros arriba, 3 pletinas a lo largo, 4 punta y doble travesano, 5 barrotes ondulados, 6 rombos, 7 solo las puntas (lo que asoma de una cancela). */
fn barrotes(uv: vec2f, H: f32, est: u32, w: f32) -> Calado {
  let p = select(.125, .11, est == 1u || est >= 4u); var o: Calado; o.tono = 1; let junta = smoothstep(.7, 1.1, w / p);
  if (est == 3u) { let y = (fract(uv.y / .105) - .5) * .105; o.tapa = mix(barra(y, .010, w), .19, smoothstep(.7, 1.1, w / .105)); o.curva = vec2f(0, clamp(y / .010, -1, 1)); return o; }
  let punta = est == 1u || est >= 4u; let alto = select(H - .03, H, punta); let r1 = select(barra(uv.y - .06, .0105, w), 0.0, est == 7u); let ya = H - select(.10, .13, punta); var r = max(r1, barra(uv.y - ya, .0105, w));
  if (est == 6u) {                                                           // celosia de pletina en rombo, con barrote cada tres
    let q = vec2f(uv.x, (uv.y - .06) * .62) / .11; let a = abs(fract(q.x + q.y) - .5) * .11 * .85; let b = abs(fract(q.x - q.y) - .5) * .11 * .85; let dentro = borde(max(.06 - uv.y, uv.y - ya), w); let z = max(barra(a, .0055, w), barra(b, .0055, w)) * dentro; o.tapa = 1 - (1 - mix(z, .19 * dentro, junta)) * (1 - r); return o; }
  let onda = select(0.0, .020 * sin(uv.y * 14.0), est == 5u); let x = (fract((uv.x + onda) / p) - .5) * p; var v = barra(x, .0072, w) * borde(uv.y - alto + .04 * f32(punta), w);
  if (punta) { let y = uv.y - (H - .055); v = max(v, borde(max(abs(x) - .017 * (1 - abs(y / .055)), abs(y) - .055), w)); }                  // la punta sale doce centimetros por encima del travesano
  if (est == 4u) { r = max(r, max(barra(uv.y - (ya - .11), .0085, w), barra(uv.y - .17, .0085, w))); }
  if (est == 2u) { r = max(r, barra(uv.y - (H - .235), .0105, w)); v = max(v, barra(length(vec2f(x, uv.y - (H - .167))) - .052, .0055, w)); }
  v = mix(v, .131 * borde(uv.y - alto + .05 * f32(punta), w), junta); o.tapa = 1 - (1 - v) * (1 - r); o.curva = vec2f(select(clamp(x / .0072, -1, 1), 0, r > v), 0) * (1 - junta); return o;
}
fn calado(mat: u32, uv: vec2f, est: u32, H: f32, w: f32, sem: f32) -> Calado {
  var o: Calado; o.tapa = 1; o.curva = vec2f(0); o.tono = 1;
  switch mat {
    case 20u: { return barrotes(uv, H, est, w); }
    case 30u: { o.tapa = f32(est) * .01; return o; }                             // cristal claro: est = tanto por ciento que tapa
    case 21u: {                                                              // bloque calado de 25: marco y cuatro arcos que dejan una estrella; est 1: aspas menudas entre montantes
      if (est == 1u) { let q = (fract(uv / .0833) - .5) * .0833; let m = .125 - abs(fract(uv.x / .25) - .5) * .25; let d = min(min(m - .012, abs(fract(uv.y / .25 + .5) - .5) * .25 - .008), abs(abs(q.x) - abs(q.y)) * .707 - .0075); o.tapa = mix(borde(d, w), .58, smoothstep(.05, .10, w)); return o; }
      let q = abs((fract(uv / .25) - .5) * .25); let b = .125 - max(q.x, q.y); let l = length(vec2f(.125) - q); let d = min(b - .015, abs(l - .103) - .0115); o.tapa = mix(borde(d, w), .50, smoothstep(.12, .24, w)); o.tono = .88 + .12 * sat(b * 60); return o; }
    case 22u: { let p = .17; let x = (fract(uv.x / p) - .5) * p; let t = uv.y / H; let e = (t - .34) / .17; let g = (t - .80) / .05; let r = select(.020 + .036 * exp(-e * e) + .012 * exp(-g * g), .052, t < .09 || t > .92); o.tapa = mix(borde(abs(x) - r, w), .45, smoothstep(.10, .20, w)); o.curva = vec2f(clamp(x / r, -1, 1) * .95, 0); return o; }
    case 23u: { if (est == 1u) { let pl = sin(uv.x * 9 + 3 * sin(uv.x * 2.3 + sem * 9) + uv.y * .8); o.tapa = .88 + .05 * pl; o.tono = .84 + .16 * pl; return o; } let a = fract(vec2f(uv.x + uv.y, uv.x - uv.y) / .0707) - .5; o.tapa = mix(max(barra(a.x * .05, .0014, w), barra(a.y * .05, .0014, w)), .11, smoothstep(.030, .055, w)); return o; }
    case 24u: { let p = .013; let k = floor(uv.x / p); let x = fract(uv.x / p) * 2 - 1; let c = 1 - smoothstep(.3, .8, w / p); o.tapa = mix(.96, select(1.0, .15, azar2(vec2f(k, 3)) < .06), c); o.tono = mix(.9, .62 + .6 * azar2(vec2f(k, floor(uv.y / .7 + azar2(vec2f(k, 1))))), c) * (1 - .3 * borde(abs(fract(uv.y / .42) - .5) * .42 - .004, w)); o.curva = vec2f(x * .9 * c, 0); return o; }
    case 25u: { let p = .115; let y = fract(uv.y / p); let h = raya(uv.y / p, .11, w / p); o.tono = 1 - .8 * h; o.curva = vec2f(0, (y - .55) * .5 * (1 - smoothstep(.2, .6, w / p))); return o; }
    case 28u: {                                                              // adorno de hierro forjado: cuatro volutas en rombo. uv desde su centro
      var d = 9.0; let q = uv; for (var k = 0; k < 4; k++) { let v = array<vec2f, 4>(vec2f(.072, 0), vec2f(0, .088), vec2f(-.072, 0), vec2f(0, -.088))[k]; let e = q - v; let l = length(e); let a = atan2(e.y, e.x); let hacia = atan2(v.y, v.x); let g = abs(fract((a - hacia) / 6.2832 + .5) - .5) * 2; d = min(d, abs(l - (.050 - .016 * (1 - g))) - .0060); d = min(d, l - .0125); }
      d = min(d, abs(abs(q.x) * .95 + abs(q.y) * .80 - .036) - .0055); o.tapa = mix(borde(d, w), .0, smoothstep(.05, .10, w)); return o; }
    default: { if (mat == 27u && uv.y > .92) { return barrotes(vec2f(uv.x, uv.y - .92), H - .92, select(est, 0, est == 3u), w); } let p = .10; let x = fract(uv.x / p); o.tono = 1 - .35 * raya(uv.x / p, .07, w / p); o.curva = vec2f(select(0.0, (x - .5) * .5, est == 2u) * (1 - smoothstep(.2, .6, w / p)), 0); return o; }
  }
}

// ---------------------------------------------------------------- suelo
struct Campo { a: vec3f, g: vec2f }
/** Lo que no es calle. La foto aerea manda en el color de lejos, pero trae pintadas las copas y las sombras de aquel dia: eso se cambia por tierra (aqui las plantas y las sombras son de verdad). De cerca, tierra con chinas; donde hay pinos encima
 *  (verde del mapa del suelo), pinocha: el borde se deshace aguja a aguja. */
/** Un color medido en una foto al sol, como lo que devuelve ese suelo (con el revelado del dia, looks.ts `foto`). */
fn de_foto_al_sol(c: vec3f) -> vec3f { let l = srgb_to_linear(c); let y = max(lum(l), .02); return l * (.256 * pow(y, -.449) + 1.553 * pow(max(y - .259, 0), 2.0)); }
/** Lo mismo para una pared al sol de mediodia. */
fn de_foto_en_pared(c: vec3f) -> vec3f { let l = srgb_to_linear(c); let y = max(lum(l), .02); return l * (.375 * pow(y, -.449) + 2.278 * pow(max(y - .259, 0), 2.0)); }
/** El color de una ficha es el que se ve en una foto: sin esto, los medios tonos salen una vez y media mas claros. Los blancos y los negros no cambian. */
fn visto_en_foto(c: vec3f, geo: vec3f) -> vec3f { return min(select(de_foto_en_pared(c), de_foto_al_sol(c), geo.z > .7), srgb_to_linear(c)); }
/** Un tejado al sol se ve la mitad de claro que la cal: en las fotos de aqui, 0,30 a 0,35 contra 0,70 a 0,90. */
fn teja(c: vec3f) -> vec3f { return de_foto_al_sol(c) * 1.2; }
fn campo(rel: vec2f, W: vec2f, dx: vec2f, dy: vec2f, foto1: vec3f, borrosa: vec3f, n1: vec3f, n2: vec3f, big: vec3f, lejos: f32, hierba: f32) -> Campo {
  let cerca = 1 - smoothstep(25.0, 90.0, lejos); let v = vec2f(1, -1); let q3 = donde(rel, 3.0) * v; let e3 = v / 3; let sc = textureSampleGrad(muroC, fina, q3, 9, dx * e3, dy * e3).rgb; let sn = textureSampleGrad(muroN, fina, q3, 9, dx * e3, dy * e3);
  const SOLAR = vec3f(.457, .342, .208); let grano = mix(vec3f(1), clamp(sc / SOLAR, vec3f(.55), vec3f(1.4)), cerca);
  var f = clamp(foto1 * vec3f(.82, .78, .70), vec3f(.012), vec3f(.45)); let l = lum(f); let frio = f.b / max(f.r, .01); let verde = f.g - max(f.r, f.b * 1.02); let tierra = vec3f(.255, .200, .135) * (.82 + .36 * big.x) * (.90 + .2 * n1.y);
  let sombra = smoothstep(.75, 1.17, frio) * (1 - smoothstep(.06, .125, l)); f = mix(f, min(f * vec3f(6.0, 4.9, 3.5), vec3f(.36, .32, .26)), sombra);                    // sombra de aquel dia: se le devuelve el sol
  let copa = max(smoothstep(-.0014, .008, verde) * (1 - smoothstep(.065, .115, l)), (1 - smoothstep(.02, .05, l)) * (1 - sombra)); f = mix(f, tierra, copa * .94);
  let propio = max(smoothstep(.010, .034, verde) * smoothstep(.055, .095, l), smoothstep(1.8, 2.6, frio) * smoothstep(.085, .135, l)); f = mix(f, lum(f) * vec3f(1.25, .96, .62), .80 * (1 - propio));      // cesped y piscinas conservan su color; lo demas tira a tierra
  let uw = vec2f((W.x - TE.x) * TE.z, 1 - (W.y - TE.y) * TE.z); let ancha = max(lum(min(textureSampleLevel(foto, fija, uw, 6.5).rgb * vec3f(.82, .78, .70), vec3f(.45))), .92 * lum(min(textureSampleLevel(foto, fija, uw, 8.0).rgb * vec3f(.82, .78, .70), vec3f(.45)))); f *= mix(1.0, clamp(ancha * .94 / max(lum(f), .004), 1.0, 2.6), .80 * (1 - propio));      // las orillas de las sombras de aquel dia: nada mas oscuro que lo normal en ocho metros
  var a = f * grano; var g = (sn.xy * 3 - 1.5) * cerca * .9;
  let mata = smoothstep(.10, .55, hierba) * .42; if (mata > 0) { let color = mix(vec3f(.110, .118, .048), vec3f(.245, .190, .115), seco(W)); a = mix(a, color * mix(.55, 1.0, smoothstep(30.0, 95.0, lejos)) * (.80 + .4 * n2.x) * (.85 + .3 * big.x), mata * .88); }      // entre la hierba, hondo; donde ya no se pinta, el color que hace de lejos
  var k = 0.0; var hoja = vec3f(1); let hay = mapa_suelo(W).y; if (hay > .01) {
    let q2 = donde(rel, 2.0) * v; let e2 = v / 2; let pc = textureSampleGrad(muroC, fina, q2, 8, dx * e2, dy * e2).rgb; let pn = textureSampleGrad(muroN, fina, q2, 8, dx * e2, dy * e2);
    k = smoothstep(.42, .62, hay * 1.15 + (n1.x - .5) * .55 + (n2.x - .5) * .25 + (pn.z - .45) * .5 * cerca); hoja = mix(vec3f(1), clamp(pc / vec3f(.208, .127, .067), vec3f(.45), vec3f(1.9)), cerca); a = mix(a, pc * vec3f(.82, .96, 1.24) * (1.0 + .35 * (big.x - .5)) * (.90 + .20 * n1.y), k); g = mix(g, (pn.xy * 3 - 1.5) * cerca * .8, k); }
  // donde alguien ha mirado el suelo en la calle manda ese color, con el mismo grano encima (tu-barrio/datos/calles, `suelos`)
  let visto = textureSampleLevel(calzadaM, linearRepeat, W * A.abierto.xy, 0.0); let es = sat((1 - visto.a) * 2.0); if (es > 0) { let c = de_foto_al_sol(visto.rgb) * mix(grano, hoja, k) * (.86 + .28 * big.x) * (.92 + .16 * n1.y); a = mix(a, c * mix(1.0, .80, mata), smoothstep(.2, .8, es)); }
  var o: Campo; o.a = a; o.g = g; return o;
}
@fragment fn suelo_fs(i: BaOut) -> @location(0) vec4f {
  let rel = i.rel; let W = rel.xy + V.cam.xy; let dx = dpdx(rel.xy); let dy = dpdy(rel.xy); let ux = dpdx(i.uv); let uy = dpdy(i.uv); let geo = normalize(i.n); var s = surface_default(); s.geo = geo; s.normal = geo; let lejos = length(rel);
  let uf = vec2f((W.x - TE.x) * TE.z, 1 - (W.y - TE.y) * TE.z); let k = TE.z * vec2f(1, -1); let f = textureSampleGrad(foto, fija, uf, dx * k, dy * k).rgb; let fb = textureSampleLevel(foto, fija, uf, 5.0).rgb;
  let n1 = textureSampleGrad(ruido, fina, donde(rel.xy, 7.3), 0, dx / 7.3, dy / 7.3); let n2 = textureSampleGrad(ruido, fina, donde(rel.xy, 1.13) + .31, 0, dx / 1.13, dy / 1.13); let big = textureSampleGrad(ruido, fina, donde(rel.xy, 61.0), 3, dx / 61, dy / 61);
  let mat = i.ex.x; let cerca = 1 - smoothstep(12.0, 60.0, lejos);
  let huella = max(length(dx), length(dy)); let lamina = smoothstep(.22, .60, huella); let k8 = BA.w * vec2f(1, -1); let u8 = vec2f((W.x - BA.y) * BA.w, 1 - (W.y - BA.z) * BA.w); let dentro = smoothstep(.0, .05, min(min(u8.x, u8.y), min(1 - u8.x, 1 - u8.y)));
  let pintado = lamina * mix(textureSampleGrad(rayas, fija, uf, dx * k, dy * k).r, textureSampleGrad(rayasFina, fija, u8, dx * k8, dy * k8).r, dentro);       // de lejos las rayas salen de la lamina: con un pixel mas ancho que ellas, a triangulos temblarian
  var cm: vec4f; { let W = clamp(W, vec2f(-499.4, -1249.4), vec2f(1499.4, 499.4)); cm = textureSampleLevel(campoM, linearRepeat, W * A.abierto.xy, 0.0); } let orilla = cm.g * 5.28 - 4.0;                                                      // metros al bordillo: negativo en la calzada
  var firmeM: vec4f; { let W = clamp(W, vec2f(-499.4, -1249.4), vec2f(1499.4, 499.4)); firmeM = textureSampleLevel(calzadaM, linearRepeat, W * A.abierto.xy, 0.0); } let r0 = srgb_to_linear(firmeM.rgb) / .27; let firme = .108 * select(pow(r0, vec3f(2.5)), pow(r0, vec3f(1.8)), r0 < vec3f(1)) * (.88 + .24 * big.x); let betun = mix(firme, vec3f(lum(firme)) * vec3f(1.03, 1.0, .94), .45) * vec3f(.975, 1.0, .99);       // la foto aerea aplana: estirada asi, el carril y la orilla dan los tonos medidos desde un coche
  if (mat == 4u) {                                                          // pintura: blanca gastada, el asfalto asoma
    let h = textureSampleGrad(piedraN, fina, donde(rel.xy, .75), dx / .75, dy / .75); let usada = f32(i.ex.y) * .01; let gasto = smoothstep(.52 - .22 * usada, .80 - .16 * usada, n2.x * .55 + n1.y * .45 + (h.w - .5) * .35 * cerca); s.albedo = mix(srgb_to_linear(i.col.rgb) * (.80 + .22 * n2.y), betun, gasto * .8); let blanca = max(i.col.r, max(i.col.g, i.col.b)) - min(i.col.r, min(i.col.g, i.col.b)) < .25; if (blanca) { s.albedo = mix(s.albedo, mix(betun, vec3f(.62, .61, .58), pintado / max(lamina, .001)), lamina); } s.rough = .62; s.f0 = .04; s.normal = inclina(geo, (h.xy * 3.2 - 1.6) * .16 * cerca);
  } else if (mat == 0u || mat == 3u) {                                             // calzada: betun gastado por el sol
    let c = textureSampleGrad(piedraC, fina, donde(rel.xy, .75), dx / .75, dy / .75).rgb; let m = textureSampleLevel(piedraC, fina, vec2f(.5), 11.0).rgb; let h = textureSampleGrad(piedraN, fina, donde(rel.xy, .75), dx / .75, dy / .75);
    var a = mix(vec3f(1), c / max(m, vec3f(.01)), mix(.5, .85, cerca)) * betun; if (mat == 3u) { a = mix(f, fb, .3) * (.8 + .4 * n2.x) * mix(1.0, clamp(lum(fb) / .22, .6, 1.7), .35 * TE.w) * (.86 + .28 * big.x); }
    a *= .93 + .14 * n1.y;
    if (mat == 0u) {                                                          // la orilla: polvo que se queda donde no pisa nadie, y la tira de mortero del bordillo, rota a trozos
      let polvo = smoothstep(-.80, -.05, orilla + (n1.x - .5) * .6 + (n2.y - .5) * .2) * (.30 + .4 * cm.b); a = mix(a, vec3f(.262, .240, .202) * (.88 + .24 * n2.x), polvo * .55);
      let tira = smoothstep(-.13, -.08, orilla) * smoothstep(.02, -.02, orilla) * smoothstep(.34, .56, n1.x * .6 + n2.y * .4) * (1 - smoothstep(.1, .3, huella)) * sat(firmeM.a * 2 - 1); a = mix(a, vec3f(.235, .225, .200) * (.88 + .24 * n2.x), tira * .55);
    }
    if (mat == 0u) { let g = vec2f(5.6, 22.4); let ck = textureSampleGrad(grietas, fina, rel.xy / g + fract(V.cam.xy / g), dx / g, dy / g); let g2 = vec2f(7.9, 27.0); let c2 = textureSampleGrad(grietas, fina, rel.yx / g2 + fract(V.cam.yx / g2), dx.yx / g2, dy.yx / g2); let vieja = mix(.30, 1.0, smoothstep(.30, .62, big.y * .6 + n1.z * .4)); let px = max(huella * 1000, .5); let hw = vec2f(ck.y, c2.y * 1.2) * 8.7 * vieja; let gr = clamp((hw - vec2f(ck.x, c2.x * 1.3) * 80) / max(px, 1.0) + .5, vec2f(0), vec2f(1)) * clamp(hw / px, vec2f(0), vec2f(1)); a *= 1 - .62 * max(gr.x, gr.y); }      // la red de grietas, dos veces y cruzada: a lo largo y de lado a lado
    s.albedo = mix(a, vec3f(.62, .61, .58), pintado); s.rough = .82; s.f0 = .035; s.normal = inclina(geo, (h.xy * 3.2 - 1.6) * .30 * cerca);
  } else if (mat == 1u) {
    if (i.ex.y == 1u) {                                                     // bordillo: piezas de un metro con su junta
      s.albedo = srgb_to_linear(i.col.rgb) * (.82 + .3 * n2.x) * (.9 + .2 * n1.x) * mix(.93 + .14 * azar2(vec2f(floor(i.uv.x), 3)), 1.0, smoothstep(.15, .5, huella)) * (1 - .55 * raya(i.uv.x, .013, huella)); s.rough = .8; }
    else if (i.ex.y == 4u || i.ex.y == 5u) {                                   // mediana pintada: la parte de arriba, de un color; el bordillo, bloques de un metro de color y blancos. Gastada: asoma el hormigon
      let gasto = .75 * smoothstep(.56, .74, n2.x * .55 + n1.y * .5); var c = visto_en_foto(i.col.rgb, geo); var junta = 0.0; if (i.ex.y == 5u) { let b = f32(i.ex.z) * .05; c = mix(c, vec3f(.60, .59, .55), raya(i.uv.x / (2 * b), .5, huella / (2 * b))); junta = raya(i.uv.x / b, .013 / b, huella / b); }
      s.albedo = mix(c, vec3f(.34, .31, .265), gasto) * (.86 + .24 * n2.y) * (1 - .5 * junta); s.rough = .68; }
    else if (i.ex.y == 8u) {                                                  // grava menuda
      let h = textureSampleGrad(piedraN, fina, donde(rel.xy, .38), dx / .38, dy / .38); let c = textureSampleGrad(piedraC, fina, donde(rel.xy, .38), dx / .38, dy / .38).rgb; let m = textureSampleLevel(piedraC, fina, vec2f(.5), 11.0).rgb;
      s.albedo = de_foto_al_sol(i.col.rgb) * mix(vec3f(1), c / max(m, vec3f(.01)), .9) * (.84 + .3 * n2.x); s.rough = .92; s.normal = inclina(geo, (h.xy * 3.2 - 1.6) * .8 * cerca); }
    else if (i.ex.y == 7u) {                                                  // el paseo del mar: hormigon con su junta cada tres metros, o baldosa de 40 (ex.z = 0)
      let l = select(3.0, .40, i.ex.z == 0u); let j = max(raya(i.uv.x / l, .012 / l, huella / l), raya(i.uv.y / l, .012 / l, huella / l)); s.albedo = de_foto_al_sol(i.col.rgb) * (.90 + .16 * n1.x) * (.93 + .14 * n2.y) * (.95 + .10 * big.x) * mix(.95 + .10 * azar2(floor(i.uv / l)), 1.0, smoothstep(.15, .5, huella / l)) * (1 - .40 * j); s.rough = .84; }
    else if (i.ex.y == 6u) {                                                  // adoquin de 20 x 10, a rompejuntas, rojizo y ocre mezclados
      let q = i.uv / vec2f(.20, .10); let f = floor(q.y); let c = vec2f(floor(q.x + .5 * f), f); let u = azar2(c); let lejos_ = smoothstep(.02, .07, huella); let j = max(raya(q.x + .5 * f, .05, huella / .20), raya(q.y, .09, huella / .10));
      s.albedo = visto_en_foto(i.col.rgb, geo) * mix(mix(mix(vec3f(.72, .66, .62), vec3f(1.12, 1.22, 1.05), u), vec3f(1.0, 1.42, 1.38), step(.70, azar2(c + 9))), vec3f(.98, 1.08, 1.02), lejos_) * (.88 + .2 * n2.x) * (1 - .45 * j); s.rough = .8; }
    else if (i.ex.y == 3u) {                                                 // separador de hormigon: 1.4 m pintados de blanco y 1.1 sin pintar, gastado
      let blanco = raya(i.uv.x / 2.5, .56, huella / 2.5) * (1 - smoothstep(.50, .74, n2.x * .55 + n1.y * .5)); s.albedo = mix(srgb_to_linear(i.col.rgb) * (.80 + .3 * n2.x) * (.88 + .24 * n1.x), vec3f(.66, .645, .60), blanco * .85); s.rough = .78; }
    else {                                                                   // acera: baldosa gris de tacos de 20 cm, o roja lisa de 40 (semilla 2)
      let roja = i.ex.y == 2u; let g = vec2f(1, -1) / select(.8, 1.6, roja); let q = i.uv * g; let capa = select(6u, 7u, roja); let c = textureSampleGrad(muroC, fina, q, capa, ux * g, uy * g).rgb; let h = textureSampleGrad(muroN, fina, q, capa, ux * g, uy * g);      // a escuadra con la calle: las uv vienen giradas
      let losa = select(vec2f(.20), vec2f(.60, .40), roja); let e = i.uv / losa; let w = select(.0035, .005, roja); let junta = max(raya(e.x, w / losa.x, huella / losa.x), raya(e.y, w / losa.y, huella / losa.y));
      var a = mix(vec3f(.5), c, select(.38, .30, roja)) * 2 * select(mix(vec3f(.258, .254, .238), vec3f(.296, .264, .230), smoothstep(.36, .60, big.y)), vec3f(.365, .266, .212), roja) * (1 - select(.34, .30, roja) * junta) * (.97 + .06 * mix(azar2(floor(e)), .5, smoothstep(.12, .35, huella))); a *= .975 + .04 * n1.x; a *= .985 + .03 * n2.y; a *= .97 + .06 * big.x; a *= mix(1.0, clamp(lum(fb) / .28, .75, 1.3), .10 * TE.w);      // pareja: en la calle no hay nubes de manchas, se ven las filas de tacos
      s.albedo = a; s.rough = .80; s.normal = inclina(geo, (h.xy * 3 - 1.5) * .32 * cerca);
    }
  } else if (mat == 6u) {                                                     // arena: fina, con pisadas; junto al agua, mojada y lisa
    let seca = smoothstep(.30, .72, i.col.a + (n1.x - .5) * .25); let q = donde(rel.xy, 2.3) * vec2f(1, -1); let e = vec2f(1, -1) / 2.3; let h = textureSampleGrad(muroN, fina, q, 9, dx * e, dy * e); let p = textureSampleGrad(ruido, fina, donde(rel.xy, .62), 0, dx / .62, dy / .62);
    s.albedo = de_foto_al_sol(i.col.rgb) * mix(vec3f(.72, .70, .66), vec3f(1.66, 1.58, 1.44), seca) * (.88 + .24 * n2.x) * (.92 + .16 * big.x) * (.94 + .12 * p.x); s.rough = mix(.42, .95, seca); s.f0 = .03; s.normal = inclina(geo, ((h.xy * 3 - 1.5) * .55 + (p.yz - .5) * 1.1) * cerca * mix(.25, 1.0, seca));
  } else if (mat == 5u) {                                                     // parche de mortero o de asfalto en la calzada
    let h = textureSampleGrad(piedraN, fina, donde(rel.xy, .75), dx / .75, dy / .75); let c = textureSampleGrad(piedraC, fina, donde(rel.xy, .75), dx / .75, dy / .75).rgb; let m = textureSampleLevel(piedraC, fina, vec2f(.5), 11.0).rgb; let base = select(visto_en_foto(i.col.rgb, geo) * vec3f(1.10, 1.06, .98), betun * f32(i.ex.y) * .01 * vec3f(.98, 1.0, 1.03), i.ex.y > 1u);      // ex.y: 0 = mortero, con su color; 50 a 99 = asfalto nuevo, tanto por ciento del de alrededor; 1 = grieta
    s.albedo = base * mix(vec3f(1), c / max(m, vec3f(.01)), .5) * (.84 + .16 * n1.x + .12 * n2.y); if (i.ex.y == 1u) { s.albedo = mix(srgb_to_linear(i.col.rgb) * .72, betun, .92 * smoothstep(.006, .034, huella)); } s.rough = .86; s.f0 = .035; s.normal = inclina(geo, (h.xy * 3.2 - 1.6) * .18 * cerca);
  } else {                                                                   // lo demas: la foto, tierra de cerca y pinocha bajo los pinos
    let q = campo(rel.xy, W, dx, dy, f, fb, n1.xyz, n2.xyz, big.xyz, lejos, cm.r); s.albedo = q.a; s.rough = .92; s.f0 = .03; s.normal = inclina(geo, q.g);
  }
  let sun = sun_visible_ground(rel, geo, i.pix.xy); return vec4f(shade(s, rel, ambient_fetch(W, rel.z + V.cam.z), sun, vec3f(0)), 1);
}

// ---------------------------------------------------------------- casas
@fragment fn casas_fs(i: BaOut) -> @location(0) vec4f {
  let rel = i.rel; let P = rel + V.cam; let geo = normalize(i.n); var s = surface_default(); s.geo = geo; s.normal = geo; let v = normalize(-rel); let mat = i.ex.x; let sem = f32(i.ex.y) / 255; let ancho = max(fwidth(i.uv.x), fwidth(i.uv.y)) + 1e-5;
  let de_textura = mat == LADRILLO || mat == MAMPUESTO || mat == LAJA || mat == BLOQUE || mat == TEJA || mat == VISTO; var a = select(visto_en_foto(i.col.rgb, geo), srgb_to_linear(i.col.rgb), de_textura); s.ao = i.col.a; var espejo = vec3f(0);
  let dux = dpdx(i.uv); let duy = dpdy(i.uv); let n1 = textureSampleGrad(ruido, fina, i.uv / 7.3 + sem * 7, 0, dux / 7.3, duy / 7.3); let n2 = textureSampleGrad(ruido, fina, i.uv / 1.13 + sem * 3, 0, dux / 1.13, duy / 1.13);
  let px = dpdx(rel); let py = dpdy(rel); let cerca = 1 - smoothstep(30.0, 70.0, length(rel));
  if (mat == LADRILLO || mat == MAMPUESTO || mat == LAJA || mat == BLOQUE || mat == TEJA || mat == VISTO) {
    var capa = 1u; var m = 2.4; if (mat == VISTO) { capa = 10u + i.ex.z; if (i.ex.z == 0u) { m = 1.25; } } else if (mat == LAJA) { capa = 2; m = 1.6; } else if (mat == BLOQUE) { capa = 3; m = 1.6; } else if (mat == LADRILLO) { capa = 4; m = 1.5; } else if (mat == TEJA) { capa = 5; m = 1.8; }
    if (mat == TEJA) { a = teja(i.col.rgb); } let gotele = mat == VISTO && i.ex.z == 0u; let o = obra(capa, m, i.uv + vec2f(sem * 37, 0), dux, duy, px, py, a, geo, select(1.0, .45, gotele)); a = o.a * (.90 + .14 * n1.x + .06 * n2.y); if (gotele) { a = mix(visto_en_foto(i.col.rgb, geo) * (.965 + .02 * n1.x), a, .16); } s.normal = o.n; s.ao *= .8 + .2 * o.h; s.rough = .86; s.f0 = .03; if (mat == TEJA && i.ex.z == 1u) { let t = azar2(floor(vec2f((i.uv.x + sem * 37) / .225, i.uv.y / .36))); a *= mix(select(select(vec3f(1.20, 1.30, 1.36), vec3f(.88, .79, .66), t > .36), vec3f(.66, .58, .52), t > .74), vec3f(.95, .94, .91), smoothstep(.05, .16, ancho)); }      // tejado de tres tejas mezcladas: crema, marron claro y marron
    if (mat == TEJA) { a = mix(a, teja(i.col.rgb) * (.86 + .20 * n1.x), select(.62, .2, i.ex.z == 1u)); let li = textureSampleGrad(ruido, fina, i.uv / 21.0 + sem * 11, 0, dux / 21.0, duy / 21.0); a *= .84 + .30 * li.x; a = mix(a, lum(a) * vec3f(1.10, 1.0, .80), .30 * smoothstep(.45, .8, li.y)); a *= mix(mix(.56, 1.36, smoothstep(.2, .7, o.h)), 1.0, smoothstep(.05, .20, ancho)); }      // las canales quedan a la sombra de las cobijas
    if (mat == VISTO && (i.ex.z == 1u || i.ex.z == 2u)) { s.rough = .42; s.f0 = .04; }
    if (mat != TEJA && abs(geo.z) < .5) { a *= 1 - .20 * exp(-max(i.uv.y, 0.0) * 4.0) * (.5 + n1.y); }
  } else if (mat == ENLUCIDO || mat == PIEDRA || mat == HORMIGON) {
    if (mat != PIEDRA && cerca > 0) { let bruto = mat == HORMIGON && lum(a) < .42; let o = obra(0, 3.2, i.uv + vec2f(sem * 37, 0), dux, duy, px, py, vec3f(.5), geo, select(.10, .28, bruto) * cerca); a *= mix(vec3f(1), o.a * 2, cerca * select(.05, 1.0, bruto)); s.normal = o.n; }
    a *= .990 + .014 * n1.x + .004 * n2.y; let abajo = exp(-max(i.uv.y, 0.0) * 3.2); if (abs(geo.z) < .5) { let g = vec2f(.62, .055); let ch = textureSampleGrad(ruido, fina, i.uv * g + sem * 5, 0, dux * g, duy * g); a *= 1 - .030 * smoothstep(.50, .86, ch.x) * smoothstep(.40, .68, n1.y); a *= mix(vec3f(1), vec3f(.80, .745, .655), abajo * sat(.06 + .55 * n1.y - .20 * n2.x)); a *= 1 - .025 * smoothstep(.55, .9, n1.z); } s.rough = .88; s.f0 = .03;
    if (mat == PIEDRA && abs(geo.z) < .5) { let q = i.uv / vec2f(.42, .21); let f = floor(q.y); let j = max(raya(q.x + .5 * f, .035, ancho / .42), raya(q.y, .06, ancho / .21)); a *= 1 - .4 * j; a *= .82 + .36 * fract(sin(dot(vec2f(floor(q.x + .5 * f), f), vec2f(12.98, 78.2))) * 43758.5); }
    if (i.ex.z >= 11u) { let b = f32(i.ex.z) * .05; a = mix(mix(visto_en_foto(i.col.rgb, geo), vec3f(.60, .59, .55), raya(i.uv.x / (2 * b), .5, ancho / (2 * b))), vec3f(.34, .31, .265), .75 * smoothstep(.56, .74, n2.x * .55 + n1.y * .5)) * (1 - .5 * raya(i.uv.x / b, .013 / b, ancho / b)); }
    if (i.ex.z == 9u) { a *= mix(.93 + .14 * azar2(vec2f(floor(i.uv.x), 3)), 1.0, smoothstep(.15, .5, ancho)) * (1 - .55 * raya(i.uv.x, .013, ancho)); }      // la cara del bordillo, con las mismas juntas que la piedra de arriba
  } else if (mat == LISO) { s.rough = .42; s.f0 = .04; if (i.ex.z == 2u) { s.metal = .6; s.rough = .34; } }
  else if (mat == LETRERO) { a = textureSampleGrad(letras, fija, i.uv, i.ex.z, dux, duy).rgb * .92; s.rough = .35; s.f0 = .04; }
  else if (mat == APLACADO) {                                                // placas lisas de 60 x 40 con su junta; dibujo 1: azulejo de 20
    let t = select(vec2f(.60, .40), vec2f(.20, .20), i.ex.z == 1u); let q = i.uv / t; let j = max(raya(q.x, .007 / t.x, ancho / t.x), raya(q.y, .007 / t.y, ancho / t.y)); a *= .92 + .13 * mix(azar2(floor(q) + sem * 31), .5, smoothstep(.3, .8, ancho / t.y)); a *= .94 + .08 * n2.x + .04 * n1.y; a *= 1 - .45 * j;
    if (abs(geo.z) < .5) { a *= 1 - .12 * exp(-max(i.uv.y, 0.0) * 4.0) * (.5 + n1.y); } s.rough = select(.60, .34, i.ex.z == 1u); s.f0 = .04;
  } else if (mat == HIERRO) { s.rough = .5; s.f0 = .04; }
  else if (mat == TELA) { if (i.ex.z > 0u) { let b = f32(i.ex.z) * .02; a = mix(a, vec3f(.80, .78, .71), raya(i.uv.x / b, .5, ancho / b)); } a *= .97 + .05 * n1.x; s.rough = .92; s.f0 = .02; s.trans = .30; }
  else if (mat == TABLAS) {                                                  // muelle: tablas de 14 cm atravesadas, grises de sol, cada una de su tono
    let q = i.uv.y / .145; let f = floor(q); let j = raya(q, .07, ancho / .145); let veta = textureSampleGrad(ruido, fina, i.uv * vec2f(.35, 6.0) + azar2(vec2f(f, 7)), 0, dux * vec2f(.35, 6.0), duy * vec2f(.35, 6.0)).x; a = de_foto_al_sol(i.col.rgb) * mix(.80 + .36 * azar2(vec2f(f, 3)), 1.0, smoothstep(.3, .9, ancho / .145)) * (.86 + .28 * veta) * (.92 + .16 * n1.x) * (1 - .8 * j); s.rough = .86; s.f0 = .03; }
  else if (mat == PAJA) { let h = textureSampleGrad(ruido, fina, i.uv * vec2f(9.0, 1.2), 0, dux * vec2f(9.0, 1.2), duy * vec2f(9.0, 1.2)).x; a *= .55 + .9 * h; s.rough = .95; s.f0 = .02; }
  else if (mat == MADERA) { a *= mix(.75 + .5 * n2.x, .955 + .09 * n2.x, smoothstep(.22, .5, lum(a))); let p = raya(i.uv.x / .16, .05, ancho / .16); a *= 1 - .35 * p; s.rough = .5; }
  else if (mat == PERSIANA) { let q = i.uv.y / .048; let w = ancho / .048; let l = raya(q, .14, w); a *= 1 - .5 * l; if (w < .5) { let e = fract(q) * 2 - 1; s.normal = normalize(geo + vec3f(0, 0, e * .35 * (1 - w * 2))); } s.rough = .5; s.f0 = .04; }
  else if (mat == AZOTEA) { let uf = vec2f((P.x - TE.x) * TE.z, 1 - (P.y - TE.y) * TE.z); let k = TE.z * vec2f(1, -1); if (TE.w > .5 && all(uf > vec2f(0)) && all(uf < vec2f(1))) { a = textureSampleGrad(foto, fija, uf, px.xy * k, py.xy * k).rgb; } a *= .8 + .3 * n1.x; a *= .9 + .2 * n2.y; s.rough = .9; }
  else if (mat == HOJA) { a *= .55 + .9 * n2.x * n1.y + .25 * n2.z; s.rough = .7; s.trans = .25; s.normal = normalize(geo + (vec3f(n2.x, n2.y, n2.z) - .5) * 1.1); }
  else if (mat == CRISTAL) {                                                 // dentro, oscuro; fuera, lo que refleja
    let r = reflect(-v, geo); let f = fresnel1(.045, max(dot(geo, v), 0)) * 1.7; let c = mix(sky_color(normalize(vec3f(r.xy, max(r.z, .02)))), ambient_eval(delante(P, geo), r), .35); let sun = sun_visible(rel, geo, i.pix.xy);
    let h = normalize(F.sunDir + v); let brillo = F.sunColor * F.sun * sun * max(dot(geo, F.sunDir), 0) * fresnel1(.045, sat(dot(v, h))) * ggx(sat(dot(geo, h)), max(dot(geo, F.sunDir), .02), max(dot(geo, v), .03), .10); let cortina = vec3f(.05, .048, .045) * (ambient_eval(delante(P, geo), geo) + F.sunColor * F.sun * sun * max(dot(geo, F.sunDir), 0) * .18);
    return vec4f(c * f * i.col.a + brillo + cortina, 1);
  }
  s.albedo = a; if (dot(s.normal, v) < 0) { s.normal = normalize(s.normal - v * dot(s.normal, v) * 1.02); }
  let sun = sun_visible(rel, geo, i.pix.xy); return vec4f(shade(s, rel, delante(P, geo), sun, espejo), 1);
}
/** Las casas de lejos, sin huecos de verdad: las ventanas son manchas en su sitio. */
@fragment fn lejos_fs(i: BaOut) -> @location(0) vec4f {
  let rel = i.rel; let P = rel + V.cam; let geo = normalize(i.n); var s = surface_default(); s.geo = geo; s.normal = geo; s.rough = .85; var a = select(visto_en_foto(i.col.rgb, geo) * .97, teja(i.col.rgb), i.ex.x == TEJA); s.ao = .9;
  let w = max(fwidth(i.uv.x), fwidth(i.uv.y)); if (i.ex.z > 0u && abs(geo.z) < .5) { let x = raya(i.uv.x / 3.2 + .29, .42, w / 3.2); let y = raya(i.uv.y / 3.05 - .33, .40, w / 3.05) * step(.0, i.uv.y) * step(i.uv.y, f32(i.ex.z) * 3.05); a = mix(a, vec3f(.10, .105, .11), .62 * x * y); }
  s.albedo = a; let sun = sun_visible(rel, geo, i.pix.xy); return vec4f(shade(s, rel, delante(P, geo), sun, vec3f(0)), 1);
}

// ---------------------------------------------------------------- rejas, celosias, mallas, balaustres y puertas: planos con su dibujo calado
fn dibujo(i: BaOut) -> Calado { let w = max(fwidth(i.uv.x), fwidth(i.uv.y)) * .9; return calado(i.ex.x, i.uv, i.ex.z, f32(i.ex.w) * .02, w, f32(i.ex.y) / 255); }
/** Dos vueltas: lo que tapa el pixel entero, con las paredes; lo demas, despues y mezclado segun lo que tape. Asi una barra mas estrecha que un pixel ni se rompe en puntos ni tiembla. */
@fragment fn calado_fs(i: BaOut) -> @location(0) vec4f { let o = dibujo(i); if (o.tapa < select(.5, .98, V.kind == 0)) { discard; } return vec4f(calado_luz(i, o), 1); }
@fragment fn calado_fino(i: BaOut) -> @location(0) vec4f { let o = dibujo(i); if (o.tapa >= .98 || o.tapa < .004) { discard; } return vec4f(calado_luz(i, o), o.tapa); }
/** Tercera vuelta, sin color: la distancia de lo que tapa medio pixel, para que la reja no se quede atras al andar. */
@fragment fn calado_hondo(i: BaOut) { if (dibujo(i).tapa < .5) { discard; } }
fn calado_luz(i: BaOut, o: Calado) -> vec3f {
  let rel = i.rel; let P = rel + V.cam; let v = normalize(-rel); var geo = normalize(i.n); if (dot(geo, v) < 0) { geo = -geo; } var s = surface_default(); s.geo = geo;
  let px = dpdx(rel); let py = dpdy(rel); let dx = dpdx(i.uv); let dy = dpdy(i.uv); let a0 = cross(py, geo); let b0 = cross(geo, px); let t = normalize(a0 * dx.x + b0 * dy.x + vec3f(1e-9)); let b = normalize(a0 * dx.y + b0 * dy.y + vec3f(1e-9)); let k = min(dot(o.curva, o.curva), .97);
  s.normal = normalize(geo * sqrt(1 - k) + t * o.curva.x + b * o.curva.y); let n1 = textureSampleGrad(ruido, fina, i.uv / 1.7 + f32(i.ex.y) * .13, 0, dx / 1.7, dy / 1.7); s.albedo = visto_en_foto(i.col.rgb, geo) * o.tono * select(.965 + .07 * n1.x, .88 + .24 * n1.x, i.ex.x == CELOSIA || i.ex.x == BALAUSTRE || i.ex.x == CANIZO); s.ao = i.col.a;      // lo pintado en fabrica no tiene nubes
  let m = i.ex.x; s.rough = select(.45, .85, m == CELOSIA || m == BALAUSTRE || m == CANIZO || m == MALLA); s.f0 = .04; if (m == 30u) { s.rough = .08; s.f0 = .05; } if (m == MALLA && i.ex.z == 1u) { s.trans = select(.5, .12, dot(geo, F.sunDir) > 0); }
  let tela = m == MALLA; let sun = sun_visible(rel + geo * select(.01, .05, tela) + F.sunDir * select(.02, .12, tela), geo, i.pix.xy); return shade(s, rel, delante(P, geo), sun, vec3f(0));      // la tela cuelga tan cerca de la reja que se hacia sombra a si misma
}
@fragment fn calado_sombra(i: BaOut) { let o = dibujo(i); if (o.tapa < clamp(fract(52.9829189 * fract(dot(floor(i.pix.xy), vec2f(.06711056, .00583715)))), .02, .98)) { discard; } }
