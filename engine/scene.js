// the scene: terrain chunks over the baked height map, a lineup of reference objects in front of the start, a
// patch of teddy bear cholla beside it, a joshua tree grove, and scattered rocks and cylinder stand-ins for the
// plants still to come.
import { WORLD, SLOT, NSLOT, SPINE0, LEAF0, GRASS0, GRASS, JOSHUA, OWL, TERRAIN_QUADS, heightAt } from './world.js';
import { rng, PI, sin, cos, sqrt, hypot, atan2, ceil, max, min, mix, half2 } from './math.js';
import { NJOINT, MAXA, SPA, jointMesh, growCholla, areoleCount, qrot } from './cholla.js';
import { NJT, joshuaMesh, treeRosettes } from './joshua.js';
import { owlBodyMesh, owlHeadMesh, owlPerch } from './owl.js';

// instance record, 16 floats; matches Instance in common.wgsl
const IF = 16;

// vertex stride: position, normal, surface uv (bark cells on the joshua wood, zero elsewhere)
export const VS = 8;

function meshBuilder() {
  const v = [], idx = [];
  return {
    v, idx,
    vert(px, py, pz, nx, ny, nz, tu = 0, tv = 0) { v.push(px, py, pz, nx, ny, nz, tu, tv); return v.length / VS - 1; },
    // adds a triangle wound counter-clockwise as seen from the side its vertex normals point to
    tri(a, b, c) {
      const ax = v[a * VS], ay = v[a * VS + 1], az = v[a * VS + 2];
      const ux = v[b * VS] - ax, uy = v[b * VS + 1] - ay, uz = v[b * VS + 2] - az;
      const wx = v[c * VS] - ax, wy = v[c * VS + 1] - ay, wz = v[c * VS + 2] - az;
      const gx = uy * wz - uz * wy, gy = uz * wx - ux * wz, gz = ux * wy - uy * wx;
      let nx = 0, ny = 0, nz = 0;
      for (const k of [a, b, c]) { nx += v[k * VS + 3]; ny += v[k * VS + 4]; nz += v[k * VS + 5]; }
      if (gx * nx + gy * ny + gz * nz < 0) idx.push(a, c, b); else idx.push(a, b, c);
    },
  };
}

// a chunk grid with xz in 0..1 and a one-vertex skirt ring at y = -1
function terrainGrid(n) {
  const m = meshBuilder(), s = n + 3;
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const skirt = i === 0 || j === 0 || i === s - 1 || j === s - 1;
    const x = min(max(i - 1, 0), n) / n, z = min(max(j - 1, 0), n) / n;
    m.vert(x, skirt ? -1 : 0, z, 0, 1, 0);
  }
  // fixed winding: counter-clockwise seen from +y; skirt quads then face outwards
  for (let j = 0; j < s - 1; j++) for (let i = 0; i < s - 1; i++) {
    const a = j * s + i, b = a + s, c = a + 1, d = b + 1;
    m.idx.push(a, b, c, c, b, d);
  }
  return m;
}

function sphere(seg, rings) {
  const m = meshBuilder();
  for (let r = 0; r <= rings; r++) {
    const t = (r / rings) * PI, y = cos(t), s = sin(t);
    for (let k = 0; k <= seg; k++) { const p = (k / seg) * 2 * PI, x = s * cos(p), z = s * sin(p); m.vert(x, y, z, x, y, z); }
  }
  for (let r = 0; r < rings; r++) for (let k = 0; k < seg; k++) {
    const a = r * (seg + 1) + k, b = a + seg + 1;
    if (r > 0) m.tri(a, b, a + 1);
    if (r < rings - 1) m.tri(a + 1, b, b + 1);
  }
  return m;
}

function box() {
  const m = meshBuilder();
  const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const [nx, ny, nz] of faces) {
    // two axes spanning the face
    const ux = ny !== 0 || nz !== 0 ? 1 : 0, uy = nx !== 0 ? 1 : 0, uz = 0;
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    const q = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      q.push(m.vert(0.5 * (nx + a * ux + b * vx), 0.5 * (ny + a * uy + b * vy), 0.5 * (nz + a * uz + b * vz), nx, ny, nz));
    }
    m.tri(q[0], q[1], q[2]); m.tri(q[0], q[2], q[3]);
  }
  return m;
}

