// math helpers. matrices are column-major Float32Arrays and every function writes into a caller-owned array,
// so nothing here allocates when called from the frame loop.

export const { PI, sin, cos, tan, atan2, sqrt, abs, min, max, floor, ceil, exp, log2, hypot, round } = Math;
export const TAU = PI * 2, DEG = PI / 180;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;

// seeded random numbers (mulberry32), so the world is the same on every visit
export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// radical inverse in base b, for halton jitter
export const halton = (i, b) => {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = floor(i / b); }
  return r;
};

// reversed-z perspective with the far plane at infinity: depth 1 at near, 0 at infinity.
// (dx, dy) move the image by that much in ndc, for sub-pixel jitter.
export const perspectiveRevInf = (m, tanY, aspect, near, dx, dy) => {
  m.fill(0);
  m[0] = 1 / (tanY * aspect); m[5] = 1 / tanY;
  m[8] = -dx; m[9] = -dy; m[11] = -1; m[14] = near;
};

// standard perspective with depth 0 at near and 1 at far, for the flashlight shadow map
export const perspective01 = (m, tanY, aspect, near, far) => {
  m.fill(0);
  m[0] = 1 / (tanY * aspect); m[5] = 1 / tanY;
  m[10] = far / (near - far); m[11] = -1; m[14] = (near * far) / (near - far);
};

// view matrix from a position and an orthonormal right / up / forward basis
export const viewMatrix = (m, px, py, pz, rx, ry, rz, ux, uy, uz, fx, fy, fz) => {
  m[0] = rx; m[4] = ry; m[8] = rz; m[12] = -(rx * px + ry * py + rz * pz);
  m[1] = ux; m[5] = uy; m[9] = uz; m[13] = -(ux * px + uy * py + uz * pz);
  m[2] = -fx; m[6] = -fy; m[10] = -fz; m[14] = fx * px + fy * py + fz * pz;
  m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
};

// look along a direction from a position; up is world +y unless the direction is vertical
export const lookDir = (m, px, py, pz, fx, fy, fz) => {
  let l = hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  let ux = 0, uy = 1, uz = 0;
  if (abs(fy) > 0.999) { uy = 0; uz = 1; }
  // right = forward x up
  let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
  l = hypot(rx, ry, rz); rx /= l; ry /= l; rz /= l;
  // up = right x forward
  ux = ry * fz - rz * fy; uy = rz * fx - rx * fz; uz = rx * fy - ry * fx;
  viewMatrix(m, px, py, pz, rx, ry, rz, ux, uy, uz, fx, fy, fz);
};

// o = a * b
export const mul4 = (o, a, b) => {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
};

// o = inverse(m), general 4x4
export const inv4 = (o, m) => {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d;
  o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
  o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d;
  o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
  o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d;
  o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
  o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d;
  o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
};

// frustum planes of a view-projection matrix, normalized, written as 6 vec4 at offset o.
// planes face inwards: dot(n, p) + d >= 0 inside. depth01 picks the near/far rows for 0..1 depth;
// reversed infinite uses near at z <= w and no far plane.
export const frustumPlanes = (out, o, m, reversedInfinite) => {
  // row i of the matrix is m[i], m[4 + i], m[8 + i], m[12 + i]
  for (let k = 0; k < 6; k++) {
    let a, b, c, d;
    const s = k & 1 ? -1 : 1, row = k >> 1;
    if (row < 2) { a = m[3] + s * m[row]; b = m[7] + s * m[4 + row]; c = m[11] + s * m[8 + row]; d = m[15] + s * m[12 + row]; }
    else if (k === 4) {
      // reversed: z <= w is the near side; standard: z >= 0
      if (reversedInfinite) { a = m[3] - m[2]; b = m[7] - m[6]; c = m[11] - m[10]; d = m[15] - m[14]; }
      else { a = m[2]; b = m[6]; c = m[10]; d = m[14]; }
    } else if (reversedInfinite) { a = 0; b = 0; c = 0; d = 1; }
    else { a = m[3] - m[2]; b = m[7] - m[6]; c = m[11] - m[10]; d = m[15] - m[14]; }
    const l = hypot(a, b, c) || 1;
    out[o + k * 4] = a / l; out[o + k * 4 + 1] = b / l; out[o + k * 4 + 2] = c / l; out[o + k * 4 + 3] = d / l;
  }
};

// two small numbers packed as halves into the bits of one f32, a in the low half and b + 4 in the high one, so the
// high half's exponent is never zero and the float is never a denormal the gpu could flush. the shader reads them
// back with unpack2x16float(bitcast<u32>(x)) - vec2f(0, 4). |a| and |b| stay under 3
const hf = new Float32Array(1), hu = new Uint32Array(hf.buffer);
const half = (x) => {
  hf[0] = x;
  const b = hu[0], s = (b >>> 16) & 0x8000, e = ((b >>> 23) & 0xff) - 112;
  if (e <= 0) return s;
  return s | ((e << 10) + ((b >>> 13) & 0x3ff) + ((b >>> 12) & 1));
};
export const half2 = (a, b) => {
  const lo = half(a), hi = half(b + 4);
  hu[0] = (lo | (hi << 16)) >>> 0;
  return hf[0];
};
