import { describe, it, expect } from 'vitest';
import { NJT, skeleton, treeRosettes } from '../engine/joshua.js';
import { rng } from '../engine/math.js';

describe('joshua tree', () => {
  it('grows every shape 4 to 6.5 m tall with a crown of 6 or more rosettes', () => {
    for (let v = 0; v < NJT; v++) {
      const { chains, tips } = skeleton(v);
      let top = 0;
      for (const c of chains) for (const p of c) top = Math.max(top, p[1]);
      expect(top).toBeGreaterThan(4);
      expect(top).toBeLessThan(6.5);
      expect(tips.length).toBeGreaterThanOrEqual(6);
    }
  });
  it('thins branches from trunk to tip', () => {
    for (let v = 0; v < NJT; v++) {
      const { chains, tips } = skeleton(v);
      const trunk = chains[0][0][3];
      for (const t of tips) { expect(t.rad).toBeLessThan(trunk); expect(t.rad).toBeGreaterThan(0.01); }
      for (const c of chains) for (let k = 1; k < c.length; k++) expect(c[k][3]).toBeLessThanOrEqual(c[k - 1][3] + 1e-9);
    }
  });
  it('is deterministic per shape', () => {
    expect(skeleton(2)).toEqual(skeleton(2));
  });
  it('places rosettes at the scaled tips with unit quaternions pointing along the branch', () => {
    const { tips } = skeleton(1);
    const ro = treeRosettes(1, 10, 2, -5, 1.2, 0, rng(1));
    expect(ro).toHaveLength(tips.length);
    ro.forEach((r, i) => {
      expect(Math.hypot(...r.q)).toBeCloseTo(1, 6);
      expect(r.p[0]).toBeCloseTo(10 + tips[i].p[0] * 1.2, 6);
      expect(r.p[1]).toBeCloseTo(2 + tips[i].p[1] * 1.2, 6);
      // +y turned by q is the branch direction
      const [x, y, z, w] = r.q;
      const up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
      const d = tips[i].dir, l = Math.hypot(...d);
      expect(up[0] * d[0] / l + up[1] * d[1] / l + up[2] * d[2] / l).toBeCloseTo(1, 5);
      expect(r.seed).toBeGreaterThanOrEqual(0); expect(r.seed).toBeLessThan(1);
    });
  });
});
