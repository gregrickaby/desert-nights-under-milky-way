// a fixed amount of arithmetic for the startup tier pick: 4096 workgroups of 256 threads, 4096 vec4 fma each
@group(0) @binding(0) var<storage, read_write> outBuf: array<vec4f>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3u) {
  var a = vec4f(f32(g.x) * 1e-6, 0.5, 0.25, 0.125);
  let b = vec4f(0.9999, 0.99991, 0.99992, 0.99993);
  let c = vec4f(1e-4, 2e-4, 3e-4, 4e-4);
  for (var i = 0u; i < 4096u; i++) { a = fma(a, b, c); }
  outBuf[g.x] = a;
}
