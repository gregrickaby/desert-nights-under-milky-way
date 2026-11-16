import { describe, it, expect } from 'vitest';
import { NJOINT, JOINT_LEN, JOINT_R, MAXA, AREOLE_FLOATS, areoleCount, jointPoint, jointNormal, areoleTable, axisQuat, qrot, growCholla } from '../engine/cholla.js';
import { NJOINT_SLOTS } from '../engine/world.js';
import { rng } from '../engine/math.js';

describe('cholla joints', () => {
  it('has one draw slot per joint shape', () => {
    expect(NJOINT).toBe(NJOINT_SLOTS);
  });
  it('closes both ends on the axis', () => {
    for (let v = 0; v < NJOINT; v++) {
      const a = jointPoint(v, 0, 1, true, [0, 0, 0]), b = jointPoint(v, 1, 2, true, [0, 0, 0]);
      expect(Math.hypot(a[0], a[1], a[2])).toBeLessThan(1e-9);
      expect(b[1]).toBeCloseTo(JOINT_LEN[v], 9);
    }
  });
  it('raises tubercles a little above the smooth surface and never below it', () => {
    const p = [0, 0, 0], q = [0, 0, 0];
    let top = 0;
    for (let k = 0; k < 2000; k++) {
      const t = 0.1 + 0.8 * (k % 97) / 97, phi = k * 0.37;
      jointPoint(2, t, phi, true, p); jointPoint(2, t, phi, false, q);
      const d = Math.hypot(p[0], p[2]) - Math.hypot(q[0], q[2]);
      expect(d).toBeGreaterThanOrEqual(-1e-9);
      top = Math.max(top, d);
    }
    expect(top).toBeGreaterThan(0.001);
    expect(top).toBeLessThan(0.1 * JOINT_R);
  });
  it('points normals outwards', () => {
    const p = [0, 0, 0], n = [0, 0, 0];
    for (let k = 0; k < 500; k++) {
      const t = 0.05 + 0.9 * (k % 31) / 31, phi = k * 0.61;
      jointPoint(3, t, phi, true, p); jointNormal(3, t, phi, true, n);
      expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 6);
      expect(n[0] * Math.cos(phi) + n[2] * Math.sin(phi)).toBeGreaterThan(0);
    }
  });
});

describe('areoles', () => {
  const A = areoleTable();
  it('fill each shape from the front of its slots, more on longer joints', () => {
    let last = 0;
    for (let v = 0; v < NJOINT; v++) {
      let n = 0, gap = false;
      for (let a = 0; a < MAXA; a++) {
        const w = A[(v * MAXA + a) * AREOLE_FLOATS + 3];
        if (w) { expect(gap).toBe(false); n++; } else gap = true;
      }
      expect(n).toBeGreaterThan(last);
      expect(n).toBe(areoleCount(v));
      last = n;
    }
  });
  it('sit on the surface with unit outward normals', () => {
    for (let k = 0; k < NJOINT * MAXA; k++) {
      const b = k * AREOLE_FLOATS;
      if (!A[b + 3]) continue;
      expect(Math.hypot(A[b + 4], A[b + 5], A[b + 6])).toBeCloseTo(1, 5);
      expect(Math.hypot(A[b], A[b + 2])).toBeLessThan(JOINT_R + 0.004);
      expect(A[b + 7]).toBeGreaterThan(0);
      expect(A[b + 7]).toBeLessThan(1);
    }
  });
});

describe('growth', () => {
  it('turns +y onto any axis with a unit quaternion', () => {
    for (const a of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0.6, 0.8, 0], [-0.48, 0.6, 0.64]]) {
      const q = axisQuat(a, 1.3), y = qrot(q, [0, 1, 0]);
      expect(Math.hypot(...q)).toBeCloseTo(1, 9);
      for (let k = 0; k < 3; k++) expect(y[k]).toBeCloseTo(a[k], 6);
    }
  });
  it('grows a plant of about the asked height, a trunk under a crown, with fallen joints on the ground', () => {
    const out = growCholla(rng(5), 2, 1, -3, 1.4, () => 1, []);
    expect(out.length).toBeGreaterThan(15);
    let top = 0, fallen = 0;
    for (const j of out) {
      top = Math.max(top, j.p[1] - 1);
      expect(Math.hypot(...j.q)).toBeCloseTo(1, 6);
      expect(j.v).toBeGreaterThanOrEqual(0); expect(j.v).toBeLessThan(NJOINT);
      expect(j.age).toBeGreaterThanOrEqual(0); expect(j.age).toBeLessThanOrEqual(1);
      if (j.p[1] < 1.05) fallen++;
      expect(Math.hypot(j.p[0] - 2, j.p[2] + 3)).toBeLessThan(1.5);
    }
    expect(top).toBeGreaterThan(0.7);
    expect(top).toBeLessThan(2.2);
    expect(fallen).toBeGreaterThanOrEqual(3);
  });
});
