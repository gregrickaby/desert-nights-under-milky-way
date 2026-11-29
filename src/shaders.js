// ============================================================================
// world layout shared by the terrain shader and the generator, then all WGSL
// ============================================================================
// World axes: +y up, the start faces -z (south, towards the galactic core), +x is west, +z is north.
// designed mesas and buttes: centre x, z, radius x, z, rotation, height
const MESAS = [
  [290, -40, 150, 105, 0.1, 70],   // the big east mesa the slot canyon cuts through
  [-260, -180, 46, 34, 0.5, 95], [-212, -206, 9, 9, 0, 80], [-300, -150, 12, 10, 0, 62], // west mitten and spires
  [-60, 335, 170, 78, -0.15, 55],  // north mesa
  [-170, -345, 55, 48, 0.3, 112], [185, -370, 40, 44, 0, 86], // twin buttes flanking the core
  [125, 190, 30, 26, 0.8, 40], [-335, 95, 62, 40, 1.1, 60], [385, 255, 72, 60, 0.4, 66], [-430, -360, 50, 50, 0, 75], [40, -470, 80, 40, 0.2, 48],
];
// the great horned owl: neck pivot, eye (x, y, z, radius) in model space with the feet at the origin, how far the head turns, and the scale it stands at
const OWL = { pivot: [0, 0.335, -0.006], eye: [0.036, 0.413, 0.034, 0.0175], turn: 2.3, scale: 1.2 };
// slickrock domes: centre x, z, radius, height
const DOMES = [[-120, -110, 28, 9], [-150, -80, 22, 7], [-95, -140, 35, 11], [-170, -130, 26, 8], [-60, -95, 18, 5], [4, -47, 30, 2.6], [70, -120, 24, 6], [-205, -95, 20, 6]];
// slot canyon centre line through the east mesa, s = 0 (west mouth) .. 1 (east mouth)
const slotAt = (s) => [mix(126, 454, s), -40 + 15 * sin(s * 17) + 3.2 * sin(s * 41 + 1.3)];
const SLOTN = 72;
// half-width of the slot at its floor, and at height h up a wall Hh tall; side = -1 / 1 gives each wall its own curves
const slotW0 = (s) => 1.2 + 0.4 * sin(s * 61) + 0.25 * sin(s * 139 + 2) + 5 * exp(-(((s - 0.52) / 0.035) ** 2)) + 2.2 * exp(-(((s - 0.2) / 0.02) ** 2));
const slotHW = (s, h, side, Hh) => {
  const u = clamp(h / Hh, 0, 1);
  return max(0.45, slotW0(s) + (3 + 0.07 * Hh) * u ** 2.2 * (1 + 0.3 * sin(s * 23 + side)) + sstep(0, 3, h) * (0.6 * sin(h * 0.5 + 4 * sin(s * 37 + side * 2.1) + side) + 0.3 * sin(h * 0.85 - s * 90 + side * 5)) + 0.25 * sin(s * 210 + h * 0.2 + side * 3));
};
// teddy bear cholla joints: length along the axis and sideways bend at the tip in metres at scale 1, and the widest radius;
// then the tubercles: how many around, row spacing along the joint, how far each row turns, height, and width as a share of the spacing
const CJ_LEN = [0.07, 0.095, 0.12, 0.145], CJ_BEND = [0.04, 0.07, 0.05, 0.03], CJ_R = 0.022;
const CJ_AROUND = 12, CJ_ROW = 0.0095, CJ_TWIST = 0.17, CJ_TUB = 0.0022, CJ_TUBW = 0.72;
// areole slots per joint shape: one per tubercle of the longest shape, less its neck row
const CJ_MAXA = (round(max(...CJ_LEN) / CJ_ROW) - 1) * CJ_AROUND;
// joshua trees: bark plates are JT_ASPECT times longer than wide, trees shrink away by JT_FADE m, and each leaf
// density has its leaves per rosette and rows along a leaf
const JT_ASPECT = 2.4, JT_FADE = 900, JT_LEAVES = [360, 150, 60, 20], JT_ROWS = [5, 4, 3, 2];
const f1 = (v) => (Number.isInteger(v) ? v + '.' : '' + v);
const LAYOUT = `const NM=${MESAS.length};const MS=array<vec4f,${MESAS.length * 2}>(${MESAS.map((m) => `vec4f(${m.slice(0, 4).map(f1)}),vec4f(${f1(m[4])},${f1(m[5])},0.,0.)`)});
const ND=${DOMES.length};const DM=array<vec4f,${DOMES.length}>(${DOMES.map((d) => `vec4f(${d.map(f1)})`)});
const NS=${SLOTN};const SL=array<vec2f,${SLOTN + 1}>(${Array.from({ length: SLOTN + 1 }, (_, i) => `vec2f(${slotAt(i / SLOTN).map((v) => v.toFixed(2))})`)});`;

// sky geometry at time 0, in world axes: galactic core, galactic pole, celestial pole, sun (below the horizon)
const GC = norm3([0, sin(24 * DEG), -cos(24 * DEG)]), GP = norm3(cross(GC, norm3([-0.35, 0.93, 0.1]))), GB = cross(GP, GC);
const POLE = [0, sin(37.5 * DEG), cos(37.5 * DEG)], SUN = norm3([0.78, -0.42, 0.46]);
const v3 = (v) => `vec3f(${v.map((x) => x.toFixed(5))})`;

// ---- hash noise for the load-time bakes ----
const BAKE_NOISE = /*wgsl*/`
fn ih(p: vec2i) -> f32 { var h = bitcast<u32>(p.x)*374761393u + bitcast<u32>(p.y)*668265263u; h = (h ^ (h >> 13u))*1274126177u; return f32(h ^ (h >> 16u))/4294967296.0; }
fn ih3(p: vec3i) -> f32 { var h = bitcast<u32>(p.x)*374761393u + bitcast<u32>(p.y)*668265263u + bitcast<u32>(p.z)*2147483647u; h = (h ^ (h >> 13u))*1274126177u; return f32(h ^ (h >> 16u))/4294967296.0; }
fn gr(i: vec2i, f: vec2f) -> f32 { let a = ih(i)*6.2831853; return dot(vec2f(cos(a), sin(a)), f); }
// gradient noise, about 0..1: no grid-aligned creases in the terrain
fn vn(p: vec2f) -> f32 { let i = vec2i(floor(p)); let f = fract(p); let u = f*f*f*(f*(f*6.-15.)+10.);
  return .5 + .85*mix(mix(gr(i, f), gr(i+vec2i(1,0), f-vec2f(1.,0.)), u.x), mix(gr(i+vec2i(0,1), f-vec2f(0.,1.)), gr(i+vec2i(1,1), f-vec2f(1.,1.)), u.x), u.y); }
fn fbm(p: vec2f, o: i32) -> f32 { var s = 0.; var a = .5; var q = p; for (var i = 0; i < o; i++) { s += a*vn(q); q = mat2x2f(1.6,1.2,-1.2,1.6)*q + vec2f(17.3,9.1); a *= .5; } return s; }
fn vn3(p: vec3f) -> f32 { let i = vec3i(floor(p)); let f = fract(p); let u = f*f*(3.-2.*f);
  return mix(mix(mix(ih3(i), ih3(i+vec3i(1,0,0)), u.x), mix(ih3(i+vec3i(0,1,0)), ih3(i+vec3i(1,1,0)), u.x), u.y),
             mix(mix(ih3(i+vec3i(0,0,1)), ih3(i+vec3i(1,0,1)), u.x), mix(ih3(i+vec3i(0,1,1)), ih3(i+vec3i(1,1,1)), u.x), u.y), u.z); }
fn fbm3(p: vec3f, o: i32) -> f32 { var s = 0.; var a = .5; var q = p; for (var i = 0; i < o; i++) { s += a*vn3(q); q = q*2.03 + vec3f(11.7,5.3,7.1); a *= .5; } return s; }
`;
const FULLTRI = /*wgsl*/`
@vertex fn vsFull(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u)*4.-1., f32(i >> 1u)*4.-1., 0., 1.); }
`;

// ---- terrain height bake: target 0 = height in metres, target 1 = wash, rock, vegetation, slot floor ----
const SH_HEIGHT = /*wgsl*/`
${BAKE_NOISE}${FULLTRI}${LAYOUT}
struct U { org: vec4f };  // world x, z of texel 0, metres per texel
@group(0) @binding(0) var<uniform> u: U;
// height fraction of a mesa at e metres outside its rim: cap cliff, bench, second cliff, talus
fn prof(e: f32, k: f32) -> f32 {
  let c1 = smoothstep(-1.*k, 2.5*k, e); let b1 = clamp((e-2.5*k)/(6.*k), 0., 1.);
  let c2 = smoothstep(8.5*k, 11.*k, e); let ta = clamp((e-11.*k)/(26.*k), 0., 1.);
  return 1. - .42*c1 - .08*b1 - .22*c2 - .28*(1.-(1.-ta)*(1.-ta));
}
fn mesa(p: vec2f, c: vec2f, r: vec2f, rot: f32, T: f32, ht: ptr<function, f32>, rock: ptr<function, f32>) {
  let cs = cos(rot); let sn = sin(rot); let q0 = p - c; let q = vec2f(q0.x*cs + q0.y*sn, -q0.x*sn + q0.y*cs);
  let mr = min(r.x, r.y); let k = T/70.*clamp(mr/50., .4, 1.);
  var e = (length(q/r) - 1.)*mr;
  if (e > 60.*k + 30.) { return; }
  e += (fbm(p/55. + c*.13, 4) - .5)*min(44., .7*mr) + (fbm(p/7., 3) - .5)*3.5*k;
  let h = T*prof(e, k)*(1. + .05*(fbm(p/38., 3) - .5));
  if (h > *ht) { *ht = h; }
  *rock = max(*rock, 1. - smoothstep(10.*k, 17.*k, e));
}
struct O { @location(0) h: vec4f, @location(1) m: vec4f };
@fragment fn fs(@builtin(position) fc: vec4f) -> O {
  let p = u.org.xy + (fc.xy - .5)*u.org.z; let rad = length(p);
  // desert floor: long swells, smaller rises, dry washes
  var b = 7.*(fbm(p/300., 5) - .5) + 1.7*(fbm(p/70., 4) - .5) + .3*(fbm(p/14., 3) - .5);
  b *= mix(.2, 1., smoothstep(12., 70., rad));
  let w1 = 1. - smoothstep(.010, .045, abs(fbm(p/240. + 3.7, 4) - .5));
  let w2 = 1. - smoothstep(.006, .03, abs(fbm(p/110. + 9.1, 3) - .47));
  var wash = max(w1, w2*.8)*smoothstep(10., 40., rad);
  var add = 0.; var rock = 0.;
  for (var i = 0; i < NM; i++) { mesa(p, MS[i*2].xy, MS[i*2].zw, MS[i*2+1].x, MS[i*2+1].y, &add, &rock); }
  // far field: scattered mesas on a 1100 m grid, kept clear of the playable square
  let cell = floor(p/1100.);
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let ci = vec2i(cell) + vec2i(i, j); let h1 = ih(ci); let h2 = ih(ci + vec2i(57, 113)); let h3 = ih(ci + vec2i(-31, 71));
    let c = (vec2f(ci) + .5 + (vec2f(h2, h3) - .5)*.55)*1100.; let r = mix(110., 360., h1*h1);
    if (ih(ci + vec2i(9, 5)) < .62 && length(c) - r > 830.) { mesa(p, c, vec2f(r, r*mix(.6, 1., h3)), h2*6.28, mix(60., 210., ih(ci + vec2i(3, 77))), &add, &rock); }
  } }
  for (var i = 0; i < ND; i++) {
    let e = length(p - DM[i].xy)/DM[i].z; let hd = DM[i].w*pow(max(1. - e*e, 0.), 1.5)*(1. + .5*(fbm(p/11., 3) - .5));
    add = max(add, hd); rock = max(rock, smoothstep(.15, .6, hd));
  }
  // the slot canyon: a narrow floor that opens upward
  var slot = 0.;
  if (p.x > 105. && p.x < 475. && p.y > -90. && p.y < 10.) {
    var d = 1e9; var s = 0.;
    for (var i = 0; i < NS; i++) {
      let a = SL[i]; let ab = SL[i+1] - a; let t = clamp(dot(p - a, ab)/dot(ab, ab), 0., 1.); let dd = length(p - a - ab*t);
      if (dd < d) { d = dd; s = (f32(i) + t)/f32(NS); }
    }
    // a flat-floored trench; the curved walls are a separate mesh that stands inside it
    let w0 = 1.2 + .4*sin(s*61.) + .25*sin(s*139. + 2.) + 5.*exp(-pow((s - .52)/.035, 2.)) + 2.2*exp(-pow((s - .2)/.02, 2.));
    add *= smoothstep(w0 + 16.5, w0 + 17.3, d); slot = 1. - smoothstep(w0 + 14., w0 + 16.5, d); rock *= 1. - slot; wash = max(wash, slot);
  }
  wash *= 1. - rock;
  let plateau = 170.*smoothstep(4300., 6800., rad)*(.6 + .8*fbm(p/1500., 3));
  let h = b - 1.4*wash*(1. - slot) + add + plateau;
  let veg = smoothstep(.42, .6, fbm(p/90. + 5., 3))*(1. - wash)*(1. - rock)*smoothstep(6., 22., rad);
  var o: O; o.h = vec4f(h, 0., 0., 1.); o.m = vec4f(wash, rock, veg, slot); return o;
}`;

