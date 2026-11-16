//#include noise.wgsl
// bakes the height map once at load. a test landscape for the rendering core: a flat open start,
// low swells and dunes, and a ring of ridges near the edge so the edge of the world is never in view.

@group(0) @binding(0) var hout: texture_storage_2d<r32float, write>;

fn terrainHeight(p: vec2f) -> f32 {
  let r = length(p);
  let open = smoothstep(15.0, 90.0, r);
  var h = 7.0 * fbm(p * 0.0045, 5) * mix(0.25, 1.0, open);
  // dune swells running north-west to south-east
  let q = vec2f(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6);
  h += 1.2 * sin(q.x * 0.045 + 2.0 * fbm(q * 0.01, 3)) * open;
  // small ground relief, a few tens of centimetres
  h += 0.35 * fbm(p * 0.07, 3);
  // ridged mountains rising from 500 m
  let ridge = 1.0 - abs(2.0 * fbm(p * 0.0032 + vec2f(9.0, 4.0), 5));
  h += smoothstep(480.0, 960.0, r) * (70.0 + 170.0 * ridge * ridge);
  return h;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= vec2u(u32(HRES)))) { return; }
  // texel centres: the same mapping as heightAt()
  let p = ((vec2f(g.xy) + 0.5) / HRES - 0.5) * WORLD_SIZE;
  textureStore(hout, vec2i(g.xy), vec4f(terrainHeight(p), 0.0, 0.0, 0.0));
}
