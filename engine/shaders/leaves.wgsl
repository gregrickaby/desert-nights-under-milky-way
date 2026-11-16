//#include common.wgsl
//#include wind.wgsl
// joshua tree leaf rosettes, built in the vertex shader from one instance per branch tip: live leaves in a
// golden-angle spiral, the young ones upright in the centre and the old ones spread out and drooping, then a
// skirt of dead leaves hanging back down the branch. each leaf is a v-folded blade, rows of three vertices
// (edge, fold, edge) along it, that sways in the wind. a leaf is never narrower than a pixel; thinner ones are
// dithered by the fraction of the pixel they cover, which the temporal filter averages out. lower densities
// keep a spread-out subset of the leaves, widened to the same cover.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> inst: array<Instance>;
@group(0) @binding(2) var<storage, read> vis: array<u32>;

// shadow map side in texels, for the leaves' width as the flashlight sees them
override SHADOW_SIZE: f32 = 2048.0;

const OFF: vec4f = vec4f(9.0, 9.0, 0.0, 1.0);
const GOLDEN: f32 = 2.3999632;
// share of the leaves that are alive, and a live leaf's width at the base, metres
const LIVE_FRAC: f32 = 0.4;
const LEAF_W: f32 = 0.012;
// live leaves dull blue-green to yellow-green with dry brown spine tips; dead ones straw-grey to dark
const LIVE_A: vec3f = vec3f(0.11, 0.17, 0.07);
const LIVE_B: vec3f = vec3f(0.17, 0.21, 0.06);
const TIP: vec3f = vec3f(0.24, 0.17, 0.09);
const DEAD_A: vec3f = vec3f(0.22, 0.18, 0.13);
const DEAD_B: vec3f = vec3f(0.14, 0.12, 0.10);

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn unit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }

struct Leaf {
  base: vec3f,
  d: vec3f,       // unit, base to tip
  s: vec3f,       // across the blade
  u: vec3f,       // the blade's upper face
  len: f32,
  w: f32,         // base width, widened at lower densities
  droop: f32,     // how far the tip sags, in leaf lengths
  stiff: f32,
  phase: f32,
  alb: vec3f,
  rough: f32,
  live: f32,
}

// leaf q of the rosette I (instance id) at density level lod
fn leafAt(I: Instance, id: u32, lod: u32, q: u32) -> Leaf {
  var o: Leaf;
  let nFull = LEAF_N.x;
  let n = LEAF_N[lod];
  let j = q * nFull / n;
  // a skirt at a fork (negative shag) is all dead leaves
  let skirt = I.extra.x < 0.0;
  let shag = abs(I.extra.x);
  let nLive = select(u32(f32(nFull) * LIVE_FRAC), 0u, skirt);
  let h0 = pcg(id * 7919u + j * 31u + 5u);
  let h1 = pcg(h0);
  let h2 = pcg(h1);
  let ax = qrot(I.rot, vec3f(0.0, 1.0, 0.0));
  let t1 = qrot(I.rot, vec3f(1.0, 0.0, 0.0));
  let t2 = qrot(I.rot, vec3f(0.0, 0.0, 1.0));
  let size = I.scale;
  // metal carries the branch radius; extra the shag length (negative on a skirt) and a seed
  let rad = I.metal;
  var radial: vec3f;
  if (j < nLive) {
    let f = (f32(j) + 0.5) / f32(nLive);
    let az = f32(j) * GOLDEN + I.extra.y * 6.2831853;
    radial = cos(az) * t1 + sin(az) * t2;
    let th = 0.08 + 1.85 * sqrt(f) + 0.15 * (unit(h0) - 0.5);
    o.base = I.pos - ax * (0.1 * size * f) + radial * (rad * 0.7);
    o.d = normalize(ax * cos(th) + radial * sin(th));
    o.len = (0.2 + 0.12 * unit(h1)) * size * (0.75 + 0.25 * sqrt(f));
    o.droop = 0.12 * f * f;
    o.stiff = 1.0;
    o.alb = mix(LIVE_A, LIVE_B, unit(h2)) * (0.85 + 0.3 * unit(pcg(h2)));
    o.rough = 0.45;
    o.live = 1.0;
  } else {
    let f = (f32(j - nLive) + 0.5) / f32(nFull - nLive);
    let az = f32(j) * GOLDEN * 1.13 + I.extra.y * 3.1;
    radial = cos(az) * t1 + sin(az) * t2;
    // pressed back against the branch, flaring out a little at the bottom of the skirt
    let th = 3.14159265 - 0.25 - 0.45 * unit(h0) * (0.3 + f);
    o.base = I.pos - ax * (select(0.1 * size, 0.0, skirt) + shag * f) + radial * rad;
    o.d = normalize(ax * cos(th) + radial * sin(th));
    o.len = (0.2 + 0.12 * unit(h1)) * size;
    o.droop = 0.02;
    o.stiff = 0.6;
    o.alb = mix(DEAD_A, DEAD_B, unit(h2) * unit(h2));
    o.rough = 0.8;
    o.live = 0.0;
  }
  // a little twist about the leaf
  let tw = (unit(pcg(h1 + 3u)) - 0.5) * 0.8;
  let s0 = normalize(cross(o.d, radial) + ax * 1e-4);
  let u0 = cross(s0, o.d);
  o.s = s0 * cos(tw) + u0 * sin(tw);
  o.u = cross(o.s, o.d);
  o.w = LEAF_W * size * f32(nFull) / f32(n) * select(1.1, 1.0, j < nLive);
  o.phase = unit(h2 + 9u);
  return o;
}

