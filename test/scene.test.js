import { describe, it, expect } from 'vitest';
import { buildScene, SPINE_DENSITY, leafIndices, VS } from '../engine/scene.js';
import { WORLD, SLOT, NSLOT, SPINE0, LEAF0, GRASS0, GRASS, JOSHUA, NJOSHUA_SLOTS, OWL, heightAt } from '../engine/world.js';
import { MAXA, NJOINT, areoleCount } from '../engine/cholla.js';

const n = WORLD.hres;
// gentle hills, so placement on the ground is tested off zero
const H = new Float32Array(n * n);
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = 3 * Math.sin(i * 0.01) + 2 * Math.cos(j * 0.013);
const S = buildScene(H);
const IF = 16;
const slotU = new Uint32Array(S.slots.buffer), slotI = new Int32Array(S.slots.buffer), slotF = new Float32Array(S.slots.buffer);
const instF = new Float32Array(S.inst.buffer), instU = new Uint32Array(S.inst.buffer);
const nverts = S.vertices.length / VS;
const slot = (s) => {
  const base = slotI[s * 4 + 2];
  const end = s + 1 < SPINE0 ? slotI[(s + 1) * 4 + 2] : nverts;
  return { count: slotU[s * 4], first: slotU[s * 4 + 1], base, verts: end - base, radius: slotF[s * 4 + 3] };
};
// every closed mesh: the reference shapes, the cholla joints and the joshua wood
const MESHES = Array.from({ length: SPINE0 - SLOT.sphere }, (_, k) => SLOT.sphere + k);
const vert = (v) => S.vertices.subarray(v * VS, v * VS + VS);

describe('meshes', () => {
  it('pack slots back to back with in-range indices', () => {
    let first = 0;
    for (let s = 0; s < SPINE0; s++) {
      const m = slot(s);
      expect(m.first).toBe(first);
      expect(m.count % 3).toBe(0);
      for (let k = m.first; k < m.first + m.count; k++) { expect(S.indices[k]).toBeLessThan(m.verts); }
      first += m.count;
    }
    expect(first).toBe(S.indices.length - MAXA * SPINE_DENSITY[0] * 6 - leafIndices().idx.length);
  });
  it('draw spine slots as a quad of 4 shared corners per spine on each real areole, with the density level above bit 20', () => {
    const fi = slotU[SPINE0 * 4 + 1];
    expect(fi).toBe(slot(SPINE0 - 1).first + slot(SPINE0 - 1).count);
    expect(MAXA * SPINE_DENSITY[0] * 4).toBeLessThan(1 << 20);
    for (let s = SPINE0; s < LEAF0; s++) {
      const l = Math.floor((s - SPINE0) / NJOINT), v = (s - SPINE0) % NJOINT;
      expect(slotU[s * 4]).toBe(areoleCount(v) * SPINE_DENSITY[l] * 6);
      expect(slotU[s * 4 + 1]).toBe(fi);
      expect(slotI[s * 4 + 2]).toBe(l << 20);
      expect(fi + slotU[s * 4]).toBeLessThanOrEqual(S.indices.length);
    }
    for (let q = 0; q < 3; q++) expect(Array.from(S.indices.subarray(fi + q * 6, fi + q * 6 + 6))).toEqual([0, 1, 2, 2, 1, 3].map((c) => 4 * q + c));
  });
  it('draw leaf slots as rows of three vertices per leaf after the spines, with the density level above bit 20', () => {
    const fl = slotU[SPINE0 * 4 + 1] + MAXA * SPINE_DENSITY[0] * 6;
    for (let l = 0; l < 3; l++) {
      const s = LEAF0 + l, R = JOSHUA.rows[l], V = 3 * R;
      expect(slotU[s * 4]).toBe(JOSHUA.leaves[l] * (R - 1) * 2 * 6);
      expect(slotU[s * 4 + 1]).toBeGreaterThanOrEqual(fl);
      expect(slotI[s * 4 + 2]).toBe(l << 20);
      expect(slotU[s * 4 + 1] + slotU[s * 4]).toBeLessThanOrEqual(S.indices.length);
      const idx = S.indices.subarray(slotU[s * 4 + 1], slotU[s * 4 + 1] + slotU[s * 4]);
      let hi = 0;
      for (const k of idx) hi = Math.max(hi, k);
      expect(hi).toBe(JOSHUA.leaves[l] * V - 1);
    }
  });
  it('draw tuft slots from the start of the leaf indices at each density, with the level above bit 20', () => {
    for (let l = 0; l < 3; l++) {
      const s = GRASS0 + l, R = JOSHUA.rows[l];
      expect(GRASS.blades[l]).toBeLessThanOrEqual(JOSHUA.leaves[l]);
      expect(slotU[s * 4]).toBe(GRASS.blades[l] * (R - 1) * 2 * 6);
      expect(slotU[s * 4 + 1]).toBe(slotU[(LEAF0 + l) * 4 + 1]);
      expect(slotI[s * 4 + 2]).toBe(l << 20);
      expect(slotF[s * 4 + 3]).toBe(GRASS.radius);
    }
  });
  it('wind every triangle counter-clockwise from the side its normals face', () => {
    for (const s of MESHES) {
      const m = slot(s);
      let bad = 0;
      for (let k = m.first; k < m.first + m.count; k += 3) {
        const [a, b, c] = [0, 1, 2].map((o) => vert(m.base + S.indices[k + o]));
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const g = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const nn = [a[3] + b[3] + c[3], a[4] + b[4] + c[4], a[5] + b[5] + c[5]];
        if (g[0] * nn[0] + g[1] * nn[1] + g[2] * nn[2] <= 0) bad++;
      }
      expect(bad, 'slot ' + s).toBe(0);
    }
  });
  it('face terrain triangles up, outside the skirt', () => {
    for (const s of [SLOT.terrain0, SLOT.terrain1, SLOT.terrain2]) {
      const m = slot(s);
      for (let k = m.first; k < m.first + m.count; k += 3) {
        const [a, b, c] = [0, 1, 2].map((o) => vert(m.base + S.indices[k + o]));
        if (a[1] < 0 || b[1] < 0 || c[1] < 0) continue;
        const gy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        if (gy !== 0) expect(gy).toBeGreaterThan(0);
      }
    }
  });
  it('give each mesh a bounding radius that holds every vertex', () => {
    for (const s of MESHES) {
      const m = slot(s);
      for (let v = 0; v < m.verts; v++) { const p = vert(m.base + v); expect(Math.hypot(p[0], p[1], p[2])).toBeLessThanOrEqual(m.radius + 1e-5); }
    }
  });
});

