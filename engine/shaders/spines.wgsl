//#include lighting.wgsl
// cholla spines: thin translucent cones growing from each joint's areoles, drawn after lighting as ribbons that
// face the eye. a ribbon is never narrower than a pixel; when the spine is thinner its opacity drops to the
// fraction of the pixel it covers, so the total light stays right at any distance and the temporal filter sees
// a steady shape. shading runs per vertex: a spine is a pixel or two wide, and its light hardly changes along it.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> inst: array<Instance>;
@group(0) @binding(2) var<storage, read> vis: array<u32>;
@group(0) @binding(3) var<storage, read> areoles: array<vec4f>;
@group(0) @binding(4) var<storage, read> expo: array<f32>;
@group(0) @binding(5) var shadowMap: texture_depth_2d;
@group(0) @binding(6) var shadowSmp: sampler_comparison;
@group(0) @binding(7) var<storage, read> skySh: array<vec4f, 9>;

// shadow map side in texels, for the spines' width as the flashlight sees them
override SHADOW_SIZE: f32 = 2048.0;

// base and tip radius, metres at joint scale 1
const R_BASE: f32 = 0.0005;
const R_TIP: f32 = 0.00008;
// spine colour, fresh straw-cream and old grey-brown
const GOLD: vec3f = vec3f(0.56, 0.54, 0.30);
const DEAD: vec3f = vec3f(0.10, 0.08, 0.06);
// absorption tint for light passing through a spine once
const TINT: vec3f = vec3f(0.94, 0.90, 0.62);
const OFF: vec4f = vec4f(9.0, 9.0, 0.0, 1.0);

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn unit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }

struct Spine {
  base: vec3f,
  dir: vec3f,     // unit, base to tip
  len: f32,
  rad: f32,       // base radius, widened at lower densities to keep the same cover
  nrm: vec3f,     // the areole's outward normal
  age: f32,
  ok: bool,
}

// spine number q of the joint instance in visible slot ii, at density level lod
fn spineAt(ii: u32, lod: u32, q: u32) -> Spine {
  var s: Spine;
  let perA = select(select(1u, 3u, lod == 1u), SPA, lod == 0u);
  let a = q / perA;
  let k = q % perA;
  // the lower densities keep a spread-out subset of the full set
  let kf = k * SPA / perA;
  let id = vis[ii];
  let I = inst[id];
  let v = I.kind - JOINT0;
  let A = areoles[(v * MAXA + a) * 2u];
  s.ok = A.w > 0.5;
  // past the joint's real areoles: skip the rest
  if (!s.ok) { return s; }
  let B = areoles[(v * MAXA + a) * 2u + 1u];
  let h0 = pcg(id * 1931u + a * 131u + kf * 7u + 17u);
  let h1 = pcg(h0);
  let h2 = pcg(h1);
  // direction inside a cone around the areole normal, the first spine near its centre, all bent a little up the joint
  let n = B.xyz;
  let t1 = normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.y) < 0.9)));
  let t2 = cross(n, t1);
  let cmax = select(cos(1.4), cos(0.17), kf == 0u);
  let ct = mix(1.0, cmax, unit(h0));
  let st = sqrt(max(1.0 - ct * ct, 0.0));
  let ps = unit(h1) * 6.2831853;
  let dj = normalize(n * ct + (t1 * cos(ps) + t2 * sin(ps)) * st + vec3f(0.0, 0.3, 0.0));
  s.base = I.pos + qrot(I.rot, A.xyz * I.scale);
  s.dir = qrot(I.rot, dj);
  s.nrm = qrot(I.rot, n);
  s.len = (0.011 + 0.014 * unit(h2)) * select(1.0, 1.15, kf == 0u) * I.scale;
  s.rad = R_BASE * I.scale * f32(SPA) / f32(perA);
  s.age = clamp(I.extra.x + 0.25 * (unit(pcg(h2)) - 0.5), 0.0, 1.0);
  // the oldest spines on the trunk have mostly broken off
  s.ok = s.ok && unit(pcg(h2 + 1u)) > I.extra.x * 0.55;
  return s;
}

// a corner of a spine's ribbon, one of 4 shared by its two triangles: t along it, side -1 or 1 across, widened to at least px metres
struct Corner { p: vec3f, y: f32, cov: f32, t: f32 }
fn corner(s: Spine, c: u32, eye: vec3f, pxPerM: f32) -> Corner {
  // corner c: bit 0 is t, bit 1 the side
  var o: Corner;
  o.t = f32(c & 1u);
  o.y = f32(c >> 1u) * 2.0 - 1.0;
  let p = s.base + s.dir * (s.len * o.t);
  let e = eye - p;
  let side = normalize(cross(s.dir, e) + vec3f(1e-7, 0.0, 0.0));
  let r = mix(s.rad, s.rad * (R_TIP / R_BASE), o.t);
  let w = max(r, 0.75 * length(e) * pxPerM);
  o.cov = r / w;
  o.p = p + side * (w * o.y);
  return o;
}

