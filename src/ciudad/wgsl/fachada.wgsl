// Fachadas: un plano por edificio y todo lo demas lo hace el sombreador. Ventanas hundidas con su habitacion detras, persianas, cortinas, escaparates y rotulos.
// Tabla por fachada (malla.py, edificios()): [0] ancho, alto, bajo, planta · [1] vano, pisos, estilo, semilla · [2] chaflan, metros al circuito, hueco ancho, hueco alto · [3] antepecho, tienda abierta 0..1.3, tono, otro azar
struct FachadaIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,                             // metros a lo largo y altura
  @location(3) lm: vec2f,
  @location(4) @interpolate(flat) mat: vec4u,         // 0 fachada, 1 medianera, 2 azotea, 3 cornisa; numero de la fachada en dos bytes
}
@vertex fn fachada_vs(v: CiudadVertex) -> FachadaIn { var o: FachadaIn; o.rel = v.pos - V.cam; o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = oct_decode(v.nrm); o.uv = v.uv; o.lm = v.lm; o.mat = vec4u(v.mat * 255 + .5); return o; }

/** Parte de un pixel de ancho w centrado en x que cae entre a y b. */
fn tramo(x: f32, a: f32, b: f32, w: f32) -> f32 { let f = max(w, 1e-5); return sat((x - a) / f + .5) * sat((b - x) / f + .5); }
fn azar(s: u32, a: i32, b: i32) -> f32 { return hash1(s * 2654435761u + u32(a + 1024) * 7919u + u32(b + 1024) * 104729u); }
const PAREDES = array<vec3f, 8>(vec3f(.42, .33, .21), vec3f(.47, .40, .30), vec3f(.38, .27, .19), vec3f(.36, .34, .31), vec3f(.43, .29, .22), vec3f(.31, .34, .31), vec3f(.50, .46, .39), vec3f(.36, .24, .18));

/** Un cuarto calculado con Cycles (interiores.py): foto tomada desde la calle y fondo de cada punto. capa = que cuarto; o = sitio en el cristal, metros desde abajo a la izquierda; d = rayo (a lo largo, arriba, hacia dentro);
 *  hueco = ancho y alto de la ventana en metros; q = ancho, alto y fondo del cuarto y distancia a la que se hizo la foto. w = metros por pixel; pasos = 0 de lejos. */
fn zaguan(o: vec2f, d: vec3f, a: f32, b: f32, w: f32) -> vec3f {
  let H = 3.05; let M = 1.30; let F = 4.2 + 2.0 * b; let t = vec3f((select(-M, M, d.x > 0) - o.x) / select(d.x, 1e-4, abs(d.x) < 1e-4), (select(0.0, H, d.y > 0) - o.y) / select(d.y, 1e-4, abs(d.y) < 1e-4), F / d.z); let s = min(t.x, min(t.y, t.z)); let p = vec3f(o + d.xy * s, d.z * s); let e = w * (1 + .3 * s);
  let pared = mix(vec3f(.60, .49, .34), vec3f(.44, .52, .47), step(.5, a)); let zoc = mix(vec3f(.115, .062, .038), vec3f(.30, .29, .27), step(.5, b)); var c = mix(zoc, pared, sat((p.y - 1.25) / e + .5)); c = mix(c, vec3f(.05), tramo(p.y, 1.23, 1.28, e) * .7); var n = vec3f(0, 0, -1); var foco = 0.0;
  if (s == t.y) {
    n = vec3f(0, -sign(d.y), 0); let q = p.xz / .40; let j = floor(q.x) + floor(q.y); c = mix(vec3f(.045), vec3f(.48, .46, .41), step(.5, abs(j) % 2.0)); c = mix(c, vec3f(.24), smoothstep(.15, .7, e / .40)); if (d.y > 0) { c = vec3f(.60, .57, .52); foco = 3.2 * smoothstep(.20 + e, .20 - e, length(p.xz - vec2f(0, F * .42))); }
  } else if (s == t.x) {
    n = vec3f(-sign(d.x), 0, 0); let q = vec2f(p.z - 1.2, p.y - 1.42) / vec2f(.34, .24); if (d.x < 0 && all(q > vec2f(0)) && q.x < 4 && q.y < 3) { let g = abs(fract(q) - .5); c = mix(vec3f(.30, .24, .13), vec3f(.05), smoothstep(.40, .46, max(g.x, g.y))); }
  } else {
    let esc = tramo(p.x, -1.05, .45, e) * tramo(p.y, -1, 2.45, e); let f = fract(p.y / .18); c = mix(c, mix(vec3f(.46, .43, .38), vec3f(.10, .09, .08), smoothstep(.02, .85, f)), esc); let asc = tramo(p.x, .62, 1.18, e) * tramo(p.y, -1, 2.12, e); c = mix(c, vec3f(.22, .225, .23) * (1 - .6 * tramo(abs(p.x - .90), -1, .012, e)), asc);
  }
  let l = vec3f(0, H - .3, F * .42) - p; let r2 = dot(l, l); return (c * (max(dot(n, l) / sqrt(r2), 0) * 1.25 + .24) / (.55 + .42 * r2) * .85 + foco) * calida(.30 + .45 * a);
}

