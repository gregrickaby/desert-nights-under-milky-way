// ============================================================================
// things that are not on the species list
// ============================================================================
// A grey visitor that pops up from behind cover when the light finds its hiding place and then beams out, a very tall figure that only
// stands still while nobody looks straight at it, and a craft that sometimes hangs over the far buttes.
const EGG0 = AN.length;
let eggsOn = true;
const setEgg = (e, x, y, z, yaw, s = 1, tint = 0) => {
  const q = (EGG0 + e) * IS;
  animData[q] = x; animData[q + 1] = y; animData[q + 2] = z; animData[q + 3] = s; animData[q + 4] = 0; animData[q + 5] = sin(yaw / 2); animData[q + 6] = 0; animData[q + 7] = cos(yaw / 2);
  animData[q + 8] = 0; animData[q + 9] = 0; animData[q + 10] = tint; animData[q + 11] = 1e9;
};
const HIDE = [[-57, -37], [PLACE.truck[0] - 3, PLACE.truck[1] + 2.5], [-128, 146], slotAt(0.52), [23, -53], [-90, 69], [PLACE.panel[0] - 5, PLACE.panel[1] + 3], [37, 5], [-8, 12]];
const SHADEC = [0.8, 0.7, 1], UFOC = [0.5, 1, 0.9], BEAMC = [0.55, 0.8, 1];
let fi2 = 0;
const A_SPOT = fi2++, A_ON = fi2++, A_T = fi2++, S_X = fi2++, S_Z = fi2++, S_ON = fi2++, S_T = fi2++, S_LOOK = fi2++, U_ON = fi2++, U_T = fi2++, A_X = fi2++, A_Z = fi2++, A_BM = fi2++, A_PRE = fi2++, S_HUSH = fi2++;
// seconds from the start of the visitor's riser to the first string stab, when it appears
const RISE = 4.1;
// waits between appearances differ on every visit, drawn outside the seeded generator so module load leaves the world's sequence alone
const wait = (a, b) => a + (b - a) * Math.random();
const E = new Float64Array(fi2); E[A_T] = wait(15, 60); E[S_T] = wait(25, 75); E[U_T] = wait(60, 180);
eggSim = (dt) => {
  const cx = F[CX], cy = F[CY], cz = F[CZ], fx = CB[6], fy = CB[7], fz = CB[8];
  setEgg(0, 0, -90, 0, 0); setEgg(1, 0, -90, 0, 0); setEgg(2, 0, -900, 0, 0);
  if (!eggsOn || menu || mode > 1) return;
  const low = cy - groundH(cx, cz) < 8, yawF = atan2(fx, fz);
  // the visitor: pops up from a hiding place when you come near it, or, if you never do, right in front of you
  E[A_T] -= dt;
  if (!E[A_ON]) {
    if (E[A_PRE]) {
      // the riser builds and cuts to silence; it appears on the first stab, timed by the audio clock when there is sound
      const w = scareIn();
      if (w < -1e8 ? -E[A_T] > RISE : w <= 0) {
        if (E[A_PRE] > 1) { const a = yawF + rr(-0.3, 0.3), r = rr(6, 9), x = cx + sin(a) * r, z = cz + cos(a) * r; if (maskAt(x, z, 1) < 0.2) { E[A_X] = x; E[A_Z] = z; } }
        E[A_ON] = 1; E[A_PRE] = 0; E[A_T] = 0;
      }
    } else if (E[A_T] <= 0 && low && E[S_HUSH] <= 0) {   // not until the tall one's sting has rung out
      let found = 0;
      for (let k = 0; k < HIDE.length && !found; k++) { const dx = HIDE[k][0] - cx, dz = HIDE[k][1] - cz, d = hypot(dx, dz); if (d < 15 && d > 3 && (dx * fx + dz * fz) / d > 0.6) { E[A_X] = HIDE[k][0]; E[A_Z] = HIDE[k][1]; found = 1; } }
      // in front of you if you never come near a hiding place; picked again in front when it appears
      if (!found && E[A_T] < -15) { const a = yawF + rr(-0.3, 0.3), r = rr(6, 9), x = cx + sin(a) * r, z = cz + cos(a) * r; if (maskAt(x, z, 1) < 0.2) { E[A_X] = x; E[A_Z] = z; found = 2; } }
      if (found) { E[A_PRE] = found; E[A_T] = 0; scare(); }
    }
  } else {
    // it stares for a moment, then beams out: sparkles gather, the body turns to light and is pulled up
    const x = E[A_X], z = E[A_Z], g0 = groundH(x, z), t = -E[A_T], up = min(t / 0.1, 1), b = clamp((t - 2.4) / 1.8, 0, 1);
    if (b > 0 && !E[A_BM]) { E[A_BM] = 1; beamSound(x, g0 + 0.7, z); }
    setEgg(0, x, g0 - 1.35 * (1 - up), z, atan2(cx - x, cz - z), 1, sstep(0.15, 0.85, b));
    if (b > 0) {
      const spk = sstep(0, 0.2, b) * (1 - sstep(0.7, 1, b)), tb = t - 2.4;
      for (let j = 0; j < 28; j++) {
        const ph = (j * 0.618 + tb * 0.8) % 1, a = j * 2.4 + tb * 2.6, r = 0.2 + 0.08 * sin(j * 1.7), tw = 0.5 + 0.5 * sin(tb * 24 + j * 3.1);
        eye(x + sin(a) * r, g0 + ph * (1.4 + 2.2 * b * b), z + cos(a) * r, 0.03, BEAMC, 3, 5 * spk * tw * tw * sin(PI * ph), 0, 0);
      }
      eye(x, g0 + 0.7 + 1.2 * b * b, z, 0.9, BEAMC, 3, 0.35 * spk, 0, 0);
    }
    if (t > 4.2) { E[A_ON] = 0; E[A_BM] = 0; E[A_T] = wait(40, 80); }
  }
  // the tall one: stands just outside your view; when you turn and see it, it holds your gaze for a moment, then is gone
  E[S_T] -= dt; E[S_HUSH] -= dt;
  if (!E[S_ON]) {
    if (E[S_T] <= 0 && low) {
      const a = yawF + (rnd() < 0.5 ? 1 : -1) * rr(0.95, 1.5), r = rr(10, 16), x = cx + sin(a) * r, z = cz + cos(a) * r;
      if (maskAt(x, z, 1) < 0.15 && maskAt(x, z, 3) < 0.2) { E[S_X] = x; E[S_Z] = z; E[S_ON] = 1; E[S_LOOK] = 0; } else E[S_T] = 1;
    }
  } else {
    const x = E[S_X], z = E[S_Z], g0 = groundH(x, z), dx = x - cx, dy = g0 + 2.2 - cy, dz = z - cz, d = hypot(dx, dy, dz), yaw = atan2(-dx, -dz), s = sin(yaw), c = cos(yaw);
    const seen = E[S_ON] > 1;
    if (!seen && (dx * fx + dy * fy + dz * fz) / d > 0.9) {
      // caught while the visitor's riser plays or the visitor is out, it slips away without a sound so the stings never collide
      if (E[A_PRE] || E[A_ON]) { E[S_ON] = 0; E[S_T] = wait(35, 70); }
      else { E[S_LOOK] += dt; if (E[S_LOOK] > 0.25) { E[S_ON] = 2; E[S_LOOK] = 0; E[S_HUSH] = 2.5; sting(1); } }
    } else if (seen) E[S_LOOK] += dt;
    if (E[S_ON]) {
      setEgg(1, x, g0 - 0.03, z, yaw, 1, seen ? 1 : 0);
      for (let m = -1; m <= 1; m += 2) eye(x + c * 0.036 * m + s * 0.1, g0 + 2.88, z - s * 0.036 * m + c * 0.1, seen ? 0.2 : 0.12, SHADEC, 3, seen ? 20 : 7, 0, 0);
    }
    if ((seen && E[S_LOOK] > 1.4) || d < 5 || d > 90) { E[S_ON] = 0; E[S_T] = wait(35, 70); }
  }
  // the craft: hangs over the twin buttes for a few seconds, then leaves in a hurry
  E[U_T] -= dt;
  if (!E[U_ON] && E[U_T] <= 0) { E[U_ON] = 1; E[U_T] = 0; ufoSound(-170, 190, -345); }
  if (E[U_ON]) {
    const t = -E[U_T], k = max(t - 9, 0), x = -170 + sin(t * 0.7) * 7 + k * k * 420, y = 190 + sin(t * 1.3) * 2.5 + k * k * 160, z = -345 + cos(t * 0.5) * 7 - k * k * 300;
    setEgg(2, x, y, z, t * 2.2, 3); eye(x, y - 2, z, 9, UFOC, 3, 1.2, 0, 0);
    if (t > 10.5) { E[U_ON] = 0; E[U_T] = wait(120, 260); }
  }
};
