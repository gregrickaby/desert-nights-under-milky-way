// the great horned owl: a body and a separate head that turns on the neck, each built at full detail and far.
// model space has the feet on the perch at the origin, +y up and the owl facing +z. the vertex uv carries the
// part (x) for the plumage in gbuffer.wgsl. owlPerch() finds a fork on a joshua tree shape with room for it.
import { OWL } from './world.js';
import { skeleton } from './joshua.js';
import { PI, sin, cos, sqrt, hypot, atan2, min, max, floor, mix } from './math.js';

// parts, written to uv.x
export const PART = { body: 0, head: 1, eye: 2, beak: 3, talon: 4, tuft: 5, foot: 6 };

const smooth = (a, b, x) => { const t = min(max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const fract = (x) => x - floor(x);
// a small hash and value noise, so the mesh needs no shared noise tables
const hash = (x, y) => fract(sin(x * 127.1 + y * 311.7) * 43758.5453);
const vnoise = (x, y) => {
  const ix = floor(x), iy = floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return mix(mix(a, b, sx), mix(c, d, sx), sy);
};

// the body: an upright egg widest at the folded wings, a chest that bulges forward, and the tail running down
// and back past the perch. u goes around from the front (+z), v from the belly bottom to the neck
function bodyBase(u, v) {
  const phi = u * 2 * PI, cf = cos(phi), sf = sin(phi);
  const y = mix(0.018, 0.38, (1 - cos(PI * v)) / 2);
  const s = Math.pow(max(sin(PI * v), 0), v > 0.5 ? 0.3 : 0.7);
  // half width across the shoulders and half depth front to back
  let w = 0.118 * s * (0.8 + 0.24 * smooth(0.15, 0.62, v) - 0.04 * smooth(0.75, 1, v));
  let d = 0.1 * s * (0.86 + 0.1 * smooth(0.2, 0.55, v));
  // chest bulge in front, back flatter
  const front = max(cf, 0), back = max(-cf, 0);
  d *= 1 + 0.16 * front * smooth(0.25, 0.55, v) * (1 - smooth(0.7, 0.95, v)) - 0.12 * back;
  let px = sf * w, py = y, pz = cf * d - 0.012;
  // the tail: the back below the wings pulls down and out behind the perch
  const tail = back * back * (1 - smooth(0.08, 0.5, v));
  py -= 0.17 * tail;
  pz -= 0.06 * tail;
  px *= 1 - 0.45 * tail;
  // the belly fluff hangs forward and down over the tops of the feet
  const fluff = front * front * smooth(0.0, 0.08, v) * (1 - smooth(0.08, 0.3, v));
  pz += 0.03 * fluff;
  py -= 0.008 * fluff;
  return [px, py, pz];
}

// the folded wings: a shell over each side and the back, standing off the body with a soft lip at the leading
// edge where the flank feathers tuck over it, the edge wandering as the feathers lie
function wingLift(u, v) {
  const phi = u * 2 * PI, a = Math.abs(atan2(sin(phi), cos(phi)));
  const edge = 0.95 + 0.12 * (vnoise(v * 9, 3.1) - 0.5) - 0.25 * smooth(0.55, 0.9, v);
  const across = smooth(edge, edge + 0.07, a) * (1 - 0.35 * smooth(edge + 0.4, Math.PI, a));
  const along = smooth(0.1, 0.24, v) * (1 - smooth(0.8, 0.94, v));
  return 0.011 * across * along;
}

// loose contour feathers break the outline, longer on the belly and flanks than on the tight back
function fringe(u, v) {
  const phi = u * 2 * PI, front = max(cos(phi), 0);
  return (0.0035 + 0.003 * front) * (vnoise(u * 70, v * 34) - 0.5) + 0.002 * (vnoise(u * 150 + 5, v * 70) - 0.5);
}

// the head around the neck pivot: a broad round head with a flat facial disk, cupped round each eye
function headBase(u, v) {
  const phi = u * 2 * PI, cf = cos(phi), sf = sin(phi);
  const th = PI * v, s = Math.pow(sin(th), v < 0.5 ? 0.65 : 1);
  let px = sf * s * 0.099, py = OWL.pivot[1] + 0.072 - cos(th) * (v < 0.5 ? 0.088 : 0.08), pz = cf * s * 0.082 + 0.002;
  // the face is flat, a broad oval disk dished between a raised ruff of stiff feathers round its sides and chin,
  // the ruff fading out over the brow where the disk meets the crown
  const flat = 0.04, z0 = pz;
  if (pz > flat) pz = flat + (pz - flat) * 0.32;
  const cy = OWL.eye[1] - 0.012, qy = (py - cy) / 0.06, q = hypot(px / 0.075, qy);
  const onFace = smooth(0.012, 0.034, z0);
  pz += onFace * (0.006 * Math.exp(-(((q - 1) / 0.13) ** 2)) * (1 - 0.8 * smooth(0.2, 0.8, qy)) - 0.004 * (1 - smooth(0.45, 0.95, q)));
  for (const m of [-1, 1]) {
    const ex = m * OWL.eye[0], ey = OWL.eye[1];
    const r = hypot(px - ex, py - ey);
    pz -= 0.006 * Math.exp(-r * r / 0.0005) * smooth(0.0, 0.03, z0);
  }
  // the head is widest at the temples under the tufts and rounds off over the crown
  px *= 1 + 0.06 * smooth(0.45, 0.68, v) * (1 - smooth(0.72, 0.95, v));
  // the brow dips between the tufts, so the top of the head reads as two soft peaks, not a lid
  py -= 0.01 * smooth(0.7, 1, v) * Math.exp(-((px / 0.045) ** 2)) * (0.6 + 0.4 * max(cf, 0));
  return [px, py, pz];
}

// feathers lie in soft overlapping rows: each row swells over the one below and settles back without a ledge,
// so the outline breaks up but no crease runs round the bird
function shingle(u, v, around, rows, amp) {
  const w = v * rows + 0.9 * vnoise(u * 7, v * 2.3);
  const row = floor(w), fb = fract(w);
  const fa = fract(u * around + 0.5 * (row % 2));
  return amp * 4 * fb * (1 - fb) * (1 - 0.6 * (2 * fa - 1) * (2 * fa - 1));
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossN = (a, b) => {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  const l = hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

// a closed surface over u around and v from pole to pole, with normals by finite differences, turned to face
// away from centre c, a point or a function of u and v
function surface(m, P, nu, nv, part, c, shift = [0, 0, 0]) {
  const e = 1e-3, base = m.v.length / 8;
  const N = (u, v) => {
    const vv = min(max(v, 2 * e), 1 - 2 * e);
    const n = crossN(sub(P(u + e, vv), P(u - e, vv)), sub(P(u, vv + e), P(u, vv - e)));
    const p = P(u, vv), o = sub(p, typeof c === 'function' ? c(u, vv) : c);
    return o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
  };
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = P(u, v), n = N(u, v);
    m.vert(p[0] - shift[0], p[1] - shift[1], p[2] - shift[2], n[0], n[1], n[2], part, 0);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = base + j * (nu + 1) + i, b = a + nu + 1;
    if (j > 0) m.tri(a, b, a + 1);
    if (j < nv - 1) m.tri(a + 1, b, b + 1);
  }
}

// a displaced surface: base shape P moved by h(u, v) along its normal, the one facing away from centre c
const displaced = (P, h, c) => {
  const e = 1e-3;
  return (u, v) => {
    const vv = min(max(v, 2 * e), 1 - 2 * e);
    const n = crossN(sub(P(u + e, vv), P(u - e, vv)), sub(P(u, vv + e), P(u, vv - e)));
    const p = P(u, v), o = sub(P(u, vv), c), k = h(u, v) * (o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < 0 ? -1 : 1);
    return [p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k];
  };
};

// a tapered tube along a curve c(t) with cross-section half-widths a(t) and b(t), pinched shut at both ends.
// a lies across the side vector, b along it
function tube(m, c, a, b, nu, nv, part, shift, side = [1, 0, 0]) {
  const P = (u, v) => {
    const t = min(max(v, 0), 1), q = c(min(t + 0.01, 1)), q0 = c(max(t - 0.01, 0)), p = c(t);
    const d = sub(q, q0);
    const dl = hypot(d[0], d[1], d[2]) || 1, dn = [d[0] / dl, d[1] / dl, d[2] / dl];
    const s1 = crossN(dn, side), s2 = crossN(s1, dn);
    const ang = u * 2 * PI, cap = t <= 0 || t >= 1 ? 0 : 1;
    const ka = sin(ang) * a(t) * cap, kb = cos(ang) * b(t) * cap;
    return [p[0] + s2[0] * ka + s1[0] * kb, p[1] + s2[1] * ka + s1[1] * kb, p[2] + s2[2] * ka + s1[2] * kb];
  };
  surface(m, P, nu, nv, part, (u, v) => c(min(max(v, 0), 1)), shift);
}

const bez = (p0, p1, p2) => (t) => [0, 1, 2].map((k) => (1 - t) * (1 - t) * p0[k] + 2 * (1 - t) * t * p1[k] + t * t * p2[k]);

// the body mesh: feathered body with folded wings, feathered feet and the talons over the front of the perch
export function owlBodyMesh(m, hi) {
  const lump = (u, v) => 0.006 * (vnoise(u * 18, v * 9) - 0.5) + 0.004 * (vnoise(u * 41 + 7, v * 23) - 0.5) + 0.002 * (vnoise(u * 90 + 3, v * 50) - 0.5);
  const h = hi ? (u, v) => lump(u, v) + wingLift(u, v) + fringe(u, v) + shingle(u, v, 34, 26, 0.0015) : (u, v) => lump(u, v) + wingLift(u, v);
  surface(m, displaced(bodyBase, h, [0, 0.19, -0.01]), hi ? 160 : 36, hi ? 120 : 24, PART.body, [0, 0.19, -0.01]);
  for (const s of [-1, 1]) {
    const fx = s * 0.032;
    // the feathered foot, mostly under the belly fluff, splaying into three thick feathered toes over the
    // front of the perch, each ending in a hooked talon
    tube(m, bez([fx, 0.032, 0.03], [fx, 0.018, 0.044], [fx, 0.009, 0.056]), (t) => 0.011 * (1 - 0.3 * t), (t) => 0.009 * (1 - 0.3 * t), hi ? 12 : 6, hi ? 6 : 3, PART.foot, [0, 0, 0]);
    for (let k = -1; k <= 1; k++) {
      if (!hi && k) continue;
      const tx = fx + k * 0.009 + s * 0.003 * k * k, a0 = [fx + k * 0.003, 0.012, 0.05];
      const toe = [tx + k * 0.003, 0.008, 0.068 - 0.004 * k * k];
      const fz = (t) => 1 + 0.25 * (hash(k + 3 * s, Math.floor(t * 6)) - 0.5);
      tube(m, bez(a0, [tx, 0.011, 0.06], toe), (t) => 0.0058 * (1 - 0.25 * t) * fz(t), (t) => 0.0048 * (1 - 0.25 * t), hi ? 10 : 6, hi ? 6 : 3, PART.foot, [0, 0, 0]);
      if (!hi) continue;
      tube(m, bez([toe[0], toe[1] + 0.001, toe[2] - 0.002], [toe[0] + k * 0.002, toe[1] + 0.001, toe[2] + 0.011], [toe[0] + k * 0.003, toe[1] - 0.016, toe[2] + 0.014]), (t) => 0.0034 * (1 - 0.8 * t) + 0.0005, (t) => 0.003 * (1 - 0.8 * t) + 0.0005, 8, 8, PART.talon, [0, 0, 0]);
    }
  }
  return m;
}

// the head mesh, around the neck pivot: head, ear tufts, eyes and beak
export function owlHeadMesh(m, hi) {
  const sh = OWL.pivot;
  const lump = (u, v) => 0.0025 * (vnoise(u * 20, v * 10) - 0.5);
  const h = hi ? (u, v) => lump(u, v) + shingle(u, v, 30, 16, 0.0018) * smooth(0.15, 0.4, v) : lump;
  surface(m, displaced(headBase, h, [0, sh[1] + 0.07, 0]), hi ? 72 : 24, hi ? 48 : 14, PART.head, [0, sh[1] + 0.07, 0], sh);
  // ear tufts: a loose fan of separate narrow feathers on each side of the brow, of uneven length, leaning out
  // and back, the outer ones longest
  const nf = hi ? 6 : 2;
  for (const s of [-1, 1]) for (let f = 0; f < nf; f++) {
    const q = nf > 1 ? f / (nf - 1) : 0.5, j = hash(f * 7 + 1, s + 2);
    const len = (0.6 + 0.4 * q) * (0.85 + 0.3 * j), lean = 0.12 + 0.35 * q + 0.1 * (j - 0.5);
    const bx = s * (0.04 + 0.016 * q), by = sh[1] + 0.124 + 0.004 * q, bz = 0.026 - 0.012 * q;
    const dx = s * Math.sin(lean) * 0.085 * len, dy = Math.cos(lean) * 0.085 * len;
    const c = bez([bx, by, bz], [bx + dx * 0.4, by + dy * 0.55, bz - 0.004], [bx + dx, by + dy, bz - 0.016 * len]);
    tube(m, c, (t) => 0.0018 * (1 - t) + 0.0004, (t) => 0.0075 * Math.pow(max(1 - t, 0), 0.8) * (0.7 + 0.6 * smooth(0, 0.25, t)) + 0.0006, hi ? 6 : 4, hi ? 8 : 4, PART.tuft, sh, [0, 0, 1]);
  }
  // eyes: big round globes set into the facial disk
  for (const s of [-1, 1]) {
    const ex = s * OWL.eye[0], ey = OWL.eye[1], ez = OWL.eye[2], r = OWL.eye[3];
    surface(m, (u, v) => {
      const phi = u * 2 * PI, th = PI * v;
      return [ex + sin(th) * cos(phi) * r, ey + sin(th) * sin(phi) * r, ez - cos(th) * r];
    }, hi ? 24 : 10, hi ? 14 : 6, PART.eye, [ex, ey, ez], sh);
  }
  // the hooked beak, mostly buried in the facial bristles
  const by = OWL.eye[1] - 0.018;
  tube(m, bez([0, by + 0.004, 0.042], [0, by - 0.002, 0.058], [0, by - 0.02, 0.06]), (t) => 0.0075 * (1 - 0.85 * t) + 0.0005, (t) => 0.007 * (1 - 0.85 * t) + 0.0005, hi ? 12 : 6, hi ? 10 : 4, PART.beak, sh);
  return m;
}

const segDist = (p, a, b) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const l = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  const t = l ? min(max((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l, 0), 1) : 0;
  return hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - (a[3] + (b[3] - a[3]) * t);
};
// the owl's outline as heights above the feet and radii, for clearance against the wood
export const OWL_PROFILE = [[0.04, 0.05], [0.1, 0.085], [0.16, 0.11], [0.22, 0.12], [0.28, 0.115], [0.33, 0.1], [0.4, 0.085], [0.46, 0.07]];

// clearance of the owl standing at feet f from every branch of the skeleton above the feet, in model metres
// of a tree drawn at scale k
export function owlClearance(chains, f, k = 1) {
  let clr = 9;
  for (const c of chains) for (let i = 1; i < c.length; i++) {
    if (c[i][1] < f[1] && c[i - 1][1] < f[1]) continue;
    for (const [h, r] of OWL_PROFILE) clr = min(clr, segDist([f[0], f[1] + h / k, f[2]], c[i - 1], c[i]) - r / k);
  }
  return clr;
}

// the top of the wood below x, z near height y0: the highest branch surface there
function woodTop(chains, x, z, y0) {
  let top = -Infinity;
  for (const c of chains) for (let i = 1; i < c.length; i++) for (let k = 0; k <= 8; k++) {
    const a = c[i - 1], b = c[i], t = k / 8;
    const px = mix(a[0], b[0], t), py = mix(a[1], b[1], t), pz = mix(a[2], b[2], t), r = mix(a[3], b[3], t);
    const d = hypot(px - x, pz - z);
    if (d < r && py < y0 + 0.2 && py > y0 - 0.4) top = max(top, py + sqrt(r * r - d * d));
  }
  return top;
}

// the perch on joshua shape v drawn at scale k, in model space: the fork above minY with the most room for the
// owl, the feet set on the wood there, and the way it faces, out from the trunk. returns { feet, face, clearance }
export function owlPerch(v, k = 1, minY = 2.3) {
  const { chains, tips } = skeleton(v);
  let best = null;
  for (const f of tips) {
    if (!f.skirt || f.p[1] < minY) continue;
    for (let ox = -0.12; ox <= 0.121; ox += 0.02) for (let oz = -0.12; oz <= 0.121; oz += 0.02) {
      if (hypot(ox, oz) > f.rad * 0.85) continue;
      const x = f.p[0] + ox, z = f.p[2] + oz, y = woodTop(chains, x, z, f.p[1]);
      if (!isFinite(y)) continue;
      const clr = owlClearance(chains, [x, y, z], k);
      if (!best || clr > best.clearance) best = { feet: [x, y, z], fork: f.p, face: atan2(x, z), clearance: clr };
    }
  }
  return best;
}
