// the teddy bear cholla (cylindropuntia bigelovii): club-shaped joints covered in low tubercles, an areole near the
// top of each, and a plant grown from them, a dark trunk of old joints under a crowded golden crown. joints come in
// a few shapes; every one is a mesh, an areole table its spines grow from, and instances placed by growCholla().
import { PI, TAU, sin, cos, sqrt, hypot, max, min, round, abs, floor } from './math.js';

// joint shapes: length along the axis and sideways bend at the tip, metres at scale 1
export const JOINT_LEN = [0.07, 0.095, 0.12, 0.145];
const JOINT_BEND = [0.04, 0.07, 0.05, 0.03];
// widest radius
export const JOINT_R = 0.022;
export const NJOINT = JOINT_LEN.length;
// tubercles around the joint, rows along it, how far each row turns, and their height
export const AROUND = 12;
const ROW_LEN = 0.0095, TWIST = 0.17, TUB_H = 0.0022;
export const rows = (v) => round(JOINT_LEN[v] / ROW_LEN);
// spines per areole at full detail, and areole slots per joint (the longest shape has the most)
export const SPA = 8;
export const MAXA = (rows(NJOINT - 1) - 1) * AROUND;
// most joints in one plant's crown
const MAX_JOINTS = 140;
// floats per areole: position and 1 (0 marks an empty slot), outward normal and the position along the joint
export const AREOLE_FLOATS = 8;

// radius profile along the joint: closed at both ends, widest a little past the middle
const prof = (t) => Math.pow(max(sin(PI * Math.pow(min(max(t, 0), 1), 1.25)), 0), 0.45);

// height of the tubercles at a point, 0 in the grooves between them and 1 on top
function tubercle(v, t, phi) {
  const n = rows(v), r = t * n, s = (phi / TAU) * AROUND;
  let best = 9;
  for (let j = floor(r - 0.5) - 1; j <= floor(r - 0.5) + 2; j++) {
    const off = 0.5 * (j & 1) + TWIST * j;
    let ds = s - off - 0.5;
    ds -= round(ds);
    // ds is now the offset to the nearest centre in this row, in cells
    const dr = r - (j + 0.5);
    best = min(best, ds * ds + dr * dr);
  }
  const d = min(sqrt(best) / 0.72, 1);
  return 0.5 + 0.5 * cos(PI * d);
}

// a point on joint v's surface at t along it and angle phi around it; bump 0 leaves the tubercles out
export function jointPoint(v, t, phi, bump, out) {
  const L = JOINT_LEN[v], p = prof(t);
  const R = JOINT_R * p + (bump ? TUB_H * min(p * 1.6, 1) * tubercle(v, t, phi) : 0);
  out[0] = JOINT_BEND[v] * L * t * t + R * cos(phi);
  out[1] = L * t;
  out[2] = R * sin(phi);
  return out;
}

// outward unit normal from the surface's partial derivatives, kept off the poles where they vanish
const pa = [0, 0, 0], pb = [0, 0, 0], pc = [0, 0, 0], pd = [0, 0, 0];
export function jointNormal(v, t, phi, bump, out) {
  const tt = min(max(t, 0.004), 0.996), e = 1e-4;
  jointPoint(v, tt - e, phi, bump, pa); jointPoint(v, tt + e, phi, bump, pb);
  jointPoint(v, tt, phi - e, bump, pc); jointPoint(v, tt, phi + e, bump, pd);
  const ux = pb[0] - pa[0], uy = pb[1] - pa[1], uz = pb[2] - pa[2];
  const wx = pd[0] - pc[0], wy = pd[1] - pc[1], wz = pd[2] - pc[2];
  // d/dt x d/dphi points outwards
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  const l = hypot(nx, ny, nz) || 1;
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
  return out;
}

// the joint mesh into builder m (vert, tri): full detail carries the tubercles, the far one is a smooth club
export function jointMesh(m, v, hi) {
  const ns = hi ? AROUND * 4 : 12, nr = hi ? rows(v) * 4 + 8 : 10;
  const p = [0, 0, 0], n = [0, 0, 0], first = [];
  for (let i = 0; i <= nr; i++) {
    // rings bunch up towards the rounded ends
    const t = 0.5 - 0.5 * cos((PI * i) / nr);
    for (let k = 0; k <= ns; k++) {
      const phi = (TAU * k) / ns;
      jointPoint(v, t, phi, hi, p); jointNormal(v, t, phi, hi, n);
      if (i === 0) { n[0] = 0; n[1] = -1; n[2] = 0; }
      const id = m.vert(p[0], p[1], p[2], n[0], n[1], n[2]);
      if (k === 0) first.push(id);
    }
  }
  for (let i = 0; i < nr; i++) for (let k = 0; k < ns; k++) {
    const a = first[i] + k, b = first[i + 1] + k;
    // the end rings are single points, so one triangle of each quad there has no area
    if (i > 0) m.tri(a, a + 1, b);
    if (i < nr - 1) m.tri(a + 1, b + 1, b);
  }
  return m;
}

// areole rows along joint v: the first row sits in the neck where the joint joins its parent and carries none,
// and a row too close to the tip is left out
const areoleT = (v, j) => (j + 0.5 + 0.28) / rows(v);
const areoleRows = (v) => { let n = 0; for (let j = 1; j < rows(v); j++) if (areoleT(v, j) <= 0.985) n++; return n; };
// real areoles on joint shape v, the front of its MAXA slots
export const areoleCount = (v) => areoleRows(v) * AROUND;

