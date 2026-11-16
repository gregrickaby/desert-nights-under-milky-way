//#include sky.wgsl
// light shared by the deferred lighting and the forward-shaded spines. the including shader declares F, shadowMap,
// shadowSmp and skySh.

// irradiance in lux from the whole sky and the ground it lights, on a surface facing n
fn skyIrradiance(n: vec3f) -> vec3f {
  let b = shBasis(n);
  var e = vec3f(0.0);
  for (var i = 0; i < 9; i++) { e += skySh[i].rgb * b[i]; }
  return max(e, vec3f(0.0));
}

// the beam of a small led flashlight: a hotspot about 5 degrees wide and a dimmer spill out to about 35
fn beamProfile(cosA: f32) -> f32 {
  let a = acos(clamp(cosA, -1.0, 1.0));
  let hot = exp(-(a * a) / (0.085 * 0.085));
  let spill = 0.1 * exp(-(a * a) / (0.32 * 0.32)) * (1.0 - smoothstep(0.2, 0.66, a));
  return hot + spill;
}

// percentage-closer filtering over a rotated vogel disc
// p is the shaded point already moved off its surface towards the light
fn flashShadow(p: vec3f, taps: i32, px: vec2f) -> f32 {
  let c = F.lightViewProj * vec4f(p, 1.0);
  if (c.w <= 0.0) { return 1.0; }
  let s = c.xyz / c.w;
  let uv = vec2f(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || s.z > 1.0) { return 1.0; }
  let rot = ign(px, F.params.x) * 6.2831853;
  let texel = 1.0 / f32(textureDimensions(shadowMap).x);
  var sum = 0.0;
  for (var k = 0; k < taps; k++) {
    let r = sqrt((f32(k) + 0.5) / f32(taps)) * 1.8 * texel;
    let a = f32(k) * 2.3999632 + rot;
    sum += textureSampleCompareLevel(shadowMap, shadowSmp, uv + r * vec2f(cos(a), sin(a)), s.z);
  }
  return sum / f32(taps);
}

// ggx specular with height-correlated smith visibility
fn specGGX(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: vec3f) -> vec3f {
  let h = normalize(v + l);
  let nl = max(dot(n, l), 1e-4);
  let nv = max(dot(n, v), 1e-4);
  let nh = max(dot(n, h), 0.0);
  let vh = max(dot(v, h), 0.0);
  let a = rough * rough;
  let a2 = a * a;
  let dd = nh * nh * (a2 - 1.0) + 1.0;
  let D = a2 / (PI * dd * dd);
  let V = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2));
  let Fr = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  return D * V * Fr;
}
