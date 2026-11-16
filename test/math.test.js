import { describe, it, expect } from 'vitest';
import { half2, halton, rng, perspectiveRevInf, perspective01, lookDir, mul4, inv4, frustumPlanes } from '../engine/math.js';

// column-major m times (x, y, z, w)
const xf = (m, x, y, z, w = 1) => [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r] * w);
const closeAll = (a, b, d = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d));

describe('halton', () => {
  it('gives the radical inverse', () => {
    expect([1, 2, 3, 4].map((i) => halton(i, 2))).toEqual([0.5, 0.25, 0.75, 0.125]);
    closeAll([1, 2, 3].map((i) => halton(i, 3)), [1 / 3, 2 / 3, 1 / 9]);
  });
  it('covers the unit interval evenly', () => {
    const v = Array.from({ length: 32 }, (_, i) => halton(i + 1, 2)).sort((a, b) => a - b);
    for (let i = 1; i < v.length; i++) expect(v[i] - v[i - 1]).toBeLessThanOrEqual(1 / 16);
  });
});

describe('rng', () => {
  it('repeats for a seed and stays in [0, 1)', () => {
    const a = rng(7), b = rng(7);
    for (let i = 0; i < 1000; i++) { const x = a(); expect(x).toBe(b()); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });
});

describe('perspectiveRevInf', () => {
  const m = new Float32Array(16);
  perspectiveRevInf(m, Math.tan(Math.PI / 6), 16 / 9, 0.05, 0, 0);
  it('puts the near plane at depth 1 and infinity at 0', () => {
    const n = xf(m, 0, 0, -0.05); expect(n[2] / n[3]).toBeCloseTo(1, 6);
    const f = xf(m, 0, 0, -1e9); expect(f[2] / f[3]).toBeCloseTo(0, 6);
  });
  it('maps the vertical field of view edge to ndc 1', () => {
    const p = xf(m, 0, Math.tan(Math.PI / 6) * 10, -10); expect(p[1] / p[3]).toBeCloseTo(1, 5);
  });
  it('shifts the image by the jitter in ndc', () => {
    const j = new Float32Array(16); perspectiveRevInf(j, Math.tan(Math.PI / 6), 16 / 9, 0.05, 0.01, -0.02);
    const a = xf(m, 1, 2, -7), b = xf(j, 1, 2, -7);
    expect(b[0] / b[3] - a[0] / a[3]).toBeCloseTo(0.01, 6);
    expect(b[1] / b[3] - a[1] / a[3]).toBeCloseTo(-0.02, 6);
  });
});

describe('perspective01', () => {
  it('puts near at depth 0 and far at 1', () => {
    const m = new Float32Array(16); perspective01(m, 1, 1, 0.05, 80);
    const n = xf(m, 0, 0, -0.05), f = xf(m, 0, 0, -80);
    expect(n[2] / n[3]).toBeCloseTo(0, 5); expect(f[2] / f[3]).toBeCloseTo(1, 5);
  });
});

describe('lookDir', () => {
  it('moves the eye to the origin and looks down -z', () => {
    const v = new Float32Array(16); lookDir(v, 3, 2, 1, 1, 0, 0);
    closeAll(xf(v, 3, 2, 1), [0, 0, 0, 1]);
    closeAll(xf(v, 4, 2, 1), [0, 0, -1, 1]);
    closeAll(xf(v, 3, 3, 1), [0, 1, 0, 1]);
  });
  it('handles a vertical look direction', () => {
    const v = new Float32Array(16); lookDir(v, 0, 0, 0, 0, 1, 0);
    expect([...v].every(Number.isFinite)).toBe(true);
    closeAll(xf(v, 0, 5, 0), [0, 0, -5, 1], 5);
  });
});

describe('mul4 and inv4', () => {
  it('invert a view-projection', () => {
    const p = new Float32Array(16), v = new Float32Array(16), vp = new Float32Array(16), i = new Float32Array(16), id = new Float32Array(16);
    perspectiveRevInf(p, 0.6, 1.5, 0.05, 0.001, 0.002); lookDir(v, 4, 1.6, -3, 0.3, -0.1, -1);
    mul4(vp, p, v); inv4(i, vp); mul4(id, vp, i);
    closeAll(id, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 4);
  });
});

describe('frustumPlanes', () => {
  const p = new Float32Array(16), v = new Float32Array(16), vp = new Float32Array(16), pl = new Float32Array(24);
  perspectiveRevInf(p, Math.tan(Math.PI / 6), 16 / 9, 0.05, 0, 0); lookDir(v, 0, 0, 0, 0, 0, -1); mul4(vp, p, v);
  frustumPlanes(pl, 0, vp, true);
  const inside = (x, y, z) => [0, 1, 2, 3, 4, 5].every((k) => pl[k * 4] * x + pl[k * 4 + 1] * y + pl[k * 4 + 2] * z + pl[k * 4 + 3] >= 0);
  it('keeps points in front and drops the rest', () => {
    expect(inside(0, 0, -10)).toBe(true);
    expect(inside(0, 0, -1e6)).toBe(true);
    expect(inside(0, 0, 10)).toBe(false);
    expect(inside(100, 0, -10)).toBe(false);
    expect(inside(0, -100, -10)).toBe(false);
  });
  it('writes unit normals', () => {
    for (let k = 0; k < 5; k++) expect(Math.hypot(pl[k * 4], pl[k * 4 + 1], pl[k * 4 + 2])).toBeCloseTo(1, 5);
  });
});

describe('half2', () => {
  // decode the way the shader does: two halves from the f32 bits, the high one less 4
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  const unhalf = (h) => (h & 0x8000 ? -1 : 1) * (((h >>> 10) & 31) ? 2 ** (((h >>> 10) & 31) - 15) * (1 + (h & 1023) / 1024) : 0);
  it('round-trips both values and never makes a denormal', () => {
    for (const [a, b] of [[0, 0], [1.3, -0.6], [-2.29, 0.7], [0.001, -0.001]]) {
      f[0] = half2(a, b);
      const bits = u[0];
      expect((bits >>> 23) & 0xff).toBeGreaterThan(0);
      expect(unhalf(bits & 0xffff)).toBeCloseTo(a, 2);
      expect(unhalf(bits >>> 16) - 4).toBeCloseTo(b, 2);
    }
  });
});
