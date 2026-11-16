//#include common.wgsl
// automatic exposure like an adapting eye: a centre-weighted log-luminance histogram of the scene in absolute
// cd/m2, then a slow move towards key / metered luminance. it adapts quickly to light and slowly to dark, and never
// brightens a scene darker than the lowest adapting luminance, so night stays night.
// expo: [0] exposure for this frame, [1] last frame's, [2] average luminance

const BINS: u32 = 256u;
const LOG_MIN: f32 = -18.0;
const LOG_MAX: f32 = 10.0;
// where the 99th percentile may sit at most, in display white: low on the shoulder, so the brightest lit
// surface keeps its texture and colour the way a well-exposed flashlight photo does
const HIGHLIGHT: f32 = 0.65;

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> hist: array<atomic<u32>, 256>;
@group(0) @binding(3) var<storage, read> expoIn: array<f32>;

var<workgroup> lhist: array<atomic<u32>, 256>;

// every second pixel on each axis is enough for an average
@compute @workgroup_size(16, 16)
fn histogram(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) li: u32) {
  atomicStore(&lhist[li], 0u);
  workgroupBarrier();
  let p = g.xy * 2u;
  if (all(p < vec2u(F.inSize.xy))) {
    let Y = luma(textureLoad(hdr, vec2i(p), 0).rgb) / expoIn[0];
    var bin = 0u;
    if (Y > 1e-9) {
      bin = u32(clamp((log2(Y) - LOG_MIN) / (LOG_MAX - LOG_MIN) * 254.0 + 1.0, 1.0, 255.0));
    }
    let c = (vec2f(p) + 0.5) * F.inSize.zw - 0.5;
    let w = 1u + u32(3.0 * exp(-dot(c, c) * 8.0) + 0.5);
    atomicAdd(&lhist[bin], w);
  }
  workgroupBarrier();
  let n = atomicLoad(&lhist[li]);
  if (n > 0u) { atomicAdd(&hist[li], n); }
}

@group(0) @binding(4) var<storage, read_write> expo: array<f32>;

var<workgroup> wcnt: array<f32, 256>;

// meter on the brighter part of the frame, between the 60th and 97th percentile, the way a photographer
// exposes for the lit subject; the dark surround then falls to black instead of washing the subject out.
// highlight protection then keeps the 99th percentile under the top of the display's shoulder, so a subject
// in the flashlight's hotspot keeps its texture
@compute @workgroup_size(256)
fn adapt(@builtin(local_invocation_index) li: u32) {
  wcnt[li] = f32(atomicLoad(&hist[li]));
  atomicStore(&hist[li], 0u);
  workgroupBarrier();
  if (li == 0u) {
    var total = 0.0;
    for (var b = 0u; b < BINS; b++) { total += wcnt[b]; }
    let lo = total * 0.6;
    let hi = total * 0.97;
    var acc = 0.0;
    var sum = 0.0;
    var cnt = 0.0;
    var top = LOG_MIN;
    for (var b = 0u; b < BINS; b++) {
      let n = wcnt[b];
      // the part of this bin that falls inside the band
      let take = max(min(acc + n, hi) - max(acc, lo), 0.0);
      let lg = select(LOG_MIN, LOG_MIN + (f32(b) - 0.5) / 254.0 * (LOG_MAX - LOG_MIN), b > 0u);
      sum += take * lg;
      cnt += take;
      if (acc < total * 0.99 && acc + n >= total * 0.99) { top = lg; }
      acc += n;
    }
    let avg = exp2(sum / max(cnt, 1.0));
    let goal = min(F.params2.z / max(avg, F.params2.y), HIGHLIGHT / max(exp2(top), F.params2.y));
    let cur = expo[0];
    // brightening the image (going dark) is slower than darkening it (going bright), but quick enough that the
    // night comes back within a couple of seconds of the flashlight going off
    let tau = select(0.5, 0.9, goal > cur);
    var nxt = exp2(mix(log2(cur), log2(goal), 1.0 - exp(-F.params2.x / tau)));
    if (F.params2.w > 0.5 && F.params2.w < 2.5) { nxt = goal; }
    expo[1] = cur;
    expo[0] = nxt;
    expo[2] = avg;
  }
}
