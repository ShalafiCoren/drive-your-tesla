# -*- coding: utf-8 -*-
"""Una sola vez: saca de los sombreadores de RallyBench las copias de partida para la ciudad. No pisa lo que ya exista."""
import os

B = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src")


def lee(p):
    with open(os.path.join(B, p), encoding="utf-8") as f:
        return f.read()


def pon(p, t):
    q = os.path.join(B, p)
    if os.path.exists(q):
        print("ya existe, no lo toco:", p)
        return
    with open(q, "w", encoding="utf-8", newline="\n") as f:
        f.write(t)
    print("escrito", p, len(t))


s = lee("render/wgsl/road_common.wgsl")
a, b = s.index("struct RoadChunk"), s.index("const T_LITTER")
s = s[:a] + """@group(2) @binding(8) var<storage, read> celdas: array<vec4f>;            // origen de las coordenadas de cada trozo
@group(2) @binding(9) var<storage, read> fachadas: array<array<vec4f, 4>>; // ver malla.py, edificios()
@group(2) @binding(10) var trackTex: texture_2d<f32>;                      // lo que han hecho los neumaticos, ver outside_tracks.wgsl
@group(2) @binding(11) var luzFachada: texture_2d<f32>;                    // irradiancia / pi de las fachadas
@group(2) @binding(12) var letreros: texture_2d_array<f32>;                // rotulos y pantallas
struct Ciudad { salida: vec4f, dibujo: vec4f }                              // salida: rojos encendidos 0..5, 1 = verde, segundos, libre
@group(2) @binding(13) var<uniform> CI: Ciudad;

""" + s[b:]
c, d = s.index("/** Number of the chunk and which copy"), s.index("const VU = ")
s = s[:c] + s[d:]
s = s.replace("sun_visible_ground(world_fold(rel + V.cam) - V.cam, s.geo, pix)", "sun_visible_ground(rel, s.geo, pix)")
pon("ciudad/wgsl/suelo_comun.wgsl", s)
pon("ciudad/wgsl/calzada.wgsl", lee("render/wgsl/road.wgsl"))
