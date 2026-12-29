// Sol sin sombras, provisional.
// En la ciudad ya se ha puesto el sol. Estas funciones ocupan el sitio de sun.wgsl de RallyBench para que lo que las llama siga compilando: ningun sitio ve el sol y la bruma no lleva rayos.
fn sun_baked(p: vec3f) -> f32 { return 0.0; }
fn sun_baked_mean(p: vec3f) -> f32 { return 0.0; }
fn sun_visible(rel: vec3f, n: vec3f, pix: vec2f) -> f32 { return 1.0; }
fn sun_visible_vertex(rel: vec3f) -> f32 { return 1.0; }
fn sun_visible_ground(rel: vec3f, n: vec3f, pix: vec2f) -> f32 { return 1.0; }
fn shaft_at(t: texture_2d<f32>, uv: vec2f, dist: f32) -> f32 { return 1.0; }
