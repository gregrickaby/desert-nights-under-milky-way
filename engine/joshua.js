// the joshua tree: a forked skeleton of curved branches, bark tubes along it at two levels of detail, and the
// branch tips where the leaf rosettes sit. model space has the trunk base at the origin, +y up, about 5 m tall
// at scale 1. the leaves themselves are built in leaves.wgsl from the rosette instances placed at the tips.
import { rng, PI, sin, cos, sqrt, hypot, max, min, floor, ceil, mix } from './math.js';
import { axisQuat, qrot } from './cholla.js';
import { BARK_UV } from './world.js';

// tree shapes, each with a full-detail and a far mesh
export const NJT = 4;
// sides around a branch and metres between rings, full detail and far
const AROUND = [24, 6], STEP = [0.06, 0.45];

const norm = (a) => { const l = hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

// a unit vector tilted from d by angle towards azimuth az
function tilt(d, angle, az) {
  const t1 = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(d, t1);
  const s = sin(angle), c = cos(angle);
  return norm([d[0] * c + (t1[0] * cos(az) + t2[0] * sin(az)) * s, d[1] * c + (t1[1] * cos(az) + t2[1] * sin(az)) * s, d[2] * c + (t1[2] * cos(az) + t2[2] * sin(az)) * s]);
}

// the skeleton of shape v: chains of [x, y, z, radius] points, and the tips at the chain ends.
// a tip is { p, dir, rad, size, shag, skirt }: the end of the branch, its direction and radius, the rosette
// size and how far the dead leaves hang down the branch below it. a skirt tip sits at a fork and has dead
// leaves only.
export function skeleton(v) {
  const r = rng(4049 + v * 7919), r2 = rng(6007 + v * 31);
  const chains = [], tips = [];
  const maxDepth = 3 + (v % 2);
  // flare: the radius a branch starts at, easing down to rad, so a fork swells smoothly out of its parent.
  // d0: the direction it leaves in, turning towards d over the first stretch, so a fork has no kink
  const grow = (p, d, rad, len, depth, flare = rad, d0 = d) => {
    const n = max(3, ceil(len / 0.08));
    const pts = [[p[0], p[1], p[2], flare * (depth === 0 ? 1.45 : 1)]];
    // the end radius: branches taper a little along their length
    const rEnd = rad * (depth === 0 ? 0.82 : 0.9);
    const wob = r() * 6.28, bend = 0.25 + 0.3 * r();
    let q = p, dd = d0;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      // turn from the parent's direction to the branch's own over about 0.35 m
      dd = norm(add(dd, d, min(1, len / n / 0.35) * 1.5));
      // a slow wobble and a pull towards the sky, stronger on the outer branches
      dd = norm(add(add(dd, [0, 1, 0], bend * 0.9 / n * (depth > 0 ? 1 : 0.4)), [cos(wob + t * 3), 0, sin(wob + t * 3)], 0.12 / n));
      q = add(q, dd, len / n);
      const f = min(1, t * len / max(0.25, rad * 3));
      // the trunk flares into its roots over its first metre
      const root = depth === 0 ? 1 + 0.45 * Math.pow(max(0, 1 - t * len / 1.0), 2) : 1;
      pts.push([q[0], q[1], q[2], mix(mix(flare, rad, f * f * (3 - 2 * f)), rEnd, t) * root]);
    }
    chains.push(pts);
    // branches end at a rosette when deep enough or thin enough; joshua trees fork after flowering, so the
    // last segments are short
    if (depth >= maxDepth || rEnd < 0.042) {
      const size = 0.85 + 0.3 * r();
      tips.push({ p: q, dir: dd, rad: rEnd, size, shag: min(len + 0.3, 0.7 + 0.7 * r()) });
      return;
    }
    // a skirt of dead leaves hangs from the fork back down this branch; old trunks are often bare
    if (depth > 0 || r2() < 0.4) tips.push({ p: q, dir: dd, rad: rEnd, size: 0.9, shag: min(len, (depth > 0 ? 0.5 : 0.3) + 0.6 * r2()), skirt: true });
    const k = r() < (depth === 0 ? 0.55 : 0.3) ? 3 : 2;
    const az0 = r() * 2 * PI;
    for (let c = 0; c < k; c++) {
      // da vinci's rule: the children's cross-sections add up to the parent's
      const rc = rEnd / sqrt(k) * (0.9 + 0.2 * r());
      const az = az0 + (c + 0.25 * (r() - 0.5)) * 2 * PI / k;
      // tilted out from the parent, then pulled up and away from the trunk
      let dc = tilt(dd, (25 + 25 * r()) * PI / 180, az);
      const out = norm([q[0], 0, q[2]]);
      dc = norm(add(add(dc, [0, 1, 0], 0.25), out, 0.15 * (q[0] || q[2] ? 1 : 0)));
      const lc = (0.6 + 0.7 * r()) * (depth === 0 ? 1.2 : 1) * (1 - depth * 0.1);
      // the child starts inside the parent's end at the parent's girth, so the joint is closed and swells
      grow(add(q, dd, -rEnd * 1.5), dc, rc, lc, depth + 1, rEnd * 0.9, dd);
    }
  };
  // a trunk with a slight lean, its base below the ground
  const lean = tilt([0, 1, 0], (2 + 8 * r()) * PI / 180, r() * 2 * PI);
  grow([0, -0.3, 0], lean, 0.19 + 0.05 * r(), 2.1 + 1.0 * r(), 0);
  return { chains, tips };
}

