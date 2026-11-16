//#include instance.wgsl
// flashlight shadow map, depth only

@vertex
fn vs(v: VIn) -> @builtin(position) vec4f {
  let w = toWorld(v);
  return F.lightViewProj * vec4f(w.wp, 1.0);
}
