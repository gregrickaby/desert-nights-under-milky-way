//#include common.wgsl
// the eye and the display: mesopic vision from the absolute luminance, a highlight shoulder, then the
// output encoding. sdr gets srgb; hdr gets display-p3 with the extended srgb curve, where 1.0 is sdr
// white and highlights go up to the display peak. both share everything up to the shoulder.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var img: texture_2d<f32>;
@group(0) @binding(2) var<storage, read> expo: array<f32>;

// true if a float16 canvas wants linear values instead of srgb-encoded ones; set from the startup probe in gpu.js
override LINEAR_OUT: bool = false;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

// scotopic luminance from linear rec.709, scaled so d65 white matches its photopic luminance
fn rods(c: vec3f) -> f32 {
  let X = dot(c, vec3f(0.4124, 0.3576, 0.1805));
  let Y = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  let Z = dot(c, vec3f(0.0193, 0.1192, 0.9505));
  return max(-0.702 * X + 1.039 * Y + 0.433 * Z, 0.0) / 0.843;
}

// linear up to the knee, then an exponential approach to the peak
fn shoulder(x: f32, peak: f32) -> f32 {
  let k = 0.55 * peak;
  if (x <= k) { return x; }
  let r = peak - k;
  return k + r * (1.0 - exp(-(x - k) / r));
}

fn srgbEncode(x: f32) -> f32 {
  let a = abs(x);
  let e = select(1.055 * pow(a, 1.0 / 2.4) - 0.055, 12.92 * a, a <= 0.0031308);
  return sign(x) * e;
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  let c0 = max(textureLoad(img, p, 0).rgb, vec3f(0.0));
  // absolute luminance picks rod, mesopic or cone vision; rods drain some colour towards a blue-shifted grey,
  // but the cones keep most of it, as a night photograph does
  let Y = luma(c0) / max(expo[0], 1e-12);
  let s = smoothstep(-3.0, 0.5, log2(max(Y, 1e-12)) * 0.30103);
  let rodTint = vec3f(0.86, 1.0, 1.16) / 0.982;
  var c = mix(c0, rods(c0) * rodTint, 0.4 * (1.0 - s));
  let hdr = F.params.y > 0.5;
  let peak = F.params.z;
  let m = max(max(c.r, c.g), c.b);
  if (m > 0.0) {
    let gm = shoulder(m, peak);
    c *= gm / m;
    // bright highlights lose saturation the way film and sensors do
    c = mix(c, vec3f(gm), 0.8 * smoothstep(0.75, 1.0, gm / peak));
  }
  // triangular dither of one code value
  let n = ign(pos.xy, F.params.x) + hash21(pos.xy + fract(F.params.x * 0.618034) * 97.0) - 1.0;
  var o: vec3f;
  if (hdr) {
    let p3 = mat3x3f(vec3f(0.8225, 0.0332, 0.0171), vec3f(0.1774, 0.9669, 0.0724), vec3f(0.0, 0.0, 0.9108)) * c;
    if (LINEAR_OUT) { o = p3 + n * (p3 + 0.002) / 512.0; }
    else { o = vec3f(srgbEncode(p3.r), srgbEncode(p3.g), srgbEncode(p3.b)) + n / 1023.0; }
  } else {
    o = vec3f(srgbEncode(c.r), srgbEncode(c.g), srgbEncode(c.b)) + n / 255.0;
  }
  return vec4f(o, 1.0);
}