describe('instances', () => {
  const kinds = Array.from({ length: S.count }, (_, i) => instU[i * IF + 12]);
  it('cover the terrain with one chunk per grid cell', () => {
    expect(kinds.filter((k) => k === SLOT.terrain0)).toHaveLength((WORLD.size / WORLD.chunk) ** 2);
  });
  it('give each chunk a height range around the ground under it', () => {
    for (let i = 0; i < S.count; i++) {
      if (kinds[i] !== SLOT.terrain0) continue;
      const b = i * IF, lo = instF[b + 4], hi = instF[b + 5];
      expect(lo).toBeLessThan(hi);
      expect(lo).toBeGreaterThanOrEqual(-5.2); expect(hi).toBeLessThanOrEqual(5.2);
    }
  });
  it('use known kinds and stay inside the world', () => {
    for (let i = 0; i < S.count; i++) {
      // a joint or tree names its full-detail mesh and a rosette the full leaf density; the cull pass picks the rest
      const k = kinds[i];
      expect(k < SLOT.jointLo0 || (k >= SLOT.joshua0 && k < SLOT.joshua0 + NJOSHUA_SLOTS) || k === SLOT.owlBody || k === SLOT.owlHead || k === LEAF0 || k === GRASS0, 'kind ' + k).toBe(true);
      expect(Math.abs(instF[i * IF])).toBeLessThanOrEqual(WORLD.size / 2);
      expect(Math.abs(instF[i * IF + 2])).toBeLessThanOrEqual(WORLD.size / 2);
    }
  });
  it('size visible lists in whole 256-byte blocks that fit every slot', () => {
    expect(S.cap % 64).toBe(0);
    for (let s = 0; s < NSLOT; s++) {
      const want = s <= SLOT.terrain2 ? kinds.filter((k) => k === SLOT.terrain0).length
        : s >= GRASS0 ? kinds.filter((k) => k === GRASS0).length
        : s >= LEAF0 ? kinds.filter((k) => k === LEAF0).length
        : s >= SPINE0 ? kinds.filter((k) => k === SLOT.joint0 + (s - SPINE0) % NJOINT).length
        : s >= SLOT.owlBody ? kinds.filter((k) => k === SLOT.owlBody + (s - SLOT.owlBody) % 2).length
        : s >= SLOT.joshuaLo0 ? kinds.filter((k) => k === s - NJOSHUA_SLOTS).length
        : s >= SLOT.joshua0 ? kinds.filter((k) => k === s).length
        : kinds.filter((k) => k === (s >= SLOT.jointLo0 ? s - NJOINT : s)).length;
      expect(want).toBeLessThanOrEqual(S.cap);
    }
  });
  it('perch one owl in a joshua tree, its head on the neck pivot above the body', () => {
    const body = kinds.indexOf(SLOT.owlBody), head = kinds.indexOf(SLOT.owlHead);
    expect(kinds.filter((k) => k === SLOT.owlBody)).toHaveLength(1);
    expect(kinds.filter((k) => k === SLOT.owlHead)).toHaveLength(1);
    expect(S.owl.head).toBe(head);
    const b = body * IF, h = head * IF;
    expect(instF[h + 1] - instF[b + 1]).toBeCloseTo(OWL.pivot[1], 3);
    expect(instF.slice(b + 4, b + 8)).toEqual(instF.slice(h + 4, h + 8));
    for (let a = 0; a < 3; a++) expect(S.owl.pos[a]).toBeCloseTo(instF[h + a], 4);
    // up in the crown, away from the start
    expect(instF[b + 1] - heightAt(H, instF[b], instF[b + 2])).toBeGreaterThan(1.8);
    expect(Math.hypot(instF[b], instF[b + 2])).toBeGreaterThan(5);
  });
  it('stand tufts on the ground near the start, as grass or brush', () => {
    let n = 0;
    for (let i = 0; i < S.count; i++) {
      if (kinds[i] !== GRASS0) continue;
      const b = i * IF;
      n++;
      expect([0, 1]).toContain(instF[b + 14]);
      expect(instF[b + 3]).toBeGreaterThan(0.1); expect(instF[b + 3]).toBeLessThan(1);
    }
    expect(n).toBe(S.tufts);
    expect(n).toBeGreaterThan(500);
  });
  it('use unit quaternions', () => {
    for (let i = 0; i < S.count; i++) {
      if (kinds[i] === SLOT.terrain0) continue;
      const b = i * IF + 4;
      expect(Math.hypot(instF[b], instF[b + 1], instF[b + 2], instF[b + 3])).toBeCloseTo(1, 5);
    }
  });
});
