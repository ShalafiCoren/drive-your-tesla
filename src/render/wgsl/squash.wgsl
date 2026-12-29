// Colours with their highlights pressed together: means over bright and dark points taken in this space stay smooth after the film has cut the highlights off. Used by taa.wgsl and motion.wgsl.
fn squash(c: vec3f) -> vec3f { return c / (1 + 6 * max(c.r, max(c.g, c.b))); }
fn unsquash(c: vec3f) -> vec3f { return c / max(1 - 6 * max(c.r, max(c.g, c.b)), 1e-4); }