// ---- normal + sky visibility bake from the height texture ----
const SH_NORMAL = /*wgsl*/`
${FULLTRI}
struct U { org: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var hT: texture_2d<f32>;
fn H(p: vec2i) -> f32 { let n = vec2i(textureDimensions(hT)); return textureLoad(hT, clamp(p, vec2i(0), n - 1), 0).r; }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy); let ts = u.org.z; let h = H(p);
  let n = normalize(vec3f(H(p - vec2i(1, 0)) - H(p + vec2i(1, 0)), 2.*ts, H(p - vec2i(0, 1)) - H(p + vec2i(0, 1))));
  // how much of the sky each point sees: highest horizon in 12 directions
  var vis = 0.;
  for (var i = 0; i < 12; i++) {
    let a = (f32(i) + .5)*.5236; let d = vec2f(cos(a), sin(a)); var mx = 0.;
    for (var k = 0; k < 7; k++) { let r = 1.5*pow(1.75, f32(k)); mx = max(mx, (H(p + vec2i(round(d*r/ts))) - h - .15)/r); }
    vis += 1./(1. + mx*mx);
  }
  return vec4f(n.x*.5 + .5, n.z*.5 + .5, vis/12., 1.);
}`;

// ---- generic mip downsample ----
const SH_MIP = /*wgsl*/`
${FULLTRI}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var ls: sampler;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f { return textureSampleLevel(src, ls, fc.xy*2./vec2f(textureDimensions(src)), 0.); }`;

// ---- the Milky Way, baked once into a cube map: rgb = starlight, a = hydrogen-alpha emission ----
const SH_GALAXY = /*wgsl*/`
${BAKE_NOISE}${FULLTRI}
struct U { face: vec4f };  // face index, size
@group(0) @binding(0) var<uniform> u: U;
const C = ${v3(GC)}; const P = ${v3(GP)}; const B = ${v3(GB)};
// bright emission nebulae: galactic longitude, latitude, radius (radians), strength
const NEB = array<vec4f, 10>(vec4f(.105,-.021,.022,1.6), vec4f(.12,-.004,.012,1.), vec4f(.297,-.012,.016,1.2), vec4f(.262,-.012,.014,1.1), vec4f(1.48,-.017,.035,1.3),
  vec4f(1.37,.035,.06,.8), vec4f(-.12,.3,.05,.7), vec4f(-.5,-.03,.03,.9), vec4f(.49,.01,.02,.7), vec4f(-1.0,.0,.04,.8));
fn star(uv: vec2f, cell: f32, seed: i32, dens: f32, r: f32) -> vec3f {
  let id = vec2i(floor(uv/cell)); let k = vec2i(id.x + seed*1013, id.y + i32(u.face.x)*7919 + seed*331);
  if (ih(k) > dens) { return vec3f(0.); }
  let c = (vec2f(id) + .25 + .5*vec2f(ih(k + vec2i(11, 3)), ih(k + vec2i(5, 17))))*cell;
  let m = ih(k + vec2i(23, 41)); let I = pow(m, 9.)*1.4 + .02*m*m + .003;
  let t = ih(k + vec2i(7, 29)); let col = mix(mix(vec3f(1., .72, .5), vec3f(1., .95, .88), smoothstep(0., .5, t)), vec3f(.72, .82, 1.), smoothstep(.55, 1., t));
  let d = uv - c; return col*I*exp(-dot(d, d)/(r*r));
}
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let st = fc.xy/u.face.y*2. - 1.; var d: vec3f; let f = i32(u.face.x);
  if (f == 0) { d = vec3f(1., -st.y, -st.x); } else if (f == 1) { d = vec3f(-1., -st.y, st.x); } else if (f == 2) { d = vec3f(st.x, 1., st.y); }
  else if (f == 3) { d = vec3f(st.x, -1., -st.y); } else if (f == 4) { d = vec3f(st.x, -st.y, 1.); } else { d = vec3f(-st.x, -st.y, -1.); }
  d = normalize(d);
  let g = vec3f(dot(d, C), dot(d, B), dot(d, P)); let l = atan2(g.y, g.x); let b0 = asin(clamp(g.z, -1., 1.));
  let b = b0 - .018*sin(l*2. + .5);
  // smooth disk and bulge
  let cl = exp(-pow(abs(l)/1.3, 1.6));
  let th = mix(.055, .10, cl);
  let warp = fbm3(g*3., 4) - .5;
  let bw = b + warp*.06;
  var disk = (.035 + .26*cl)*exp(-pow(abs(bw)/th, 1.35));
  let bulge = .55*exp(-pow(l*l/.05 + bw*bw/.02, .7));
  // star clouds: soft mottling at several scales
  let gs = vec3f(g.x, g.y, g.z*1.5);
  let cs = fbm3(g*9. + 3.1, 5); let cs2 = fbm3(g*31. + 8.3, 4);
  let mott = (.45 + 1.1*cs)*(.78 + .44*cs2);
  disk *= mott;
  // dust: the Great Rift splitting the band, ragged lanes beside it, streamers reaching out near the core
  let wig = fbm3(gs*5. + 2.2, 4) - .5;
  let rc = .022 + .05*wig + .02*sin(l*2.3 + .6);
  let riftOn = smoothstep(-.42, -.12, l)*(1. - smoothstep(1.25, 1.8, l));
  let dn = fbm3(gs*13. + 7.7, 6); let dn2 = fbm3(gs*38. + 1.3, 4);
  var tau = 3.2*exp(-pow((b - rc)/(.016 + .022*cl), 2.))*riftOn*smoothstep(.22, .5, dn*.7 + dn2*.3);
  tau += 3.*smoothstep(.47, .68, dn*.75 + dn2*.25)*exp(-pow((b - rc*.5)/(.05 + .07*cl), 2.));
  tau += 1.5*smoothstep(.52, .7, fbm3(g*7. + 4.9, 5))*exp(-pow(b/.22, 2.))*exp(-pow(l/.55, 2.));
  let ex = exp(-tau*vec3f(.70, 1., 1.36));
  let dcol = mix(vec3f(.72, .83, 1.), vec3f(1., .9, .74), cl*.75);
  var col = (disk*dcol + bulge*vec3f(1., .79, .54)*(.6 + .8*cs)*(.85 + .3*cs2))*ex;
  // unresolved background, slightly brighter toward the plane
  col += vec3f(.013, .020, .033)*(1. + .5*exp(-abs(b)/.3));
  // hydrogen-alpha: named nebulae, a ragged strip along the plane, and big faint loops
  var ha = 0.;
  for (var i = 0; i < 10; i++) { let n = NEB[i]; var dl = l - n.x; let q = vec2f(dl*cos(b0), b0 - n.y)/n.z; ha += n.w*exp(-dot(q, q)*(1.5 + 2.*cs2)); }
  ha += smoothstep(.56, .78, fbm3(gs*34. + 4.4, 4))*exp(-pow(b/.04, 2.))*(.25 + .6*cl)*1.4;
  ha += smoothstep(.5, .9, fbm3(g*7. + 2.2, 5))*exp(-pow(b/.3, 2.))*.07;
  ha *= .25 + .75*ex.x;
  // a touch of blue reflection nebula and yellow near the Rho Ophiuchi region
  let ro = vec2f(l + .12, b0 - .3)/.06; col += vec3f(.03, .022, .01)*exp(-dot(ro + vec2f(.5, .3), ro + vec2f(.5, .3))*1.5);
  // faint stars, denser in the band and hidden by dust
  let dens = clamp(.035 + 2.2*(disk + bulge)*ex.y + .12*exp(-abs(b)/.25), 0., .95);
  col += star(fc.xy, 3.6, 1, dens, .62)*.6 + star(fc.xy, 9., 2, dens + .1, .8)*1.5 + star(fc.xy, 2.4, 3, dens, .5)*.25*(.2 + (disk + bulge)*3.);
  return vec4f(col, ha);
}`;

// ---- shared by every scene shader: the per-view uniform block ----
const SH_G = /*wgsl*/`
struct G {
  vp: mat4x4f,     // world to clip
  lvp: mat4x4f,    // world to flashlight clip
  sky: mat4x4f,    // sky to world rotation
  cam: vec4f,      // camera position, time
  rx: vec4f,       // view ray basis x, exposure
  ry: vec4f,       // view ray basis y, hydrogen-alpha sensitivity
  rz: vec4f,       // view direction, sky time
  lpos: vec4f,     // flashlight position, intensity (0 = off)
  ldir: vec4f,     // flashlight direction, 0 white, 1 ultraviolet, 2 red
  lup: vec4f,      // flashlight up, twinkle amount
  res: vec4f,      // target width, height, star size, wheel angle
  misc: vec4f,     // gust level, wind time, sub-frame span of the sky in seconds, highlight peak (1 is sdr white)
};
@group(0) @binding(0) var<uniform> g: G;
fn qrot(q: vec4f, v: vec3f) -> vec3f { return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
// a joshua tree's sway where it gives k metres per unit of gust; o is the tree's foot and r its seed. the wood and the
// leaves share it, so the rosettes stay on their branch tips
fn treeSway(o: vec3f, r: f32, k: f32) -> vec3f {
  let gust = (.25 + g.misc.x)*(.6 + .4*sin(dot(o.xz, vec2f(.045, .017)) - g.misc.y*.7));
  let sw = k*gust*(.5 + .5*sin(g.misc.y*1.3 + r*6.3));
  return vec3f(.95, 0., .3)*sw*.5 + vec3f(-.3, 0., .95)*sw*.12*sin(g.misc.y*2.3 + r*11.);
}
// vertex position of an instanced mesh, shared by the colour and shadow passes
struct MP { p: vec3f, n: vec3f };
fn meshPos(p0: vec3f, n0: vec3f, a: vec4f, i0: vec4f, i1: vec4f, i2: vec4f) -> MP {
  var p = p0; var n = n0;
  if (a.w == 2.) { let c = cos(g.res.w); let s = sin(g.res.w); p = vec3f(p.x*c - p.y*s, p.x*s + p.y*c, p.z); n = vec3f(n.x*c - n.y*s, n.x*s + n.y*c, n.z); }
  if (a.w == 3.) { p.z += a.y*sin(i2.y + 3.14159*(step(0., p.x) + step(0., p.z))); p.y += a.y*.3*abs(cos(i2.y)); }
  // the visitor beaming out: it shimmers, thins to a thread of light and is pulled upward
  if (i32(a.x + .5) == 17 && i2.z > 0.) {
    let b = i2.z;
    p = vec3f(p.xz*(1. - .97*smoothstep(.3, 1., b))*(1. + .07*b*sin(p.y*55. + g.cam.w*35.)), p.y*(1. + 1.8*b*b)).xzy;
  }
  let fade = 1. - smoothstep(.72, 1., distance(i0.xyz, g.cam.xyz)/i2.w);
  var w = qrot(i1, p*i0.w*fade) + i0.xyz;
  if (floor(a.w) == 1.) {
    let ph = dot(w.xz, vec2f(.045, .017)) - g.misc.y*.7;
    let gust = (.25 + g.misc.x)*(.6 + .4*sin(ph)) ;
    let sw = a.y*i0.w*gust*(.5 + .5*sin(g.misc.y*2.1 + i2.x*6.3 + w.x*.8 + w.y*1.7));
    w += vec3f(.95, 0., .3)*sw*.5 + vec3f(-.3, 0., .95)*sw*.12*sin(g.misc.y*3.3 + i2.x*11.);
  }
  // joshua wood: the mode's fraction carries bark plates, not motion
  if (floor(a.w) == 4.) { w += treeSway(i0.xyz, i2.x, a.y*i0.w); }
  var o: MP; o.p = w; o.n = qrot(i1, n); return o;
}
struct T { org: vec4f, flags: vec4f };  // world x, z of texel 0, metres per texel, texture size; 1 = far ring
@group(1) @binding(0) var<uniform> t: T;
@group(1) @binding(1) var hT: texture_2d<f32>;
fn terrainPos(a: vec3f, inst: vec4f) -> vec3f {
  let xz = inst.xy + a.xy*inst.z;
  let tc = vec2i(clamp(round((xz - t.org.xy)/t.org.z), vec2f(0.), vec2f(t.org.w - 1.)));
  return vec3f(xz.x, textureLoad(hT, tc, 0).r - a.z*inst.z*.05 - t.flags.x*2., xz.y);
}
`;