// every shape's areoles, MAXA slots each, in joint space at scale 1
export function areoleTable() {
  const out = new Float32Array(NJOINT * MAXA * AREOLE_FLOATS), p = [0, 0, 0], n = [0, 0, 0];
  for (let v = 0; v < NJOINT; v++) {
    let a = 0;
    for (let j = 1; j < rows(v); j++) for (let i = 0; i < AROUND; i++) {
      const t = areoleT(v, j);
      if (t > 0.985) continue;
      const phi = ((i + 0.5 + 0.5 * (j & 1) + TWIST * j) / AROUND) * TAU;
      jointPoint(v, t, phi, true, p); jointNormal(v, t, phi, true, n);
      out.set([p[0], p[1], p[2], 1, n[0], n[1], n[2], t], (v * MAXA + a) * AREOLE_FLOATS);
      a++;
    }
  }
  return out;
}

// quaternions as [x, y, z, w]
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const cx = y * v[2] - z * v[1] + w * v[0], cy = z * v[0] - x * v[2] + w * v[1], cz = x * v[1] - y * v[0] + w * v[2];
  return [v[0] + 2 * (y * cz - z * cy), v[1] + 2 * (z * cx - x * cz), v[2] + 2 * (x * cy - y * cx)];
};
// the rotation taking +y to unit vector a, then turned by roll about a
export function axisQuat(a, roll) {
  let q = [a[2], 0, -a[0], 1 + a[1]];
  const l = hypot(q[0], q[1], q[2], q[3]);
  q = l < 1e-6 ? [1, 0, 0, 0] : q.map((c) => c / l);
  return qmul(q, [0, sin(roll / 2), 0, cos(roll / 2)]);
}
const norm = (a) => { const l = hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// a direction tilted from a by angle, towards a random side
function tilt(r, a, angle) {
  const s = abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm([a[1] * s[2] - a[2] * s[1], a[2] * s[0] - a[0] * s[2], a[0] * s[1] - a[1] * s[0]]);
  const w = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
  const ps = r() * TAU, c = cos(angle), sn = sin(angle);
  return norm([0, 1, 2].map((k) => a[k] * c + (u[k] * cos(ps) + w[k] * sin(ps)) * sn));
}

// one plant at ground point (x, y, z), about size metres tall. pushes joints { p, q, v, s, age } onto out:
// base position, rotation, shape, scale, and age from 0 (fresh, golden) to 1 (dead and dark).
// ground(x, z) places the fallen joints around it.
export function growCholla(r, x, y, z, size, ground, out) {
  const joint = (p, a, v, s, age) => {
    const q = axisQuat(a, r() * TAU);
    out.push({ p, q, v, s, age });
    const tip = qrot(q, [JOINT_BEND[v] * JOINT_LEN[v] * s, JOINT_LEN[v] * s, 0]);
    return [p[0] + tip[0], p[1] + tip[1], p[2] + tip[2]];
  };
  // a point a little back from a joint's tip, where the next one grows out of it
  const attach = (p, tip, back) => [0, 1, 2].map((k) => tip[k] + (p[k] - tip[k]) * back);
  const start = out.length;
  // trunk: long old joints stacked nearly upright
  // the crown adds about half a metre over the trunk
  const trunkH = max(size - 0.5, size * 0.25) * (0.85 + 0.3 * r());
  let p = [x, y - 0.03, z], a = tilt(r, [0, 1, 0], 0.06 * r());
  const upper = [];
  while (p[1] - y < trunkH) {
    const v = r() < 0.6 ? 3 : 2, s = 1.05 + 0.25 * r();
    const tip = joint(p, a, v, s, 0.85 + 0.15 * r());
    if (p[1] - y > trunkH * 0.2) upper.push([p, tip]);
    p = attach(p, tip, 0.1);
    a = norm([a[0] + (r() - 0.5) * 0.12, a[1] + 0.08, a[2] + (r() - 0.5) * 0.12]);
  }
  // crown: branching chains of short joints, crowded and turned upwards
  const branch = (p0, a0, depth) => {
    const v = r() < 0.45 ? 0 : r() < 0.75 ? 1 : 2, s = 0.85 + 0.3 * r();
    const tip = joint(p0, a0, v, s, depth === 0 ? 0.2 + 0.25 * r() : 0.12 * r());
    if (depth >= 4 || out.length - start > MAX_JOINTS) return;
    const n = depth === 0 ? 4 + (r() < 0.5 ? 1 : 0) : r() < 0.3 ? 1 : r() < 0.85 ? 2 : 3;
    for (let k = 0; k < n; k++) {
      const c = tilt(r, a0, (25 + 40 * r()) * (PI / 180));
      branch(attach(p0, tip, 0.08 + 0.12 * r()), norm([c[0], c[1] + 0.45, c[2]]), depth + 1);
    }
  };
  branch(p, a, 0);
  // short arms all round the upper trunk, rising into the crown
  for (const [b, tip] of upper) for (let k = 2 + floor(r() * 2); k > 0; k--) {
    const c = tilt(r, [0, 1, 0], (55 + 30 * r()) * (PI / 180));
    branch(attach(b, tip, 0.1 + 0.6 * r()), c, 1);
  }
  // fallen joints lying around the foot, browning as they age
  const nf = 3 + floor(r() * 7);
  for (let k = 0; k < nf; k++) {
    const d = 0.2 + 0.7 * sqrt(r()), t = r() * TAU, fx = x + cos(t) * d, fz = z + sin(t) * d;
    const ay = r() * TAU, dir = norm([cos(ay), (r() - 0.5) * 0.4, sin(ay)]);
    joint([fx, ground(fx, fz) + JOINT_R * 0.5, fz], dir, floor(r() * 3), 0.8 + 0.3 * r(), 0.3 + 0.6 * r());
  }
  return out;
}
