import { describe, it, expect } from 'vitest';
import { owlBodyMesh, owlHeadMesh, owlPerch, owlClearance, PART } from '../engine/owl.js';
import { skeleton } from '../engine/joshua.js';
import { OWL } from '../engine/world.js';
import { NJT } from '../engine/joshua.js';

const builder = () => {
  const v = [], idx = [];
  return { v, idx, vert(...a) { v.push(...a); return v.length / 8 - 1; }, tri(a, b, c) { idx.push(a, b, c); } };
};
const bounds = (m) => {
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let k = 0; k < m.v.length; k += 8) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m.v[k + a]); hi[a] = Math.max(hi[a], m.v[k + a]); }
  return { lo, hi };
};

describe('owl', () => {
  for (const hi of [true, false]) {
    it(`builds a ${hi ? 'full' : 'far'} body about half a metre tall with the head, finite and in range`, () => {
      const b = owlBodyMesh(builder(), hi), h = owlHeadMesh(builder(), hi);
      for (const m of [b, h]) {
        expect(m.v.every(Number.isFinite)).toBe(true);
        expect(Math.max(...m.idx)).toBeLessThan(m.v.length / 8);
      }
      const bb = bounds(b), hb = bounds(h);
      // the tail hangs below the feet, the head sits on the neck pivot
      expect(bb.lo[1]).toBeLessThan(-0.05);
      expect(bb.hi[1]).toBeGreaterThan(0.3);
      expect(hb.lo[1]).toBeGreaterThan(-0.02);
      const top = OWL.pivot[1] + hb.hi[1];
      expect(top).toBeGreaterThan(0.45);
      expect(top).toBeLessThan(0.6);
      // about as wide as a great horned owl, the head two thirds as wide as the body or more
      expect(bb.hi[0] - bb.lo[0]).toBeGreaterThan(0.2);
      expect(hb.hi[0] - hb.lo[0]).toBeGreaterThan(0.65 * (bb.hi[0] - bb.lo[0]));
    });
  }
  it('marks every vertex with a known part, eyes on the head only', () => {
    const parts = new Set(Object.values(PART));
    const b = owlBodyMesh(builder(), true), h = owlHeadMesh(builder(), true);
    for (let k = 6; k < b.v.length; k += 8) { expect(parts.has(b.v[k])).toBe(true); expect(b.v[k]).not.toBe(PART.eye); }
    let eyes = 0;
    for (let k = 6; k < h.v.length; k += 8) { expect(parts.has(h.v[k])).toBe(true); if (h.v[k] === PART.eye) eyes++; }
    expect(eyes).toBeGreaterThan(0);
  });
  it('perches on the wood of its tree shape with room for the body, facing out from the trunk', () => {
    const p = owlPerch(OWL.shape, 0.87);
    expect(p.clearance).toBeGreaterThan(-0.01);
    expect(p.feet[1]).toBeGreaterThan(2.3);
    const out = Math.atan2(p.feet[0], p.feet[2]);
    expect(Math.cos(out - p.face)).toBeCloseTo(1, 5);
    expect(owlClearance(skeleton(OWL.shape).chains, p.feet, 0.87)).toBeCloseTo(p.clearance, 9);
  });
  it('has a shape to perch on', () => {
    expect(OWL.shape).toBeLessThan(NJT);
  });
});
