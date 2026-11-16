// the sky: where the galaxy, the celestial pole, the ecliptic and the sun sit in world axes at sky time 0, the
// bright star catalogue, the turning of the sky and the meteors and satellites. pure, so it runs in the unit tests.
import { sin, cos, sqrt, abs, exp, max, floor, hypot, clamp, rng, TAU, PI, DEG } from './math.js';

const norm = (v) => { const l = hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// galactic core (24 degrees up in the south), galactic pole and the third galactic axis
export const GC = norm([0, sin(24 * DEG), -cos(24 * DEG)]);
export const GP = norm(cross(GC, norm([-0.35, 0.93, 0.1])));
export const GB = cross(GP, GC);
// north celestial pole at latitude 37.5 degrees, the sun below the horizon, and the ecliptic pole
export const POLE = [0, sin(37.5 * DEG), cos(37.5 * DEG)];
export const SUN = norm([0.78, -0.42, 0.46]);
export const ECLN = norm(cross(SUN, [GC[0] + 0.1 * GP[0], GC[1] + 0.1 * GP[1], GC[2] + 0.1 * GP[2]]));
// earth's rotation in rad/s, and the sky time at the start
export const SIDEREAL = 7.2921e-5;
export const SKY_T0 = 40;
// legacy sky units to cd/m2: puts the moonless zenith near 0.0002 cd/m2 (about 22 mag per square arcsecond)
export const SKY_K = 0.008;

const v3 = (v) => `vec3f(${v.map((x) => x.toFixed(6)).join(', ')})`;
export const skyWgslConsts = () => [
  `const SKY_GC: vec3f = ${v3(GC)};`,
  `const SKY_GP: vec3f = ${v3(GP)};`,
  `const SKY_GB: vec3f = ${v3(GB)};`,
  `const SKY_SUN: vec3f = ${v3(SUN)};`,
  `const SKY_ECLN: vec3f = ${v3(ECLN)};`,
  `const SKY_K: f32 = ${SKY_K};`,
  `const NSTREAK: u32 = ${NSTREAK}u;`,
  '',
].join('\n');

// sky to world rotation at sky time t, as a wgsl mat3x3f (three columns of four floats) at o
export const skyRotation = (out, o, t) => {
  const x = POLE[0], y = POLE[1], z = POLE[2], a = -SIDEREAL * t, c = cos(a), s = sin(a), k = 1 - c;
  out[o] = k * x * x + c; out[o + 1] = k * x * y + s * z; out[o + 2] = k * x * z - s * y; out[o + 3] = 0;
  out[o + 4] = k * x * y - s * z; out[o + 5] = k * y * y + c; out[o + 6] = k * y * z + s * x; out[o + 7] = 0;
  out[o + 8] = k * x * z + s * y; out[o + 9] = k * y * z - s * x; out[o + 10] = k * z * z + c; out[o + 11] = 0;
};

// illuminance at the eye of a star of visual magnitude m, lux
export const starLux = (m) => 2.54e-6 * 10 ** (-0.4 * m);

// blackbody colour of temperature t kelvin, rec.709, before normalising
const kelvin = (t) => {
  t /= 100;
  return [
    t <= 66 ? 1 : clamp(1.293 * (t - 60) ** -0.1332, 0, 1),
    t <= 66 ? clamp(0.39 * Math.log(t) - 0.632, 0, 1) : clamp(1.13 * (t - 60) ** -0.0755, 0, 1),
    t >= 66 ? 1 : clamp(0.543 * Math.log(t - 10) - 1.196, 0, 1),
  ];
};

// a direction from galactic longitude and latitude
const gal = (l, b) => [0, 1, 2].map((i) => GC[i] * cos(b) * cos(l) + GB[i] * cos(b) * sin(l) + GP[i] * sin(b));

export const STAR_FLOATS = 8;
// the bright stars down to magnitude 6.5, about as many as the eye sees on a dark night, crowding towards the
// galactic plane. per star: sky-space direction, illuminance in lux; colour with unit luminance, twinkle seed.
export const buildStars = (n = 9000, seed = 7) => {
  const rnd = rng(seed), out = new Float32Array(n * STAR_FLOATS);
  // seven bright ones placed near the band: direction, magnitude, temperature
  const special = [[gal(-0.14, 0.26), 0.04, 3600], [gal(0.25, -0.1), -0.97, 5400], [gal(0.62, 0.09), 0.13, 5000], [gal(1.17, 0.33), -0.42, 9600],
    [gal(0.83, 0.15), -0.11, 7500], [gal(-0.5, 0.9), -0.37, 4300], [gal(1.5, 0.05), -0.18, 8500]];
  for (let i = 0; i < n; i++) {
    let d, m, T;
    if (i < special.length) [d, m, T] = special[i];
    else {
      do {
        const y = rnd() * 2 - 1, a = rnd() * TAU, r = sqrt(1 - y * y);
        d = [r * cos(a), y, r * sin(a)];
      } while (rnd() > 0.3 + 0.7 * exp(-abs(Math.asin(dot(d, GP))) / 0.3));
      // ten times as many stars per five magnitudes, down to 6.5, none brighter than -0.9
      m = 6.5 + max(2 * Math.log10(rnd() + 1e-9), -7.4);
      T = 2800 + 9500 * rnd() ** 1.6;
    }
    const c = kelvin(T).map((v) => v ** 1.5), Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    out.set([d[0], d[1], d[2], starLux(m), c[0] / Y, c[1] / Y, c[2] / Y, rnd()], i * STAR_FLOATS);
  }
  return out;
};

// integer hash in [0, 1), the same as h3 in the legacy engine
const h3 = (x, y, z) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// meteors and satellites. per streak, 12 floats: sky-space start, width in pixels at 1080 lines;
// end, radiance in legacy sky units; colour, 1 for a meteor's fading head or 0 for an even line
export const NSTREAK = 2, STREAK_FLOATS = 12;
// point at angle t on a great circle picked by k
const sdir = (out, o, k, t) => {
  const a = h3(k, 3, 1) * TAU, b = Math.acos(h3(k, 5, 2) * 2 - 1), nx = sin(b) * cos(a), ny = cos(b), nz = sin(b) * sin(a);
  const l = hypot(nz, nx) || 1, ux = -nz / l, uz = nx / l, vx = ny * uz, vy = nz * ux - nx * uz, vz = -ny * ux, c = cos(t), s = sin(t);
  out[o] = ux * c + vx * s; out[o + 1] = vy * s; out[o + 2] = uz * c + vz * s;
};
// pure functions of sky time st, so a long exposure can replay them
export const setStreaks = (out, st) => {
  out.fill(0);
  // one meteor at most every 9 s
  const k = floor(st / 9), t0 = (k + h3(k, 1, 7) * 0.8) * 9, dur = 0.4 + 0.6 * h3(k, 2, 7), ph = h3(k, 9, 4) * TAU, len = 0.12 + 0.2 * h3(k, 4, 4);
  if (st >= t0 && st < t0 + dur) {
    const u = (st - t0) / dur;
    sdir(out, 0, k + 1000, ph + len * max(u - 0.45, 0)); sdir(out, 4, k + 1000, ph + len * u);
    out[3] = 1.5; out[7] = (2 + 9 * h3(k, 6, 6)) * sin(u * PI) ** 0.5; out[8] = 0.75; out[9] = 1; out[10] = 0.85; out[11] = 1;
  }
  // a satellite every 50 s, crossing for 34 s and fading as it enters the earth's shadow
  const j = floor(st / 50), s0 = j * 50 + 8 * h3(j, 8, 8), u = (st - s0) / 34;
  if (u > 0 && u < 1) {
    const w = 0.011, a0 = h3(j, 7, 3) * TAU + (st - s0) * w;
    sdir(out, 12, j + 5000, a0); sdir(out, 16, j + 5000, a0 + 0.03 * w);
    out[15] = 1.1; out[19] = 1.3 * sstep(0, 0.15, u) * sstep(1, 0.7, u); out[20] = 1; out[21] = 0.95; out[22] = 0.85; out[23] = 0;
  }
};

// solid angle of one internal pixel at the centre of the view, and the cube mip whose texels match it
export const pixelSolidAngle = (tanY, h) => (2 * tanY / h) ** 2;
export const cubeLod = (tanY, h, faceSize) => max(0, Math.log2((2 * tanY / h) / ((PI / 2) / faceSize)));