// ---- cholla spines, shared by the colour and shadow passes ----
// thin cones growing from each joint's areoles, drawn as ribbons facing the eye or the flashlight. a ribbon is never
// narrower than a pixel; when the spine is thinner its cover drops to the share of the pixel it fills. the draw's base
// vertex carries the joint shape in bits 20-21 and the density in bit 22: all 8 spines of each areole, or 3 of them
const SH_SPINE = /*wgsl*/`
@group(1) @binding(4) var<storage, read> areo: array<vec4f>;
const SPA = 8u; const MAXA = ${CJ_MAXA}u;
// base and tip radius in metres at joint scale 1
const SR0 = .0005; const SR1 = .00008;
const OFF = vec4f(9., 9., 0., 1.);
fn pcg(v: u32) -> u32 { let s = v*747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s)*277803737u; return (w >> 22u) ^ w; }
fn unit(h: u32) -> f32 { return f32(h >> 8u)/16777216.; }
struct Spine { base: vec3f, dir: vec3f, nrm: vec3f, len: f32, rad: f32, age: f32, id: u32, ok: bool };
// spine q of a joint instance; the hashes start from the joint's position, which stays the same from frame to frame
fn spineAt(vi: u32, i0: vec4f, i1: vec4f, i2: vec4f) -> Spine {
  var s: Spine;
  let v = (vi >> 20u) & 3u; let perA = select(SPA, 3u, (vi >> 22u) == 1u);
  let q = (vi & 0xfffffu)/4u; let a = q/perA;
  // the sparser level keeps a spread-out subset of the full set
  let kf = (q % perA)*SPA/perA;
  let A = areo[(v*MAXA + a)*2u]; let B = areo[(v*MAXA + a)*2u + 1u];
  let jid = pcg(bitcast<u32>(i0.x) ^ pcg(bitcast<u32>(i0.y) ^ pcg(bitcast<u32>(i0.z))));
  let h0 = pcg(jid + a*131u + kf*7u + 17u); let h1 = pcg(h0); let h2 = pcg(h1);
  // inside a cone around the areole normal, the first spine near its centre, all bent a little up the joint
  let n = B.xyz;
  let t1 = normalize(cross(n, select(vec3f(1., 0., 0.), vec3f(0., 1., 0.), abs(n.y) < .9))); let t2 = cross(n, t1);
  let ct = mix(1., select(cos(1.4), cos(.17), kf == 0u), unit(h0)); let st = sqrt(max(1. - ct*ct, 0.));
  let ps = unit(h1)*6.2831853;
  let dj = normalize(n*ct + (t1*cos(ps) + t2*sin(ps))*st + vec3f(0., .3, 0.));
  // the same shrink as meshPos near the fade distance, so the spines stay on their joint
  let sc = i0.w*(1. - smoothstep(.72, 1., distance(i0.xyz, g.cam.xyz)/i2.w));
  s.base = i0.xyz + qrot(i1, A.xyz*sc); s.dir = qrot(i1, dj); s.nrm = qrot(i1, n);
  s.len = (.011 + .014*unit(h2))*select(1., 1.15, kf == 0u)*sc;
  s.rad = SR0*sc*f32(SPA)/f32(perA);
  s.age = clamp(i2.y + .25*(unit(pcg(h2)) - .5), 0., 1.);
  s.id = pcg(h2 + 7u);
  // the oldest spines on the trunk have mostly broken off
  s.ok = unit(pcg(h2 + 1u)) > i2.y*.55;
  return s;
}
// corner c of a spine's ribbon: bit 0 is base or tip, bit 1 the side. pm is one pixel in metres per metre away
struct Corner { p: vec3f, y: f32, cov: f32, t: f32 };
fn corner(s: Spine, c: u32, eye: vec3f, pm: f32) -> Corner {
  var o: Corner;
  o.t = f32(c & 1u); o.y = f32(c >> 1u)*2. - 1.;
  let p = s.base + s.dir*(s.len*o.t); let e = eye - p;
  let side = normalize(cross(s.dir, e) + vec3f(1e-7, 0., 0.));
  let r = mix(s.rad, s.rad*(SR1/SR0), o.t); let w = max(r, .75*length(e)*pm);
  o.cov = r/w; o.p = p + side*(w*o.y);
  return o;
}
// whether a joint and its spines lie wholly outside the view of matrix m, tested on a sphere before any spine is built
fn jointOut(m: mat4x4f, i0: vec4f) -> bool {
  let r = .25*i0.w; let c = m*vec4f(i0.xyz, 1.); let w = length(vec3f(m[0].w, m[1].w, m[2].w));
  let rx = r*(length(vec3f(m[0].x, m[1].x, m[2].x)) + w); let ry = r*(length(vec3f(m[0].y, m[1].y, m[2].y)) + w);
  return c.w < -r*w || abs(c.x) - c.w > rx || abs(c.y) - c.w > ry;
}
// a cylinder's cover across the ribbon, averaging 1
fn spineCover(cov: f32, y: f32) -> f32 { return min(1., cov*1.5*(1. - y*y)); }`;

// ---- joshua tree leaves, shared by the colour and shadow passes ----
// built from one rosette per branch tip: live leaves in a golden-angle spiral, the young ones upright in the middle and
// the old ones spread and drooping, then a skirt of dead leaves hanging back down the branch. each leaf is a v-folded
// blade, rows of edge, fold and edge vertices along it. sparser densities keep a spread-out subset of the leaves,
// widened to the same cover. a leaf is never narrower than a pixel; a thinner one is kept or dropped whole by the
// share of a pixel it covers against a fixed hash, so the cover is right and holds still. group 1 binding 4 holds the
// rosette table here, four vec4f to a rosette, and the vertex index carries the density in bits 20 and up
const SH_LEAF = /*wgsl*/`
const LN = array<u32, 4>(${JT_LEAVES.map((n) => n + 'u')}); const LR = array<u32, 4>(${JT_ROWS.map((n) => n + 'u')});
const GOLDEN = 2.3999632; const LIVE_FRAC = .4; const LEAF_W = .012;
struct Leaf { base: vec3f, d: vec3f, s: vec3f, u: vec3f, len: f32, w: f32, droop: f32, stiff: f32, ph: f32, alb: vec3f, live: f32, h: f32 };
// leaf j of the full set in rosette id, drawn at density lod
fn leafAt(id: u32, lod: u32, q: u32) -> Leaf {
  var o: Leaf;
  let r0 = areo[id*4u]; let r1 = areo[id*4u + 1u]; let r2 = areo[id*4u + 2u];
  let nFull = LN[0]; let j = q*nFull/LN[lod];
  // a skirt at a fork (negative shag) is all dead leaves
  let skirt = r2.x < 0.; let shag = abs(r2.x); let size = r0.w; let rad = r2.y;
  let nLive = select(u32(f32(nFull)*LIVE_FRAC), 0u, skirt);
  let h0 = pcg(id*7919u + j*31u + 5u); let h1 = pcg(h0); let h2 = pcg(h1);
  let ax = qrot(r1, vec3f(0., 1., 0.)); let t1 = qrot(r1, vec3f(1., 0., 0.)); let t2 = qrot(r1, vec3f(0., 0., 1.));
  var radial: vec3f;
  if (j < nLive) {
    let f = (f32(j) + .5)/f32(nLive); let az = f32(j)*GOLDEN + r2.z*6.2831853;
    radial = cos(az)*t1 + sin(az)*t2;
    let th = .08 + 1.85*sqrt(f) + .15*(unit(h0) - .5);
    o.base = r0.xyz - ax*(.1*size*f) + radial*(rad*.7);
    o.d = normalize(ax*cos(th) + radial*sin(th));
    o.len = (.2 + .12*unit(h1))*size*(.75 + .25*sqrt(f)); o.droop = .12*f*f; o.stiff = 1.;
    // live leaves dull blue-green to yellow-green
    o.alb = mix(vec3f(.05, .085, .06), vec3f(.085, .11, .05), unit(h2))*(.85 + .3*unit(pcg(h2))); o.live = 1.;
  } else {
    let f = (f32(j - nLive) + .5)/f32(nFull - nLive); let az = f32(j)*GOLDEN*1.13 + r2.z*3.1;
    radial = cos(az)*t1 + sin(az)*t2;
    // pressed back against the branch, flaring out a little at the bottom of the skirt
    let th = 3.14159265 - .1 - .3*unit(h0)*(.2 + f);
    o.base = r0.xyz - ax*(select(.1*size, 0., skirt) + shag*f) + radial*rad;
    o.d = normalize(ax*cos(th) + radial*sin(th));
    // many broken off short
    let br = unit(pcg(h1 + 7u));
    o.len = (.08 + .22*unit(h1))*size*select(1., .4 + .4*br, br < .35); o.droop = .04; o.stiff = .6;
    // dead ones weathered grey to grey-brown
    o.alb = mix(vec3f(.10, .09, .075), vec3f(.055, .05, .045), unit(h2))*(.75 + .5*unit(pcg(h2 + 3u))); o.live = 0.;
  }
  // a little twist about the leaf
  let tw = (unit(pcg(h1 + 3u)) - .5)*.8;
  let s0 = normalize(cross(o.d, radial) + ax*1e-4); let u0 = cross(s0, o.d);
  o.s = s0*cos(tw) + u0*sin(tw); o.u = cross(o.s, o.d);
  o.w = LEAF_W*size*f32(nFull)/f32(LN[lod])*select(1.1, 1.3, j < nLive);
  o.ph = unit(h2 + 9u); o.h = unit(pcg(h2 + 11u));
  return o;
}
struct LP { p: vec3f, n: vec3f, t: f32, ok: bool, alb: vec3f, live: f32 };
// vertex vi of a leaf in rosette id, widened to at least pm metres per metre from the eye at e
fn leafVert(vi: u32, id: u32, e: vec3f, pm: f32) -> LP {
  var o: LP;
  let lod = vi >> 20u; let lv = vi & 0xfffffu; let R = LR[lod];
  let L = leafAt(id, lod, lv/(3u*R));
  let r2 = areo[id*4u + 2u]; let r3 = areo[id*4u + 3u];
  // the same shrink towards the foot as the wood near the fade distance
  let fade = 1. - smoothstep(.72, 1., distance(r3.xyz, g.cam.xyz)/${f1(JT_FADE)});
  let row = (lv % (3u*R))/3u; let col = lv % 3u;
  let t = f32(row)/f32(R - 1u); o.t = t;
  // kept or dropped whole by its cover at the middle
  let mid = r3.xyz + (L.base + L.d*(L.len*.5) - r3.xyz)*fade;
  o.ok = L.w*.59*fade > pm*distance(mid, e)*L.h;
  // stiff blade: widest just above the base, a long taper to the spine at the tip
  let w = L.w*fade*pow(1. - t, .75)*(.75 + .25*smoothstep(0., .15, t));
  let along = r3.xyz + (L.base + L.d*(L.len*t) - vec3f(0., L.droop*L.len*t*t, 0.) - r3.xyz)*fade;
  let ww = max(w, pm*distance(along, e));
  let side = f32(col) - 1.;
  // the fold: the middle sits below the edges, a keel under a shallow channel
  let keel = select(0., .3*ww, col == 1u);
  // the tree's sway at the tip of its branch, and the leaf's own flutter growing along it
  let gust = .25 + g.misc.x;
  let fl = (vec3f(.95, 0., .3)*(.6 + .4*sin(g.misc.y*2.3 + L.ph*6.2831853)) + vec3f(-.3, 0., .95)*.25*sin(g.misc.y*(7.3 + 3.*L.ph) + L.ph*17.))*gust*.04/L.stiff;
  o.p = along + L.s*(side*.5*ww) - L.u*keel + treeSway(r3.xyz, r2.w, r3.w) + fl*(L.len*fade*t*t);
  o.n = normalize(L.u*.5 - L.s*(side*.3));
  o.alb = L.alb; o.live = L.live;
  return o;
}`;

// ---- flashlight shadow map: depth only ----
const SH_SHADOW = /*wgsl*/`
${SH_G}
${SH_SPINE}
${SH_LEAF}
@vertex fn vsLeaf(@builtin(vertex_index) vi: u32, @location(0) id: u32) -> @builtin(position) vec4f {
  // one shadow texel per metre from the light, as for the spines
  let l = leafVert(vi, id, g.lpos.xyz, 2.2214/2048.);
  if (!l.ok) { return OFF; }
  return g.lvp*vec4f(l.p, 1.);
}
@vertex fn vsT(@location(0) a: vec3f, @location(1) inst: vec4f) -> @builtin(position) vec4f { return g.lvp*vec4f(terrainPos(a, inst), 1.); }
@vertex fn vsM(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) a: vec4f, @location(3) i0: vec4f, @location(4) i1: vec4f, @location(5) i2: vec4f) -> @builtin(position) vec4f {
  return g.lvp*vec4f(meshPos(p, n, a, i0, i1, i2).p, 1.);
}
// spine shadows: each stretch of a spine is in or out by a fixed hash, so the shadow holds still and its average darkness is right
struct PS { @builtin(position) pos: vec4f, @location(0) y: f32, @location(1) cov: f32, @location(2) t: f32, @location(3) @interpolate(flat) id: u32 };
@vertex fn vsSpine(@builtin(vertex_index) vi: u32, @location(0) i0: vec4f, @location(1) i1: vec4f, @location(2) i2: vec4f) -> PS {
  var o: PS; o.pos = OFF;
  let keep = 1. - i2.x;
  if (keep <= 0. || jointOut(g.lvp, i0)) { return o; }
  let s = spineAt(vi, i0, i1, i2);
  if (!s.ok) { return o; }
  // one shadow texel per metre from the light: the map spans 2 tan 48 over 2048 texels
  let c = corner(s, vi & 3u, g.lpos.xyz, 2.2214/2048.);
  o.pos = g.lvp*vec4f(c.p, 1.); o.y = c.y; o.cov = c.cov*keep; o.t = c.t; o.id = s.id;
  return o;
}
@fragment fn fsSpine(i: PS) { if (spineCover(i.cov, i.y) <= unit(pcg(i.id + u32(i.t*12.)))) { discard; } }`;

