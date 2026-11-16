//#include common.wgsl
//#include wind.wgsl
// grass and brush tufts, built in the vertex shader from one instance per tuft on the ground, with the same
// rows of three vertices (edge, fold, edge) as the joshua leaves. extra.x picks the kind: 0 is a bunchgrass of
// dry, arching blades from a tight base, 1 a low twiggy shrub of stiff grey stems with short side twigs. the
// whole tuft bends with the shared wind by height, so twigs stay on their stems. a blade is never narrower than
// a pixel; thinner ones are dithered by the fraction of the pixel they cover, and far tufts dither away before
// the cull pass drops them.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> inst: array<Instance>;
@group(0) @binding(2) var<storage, read> vis: array<u32>;

// shadow map side in texels, for the blades' width as the flashlight sees them
override SHADOW_SIZE: f32 = 2048.0;

const OFF: vec4f = vec4f(9.0, 9.0, 0.0, 1.0);
// blade and stem widths at the base, metres
const GRASS_W: f32 = 0.0035;
const STEM_W: f32 = 0.005;
// grass: bleached straw, grey old blades and a few with green left at the base; brush: grey to dark bark
const STRAW: vec3f = vec3f(0.34, 0.28, 0.18);
const GREY: vec3f = vec3f(0.22, 0.20, 0.17);
const GREEN: vec3f = vec3f(0.13, 0.15, 0.08);
const BARK_A: vec3f = vec3f(0.17, 0.16, 0.14);
const BARK_B: vec3f = vec3f(0.08, 0.07, 0.06);
// a brush stem every this many blades; the ones between are its twigs
const TWIGS: u32 = 3u;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn unit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }

struct Blade {
  base: vec3f,
  d: vec3f,       // unit, base to tip
  s: vec3f,       // across the blade
  u: vec3f,       // the blade's face
  len: f32,
  w: f32,         // base width, widened at lower densities
  droop: f32,     // how far the tip sags, in blade lengths
  alb: vec3f,
  rough: f32,
  phase: f32,     // wind phase: per blade for grass, per tuft for brush
}

// a brush stem k of tuft id: base, direction and length
fn stem(I: Instance, id: u32, k: u32, b: ptr<function, Blade>) {
  let h0 = pcg(id * 7919u + k * 31u + 11u);
  let h1 = pcg(h0);
  let h2 = pcg(h1);
  let az = unit(h0) * 6.2831853;
  let r = vec3f(cos(az), 0.0, sin(az));
  let th = 0.15 + 1.0 * sqrt(unit(h1));
  (*b).base = I.pos + r * (0.06 * I.scale * unit(h2)) - vec3f(0.0, 0.02, 0.0);
  (*b).d = normalize(vec3f(0.0, cos(th), 0.0) + r * sin(th));
  (*b).len = I.scale * (0.6 + 0.45 * unit(pcg(h2))) / (0.6 + 0.4 * cos(th));
}

// blade q of tuft I (instance id) at density level lod
fn bladeAt(I: Instance, id: u32, lod: u32, q: u32) -> Blade {
  var o: Blade;
  let nFull = GRASS_N.x;
  let n = GRASS_N[lod];
  let j = q * nFull / n;
  let h0 = pcg(id * 7919u + j * 31u + 5u);
  let h1 = pcg(h0);
  let h2 = pcg(h1);
  let h3 = pcg(h2);
  let widen = f32(nFull) / f32(n);
  if (I.extra.x < 0.5) {
    // bunchgrass: a tight base, inner blades upright, outer ones leaning out and arching over
    let f = unit(h0);
    let az = unit(h1) * 6.2831853;
    let r = vec3f(cos(az), 0.0, sin(az));
    let th = 0.08 + 0.95 * f * f + 0.1 * unit(h3);
    o.base = I.pos + r * (0.05 * I.scale * sqrt(f)) - vec3f(0.0, 0.02, 0.0);
    o.d = normalize(vec3f(0.0, cos(th), 0.0) + r * sin(th));
    o.len = I.scale * (0.45 + 0.55 * unit(h2)) * (1.0 - 0.3 * f);
    o.droop = 0.1 + 0.45 * f;
    let c = unit(h3);
    o.alb = select(mix(STRAW, GREY, unit(pcg(h3))), GREEN, c > 0.9) * I.albedo.rgb * (0.85 + 0.3 * unit(pcg(h3 + 1u)));
    o.rough = 0.7;
    o.w = GRASS_W * widen;
    o.phase = unit(h2 + 9u);
  } else {
    // brush: stems from the base, and twigs off each stem between a third and nine tenths of the way up
    let k = j - j % TWIGS;
    stem(I, id, k, &o);
    if (j % TWIGS != 0u) {
      let tb = 0.3 + 0.6 * unit(h0);
      let az = unit(h1) * 6.2831853;
      let r = vec3f(cos(az), 0.0, sin(az));
      o.base = o.base + o.d * (o.len * tb);
      o.d = normalize(o.d + r * 0.9 + vec3f(0.0, 0.25, 0.0));
      o.len = o.len * (0.2 + 0.25 * unit(h2)) * (1.2 - tb);
    }
    o.droop = -0.05;
    o.alb = mix(BARK_A, BARK_B, unit(pcg(id * 13u + k))) * I.albedo.rgb;
    o.rough = 0.85;
    o.w = STEM_W * widen * select(1.0, 0.6, j % TWIGS != 0u);
    o.phase = I.extra.y;
  }
  let s0 = normalize(cross(o.d, vec3f(0.0, 1.0, 0.0)) + vec3f(1e-4, 0.0, 0.0));
  let tw = (unit(h3 + 7u) - 0.5) * 1.2;
  let u0 = cross(s0, o.d);
  o.s = s0 * cos(tw) + u0 * sin(tw);
  o.u = cross(o.s, o.d);
  return o;
}

