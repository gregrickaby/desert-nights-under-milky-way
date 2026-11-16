// bilinear height from the baked map. the including shader declares `hmap`.
// world.js has the same lookup for collision and placement.

fn hload(i: vec2i) -> f32 {
  let m = i32(HRES) - 1;
  return textureLoad(hmap, clamp(i, vec2i(0), vec2i(m)), 0).r;
}

fn heightAt(xz: vec2f) -> f32 {
  let t = (xz / WORLD_SIZE + 0.5) * HRES - 0.5;
  let i = vec2i(floor(t));
  let f = t - floor(t);
  let a = hload(i);
  let b = hload(i + vec2i(1, 0));
  let c = hload(i + vec2i(0, 1));
  let d = hload(i + vec2i(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// terrain normal from central differences one texel apart
fn terrainNormal(xz: vec2f) -> vec3f {
  let e = WORLD_SIZE / HRES;
  let l = heightAt(xz - vec2f(e, 0.0));
  let r = heightAt(xz + vec2f(e, 0.0));
  let d = heightAt(xz - vec2f(0.0, e));
  let u = heightAt(xz + vec2f(0.0, e));
  return normalize(vec3f(l - r, 2.0 * e, d - u));
}
