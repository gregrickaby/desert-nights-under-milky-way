import { describe, it, expect } from 'vitest';
import { GC, GP, GB, POLE, skyRotation, buildStars, STAR_FLOATS, starLux, setStreaks, NSTREAK, STREAK_FLOATS, skyWgslConsts, cubeLod } from '../engine/sky.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// column c of the padded mat3x3f
const col = (m, c) => [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];
const apply = (m, v) => [0, 1, 2].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2]);

describe('galactic frame', () => {
  it('is orthonormal', () => {
    for (const v of [GC, GP, GB]) expect(dot(v, v)).toBeCloseTo(1, 6);
    expect(dot(GC, GP)).toBeCloseTo(0, 6);
    expect(dot(GC, GB)).toBeCloseTo(0, 6);
    expect(dot(GP, GB)).toBeCloseTo(0, 6);
  });
});

describe('skyRotation', () => {
  const m = new Float32Array(12);
  skyRotation(m, 0, 3600);
  it('is orthonormal with zero padding', () => {
    for (let c = 0; c < 3; c++) {
      expect(dot(col(m, c), col(m, c))).toBeCloseTo(1, 5);
      expect(m[c * 4 + 3]).toBe(0);
      for (let d = c + 1; d < 3; d++) expect(dot(col(m, c), col(m, d))).toBeCloseTo(0, 5);
    }
  });
  it('turns about the celestial pole', () => {
    const p = apply(m, POLE);
    for (let i = 0; i < 3; i++) expect(p[i]).toBeCloseTo(POLE[i], 5);
  });
  it('is the identity at time zero', () => {
    skyRotation(m, 0, 0);
    expect(Array.from(m)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  });
  it('writes at an offset', () => {
    const o = new Float32Array(20).fill(7);
    skyRotation(o, 4, 10);
    expect(o[3]).toBe(7);
    expect(o[16]).toBe(7);
  });
});

describe('buildStars', () => {
  const s = buildStars();
  it('has unit directions and positive light', () => {
    expect(s.length % STAR_FLOATS).toBe(0);
    for (let i = 0; i < s.length; i += STAR_FLOATS) {
      expect(Math.hypot(s[i], s[i + 1], s[i + 2])).toBeCloseTo(1, 4);
      expect(s[i + 3]).toBeGreaterThan(0);
    }
  });
  it('spans the naked-eye magnitudes', () => {
    let lo = Infinity, hi = 0;
    for (let i = 3; i < s.length; i += STAR_FLOATS) { lo = Math.min(lo, s[i]); hi = Math.max(hi, s[i]); }
    expect(hi).toBeCloseTo(starLux(-0.97), 9);
    expect(lo).toBeGreaterThanOrEqual(starLux(6.5) * 0.999);
  });
  it('is deterministic', () => {
    expect(buildStars()).toEqual(s);
  });
});

describe('setStreaks', () => {
  it('is a pure function of sky time', () => {
    const a = new Float32Array(NSTREAK * STREAK_FLOATS), b = new Float32Array(NSTREAK * STREAK_FLOATS);
    for (let t = 0; t < 400; t += 0.37) {
      setStreaks(a, t);
      b.fill(5);
      setStreaks(b, t);
      expect(b).toEqual(a);
    }
  });
  it('shows a satellite some of the time', () => {
    const a = new Float32Array(NSTREAK * STREAK_FLOATS);
    let on = 0;
    for (let t = 0; t < 500; t += 1) { setStreaks(a, t); if (a[19] > 0) on++; }
    expect(on).toBeGreaterThan(100);
  });
});

describe('sky constants', () => {
  it('emits the wgsl constants', () => {
    const w = skyWgslConsts();
    for (const n of ['SKY_GC', 'SKY_GP', 'SKY_GB', 'SKY_SUN', 'SKY_ECLN', 'SKY_K', 'NSTREAK']) expect(w).toContain(`const ${n}`);
  });
  it('picks a finer cube mip for a narrower view', () => {
    expect(cubeLod(0.2, 1440, 2048)).toBeLessThanOrEqual(cubeLod(0.6, 1440, 2048));
    expect(cubeLod(0.01, 1440, 2048)).toBe(0);
  });
});