// ---- the scene ----
const SH_SCENE = /*wgsl*/`
${SH_G}
${SH_SPINE}
${SH_LEAF}
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var noiseT: texture_2d<f32>;
@group(0) @binding(3) var strataT: texture_2d<f32>;
@group(0) @binding(4) var shadowT: texture_depth_2d;
@group(0) @binding(5) var shadowS: sampler_comparison;
@group(0) @binding(6) var skyT: texture_cube<f32>;
@group(0) @binding(7) var glyphT: texture_2d<f32>;
@group(1) @binding(2) var nT: texture_2d<f32>;
@group(1) @binding(3) var mT: texture_2d<f32>;
const POLE = ${v3(POLE)}; const SUN = ${v3(SUN)}; const ECLN = ${v3(norm3(cross(SUN, GC.map((v, i) => v + 0.1 * GP[i]))))};

// ---- flashlight ----
// beam profile and squared distance: a hot spot, a wide corona, a faint spill, and the reflector's rings
fn spotP(P: vec3f) -> vec2f {
  let Lv = P - g.lpos.xyz; let d2 = dot(Lv, Lv); let L = Lv*inverseSqrt(d2); let c = dot(L, g.ldir.xyz);
  if (c < .68) { return vec2f(0., d2); }
  let ang = acos(min(c, 1.));
  // a uv torch has a tight beam and almost no spill
  let sw = select(1., .06, g.ldir.w == 1.);
  var s = exp(-ang*ang*160.) + sw*(.3*exp(-ang*ang*26.) + .05*exp(-ang*ang*7.5));
  s *= 1. + .05*sin(ang*95.)*exp(-ang*6.) + .25*exp(-pow((ang - .31)/.035, 2.))*exp(-ang*ang*7.5);
  let side = L - g.ldir.xyz*c; let q = vec2f(dot(side, g.lup.xyz), dot(side, cross(g.ldir.xyz, g.lup.xyz)));
  s *= (.94 + .12*textureSampleLevel(noiseT, smp, q*1.3 + .37, 1.).r)*smoothstep(.68, .76, c);
  return vec2f(s, d2);
}
// light reaching P: the inverse square law, with a small near limit for the size of the lens
// the lens is a few centimetres across, so close up the beam stops following the inverse square
fn spot(P: vec3f) -> f32 { let p = spotP(P); return p.x*g.lpos.w/(p.y + 2.5); }
// a softer falloff for dust in the air, which is integrated from right beside the lens
fn spotA(P: vec3f) -> f32 { let p = spotP(P); return p.x*g.lpos.w/(p.y + 25.); }
// flashlight shadows: the reflector is about 2 cm across, so edges are hard at contact and soften with the gap
// between blocker and receiver (PCSS); the bias follows the texel footprint and the slope, so no acne and no dark rim
const PD = array<vec2f, 12>(vec2f(-.326, -.406), vec2f(-.840, -.074), vec2f(-.696, .457), vec2f(-.203, .621), vec2f(.962, -.195), vec2f(.473, -.480),
  vec2f(.519, .767), vec2f(.185, -.893), vec2f(.507, .064), vec2f(.896, .412), vec2f(-.322, -.933), vec2f(-.792, -.598));
fn shadow(P: vec3f, N: vec3f, fc: vec2f) -> f32 {
  let cs = clamp(dot(N, normalize(g.lpos.xyz - P)), .02, 1.); let sn = sqrt(1. - cs*cs);
  let q0 = g.lvp*vec4f(P, 1.);
  if (q0.w <= 0.) { return 1.; }
  // one shadow texel in metres at this depth (the map spans 2 tan 48 over 2048 texels)
  let tx = q0.w*(2.2214/2048.);
  let q = g.lvp*vec4f(P + N*tx*(.5 + 1.5*sn), 1.);
  let uv = q.xy/q.w*vec2f(.5, -.5) + .5;
  let dR = q.w - tx*(.5 + .5*min(sn/cs, 6.)); let zR = .06/dR;
  // the taps turn per pixel so the filter's pattern dissolves into fine grain
  let a = 6.2832*fract(52.983*fract(dot(fc, vec2f(.06711, .00584))));
  let rot = mat2x2f(cos(a), sin(a), -sin(a), cos(a));
  // blocker search over six texels: the average depth of whatever stands between the light and P
  var sum = 0.; var n = 0.;
  for (var k = 0; k < 9; k++) {
    let o = select(rot*PD[k]*(6./2048.), vec2f(0.), k == 8);
    let z = textureLoad(shadowT, clamp(vec2i((uv + o)*2048.), vec2i(0), vec2i(2047)), 0);
    if (z > zR) { sum += .06/z; n += 1.; }
  }
  if (n == 0.) { return 1.; }
  let dB = sum/n;
  // penumbra width from similar triangles, at least a texel and a bit so edges never step
  let wp = clamp(.02*(dR - dB)/(dB*dR)/2.2214, 1.3/2048., 12./2048.);
  var lit = 0.;
  for (var k = 0; k < 12; k++) { lit += textureSampleCompareLevel(shadowT, shadowS, uv + rot*PD[k]*wp, zR); }
  // a blocker only a few texels in front is the surface's own crease under a grazing beam: fade it instead of drawing a line
  return mix(1., lit/12., smoothstep(2.*tx, 8.*tx, dR - dB));
}
// white, ultraviolet, or a dim deep red that keeps night vision
fn lcol() -> vec3f { return select(select(vec3f(1., .80, .58)*.42, vec3f(.20, .06, .62)*.012, g.ldir.w == 1.), vec3f(1., .045, .015)*.1, g.ldir.w == 2.); }
fn luv() -> f32 { return select(0., 1., g.ldir.w == 1.); }
// light scattered by dust in the beam between the eye and P
fn beam(P: vec3f, fc: vec2f) -> vec3f {
  if (g.lpos.w <= 0.) { return vec3f(0.); }
  let v = P - g.cam.xyz; let dist = length(v); let dir = v/dist; let tm = min(dist, 45.);
  let j = fract(52.9829189*fract(dot(floor(fc), vec2f(.06711056, .00583715))));
  var acc = 0.;
  for (var i = 0; i < 8; i++) { let a = (f32(i) + j)/8.; acc += spotA(g.cam.xyz + dir*(tm*a*a))*a; }
  return lcol()*acc*tm*.15*.00022;
}
struct S { alb: vec3f, n: vec3f, rough: f32, spec: f32, fl: vec3f, em: vec3f };
// light from the whole night sky on a surface facing n, already divided by pi:
// the Milky Way and stars as 9 spherical harmonics baked from the sky cube, turning with the sky,
// plus airglow and haze that brighten towards the horizon, and the faint glow of the sand below
const SKY_SH = array<vec3f, 9>(SKYSH_); const AMB = AMBV_;
fn skyAmb(n: vec3f) -> vec3f {
  let d = transpose(mat3x3f(g.sky[0].xyz, g.sky[1].xyz, g.sky[2].xyz))*n;
  var e = SKY_SH[0] + SKY_SH[1]*d.y + SKY_SH[2]*d.z + SKY_SH[3]*d.x + SKY_SH[4]*(d.x*d.y) + SKY_SH[5]*(d.y*d.z)
        + SKY_SH[6]*(3.*d.z*d.z - 1.) + SKY_SH[7]*(d.x*d.z) + SKY_SH[8]*(d.x*d.x - d.y*d.y);
  let up = .5 + .5*n.y; let side = 1. - n.y*n.y;
  e = max(e, vec3f(0.))*(.35 + .65*up) + vec3f(.0046, .0048, .0044)*up + vec3f(.0036, .0035, .0034)*side + vec3f(.0021, .0018, .0016)*(1. - up);
  // balanced like a night photograph: the sky reads blue, the ground it lights keeps its warmth
  return e*AMB*vec3f(1.3, 1., .68);
}
// rough diffuse (Oren-Nayar, Fujii's form) with the opposition surge of dusty ground lit from beside the eye
fn diffuse(n: vec3f, L: vec3f, V: vec3f, r: f32) -> f32 {
  // oren-nayar (fujii) with a little wrap for light scattered past the terminator by the microsurface
  let d = dot(n, L); let nl = max(d, 0.); let nv = max(dot(n, V), 1e-3); let lv = dot(L, V);
  let s = lv - nl*nv; let t = select(1., max(max(nl, nv), .35), s > 0.);
  let sg = r*.5; let A = 1./(1. + .2878*sg);
  let surge = 1. + .3*r*exp(-acos(clamp(lv, -1., 1.))*18.);
  return max((d + .35)/1.35, 0.)*A*(1. + sg*s/t)*surge;
}
fn shade(s: S, P: vec3f, Ng: vec3f, ao: f32, fc: vec2f) -> vec4f {
  let V = normalize(g.cam.xyz - P);
  var col = s.alb*skyAmb(s.n)*ao;
  if (g.lpos.w > 0.) {
    let I = spot(P);
    if (I > 0.) {
      let L = normalize(g.lpos.xyz - P); let sh = shadow(P, Ng, fc);
      // bump normals cannot light a face the geometry turns away
      let gm = smoothstep(-.15, .2, dot(Ng, L));
      let ndl = diffuse(s.n, L, V, s.rough)*gm;
      // Blinn-Phong highlight, normalised so a tighter lobe is brighter rather than just smaller
      let H = normalize(L + V); let pw = 4./(s.rough*s.rough);
      let sp = pow(max(dot(s.n, H), 0.), pw)*min((pw + 2.)*.125, 6.)*s.spec*max(dot(s.n, L), 0.)*gm;
      col += ((s.alb*ndl + sp)*lcol() + s.fl*luv()*(.35 + .65*ndl))*I*sh;
    }
  }
  return vec4f(col + s.em + beam(P, fc), 1.);
}

// ---- sandstone ----
fn strata(y: f32, lod: f32) -> vec4f { return textureSampleLevel(strataT, smp, vec2f(y/96., .5), lod); }
// nA: noise at 9 m (xz), nW: wall noise, hW: wall bump gradient
fn rockS(P: vec3f, N: vec3f, nA: vec4f, nW: vec4f, gW: vec2f, dist: f32) -> S {
  let wall = smoothstep(.85, .55, N.y);
  let lod = log2(max(dist*.012, 1.));
  let y = P.y + .7*(nA.r - .5) + .02*(P.x*.7 + P.z*.4) + .35*sin(dot(P.xz, vec2f(.31, .27)))*wall;
  let st = strata(y, lod); let fine = strata(y*6.3, lod + 2.6);
  var alb = st.rgb*vec3f(1.40, .92, .56)*(.72 + .56*fine.a)*(.95 + .1*nW.r)*(1. + .12*sin(y*5.)*wall*exp(-dist*.015));
  // desert varnish: dark streaks running down the faces
  let streak = textureSampleLevel(noiseT, smp, vec2f((P.x + P.z)*.043, P.y*.007), lod*.6);
  let varn = wall*smoothstep(.35, .95, streak.r*.8 + .2*nA.g);
  alb = mix(alb, alb*vec3f(.6, .5, .46), varn*.14);
  // flat tops and ledges collect pale sand
  alb = mix(alb, vec3f(.5, .37, .26)*(.8 + .4*nW.g), (1. - wall)*.45);
  var s: S; s.alb = alb; s.rough = .9; s.spec = .03; s.fl = vec3f(0.); s.em = vec3f(0.);
  // ledges: harder beds stand proud
  let dy = clamp((strata(y + .12, lod).a - strata(y - .12, lod).a) + .5*(strata((y + .03)*6.3, lod + 2.6).a - strata((y - .03)*6.3, lod + 2.6).a), -.3, .3);
  let tx = normalize(vec3f(N.z, 0., -N.x) + vec3f(1e-4, 0., 0.));
  s.n = normalize(N + (vec3f(0., -dy*1.6, 0.) + tx*gW.x*1.5 + vec3f(0., gW.y*1.5, 0.))*wall*exp(-dist*.02));
  return s;
}
fn sat(c: vec3f, k: f32) -> vec3f { let l = dot(c, vec3f(.3, .5, .2)); return max(mix(vec3f(l), c, k), vec3f(0.)); }

// ---- terrain ----
struct TV { @builtin(position) pos: vec4f, @location(0) wp: vec3f };
@vertex fn vsT(@location(0) a: vec3f, @location(1) inst: vec4f) -> TV { var o: TV; o.wp = terrainPos(a, inst); o.pos = g.vp*vec4f(o.wp, 1.); return o; }
@fragment fn fsT(i: TV) -> @location(0) vec4f {
  let P = i.wp; let dist = distance(P, g.cam.xyz);
  let uv = (P.xz - t.org.xy)/(t.org.z*t.org.w) + .5/t.org.w;
  let nt = textureSample(nT, smp, uv); let mt = textureSample(mT, smp, uv);
  let nxz = nt.xy*2. - 1.; let N = normalize(vec3f(nxz.x, sqrt(max(1. - dot(nxz, nxz), .0004)), nxz.y));
  let nA = textureSample(noiseT, smp, P.xz*.11);
  let uvB = P.xz*1.37; let e = .012;
  let nB = textureSample(noiseT, smp, uvB); let nBx = textureSample(noiseT, smp, uvB + vec2f(e, 0.)); let nBz = textureSample(noiseT, smp, uvB + vec2f(0., e));
  let nD = textureSample(noiseT, smp, vec2f(P.x*.8 + P.z*.6, P.z*.8 - P.x*.6)*.019);
  let uvC = vec2f(P.x*.6 - P.z*.8, P.z*.6 + P.x*.8)*.31; let nC = textureSample(noiseT, smp, uvC); let nCx = textureSample(noiseT, smp, uvC + vec2f(e, 0.)); let nCz = textureSample(noiseT, smp, uvC + vec2f(0., e));
  // wall noise: two side projections blended by which way the face points
  let wz = smoothstep(.25, .75, abs(N.z)/(abs(N.x) + abs(N.z) + 1e-4));
  let uvX = vec2f(P.z, P.y*1.4)*.23; let uvZ = vec2f(P.x, P.y*1.4)*.23;
  let nW0 = mix(textureSample(noiseT, smp, uvX), textureSample(noiseT, smp, uvZ), wz);
  let nW = nW0*.6 + mix(textureSample(noiseT, smp, uvX*4.7), textureSample(noiseT, smp, uvZ*4.7), wz)*.4;
  let gW = vec2f(mix(textureSample(noiseT, smp, uvX + vec2f(e, 0.)).r, textureSample(noiseT, smp, uvZ + vec2f(e, 0.)).r, wz) - nW0.r,
                 mix(textureSample(noiseT, smp, uvX + vec2f(0., e)).r, textureSample(noiseT, smp, uvZ + vec2f(0., e)).r, wz) - nW0.r)/e*.05;
  let rock = smoothstep(.35, .65, mt.g + (nD.g - .5)*.5 + smoothstep(.8, .55, N.y)*.6);
  var s = rockS(P, N, nA, nW, gW, dist);
  // sand, wash gravel, cryptobiotic crust
  let crust = smoothstep(.5, .66, nC.r*.35 + nD.g*.45 + nA.g*.2 + mt.b*.25 - mt.r)*(1. - mt.r);
  let hB = vec3f(nB.g*.5 + nB.b*.5*mt.r, nBx.g*.5 + nBx.b*.5*mt.r, nBz.g*.5 + nBz.b*.5*mt.r);
  let hC = vec3f(nC.b, nCx.b, nCz.b)*crust*.9 + vec3f(nC.r, nCx.r, nCz.r)*1.2 + vec3f(nC.g, nCx.g, nCz.g)*.6;
  let ripple = sin(dot(P.xz, vec2f(7.3, 2.9)) + nC.r*9.)*(1. - crust)*(1. - mt.r)*.5 + .5;
  let ripx = sin(dot(P.xz + vec2f(.03, 0.), vec2f(7.3, 2.9)) + nCx.r*9.)*(1. - crust)*(1. - mt.r)*.5 + .5;
  let ripz = sin(dot(P.xz + vec2f(0., .03), vec2f(7.3, 2.9)) + nCz.r*9.)*(1. - crust)*(1. - mt.r)*.5 + .5;
  let near = exp(-dist*.03);
  let bump = vec2f((hB.y - hB.x)*.06 + (hC.y - hC.x)*.10, (hB.z - hB.x)*.06 + (hC.z - hC.x)*.10)/e*.016*near + vec2f(ripx - ripple, ripz - ripple)*.35*exp(-dist*.08);
  let nS = normalize(N - vec3f(bump.x, 0., bump.y));
  var sand = mix(vec3f(.46, .30, .19), vec3f(.52, .36, .24), nD.r)*(.9 + .1*nA.r)*(.72 + .56*nB.g)*(.9 + .1*smoothstep(.08, .3, nB.b))*(.9 + .1*smoothstep(.1, .35, nC.b));
  sand = mix(sand, vec3f(.56, .42, .29)*(.92 + .16*nB.b), mt.r);         // pale gravel in the washes
  sand = mix(sand, vec3f(.27, .21, .16)*(.6 + .8*nC.b), crust*.4);     // dark lumpy crust
  // distant scrub reads as a darker speckle
  sand *= 1. - .3*mt.b*smoothstep(60., 200., dist)*(1. - smoothstep(.15, .45, nD.b));
  s.alb = mix(sand, s.alb, rock); s.n = normalize(mix(nS, s.n, rock));
  // quartz grains glint in the beam; a few pebbles fluoresce
  let glint = pow(nB.a, 14.)*near*(1. - crust);
  s.spec = mix(.05 + 6.*glint, .03, rock); s.rough = mix(.5, .9, rock);
  let fp = smoothstep(.93, .97, nB.a*.5 + nC.a*.5)*near;
  s.fl = mix(vec3f(1., .35, .08), vec3f(.2, 1., .4), step(.5, nA.a))*fp*3. + s.alb*vec3f(.005, .007, .03);
  var c = shade(s, P, N, nt.z*(.75 + .25*smoothstep(.2, .6, nC.r)), i.pos.xy);
  if (t.flags.x > .5) {
    // the far ring fades into the night air
    c = vec4f(mix(c.rgb, vec3f(.0075, .0085, .011), 1. - exp(-dist*.00022)), 1.);
    if (max(abs(P.x), abs(P.z)) < 509.) { discard; }
  }
  return c;
}

// ---- instanced meshes: rocks, plants, set pieces, animals ----
struct MV { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) a: vec4f, @location(3) lp: vec3f, @location(4) i2: vec4f, @location(5) ln: vec3f, @location(6) q: vec4f };
@vertex fn vsM(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) a: vec4f, @location(3) i0: vec4f, @location(4) i1: vec4f, @location(5) i2: vec4f) -> MV {
  let m = meshPos(p, n, a, i0, i1, i2);
  var o: MV; o.wp = m.p; o.n = m.n; o.a = a; o.lp = p; o.ln = n; o.i2 = i2; o.q = i1; o.pos = g.vp*vec4f(m.p, 1.); return o;
}
// joshua leaves, shaded by fsM: the albedo rides in lp, and a holds the place along the leaf and whether it lives
@vertex fn vsLeaf(@builtin(vertex_index) vi: u32, @location(0) id: u32) -> MV {
  var o: MV; o.pos = OFF;
  let l = leafVert(vi, id, g.cam.xyz, .8*2.*length(g.ry.xyz)/g.res.y);
  if (!l.ok) { return o; }
  // bases sit in the shade of the rosette, dead leaves in the shade of the live ones
  o.wp = l.p; o.n = l.n; o.ln = l.n; o.lp = l.alb; o.a = vec4f(21., l.t, (.55 + .45*l.t)*mix(.7, 1., l.live), l.live);
  o.i2 = vec4f(0., 0., 1., 1e9); o.q = vec4f(0., 0., 0., 1.); o.pos = g.vp*vec4f(l.p, 1.);
  return o;
}
fn skyAt(d: vec3f, lod: f32) -> vec3f {
  let ds = transpose(mat3x3f(g.sky[0].xyz, g.sky[1].xyz, g.sky[2].xyz))*d;
  return textureSampleLevel(skyT, smp, ds, lod).rgb;
}
// cholla tubercles, as in world.js: height at row position r and angle phi, 0 in the grooves and 1 on top
const CJL = array<f32, 4>(${CJ_LEN.map(f1)}); const CJB = array<f32, 4>(${CJ_BEND.map(f1)});
fn cjTub(rows: f32, t: f32, phi: f32) -> f32 {
  let r = t*rows; let s = phi/6.2831853*${f1(CJ_AROUND)}; let j0 = floor(r - .5);
  var best = 9.;
  for (var k = -1; k <= 2; k++) {
    let j = j0 + f32(k);
    var ds = s - .5*(j - 2.*floor(j*.5)) - ${f1(CJ_TWIST)}*j - .5; ds -= round(ds);
    let dr = r - (j + .5); best = min(best, ds*ds + dr*dr);
  }
  return .5 + .5*cos(3.14159265*min(sqrt(best)/${f1(CJ_TUBW)}, 1.));
}
// joshua bark on its plate uv: x counts plates around a branch of n plates, y counts them along it. corky plates in a
// voronoi pattern split by cracks, wrapping round the branch without a seam. crack depth in metres, width in plate widths
const CRACK_DEPTH = .03; const CRACK_W = .22; const BARK_STRETCH = ${(JT_ASPECT / 0.6).toFixed(3)};
struct Bark { h: f32, cell: vec2i, edge: f32 };
fn bkHash(c: vec2i) -> f32 { return unit(pcg((bitcast<u32>(c.x)*1597u) ^ pcg(bitcast<u32>(c.y) + 7u))); }
fn bkCell(c: vec2i, n: i32) -> vec2i { return vec2i(((c.x % n) + n) % n, c.y); }
// a plate's middle, kept away from its cell's edge so plates stay plate-sized
fn bkPoint(c: vec2i, n: i32) -> vec2f { let k = bkCell(c, n); return vec2f(c) + .5 + .7*(vec2f(bkHash(k), bkHash(k + vec2i(91, 37))) - .5); }
// height in metres at uv, the plate it lands on and the distance to that plate's edge in plate widths. the detail
// fades to the mean as a pixel grows past a plate, so the bark never shimmers; the fine fibres go first, by fine
fn bark(uv: vec2f, n: i32, fade: f32, fine: f32) -> Bark {
  // plates are picked in a metric squashed along the wood, so they run long; a plate's nearest neighbour can then sit two
  // rows away, so the searches look two rows up and down
  // noise read round a circle, so it wraps with the plates round the branch: the soft channel's features are a
  // quarter of the texture across, the fine one's a sixteenth. the cracks wander about a plate over a few plates;
  // a coarse mip keeps the wander smooth
  let ang = uv.x/f32(n)*6.2831853; let cs = vec2f(cos(ang), sin(ang))*f32(n);
  let w1 = textureSampleLevel(noiseT, smp, cs*.015 + vec2f(uv.y*.05, .37), 3.).r;
  let w2 = textureSampleLevel(noiseT, smp, cs.yx*.015 + vec2f(.71, uv.y*.04), 3.).r;
  let p = uv + (vec2f(w1, w2) - .5)*vec2f(1.1, .7)*(1. - fade);
  let ip = vec2i(floor(p)); let sc = vec2f(1., .6);
  var best = 1e9; var bc = ip; var bp = vec2f(0.);
  for (var j = -2; j <= 2; j++) { for (var k = -1; k <= 1; k++) {
    let c = ip + vec2i(k, j); let d = (bkPoint(c, n) - p)*sc; let dd = dot(d, d);
    if (dd < best) { best = dd; bc = c; bp = d; }
  } }
  // distance to the nearest border between this plate and a neighbour, in plate widths: a unit along the wood in the
  // squashed metric is BARK_STRETCH plate widths. the furrows along the wood are wide; the cross cracks narrower, some
  // barely there
  var edge = 1e9; let ck = bkCell(bc, n);
  for (var j = -2; j <= 2; j++) { for (var k = -1; k <= 1; k++) {
    if (k == 0 && j == 0) { continue; }
    let c = bc + vec2i(k, j); let d = (bkPoint(c, n) - p)*sc; let mm = d - bp;
    if (dot(mm, mm) > 1e-6) {
      let u = normalize(mm); let wn = u/vec2f(1., BARK_STRETCH); let lw = length(wn);
      let xc = abs(wn.y/lw)*(.5 + 2.*bkHash(ck + bkCell(c, n) + vec2i(57, 19)));
      edge = min(edge, dot(.5*(bp + d), u)/lw*(1. + xc));
    }
  } }
  var o: Bark; o.cell = bkCell(bc, n);
  // ragged plate edges, torn fibres along the cracks, and a fibrous grain stretched along the wood
  let rag = textureSampleLevel(noiseT, smp, cs*.05 + vec2f(p.y*.16, .13), 0.).g;
  let grain = textureSampleLevel(noiseT, smp, cs.yx*.07 + vec2f(.53, uv.y*.125), 0.).g;
  o.edge = max(edge + .24*(rag - .5)*fine, 0.);
  // a plate rises out of its crack and rounds over on top, with a little tilt of its own
  let w = 2.5*CRACK_W*(.5 + bkHash(o.cell + vec2i(5, 11)));
  let rise = smoothstep(0., w, o.edge); let dome = smoothstep(0., .5, o.edge);
  let tilt = vec2f(bkHash(o.cell + vec2i(3, 7)), bkHash(o.cell + vec2i(13, 2))) - .5;
  let plate = .5*rise + .3*dome*(.6 + .8*bkHash(o.cell)) + .25*dot(tilt, bp) + .35*(grain - .5)*rise*fine;
  o.h = CRACK_DEPTH*mix(plate, .6, fade);
  return o;
}
@fragment fn fsM(i: MV) -> @location(0) vec4f {
  let P = i.wp; let dist = distance(P, g.cam.xyz); let V = normalize(g.cam.xyz - P);
  var N = normalize(i.n); let m = i32(i.a.x + .5);
  // joshua bark: plates around in the material's fraction, along in the mode's; their change across the pixel
  let buv = vec2f((i.a.x - 20.)*64./.45, (i.a.w - 4.)*1024./.45);
  let bux = dpdx(buv); let buy = dpdy(buv); let bpx = dpdx(P); let bpy = dpdy(P);
  let nA = textureSample(noiseT, smp, P.xz*.11);
  let e = .012;
  // wall noise: two side projections blended by which way the face points
  let wz = smoothstep(.25, .75, abs(N.z)/(abs(N.x) + abs(N.z) + 1e-4));
  let uvX = vec2f(P.z, P.y*1.4)*.23; let uvZ = vec2f(P.x, P.y*1.4)*.23;
  let nW0 = mix(textureSample(noiseT, smp, uvX), textureSample(noiseT, smp, uvZ), wz);
  let nW = nW0*.6 + mix(textureSample(noiseT, smp, uvX*4.7), textureSample(noiseT, smp, uvZ*4.7), wz)*.4;
  let gW = vec2f(mix(textureSample(noiseT, smp, uvX + vec2f(e, 0.)).r, textureSample(noiseT, smp, uvZ + vec2f(e, 0.)).r, wz) - nW0.r,
                 mix(textureSample(noiseT, smp, uvX + vec2f(0., e)).r, textureSample(noiseT, smp, uvZ + vec2f(0., e)).r, wz) - nW0.r)/e*.05;
  let nL = textureSample(noiseT, smp, i.lp.xy*2.3 + i.lp.z*1.1);   // noise in the mesh's own space
  let gl = textureSample(glyphT, smp, vec2f(i.lp.x/4.4 + .5, .93 - (i.lp.y + .15)/2.6));
  var s: S; s.fl = vec3f(0.); s.em = vec3f(0.); s.rough = .8; s.spec = .02; s.n = N;
  var ao = i.a.z;
  if (m == 0 || m == 15) {
    if (dot(N, V) < 0.) { N = -N; }
    s = rockS(P, N, nA, nW, gW, dist);
    ao *= .55 + .45*smoothstep(-.2, .6, N.y) ;
    if (m == 15) {
      // the petroglyph panel: figures pecked through dark varnish to the pale stone
      let face = smoothstep(.6, .9, i.ln.z);
      let inside = smoothstep(2.2, 1.9, abs(i.lp.x))*smoothstep(-.15, .1, i.lp.y)*smoothstep(2.45, 2.2, i.lp.y);
      let peck = gl.r*inside*smoothstep(.3, .65, nL.g*.8 + gl.r*.45);
      s.alb = mix(s.alb, mix(vec3f(.11, .07, .045)*(.6 + .8*nL.r), vec3f(.40, .27, .18)*(.8 + .4*nL.g), peck), face*(.75 + .25*inside));
    }
  } else if (m == 2 || m == 3 || m == 4 || m == 6) {
    // leaves and blades: always face the viewer. sage and creosote stems carry an ao under .5 and keep their round normal
    let stem = (m == 3 || m == 4) && i.a.z < .5;
    if (dot(N, V) < 0.) { N = -N; }
    if (!stem) { s.n = normalize(N + V*.35); }
    if (m == 2) { s.alb = mix(vec3f(.10, .15, .06), vec3f(.26, .30, .13), i.a.z); s.spec = .12; s.rough = .45; }
    // sagebrush: shreddy grey wood, felted silver-green leaves
    else if (m == 3) { s.alb = select(vec3f(.15, .165, .14)*(.7 + .45*i.a.z), vec3f(.07, .066, .06), stem); s.rough = .9; }
    // creosote: smooth grey stems, small resin-glossed olive leaves
    else if (m == 4) { s.alb = select(vec3f(.055, .075, .032)*(.8 + .4*i.a.z), vec3f(.085, .08, .072), stem); s.spec = select(.12, .04, stem); s.rough = select(.4, .6, stem); }
    else {
      let tn = fract(i.a.w);
      if (tn < .02) { s.alb = vec3f(.58, .47, .26)*(.5 + .6*i.a.z); }
      else { s.alb = mix(mix(vec3f(.34, .28, .18), vec3f(.22, .20, .17), saturate((tn - .05)/.15)), vec3f(.13, .15, .08), step(.4, tn))*(.6 + .4*smoothstep(.55, .9, i.a.z)); s.rough = .7; }
    }
    s.alb *= .8 + .4*fract(i.i2.x*7.31);
  }
  else if (m == 20) {
    // joshua bark: plates of grey-brown to red-brown cork split by dark cracks. the relief bends the normal through
    // the change in bark height across the pixel; the branch's plate count rides in the ao's whole part
    let n = i32(i.a.z); ao = fract(i.a.z)/.98;
    let px = max(length(bux), length(buy)); let fade = smoothstep(.25, .8, px); let fine = 1. - smoothstep(.06, .2, px);
    let b = bark(buv, n, fade, fine);
    if (fade < .99) {
      let hx = bark(buv + bux, n, fade, fine).h - b.h; let hy = bark(buv + buy, n, fade, fine).h - b.h;
      let r1 = cross(bpy, N); let r2 = cross(N, bpx); let det = dot(bpx, r1);
      if (abs(det) > 1e-12) { N = normalize(abs(det)*N - sign(det)*(hx*r1 + hy*r2)); }
    }
    // each plate its own shade and hue; the cracks hold dust and shadowed cork; the high plates weather paler
    let hue = bkHash(b.cell + vec2i(17, 29)); let val = bkHash(b.cell + vec2i(41, 3));
    let tint = mix(vec3f(.92, .95, 1.), vec3f(1.12, .95, .82), hue);
    let crack = mix(.15, 1., smoothstep(0., CRACK_W*3., b.edge));
    let face = .8 + .3*smoothstep(.3, .8, b.h/CRACK_DEPTH);
    let mott = textureSampleLevel(noiseT, smp, buv*vec2f(.11, .07), log2(max(px*28., 1.))).r;
    let plates = tint*(.6 + .5*val)*(.55 + .9*mott)*crack*face;
    s.alb = vec3f(.062, .054, .045)*i.i2.z*mix(plates, vec3f(.85), fade)*(.85 + .3*nA.b);
    s.n = N; s.rough = .9; s.spec = .03;
    ao *= mix(crack, 1., .5);
  } else if (m == 21) {
    // joshua leaves show the side facing the viewer; live ones are waxy and dry to a brown spine at the tip
    if (dot(N, V) < 0.) { N = -N; }
    s.n = N;
    s.alb = mix(i.lp, vec3f(.16, .12, .07), smoothstep(.8, .97, i.a.y)*i.a.w);
    s.rough = mix(.8, .35, i.a.w); s.spec = mix(.03, .25, i.a.w);
  }
  else if (m == 5) {
    // cholla: the joint shape is in tenths of the material, from 5 on tubercled meshes and from 4.6 on smooth ones
    let tub = step(4.95, i.a.x); let v = i32(round((i.a.x - mix(4.6, 5., tub))*10.));
    var cl = CJL; var cb = CJB;
    let L = cl[v]; let age = clamp(i.a.y + i.i2.y, 0., 1.); let fresh = 1. - smoothstep(.3, .9, age);
    ao *= i.i2.z;
    // close up, the tubercles bend the normal; they fade out before a row of them is two pixels tall
    let px = dist*2.*length(g.ry.xyz)/g.res.y;
    let bw = tub*(1. - smoothstep(.002, .005, px));
    if (bw > 0.) {
      let t = clamp(i.lp.y/L, 0., 1.); let phi = atan2(i.lp.z, i.lp.x - cb[v]*L*t*t);
      let rows = round(L/${f1(CJ_ROW)}); let pr = pow(max(sin(3.14159265*pow(t, 1.25)), 0.), .45);
      let H = ${f1(CJ_TUB)}*min(pr*1.6, 1.); let ep = .03; let et = .04/rows;
      let gp = H*(cjTub(rows, t, phi + ep) - cjTub(rows, t, phi - ep))/(2.*ep*max(${f1(CJ_R)}*pr, .003));
      let gt = H*(cjTub(rows, t + et, phi) - cjTub(rows, t - et, phi))/(2.*et*L);
      let nl = normalize(normalize(i.ln) - (vec3f(-sin(phi), 0., cos(phi))*gp + vec3f(0., gt, 0.))*bw*.6);
      N = normalize(qrot(i.q, nl)); s.n = N;
    }
    // a grey-green body under dense spines that catch the light around the edges: cream on fresh joints, grey on dead ones
    let nz = textureSampleLevel(noiseT, smp, P.xz*1.3 + P.y*.7, clamp(log2(px*1.3*256.), 0., 8.));
    let rim = pow(1. - abs(dot(normalize(i.n), V)), 2.);
    let body = mix(vec3f(.055, .042, .03), vec3f(.15, .18, .09), fresh);
    let spine = mix(SDEAD, SGOLD, fresh);
    // the halo stands in for real spines once they are too thin to draw: i2.x is how far it has taken over.
    // it is the spines' colour, and thins as theirs do where the old ones have broken off
    let hw = i.i2.x*(1. - .55*age);
    s.alb = mix(body, spine, (mix(.12, .2, fresh) + mix(.5, .7, fresh)*rim)*hw)*(.7 + .6*nz.g); s.rough = .6; s.spec = .1;
    s.fl = vec3f(.3, .25, .1)*rim*fresh*hw;
  } else if (m == 7) { s.alb = vec3f(.09, .08, .07)*(.35 + 1.1*nL.g)*(.6 + .8*smoothstep(.3, .7, textureSampleLevel(noiseT, smp, vec2f(i.lp.x*3. + i.lp.z*3., i.lp.y*.25), 0.).r)); s.n = normalize(N + (nL.rgb - .5)*.6); }
  else if (m == 8) {
    // rusted steel with what is left of the paint
    let rust = mix(vec3f(.16, .06, .03), vec3f(.34, .15, .05), nL.g);
    let paint = smoothstep(.56, .62, nL.b*.55 + nL.r*.45 + .15*N.y);
    s.alb = mix(rust, vec3f(.09, .22, .23)*(.7 + .5*nL.b), paint*.8)*(.6 + .5*nW.r);
    s.spec = .03 + .25*paint; s.rough = mix(.9, .35, paint); s.n = normalize(N + (nL.rgb - .5)*.25*(1. - paint));
  } else if (m == 9) { s.alb = mix(vec3f(.42, .44, .46), vec3f(.36, .20, .10), smoothstep(.55, .8, nL.g))*(.7 + .4*nL.r); s.spec = .4; s.rough = .35; }
  else if (m == 10) { s.alb = vec3f(.36, .28, .20)*(.4 + .9*nL.r); }
  else if (m == 11) {
    // still water: a mirror for the stars
    let rp = vec3f(textureSampleLevel(noiseT, smp, P.xz*.9 + g.misc.y*.02, 0.).r - .5, 0., textureSampleLevel(noiseT, smp, P.xz*.9 - g.misc.y*.017 + .5, 0.).r - .5)*(.02 + .05*g.misc.x);
    s.n = normalize(vec3f(0., 1., 0.) + rp); let R = reflect(-V, s.n); let F = .03 + .97*pow(1. - max(dot(V, s.n), 0.), 5.);
    s.alb = vec3f(.004, .006, .007); s.em = (skyAt(R, 0.)*2.2 + vec3f(.9, .95, 1.)*5.*pow(textureSampleLevel(noiseT, smp, R.xz/(R.y + .25)*2.3, 0.).a, 60.))*(.3 + .7*F)*smoothstep(-.02, .1, R.y); s.spec = 4.; s.rough = .08; ao = 1.;
  } else if (m == 12) {
    let k = i32(i.i2.z + .5);
    let base = select(select(vec3f(.30, .22, .14), vec3f(.24, .20, .16), k == 1), vec3f(.30, .23, .15), k == 2);
    s.alb = mix(base, vec3f(.34, .31, .27), smoothstep(.1, -.5, i.ln.y))*(.6 + .7*nL.g); s.rough = .95;
    s.alb += vec3f(.1, .09, .07)*pow(1. - abs(dot(N, V)), 3.);
  } else if (m == 13) {
    // great horned owl: mottled back, barred belly, rusty facial disk, pale throat, yellow eyes, dark beak and talons
    let pa = i32(i.a.y + .5);
    let hp = i.lp + select(vec3f(0.), vec3f(${OWL.pivot.map((d) => d.toFixed(4))}), pa == 1 || pa == 2 || pa == 3 || pa == 5);
    let front = smoothstep(0., .5, i.ln.z);
    let mott = smoothstep(.3, .7, nL.g);
    var c = mix(vec3f(.07, .055, .04), vec3f(.20, .16, .11), mott);
    let bars = smoothstep(.3, .7, fract(hp.y*70. + nL.r*.9 + nL.a*.5 + abs(hp.x)*3.));
    c = mix(c, mix(vec3f(.03, .024, .018), vec3f(.15, .12, .085), bars), front*step(hp.y, .33)*step(f32(pa), .5));
    let q = length(vec2f(hp.x/.075, (hp.y - ${(OWL.eye[1] - 0.012).toFixed(4)})/.06));
    let hd = step(.5, f32(pa))*step(f32(pa), 1.5);
    c = mix(c, vec3f(.22, .135, .07)*(.7 + .6*nL.g), front*(1. - smoothstep(.85, 1., q))*hd);
    c = mix(c, vec3f(.035, .026, .02), smoothstep(.8, .95, q)*(1. - smoothstep(1., 1.2, q))*front*hd);
    c = mix(c, vec3f(.22, .2, .16), front*smoothstep(.315, .335, hp.y)*smoothstep(.36, .345, hp.y)*step(f32(pa), .5)*step(abs(hp.x), .05));
    c = mix(c, vec3f(.05, .04, .03)*(.6 + 1.2*nL.g), smoothstep(.075, .1, abs(hp.x))*step(hp.y, .37)*step(f32(pa), .5));
    s.alb = c*.72; s.rough = .95; s.n = normalize(N + (nL.rgb - .5)*.5);
    if (pa == 2) {
      let iris = smoothstep(.45, .6, i.ln.z); let pupil = smoothstep(.9, .94, i.ln.z);
      s.alb = mix(vec3f(.02), mix(vec3f(.8, .5, .03), vec3f(.55, .3, .02), smoothstep(.6, .9, i.ln.z)), iris)*(1. - pupil) + vec3f(.002)*pupil;
      s.spec = 1.5; s.rough = .12; s.n = N;
    } else if (pa == 3 || pa == 4) { s.alb = vec3f(.03, .03, .035); s.spec = .3; s.rough = .4; s.n = N; }
    else if (pa == 6) { s.alb = vec3f(.17, .13, .09)*(.7 + .6*nL.g); }
    else if (pa == 5) { s.alb = mix(vec3f(.05, .035, .025), vec3f(.2, .13, .08), smoothstep(.3, .8, nL.g)); }
  }
  else if (m == 14) { s.alb = vec3f(.32, .22, .10); s.spec = .3; s.rough = .3; s.fl = vec3f(.10, 1., .60)*.075; }
  else if (m == 17) {
    // grey skin and big black almond eyes
    let q = (i.lp.xy - vec2f(sign(i.lp.x)*.066, 1.075))*mat2x2f(.8, sign(i.lp.x)*.5, -sign(i.lp.x)*.5, .8);
    let eye = smoothstep(.052, .042, length(q*vec2f(1., 1.7)))*step(.07, i.lp.z);
    s.alb = mix(vec3f(.14, .17, .15)*(.75 + .5*nL.g), vec3f(.003), eye); s.spec = mix(.06, 3., eye); s.rough = mix(.6, .1, eye);
    s.em = vec3f(.05, .09, .07)*(1. - eye)*(.6 + .8*nL.g);   // a faint glow of its own, so it shows without the flashlight
    // beaming out: rippling bands of pale blue light take over the body
    let bm = i.i2.z;
    s.alb *= 1. - bm; s.spec *= 1. - bm;
    s.em += vec3f(.5, .8, 1.)*bm*(1. + 5.*bm)*(.55 + .45*sin(i.lp.y*70. - g.cam.w*45. + nL.r*12.));
  } else if (m == 18) { s.alb = vec3f(.002); s.em = vec3f(.03, .012, .06)*(3. + 14.*i.i2.z)*pow(1. - abs(dot(N, V)), 1.5); }
  else if (m == 19) {
    let r = length(i.lp.xz); let ang = atan2(i.lp.z, i.lp.x);
    s.alb = vec3f(.07, .075, .08); s.spec = .8; s.rough = .25;
    s.em = vec3f(.3, 1., .8)*4.*pow(.5 + .5*sin(ang*9. + g.cam.w*4.), 6.)*smoothstep(3., 3.6, r)*smoothstep(.35, .0, abs(i.lp.y))
         + vec3f(.5, .85, 1.)*1.6*exp(-r*r*.25)*step(i.lp.y, -.1);
  }
  else { s.alb = vec3f(.025, .025, .028); s.spec = .08; s.rough = .5; }
  var Ng = normalize(i.n); if (dot(Ng, V) < 0.) { Ng = -Ng; }
  return shade(s, P, Ng, ao, i.pos.xy);
}

// ---- sky ----
fn skyCol(d: vec3f, c: vec4f) -> vec3f {
  let alt = d.y; let am = 1./(max(alt, 0.) + .07);
  let ext = exp(-vec3f(.022, .032, .055)*(am - .93));
  // the band's colour, a little richer, as a photograph records it
  let cy = dot(c.rgb, vec3f(.2126, .7152, .0722));
  var col = (max(mix(vec3f(cy), c.rgb, 1.45), vec3f(0.)) + c.a*g.ry.w*vec3f(.24, .008, .014))*ext;
  let ds = transpose(mat3x3f(g.sky[0].xyz, g.sky[1].xyz, g.sky[2].xyz))*d;
  // airglow: faint green (and a little red) banded light, strongest low in the sky
  let vr = 1. + 2.2*pow(1. - max(alt, 0.), 3.) + 3.*exp(-max(alt, 0.)/.12);
  let bands = textureSampleLevel(noiseT, smp, d.xz/(abs(alt) + .35)*.22 + g.rz.w*.00004, 1.5);
  col += (vec3f(.20, 1., .42)*(.0022 + .008*bands.r*bands.r) + vec3f(1., .12, .08)*.0022*bands.g)*vr*sqrt(ext);
  // zodiacal light along the ecliptic
  let el = acos(clamp(dot(ds, SUN), -1., 1.)); let be = asin(clamp(dot(ds, ECLN), -1., 1.));
  col += vec3f(1., .9, .74)*(.055*exp(-el/.42)*exp(-pow(be/.15, 2.)) + .0035*exp(-pow(be/.22, 2.)))*ext;
  // a far-off town below the horizon and the last haze near the ground
  let az = normalize(d.xz + vec2f(1e-5, 0.));
  col += vec3f(1., .6, .3)*.045*exp(-max(alt, 0.)/.045)*pow(max(dot(az, vec2f(-.92, .39)), 0.), 8.);
  col += vec3f(.006, .009, .011)*am/14. + vec3f(.032, .092, .044)*exp(-max(alt, 0.)/.18) + vec3f(.016, .017, .013)*exp(-max(alt, 0.)/.035);
  return mix(col, vec3f(.0075, .0085, .011), smoothstep(.004, -.012, alt));
}
@fragment fn fsSky(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let ndc = vec2f(fc.x/g.res.x*2. - 1., 1. - fc.y/g.res.y*2.);
  let d = normalize(g.rz.xyz + g.rx.xyz*ndc.x + g.ry.xyz*ndc.y);
  let ds = transpose(mat3x3f(g.sky[0].xyz, g.sky[1].xyz, g.sky[2].xyz))*d;
  let c = textureSample(skyT, smp, ds);
  return vec4f(skyCol(d, c) + beam(g.cam.xyz + d*1000., fc.xy), 1.);
}
@vertex fn vsSky(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u)*4. - 1., f32(i >> 1u)*4. - 1., 0., 1.); }

// ---- bright stars: one small soft quad each ----
struct SV { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f };
@vertex fn vsStar(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> SV {
  let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u))*2. - 1.;
  let d = (g.sky*vec4f(a.xyz, 0.)).xyz; let c = g.vp*vec4f(d, 0.);
  let alt = d.y; let am = 1./(max(alt, 0.) + .07); let ext = exp(-vec3f(.022, .032, .055)*(am - .93))*smoothstep(-.004, .012, alt);
  // twinkle: stronger near the horizon
  let tw = 1. + g.lup.w*min(am*.06, .55)*(sin(g.cam.w*(7. + b.w*9.) + b.w*40.) + .6*sin(g.cam.w*(13.7 + b.w*5.) + b.w*91.))*.6;
  let I = a.w*max(tw, .2);
  // past the highlight peak a bright star grows a little instead of getting brighter
  let Ib = I*1.6; let peak = min(Ib, 3.2*g.misc.w);
  let r = g.res.z*1.5*pow(Ib/peak, .25);
  var o: SV; o.uv = q; o.col = b.rgb*ext*peak;
  o.pos = vec4f(c.xy/c.w + q*r*2./g.res.xy, 0., 1.);
  if (c.w <= 0.) { o.pos = vec4f(9., 9., 0., 1.); }
  return o;
}
@fragment fn fsStar(i: SV) -> @location(0) vec4f { let r2 = dot(i.uv, i.uv); return vec4f(i.col*exp(-r2*5.5)*smoothstep(1., .55, r2), 1.); }

// ---- meteors and satellites: a streak between two sky directions ----
struct KV { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec4f };
@vertex fn vsStreak(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f) -> KV {
  let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u));
  let A = g.vp*vec4f(a.xyz, 0.); let B = g.vp*vec4f(b.xyz, 0.);
  var o: KV; o.uv = vec2f(q.x, q.y*2. - 1.); o.col = c; o.col = vec4f(c.rgb*b.w, c.w);
  if (A.w <= 0. || B.w <= 0. || b.w <= 0.) { o.pos = vec4f(9., 9., 0., 1.); return o; }
  let pa = A.xy/A.w; let pb = B.xy/B.w; let dir = (pb - pa)*g.res.xy; let l = max(length(dir), 1e-3);
  let n = vec2f(-dir.y, dir.x)/l; let ext = (dir/l)*a.w*(q.x*2. - 1.);
  o.pos = vec4f(mix(pa, pb, q.x) + (n*o.uv.y*a.w*2.5 + ext)/g.res.xy*2., 0., 1.);
  return o;
}
@fragment fn fsStreak(i: KV) -> @location(0) vec4f {
  let t = mix(1., i.uv.x*i.uv.x*smoothstep(1., .93, i.uv.x), i.col.w);
  return vec4f(i.col.rgb*exp(-i.uv.y*i.uv.y*7.)*t, 1.);
}

// ---- eyeshine, spider glints and moths: glowing dots that answer the flashlight ----
struct EV { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f };
@vertex fn vsGlow(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f) -> EV {
  let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u))*2. - 1.;
  var o: EV; o.uv = q; o.col = vec3f(0.); o.pos = vec4f(9., 9., 0., 1.);
  let I = spot(a.xyz);
  if (b.w != 3. && (g.lpos.w <= 0. || I <= 0.)) { return o; }
  let tv = g.cam.xyz - a.xyz; let dist = length(tv); let V = tv/dist;
  var k = I;
  var size = a.w; var sq = vec2f(1.);
  if (b.w == 0.) { k = min(k*pow(max(dot(V, normalize(c.xyz)), 0.), 3.)*60., 28.)*select(mix(1., .15, luv()), .2, g.ldir.w == 2.); }      // eyes shine straight back at the light
  else if (b.w == 1.) { k *= 5.*step(.5, fract(c.x + dot(V.xz, vec2f(3.1, 2.3))))*smoothstep(38., 12., dist)*select(mix(1., .1, luv()), .15, g.ldir.w == 2.); }
  else if (b.w == 3.) { k = c.x; }                                                   // lights of their own
  else { let f = abs(sin(g.cam.w*38. + c.x*50.)); k *= .35*(.3 + .7*f); sq = vec2f(1.6, .25 + .75*f); }   // moths: flickering pale wings
  let cp = g.vp*vec4f(a.xyz + V*.11, 1.);
  // never smaller than about a pixel and a half, keeping the same total light
  let px = size*g.res.y/(cp.w*1.5); let grow = max(1.6*g.res.z/max(px, 1e-4), 1.);
  o.col = b.rgb*lcolv()*k/(grow*grow);
  o.pos = vec4f(cp.xy + q*sq*size*grow*vec2f(g.res.y/g.res.x, 1.)/1.5*vec2f(1., 1.), cp.z, cp.w);
  return o;
}
@fragment fn fsGlow(i: EV) -> @location(0) vec4f { let r2 = dot(i.uv, i.uv); return vec4f(i.col*(exp(-r2*7.) + .22*exp(-r2*2.2))*smoothstep(1., .45, r2), 1.); }
fn lcolv() -> vec3f { return select(mix(vec3f(1.), vec3f(.5, .3, 1.), luv()), vec3f(1., .05, .02), g.ldir.w == 2.); }

// ---- dust in the air, visible only inside the beam ----
fn h13(n: f32) -> vec3f { return fract(sin(vec3f(n, n + 17.13, n + 41.71)*vec3f(12.9898, 78.233, 37.719))*43758.5453); }
@vertex fn vsMote(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> EV {
  let q = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u))*2. - 1.;
  let h = h13(f32(ii)*1.37 + 3.); let B = 14.;
  let drift = vec3f(.25, .02, .08)*g.misc.y + vec3f(sin(g.misc.y*.4 + h.x*40.), sin(g.misc.y*.3 + h.y*40.), cos(g.misc.y*.35 + h.z*40.))*.06;
  let p = g.cam.xyz + (fract((h*B + drift - g.cam.xyz)/B) - .5)*B;
  var o: EV; o.uv = q; o.col = vec3f(0.); o.pos = vec4f(9., 9., 0., 1.);
  let I = spotA(p);
  if (g.lpos.w <= 0. || I <= 0.) { return o; }
  let cp = g.vp*vec4f(p, 1.); let size = .0025 + .004*h.x*h.y;
  let px = size*g.res.y/(max(cp.w, .05)*1.5); let grow = max(1.1*g.res.z/px, 1.);
  o.col = lcol()*I*.5*smoothstep(4., 20., I)*min(1./(grow*grow), 1.)*smoothstep(.15, .5, cp.w);
  o.pos = vec4f(cp.xy + q*size*grow*vec2f(g.res.y/g.res.x, 1.)/1.5, cp.z, cp.w);
  return o;
}

// ---- cholla spines ----
// spine colour, fresh straw-cream and old grey-brown, and the tint of light passing once through a spine
const SGOLD = vec3f(.56, .54, .30); const SDEAD = vec3f(.10, .08, .06); const STINT = vec3f(.94, .90, .62);
fn lobe(x: f32, b: f32) -> f32 { return exp(-x*x/(2.*b*b))/(2.5066283*b); }
// light leaving a spine with tangent tg towards V, lit from L: a diffuse cylinder plus the three marschner lobes
// (reflection, transmission, internal reflection) after karis 2016; times pi, like the rest of the scene's lighting
fn spineBsdf(tg: vec3f, V: vec3f, L: vec3f, alb: vec3f, age: f32) -> vec3f {
  let si = dot(L, tg); let so = dot(V, tg);
  let lp = L - tg*si; let vp = V - tg*so;
  let cphi = dot(lp, vp)*inverseSqrt(max(dot(lp, lp)*dot(vp, vp), 1e-8));
  let cti = sqrt(max(1. - si*si, 0.)); let sh = si + so;
  let fr = .04 + .96*pow(1. - sqrt(clamp(.5 + .5*dot(L, V), 0., 1.)), 5.);
  let r = lobe(sh + .1, .12)*.25*sqrt(clamp(.5 + .5*cphi, 0., 1.))*fr;
  // dead spines have lost their translucency
  let tint = mix(STINT, vec3f(.2), age);
  let tt = lobe(sh - .05, .06)*exp(-3.65*cphi - 3.98)*tint*.92;
  let trt = lobe(sh - .15, .24)*exp(17.*cphi - 16.78)*tint*tint*.04;
  return (alb/3.14159265*cti*.7 + (vec3f(r) + tt + trt)*cti)*3.14159265;
}
// one filtered tap of the flashlight shadow, for things a pixel or two wide
fn shadow1(P: vec3f) -> f32 {
  let q = g.lvp*vec4f(P, 1.);
  if (q.w <= 0.) { return 1.; }
  return textureSampleCompareLevel(shadowT, shadowS, q.xy/q.w*vec2f(.5, -.5) + .5, .06/q.w);
}
// lit per vertex: a spine is a pixel or two wide, and its light hardly changes along it
struct PV { @builtin(position) pos: vec4f, @location(0) col: vec3f, @location(1) y: f32, @location(2) cov: f32 };
@vertex fn vsSpine(@builtin(vertex_index) vi: u32, @location(0) i0: vec4f, @location(1) i1: vec4f, @location(2) i2: vec4f) -> PV {
  var o: PV; o.pos = OFF;
  // the joint's halo stands in for the spines as they thin out with distance
  let keep = 1. - i2.x;
  if (keep <= 0. || jointOut(g.vp, i0)) { return o; }
  let s = spineAt(vi, i0, i1, i2);
  if (!s.ok) { return o; }
  // areoles turned well away are hidden behind the joint; spines out of view are dropped before any lighting
  let e = g.cam.xyz - s.base;
  if (dot(s.nrm, e) < -.5*length(e)) { return o; }
  // a spine is out when both its ends are past the same edge, the ribbon's pixel of width aside
  let cb = g.vp*vec4f(s.base, 1.); let ct = g.vp*vec4f(s.base + s.dir*s.len, 1.);
  let ob = vec4f(cb.xy, -cb.xy) - cb.w*1.01; let ot = vec4f(ct.xy, -ct.xy) - ct.w*1.01;
  if ((cb.w < 0. && ct.w < 0.) || any(min(ob, ot) > vec4f(0.))) { return o; }
  let c = corner(s, vi & 3u, g.cam.xyz, 2.*length(g.ry.xyz)/g.res.y);
  let fresh = 1. - smoothstep(.3, .9, s.age); let alb = mix(SDEAD, SGOLD, fresh);
  // sky light, dimmer deep in the spine mat by the stem
  var col = alb*skyAmb(normalize(s.nrm + s.dir))*mix(.35, 1., c.t)*i2.z;
  if (g.lpos.w > 0.) {
    let I = spot(c.p);
    if (I > 0.) {
      let tl = g.lpos.xyz - c.p; let d2 = dot(tl, tl); let L = tl*inverseSqrt(d2);
      // the lookup steps towards the light so a spine does not shadow itself
      let sh = shadow1(c.p + L*(.006 + .002*sqrt(d2)));
      col += (spineBsdf(s.dir, normalize(g.cam.xyz - c.p), L, alb, s.age)*lcol() + vec3f(.3, .25, .1)*fresh*luv())*I*sh;
    }
  }
  o.col = col; o.cov = c.cov*keep; o.y = c.y;
  o.pos = g.vp*vec4f(c.p, 1.);
  return o;
}
// blended by the share of the pixel the spine covers. the spines are all much the same colour, so their order hardly
// shows. the beam's dust in front of a spine is already in the surface behind it, and is faint next to the lit spine
@fragment fn fsSpine(i: PV) -> @location(0) vec4f {
  let a = spineCover(i.cov, i.y);
  if (a < .004) { discard; }
  return vec4f(i.col, a);
}`;