struct Pt { p: vec3f, prev: vec3f, n: vec3f, t: f32, cov: f32 }

// vertex lv of blade B at level lod, widened to at least px metres per metre of distance from eye; the tuft
// bends with the wind by the square of the height above its base
fn bladePoint(I: Instance, id: u32, B: Blade, lod: u32, lv: u32, eye: vec3f, px: f32, time: f32, dt: f32) -> Pt {
  var o: Pt;
  let R = LEAF_ROWS[lod];
  let row = (lv % (3u * R)) / 3u;
  let col = lv % 3u;
  o.t = f32(row) / f32(R - 1u);
  let t = o.t;
  let w = B.w * pow(1.0 - t, 0.6) * (0.8 + 0.2 * smoothstep(0.0, 0.2, t));
  let along = B.base + B.d * (B.len * t) - vec3f(0.0, B.droop * B.len * t * t, 0.0);
  let dist = distance(along, eye);
  let ww = max(w, px * dist);
  // fade out by dither before the cull pass drops the tuft
  o.cov = w / ww * (1.0 - smoothstep(GRASS_FAR * 0.7, GRASS_FAR, dist));
  let side = f32(col) - 1.0;
  let keel = select(0.0, 0.25 * ww, col == 1u);
  let local = B.s * (side * 0.5 * ww) - B.u * keel;
  let p = along + local;
  let hy = max(p.y - I.pos.y, 0.0);
  let bend = hy * hy / max(I.scale, 0.1);
  // grass blades sway on their own; a shrub moves as one and bends less
  let stiff = select(0.45, 2.5, I.extra.x > 0.5);
  o.p = p + windBend(I.pos, B.phase, time, stiff) * bend;
  o.prev = p + windBend(I.pos, B.phase, time - dt, stiff) * bend;
  o.n = normalize(B.u * 0.5 - B.s * (side * 0.35));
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
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> LV {
  var o: LV;
  o.pos = OFF;
  let lod = vi >> 20u;
  let lv = vi & 0xfffffu;
  let id = vis[ii];
  let I = inst[id];
  let B = bladeAt(I, id, lod, lv / (3u * LEAF_ROWS[lod]));
  let P = bladePoint(I, id, B, lod, lv, F.camPos.xyz, 0.9 * sqrt(F.skyB.y), F.camPos.w, F.params2.x);
  o.pos = F.viewProj * vec4f(P.p, 1.0);
  o.wp = P.p;
  o.prev = P.prev;
  o.n = P.n;
  o.alb = vec4f(B.alb, B.rough);
  o.t = P.t;
  o.cov = P.cov;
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
  // darker down in the tuft, where the litter and the ground's shade are
  let alb = i.alb.rgb * (0.6 + 0.4 * smoothstep(0.0, 0.35, i.t));
  let c = F.viewProjNoJit * vec4f(i.wp, 1.0);
  let p = F.prevViewProj * vec4f(i.prev, 1.0);
  let uc = c.xy / c.w * vec2f(0.5, -0.5) + 0.5;
  let up = p.xy / p.w * vec2f(0.5, -0.5) + 0.5;
  var o: GOut;
  o.albedo = vec4f(alb, 0.0);
  // flag 2: thin, lets light through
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
  let B = bladeAt(I, id, lod, lv / (3u * LEAF_ROWS[lod]));
  // one shadow texel across, in radians
  let P = bladePoint(I, id, B, lod, lv, F.lightPos.xyz, 2.0 * tan(0.66) / SHADOW_SIZE, F.camPos.w, 0.0);
  o.pos = F.lightViewProj * vec4f(P.p, 1.0);
  o.cov = P.cov;
  return o;
}

@fragment
fn fsShadow(i: SV) {
  if (i.cov < ign(i.pos.xy, F.params.x)) { discard; }
}
