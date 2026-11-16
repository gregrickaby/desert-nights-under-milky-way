//#include instance.wgsl
//#include noise.wgsl
// g-buffer: albedo and metalness, octahedral normal and roughness, screen motion, reversed-z depth.

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
  @location(2) @interpolate(flat) id: u32,
  @location(3) uv: vec2f,
  @location(4) pwp: vec3f,
  @location(5) mp: vec3f,
}

@vertex
fn vs(v: VIn) -> VOut {
  let w = toWorld(v);
  var o: VOut;
  o.clip = F.viewProj * vec4f(w.wp, 1.0);
  o.wp = w.wp;
  o.n = w.n;
  o.id = w.id;
  o.uv = w.uv;
  o.pwp = w.pwp;
  o.mp = w.mp;
  return o;
}

struct GOut {
  @location(0) albedo: vec4f,
  @location(1) normal: vec4f,
  @location(2) motion: vec2f,
}

// sand: a normal from the height map, sharpened with ripples and grain that the 1 m map can't hold
fn groundSurface(xz: vec2f, out_albedo: ptr<function, vec3f>) -> vec3f {
  var n = terrainNormal(xz);
  let ripple = fbmd(vec2f(xz.x * 0.9 + xz.y * 0.4, xz.y * 1.3) * 2.2, 3) * 0.035 * 2.2;
  let grain = fbmd(xz * 14.0, 2) * 0.006 * 14.0;
  let g = ripple.yz + grain.yz;
  n = normalize(n - vec3f(g.x, 0.0, g.y));
  let tone = fbm(xz * 0.05, 4);
  let spot = fbm(xz * 0.6 + vec2f(3.0, 1.0), 3);
  // gravel: pebble-sized light and dark grains
  let gravel = fbm(xz * 7.0 + vec2f(11.0, 5.0), 2);
  // weathered granite grus, grey-brown and dull
  *out_albedo = vec3f(0.25, 0.22, 0.18) * (1.0 + 0.35 * tone + 0.2 * spot + 0.25 * gravel);
  return n;
}

// joshua bark on the wood's uv: x counts plates around the branch (their number is packed above BARK_WRAP),
// y counts plates along it. corky plates in a checkered voronoi pattern, split by deep cracks. the pattern
// wraps around the branch, so it has no seam. crack depth in metres and crack width in plate widths
const CRACK_DEPTH: f32 = 0.018;
const CRACK_W: f32 = 0.12;

struct Bark { h: f32, cell: vec2i, edge: f32 }

fn barkCell(c: vec2i, n: i32) -> vec2i { return vec2i(((c.x % n) + n) % n, c.y); }
// a plate's centre in its cell, kept away from the cell edge so plates stay plate-sized
fn barkPoint(c: vec2i, n: i32) -> vec2f {
  let k = barkCell(c, n);
  return vec2f(c) + 0.5 + 0.7 * (vec2f(hash2(k), hash2(k + vec2i(91, 37))) - 0.5);
}

// height in metres at uv, with the plate it lands on and the distance to that plate's edge in plate widths.
// detail fades to the mean as the pixel's footprint grows past a plate, so the bark never shimmers
fn bark(uv: vec2f, fade: f32) -> Bark {
  let n = i32(max(floor(uv.x / BARK_WRAP), 1.0));
  let p0 = vec2f(uv.x - f32(n) * BARK_WRAP, uv.y);
  // the cracks wander: warp the plate pattern by noise that wraps with it along the wood
  let ang = p0.x / f32(n) * 6.2831853;
  let wq = vec2f(cos(ang), sin(ang)) * (f32(n) * 0.25);
  let warp = vec2f(fbm(wq + vec2f(p0.y * 0.5, 3.0), 2), fbm(wq.yx + vec2f(7.0, p0.y * 0.4), 2));
  let p = p0 + warp * mix(0.9, 0.0, fade);
  let ip = vec2i(floor(p));
  // distances in plate widths: along the wood a plate is BARK_ASPECT wide
  let sc = vec2f(1.0, BARK_ASPECT);
  var best = 1e9;
  var bc = ip;
  var bp = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = ip + vec2i(i, j);
      let d = (barkPoint(c, n) - p) * sc;
      let dd = dot(d, d);
      if (dd < best) { best = dd; bc = c; bp = d; }
    }
  }
  // distance to the nearest border between this plate and a neighbour
  var edge = 1e9;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let c = bc + vec2i(i, j);
      if (i == 0 && j == 0) { continue; }
      let d = (barkPoint(c, n) - p) * sc;
      let m = d - bp;
      if (dot(m, m) > 1e-6) { edge = min(edge, dot(0.5 * (bp + d), normalize(m))); }
    }
  }
  var o: Bark;
  o.cell = barkCell(bc, n);
  // ragged plate edges, torn fibres along the cracks
  let ragged = fbm(vec2f(p.x * 5.0, p.y * 2.5) + vec2f(31.0, 0.0), 2);
  o.edge = max(edge + mix(0.12 * ragged, 0.0, fade), 0.0);
  let edge2 = o.edge;
  // a plate rises out of its crack and rounds over on top; grain and a little tilt per plate on its face
  let w = CRACK_W * (0.5 + 1.0 * hash2(o.cell + vec2i(5, 11)));
  let rise = smoothstep(0.0, w, edge2);
  let dome = smoothstep(0.0, 0.5, edge2);
  let tiltv = vec2f(hash2(o.cell + vec2i(3, 7)), hash2(o.cell + vec2i(13, 2))) - 0.5;
  // fibrous corky grain, stretched along the wood, and pits
  let grain = fbm(vec2f(p0.x * 7.0, p0.y * 2.0), 3) + 0.5 * fbm(p0 * 13.0, 2);
  let plate = 0.5 * rise + 0.3 * dome * (0.6 + 0.8 * hash2(o.cell)) + 0.25 * dot(tiltv, bp) + 0.4 * grain * rise;
  o.h = CRACK_DEPTH * mix(plate, 0.6, fade);
  return o;
}