fn interior(capa: i32, o: vec2f, d: vec3f, hueco: vec2f, q: vec4f, w: f32, pasos: i32) -> vec3f {
  let k = q.xy / hueco; let p0 = o * k - q.xy * .5; let m = d.xy * k / d.z; let lod = max(log2(w * 384.0 / hueco.y), 0.0); let lf = max(lod - 1, 0); let n = f32(pasos); var y1 = q.z * .5;
  if (pasos > 0) {
    // el cuarto: hacia dentro hasta pasar el fondo, y despues se afina entre los dos ultimos puntos
    var y0 = 0.0; var f0 = 0.0; var f1 = 0.0; for (var i = 1; i <= pasos; i++) {
      let g = f32(i) / n; let y = q.z * g * mix(.55, 1.0, g); let e = (p0 + m * y) * (q.w / (q.w + y)) / q.xy; let f = y - textureSampleLevel(fondos, linearClamp, vec2f(e.x + .5, .5 - e.y), capa, lf).r * q.z; y1 = y; f1 = f; if (f >= 0) { break; } y0 = y; f0 = f;
    }
    for (var i = 0; i < 3; i++) { let y = mix((y0 + y1) * .5, mix(y0, y1, sat(-f0 / max(f1 - f0, 1e-4))), .7); let e = (p0 + m * y) * (q.w / (q.w + y)) / q.xy; let f = y - textureSampleLevel(fondos, linearClamp, vec2f(e.x + .5, .5 - e.y), capa, lf).r * q.z; if (f >= 0) { y1 = y; f1 = f; } else { y0 = y; f0 = f; } }
  }
  let e = (p0 + m * y1) * (q.w / (q.w + y1)) / q.xy; var c = textureSampleLevel(cuartos, linearClamp, vec2f(e.x + .5, .5 - e.y), capa, lod).rgb;
  // los muebles y la gente: tienen un grueso; lo que pasa por detras sigue hasta la pared
  let otra = capa + i32(textureNumLayers(cuartos) / 2); if (pasos == 0) { let s = textureSampleLevel(cuartos, linearClamp, vec2f(e.x + .5, .5 - e.y), otra, lod); return mix(c, s.rgb, s.a) * 2; }
  let m2 = select(pasos + 2, 26, pasos > 9); let paso = min(y1, q.z) / f32(m2); var a0 = 0.0; for (var i = 1; i <= m2; i++) {
    let y = paso * f32(i); let u = (p0 + m * y) * (q.w / (q.w + y)) / q.xy; let f = y - textureSampleLevel(fondos, linearClamp, vec2f(u.x + .5, .5 - u.y), otra, lf).r * q.z;
    if (f >= 0 && f < paso + .22) {
      var h0 = a0; var h1 = y; for (var j = 0; j < 4; j++) { let g = (h0 + h1) * .5; let v = (p0 + m * g) * (q.w / (q.w + g)) / q.xy; if (g >= textureSampleLevel(fondos, linearClamp, vec2f(v.x + .5, .5 - v.y), otra, lf).r * q.z) { h1 = g; } else { h0 = g; } }
      let v = (p0 + m * h1) * (q.w / (q.w + h1)) / q.xy; let s = textureSampleLevel(cuartos, linearClamp, vec2f(v.x + .5, .5 - v.y), otra, lod); if (s.a > .25) { c = mix(c, s.rgb, smoothstep(.25, .75, s.a)); break; }
    } a0 = y;
  }
  c = mix(vec3f(lum(c)), c, .80);
  return c * 2;
}
/** Medidas de los cuartos (FORMAS de interiores.py) y donde empieza cada clase en la tira. */
const TIENDA = vec4f(6.7, 3.35, 5.5, 6.0); const CASA = vec4f(4.0, 2.75, 4.2, 4.6); const OFICINA = vec4f(9.0, 2.75, 7.5, 8.0);
const CASAS = 23; const OFICINAS = 37;