// ---- glare: a half-resolution chain blurred down and back up, as the eye's and lens's scattered light ----
// 13 taps down, with each group of four weighted against fireflies from single bright pixels
const SH_BLOOMD = /*wgsl*/`
${FULLTRI}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var ls: sampler;
@group(0) @binding(2) var<uniform> dst: vec4f;   // 1 / target size
fn tp(uv: vec2f, o: vec2f, e: vec2f) -> vec3f { return min(textureSampleLevel(src, ls, uv + o*e, 0.).rgb, vec3f(6e4)); }
fn kw(c: vec3f) -> vec4f { return vec4f(c, 1.)/(1. + dot(c, vec3f(.2126, .7152, .0722))); }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let e = 1./vec2f(textureDimensions(src)); let uv = fc.xy*dst.xy;
  let a = tp(uv, vec2f(-2., -2.), e); let b = tp(uv, vec2f(0., -2.), e); let c = tp(uv, vec2f(2., -2.), e);
  let d = tp(uv, vec2f(-1., -1.), e); let f = tp(uv, vec2f(1., -1.), e); let h = tp(uv, vec2f(-2., 0.), e);
  let m = tp(uv, vec2f(0., 0.), e); let j = tp(uv, vec2f(2., 0.), e); let k = tp(uv, vec2f(-1., 1.), e);
  let l = tp(uv, vec2f(1., 1.), e); let n = tp(uv, vec2f(-2., 2.), e); let o = tp(uv, vec2f(0., 2.), e); let p = tp(uv, vec2f(2., 2.), e);
  let s = kw((d + f + k + l)*.25)*.5 + (kw((a + b + h + m)*.25) + kw((b + c + m + j)*.25) + kw((h + m + n + o)*.25) + kw((m + j + o + p)*.25))*.125;
  return vec4f(s.rgb/s.a, 1.);
}`;
// a 3 by 3 tent up, added onto the next larger level
const SH_BLOOMU = /*wgsl*/`
${FULLTRI}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var ls: sampler;
@group(0) @binding(2) var<uniform> dst: vec4f;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let e = 1./vec2f(textureDimensions(src)); let uv = fc.xy*dst.xy;
  var c = textureSampleLevel(src, ls, uv, 0.).rgb*4.;
  c += (textureSampleLevel(src, ls, uv + vec2f(e.x, 0.), 0.).rgb + textureSampleLevel(src, ls, uv - vec2f(e.x, 0.), 0.).rgb
      + textureSampleLevel(src, ls, uv + vec2f(0., e.y), 0.).rgb + textureSampleLevel(src, ls, uv - vec2f(0., e.y), 0.).rgb)*2.;
  c += textureSampleLevel(src, ls, uv + e, 0.).rgb + textureSampleLevel(src, ls, uv - e, 0.).rgb
     + textureSampleLevel(src, ls, uv + vec2f(e.x, -e.y), 0.).rgb + textureSampleLevel(src, ls, uv + vec2f(-e.x, e.y), 0.).rgb;
  return vec4f(c/16., 1.);
}`;

