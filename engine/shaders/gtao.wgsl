//#include common.wgsl
// ground-truth ambient occlusion (jimenez et al. 2016). for a few screen-space slices through each pixel it finds
// the highest horizon on both sides within a world radius and integrates the cosine-weighted visible arc against
// the normal projected into the slice. the slices rotate per pixel and per frame; the light pass blurs a 3x3
// neighbourhood and the temporal filter averages the rest. writes visibility and the view distance.

override SLICES: u32 = 2u;
override STEPS: u32 = 6u;
// occlusion radius in metres, and the camera near plane
const RADIUS: f32 = 1.2;
const NEAR: f32 = 0.05;
const HALF_PI: f32 = 1.5707963;

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var gNormal: texture_2d<f32>;
@group(0) @binding(2) var gDepth: texture_depth_2d;
@group(0) @binding(3) var outAo: texture_storage_2d<rgba16float, write>;

// world position of an internal pixel centre at a reversed-z depth
fn worldAt(pc: vec2f, d: f32) -> vec3f {
  let uv = pc * F.inSize.zw;
  let q = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
  return q.xyz / q.w;
}

// arc of the cosine lobe between the normal angle n and a horizon angle h
fn arc(h: f32, n: f32, cosN: f32, sinN: f32) -> f32 {
  return 0.25 * (cosN + 2.0 * h * sinN - cos(2.0 * h - n));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= vec2u(F.inSize.xy))) { return; }
  let p = vec2i(g.xy);
  let d = textureLoad(gDepth, p, 0);
  if (d <= 0.0) { textureStore(outAo, p, vec4f(1.0, 1e4, 0.0, 0.0)); return; }
  let viewW = NEAR / d;
  let pc = vec2f(g.xy) + 0.5;
  let P = worldAt(pc, d);
  let N = octDecode(textureLoad(gNormal, p, 0).xy);
  let V = normalize(F.camPos.xyz - P);

  // camera right and up from half-screen offsets on the plane one metre ahead; their lengths are the
  // half-extents of the view there, so they also give pixels per metre
  let mid = F.inSize.xy * 0.5;
  let c0 = worldAt(mid, NEAR);
  let rx = worldAt(mid + vec2f(mid.x, 0.0), NEAR) - c0;
  let uy = worldAt(mid - vec2f(0.0, mid.y), NEAR) - c0;
  let right = normalize(rx);
  let up = normalize(uy);
  let pxPerM = mid.y / (length(uy) * viewW);
  let rPx = min(RADIUS * pxPerM, F.inSize.y * 0.25);
  if (rPx < 1.5) { textureStore(outAo, p, vec4f(1.0, viewW, 0.0, 0.0)); return; }

  let isz = vec2i(F.inSize.xy);
  let n0 = ign(pc, F.params.x);
  let n1 = ign(pc.yx + vec2f(19.0, 47.0), F.params.x);
  var vis = 0.0;
  for (var s = 0u; s < SLICES; s++) {
    let phi = (f32(s) + n0) * PI / f32(SLICES);
    // screen direction in pixels (y down) and the same direction in the world
    let dir = vec2f(cos(phi), sin(phi));
    let dW = right * dir.x - up * dir.y;
    let ortho = normalize(dW - dot(dW, V) * V);
    let axis = cross(ortho, V);
    let projN = N - axis * dot(N, axis);
    let pl = length(projN);
    let cosN = clamp(dot(projN, V) / max(pl, 1e-4), -1.0, 1.0);
    let n = sign(dot(ortho, projN)) * acos(cosN);
    let sinN = sin(n);
    var h = vec2f(0.0);
    for (var side = 0u; side < 2u; side++) {
      let sd = select(-1.0, 1.0, side == 1u);
      // the lowest horizon is the tangent plane of the normal on that side
      let low = cos(n + sd * HALF_PI);
      var hc = low;
      for (var k = 0u; k < STEPS; k++) {
        let t = (f32(k) + n1) / f32(STEPS);
        let off = max(1.0, t * t * rPx);
        let ip = vec2i(floor(pc + sd * dir * off));
        if (any(ip < vec2i(0)) || any(ip >= isz)) { break; }
        let sdp = textureLoad(gDepth, ip, 0);
        if (sdp <= 0.0) { continue; }
        let delta = worldAt(vec2f(ip) + 0.5, sdp) - P;
        let l = length(delta);
        let c = dot(delta, V) / max(l, 1e-5);
        let fall = clamp((RADIUS - l) / (0.6 * RADIUS), 0.0, 1.0);
        hc = max(hc, mix(low, c, fall));
      }
      let a = sd * acos(clamp(hc, -1.0, 1.0));
      h[side] = n + clamp(a - n, -HALF_PI, HALF_PI);
    }
    vis += pl * (arc(h.x, n, cosN, sinN) + arc(h.y, n, cosN, sinN));
  }
  vis = clamp(vis / f32(SLICES), 0.0, 1.0);
  textureStore(outAo, p, vec4f(vis, viewW, 0.0, 0.0));
}
