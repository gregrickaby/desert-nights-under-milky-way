// value noise with analytic derivatives, and fbm built on it

fn hash2(p: vec2i) -> f32 {
  var h = u32(p.x) * 374761393u + u32(p.y) * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32(h ^ (h >> 16u)) * (1.0 / 4294967296.0);
}

// value noise in 0..1: x = value, yz = d/dx, d/dy
fn vnoised(p: vec2f) -> vec3f {
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = hash2(i);
  let b = hash2(i + vec2i(1, 0));
  let c = hash2(i + vec2i(0, 1));
  let d = hash2(i + vec2i(1, 1));
  let k1 = b - a;
  let k2 = c - a;
  let k4 = a - b - c + d;
  return vec3f(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y,
               du * vec2f(k1 + k4 * u.y, k2 + k4 * u.x));
}

// fbm in -0.5..0.5 with derivatives
fn fbmd(p0: vec2f, oct: i32) -> vec3f {
  var p = p0;
  var a = 0.5;
  var s = vec3f(0.0);
  // rotate and scale each octave so the lattice doesn't line up
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  let r = mat2x2f(1.6, 1.2, -1.2, 1.6);
  for (var i = 0; i < oct; i++) {
    let n = vnoised(p);
    s += a * vec3f(n.x - 0.5, transpose(m) * n.yz);
    a *= 0.5;
    p = r * p + vec2f(17.1, 3.7);
    m = r * m;
  }
  return s;
}

fn fbm(p: vec2f, oct: i32) -> f32 { return fbmd(p, oct).x; }
