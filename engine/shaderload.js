// wgsl loading: `//#include name.wgsl` lines are expanded in place, each file once per module, and the world
// constants go in front. fetchText(name) returns a promise of the file's text and is called once per file.
import { wgslConsts } from './world.js';

export function createShaderLoader(fetchText) {
  const cache = new Map();
  const src = (n) => {
    if (!cache.has(n)) cache.set(n, fetchText(n));
    return cache.get(n);
  };
  return async function loadShader(name) {
    const seen = new Set();
    const expand = async (n) => {
      if (seen.has(n)) return '';
      seen.add(n);
      const lines = (await src(n)).split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\/\/#include\s+(\S+)/);
        if (m) lines[i] = await expand(m[1]);
      }
      return lines.join('\n');
    };
    return wgslConsts() + (await expand(name));
  };
}