/** Color de una luz de casa: de vela a blanco. */
fn calida(k: f32) -> vec3f { return mix(mix(vec3f(1, .55, .24), vec3f(1, .74, .46), sat(k * 2)), vec3f(.92, .95, 1.0), sat(k * 5 - 4)); }

/** Lo que refleja un cristal: el cielo por encima de los tejados de enfrente, la calle por debajo. */
fn cristal(p: vec3f, r: vec3f) -> vec3f { let q = p + r * 9; let calle = ambient_here(vec3f(q.xy, max(q.z, .5))) * .34; let up = smoothstep(.10, .46, r.z + .08 * sin(p.x * .21 + p.y * .17)); return mix(calle, sky_color(normalize(vec3f(r.xy, max(r.z, .02)))), up); }

fn fachada_color(i: FachadaIn, fino: bool) -> vec3f {
  let id = i.mat.y + i.mat.z * 256u; let A = fachadas[id]; let an = A[0].x; let al = A[0].y; let bajo = A[0].z; let planta = A[0].w; let vano = A[1].x; let pisos = i32(A[1].y); let est = i32(A[1].z); let sem = u32(A[1].w); let N = normalize(i.normal); let pos = i.rel + V.cam; let luz = textureSampleLevel(luzFachada, linearClamp, i.lm, 0).rgb * F.sky;
  let dist = length(i.rel); let view = i.rel / dist; let u = i.uv.x; let z = i.uv.y; let px = max(fwidth(u), 1e-4); let pz = max(fwidth(z), 1e-4); let w = max(px, pz);
  var PA = PAREDES; var pared = PA[sem % 8u]; if (est == 1) { pared = mix(vec3f(.265, .115, .074), vec3f(.355, .190, .125), hash1(sem + 9u)); } if (est == 2) { pared = vec3f(.065, .068, .072); } if (est == 3) { pared = mix(vec3f(.30, .29, .27), vec3f(.36, .33, .29), hash1(sem + 9u)); } if (est == 4) { pared = mix(vec3f(.58, .56, .52), vec3f(.46, .44, .41), hash1(sem + 9u)); } if (est == 5) { pared = vec3f(.33, .30, .25); }
  let nz = textureSampleLevel(noiseTex, softRepeat, vec2f(u + f32(sem % 97u), z) / 9.0, N_ROAD, log2(w * 79)); let nf = textureSampleLevel(noiseTex, softRepeat, vec2f(u, z) / 1.7, N_ROAD, log2(w * 420));
  if (i.mat.x == 1u && est == 2) {                                           // el costado de una torre de oficinas tambien es de cristal: bandas por planta y grupos de tres paneles con luz
    let v = z - bajo; let k = i32(floor(v / planta)); let y = v - f32(k) * planta; let j = i32(floor(u / 1.55)); let hp = azar(sem + 7u, 1, k); let on = step(azar(sem + 3u, j / 3 + 40, k) * .60 + hp * .40, .40); let warm = mix(vec3f(.80, .92, 1.0), vec3f(1, .88, .70), step(.7, hash1(sem + 33u)));
    let vidrio = tramo(y, .42, planta - .48, pz) * tramo(fract(u / 1.55), .02, .98, px / 1.55) * step(.5, v) * step(f32(k) + .5, f32(pisos)); let f = fresnel1(.08, sat(-dot(view, N))); let g = warm * on * (.10 + .10 * hp) * (.70 + .45 * azar(sem, j, k)) * (.65 + .35 * smoothstep(.4, planta, y)) + cristal(pos, reflect(view, N)) * (.16 + .84 * f);
    return mix(vec3f(.075, .078, .082) * ambient_here(pos + N) * (.8 + .4 * nz.x), g, vidrio);
  }
  if (i.mat.x == 1u) { return pared.ggg * vec3f(.62, .60, .57) * (.75 + .4 * nz.x) * luz * .8; }
  if (i.mat.x == 2u) { return vec3f(.05, .05, .052) * ambient_cube(pos, pos.xy, pos.z + 1, N); }
  let L = ambient_fetch(pos.xy + N.xy * .8, pos.z);
  if (i.mat.x == 3u) { let g = luz / max(ambient_eval(L, vec3f(N.xy, 0) + vec3f(0, 0, .001)), vec3f(1e-4)); return mix(pared, vec3f(.36, .34, .30), .55) * (.8 + .3 * nf.x) * ambient_eval(L, N) * min(g, vec3f(3)); }

  // ---- ejes de la fachada: a lo largo, arriba, hacia dentro
  let T = vec3f(-N.y, N.x, 0); let ray = vec3f(dot(view, T), view.z, max(-dot(view, N), .02)); let r = reflect(view, N);
  var n = N; var wall = pared; var rough = .85;
  // manchas de agua, zocalo mas oscuro
  wall *= mix(.80, 1.12, nz.x) * (.90 + .20 * nf.y) * mix(.72, 1.0, smoothstep(0.0, 1.6, z + (nz.y - .5) * 1.2));

  if (z < bajo) {
    // ================================================================ planta baja: locales
    let locales = max(1.0, round(an / 6.4)); let lw = an / locales; let k = i32(floor(u / lw)); let x = u - f32(k) * lw; let h1 = azar(sem, k, 700); let h2 = azar(sem, k, 701); let h3 = azar(sem, k, 702); let abierto = A[3].y * step(.12, h1); let pil = .34 + .12 * h2; let techo = min(3.35, bajo - .75); let portal = h1 > .80 && !(est == 2);
    var c = mix(wall, vec3f(.20, .185, .165) * (.8 + .4 * nf.x), .55) * luz;                                                     // piedra del bajo
    if (est == 5 || est == 0) { let j = max(tramo(fract(z / .52), 0, .035, pz / .52), 0.0); c *= 1 - .45 * j * step(px, .2); }
    if (portal) {
      let q = abs(x - lw * .5); let door = tramo(q, -.1, .95, px) * tramo(z, -1, 2.9, pz); let glass = tramo(abs(q - .47), -.1, .33, px) * tramo(z, .75, 2.65, pz); let warm = calida(.3) * .34; var d = vec3f(.055, .032, .018) * luz * (.8 + .5 * nf.x); var hondo = warm * (.6 + .4 * smoothstep(.7, 2.6, z)); if (fino) { let D = .16; hondo = zaguan(vec2f(x - lw * .5, z) + ray.xy / ray.z * D, ray, h2, h3, w); let qx = abs(x - lw * .5) - .47; let hierro = max(tramo(fract(qx / .11), 0, .13, px / .11), max(tramo(abs(z - 1.70) , .30, .325, pz), tramo(abs(z - 1.70), -1, .012, pz))); hondo *= 1 - .92 * hierro; } d = mix(d, hondo + cristal(pos, r) * .07, glass * .96); return mix(c, d, door);
    }
    let hueco = tramo(x, pil, lw - pil, px) * tramo(z, .12, techo, pz);
    // rotulo
    let oficio = (i32(A[3].w) + k * 5) % 23; let rotulo = 1 + oficio + 23 * i32(azar(sem, k, 703) * 2.999); let ry = (z - techo - .10) / .52; let rx = (x - pil) / (lw - 2 * pil); let sign_ = tramo(rx, 0, 1, px / lw) * tramo(ry, 0, 1, pz / .52); let neon = calida(h3 * 1.3 - .1); var glow = mix(neon, select(vec3f(.10, .9, .35), vec3f(1, .12, .08), h2 > .5), step(.72, h3)); if (h3 < .12) { glow = vec3f(.25, .55, 1.0); }
    if (sign_ > 0) {
      let layer = rotulo; let asp = (lw - 2 * pil) / .52 / 8; let tx = (rx - .5) * asp + .5; let t = textureSampleLevel(letreros, linearClamp, vec2f(tx, 1 - ry), layer, max(log2(w / .52 * 128), 0)).r * step(abs(tx - .5), .5);
      let board = mix(vec3f(.030, .030, .034), vec3f(.10, .035, .025), step(.5, h1)); c = mix(c, board * luz + glow * (t * 1.9 + .010) * max(abierto, .05), sign_);
    }
    if (hueco <= 0) { return c; }
    var esc = calida(A[3].z * .8 + .2 * h3) * abierto; if (A[3].z > .7) { esc = vec3f(.72, .90, 1.0) * abierto; }
    var g: vec3f;
    if (abierto < .05) {                                                    // persiana metalica bajada
      let q = fract(z / .085); let line = tramo(q, 0, .22, pz / .085); g = mix(vec3f(.13, .13, .135), vec3f(.05), line * .7) * (.7 + .5 * nz.y) * luz; let hl = pow(max(dot(normalize(N + vec3f(0, 0, (q - .5) * .8 * (1 - smoothstep(.02, .06, pz)))), normalize(vec3f(N.xy, .5))), 0), 6.0); g += luz * hl * .025;
      // pintadas: las 16 de las cuatro ultimas tiras de letreros.py; casi todas las persianas llevan una, y algunas dos
      for (var q2 = 0; q2 < 2; q2++) {
        let hp = azar(sem, k, 710 + q2 * 7); if (hp > select(.62, .30, q2 == 1)) { continue; } let n0 = i32(azar(sem, k, 711 + q2 * 7) * 15.99); let ht = azar(sem, k, 712 + q2 * 7); let an2 = mix(1.5, min(3.4, lw - 2 * pil - .3), azar(sem, k, 713 + q2 * 7)); let cx2 = pil + an2 * .5 + .1 + (lw - 2 * pil - an2 - .2) * ht; let z0 = .22 + .5 * azar(sem, k, 714 + q2 * 7);
        let uv2 = vec2f((x - cx2) / an2 + .5, 1 - (z - z0) / (an2 * .5)); if (any(uv2 < vec2f(.01)) || any(uv2 > vec2f(.99))) { continue; } let v = textureSampleLevel(letreros, linearClamp, vec2f((uv2.x + f32(n0 % 4)) * .25, uv2.y), 70 + n0 / 4, clamp(log2(w / an2 * 256), 0, 4)).r;
        var CO = array<vec3f, 4>(vec3f(.012), vec3f(.015, .03, .12), vec3f(.13, .012, .02), vec3f(.02, .07, .04)); var RE = array<vec3f, 6>(vec3f(.42, .43, .45), vec3f(.55, .50, .12), vec3f(.50, .14, .28), vec3f(.12, .36, .46), vec3f(.60, .59, .56), vec3f(.46, .18, .05)); let tinta = mix(CO[i32(ht * 3.99)], RE[i32(azar(sem, k, 715 + q2 * 7) * 5.99)], smoothstep(.52, .78, v)) * (1 - .25 * line) * (.8 + .3 * nz.y); g = mix(g, tinta * luz, smoothstep(.07, .24, v) * .93);
      }
    } else {
      let D = .30; let e = vec2f(x, z) + ray.xy / ray.z * D; let marco = 1 - tramo(e.x, pil + .05, lw - pil - .05, px) * tramo(e.y, .17, techo - .05, pz);
      if (fino) {
        let mont = tramo(fract((e.x - pil) / 1.9), 0, .035, px / 1.9); let pasos = select(select(0, 7, dist < 90), 12, dist < 38); let dentro = interior(oficio, vec2f(e.x, e.y - .12), ray, vec2f(lw, techo - .12), TIENDA, w, pasos);
        // la puerta, a un lado; el nombre en vinilo sobre el cristal; el horario; y en algunas, un murete por abajo
        let lado = h2 > .5; let xa = select(pil + .10, lw - pil - 1.20, lado); let xp = e.x - xa; let en = tramo(xp, 0, 1.10, px); let hoja = tramo(xp, .07, 1.03, px) * tramo(e.y, .20, 2.16, pz); let dintel = tramo(e.y, 2.24, 9, pz); let bast = en * (1 - max(hoja, dintel));
        let tira = tramo(xp, select(.88, .18, lado), select(.92, .22, lado), px) * tramo(e.y, .85, 1.45, pz); let libre = 1 - tramo(xp, -.04, 1.14, px); let muro = libre * tramo(e.y, -1, .12 + .48 * step(.45, h3), pz);
        let cx = select(pil + 1.2, pil + .1, lado) + (lw - 2 * pil - 1.3) * .5; let vv = vec2f((e.x - cx) / 2.2 + .5, 1 - (e.y - 1.02) / .275); let vin = textureSampleLevel(letreros, linearClamp, vv, rotulo, max(log2(w / .275 * 128), 0)).r * step(abs(vv.x - .5), .5) * step(abs(vv.y - .5), .5) * step(.35, azar(sem, k, 704));
        let hora = tramo(xp, .42, .62, px) * tramo(e.y, 1.38, 1.66, pz); let papel = vin * .85 + hora * .8;
        g = dentro * mix(vec3f(lum(esc)), esc, .5) * 1.02; if (oficio == 11) { g = mix(vec3f(lum(g)), g, .56) * vec3f(.90, .82, .76); } g = mix(g, vec3f(.62) * luz + esc * .16, min(papel, 1.0)); g = mix(g, vec3f(.30) * luz + esc * .02, tira); g = mix(g, vec3f(.03) * luz + esc * .012, max(max(mont * libre, marco), bast)); g = mix(g, mix(vec3f(.055, .050, .045), vec3f(.09, .035, .025), step(.7, h2)) * luz, muro);
      } else { g = esc * .38; }
      let f = fresnel1(.05, sat(-dot(view, N))); g = g * (1 - f) + cristal(pos, r) * f * (1 - marco * .7);
    }
    // el canto del hueco
    let sh = smoothstep(0.0, .22, techo - z) * .35 + .65; return mix(c, g * sh, hueco);
  }

  // ================================================================ pisos
  let zz = z - bajo; let k = clamp(i32(floor(zz / planta)), 0, pisos); let v = zz - f32(k) * planta; let nv = max(1, i32(round(an / vano))); let j = clamp(i32(floor(u / vano)), 0, nv - 1); let x = u - (f32(j) + .5) * vano; let hw = A[2].z * .5; let hh = A[2].w; let ante = A[3].x; let arriba = k >= pisos;
  let h1 = azar(sem, j, k); let h2 = azar(sem + 3u, j, k); let h3 = azar(sem + 5u, j, k); let hp = azar(sem + 7u, 0, k); let ofi = est == 2;
  // relieve de la pared
  if (est == 1) { let row = floor(z / .075); let b = vec2f(u / .24 + .5 * fract(row * .5) * 2, z / .075); let far = smoothstep(.012, .04, w); let jt = max(tramo(fract(b.x), 0, .045, px / .24), tramo(fract(b.y), 0, .14, pz / .075)); let hb = azar(sem, i32(floor(b.x)), i32(row)); wall = mix(wall * mix(1.0, .72 + .56 * hb, 1 - far), vec3f(.26, .24, .21) * .8, mix(jt, .17, far) * .7); let faja = tramo(v, planta - .28, planta, pz); wall = mix(wall, vec3f(.33, .31, .28) * (.8 + .3 * nf.x), faja); }
  if (est == 3) { let b = max(tramo(v, 0, .03, pz), tramo(fract(u / vano), 0, .008, px / vano)); wall *= 1 - .5 * b; let faja = tramo(v, ante - .55, ante - .02, pz); wall = mix(wall, wall * vec3f(1.15, .82, .62), faja * step(.5, hash1(sem + 21u))); }
  if (est == 5) { let b = max(tramo(fract(z / .60), 0, .03, pz / .6), tramo(fract(u / 1.2 + .5 * step(.5, fract(z / 1.2))), 0, .015, px / 1.2)); wall *= (1 - .4 * b) * (.86 + .28 * azar(sem, i32(floor(u / 1.2)), i32(floor(z / .6)))); }
  if (est == 0) { let faja = tramo(v, 0, .16, pz) + tramo(v, planta - .10, planta, pz) * .6; wall = mix(wall, vec3f(.42, .39, .33), sat(faja) * .7); let marco = tramo(abs(x), hw, hw + .17, px) * tramo(v, ante - .05, ante + hh + .20, pz) + tramo(abs(x), -.1, hw + .28, px) * tramo(v, ante + hh + .06, ante + hh + .24, pz); wall = mix(wall, vec3f(.45, .42, .36) * (.85 + .3 * nf.x), sat(marco)); }
  // chorretes bajo los huecos
  let drip = tramo(abs(x), -.1, hw + .08, px + .05) * smoothstep(ante, ante - 1.1, v) * step(v, ante); wall *= 1 - .22 * drip * nz.z * 1.6;
  var c = wall * luz; if (arriba) { return c * (.9 + .1 * nf.x); }
  let hueco = tramo(abs(x), -.1, hw, px) * tramo(v, ante, ante + hh, pz); if (hueco <= 0) { let ab = smoothstep(.0, .35, max(abs(x) - hw, max(ante - v, v - ante - hh))); return c * (.86 + .14 * ab); }

  // ---- el hueco: jambas y dintel, y al fondo la carpinteria
  let D = select(.26, .06, ofi); let t = D / ray.z; let e = vec2f(x, v) + ray.xy * t; var g = vec3f(0);
  let sx = (hw - abs(x)) ; let out = abs(e.x) > hw || e.y < ante || e.y > ante + hh;
  if (out && fino) { let q = clamp(vec2f(abs(e.x) - hw, max(ante - e.y, e.y - ante - hh)) / D * ray.z, vec2f(0), vec2f(1)); g = wall * luz * select(.55, .95, e.y < ante) * (1 - .4 * max(q.x, q.y)); if (e.y < ante) { g *= 1.15; } return mix(c, g, hueco); }
  let lit = select(step(h1, select(.47, .56, est == 4)), step(h1 * .55 + hp * .45, .46), ofi); let warm = select(calida(h2 * .9), mix(vec3f(.80, .92, 1.0), vec3f(1, .88, .70), step(.7, hash1(sem + 33u))), ofi); let power = select(.15 + .40 * h3 * h3, .20 + .10 * hp, ofi) * lit * step(.06, h3);
  let bar = select(max(tramo(abs(e.x), -.1, .035, px), tramo(hw - abs(e.x), -.1, .06, px)), tramo(hw - abs(e.x), -.1, .025, px), ofi); let hor = max(max(tramo(e.y - ante, -.1, .06, pz), tramo(ante + hh - e.y, -.1, .06, pz)), select(0.0, tramo(abs(e.y - ante - hh * .72), -.1, .03, pz), est == 0 || est == 5)); let frame_ = max(bar, hor);
  if (fino && dist < 170) {
    let pasos = select(select(0, 5, dist < 80), 9, dist < 40); let alto_ = planta - .30; let cual = hash1(sem * 13u + u32((j + k * 57) * 7919));
    if (ofi) { let ancho = vano * 3; g = interior(OFICINAS + i32(cual * 5.99), vec2f(u - floor(u / ancho) * ancho + ray.x * t, e.y), ray, vec2f(ancho, alto_), OFICINA, w, pasos); }
    else { let ancho = max(vano, 3.0); g = interior(CASAS + i32(cual * 13.99), vec2f(clamp(e.x + ancho * .5, .01, ancho - .01), e.y), ray, vec2f(ancho, alto_), CASA, w, pasos); }
    g *= mix(vec3f(lum(warm)), warm, .6) * power * select(3.4, 2.4, ofi);
    // cortinas y visillos
    if (!ofi) { let fold = .78 + .22 * sin((e.x + h2) * 46) * (1 - smoothstep(.02, .06, px)); let side = select(hw * (.25 + .5 * h3), hw * 1.1, h2 > .62); let cur = smoothstep(hw - side - px, hw - side + px, abs(e.x)); g = mix(g, warm * power * mix(vec3f(.85, .80, .72), vec3f(.75, .42, .28), step(.8, h1 * 2)) * fold * (.42 + .28 * smoothstep(0.0, 2.6, e.y)) + luz * .05, cur * select(.92, .55, h2 > .62)); }
  } else { g = warm * power * .52; }
  let f = fresnel1(.07, sat(-dot(view, N))); let rr = normalize(r + T * (h2 - .5) * .012 + vec3f(0, 0, (h3 - .5) * .012)); g = g * (1 - f) + cristal(pos, rr) * f;
  // persiana enrollable
  if (!ofi && est != 0) { let baja = select(select(0.0, .35 + .3 * h3, h2 > .45), 1.02, h2 > .84); let top = ante + hh - hh * baja; let on = smoothstep(top - pz, top + pz, e.y); let q = tramo(fract(e.y / .048), 0, .20, pz / .048); let pc = select(vec3f(.36, .34, .30), vec3f(.16, .10, .065), hash1(sem + 41u) > .5); g = mix(g, pc * (1 - .5 * q) * luz * .9, on); }
  g = mix(g, select(vec3f(.30, .29, .27), vec3f(.05), ofi || est == 1) * luz * .8, frame_);
  return mix(c, g * (1 - .35 * smoothstep(.30, 0.0, ante + hh - v) * (1 - f)), hueco);
}
@fragment fn fachada_fs(i: FachadaIn) -> @location(0) vec4f { return vec4f(max(fachada_color(i, true), vec3f(0)), 1); }
@fragment fn fachada_far(i: FachadaIn) -> @location(0) vec4f { return vec4f(max(fachada_color(i, false), vec3f(0)), 1); }