// great horned owl plumage, in model metres: p the point, k which part (owl.js PART), fp the pixel footprint.
// fills albedo, roughness, a feather relief height for the normal and the g-buffer flag
struct Plume { albedo: vec3f, rough: f32, h: f32, flag: f32 }

// one feather in staggered rows over arc length u and height y, w wide and h apart, each row's rounded tips lying
// over the bases of the row below. x runs across the feather from -0.5 to 0.5, v up from its tip in rows
struct Fth { x: f32, v: f32, id: vec2i }

fn fthCol(u: f32, w: f32, r: f32) -> vec2f {
  let s = u / w + 0.5 * (r - 2.0 * floor(r * 0.5));
  return vec2f(fract(s) - 0.5, floor(s));
}

fn feather(u: f32, y: f32, w: f32, h: f32) -> Fth {
  let ry = y / h;
  let r = floor(ry);
  var f: Fth;
  let c1 = fthCol(u, w, r + 1.0);
  let tip1 = r + 1.0 - 0.5 * (1.0 - 4.0 * c1.x * c1.x);
  if (ry > tip1) {
    f.x = c1.x;
    f.v = ry - tip1;
    f.id = vec2i(i32(c1.y), i32(r) + 1);
    return f;
  }
  let c0 = fthCol(u, w, r);
  f.x = c0.x;
  f.v = ry - r + 0.5 * (1.0 - 4.0 * c0.x * c0.x);
  f.id = vec2i(i32(c0.y), i32(r));
  return f;
}

// a feather's soft dome, low at the tip where it lies on the one below, low again where the next row covers it
fn fthDome(f: Fth, h: f32) -> f32 {
  return h * smoothstep(0.0, 0.35, f.v) * smoothstep(1.5, 0.5, f.v);
}

// how far the upper lids are down, 0 open to 1 shut: a little lowered at rest, and a blink every few seconds
// that drops fast and lifts slower
fn owlBlink(t: f32) -> f32 {
  let n = floor(t / 4.0);
  let x = (t - n * 4.0 - 0.3 - 3.2 * hash2(vec2i(i32(n), 91))) / 0.42;
  let shut = smoothstep(0.0, 0.28, x) * smoothstep(1.0, 0.42, x);
  return 0.16 + 0.84 * shut;
}