struct Pt { p: vec3f, prev: vec3f, n: vec3f, t: f32, cov: f32 }

// vertex lv of leaf L at level lod: rows along it, edge-fold-edge across, widened to at least px metres per
// metre of distance from eye
fn leafPoint(L: Leaf, lod: u32, lv: u32, eye: vec3f, px: f32, time: f32, dt: f32) -> Pt {
  var o: Pt;
  let R = LEAF_ROWS[lod];
  let row = (lv % (3u * R)) / 3u;
  let col = lv % 3u;
  o.t = f32(row) / f32(R - 1u);
  let t = o.t;
  // stiff blade: widest just above the base, a long taper to the spine at the tip
  let w = L.w * pow(1.0 - t, 0.75) * (0.75 + 0.25 * smoothstep(0.0, 0.15, t));
  let along = L.base + L.d * (L.len * t) - vec3f(0.0, L.droop * L.len * t * t, 0.0);
  let ww = max(w, px * distance(along, eye));
  o.cov = w / ww;
  let side = f32(col) - 1.0;
  // the fold: the centre line sits below the edges, a keel under a shallow channel
  let keel = select(0.0, 0.3 * ww, col == 1u);
  let local = L.s * (side * 0.5 * ww) - L.u * keel;
  let bend = L.len * t * t;
  o.p = along + local + windBend(L.base, L.phase, time, L.stiff) * bend;
  o.prev = along + local + windBend(L.base, L.phase, time - dt, L.stiff) * bend;
  o.n = normalize(L.u * 0.5 - L.s * (side * 0.3));
  return o;
}

struct LV {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) prev: vec3f,
  @location(2) n: vec3f,
  @location(3) @interpolate(flat) alb: vec4f,
  @location(4) t: f32,
  @location(5) cov: f32,
  @location(6) @interpolate(flat) live: f32,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> LV {
  var o: LV;
  o.pos = OFF;
  let lod = vi >> 20u;
  let lv = vi & 0xfffffu;
  let id = vis[ii];
  let I = inst[id];
  let L = leafAt(I, id, lod, lv / (3u * LEAF_ROWS[lod]));
  let P = leafPoint(L, lod, lv, F.camPos.xyz, 0.9 * sqrt(F.skyB.y), F.camPos.w, F.params2.x);
  o.pos = F.viewProj * vec4f(P.p, 1.0);
  o.wp = P.p;
  o.prev = P.prev;
  o.n = P.n;
  o.alb = vec4f(L.alb, L.rough);
  o.t = P.t;
  o.cov = P.cov;
  o.live = L.live;
  return o;
}

struct GOut {
  @location(0) albedo: vec4f,
  @location(1) normal: vec4f,
  @location(2) motion: vec2f,
}

@fragment
fn fs(i: LV, @builtin(front_facing) ff: bool) -> GOut {
  if (i.cov < ign(i.pos.xy, F.params.x)) { discard; }
  let n = normalize(i.n) * select(-1.0, 1.0, ff);
  // live leaves dry to a brown spine over the last part of their length
  let alb = mix(i.alb.rgb, TIP, smoothstep(0.8, 0.97, i.t) * i.live);
  let c = F.viewProjNoJit * vec4f(i.wp, 1.0);
  let p = F.prevViewProj * vec4f(i.prev, 1.0);
  let uc = c.xy / c.w * vec2f(0.5, -0.5) + 0.5;
  let up = p.xy / p.w * vec2f(0.5, -0.5) + 0.5;
  var o: GOut;
  o.albedo = vec4f(alb, 0.0);
  // flag 2: a thin leaf that lets light through
  o.normal = vec4f(octEncode(n), i.alb.a, 2.0);
  o.motion = uc - up;
  return o;
}

struct SV {
  @builtin(position) pos: vec4f,
  @location(0) cov: f32,
}

@vertex
fn vsShadow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SV {
  var o: SV;
  let lod = vi >> 20u;
  let lv = vi & 0xfffffu;
  let id = vis[ii];
  let I = inst[id];
  let L = leafAt(I, id, lod, lv / (3u * LEAF_ROWS[lod]));
  // one shadow texel across, in radians
  let P = leafPoint(L, lod, lv, F.lightPos.xyz, 2.0 * tan(0.66) / SHADOW_SIZE, F.camPos.w, 0.0);
  o.pos = F.lightViewProj * vec4f(P.p, 1.0);
  o.cov = P.cov;
  return o;
}

@fragment
fn fsShadow(i: SV) {
  if (i.cov < ign(i.pos.xy, F.params.x)) { discard; }
}
