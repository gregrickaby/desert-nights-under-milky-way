// ============================================================================
// math, random numbers, noise and mesh-building helpers
// ============================================================================
const { PI, sin, cos, tan, atan2, sqrt, abs, min, max, floor, ceil, exp, pow, hypot, log2, round } = Math;
const TAU = PI * 2, DEG = PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const $ = (id) => document.getElementById(id);

// seeded random numbers (mulberry32): the world is the same on every visit
let seed = 20261114;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + (b - a) * rnd();

// integer-lattice value noise, used at load time for rock shapes and placement
const h3 = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y, z) => {
  const xi = floor(x), yi = floor(y), zi = floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = mix(mix(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), mix(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v);
  const b = mix(mix(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), mix(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v);
  return mix(a, b, w);
};
const fbm3 = (x, y, z, o) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vnoise(x, y, z); x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; z = z * 2.03 + 7.1; a *= 0.5; } return s; };

// ---- 4x4 matrices, column-major Float32Arrays; every function writes into a caller-owned array ----
// reversed-Z perspective with the far plane at infinity: depth 1 at `near`, 0 at infinity. (jx, jy) shift the image
// by a fraction of the clip space, for sub-pixel jitter.
const perspective = (m, tanY, aspect, near, jx, jy) => {
  m.fill(0); m[0] = 1 / (tanY * aspect); m[5] = 1 / tanY; m[8] = jx; m[9] = jy; m[11] = -1; m[14] = near;
};
// view matrix from the camera position and its right / up / forward vectors, all in the float array B at offset o
const viewFrom = (m, px, py, pz, B, o) => {
  const rx = B[o], ry = B[o + 1], rz = B[o + 2], ux = B[o + 3], uy = B[o + 4], uz = B[o + 5], fx = B[o + 6], fy = B[o + 7], fz = B[o + 8];
  m[0] = rx; m[4] = ry; m[8] = rz; m[12] = -(rx * px + ry * py + rz * pz);
  m[1] = ux; m[5] = uy; m[9] = uz; m[13] = -(ux * px + uy * py + uz * pz);
  m[2] = -fx; m[6] = -fy; m[10] = -fz; m[14] = fx * px + fy * py + fz * pz;
  m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
};
const mul4 = (o, a, b) => {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
};
// rotation by angle a about the unit axis (x, y, z)
const rotAxis = (m, x, y, z, a) => {
  const c = cos(a), s = sin(a), t = 1 - c;
  m[0] = t * x * x + c; m[1] = t * x * y + s * z; m[2] = t * x * z - s * y; m[3] = 0;
  m[4] = t * x * y - s * z; m[5] = t * y * y + c; m[6] = t * y * z + s * x; m[7] = 0;
  m[8] = t * x * z + s * y; m[9] = t * y * z - s * x; m[10] = t * z * z + c; m[11] = 0;
  m[12] = 0; m[13] = 0; m[14] = 0; m[15] = 1;
};

// ---- mesh builder: every mesh goes into one shared vertex / index list ----
// vertex = position, normal, aux (material, sway or leg weight, ambient occlusion, animation mode)
const VS = 10;
let MV = [], MI = [];
const MESH = {};
let meshStart = 0;
const beginMesh = () => { meshStart = MI.length; };
const endMesh = (name) => { MESH[name] = { first: meshStart, count: MI.length - meshStart }; };
const vert = (x, y, z, nx, ny, nz, mat, w, ao, mode) => { MV.push(x, y, z, nx, ny, nz, mat, w, ao, mode); return MV.length / VS - 1; };
const norm3 = (v) => { const l = hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// two unit vectors perpendicular to d
const perp = (d) => { const a = norm3(cross(d, abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); return [a, cross(d, a)]; };

// tapered tube from a to b
function tube(a, b, r0, r1, sides, mat, w0, w1, mode, ao0 = 1, ao1 = 1) {
  const d = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), [u, v] = perp(d), base = MV.length / VS;
  for (let e = 0; e < 2; e++) {
    const p = e ? b : a, r = e ? r1 : r0;
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * TAU, c = cos(t), s = sin(t), nx = u[0] * c + v[0] * s, ny = u[1] * c + v[1] * s, nz = u[2] * c + v[2] * s;
      vert(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz, mat, e ? w1 : w0, e ? ao1 : ao0, mode);
    }
  }
  for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; MI.push(base + i, base + j, base + sides + i, base + j, base + sides + j, base + sides + i); }
}
// flat tapered blade from p along d, drooping under `bend`; drawn two-sided
function blade(p, d, len, wid, bend, segs, mat, w0, w1, mode, tip = 0) {
  const side = norm3(cross(d, [0, 1, 0])); if (!isFinite(side[0])) return;
  const base = MV.length / VS; let q = [...p], t = [...d];
  for (let i = 0; i <= segs; i++) {
    const k = i / segs, w = wid * (tip + (1 - tip) * (1 - k * k)) * 0.5, n = norm3(cross(side, t)), sw = mix(w0, w1, k);
    vert(q[0] - side[0] * w, q[1] - side[1] * w, q[2] - side[2] * w, n[0], n[1], n[2], mat, sw, 0.55 + 0.45 * k, mode);
    vert(q[0] + side[0] * w, q[1] + side[1] * w, q[2] + side[2] * w, n[0], n[1], n[2], mat, sw, 0.55 + 0.45 * k, mode);
    if (i < segs) { const b = base + i * 2; MI.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    q = [q[0] + t[0] * len / segs, q[1] + t[1] * len / segs, q[2] + t[2] * len / segs];
    t = norm3([t[0], t[1] - bend / segs, t[2]]);
  }
}
// box with centre c, half-extents along the unit axes ax, ay, az
function box(c, ax, ay, az, hx, hy, hz, mat, mode = 0, ao = 1) {
  const A = [ax, ay, az], H = [hx, hy, hz];
  for (let f = 0; f < 6; f++) {
    const i = f >> 1, s = f & 1 ? 1 : -1, j = (i + 1) % 3, k = (i + 2) % 3, n = A[i].map((v) => v * s), base = MV.length / VS;
    for (let q = 0; q < 4; q++) {
      const sj = q & 1 ? 1 : -1, sk = q & 2 ? 1 : -1;
      vert(c[0] + n[0] * H[i] + A[j][0] * H[j] * sj + A[k][0] * H[k] * sk, c[1] + n[1] * H[i] + A[j][1] * H[j] * sj + A[k][1] * H[k] * sk,
        c[2] + n[2] * H[i] + A[j][2] * H[j] * sj + A[k][2] * H[k] * sk, n[0], n[1], n[2], mat, 0, ao, mode);
    }
    if (s > 0) MI.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); else MI.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
}
// square beam from a to b
const beam = (a, b, t, mat, mode = 0) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(d[0], d[1], d[2]); norm3(d); const [u, v] = perp(d);
  box([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], d, u, v, l / 2, t, t, mat, mode);
};