// ---- to the screen: what the eye sees, or the camera's live view ----
const SH_POST = /*wgsl*/`
${FULLTRI}
struct U { a: vec4f, wb: vec4f, o: vec4f };  // exposure, 0 eye / 1 viewfinder, frame, grain; white balance gains, 1 / render scale; x offset of this view on the canvas, highlight peak, output (0 sdr, 1 hdr encoded, 2 hdr linear)
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var hdrT: texture_2d<f32>;
@group(0) @binding(2) var ls: sampler;
@group(0) @binding(3) var glareT: texture_2d<f32>;
// the eye's metered adaptation, written by SH_EXPO this frame
@group(0) @binding(4) var<storage, read> ex: array<f32>;
fn hash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
fn srgbDecode(e: vec3f) -> vec3f { return select(pow((e + .055)/1.055, vec3f(2.4)), e/12.92, e <= vec3f(.04045)); }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  // 1 is sdr white; on hdr the highlights may rise to P
  let P = u.o.y;
  let uv = (fc.xy - vec2f(u.o.x, 0.))*u.wb.w/vec2f(textureDimensions(hdrT));
  // the eye scales its exposure by what it has adapted to; the viewfinder uses the camera's
  let k = u.a.x*select(1., ex[0], u.a.y < .5);
  var c = textureSampleLevel(hdrT, ls, uv, 0.).rgb*k;
  // the glare chain holds six blur levels summed
  let gl = textureSampleLevel(glareT, ls, uv, 0.).rgb*(k/6.);
  if (u.a.y < .5) {
    // the eye scatters a little light around anything bright
    c = mix(c, gl, .022);
    // rods and cones: in the darkest tones the rods drain some colour and lean it blue;
    // the cones keep most of it, as a night photograph does
    let Y = dot(c, vec3f(.2126, .7152, .0722)); let Sc = dot(c, vec3f(.05, .55, .40));
    let m = smoothstep(-10., -5., log2(Y + 1e-6));
    c = mix(c, Sc*vec3f(.80, .95, 1.12), .4*(1. - m));
    // rod noise: the faint crawling grain of dark-adapted vision, strongest in the darkest places
    let q = floor(fc.xy*.5);
    let r = hash(q + u.a.z*1.37) + hash(q + u.a.z*2.91 + 17.3) - 1.;
    c += r*.16*sqrt(Sc*.003)*(1. - m);
    c = max(c, vec3f(0.));
    // a toe that lets the darkest tones fall to black, and a soft shoulder for the beam;
    // the shoulder works partly on luminance so lit rock and fur keep their colour instead of going cream
    c = c*c/(c + .012);
    let Yl = dot(c, vec3f(.2126, .7152, .0722)) + 1e-6;
    let y1 = mix(c*(1. + c*.0069)/(1. + c), c*(1. + Yl*.0069)/(1. + Yl), .6);
    // on hdr the same shoulder, stretched to the display peak, takes over in the highlights only,
    // so shadows and midtones match sdr exactly; on sdr P is 1 and both are the same curve
    let s = c/P; let Ys = Yl/P;
    let yP = P*mix(s*(1. + s*.0069)/(1. + s), s*(1. + Ys*.0069)/(1. + Ys), .6);
    c = mix(y1, yP, smoothstep(1.5, 8., Yl));
  } else {
    c = mix(c, gl, .02);
    c *= u.wb.rgb;
    c += (vec3f(hash(fc.xy + u.a.z), hash(fc.xy + u.a.z + 7.7), hash(fc.xy + u.a.z + 13.1)) - .5)*u.a.w*sqrt(c + .002);
    // the viewfinder previews the photo, which is saved as sdr, so it stays sdr on any display
    c = max(c, vec3f(0.)); c = min(c/(1. + c*.35), vec3f(1.));
  }
  c = clamp(c, vec3f(0.), vec3f(P));
  // triangular dither: dark gradients must not band
  let n = hash(fc.xy) + hash(fc.xy + 31.7) - 1.;
  if (u.o.z < .5) { return vec4f(pow(c, vec3f(1./2.2)) + n/255., 1.); }
  // hdr: display p3, with the same encoding curve as sdr and finer dither for the 16-bit canvas
  let e = pow(mat3x3f(vec3f(.8225, .0332, .0171), vec3f(.1774, .9669, .0724), vec3f(0., 0., .9108))*c, vec3f(1./2.2));
  if (u.o.z < 1.5) { return vec4f(e + n/1023., 1.); }
  // a canvas that wants linear light gets what the display would have decoded, dithered before decoding
  return vec4f(srgbDecode(max(e + n/1023., vec3f(0.))), 1.);
}`;

