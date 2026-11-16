// shared by every pass: the per-frame uniforms, the instance record and small helpers.
// the frame layout must match the offsets in renderer.js.

struct Frame {
  viewProj: mat4x4f,       // jittered
  viewProjNoJit: mat4x4f,
  prevViewProj: mat4x4f,   // last frame, unjittered
  invViewProj: mat4x4f,    // inverse of the jittered matrix
  lightViewProj: mat4x4f,  // flashlight shadow map
  camPos: vec4f,           // xyz, time in seconds
  lightPos: vec4f,         // xyz, 1 when the flashlight is on
  lightDir: vec4f,         // xyz, peak luminous intensity in candela
  lightColor: vec4f,       // rgb with unit luminance
  planes: array<vec4f, 6>, // camera frustum, inward
  lplanes: array<vec4f, 6>,// flashlight frustum, inward
  inSize: vec4f,           // internal resolution: w, h, 1/w, 1/h
  outSize: vec4f,          // output resolution: w, h, 1/w, 1/h
  jitter: vec4f,           // this frame's jitter in internal pixels, then last frame's
  params: vec4f,           // frame index, hdr output, display peak (1 = sdr white), shadow taps
  params2: vec4f,          // dt, lowest adapting luminance, exposure key, reset (1 history and exposure, 2 exposure only)
  skyRot: mat3x3f,         // sky to world rotation
  sky: vec4f,              // sky time in seconds, twinkle amount, hydrogen-alpha sensitivity, cube mip for one pixel
  skyB: vec4f,             // star gaussian sigma in internal pixels, solid angle of one internal pixel, streak width scale
}

struct Instance {
  pos: vec3f,     // terrain: chunk corner
  scale: f32,     // terrain: chunk side
  rot: vec4f,     // quaternion; terrain: min height, max height
  albedo: vec3f,
  rough: f32,
  kind: u32,      // draw slot, or KIND_TERRAIN
  metal: f32,
  extra: vec2f,
}

const PI: f32 = 3.14159265;

fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

fn qrot(q: vec4f, v: vec3f) -> vec3f { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

// octahedral normal packing
fn octEncode(n: vec3f) -> vec2f {
  let p = n.xz / (abs(n.x) + abs(n.y) + abs(n.z));
  let w = (1.0 - abs(p.yx)) * select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0));
  return select(w, p, n.y >= 0.0);
}
fn octDecode(e: vec2f) -> vec3f {
  var n = vec3f(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  let t = max(-n.y, 0.0);
  n.x += select(t, -t, n.x >= 0.0);
  n.z += select(t, -t, n.z >= 0.0);
  return normalize(n);
}

// interleaved gradient noise, animated over 64 frames
fn ign(p: vec2f, frame: f32) -> f32 {
  let q = p + 5.588238 * (frame % 64.0);
  return fract(52.9829189 * fract(dot(q, vec2f(0.06711056, 0.00583715))));
}

fn hash21(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}