// ---- signed distance helpers and surface nets, for rocks, set pieces and animals ----
const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return mix(b, a, h) - k * h * (1 - h); };
const sdEll = (x, y, z, rx, ry, rz) => { const k = hypot(x / rx, y / ry, z / rz); return (k - 1) * min(rx, ry, rz); };
const sdCap = (x, y, z, ax, ay, az, bx, by, bz, r0, r1 = r0) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - mix(r0, r1, t);
};
const sdBox = (x, y, z, hx, hy, hz, r) => { const qx = abs(x) - hx + r, qy = abs(y) - hy + r, qz = abs(z) - hz + r; return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r; };

// Meshes the zero surface of sdf inside the box b = [x0,y0,z0,x1,y1,z1] on an n = [nx,ny,nz] grid.
// aux(x, y, z, ny) returns [material, weight, mode] for a vertex.
const CO = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1];
const ED = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
function nets(sdf, b, n, aux) {
  const [x0, y0, z0, x1, y1, z1] = b, [nx, ny, nz] = n, dx = (x1 - x0) / (nx - 1), dy = (y1 - y0) / (ny - 1), dz = (z1 - z0) / (nz - 1);
  const nxy = nx * ny, g = new Float32Array(nxy * nz), id = new Int32Array(nxy * nz).fill(-1), v = new Float32Array(8);
  for (let k = 0, c = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g[c++] = sdf(x0 + i * dx, y0 + j * dy, z0 + k * dz);
  const e = min(dx, dy, dz) * 0.5, r = max(x1 - x0, y1 - y0, z1 - z0) * 0.06;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = i + nx * j + nxy * k; let m = 0;
    for (let q = 0; q < 8; q++) { v[q] = g[c + CO[q * 3] + nx * CO[q * 3 + 1] + nxy * CO[q * 3 + 2]]; if (v[q] < 0) m |= 1 << q; }
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (let q = 0; q < 24; q += 2) {
      const a = ED[q], bb = ED[q + 1];
      if ((v[a] < 0) === (v[bb] < 0)) continue;
      const t = v[a] / (v[a] - v[bb]);
      sx += mix(CO[a * 3], CO[bb * 3], t); sy += mix(CO[a * 3 + 1], CO[bb * 3 + 1], t); sz += mix(CO[a * 3 + 2], CO[bb * 3 + 2], t); cnt++;
    }
    const px = x0 + (i + sx / cnt) * dx, py = y0 + (j + sy / cnt) * dy, pz = z0 + (k + sz / cnt) * dz;
    const N = norm3([sdf(px + e, py, pz) - sdf(px - e, py, pz), sdf(px, py + e, pz) - sdf(px, py - e, pz), sdf(px, py, pz + e) - sdf(px, py, pz - e)]);
    const ao = clamp(0.45 + 0.55 * sdf(px + N[0] * r, py + N[1] * r, pz + N[2] * r) / r, 0.25, 1), A = aux(px, py, pz, N[1]);
    id[c] = vert(px, py, pz, N[0], N[1], N[2], A[0], A[1], ao, A[2]);
  }
  const quad = (a, b2, c2, d) => {
    if (a < 0 || b2 < 0 || c2 < 0 || d < 0) return;
    // wind the quad so its face normal agrees with the surface normal
    const A = a * VS, B = b2 * VS, C = c2 * VS;
    const ux = MV[B] - MV[A], uy = MV[B + 1] - MV[A + 1], uz = MV[B + 2] - MV[A + 2], wx = MV[C] - MV[A], wy = MV[C + 1] - MV[A + 1], wz = MV[C + 2] - MV[A + 2];
    const f = (uy * wz - uz * wy) * MV[A + 3] + (uz * wx - ux * wz) * MV[A + 4] + (ux * wy - uy * wx) * MV[A + 5];
    if (f >= 0) MI.push(a, b2, c2, a, c2, d); else MI.push(a, c2, b2, a, d, c2);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = i + nx * j + nxy * k, s = g[c] < 0;
    if (s !== (g[c + 1] < 0)) quad(id[c], id[c - nx], id[c - nx - nxy], id[c - nxy]);
    if (s !== (g[c + nx] < 0)) quad(id[c], id[c - nxy], id[c - 1 - nxy], id[c - 1]);
    if (s !== (g[c + nxy] < 0)) quad(id[c], id[c - 1], id[c - 1 - nx], id[c - nx]);
  }
}