// ---- the eye adapts: meter the frame and ease towards the exposure it asks for ----
// a centre-weighted log-luminance histogram of the exposed scene; the 60th to 97th percentile sets the key,
// and the 99th is held under the shoulder so a lit subject keeps its texture. the goal is capped at 1,
// the night exposure, so darkness is never brightened. it darkens fast and recovers slowly, like an eye
const SH_EXPO = /*wgsl*/`
struct U { a: vec4f };  // dt, snap, scene exposure, unused
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var hdrT: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> hist: array<atomic<u32>, 256>;
@group(0) @binding(3) var<storage, read_write> ex: array<f32>;
const LMIN = -20.; const LMAX = 8.;
const KEY = .1; const HIGH = .32; const LO = .1;
var<workgroup> lh: array<atomic<u32>, 256>;
var<workgroup> wc: array<f32, 256>;
// every second pixel on each axis is enough
@compute @workgroup_size(16, 16)
fn histogram(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) li: u32) {
  atomicStore(&lh[li], 0u);
  workgroupBarrier();
  let d = textureDimensions(hdrT); let p = g.xy*2u;
  if (all(p < d)) {
    // dark adaptation is the rods' doing, so meter what they see; the red lamp barely moves them
    let Y = dot(textureLoad(hdrT, vec2i(p), 0).rgb, vec3f(.05, .55, .40))*u.a.z;
    var b = 0u;
    if (Y > 1e-9) { b = u32(clamp((log2(Y) - LMIN)/(LMAX - LMIN)*254. + 1., 1., 255.)); }
    // the centre of the view counts up to four times as much
    let c = (vec2f(p) + .5)/vec2f(d) - .5;
    atomicAdd(&lh[b], 1u + u32(3.*exp(-dot(c, c)*8.) + .5));
  }
  workgroupBarrier();
  let n = atomicLoad(&lh[li]);
  if (n > 0u) { atomicAdd(&hist[li], n); }
}
@compute @workgroup_size(256)
fn adapt(@builtin(local_invocation_index) li: u32) {
  wc[li] = f32(atomicLoad(&hist[li]));
  atomicStore(&hist[li], 0u);
  workgroupBarrier();
  if (li > 0u) { return; }
  var tot = 0.;
  for (var b = 0u; b < 256u; b++) { tot += wc[b]; }
  let lo = tot*.6; let hi = tot*.97;
  var acc = 0.; var sum = 0.; var cnt = 0.; var top = LMIN;
  for (var b = 0u; b < 256u; b++) {
    let n = wc[b];
    // the part of this bin inside the metering band
    let t = max(min(acc + n, hi) - max(acc, lo), 0.);
    let lg = select(LMIN, LMIN + (f32(b) - .5)/254.*(LMAX - LMIN), b > 0u);
    sum += t*lg; cnt += t;
    if (acc < tot*.99 && acc + n >= tot*.99) { top = lg; }
    acc += n;
  }
  let avg = exp2(sum/max(cnt, 1.));
  let want = min(KEY/avg, HIGH/exp2(top));
  let goal = clamp(want, LO, 1.);
  let cur = ex[0];
  let tau = select(.4, 4.5, goal > cur);
  var nx = exp2(mix(log2(cur), log2(goal), 1. - exp(-u.a.x/tau)));
  if (u.a.y > .5) { nx = goal; }
  ex[0] = nx; ex[1] = want; ex[2] = avg; ex[3] = exp2(top);
}`;

