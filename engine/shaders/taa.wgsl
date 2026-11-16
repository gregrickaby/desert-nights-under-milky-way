//#include common.wgsl
// temporal anti-aliasing and upscaling. runs at the output resolution: each output pixel reconstructs the
// current frame from the nearest jittered internal samples, reprojects the history with the motion of the
// closest surface, clips it to the neighbourhood and blends. colours are weighted by 1 / (1 + luma) so
// bright samples don't dominate.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var cur: texture_2d<f32>;
@group(0) @binding(2) var depth: texture_depth_2d;
@group(0) @binding(3) var motion: texture_2d<f32>;
@group(0) @binding(4) var hist: texture_2d<f32>;
@group(0) @binding(5) var lin: sampler;
@group(0) @binding(6) var<storage, read> expo: array<f32>;
@group(0) @binding(7) var outHist: texture_storage_2d<rgba16float, write>;

fn toYCoCg(c: vec3f) -> vec3f {
  return vec3f(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b);
}
fn fromYCoCg(c: vec3f) -> vec3f {
  return vec3f(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z);
}
fn tmw(c: vec3f) -> vec3f { return c / (1.0 + luma(c)); }
fn tmwInv(c: vec3f) -> vec3f { return c / max(1.0 - luma(c), 1e-4); }

// catmull-rom history in 5 bilinear taps
fn histSample(uv: vec2f) -> vec3f {
  let size = F.outSize.xy;
  let sp = uv * size;
  let tc = floor(sp - 0.5) + 0.5;
  let f = sp - tc;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let t0 = (tc - 1.0) * F.outSize.zw;
  let t3 = (tc + 2.0) * F.outSize.zw;
  let t12 = (tc + w2 / w12) * F.outSize.zw;
  var c = textureSampleLevel(hist, lin, vec2f(t12.x, t0.y), 0.0).rgb * (w12.x * w0.y);
  c += textureSampleLevel(hist, lin, vec2f(t0.x, t12.y), 0.0).rgb * (w0.x * w12.y);
  c += textureSampleLevel(hist, lin, t12, 0.0).rgb * (w12.x * w12.y);
  c += textureSampleLevel(hist, lin, vec2f(t3.x, t12.y), 0.0).rgb * (w3.x * w12.y);
  c += textureSampleLevel(hist, lin, vec2f(t12.x, t3.y), 0.0).rgb * (w12.x * w3.y);
  let w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(c / w, vec3f(0.0));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= vec2u(F.outSize.xy))) { return; }
  let uv = (vec2f(g.xy) + 0.5) * F.outSize.zw;
  let isz = vec2i(F.inSize.xy);
  let jit = F.jitter.xy;
  // position of this output pixel in internal pixels; sample j sits at j + 0.5 - jitter
  let q = uv * F.inSize.xy;
  let j0 = vec2i(floor(q + jit));
  var sum = vec3f(0.0);
  var wsum = 0.0;
  var wmax = 0.0;
  var m1 = vec3f(0.0);
  var m2 = vec3f(0.0);
  var best = -1.0;
  var bestP = clamp(j0, vec2i(0), isz - 1);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let j = j0 + vec2i(x, y);
      let jc = clamp(j, vec2i(0), isz - 1);
      let c = tmw(textureLoad(cur, jc, 0).rgb);
      let d = vec2f(j) + 0.5 - jit - q;
      // blackman-harris approximated by a gaussian, in internal pixels
      let w = exp(-2.29 * dot(d, d));
      sum += c * w;
      wsum += w;
      wmax = max(wmax, w);
      let yc = toYCoCg(c);
      m1 += yc;
      m2 += yc * yc;
      // reversed z: the closest surface has the largest depth
      let z = textureLoad(depth, jc, 0);
      if (z > best) { best = z; bestP = jc; }
    }
  }
  let curC = sum / max(wsum, 1e-5);
  let mean = m1 / 9.0;
  let sigma = sqrt(max(m2 / 9.0 - mean * mean, vec3f(0.0)));
  var mv = textureLoad(motion, bestP, 0).xy;
  if (best <= 0.0) {
    // sky everywhere around: it has no motion vector, so move the view direction through this pixel with the camera
    let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let qn = F.invViewProj * vec4f(ndc, 1.0, 1.0);
    let dir = vec4f(qn.xyz / qn.w - F.camPos.xyz, 0.0);
    let cc = F.viewProjNoJit * dir;
    let cp = F.prevViewProj * dir;
    if (cc.w > 0.0 && cp.w > 0.0) { mv = (cc.xy / cc.w - cp.xy / cp.w) * vec2f(0.5, -0.5); }
  }
  let puv = uv - mv;
  var outC = curC;
  let reset = (F.params2.w > 0.5 && F.params2.w < 1.5) || F.params2.w > 2.5 || any(puv < vec2f(0.0)) || any(puv > vec2f(1.0));
  if (!reset) {
    // history was pre-exposed with last frame's exposure
    let h = tmw(histSample(puv) * (expo[0] / max(expo[1], 1e-12)));
    // clip the history towards the neighbourhood mean
    let hy = toYCoCg(h);
    let ext = sigma * 1.25 + vec3f(1e-6);
    let dv = hy - mean;
    let t = max(max(abs(dv.x) / ext.x, abs(dv.y) / ext.y), max(abs(dv.z) / ext.z, 1.0));
    let hc = fromYCoCg(mean + dv / t);
    // trust the current frame more when one of its samples lands close to this pixel
    let alpha = clamp(0.1 * wmax, 0.03, 0.1);
    outC = mix(hc, curC, alpha);
  }
  var o = tmwInv(outC);
  if (any(o != o)) { o = vec3f(0.0); }
  textureStore(outHist, vec2i(g.xy), vec4f(o, 1.0));
}