// upright cylinder, base at y = 0
function cylinder(radius, height, seg) {
  const m = meshBuilder();
  for (let k = 0; k <= seg; k++) {
    const p = (k / seg) * 2 * PI, x = cos(p), z = sin(p);
    m.vert(x * radius, 0, z * radius, x, 0, z); m.vert(x * radius, height, z * radius, x, 0, z);
  }
  for (let k = 0; k < seg; k++) { const a = k * 2; m.tri(a, a + 2, a + 1); m.tri(a + 1, a + 2, a + 3); }
  for (const [y, ny] of [[0, -1], [height, 1]]) {
    const c = m.vert(0, y, 0, 0, ny, 0), first = m.v.length / VS;
    for (let k = 0; k <= seg; k++) { const p = (k / seg) * 2 * PI; m.vert(cos(p) * radius, y, sin(p) * radius, 0, ny, 0); }
    for (let k = 0; k < seg; k++) m.tri(c, first + k, first + k + 1);
  }
  return m;
}

export const START = { x: 0, z: 0, yaw: 0, eye: 1.6 };
// spines per areole at each density level, and how far a spine reaches beyond the joint surface, metres
export const SPINE_DENSITY = [SPA, 3, 1];
const SPINE_REACH = 0.03;
// the hero plant, front left of the start, and the patch it grows in
export const HERO = { x: -3.2, z: -4.6, size: 1.45 };
const GARDEN = { x: -9, z: -10, radius: 11, count: 100, spacing: 1.25 };
// stem colour, fresh green and old dead bark
const STEM_YOUNG = [0.2, 0.24, 0.13], STEM_OLD = [0.07, 0.06, 0.05];
// the hero joshua tree, front right of the start, and the grove around the start
export const HERO_JOSHUA = { x: 7.5, z: -12.5, scale: 1.05, v: 0 };
const GROVE = { count: 140, near: 18, far: 450, spacing: 14 };
// a rosette's bounding radius at size 1, metres: the longest live leaves and the dead skirt below
const ROSETTE_R = 2.4;
const BARK = [0.1, 0.078, 0.06];

// the leaf index ranges, one per density: per leaf, rows of 3 vertices (edge, fold, edge) joined by 4 triangles
// per row step. returns the indices and each level's first index and count
export function leafIndices() {
  const out = [], first = [], count = [];
  for (let l = 0; l < 3; l++) {
    const R = JOSHUA.rows[l], V = 3 * R;
    first.push(out.length);
    for (let q = 0; q < JOSHUA.leaves[l]; q++) for (let r = 0; r < R - 1; r++) for (let c = 0; c < 2; c++) {
      const a = q * V + r * 3 + c, b = a + 3;
      // wound so the face normal is cross(side, along)
      out.push(a, a + 1, b, a + 1, b + 1, b);
    }
    count.push(out.length - first[l]);
  }
  return { idx: out, first, count };
}