// the wood's shape around its centre line, relative to the radius: slow swellings and pinches along the
// branch, a few big burls, broad lumps, the stubs of old leaf bases in loose spiral rows, and shallow
// lengthwise ridges. the plates and cracks are drawn per pixel
const bark = (phi, s, seed, rad) => {
  const f = 5 + floor(rad * 20);
  const swell = 0.09 * sin(s * 1.7 + seed) + 0.05 * sin(s * 4.1 + seed * 3);
  const lump = 0.08 * sin(phi * 2 + 1.7 * sin(s * 0.9 + seed)) * sin(s * 2.3 + phi + seed) + 0.05 * sin(phi * 3 + s * 1.7 + seed * 2);
  const burl = 0.3 * Math.pow(max(0, sin(phi + seed * 1.3) * sin(s * 1.9 + seed * 0.7)), 10);
  const ridge = Math.pow(Math.abs(sin(phi * f * 0.5 + 0.6 * sin(s * 1.9 + seed))), 0.5);
  // stubs spiral round the branch, about 7 around and one row every 0.12 m
  const stub = Math.pow(max(0, sin(phi * 7 + s * 9 + seed) * sin(s * 26 - phi * 3 + seed * 2)), 8);
  return swell + lump + burl + 0.05 * ridge + 0.2 * stub - 0.07;
};
// one tube along a chain into mesh m, with parallel-transported frames and a cone over the end
function tube(m, pts, around, step, hi, seed) {
  // resample the chain to rings about step apart
  const ring = [];
  let len = 0;
  const seg = [];
  for (let i = 1; i < pts.length; i++) { const l = hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); seg.push(l); len += l; }
  const nr = max(2, ceil(len / step) + 1);
  for (let k = 0; k < nr; k++) {
    let s = (k / (nr - 1)) * len, i = 0;
    while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
    const t = min(1, s / seg[i]), a = pts[i], b = pts[i + 1];
    ring.push({ p: [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)], r: mix(a[3], b[3], t), s: (k / (nr - 1)) * len, d: norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) });
  }
  // tangents from the neighbouring rings, and a normal carried along without twisting
  for (let k = 0; k < nr; k++) ring[k].d = norm([ring[min(k + 1, nr - 1)].p[0] - ring[max(k - 1, 0)].p[0], ring[min(k + 1, nr - 1)].p[1] - ring[max(k - 1, 0)].p[1], ring[min(k + 1, nr - 1)].p[2] - ring[max(k - 1, 0)].p[2]]);
  let nrm = norm(cross(ring[0].d, Math.abs(ring[0].d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  for (const g of ring) {
    nrm = norm(add(nrm, g.d, -dot(nrm, g.d)));
    g.u = nrm; g.w = cross(g.d, nrm);
  }
  // positions on a ring grid, then normals from the grid's neighbours
  const P = [];
  for (const g of ring) {
    const row = [];
    for (let j = 0; j <= around; j++) {
      const phi = (j / around) * 2 * PI;
      const rr = g.r * (1 + (hi ? bark(phi, g.s, seed, g.r) : -0.02));
      const c = cos(phi), sn = sin(phi);
      row.push([g.p[0] + (g.u[0] * c + g.w[0] * sn) * rr, g.p[1] + (g.u[1] * c + g.w[1] * sn) * rr, g.p[2] + (g.u[2] * c + g.w[2] * sn) * rr]);
    }
    P.push(row);
  }
  // plates around this branch, from its starting girth, and the uv that counts them: u is the plate count
  // packed above BARK_UV.wrap plus the plates so far around, v the plates along
  const nc = min(BARK_UV.wrap - 1, max(6, Math.round(2 * PI * pts[0][3] / BARK_UV.cell)));
  const pv = 1 / (BARK_UV.cell * BARK_UV.aspect), W = BARK_UV.wrap;
  const ids = [];
  for (let k = 0; k < nr; k++) {
    const row = [];
    for (let j = 0; j <= around; j++) {
      const jj = j % around;
      const a = P[k][(jj + 1) % around], b = P[k][(jj + around - 1) % around], c = P[min(k + 1, nr - 1)][jj], d = P[max(k - 1, 0)][jj];
      let n = norm(cross([c[0] - d[0], c[1] - d[1], c[2] - d[2]], [a[0] - b[0], a[1] - b[1], a[2] - b[2]]));
      const g = ring[k], out = [P[k][j][0] - g.p[0], P[k][j][1] - g.p[1], P[k][j][2] - g.p[2]];
      if (dot(n, out) < 0) n = [-n[0], -n[1], -n[2]];
      row.push(m.vert(P[k][j][0], P[k][j][1], P[k][j][2], n[0], n[1], n[2], W * nc + (j / around) * nc, ring[k].s * pv + seed * 7));
    }
    ids.push(row);
  }
  for (let k = 0; k < nr - 1; k++) for (let j = 0; j < around; j++) {
    const j1 = j + 1;
    m.tri(ids[k][j], ids[k + 1][j], ids[k][j1]);
    m.tri(ids[k][j1], ids[k + 1][j], ids[k + 1][j1]);
  }
  // a short cone closes the end
  const e = ring[nr - 1], tip = add(e.p, e.d, e.r * 0.6), ti = m.vert(tip[0], tip[1], tip[2], e.d[0], e.d[1], e.d[2], W * nc, e.s * pv + seed * 7 + 1);
  for (let j = 0; j < around; j++) m.tri(ids[nr - 1][j], ids[nr - 1][j + 1], ti);
}

// the wood of shape v into mesh builder m, at full detail or far
export function joshuaMesh(m, v, hi) {
  const { chains } = skeleton(v);
  chains.forEach((pts, i) => tube(m, pts, AROUND[hi ? 0 : 1], STEP[hi ? 0 : 1], hi, v * 13 + i * 2.7));
  return m;
}

// the rosettes of one tree at (x, y, z), scale s, turned by yaw, as instance records
// { p, q, size, shag, rad, seed }: q turns +y onto the branch direction; shag is negative on a skirt
export function treeRosettes(v, x, y, z, s, yaw, r) {
  const { tips } = skeleton(v);
  const qy = [0, sin(yaw / 2), 0, cos(yaw / 2)];
  return tips.map((t) => {
    const p = qrot(qy, t.p), d = qrot(qy, t.dir);
    return { p: [x + p[0] * s, y + p[1] * s, z + p[2] * s], q: axisQuat(norm(d), r() * 2 * PI), size: t.size * (0.85 + 0.15 * s), shag: t.shag * s * (t.skirt ? -1 : 1), rad: t.rad * s, seed: r() };
  });
}
