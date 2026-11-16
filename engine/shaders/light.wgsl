//#include lighting.wgsl
// deferred lighting at the internal resolution, in physical units: luminance in cd/m2, multiplied by the
// exposure from last frame (pre-exposure) so the values stay inside half-float range.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var gAlbedo: texture_2d<f32>;
@group(0) @binding(2) var gNormal: texture_2d<f32>;
@group(0) @binding(3) var gDepth: texture_depth_2d;
@group(0) @binding(4) var shadowMap: texture_depth_2d;
@group(0) @binding(5) var shadowSmp: sampler_comparison;
@group(0) @binding(6) var<storage, read> expo: array<f32>;
@group(0) @binding(7) var outHdr: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var aoTex: texture_2d<f32>;
@group(0) @binding(9) var skyCube: texture_cube<f32>;
@group(0) @binding(10) var skySmp: sampler;
@group(0) @binding(11) var<storage, read> skySh: array<vec4f, 9>;

const NEAR: f32 = 0.05;
// eyeshine of every critter: the tapetum or retina's gain over a white diffuse surface, and the width of the
// cone it sends back round the beam, in 1 - cos; a flashlight held 0.4 m off the eye stays inside it past a metre
const EYESHINE: f32 = 6.0;
const EYESHINE_CONE: f32 = 0.03;
// share of the diffuse light a thin leaf passes through to its back face
const LEAF_TRANS: f32 = 0.3;
// true shows the ambient occlusion instead of the lit scene (?debug=ao)
override DEBUG_AO: bool = false;

// gtao visibility, blurred over 3x3 with weights that fall off across depth edges
fn ambientOcclusion(p: vec2i, viewW: f32) -> f32 {
  let hi = vec2i(F.inSize.xy) - 1;
  var sum = 0.0;
  var wsum = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let a = textureLoad(aoTex, clamp(p + vec2i(x, y), vec2i(0), hi), 0).xy;
      let w = exp(-abs(a.y - viewW) / (0.02 * viewW + 0.01));
      sum += a.x * w;
      wsum += w;
    }
  }
  return sum / wsum;
}

// light bouncing between nearby surfaces gives back part of what ao takes (jimenez et al. 2016)
fn multiBounce(v: f32, alb: vec3f) -> vec3f {
  let a = 2.0404 * alb - 0.3324;
  let b = -4.7951 * alb + 0.6417;
  let c = 2.7552 * alb + 0.6903;
  return max(vec3f(v), ((v * a + b) * v + c) * v);
}

// contact shadows: a short march towards the light through the depth buffer, for occluders smaller than a
// shadow map texel and the gap its bias leaves under objects
fn contactShadow(wp: vec3f, l: vec3f, n: vec3f, viewW: f32, px: vec2f) -> f32 {
  if (viewW > 40.0) { return 1.0; }
  let steps = 12;
  let len = clamp(0.03 * viewW, 0.05, 0.4);
  let start = wp + n * (0.002 + 0.001 * viewW);
  let j = ign(px + vec2f(7.0, 3.0), F.params.x);
  let isz = vec2i(F.inSize.xy);
  for (var k = 0; k < steps; k++) {
    let t = (f32(k) + j) / f32(steps);
    let c = F.viewProj * vec4f(start + l * (t * t * len), 1.0);
    if (c.w <= NEAR) { break; }
    let s = c.xy / c.w;
    let ip = vec2i(floor(vec2f(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5) * F.inSize.xy));
    if (any(ip < vec2i(0)) || any(ip >= isz)) { break; }
    let sd = textureLoad(gDepth, ip, 0);
    if (sd <= 0.0) { continue; }
    // how far the ray point lies behind the visible surface; occluders are assumed about 0.2 m thick
    let dz = c.w - NEAR / sd;
    if (dz > 0.003 + 0.004 * c.w && dz < 0.2) {
      return smoothstep(30.0, 40.0, viewW);
    }
  }
  return 1.0;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= vec2u(F.inSize.xy))) { return; }
  let p = vec2i(g.xy);
  let d = textureLoad(gDepth, p, 0);
  let uv = (vec2f(g.xy) + 0.5) * F.inSize.zw;
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let ex = expo[0];
  var L: vec3f;
  if (d <= 0.0) {
    // sky: the direction through this pixel, from a point on the near plane
    let q = F.invViewProj * vec4f(ndc, 1.0, 1.0);
    let dir = normalize(q.xyz / q.w - F.camPos.xyz);
    L = skyColor(dir, textureSampleLevel(skyCube, skySmp, skyDir(dir), F.sky.w));
  } else {
    let q = F.invViewProj * vec4f(ndc, d, 1.0);
    let wp = q.xyz / q.w;
    let alb = textureLoad(gAlbedo, p, 0);
    let nr = textureLoad(gNormal, p, 0);
    let n = octDecode(nr.xy);
    let rough = clamp(nr.z, 0.045, 1.0);
    let metal = alb.a;
    // flag 3: a critter's pupil, near black, whose albedo carries the colour of its eyeshine
    let pupil = nr.w > 2.5;
    let diffC = select(alb.rgb * (1.0 - metal), vec3f(0.008), pupil);
    let f0 = mix(vec3f(0.04), alb.rgb, metal);
    let v = normalize(F.camPos.xyz - wp);
    let viewW = NEAR / d;
    // starlight, airglow and ground bounce from the whole sky, less what nearby geometry hides
    let ao = multiBounce(ambientOcclusion(p, viewW), diffC);
    L = diffC / PI * skyIrradiance(n) * ao;
    // flag 2: thin leaves also pass on part of what falls on their back
    let thin = nr.w > 1.5 && nr.w < 2.5;
    if (thin) { L += diffC / PI * skyIrradiance(-n) * ao * LEAF_TRANS; }
    if (DEBUG_AO) { textureStore(outHdr, p, vec4f(vec3f(ambientOcclusion(p, viewW) * 0.01 * ex), 1.0)); return; }
    if (F.lightPos.w > 0.5) {
      let tl = F.lightPos.xyz - wp;
      let dist2 = max(dot(tl, tl), 1e-4);
      let dist = sqrt(dist2);
      let l = tl / dist;
      let nl = dot(n, l);
      if (nl > 0.0 || thin) {
        let I = F.lightDir.w * beamProfile(dot(-l, F.lightDir.xyz));
        if (I > 1e-3) {
          // a leaf lit from behind: the shadow offsets go to the lit side and only the diffuse part comes through
          let ns = n * select(-1.0, 1.0, nl > 0.0);
          let E = I / dist2 * abs(nl);
          let sh = flashShadow(wp + ns * (0.008 + 0.003 * dist), i32(F.params.w), vec2f(g.xy)) * contactShadow(wp, l, ns, viewW, vec2f(g.xy));
          var bsdf = diffC / PI * LEAF_TRANS;
          if (nl > 0.0) { bsdf = diffC / PI + specGGX(n, v, l, rough, f0); }
          L += bsdf * E * sh * F.lightColor.rgb;
          // eyeshine: the retina sends the beam back towards the lamp in a narrow cone
          if (pupil) { L += alb.rgb / PI * E * sh * F.lightColor.rgb * EYESHINE * exp((dot(l, v) - 1.0) / EYESHINE_CONE); }
        }
      }
    }
  }
  let c = min(L * ex, vec3f(60000.0));
  textureStore(outHdr, p, vec4f(c, 1.0));
}