export function buildScene(H) {
  // meshes, packed into one vertex and one index buffer, in slot order
  const CYL_R = 0.15, CYL_H = 1.6;
  const meshes = [terrainGrid(TERRAIN_QUADS[0]), terrainGrid(TERRAIN_QUADS[1]), terrainGrid(TERRAIN_QUADS[2]), sphere(48, 24), box(), cylinder(CYL_R, CYL_H, 32)];
  const radius = [0, 0, 0, 1, 0.8661, hypot(CYL_R, CYL_H)];
  // cholla joints, tubercled and smooth; their bounds take in the spines too
  for (const hi of [true, false]) for (let v = 0; v < NJOINT; v++) {
    const m = jointMesh(meshBuilder(), v, hi);
    let rr = 0;
    for (let k = 0; k < m.v.length; k += VS) rr = max(rr, hypot(m.v[k], m.v[k + 1], m.v[k + 2]));
    meshes.push(m); radius.push(rr + SPINE_REACH);
  }
  // joshua tree wood, full detail and far
  for (const hi of [true, false]) for (let v = 0; v < NJT; v++) {
    const m = joshuaMesh(meshBuilder(), v, hi);
    let rr = 0;
    for (let k = 0; k < m.v.length; k += VS) rr = max(rr, hypot(m.v[k], m.v[k + 1], m.v[k + 2]));
    meshes.push(m); radius.push(rr);
  }
  // the owl's body and head, full detail and far; the head turns on the neck pivot, so its bound is taken there
  for (const hi of [true, false]) for (const mesh of [owlBodyMesh, owlHeadMesh]) {
    const m = mesh(meshBuilder(), hi);
    let rr = 0;
    for (let k = 0; k < m.v.length; k += VS) rr = max(rr, hypot(m.v[k], m.v[k + 1], m.v[k + 2]));
    meshes.push(m); radius.push(rr);
  }
  // spine quads share one index range after the meshes: corners 4q..4q+3 of spine q as two triangles
  const spineIdx = MAXA * SPA * 6, leaf = leafIndices();
  let nv = 0, ni = spineIdx + leaf.idx.length;
  for (const m of meshes) { nv += m.v.length / VS; ni += m.idx.length; }
  const vertices = new Float32Array(nv * VS), indices = new Uint32Array(ni);
  const slots = new ArrayBuffer(NSLOT * 16), su = new Uint32Array(slots), si = new Int32Array(slots), sf = new Float32Array(slots);
  let bv = 0, fi = 0;
  meshes.forEach((m, s) => {
    vertices.set(m.v, bv * VS); indices.set(m.idx, fi);
    su[s * 4] = m.idx.length; su[s * 4 + 1] = fi; si[s * 4 + 2] = bv; sf[s * 4 + 3] = radius[s];
    bv += m.v.length / VS; fi += m.idx.length;
  });
  for (let q = 0; q < MAXA * SPA; q++) indices.set([4 * q, 4 * q + 1, 4 * q + 2, 4 * q + 2, 4 * q + 1, 4 * q + 3], fi + q * 6);
  // spine slots draw a camera-facing quad (4 shared corners) per spine on each of the shape's areoles, with the
  // density level in the high bits of the base vertex
  for (let l = 0; l < 3; l++) for (let v = 0; v < NJOINT; v++) {
    const s = SPINE0 + l * NJOINT + v;
    su[s * 4] = areoleCount(v) * SPINE_DENSITY[l] * 6; su[s * 4 + 1] = fi; si[s * 4 + 2] = l << 20;
  }
  // leaf slots: the whole rosette at each density, with the level in the high bits of the base vertex
  const fl = fi + spineIdx;
  indices.set(leaf.idx, fl);
  for (let l = 0; l < 3; l++) {
    const s = LEAF0 + l;
    su[s * 4] = leaf.count[l]; su[s * 4 + 1] = fl + leaf.first[l]; si[s * 4 + 2] = l << 20; sf[s * 4 + 3] = ROSETTE_R;
  }
  // tuft slots: the first blades of the leaf indices at each density
  for (let l = 0; l < 3; l++) {
    const s = GRASS0 + l;
    su[s * 4] = GRASS.blades[l] * (JOSHUA.rows[l] - 1) * 12; su[s * 4 + 1] = fl + leaf.first[l]; si[s * 4 + 2] = l << 20; sf[s * 4 + 3] = GRASS.radius;
  }

  const list = [];
  const add = (kind, x, y, z, scale, q, albedo, rough, metal) => list.push({ kind, x, y, z, scale, q, albedo, rough, metal });
  const ground = (x, z) => heightAt(H, x, z);

  // terrain chunks with their height range for culling; ripples and grain add a few centimetres
  const nc = WORLD.size / WORLD.chunk, half = WORLD.size / 2, tpm = WORLD.hres / WORLD.size;
  for (let cz = 0; cz < nc; cz++) for (let cx = 0; cx < nc; cx++) {
    const x0 = -half + cx * WORLD.chunk, z0 = -half + cz * WORLD.chunk;
    let lo = Infinity, hi = -Infinity;
    const i0 = max(0, (cx * WORLD.chunk * tpm - 1) | 0), i1 = min(WORLD.hres - 1, ((cx + 1) * WORLD.chunk * tpm + 1) | 0);
    const j0 = max(0, (cz * WORLD.chunk * tpm - 1) | 0), j1 = min(WORLD.hres - 1, ((cz + 1) * WORLD.chunk * tpm + 1) | 0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h = H[j * WORLD.hres + i]; if (h < lo) lo = h; if (h > hi) hi = h; }
    add(SLOT.terrain0, x0, 0, z0, WORLD.chunk, [lo - 0.1, hi + 0.1, 0, 0], [0.36, 0.29, 0.22], 0.95, 0);
  }

  const up = [0, 0, 0, 1];
  // reference lineup 6 to 12 m south of the start: 18% grey, white and black spheres, a metal sphere,
  // a white box and two plant-sized cylinders
  /** @type {[number, number, number, number, number[], number, number][]} */
  const line = [
    [SLOT.sphere, -2.4, -7, 0.35, [0.18, 0.18, 0.18], 0.6, 0],
    [SLOT.sphere, -1.2, -7, 0.35, [0.8, 0.8, 0.8], 0.5, 0],
    [SLOT.sphere, 0.0, -7, 0.35, [0.04, 0.04, 0.04], 0.5, 0],
    [SLOT.sphere, 1.2, -7, 0.35, [0.95, 0.93, 0.88], 0.25, 1],
    [SLOT.box, 2.4, -7, 0.6, [0.8, 0.8, 0.8], 0.7, 0],
    [SLOT.cylinder, -1.0, -10, 1, [0.12, 0.14, 0.08], 0.7, 0],
    [SLOT.cylinder, 1.4, -12, 1.2, [0.12, 0.14, 0.08], 0.7, 0],
  ];
  for (const [kind, x, z, s, alb, rough, metal] of line) {
    const lift = kind === SLOT.sphere ? s : kind === SLOT.box ? s * 0.5 : -0.02;
    add(kind, x, ground(x, z) + lift, z, s, up, alb, rough, metal);
  }

  // teddy bear cholla: the hero plant, then the patch around it, clear of the start and the reference lineup
  const rc = rng(31), joints = [], plants = [[HERO.x, HERO.z, HERO.size]];
  const clear = (x, z) => hypot(x, z) > 2.5 && !(Math.abs(x) < 4 && z < -3 && z > -15);
  for (let t = 0; plants.length < GARDEN.count + 1 && t < 5000; t++) {
    const d = GARDEN.radius * sqrt(rc()), a = rc() * 2 * PI, x = GARDEN.x + cos(a) * d, z = GARDEN.z + sin(a) * d;
    if (!clear(x, z) || plants.some((p) => hypot(p[0] - x, p[1] - z) < GARDEN.spacing)) continue;
    plants.push([x, z, 0.8 + 0.8 * rc() * rc()]);
  }
  for (const [x, z, size] of plants) growCholla(rc, x, ground(x, z), z, size, ground, joints);
  for (const j of joints) {
    const alb = [0, 1, 2].map((k) => mix(STEM_YOUNG[k], STEM_OLD[k], j.age));
    add(SLOT.joint0 + j.v, j.p[0], j.p[1], j.p[2], j.s, j.q, alb, 0.55, 0);
    list[list.length - 1].extra = [j.age, rc()];
  }

  // joshua trees: the hero, then a sparse grove, clear of the start, the lineup and the cholla patch
  const rj = rng(53), trees = [[HERO_JOSHUA.x, HERO_JOSHUA.z, HERO_JOSHUA.scale, HERO_JOSHUA.v]];
  for (let t = 0; trees.length < GROVE.count + 1 && t < 20000; t++) {
    const d = GROVE.near + (GROVE.far - GROVE.near) * Math.pow(rj(), 1.4), a = rj() * 2 * PI, x = sin(a) * d, z = -cos(a) * d;
    if (!clear(x, z) || hypot(x - GARDEN.x, z - GARDEN.z) < GARDEN.radius + 3) continue;
    if (trees.some((p) => hypot(p[0] - x, p[1] - z) < GROVE.spacing * (0.5 + 0.5 * rj()))) continue;
    trees.push([x, z, 0.6 + 0.7 * rj() * (0.5 + 0.5 * rj()), (rj() * NJT) | 0]);
  }
  // the owl's tree: the nearest of its shape to the start, other than the hero; OWL_TOP is its ear tufts above its feet
  const OWL_TOP = 0.55;
  let perch = -1;
  for (let i = 1; i < trees.length; i++) {
    if (trees[i][3] === OWL.shape && (perch < 0 || hypot(trees[i][0], trees[i][1]) < hypot(trees[perch][0], trees[perch][1]))) perch = i;
  }
  let rosettes = 0, owl = null;
  for (const [i, [x, z, s, v]] of trees.entries()) {
    // the owl's tree turns the side of the fork it stands on to the start, so no branch stands between them
    const y = ground(x, z), spin = rj() * 2 * PI, pf = i === perch ? owlPerch(v, s) : null;
    const yaw = pf ? atan2(-x, -z) - atan2(pf.feet[0] - pf.fork[0], pf.feet[2] - pf.fork[2]) : spin, qy = [0, sin(yaw / 2), 0, cos(yaw / 2)];
    if (i === perch) owl = { x, y, z, s, v, qy, yaw };
    // the owl's fork: where its feet stand on the wood, so the skirt there doesn't bury it
    const feet = i === perch ? qrot(qy, owlPerch(v, s).feet.map((c) => c * s)) : null;
    const g = 0.8 + 0.4 * rj();
    add(SLOT.joshua0 + v, x, y, z, s, qy, BARK.map((c) => c * g), 0.9, 0);
    for (const t of treeRosettes(v, x, y, z, s, yaw, rj)) {
      if (feet && t.shag < 0 && hypot(t.p[0] - x - feet[0], t.p[1] - y - feet[1], t.p[2] - z - feet[2]) < 0.4) continue;
      // dead leaves hanging over the owl stop above its head
      let shag = t.shag;
      if (feet && hypot(t.p[0] - x - feet[0], t.p[2] - z - feet[2]) < 0.55) {
        const room = max(t.p[1] - y - feet[1] - OWL_TOP - 0.3 * t.size, 0.03);
        shag = Math.sign(shag) * min(Math.abs(shag), room);
      }
      // metal carries the branch radius under the rosette; extra the shag length and a seed
      add(LEAF0, t.p[0], t.p[1], t.p[2], t.size, t.q, [0.13, 0.19, 0.06], 0.45, t.rad);
      list[list.length - 1].extra = [shag, t.seed];
      rosettes++;
    }
  }

  // the great horned owl standing in its fork, facing the start; the head is its own instance on the neck pivot,
  // and extra holds its previous and current (yaw, pitch) against the body, packed as halves
  let owlHead = -1, owlAt = [0, 0, 0], owlYaw = 0;
  if (owl) {
    const p = owlPerch(owl.v, owl.s), f = qrot(owl.qy, p.feet.map((c) => c * owl.s));
    const bx = owl.x + f[0], by = owl.y + f[1], bz = owl.z + f[2];
    owlYaw = Math.atan2(-bx, -bz);
    const q = [0, sin(owlYaw / 2), 0, cos(owlYaw / 2)], n = qrot(q, OWL.pivot);
    add(SLOT.owlBody, bx, by, bz, 1, q, [1, 1, 1], 0.9, 0);
    owlHead = list.length;
    add(SLOT.owlHead, bx + n[0], by + n[1], bz + n[2], 1, q, [1, 1, 1], 0.9, 0);
    list[list.length - 1].extra = [half2(0, 0), half2(0, 0)];
    owlAt = [bx + n[0], by + n[1], bz + n[2]];
  }

  // grass and brush: a few tufts around each joshua base, then bunchgrass and the odd shrub scattered near the
  // start. scale is the tuft's height in metres; extra holds the kind (0 grass, 1 brush) and a seed
  const rg = rng(61);
  const tuft = (x, z, brush) => {
    const g = 0.8 + 0.35 * rg(), s = brush ? 0.35 + 0.45 * rg() : 0.22 + 0.3 * rg();
    add(GRASS0, x, ground(x, z), z, s, up, [g, g, g * 0.97], 0.7, 0);
    list[list.length - 1].extra = [brush ? 1 : 0, rg()];
  };
  let tufts = 0;
  for (const [x, z, s] of trees) {
    for (let k = 5 + ((rg() * 8) | 0); k > 0; k--) {
      const d = (0.45 + 2.2 * rg() * rg()) * s, a = rg() * 2 * PI;
      tuft(x + cos(a) * d, z + sin(a) * d, rg() < 0.3); tufts++;
    }
  }
  // patches: a few tufts close together, as bunchgrass seeds in where the last one grew
  for (let k = 0; k < 2600; k++) {
    const d = 1.8 + (GRASS.far - 1.8) * sqrt(rg()), a = rg() * 2 * PI, x0 = sin(a) * d, z0 = -cos(a) * d;
    const brush = rg() < 0.12;
    for (let c = brush ? 1 : 1 + ((rg() * 3.5) | 0); c > 0; c--) {
      const x = x0 + (rg() - 0.5) * 0.9, z = z0 + (rg() - 0.5) * 0.9;
      if (!clear(x, z)) continue;
      tuft(x, z, brush); tufts++;
    }
  }

  // scattered rocks and plant stand-ins out to 600 m, clear of the start
  const r = rng(7);
  for (let k = 0; k < 3000; k++) {
    const d = 5 + 595 * sqrt(r()), a = r() * 2 * PI, x = sin(a) * d, z = -cos(a) * d;
    if (r() < 0.6) {
      const s = 0.15 + 0.6 * r() * r(), g = 0.2 + 0.12 * r();
      // random rotation, half sunk
      const u1 = r(), u2 = r() * 2 * PI, u3 = r() * 2 * PI, s1 = sqrt(1 - u1), s2 = sqrt(u1);
      add(SLOT.sphere, x, ground(x, z) + s * 0.4, z, s, [s1 * sin(u2), s1 * cos(u2), s2 * sin(u3), s2 * cos(u3)], [g * 1.1, g, g * 0.85], 0.85, 0);
    } else {
      const s = 0.6 + 0.8 * r();
      add(SLOT.cylinder, x, ground(x, z) - 0.05, z, s, up, [0.12, 0.14, 0.08], 0.7, 0);
    }
  }

  const count = list.length, inst = new ArrayBuffer(count * IF * 4), f = new Float32Array(inst), u = new Uint32Array(inst);
  const perSlot = new Uint32Array(NSLOT);
  list.forEach((o, i) => {
    const b = i * IF;
    f[b] = o.x; f[b + 1] = o.y; f[b + 2] = o.z; f[b + 3] = o.scale;
    f.set(o.q, b + 4); f.set(o.albedo, b + 8); f[b + 11] = o.rough;
    u[b + 12] = o.kind; f[b + 13] = o.metal;
    if (o.extra) { f[b + 14] = o.extra[0]; f[b + 15] = o.extra[1]; }
    perSlot[o.kind]++;
  });
  // every terrain chunk can land in any terrain slot, and every joint in either of its meshes and its shape's spine slots
  perSlot[SLOT.terrain1] = perSlot[SLOT.terrain2] = perSlot[SLOT.terrain0];
  let nj = 0;
  for (let v = 0; v < NJOINT; v++) nj += perSlot[SLOT.joint0 + v];
  for (let v = 0; v < NJOINT; v++) perSlot[SLOT.jointLo0 + v] = perSlot[SLOT.joint0 + v];
  for (let l = 0; l < 3; l++) for (let v = 0; v < NJOINT; v++) perSlot[SPINE0 + l * NJOINT + v] = perSlot[SLOT.joint0 + v];
  for (let v = 0; v < NJT; v++) perSlot[SLOT.joshuaLo0 + v] = perSlot[SLOT.joshua0 + v];
  perSlot[SLOT.owlBodyLo] = perSlot[SLOT.owlBody]; perSlot[SLOT.owlHeadLo] = perSlot[SLOT.owlHead];
  perSlot[LEAF0 + 1] = perSlot[LEAF0 + 2] = perSlot[LEAF0];
  perSlot[GRASS0 + 1] = perSlot[GRASS0 + 2] = perSlot[GRASS0];
  // visible-list capacity per slot, a multiple of 64 so each list starts on a 256-byte boundary
  const cap = ceil(Math.max(...perSlot) / 64) * 64;
  return { vertices, indices, slots: new Uint8Array(slots), inst: new Uint8Array(inst), count, cap, joints: nj, plants: plants.length, trees: trees.length, rosettes, tufts, owl: { head: owlHead, pos: owlAt, yaw: owlYaw } };
}
