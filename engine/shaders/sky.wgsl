//#include common.wgsl
//#include noise.wgsl
// the night sky in cd/m2: the baked milky way turned with the earth, airglow, zodiacal light, a far-off town and
// the haze near the horizon, all dimmed by the air along the view.

// world direction to sky space; the sky rotation is orthonormal, so its transpose is its inverse
fn skyDir(d: vec3f) -> vec3f { return d * F.skyRot; }

// atmospheric extinction towards altitude sine alt
fn skyExtinction(alt: f32) -> vec3f {
  let am = 1.0 / (max(alt, 0.0) + 0.07);
  return exp(-vec3f(0.022, 0.032, 0.055) * (am - 0.93));
}

// d is the world view direction, c the cube sample at skyDir(d)
fn skyColor(d: vec3f, c: vec4f) -> vec3f {
  let alt = d.y;
  let am = 1.0 / (max(alt, 0.0) + 0.07);
  let ext = skyExtinction(alt);
  // the band's colour, a little richer, as a photograph records it
  let cy = luma(c.rgb);
  var col = (max(mix(vec3f(cy), c.rgb, 1.45), vec3f(0.0)) + c.a * F.sky.z * vec3f(0.24, 0.008, 0.014)) * ext;
  let ds = skyDir(d);
  // airglow: faint green (and a little red) banded light, strongest low in the sky, drifting slowly
  let up = max(alt, 0.0);
  let vr = 1.0 + 2.2 * pow(1.0 - up, 3.0) + 3.0 * exp(-up / 0.12);
  let bp = d.xz / (abs(alt) + 0.35) * 0.22 + F.sky.x * 0.00004;
  let br = clamp(0.5 + 1.9 * fbm(bp * 4.0, 3), 0.0, 1.0);
  let bg = clamp(0.5 + 1.9 * fbm(bp * 16.0 + vec2f(5.3, 1.7), 2), 0.0, 1.0);
  col += (vec3f(0.20, 1.0, 0.42) * (0.0022 + 0.008 * br * br) + vec3f(1.0, 0.12, 0.08) * 0.0022 * bg) * vr * sqrt(ext);
  // zodiacal light along the ecliptic
  let el = acos(clamp(dot(ds, SKY_SUN), -1.0, 1.0));
  let be = asin(clamp(dot(ds, SKY_ECLN), -1.0, 1.0));
  col += vec3f(1.0, 0.9, 0.74) * (0.055 * exp(-el / 0.42) * exp(-pow(be / 0.15, 2.0)) + 0.0035 * exp(-pow(be / 0.22, 2.0))) * ext;
  // a far-off town below the horizon and the last haze near the ground
  let az = normalize(d.xz + vec2f(1e-5, 0.0));
  col += vec3f(1.0, 0.6, 0.3) * 0.045 * exp(-up / 0.045) * pow(max(dot(az, vec2f(-0.92, 0.39)), 0.0), 8.0);
  col += vec3f(0.006, 0.009, 0.011) * am / 14.0 + vec3f(0.032, 0.092, 0.044) * exp(-up / 0.18) + vec3f(0.016, 0.017, 0.013) * exp(-up / 0.035);
  return mix(col, vec3f(0.0075, 0.0085, 0.011), smoothstep(0.004, -0.012, alt)) * SKY_K;
}

// the nine real spherical harmonics up to order 2
fn shBasis(d: vec3f) -> array<f32, 9> {
  return array<f32, 9>(0.282095, 0.488603 * d.y, 0.488603 * d.z, 0.488603 * d.x, 1.092548 * d.x * d.y,
    1.092548 * d.y * d.z, 0.315392 * (3.0 * d.z * d.z - 1.0), 1.092548 * d.x * d.z, 0.546274 * (d.x * d.x - d.y * d.y));
}
