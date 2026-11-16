// the milky way baked once into a sky-space cube: the disk and bulge, star clouds, dust lanes, the unresolved
// background, the faint stars and hydrogen-alpha in alpha. values are in legacy sky units; skyColor() scales them
// to cd/m2. the pattern is laid out on 2048-texel faces and supersampled on smaller ones, so it doesn't change
// with the tier.

@group(0) @binding(0) var outSky: texture_storage_2d_array<rgba16float, write>;

fn ih(p: vec2i) -> f32 { var h = bitcast<u32>(p.x) * 374761393u + bitcast<u32>(p.y) * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; return f32(h ^ (h >> 16u)) / 4294967296.0; }
fn ih3(p: vec3i) -> f32 { var h = bitcast<u32>(p.x) * 374761393u + bitcast<u32>(p.y) * 668265263u + bitcast<u32>(p.z) * 2147483647u; h = (h ^ (h >> 13u)) * 1274126177u; return f32(h ^ (h >> 16u)) / 4294967296.0; }
fn vn3(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ih3(i), ih3(i + vec3i(1, 0, 0)), u.x), mix(ih3(i + vec3i(0, 1, 0)), ih3(i + vec3i(1, 1, 0)), u.x), u.y),
             mix(mix(ih3(i + vec3i(0, 0, 1)), ih3(i + vec3i(1, 0, 1)), u.x), mix(ih3(i + vec3i(0, 1, 1)), ih3(i + vec3i(1, 1, 1)), u.x), u.y), u.z);
}
fn fbm3(p: vec3f, o: i32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < o; i++) { s += a * vn3(q); q = q * 2.03 + vec3f(11.7, 5.3, 7.1); a *= 0.5; }
  return s;
}

// bright emission nebulae: galactic longitude, latitude, radius (radians), strength
const NEB = array<vec4f, 10>(vec4f(0.105, -0.021, 0.022, 1.6), vec4f(0.12, -0.004, 0.012, 1.0), vec4f(0.297, -0.012, 0.016, 1.2),
  vec4f(0.262, -0.012, 0.014, 1.1), vec4f(1.48, -0.017, 0.035, 1.3), vec4f(1.37, 0.035, 0.06, 0.8), vec4f(-0.12, 0.3, 0.05, 0.7),
  vec4f(-0.5, -0.03, 0.03, 0.9), vec4f(0.49, 0.01, 0.02, 0.7), vec4f(-1.0, 0.0, 0.04, 0.8));
// face side the pattern is laid out on
const BASE: f32 = 2048.0;

// one faint star per grid cell, when the cell's hash passes the density
fn star(uv: vec2f, face: i32, cell: f32, seed: i32, dens: f32, r: f32) -> vec3f {
  let id = vec2i(floor(uv / cell));
  let k = vec2i(id.x + seed * 1013, id.y + face * 7919 + seed * 331);
  if (ih(k) > dens) { return vec3f(0.0); }
  let c = (vec2f(id) + 0.25 + 0.5 * vec2f(ih(k + vec2i(11, 3)), ih(k + vec2i(5, 17)))) * cell;
  let m = ih(k + vec2i(23, 41));
  let I = pow(m, 9.0) * 1.4 + 0.02 * m * m + 0.003;
  let t = ih(k + vec2i(7, 29));
  let col = mix(mix(vec3f(1.0, 0.72, 0.5), vec3f(1.0, 0.95, 0.88), smoothstep(0.0, 0.5, t)), vec3f(0.72, 0.82, 1.0), smoothstep(0.55, 1.0, t));
  let d = uv - c;
  return col * I * exp(-dot(d, d) / (r * r));
}