// ---- long exposure: add one sub-frame to the running sum ----
const SH_ACC = /*wgsl*/`
${FULLTRI}
@group(0) @binding(0) var src: texture_2d<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f { return vec4f(textureLoad(src, vec2i(fc.xy), 0).rgb, 1.); }`;

// ---- develop the exposure: lens, sensor noise, white balance, tone curve ----
const SH_DEV = /*wgsl*/`
${FULLTRI}
struct U { a: vec4f, wb: vec4f, c: vec4f };  // electrons per unit light, gain, seed, shutter s; wb rgb, vignette; coma px, w, h, read noise
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var accT: texture_2d<f32>;
@group(0) @binding(2) var ls: sampler;
fn hash(p: vec3f) -> f32 { var q = fract(p*.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y)*q.z); }
fn gauss(p: vec3f) -> f32 { return (hash(p) + hash(p + 3.3) + hash(p + 7.7) + hash(p + 11.1) - 2.)*1.73; }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let res = u.c.yz; let uv = fc.xy/res; let q = (uv*2. - 1.)*vec2f(1.5, 1.); let r2 = dot(q, q)/3.25;
  // wide open, a fast wide lens smears the corner stars into little wings
  let tdir = normalize(vec2f(-q.y, q.x) + 1e-5); let rdir = normalize(q + 1e-5); let k = u.c.x*r2*r2*r2;
  var c = vec3f(0.);
  for (var i = -3; i <= 3; i++) { let f = f32(i); c += textureSampleLevel(accT, ls, uv + (tdir*f*k + rdir*abs(f)*k*.55)/res, 0.).rgb*exp(-f*f*.22); }
  c /= 4.42;
  let vig = 1./pow(1. + u.wb.w*r2, 2.);
  var e = c*u.a.x*vig;
  let px = vec3f(floor(fc.xy), u.a.z);
  // shot noise, read noise, hot pixels and a little amplifier glow on long exposures
  e += sqrt(max(e, vec3f(0.)) + u.c.w*u.c.w)*vec3f(gauss(px), gauss(px + 19.19), gauss(px + 47.3));
  let hp = hash(vec3f(floor(fc.xy), 5.));
  if (hp > .99975) { e += vec3f(hash(px.xyy), hash(px.yxx), hash(px.xxy))*u.a.w*30.*(hp - .99975)*4000.; }
  e += vec3f(1., .25, .7)*u.a.w*.012*exp(-length(uv - vec2f(1.02, 1.02))*5.);
  var lin = clamp(e*u.a.y, vec3f(0.), vec3f(1.))*u.wb.rgb;
  let l = dot(lin, vec3f(.25, .6, .15)); lin = max(mix(vec3f(l), lin, 1.25), vec3f(0.));
  var o = pow(min(lin, vec3f(1.)), vec3f(1./2.2));
  o = mix(o, o*o*(3. - 2.*o), .45);
  return vec4f(o + (hash(px + 3.) - .5)/255., 1.);
}`;