fn owlPlume(p: vec3f, k: i32, fp: f32) -> Plume {
  var o: Plume;
  o.rough = 0.9;
  o.flag = 0.0;
  o.h = 0.0;
  let fine = smoothstep(0.0012, 0.004, fp);
  let mid = smoothstep(0.004, 0.012, fp);
  let a = atan2(p.x, p.z + 0.012);
  let dark = vec3f(0.026, 0.019, 0.013);
  let mott = fbm(vec2f(a * 2.5, p.y * 22.0) + vec2f(p.z * 9.0, 0.0), 3) * (1.0 - 0.6 * mid);
  if (k == 0) {
    // the belly front: buff to tawny feathers, each with wavy dark cross bars and a dark shaft, heavy dark
    // centres across the upper breast and a white bib at the throat
    // the wing edge follows the lip in the mesh (owl.js wingLift), drawing in towards the shoulders
    let wedge = 0.97 - 0.25 * smoothstep(0.21, 0.36, p.y) + 0.12 * (mott - 0.5);
    let front = smoothstep(wedge + 0.04, wedge - 0.06, abs(a));
    let fb = feather(a * 0.11, p.y, 0.013, 0.0105);
    let hb = hash2(fb.id);
    let hb2 = hash2(fb.id + vec2i(7, 13));
    let bib = smoothstep(0.27, 0.295, p.y + 0.012 * (hb - 0.5) - 0.03 * a * a) * smoothstep(0.8, 0.45, abs(a));
    let ground = mix(mix(vec3f(0.26, 0.16, 0.075), vec3f(0.3, 0.235, 0.16), smoothstep(0.1, 0.25, p.y)), vec3f(0.6, 0.58, 0.53), bib) * (0.85 + 0.3 * hb);
    // the bars line up across neighbouring feathers into wavy rows round the belly, nudged a little per feather
    let bv = p.y / (0.0068 + 0.0016 * hb2) + 1.2 * vnoised(vec2f(a * 7.0, p.y * 40.0)).x + 0.35 * vnoised(vec2f(a * 30.0, p.y * 150.0)).x + 0.3 * (hb - 0.5);
    let duty = mix(0.58, 0.4, smoothstep(0.05, 0.24, p.y));
    let bar = smoothstep(duty + 0.14, duty - 0.1, abs(fract(bv) - 0.5) * 2.0) * (0.55 + 0.45 * smoothstep(0.5, 0.25, abs(fb.x)));
    let shaft = smoothstep(0.06, 0.02, abs(fb.x)) * smoothstep(0.05, 0.3, fb.v) * 0.55;
    // streaky dark centres over the upper breast
    let breast = smoothstep(0.15, 0.2, p.y) * smoothstep(0.3, 0.27, p.y);
    let blot = smoothstep(0.34 + 0.14 * hb2, 0.12, abs(fb.x) + 0.12 * vnoised(vec2f(fb.x * 9.0, fb.v * 9.0) + vec2f(hb * 50.0)).x) * smoothstep(0.0, 0.25, fb.v) * smoothstep(1.45, 0.75, fb.v) * breast * step(0.15, hb);
    let mark = mix(max(max(bar, shaft), blot) * (1.0 - 0.85 * bib), 0.47 * (1.0 - 0.8 * bib) + 0.2 * breast, fine);
    let belly = mix(ground, dark, mark);
    // the folded wings and back: larger dark brown feathers notched with buff along their edges, and freckled
    let fw = feather(a * 0.12, p.y, 0.026, 0.028);
    let hw = hash2(fw.id + vec2i(3, 1));
    let base = mix(vec3f(0.06, 0.044, 0.03), vec3f(0.12, 0.09, 0.06), hw);
    let buff = vec3f(0.3, 0.22, 0.12);
    let notch = smoothstep(0.26, 0.4, abs(fw.x)) * smoothstep(0.32, 0.18, abs(fract(fw.v * 2.6 + hw) - 0.5));
    let spk = smoothstep(0.62, 0.76, vnoised(vec2f(a * 0.12, p.y) * 420.0).x);
    let tipline = smoothstep(0.1, 0.0, fw.v);
    let wing = mix(mix(mix(base, buff, max(notch * 0.8, spk * 0.45)), dark, 0.6 * tipline), vec3f(0.1, 0.075, 0.05), mid);
    o.albedo = mix(wing, belly, front);
    o.h = mix(fthDome(fw, 0.0008), fthDome(fb, 0.00015), front) * (1.0 - fine);
  } else if (k == 1) {
    // head: a speckled grey-brown crown, the facial disk grey round the eyes and tawny-orange out to a black rim,
    // white brows in a V over the beak and pale bristles below it, and a white throat under the disk
    let fh = feather(a * 0.075, p.y, 0.0075, 0.0065);
    let hh = hash2(fh.id + vec2i(5, 9));
    // pale freckles as uneven short bars across the feather tips, not every feather, so they never line up
    let hj = hash2(fh.id + vec2i(11, 2));
    let fleck = smoothstep(0.1, 0.03, abs(fh.v - 0.2 - 0.25 * hj + 0.3 * fh.x * (hh - 0.5))) * smoothstep(0.4, 0.15, abs(fh.x + 0.2 * (hj - 0.5))) * step(0.55, hh) * (0.5 + 0.5 * hj);
    let streak = smoothstep(0.08, 0.03, abs(fh.x)) * 0.7;
    let crown = mix(mix(vec3f(0.085, 0.068, 0.052) * (0.8 + 0.4 * hh), vec3f(0.3, 0.25, 0.18), fleck * 0.8), dark, streak * (1.0 - fleck));
    let back = mix(crown, vec3f(0.1, 0.08, 0.06), fine);
    let e = vec2f(abs(p.x) - OWL_EYE.x, p.y - OWL_EYE.y);
    let r = length(e * vec2f(1.0, 0.92));
    let face = smoothstep(0.0, 0.03, p.z);
    // one broad oval disk over both eyes (owl.js headBase), rimmed in black down the sides and under the chin,
    // the rim fading over the brow where the disk runs into the crown
    let fq = vec2f(p.x / 0.075, (p.y - OWL_EYE.y + 0.012) / 0.06);
    let q = length(fq) + 0.06 * (vnoised(vec2f(atan2(fq.y, fq.x) * 7.0, 3.0)).x - 0.5);
    let disk = smoothstep(1.04, 0.94, q) * face;
    let rim = smoothstep(0.85, 0.95, q) * smoothstep(1.12, 1.01, q) * (1.0 - 0.85 * smoothstep(0.15, 0.75, fq.y)) * smoothstep(-0.012, 0.012, p.z);
    let rays = 0.7 + 0.6 * vnoised(vec2f(atan2(e.y, e.x) * 22.0, r * 160.0)).x * (1.0 - fine);
    let ring = mix(vec3f(0.27, 0.145, 0.065), vec3f(0.16, 0.13, 0.1), smoothstep(0.0, 0.02, e.y) * smoothstep(0.04, 0.02, r) * 0.7);
    var c = mix(back, ring * rays, disk);
    c = mix(c, vec3f(0.022, 0.016, 0.012), rim * 0.95);
    // pale brows in a narrow v rising from between the eyes and out over each one
    let ey = p.y - OWL_EYE.y;
    let brow = smoothstep(0.005, 0.002, abs(ey - 0.004 - 0.4 * abs(p.x))) * smoothstep(0.058, 0.04, abs(p.x)) * smoothstep(0.002, 0.007, abs(p.x));
    let whisk = smoothstep(0.024, 0.01, abs(p.x)) * smoothstep(-0.045, -0.03, e.y) * smoothstep(-0.008, -0.018, e.y);
    c = mix(c, vec3f(0.42, 0.39, 0.34), max(brow * 0.8, whisk) * face);
    let throat = smoothstep(OWL_PIVOT.y + 0.03, OWL_PIVOT.y + 0.012, p.y) * smoothstep(0.0, 0.04, p.z);
    o.albedo = mix(c, vec3f(0.6, 0.58, 0.53), throat);
    o.h = fthDome(fh, 0.0005) * (1.0 - disk) * (1.0 - fine);
  } else if (k == 2) {
    // eye: a dilated black pupil in a yellow iris under a wet cornea; the rim of the globe is dark lid, and the
    // feathered upper lid comes down over it in a blink
    let e = normalize(p - vec3f(sign(p.x) * OWL_EYE.x, OWL_EYE.y, OWL_EYE.z));
    let rr = length(e.xy);
    let iris = smoothstep(0.76, 0.7, rr);
    let pup = smoothstep(0.5, 0.46, rr);
    let lidY = 1.0 - 2.0 * owlBlink(F.camPos.w);
    let lid = smoothstep(-0.02, 0.02, e.y - lidY);
    o.albedo = mix(vec3f(0.03, 0.025, 0.02), mix(vec3f(0.5, 0.34, 0.03), vec3f(0.008), pup), iris);
    o.rough = 0.08;
    // the pupil hands the lighting pass its eyeshine colour in place of its albedo
    if (pup > 0.5 && lid < 0.5) {
      o.albedo = OWL_SHINE;
      o.flag = 3.0;
    }
    // the lid: grey-brown feathering with a dark edge, drawn over the globe
    let edge = smoothstep(0.12, 0.0, e.y - lidY);
    let lidC = mix(vec3f(0.14, 0.11, 0.085) * (0.85 + 0.3 * vnoised(e.xy * 40.0).x), vec3f(0.02, 0.016, 0.012), edge);
    o.albedo = mix(o.albedo, lidC, lid);
    o.rough = mix(o.rough, 0.85, lid);
    o.h = 0.0004 * lid;
  } else if (k == 3) {
    o.albedo = vec3f(0.06, 0.06, 0.065);
    o.rough = 0.4;
  } else if (k == 4) {
    o.albedo = vec3f(0.03, 0.028, 0.026);
    o.rough = 0.35;
  } else if (k == 5) {
    // ear tufts: blackish feathers with tawny edges
    o.albedo = mix(vec3f(0.035, 0.026, 0.018), vec3f(0.28, 0.17, 0.08), 0.5 * smoothstep(0.2, 0.8, abs(p.x) * 6.0 - 0.3 + mott));
  } else {
    // feathered feet, tawny buff
    o.albedo = vec3f(0.2, 0.135, 0.07) * (0.75 + 0.5 * vnoised(vec2f(p.x * 600.0, p.y * 900.0)).x * (1.0 - fine));
  }
  // fibrous breakup of every feather surface, faded by footprint
  if (k != 2 && k != 3 && k != 4) {
    o.albedo *= 0.88 + 0.24 * vnoised(vec2f(a * 60.0, p.y * 900.0)).x * (1.0 - fine) + 0.12 * fine;
  }
  return o;
}

