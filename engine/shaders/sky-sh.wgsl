//#include sky.wgsl
// the light the whole sky sends onto a surface, every frame: one workgroup samples the sky in 1024 directions
// spread evenly over the sphere, lets the ground below the horizon return a quarter of what falls on it, and
// projects the result onto nine spherical harmonics already convolved with the cosine lobe, so that
// sum(sh[i] * shBasis(n)[i]) is the irradiance in lux on a surface facing n.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var skyCube: texture_cube<f32>;
@group(0) @binding(2) var skySmp: sampler;
@group(0) @binding(3) var<storage, read_write> sh: array<vec4f, 9>;

const N: u32 = 1024u;
const PER: u32 = 4u;
// albedo of the desert floor for the light it bounces back up
const GROUND: f32 = 0.25;
// how much more the galactic bulge lights the ground than its share of the sky image, and its angular radius;
// the total stays the same, so the side facing the core gets brighter and the far side darker
const CORE_GAIN: f32 = 6.0;
const CORE_R: f32 = 0.45;

var<workgroup> red: array<vec3f, 256>;

// tree sum of red[], left in red[0]
fn reduce(t: u32) {
  for (var s = 128u; s > 0u; s >>= 1u) {
    workgroupBarrier();
    if (t < s) { red[t] += red[t + s]; }
  }
  workgroupBarrier();
}

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) t: u32) {
  // the cube mip with 32-texel faces is plenty for light this smooth
  let lod = f32(textureNumLevels(skyCube)) - 6.0;
  let dw = 4.0 * PI / f32(N);
  var L: array<vec3f, 4>;
  var D: array<vec3f, 4>;
  var eUp = vec3f(0.0);
  var e0 = 0.0;
  for (var k = 0u; k < PER; k++) {
    // fibonacci sphere
    let i = t * PER + k;
    let y = 1.0 - (f32(i) + 0.5) * 2.0 / f32(N);
    let r = sqrt(max(1.0 - y * y, 0.0));
    let a = f32(i) * 2.3999632;
    let d = vec3f(r * cos(a), y, r * sin(a));
    D[k] = d;
    let ds = skyDir(d);
    let c = textureSampleLevel(skyCube, skySmp, ds, lod);
    let g = acos(clamp(dot(ds, SKY_GC), -1.0, 1.0)) / CORE_R;
    L[k] = skyColor(d, c * (1.0 + CORE_GAIN * exp(-g * g)));
    eUp += L[k] * max(y, 0.0) * dw;
    e0 += luma(skyColor(d, c)) * max(y, 0.0) * dw;
  }
  // scale back to the unweighted light on a level surface
  red[t] = vec3f(luma(eUp), e0, 0.0);
  reduce(t);
  let norm = red[0].y / max(red[0].x, 1e-12);
  workgroupBarrier();
  for (var k = 0u; k < PER; k++) { L[k] *= norm; }
  red[t] = eUp * norm;
  reduce(t);
  let ground = red[0] * (GROUND / PI);
  // cosine-lobe convolution per band
  var A = array<f32, 9>(PI, 2.0943951, 2.0943951, 2.0943951, 0.7853982, 0.7853982, 0.7853982, 0.7853982, 0.7853982);
  for (var c = 0u; c < 9u; c++) {
    var s = vec3f(0.0);
    for (var k = 0u; k < PER; k++) {
      let Lk = select(ground, L[k], D[k].y > 0.0);
      var b = shBasis(D[k]);
      s += Lk * b[c];
    }
    workgroupBarrier();
    red[t] = s * dw;
    reduce(t);
    if (t == 0u) { sh[c] = vec4f(red[0] * A[c], 0.0); }
  }
}
