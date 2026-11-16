// dynamic internal resolution: an averaged frame time steers the render scale towards the tier budget.
import { clamp, ceil, round, sqrt } from './math.js';

// frames between scale changes, so each change is measured before the next one
export const SETTLE = 10;

// with gpu timestamps, step(ms) takes gpu time; without them it takes frame time, where only missed
// frames show, so it holds inside the vsync band and only steps down past a missed frame.
export function createScaleControl(tier, gpuTimed) {
  const c = {
    scale: tier.maxScale, ema: 0, since: 0,
    reset() { c.ema = 0; c.since = 0; },
    // returns the scale to use; unchanged until the average has settled
    step(ms) {
      if (!(ms > 0)) return c.scale;
      c.ema = c.ema ? c.ema + (ms - c.ema) * 0.1 : ms;
      if (++c.since < SETTLE) return c.scale;
      if (!gpuTimed && c.ema < 17.5 && c.ema > 15) return c.scale;
      const target = gpuTimed ? tier.budgetMs * 0.92 : 16.0;
      let s = c.scale * sqrt(target / c.ema);
      s = clamp(s, c.scale * 0.85, c.scale * 1.05);
      if (s > tier.maxScale - 0.03) s = tier.maxScale;
      s = clamp(round(s * 64) / 64, tier.minScale, tier.maxScale);
      if (s !== c.scale) { c.scale = s; c.since = 0; }
      return c.scale;
    },
  };
  return c;
}

// taa jitter phases: more when upscaling further, so every output pixel gets sampled
export const taaPhases = (base, outW, outH, inW, inH, maxPhases) => clamp(ceil(base * (outW / inW) * (outH / inH)), 8, maxPhases);
