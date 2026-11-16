// one mip of the sky cube from the level above: the average of each 2x2 block, every face at once

@group(0) @binding(0) var src: texture_2d_array<f32>;
@group(0) @binding(1) var dst: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= textureDimensions(dst))) { return; }
  let p = vec2i(g.xy) * 2;
  let f = i32(g.z);
  let c = textureLoad(src, p, f, 0) + textureLoad(src, p + vec2i(1, 0), f, 0)
        + textureLoad(src, p + vec2i(0, 1), f, 0) + textureLoad(src, p + vec2i(1, 1), f, 0);
  textureStore(dst, g.xy, g.z, c * 0.25);
}
