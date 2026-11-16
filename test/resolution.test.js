import { describe, it, expect } from 'vitest';
import { createScaleControl, taaPhases, SETTLE } from '../engine/resolution.js';
import { TIERS } from '../engine/gpu.js';

const run = (c, ms, frames) => { for (let i = 0; i < frames; i++) c.step(ms); return c.scale; };

describe('scale control with gpu timing', () => {
  it('holds still until the average settles', () => {
    const c = createScaleControl(TIERS.medium, true);
    for (let i = 0; i < SETTLE - 1; i++) expect(c.step(40)).toBe(1);
    expect(c.step(40)).toBeLessThan(1);
  });
  it('steps down at most 15% at a time, on a 1/64 grid', () => {
    const c = createScaleControl(TIERS.medium, true);
    let prev = c.scale;
    for (let i = 0; i < 300; i++) {
      const s = c.step(60);
      expect(s).toBeGreaterThanOrEqual(prev * 0.85 - 1 / 128);
      expect(Math.round(s * 64)).toBeCloseTo(s * 64, 9);
      prev = s;
    }
  });
  it('never goes below the tier minimum', () => {
    const c = createScaleControl(TIERS.medium, true);
    expect(run(c, 500, 2000)).toBe(TIERS.medium.minScale);
  });
  it('finds a scale near the budget for a pixel-bound load', () => {
    // gpu time proportional to pixels: 28 ms at full resolution
    const c = createScaleControl(TIERS.medium, true);
    for (let i = 0; i < 3000; i++) c.step(28 * c.scale * c.scale);
    const ms = 28 * c.scale * c.scale;
    expect(ms).toBeLessThanOrEqual(TIERS.medium.budgetMs);
    expect(ms).toBeGreaterThan(TIERS.medium.budgetMs * 0.8);
  });
  it('climbs back to full resolution when there is headroom', () => {
    const c = createScaleControl(TIERS.medium, true);
    run(c, 40, 300);
    expect(run(c, 4, 2000)).toBe(TIERS.medium.maxScale);
  });
  it('ignores missing timings', () => {
    const c = createScaleControl(TIERS.medium, true);
    run(c, 0, 100); run(c, NaN, 100);
    expect(c.scale).toBe(1); expect(c.ema).toBe(0);
  });
});

describe('scale control from frame times', () => {
  it('holds inside the 60 Hz band', () => {
    const c = createScaleControl(TIERS.medium, false);
    expect(run(c, 16.7, 500)).toBe(1);
  });
  it('steps down after missed frames', () => {
    const c = createScaleControl(TIERS.medium, false);
    expect(run(c, 33.3, 50)).toBeLessThan(1);
  });
});

describe('taaPhases', () => {
  it('uses the base count at full resolution and more when upscaling', () => {
    expect(taaPhases(8, 1920, 1080, 1920, 1080, 32)).toBe(8);
    expect(taaPhases(8, 1920, 1080, 960, 540, 32)).toBe(32);
    expect(taaPhases(8, 1000, 1000, 800, 800, 32)).toBe(13);
  });
});