// gaussian lobe
fn lobe(x: f32, b: f32) -> f32 { return exp(-x * x / (2.0 * b * b)) / (2.5066283 * b); }

// light leaving a spine with tangent tg towards v from a light from l carrying illuminance E: a diffuse
// cylinder plus the three marschner lobes (reflection, transmission, internal reflection) after karis 2016
fn spineBsdf(tg: vec3f, v: vec3f, l: vec3f, alb: vec3f, age: f32) -> vec3f {
  let si = dot(l, tg);
  let so = dot(v, tg);
  let lp = l - tg * si;
  let vp = v - tg * so;
  let cphi = dot(lp, vp) * inverseSqrt(max(dot(lp, lp) * dot(vp, vp), 1e-8));
  let cti = sqrt(max(1.0 - si * si, 0.0));
  let sh = si + so;
  let fr = 0.04 + 0.96 * pow(1.0 - sqrt(clamp(0.5 + 0.5 * dot(l, v), 0.0, 1.0)), 5.0);
  let r = lobe(sh + 0.1, 0.12) * 0.25 * sqrt(clamp(0.5 + 0.5 * cphi, 0.0, 1.0)) * fr;
  // dead spines have lost their translucency
  let tint = mix(TINT, vec3f(0.2), age);
  // transmission loses two fresnel crossings, internal reflection also the reflection off the far wall
  let tt = lobe(sh - 0.05, 0.06) * exp(-3.65 * cphi - 3.98) * tint * 0.92;
  let trt = lobe(sh - 0.15, 0.24) * exp(17.0 * cphi - 16.78) * tint * tint * 0.04;
  let diff = alb / PI * cti * 0.7;
  return diff + (vec3f(r) + tt + trt) * cti;
}

struct SV {
  @builtin(position) pos: vec4f,
  @location(0) col: vec3f,
  @location(1) y: f32,
  @location(2) cov: f32,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SV {
  var o: SV;
  o.pos = OFF;
  let lv = vi & 0xfffffu;
  let s = spineAt(ii, vi >> 20u, lv / 4u);
  if (!s.ok) { return o; }
  let eye = F.camPos.xyz;
  let dist = distance(s.base, eye);
  let c = corner(s, lv % 4u, eye, sqrt(F.skyB.y));
  // the last density level thins out to nothing over its far end
  let fade = 1.0 - smoothstep(CHOLLA_SPINE_LOD.z * 0.8, CHOLLA_SPINE_LOD.z, dist);
  let alb = mix(GOLD, DEAD, s.age);
  let v = normalize(eye - c.p);
  // sky light, dimmer deeper in the spine mat near the stem
  var L = alb / PI * skyIrradiance(normalize(s.nrm + s.dir)) * mix(0.35, 1.0, c.t);
  if (F.lightPos.w > 0.5) {
    let tl = F.lightPos.xyz - c.p;
    let d2 = max(dot(tl, tl), 1e-4);
    let l = tl * inverseSqrt(d2);
    let I = F.lightDir.w * beamProfile(dot(-l, F.lightDir.xyz));
    if (I > 1e-3) {
      let sh = flashShadow(c.p + l * (0.006 + 0.002 * sqrt(d2)), 1, vec2f(f32(ii), f32(lv)));
      L += spineBsdf(s.dir, v, l, alb, s.age) * (I / d2) * sh * F.lightColor.rgb;
    }
  }
  o.col = min(L * expo[0], vec3f(60000.0));
  o.cov = c.cov * fade;
  o.y = c.y;
  o.pos = F.viewProj * vec4f(c.p, 1.0);
  return o;
}

@fragment
fn fs(i: SV) -> @location(0) vec4f {
  // a cylinder's cover across its width, averaging 1 over the ribbon
  let a = min(1.0, i.cov * 1.5 * (1.0 - i.y * i.y));
  return vec4f(i.col * a, a);
}

struct ShV {
  @builtin(position) pos: vec4f,
  @location(0) y: f32,
  @location(1) cov: f32,
}

@vertex
fn vsShadow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> ShV {
  var o: ShV;
  o.pos = OFF;
  let lv = vi & 0xfffffu;
  let s = spineAt(ii, vi >> 20u, lv / 4u);
  if (!s.ok) { return o; }
  // one shadow texel across, in radians
  let c = corner(s, lv % 4u, F.lightPos.xyz, 2.0 * tan(0.66) / SHADOW_SIZE);
  o.cov = c.cov;
  o.y = c.y;
  o.pos = F.lightViewProj * vec4f(c.p, 1.0);
  return o;
}

@fragment
fn fsShadow(i: ShV) {
  // stochastic cover; the shadow filter and the temporal filter average it out
  let a = min(1.0, i.cov * 1.5 * (1.0 - i.y * i.y));
  if (a < ign(i.pos.xy, F.params.x)) { discard; }
}
