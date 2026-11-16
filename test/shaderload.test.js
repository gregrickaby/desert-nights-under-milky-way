import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createShaderLoader } from '../engine/shaderload.js';
import { wgslConsts } from '../engine/world.js';

const dir = new URL('../engine/shaders/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.wgsl'));

describe('shader loader', () => {
  it('expands includes once each and fetches each file once', async () => {
    const src = { 'a.wgsl': '//#include b.wgsl\n//#include c.wgsl\n@a@', 'b.wgsl': '//#include c.wgsl\n@b@', 'c.wgsl': '@c@' };
    const calls = [];
    const load = createShaderLoader((n) => { calls.push(n); return Promise.resolve(src[n]); });
    const out = await load('a.wgsl');
    expect(out.startsWith(wgslConsts())).toBe(true);
    expect(out.match(/@c@/g)).toHaveLength(1);
    expect(out.indexOf('@c@')).toBeLessThan(out.indexOf('@b@'));
    await load('b.wgsl');
    expect(calls.sort()).toEqual(['a.wgsl', 'b.wgsl', 'c.wgsl']);
  });
  it('resolves every include in engine/shaders', async () => {
    const load = createShaderLoader((n) => Promise.resolve(readFileSync(new URL(n, dir), 'utf8')));
    for (const f of files) {
      const out = await load(f);
      expect(out, f).not.toMatch(/^\/\/#include/m);
    }
  });
  it('defines each wgsl function once per module', async () => {
    const load = createShaderLoader((n) => Promise.resolve(readFileSync(new URL(n, dir), 'utf8')));
    for (const f of files) {
      const names = [...(await load(f)).matchAll(/^\s*fn\s+(\w+)/gm)].map((m) => m[1]);
      expect(new Set(names).size, f).toBe(names.length);
    }
  });
});
