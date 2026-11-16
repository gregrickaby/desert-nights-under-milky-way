import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WORLD, SLOT, NSLOT, TERRAIN_QUADS, heightAt, wgslConsts } from '../engine/world.js';

const n = WORLD.hres;
// a height map that is linear in texel coordinates: 0.25 m per texel east, 0.5 m per texel north
const H = new Float32Array(n * n);
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = 0.25 * i + 0.5 * j;
const texel = (x) => (x / WORLD.size + 0.5) * n - 0.5;

describe('heightAt', () => {
  it('interpolates bilinearly between texels', () => {
    for (const [x, z] of [[0, 0], [12.3, -45.6], [-700.25, 300.75], [1000, -1000]]) {
      expect(heightAt(H, x, z)).toBeCloseTo(0.25 * texel(x) + 0.5 * texel(z), 3);
    }
  });
  it('clamps past the edge of the map', () => {
    expect(heightAt(H, -5000, -5000)).toBe(H[0]);
    expect(heightAt(H, 5000, 5000)).toBe(H[n * n - 1]);
  });
  it('does the same lookup as heightAt() in height.wgsl', () => {
    const w = readFileSync(new URL('../engine/shaders/height.wgsl', import.meta.url), 'utf8');
    expect(w).toMatch(/\/\s*WORLD_SIZE\s*\+\s*0\.5\)\s*\*\s*HRES\s*-\s*0\.5/);
  });
});

describe('world layout', () => {
  it('splits the terrain into whole chunks', () => {
    expect(WORLD.size % WORLD.chunk).toBe(0);
    expect(WORLD.hres % (WORLD.size / WORLD.chunk)).toBe(0);
  });
  it('has distinct slots, one per index', () => {
    expect(Object.values(SLOT).sort((a, b) => a - b)).toEqual([...Array(NSLOT).keys()]);
    expect(TERRAIN_QUADS).toHaveLength(3);
    expect(WORLD.lod1).toBeLessThan(WORLD.lod2);
  });
  it('emits matching wgsl constants', () => {
    const c = wgslConsts();
    expect(c).toContain(`const WORLD_SIZE: f32 = ${WORLD.size}.0;`);
    expect(c).toContain(`const HRES: f32 = ${WORLD.hres}.0;`);
    expect(c).toContain(`const NSLOT: u32 = ${NSLOT}u;`);
    expect(c).toContain(`const KIND_TERRAIN: u32 = ${SLOT.terrain0}u;`);
  });
});
