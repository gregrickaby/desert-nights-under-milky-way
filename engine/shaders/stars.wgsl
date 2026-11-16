//#include sky.wgsl
// the bright stars, meteors and satellites, drawn additively over the lit frame where the depth buffer holds
// sky. a star is a point source: its illuminance spread over a small gaussian of a fixed width in output pixels,
// so its total light is right at any resolution and the temporal filter sees a steady shape.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> stars: array<vec4f>;
@group(0) @binding(2) var<storage, read> expo: array<f32>;
@group(0) @binding(3) var<storage, read> streaks: array<vec4f>;

struct SV {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) col: vec3f,
}

const OFF: vec4f = vec4f(9.0, 9.0, 0.0, 1.0);

@vertex
fn vsStar(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SV {
  var o: SV;
  o.pos = OFF;
  let a = stars[ii * 2u];
  let b = stars[ii * 2u + 1u];
  let d = F.skyRot * a.xyz;
  let alt = d.y;
  let c = F.viewProj * vec4f(d, 0.0);
  if (c.w <= 0.0 || alt < -0.004) { return o; }
  let am = 1.0 / (max(alt, 0.0) + 0.07);
  let ext = skyExtinction(alt) * smoothstep(-0.004, 0.012, alt);
  // twinkle: scintillation grows with the air mass
  let t = F.camPos.w;
  let tw = 1.0 + F.sky.y * min(am * 0.06, 0.55) * (sin(t * (7.0 + b.w * 9.0) + b.w * 40.0) + 0.6 * sin(t * (13.7 + b.w * 5.0) + b.w * 91.0)) * 0.6;
  let E = a.w * max(tw, 0.2);
  // peak luminance of the gaussian: illuminance over its solid angle
  let sig = F.skyB.x;
  let peak = E / (2.0 * PI * sig * sig * F.skyB.y) * expo[0];
  let col = b.rgb * ext * peak;
  if (max(col.r, max(col.g, col.b)) < 1e-4) { return o; }
  let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u)) * 2.0 - 1.0;
  let r = 3.0 * sig;
  o.uv = q * r;
  o.col = col;
  o.pos = vec4f(c.xy / c.w + q * r * 2.0 * F.inSize.zw, 0.0, 1.0);
  return o;
}

@fragment
fn fsStar(i: SV) -> @location(0) vec4f {
  let s = F.skyB.x;
  return vec4f(i.col * exp(-dot(i.uv, i.uv) / (2.0 * s * s)), 0.0);
}

// a streak between two world directions. uv.x runs along it, uv.y across; col.w is 1 for a meteor, whose head
// is brightest and whose train fades behind it
struct KV {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) col: vec4f,
}

@vertex
fn vsStreak(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> KV {
  let a = streaks[ii * 3u];
  let b = streaks[ii * 3u + 1u];
  let c = streaks[ii * 3u + 2u];
  let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u));
  var o: KV;
  o.uv = vec2f(q.x, q.y * 2.0 - 1.0);
  o.col = vec4f(c.rgb * b.w * SKY_K * expo[0], c.w);
  o.pos = OFF;
  let A = F.viewProj * vec4f(a.xyz, 0.0);
  let B = F.viewProj * vec4f(b.xyz, 0.0);
  if (A.w <= 0.0 || B.w <= 0.0 || b.w <= 0.0) { return o; }
  let pa = A.xy / A.w;
  let pb = B.xy / B.w;
  let dir = (pb - pa) * F.inSize.xy;
  let l = max(length(dir), 1e-3);
  // width in internal pixels
  let w = a.w * F.skyB.z;
  let n = vec2f(-dir.y, dir.x) / l;
  let ext = (dir / l) * w * (q.x * 2.0 - 1.0);
  o.pos = vec4f(mix(pa, pb, q.x) + (n * o.uv.y * w * 2.5 + ext) * F.inSize.zw * 2.0, 0.0, 1.0);
  return o;
}

@fragment
fn fsStreak(i: KV) -> @location(0) vec4f {
  let t = mix(1.0, i.uv.x * i.uv.x * smoothstep(1.0, 0.93, i.uv.x), i.col.w);
  return vec4f(i.col.rgb * exp(-i.uv.y * i.uv.y * 7.0) * t, 0.0);
}