@fragment
fn fs(i: VOut, @builtin(front_facing) ff: bool) -> GOut {
  let I = inst[i.id];
  var albedo = I.albedo;
  var n: vec3f;
  var rough = I.rough;
  var flag = 0.0;
  if (I.kind == KIND_TERRAIN) {
    n = groundSurface(i.wp.xz, &albedo);
    rough = 0.95;
    flag = 1.0;
  } else {
    n = normalize(i.n) * select(-1.0, 1.0, ff);
  }
  // joshua bark: plates of grey-brown to red-brown cork split by dark cracks. the relief bumps the normal
  // through finite differences of the bark height across the pixel
  let dx = dpdx(i.wp);
  let dy = dpdy(i.wp);
  let ux = dpdx(i.uv);
  let uy = dpdy(i.uv);
  let mx = dpdx(i.mp);
  let my = dpdy(i.mp);
  if (I.kind >= JOSHUA0 && I.kind < JOSHUA0 + 2u * NJT) {
    let fade = smoothstep(0.25, 0.8, max(length(ux), length(uy)));
    let b = bark(i.uv, fade);
    let hx = bark(i.uv + ux, fade).h - b.h;
    let hy = bark(i.uv + uy, fade).h - b.h;
    let r1 = cross(dy, n);
    let r2 = cross(n, dx);
    let det = dot(dx, r1);
    if (abs(det) > 1e-12) {
      n = normalize(abs(det) * n - sign(det) * (hx * r1 + hy * r2));
    }
    // each plate its own shade and hue; the cracks hold dust and shadowed cork
    let hue = hash2(b.cell + vec2i(17, 29));
    let val = hash2(b.cell + vec2i(41, 3));
    let tint = mix(vec3f(0.92, 0.95, 1.0), vec3f(1.12, 0.95, 0.82), hue);
    let crack = mix(0.18, 1.0, pow(smoothstep(0.0, CRACK_W * 3.0, b.edge), 0.7));
    // lighter weathered faces on the high plates
    let face = 0.85 + 0.35 * smoothstep(0.3, 0.8, b.h / CRACK_DEPTH);
    // weathered grey patches over a branch
    let blot = fbm(i.wp.xz * 3.0 + vec2f(i.wp.y * 1.7, 4.0), 2);
    let plates = tint * (0.65 + 0.7 * val) * crack * face;
    albedo *= mix(plates, vec3f(0.85), fade) * (0.85 + 0.3 * blot);
    rough = 0.9;
  }
  // the owl: plumage per part, and the feather rows bumping the normal
  if (I.kind >= OWL_BODY && I.kind < OWL_BODY + 4u) {
    let k = i32(round(i.uv.x));
    let fp = max(length(mx), length(my));
    let o = owlPlume(i.mp, k, fp);
    let hx = owlPlume(i.mp + mx, k, fp).h - o.h;
    let hy = owlPlume(i.mp + my, k, fp).h - o.h;
    let r1 = cross(dy, n);
    let r2 = cross(n, dx);
    let det = dot(dx, r1);
    if (abs(det) > 1e-12) {
      n = normalize(abs(det) * n - sign(det) * (hx * r1 + hy * r2));
    }
    albedo = o.albedo;
    rough = o.rough;
    flag = o.flag;
  }
  // motion in uv from last frame to this one, both unjittered
  let c = F.viewProjNoJit * vec4f(i.wp, 1.0);
  let p = F.prevViewProj * vec4f(i.pwp, 1.0);
  let uc = c.xy / c.w * vec2f(0.5, -0.5) + 0.5;
  let up = p.xy / p.w * vec2f(0.5, -0.5) + 0.5;
  var o: GOut;
  o.albedo = vec4f(albedo, I.metal);
  o.normal = vec4f(octEncode(n), rough, flag);
  o.motion = uc - up;
  return o;
}