fn faceDir(f: i32, st: vec2f) -> vec3f {
  var d: vec3f;
  if (f == 0) { d = vec3f(1.0, -st.y, -st.x); } else if (f == 1) { d = vec3f(-1.0, -st.y, st.x); } else if (f == 2) { d = vec3f(st.x, 1.0, st.y); }
  else if (f == 3) { d = vec3f(st.x, -1.0, -st.y); } else if (f == 4) { d = vec3f(st.x, -st.y, 1.0); } else { d = vec3f(-st.x, -st.y, -1.0); }
  return normalize(d);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let size = textureDimensions(outSky).x;
  if (any(gid.xy >= vec2u(size))) { return; }
  let f = i32(gid.z);
  let k = BASE / f32(size);
  // texel centre in base-face texels
  let fc = (vec2f(gid.xy) + 0.5) * k;
  let d = faceDir(f, fc / BASE * 2.0 - 1.0);
  let g = vec3f(dot(d, SKY_GC), dot(d, SKY_GB), dot(d, SKY_GP));
  let l = atan2(g.y, g.x);
  let b0 = asin(clamp(g.z, -1.0, 1.0));
  let b = b0 - 0.018 * sin(l * 2.0 + 0.5);
  // smooth disk and bulge
  let cl = exp(-pow(abs(l) / 1.3, 1.6));
  let th = mix(0.055, 0.10, cl);
  let warp = fbm3(g * 3.0, 4) - 0.5;
  let bw = b + warp * 0.06;
  var disk = (0.035 + 0.26 * cl) * exp(-pow(abs(bw) / th, 1.35));
  let bulge = 0.55 * exp(-pow(l * l / 0.05 + bw * bw / 0.02, 0.7));
  // star clouds: soft mottling at several scales
  let gs = vec3f(g.x, g.y, g.z * 1.5);
  let cs = fbm3(g * 9.0 + 3.1, 5);
  let cs2 = fbm3(g * 31.0 + 8.3, 4);
  disk *= (0.45 + 1.1 * cs) * (0.78 + 0.44 * cs2);
  // dust: the great rift splitting the band, ragged lanes beside it, streamers reaching out near the core
  let wig = fbm3(gs * 5.0 + 2.2, 4) - 0.5;
  let rc = 0.022 + 0.05 * wig + 0.02 * sin(l * 2.3 + 0.6);
  let riftOn = smoothstep(-0.42, -0.12, l) * (1.0 - smoothstep(1.25, 1.8, l));
  let dn = fbm3(gs * 13.0 + 7.7, 6);
  let dn2 = fbm3(gs * 38.0 + 1.3, 4);
  var tau = 3.2 * exp(-pow((b - rc) / (0.016 + 0.022 * cl), 2.0)) * riftOn * smoothstep(0.22, 0.5, dn * 0.7 + dn2 * 0.3);
  tau += 3.0 * smoothstep(0.47, 0.68, dn * 0.75 + dn2 * 0.25) * exp(-pow((b - rc * 0.5) / (0.05 + 0.07 * cl), 2.0));
  tau += 1.5 * smoothstep(0.52, 0.7, fbm3(g * 7.0 + 4.9, 5)) * exp(-pow(b / 0.22, 2.0)) * exp(-pow(l / 0.55, 2.0));
  let ex = exp(-tau * vec3f(0.70, 1.0, 1.36));
  let dcol = mix(vec3f(0.72, 0.83, 1.0), vec3f(1.0, 0.9, 0.74), cl * 0.75);
  var col = (disk * dcol + bulge * vec3f(1.0, 0.79, 0.54) * (0.6 + 0.8 * cs) * (0.85 + 0.3 * cs2)) * ex;
  // unresolved background, slightly brighter toward the plane
  col += vec3f(0.013, 0.020, 0.033) * (1.0 + 0.5 * exp(-abs(b) / 0.3));
  // hydrogen-alpha: named nebulae, a ragged strip along the plane, and big faint loops
  var ha = 0.0;
  for (var i = 0; i < 10; i++) {
    let n = NEB[i];
    let q = vec2f((l - n.x) * cos(b0), b0 - n.y) / n.z;
    ha += n.w * exp(-dot(q, q) * (1.5 + 2.0 * cs2));
  }
  ha += smoothstep(0.56, 0.78, fbm3(gs * 34.0 + 4.4, 4)) * exp(-pow(b / 0.04, 2.0)) * (0.25 + 0.6 * cl) * 1.4;
  ha += smoothstep(0.5, 0.9, fbm3(g * 7.0 + 2.2, 5)) * exp(-pow(b / 0.3, 2.0)) * 0.07;
  ha *= 0.25 + 0.75 * ex.x;
  // a touch of blue reflection nebula and yellow near the rho ophiuchi region
  let ro = vec2f(l + 0.12, b0 - 0.3) / 0.06 + vec2f(0.5, 0.3);
  col += vec3f(0.03, 0.022, 0.01) * exp(-dot(ro, ro) * 1.5);
  // faint stars, denser in the band and hidden by dust, averaged over the base texels this texel covers
  let dens = clamp(0.035 + 2.2 * (disk + bulge) * ex.y + 0.12 * exp(-abs(b) / 0.25), 0.0, 0.95);
  let n = max(i32(k), 1);
  var st = vec3f(0.0);
  for (var y = 0; y < n; y++) {
    for (var x = 0; x < n; x++) {
      let p = vec2f(gid.xy) * k + vec2f(f32(x), f32(y)) + 0.5;
      st += star(p, f, 3.6, 1, dens, 0.62) * 0.6 + star(p, f, 9.0, 2, dens + 0.1, 0.8) * 1.5
          + star(p, f, 2.4, 3, dens, 0.5) * 0.25 * (0.2 + (disk + bulge) * 3.0);
    }
  }
  col += st / f32(n * n);
  textureStore(outSky, gid.xy, gid.z, vec4f(col, ha));
}
