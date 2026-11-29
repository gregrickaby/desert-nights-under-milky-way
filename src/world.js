// ============================================================================
// procedural content, built once at load: meshes first, then where everything stands
// ============================================================================
// materials (the fragment shader switches on these)
const M_ROCK = 0, M_SPIKE = 2, M_SAGE = 3, M_CREO = 4, M_CHOLLA = 5, M_GRASS = 6, M_WOOD = 7, M_RUST = 8, M_STEEL = 9, M_PLANK = 10,
  M_WATER = 11, M_FUR = 12, M_FEATHER = 13, M_CHITIN = 14, M_PANEL = 15, M_TIRE = 16, M_ALIEN = 17, M_SHADE = 18, M_UFO = 19, M_JBARK = 20;
const rockAux = () => [M_ROCK, 0, 0];
const rdir = (up = 0.2, spread = 1) => norm3([rr(-1, 1) * spread, up + rnd() * (1 - up), rr(-1, 1) * spread]);

// eroded sandstone: lumps plus beds that stand proud or weather back
const erode = (x, y, z, amp, f, bed) => amp * (fbm3(x * f, y * f * 1.6, z * f, 4) - 0.5) + bed * (vnoise(7.3, y * 1.9 / (amp + 0.2), 3.1) - 0.5) + bed * 0.5 * (vnoise(1.3, y * 5.3 / (amp + 0.2), 9.1) - 0.5);

function buildRocks() {
  // the great arch: a chain of fat capsules; you look through it along z
  beginMesh();
  { const P = [[-19, -4, 6.5], [-18.5, 14, 5.2], [-16, 27, 4.6], [-9, 36.5, 4.2], [1, 39.5, 4], [10, 36, 4.3], [16.5, 26, 4.8], [19, 13, 5.4], [20.5, -4, 7]];
    nets((x, y, z) => {
      let d = 1e9; const zz = z * 1.25;
      for (let i = 0; i < P.length - 1; i++) d = smin(d, sdCap(x, y, zz, P[i][0], P[i][1], 0, P[i + 1][0], P[i + 1][1], 0, P[i][2], P[i + 1][2]), 2.5);
      return d - erode(x, y, z, 2.2, 0.16, 1.1);
    }, [-30, -4, -9, 31, 47, 9], [88, 74, 27], rockAux); }
  endMesh('arch');
  // a fin of rock with a window through it
  beginMesh();
  nets((x, y, z) => {
    const fin = sdBox(x, y - 9, z, 21 - y * 0.25, 13, 3.4 - y * 0.06, 3), hole = sdEll(x - 2, y - 9, z, 9.5, 6.5, 9);
    return max(fin, -hole) - erode(x, y, z, 1.6, 0.2, 0.9);
  }, [-25, -4, -6, 25, 24, 6], [84, 48, 21], rockAux);
  endMesh('window');
  // hoodoos: a soft column under a hard cap
  for (let v = 0; v < 8; v++) {
    const k1 = rr(0.5, 1.5), k2 = rr(0, 6), k3 = rr(0, 6), H = rr(5.5, 10), cap = H - rr(1.2, 2), capA = v % 3 ? rr(0.5, 1.3) : 0, lx = rr(-0.9, 0.9), lz = rr(-0.9, 0.9), a2 = rr(0, 6), a3 = rr(0, 6), fat = rr(0.8, 1.25), o = v * 17;
    beginMesh();
    nets((x, y, z) => {
      const t = y / H, cx = lx * t * t + 0.25 * sin(y * 0.9 + k3), cz = lz * t * t + 0.25 * cos(y * 0.7 + k2), th = atan2(z - cz, x - cx);
      let r = fat * (1.75 - 1.05 * t) + 0.17 * sin(y * k1 * 1.3 + k2) + 0.07 * sin(y * 3.9 + k3) - 0.4 * capA * exp(-(((y - cap + 1.3) / 0.7) ** 2));
      r *= 1 + 0.2 * sin(2 * th + a2 + y * 0.3) + 0.12 * sin(3 * th + a3);
      let d = max((hypot(x - cx, z - cz) - max(r, 0.3)) * 0.7, y - (capA ? cap + 0.1 : H) + 0.5 * sin(th * 2 + a3), -y - 1.5);
      if (capA) d = smin(d, sdBox(x - cx - lz * 0.5, y - cap, z - cz + lx * 0.5, 1.1 * capA + 0.5, 0.45, 0.9 * capA + 0.4, 0.3), 0.35);
      return d - 1.2 * (fbm3(x * 0.33 + o, y * 0.3, z * 0.33, 2) - 0.5) - erode(x + o, y, z, 0.8, 0.5, 0.12);
    }, [-3.6, -1.6, -3.6, 3.6, 10.6, 3.6], [37, 62, 37], rockAux);
    endMesh('hoodoo' + v);
  }
  // the balanced rock: a boulder on a weathered neck
  beginMesh();
  nets((x, y, z) => {
    const neck = max(hypot(x, z) - (3.3 - 0.12 * y + 0.45 * sin(y * 1.3) - 0.7 * exp(-(((y - 9.6) / 1.6) ** 2))), y - 12.6, -y - 2) * 0.8;
    let top = sdEll(x - 0.6, y - 15.6, z + 0.3, 6, 4.3, 4.8) - 1.6 * (fbm3(x * 0.2 + 3, y * 0.2, z * 0.2, 3) - 0.5);
    top = max(top, 0.5 * x + 0.75 * y + 0.43 * z - 14.6, -0.7 * x + 0.6 * y - 0.39 * z - 11.2, y - 19.3);
    return smin(neck - 0.9 * (fbm3(x * 0.3, y * 0.25, z * 0.3 + 9, 2) - 0.5), top, 0.9) - erode(x, y, z, 0.8, 0.3, 0.45);
  }, [-8, -2, -8, 8.5, 21.5, 8], [48, 68, 46], rockAux);
  endMesh('balanced');
  // loose boulders and pebbles
  for (let v = 0; v < 3; v++) {
    const a = rr(0.7, 1), b = rr(0.55, 0.9), c = rr(0.7, 1), o = rr(0, 50), pl = [rdir(-1), rdir(-1), rdir(-1)];
    beginMesh();
    nets((x, y, z) => {
      let d = sdEll(x, y, z, a, b, c);
      for (const n of pl) d = max(d, x * n[0] + y * n[1] + z * n[2] - 0.62);
      return d - 0.3 * (fbm3(x * 1.7 + o, y * 1.7, z * 1.7, 3) - 0.5);
    }, [-1.3, -1.3, -1.3, 1.3, 1.3, 1.3], [26, 26, 26], rockAux);
    endMesh('boulder' + v);
  }
  beginMesh();
  nets((x, y, z) => sdEll(x, y, z, 1, 0.6, 0.8) - 0.3 * (fbm3(x * 1.5, y * 1.5 + 9, z * 1.5, 2) - 0.5), [-1.3, -1, -1.3, 1.3, 1, 1.3], [11, 9, 11], rockAux);
  endMesh('pebble');
  // the petroglyph slab: flat varnished face on +z
  beginMesh();
  nets((x, y, z) => {
    // a fallen block with one flat, varnished face
    return max(sdEll(x, y - 1.0, z + 1.3, 3.4, 2.8, 2.1) - 0.7 * (fbm3(x * 0.7, y * 0.7, z * 0.7, 3) - 0.5), z - 0.05);
  }, [-4, -2, -3.8, 4, 4.2, 0.4], [54, 42, 28], () => [M_PANEL, 0, 0]);
  endMesh('panel');
}

function buildSetPieces() {
  // 1950s pickup, nose toward +x, metres
  const wheels = [[1.55, 0.36, 0.8], [1.55, 0.36, -0.8], [-1.3, 0.36, 0.84], [-1.3, 0.36, -0.84]];
  const wheel = (x, y, z) => { let d = 1e9; for (const w of wheels) d = min(d, max(hypot(x - w[0], y - w[1]) - 0.37, abs(z - w[2]) - 0.11) - 0.03); return d; };
  beginMesh();
  nets((x, y, z) => {
    const az = abs(z);
    let cab = sdBox(x - 0.42, y - 1.14, z, 0.64, 0.52, 0.84, 0.24);
    cab = max(cab, -sdBox(x - 0.42, y - 1.12, z, 0.56, 0.45, 0.76, 0.2));                       // hollow
    cab = max(cab, -sdBox(x - 1.0, y - 1.36, z, 0.3, 0.2, 0.66, 0.08));                           // windshield
    cab = max(cab, -sdBox(x - 0.45, y - 1.36, az - 0.84, 0.36, 0.19, 0.2, 0.06));                 // side windows
    cab = max(cab, -sdBox(x + 0.2, y - 1.38, z, 0.2, 0.15, 0.5, 0.06));                           // rear window
    const hood = sdBox(x - 1.5, y - 0.9, z, 0.66, 0.27, 0.62 - 0.12 * clamp(x - 1.2, 0, 1), 0.22);
    const fend = min(sdEll(x - 1.55, y - 0.7, az - 0.78, 0.66, 0.36, 0.25), sdEll(x + 1.3, y - 0.7, az - 0.93, 0.62, 0.36, 0.2));
    let bed = sdBox(x + 1.28, y - 0.85, z, 1.12, 0.3, 0.9, 0.05);
    bed = max(bed, -sdBox(x + 1.28, y - 0.98, z, 1.03, 0.36, 0.81, 0.03));
    const lamp = hypot(x - 2.1, y - 0.86, az - 0.6) - 0.14, bump = sdCap(x, y, z, 2.3, 0.52, -0.95, 2.3, 0.52, 0.95, 0.07);
    const board = sdBox(x - 0.3, y - 0.5, az - 0.95, 0.75, 0.035, 0.12, 0.03), frame = sdBox(x, y - 0.5, z, 2.2, 0.09, 0.5, 0.04);
    let d = min(smin(smin(cab, hood, 0.1), fend, 0.08), bed, lamp, bump, board, frame);
    d = max(d, -(hypot(x - 2.17, y - 0.86, az - 0.6) - 0.09));
    d += 0.012 * (vnoise(x * 9, y * 9, z * 9) - 0.5);
    return min(d, wheel(x, y, z));
  }, [-2.6, 0, -1.25, 2.5, 1.8, 1.25], [118, 43, 59], (x, y, z) => [wheel(x, y, z) < 0.03 ? M_TIRE : M_RUST, 0, 0]);
  endMesh('truck');

  // windmill tower (the wheel is its own mesh so it can turn)
  beginMesh();
  { const H = 9, leg = (s, t) => [s[0] * mix(1.35, 0.22, t), H * t, s[1] * mix(1.35, 0.22, t)], C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const a = C[i], b = C[(i + 1) % 4];
      beam(leg(a, 0), leg(a, 1), 0.05, M_STEEL);
      for (let l = 0; l < 5; l++) {
        const t0 = l / 5, t1 = (l + 1) / 5;
        beam(leg(a, t1), leg(b, t1), 0.03, M_STEEL);
        beam(leg(a, t0), leg(b, t1), 0.02, M_STEEL); beam(leg(b, t0), leg(a, t1), 0.02, M_STEEL);
      }
    }
    box([0, H + 0.02, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.5, 0.02, 0.5, M_PLANK);
    box([0, H + 0.42, 0.05], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.14, 0.2, 0.3, M_STEEL);
    beam([0, H + 0.42, -0.2], [0, H + 0.42, -2.5], 0.025, M_STEEL);
    box([0, H + 0.42, -2.6], [0, 0, 1], [0, 1, 0], [1, 0, 0], 0.65, 0.42, 0.006, M_STEEL);
    tube([0, 0, 0], [0, H, 0], 0.03, 0.03, 6, M_STEEL, 0, 0, 0);
    tube([0, 0.25, 0], [5.2, 0.25, -3.4], 0.04, 0.04, 6, M_STEEL, 0, 0, 0); }
  endMesh('mill');
  beginMesh();
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU, c = cos(a), s = sin(a), rad = [c, s, 0], tan_ = [-s * 0.83, c * 0.83, 0.55];
    box([c * 1.02, s * 1.02, 0], rad, tan_, cross(rad, tan_), 0.62, 0.15, 0.004, M_STEEL, 2);
    const a2 = ((i + 1) / 18) * TAU;
    beam([c * 1.55, s * 1.55, 0], [cos(a2) * 1.55, sin(a2) * 1.55, 0], 0.012, M_STEEL, 2);
    beam([c * 0.55, s * 0.55, 0], [cos(a2) * 0.55, sin(a2) * 0.55, 0], 0.012, M_STEEL, 2);
    if (i % 3 === 0) beam([0, 0, -0.05], [c * 1.55, s * 1.55, 0], 0.012, M_STEEL, 2);
  }
  endMesh('wheel');
  // stock tank with still water
  beginMesh();
  tube([0, -0.4, 0], [0, 0.72, 0], 2.6, 2.6, 40, M_STEEL, 0, 0, 0, 0.5, 1); tube([0, -0.4, 0], [0, 0.72, 0], 2.54, 2.54, 40, M_STEEL, 0, 0, 0, 0.5, 0.8);
  { const base = MV.length / VS; vert(0, 0.58, 0, 0, 1, 0, M_WATER, 0, 1, 0);
    for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; vert(cos(a) * 2.55, 0.58, sin(a) * 2.55, 0, 1, 0, M_WATER, 0, 1, 0); MI.push(base, base + 1 + i, base + 1 + ((i + 1) % 40)); } }
  endMesh('tank');
}

// ---- teddy bear cholla ----
// club-shaped joints covered in low tubercles. a plant is a dark trunk of old joints under a crowded golden crown,
// with fallen joints around its foot. joints come in four shapes, each a tubercled mesh for close up and a smooth one
// further out; eight template plants are grown from them, and each is also baked whole into one far mesh.
// the joint shapes are in the layout at the top of shaders.js. joint instances use the mesh instance layout:
// position, scale, rotation, halo (how far the shader's spine halo stands in for real spines), age (0 fresh, 1 dead),
// occlusion, fade distance
const CJ_NV = 4, CJ_NT = 8;
const cjRows = (v) => round(CJ_LEN[v] / CJ_ROW);
// radius profile along the joint: closed at both ends, widest a little past the middle
const cjProf = (t) => Math.pow(max(sin(PI * Math.pow(clamp(t, 0, 1), 1.25)), 0), 0.45);
// tubercle height at t along the joint and angle phi around it: 0 in the grooves, 1 on top
const cjTub = (v, t, phi) => {
  const r = t * cjRows(v), s = (phi / TAU) * CJ_AROUND, j0 = floor(r - 0.5);
  let best = 9;
  for (let j = j0 - 1; j <= j0 + 2; j++) {
    let ds = s - 0.5 * (j & 1) - CJ_TWIST * j - 0.5; ds -= round(ds);
    const dr = r - (j + 0.5); best = min(best, ds * ds + dr * dr);
  }
  return 0.5 + 0.5 * cos(PI * min(sqrt(best) / CJ_TUBW, 1));
};
const cjPoint = (v, t, phi, bump, out) => {
  const L = CJ_LEN[v], p = cjProf(t), R = CJ_R * p + (bump ? CJ_TUB * min(p * 1.6, 1) * cjTub(v, t, phi) : 0);
  out[0] = CJ_BEND[v] * L * t * t + R * cos(phi); out[1] = L * t; out[2] = R * sin(phi);
  return out;
};
// outward normal of the smooth club from its partial derivatives, kept off the poles where they vanish
const cjA = [0, 0, 0], cjB = [0, 0, 0], cjC = [0, 0, 0], cjD = [0, 0, 0];
const cjNormal = (v, t, phi, out) => {
  const tt = clamp(t, 0.004, 0.996), e = 1e-4;
  cjPoint(v, tt - e, phi, 0, cjA); cjPoint(v, tt + e, phi, 0, cjB); cjPoint(v, tt, phi - e, 0, cjC); cjPoint(v, tt, phi + e, 0, cjD);
  const ux = cjB[0] - cjA[0], uy = cjB[1] - cjA[1], uz = cjB[2] - cjA[2], wx = cjD[0] - cjC[0], wy = cjD[1] - cjC[1], wz = cjD[2] - cjC[2];
  out[0] = uy * wz - uz * wy; out[1] = uz * wx - ux * wz; out[2] = ux * wy - uy * wx;
  return norm3(out);
};
const cjRot = (q, v) => {
  const tx = 2 * (q[1] * v[2] - q[2] * v[1]), ty = 2 * (q[2] * v[0] - q[0] * v[2]), tz = 2 * (q[0] * v[1] - q[1] * v[0]);
  return [v[0] + q[3] * tx + q[1] * tz - q[2] * ty, v[1] + q[3] * ty + q[2] * tx - q[0] * tz, v[2] + q[3] * tz + q[0] * ty - q[1] * tx];
};
// joint v as ns sides by nr rings, placed at p, turned by q and scaled by s. the material carries the shape in tenths,
// from 5 on the tubercled meshes and from 4.6 on smooth ones. tubercled meshes keep smooth normals; the shader adds the bumps
const cjMesh = (v, ns, nr, bump, p, q, s, age, ao) => {
  const a = [0, 0, 0], n = [0, 0, 0], first = [];
  for (let i = 0; i <= nr; i++) {
    // rings bunch up towards the rounded ends
    const t = 0.5 - 0.5 * cos((PI * i) / nr), neck = 0.7 + 0.3 * min(cjProf(t) * 1.6, 1);
    for (let k = 0; k <= ns; k++) {
      const phi = (TAU * k) / ns;
      cjPoint(v, t, phi, bump, a); cjNormal(v, t, phi, n);
      if (i === 0) { n[0] = 0; n[1] = -1; n[2] = 0; }
      const w = cjRot(q, a), m = cjRot(q, n), id = vert(p[0] + w[0] * s, p[1] + w[1] * s, p[2] + w[2] * s, m[0], m[1], m[2], M_CHOLLA - (bump ? 0 : 0.4) + v * 0.1, age, ao * neck * (bump ? 0.8 + 0.2 * cjTub(v, t, phi) : 1), 0);
      if (k === 0) first.push(id);
    }
  }
  // triangles face the way the normals point; the end rings are single points, so one triangle of each quad there is left out
  const tri = (i, j, k) => {
    const A = i * VS, B = j * VS, C = k * VS, ux = MV[B] - MV[A], uy = MV[B + 1] - MV[A + 1], uz = MV[B + 2] - MV[A + 2], wx = MV[C] - MV[A], wy = MV[C + 1] - MV[A + 1], wz = MV[C + 2] - MV[A + 2];
    if ((uy * wz - uz * wy) * MV[A + 3] + (uz * wx - ux * wz) * MV[A + 4] + (ux * wy - uy * wx) * MV[A + 5] >= 0) MI.push(i, j, k); else MI.push(i, k, j);
  };
  for (let i = 0; i < nr; i++) for (let k = 0; k < ns; k++) {
    const a0 = first[i] + k, b0 = first[i + 1] + k;
    if (i > 0) tri(a0, a0 + 1, b0);
    if (i < nr - 1) tri(a0 + 1, b0 + 1, b0);
  }
};
// quaternions as [x, y, z, w]
const cjMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
// the rotation taking +y to unit vector d, then turned by roll about it
const cjAxis = (d, roll) => {
  const q = [d[2], 0, -d[0], 1 + d[1]], l = hypot(q[0], q[1], q[2], q[3]);
  return cjMul(l < 1e-6 ? [1, 0, 0, 0] : q.map((c) => c / l), [0, sin(roll / 2), 0, cos(roll / 2)]);
};
// a direction tilted from d by angle, towards a random side
const cjTilt = (d, angle) => {
  const [u, w] = perp([...d]), ps = rnd() * TAU, c = cos(angle), sn = sin(angle);
  return norm3([0, 1, 2].map((k) => d[k] * c + (u[k] * cos(ps) + w[k] * sin(ps)) * sn));
};
// a joint of shape v from p along d, with its tip where the next one grows
const cjJoint = (out, p, d, v, s, age) => {
  const q = cjAxis(d, rnd() * TAU), tip = cjRot(q, [CJ_BEND[v] * CJ_LEN[v] * s, CJ_LEN[v] * s, 0]);
  out.push({ p, q, v, s, age });
  return [p[0] + tip[0], p[1] + tip[1], p[2] + tip[2]];
};
// one plant at the origin, about size metres tall, as joints { p, q, v, s, age }
const cjGrow = (size) => {
  const out = [], attach = (p, tip, back) => [0, 1, 2].map((k) => tip[k] + (p[k] - tip[k]) * back);
  // trunk: long old joints stacked nearly upright; the crown adds about half a metre over it
  const trunkH = max(size - 0.5, size * 0.25) * (0.85 + 0.3 * rnd()), upper = [];
  let p = [0, -0.03, 0], d = cjTilt([0, 1, 0], 0.06 * rnd());
  while (p[1] < trunkH) {
    const v = rnd() < 0.6 ? 3 : 2, tip = cjJoint(out, p, d, v, 1.05 + 0.25 * rnd(), 0.85 + 0.15 * rnd());
    if (p[1] > trunkH * 0.2) upper.push([p, tip]);
    p = attach(p, tip, 0.1); d = norm3([d[0] + (rnd() - 0.5) * 0.12, d[1] + 0.08, d[2] + (rnd() - 0.5) * 0.12]);
  }
  // crown: branching chains of short joints, crowded and turned upwards
  const branch = (p0, d0, depth) => {
    const v = rnd() < 0.45 ? 0 : rnd() < 0.75 ? 1 : 2, tip = cjJoint(out, p0, d0, v, 0.85 + 0.3 * rnd(), depth === 0 ? 0.2 + 0.25 * rnd() : 0.12 * rnd());
    if (depth >= 4 || out.length > 140) return;
    for (let k = depth === 0 ? 4 + (rnd() < 0.5 ? 1 : 0) : rnd() < 0.3 ? 1 : rnd() < 0.85 ? 2 : 3; k > 0; k--) {
      const c = cjTilt(d0, (25 + 40 * rnd()) * DEG);
      branch(attach(p0, tip, 0.08 + 0.12 * rnd()), norm3([c[0], c[1] + 0.45, c[2]]), depth + 1);
    }
  };
  branch(p, d, 0);
  // short arms all round the upper trunk, rising into the crown
  for (const [b, tip] of upper) for (let k = 2 + floor(rnd() * 2); k > 0; k--) branch(attach(b, tip, 0.1 + 0.6 * rnd()), cjTilt([0, 1, 0], (55 + 30 * rnd()) * DEG), 1);
  // dead joints still clinging all down the trunk, which make it dark and shaggy
  for (let i = 0, n = out.length; i < n; i++) if (out[i].age > 0.8 && out[i].p[1] > 0.05) for (let k = 2 + floor(rnd() * 3); k > 0; k--) {
    const j = out[i], at = rnd(), b = cjRot(j.q, [CJ_BEND[j.v] * CJ_LEN[j.v] * j.s * at * at, CJ_LEN[j.v] * j.s * at, 0]);
    cjJoint(out, [j.p[0] + b[0], j.p[1] + b[1], j.p[2] + b[2]], cjTilt([0, rnd() < 0.5 ? 1 : -1, 0], (50 + 40 * rnd()) * DEG), rnd() < 0.5 ? 0 : 1, 0.75 + 0.25 * rnd(), 0.9 + 0.1 * rnd());
  }
  // crowded joints deep in the crown see less sky
  for (const j of out) {
    let occ = 0;
    for (const k of out) if (k !== j) { const dx = k.p[0] - j.p[0], dy = k.p[1] - j.p[1], dz = k.p[2] - j.p[2]; occ += exp(-(dx * dx + dy * dy + dz * dz) / 0.008) * (dy > 0 ? 1.5 : 0.5); }
    j.ao = clamp(1 / (1 + 0.3 * occ), 0.35, 1);
  }
  return out;
};
// areoles sit just above the top of each tubercle, except in the neck row and right at the tip. 8 floats each:
// position and outward normal, each padded to a vec4, CJ_MAXA slots per shape; CJA_N[v] is how many shape v has
const CJA = new Float32Array(CJ_NV * CJ_MAXA * 8), CJA_N = new Int32Array(CJ_NV);
for (let v = 0; v < CJ_NV; v++) {
  const p = [0, 0, 0], n = [0, 0, 0], R = cjRows(v);
  for (let j = 1; j < R; j++) for (let i = 0; i < CJ_AROUND; i++) {
    const t = (j + 0.78) / R;
    if (t > 0.985) continue;
    const phi = ((i + 0.5 + 0.5 * (j & 1) + CJ_TWIST * j) / CJ_AROUND) * TAU;
    cjPoint(v, t, phi, 1, p); cjNormal(v, t, phi, n);
    CJA.set(p, (v * CJ_MAXA + CJA_N[v]) * 8); CJA.set(n, (v * CJ_MAXA + CJA_N[v]) * 8 + 4);
    CJA_N[v]++;
  }
}
// the templates: joints in plant space grouped by shape, CJT_O[t * 5 + v] the first of shape v in template t
let CJT, CJT_O;
// placed plants: position, scale, rotation, template, fade distance; fallen joints in world space, grouped by plant and shape
const CHOLLA = [], CHOLLA_IS = 10;
let CJF, CJF_O;
function buildCholla() {
  const keep = seed; seed = 7177;
  for (let v = 0; v < CJ_NV; v++) {
    beginMesh(); cjMesh(v, 24, cjRows(v) * 2 + 6, 1, [0, 0, 0], [0, 0, 0, 1], 1, 0, 1); endMesh('cjointHi' + v);
    beginMesh(); cjMesh(v, 12, 10, 0, [0, 0, 0], [0, 0, 0, 1], 1, 0, 1); endMesh('cjointLo' + v);
  }
  const T = [], O = [];
  for (let t = 0; t < CJ_NT; t++) {
    const js = cjGrow(0.9 + (0.9 * t) / (CJ_NT - 1));
    beginMesh(); for (const j of js) cjMesh(j.v, 5, 4, 0, j.p, j.q, j.s, j.age, j.ao); endMesh('cfar' + t);
    for (let v = 0; v <= CJ_NV; v++) { O.push(T.length / IS); if (v < CJ_NV) for (const j of js) if (j.v === v) T.push(j.p[0], j.p[1], j.p[2], j.s, ...j.q, 0, j.age, j.ao, 0); }
  }
  CJT = new Float32Array(T); CJT_O = new Int32Array(O);
  seed = keep;
}
// a placed plant takes the same random draws as put(), so nothing else moves; the templates already vary in height,
// so the 0.8 to 1.7 scale range narrows to 0.85 to 1.15
const putCholla = (name, x, y, z, s, q, fade) => { CHOLLA.push(x, y, z, 0.85 + (s - 0.8) / 3, q[0], q[1], q[2], q[3], floor(rnd() * CJ_NT), fade); };
// fallen joints lying around each plant's foot, browning as they age; CJF_O[p * 4 + v] is plant p's first of shape v
function dropCholla() {
  const keep = seed; seed = 9091;
  const out = [], start = [];
  for (let i = 0; i < CHOLLA.length; i += CHOLLA_IS) {
    const x = CHOLLA[i], z = CHOLLA[i + 2], s = CHOLLA[i + 3], js = [];
    for (let k = 3 + floor(rnd() * 7); k--;) {
      const r = (0.2 + 0.7 * sqrt(rnd())) * s, a = rnd() * TAU, fx = x + cos(a) * r, fz = z + sin(a) * r, ay = rnd() * TAU, v = floor(rnd() * 3), sc = 0.8 + 0.3 * rnd();
      // along the ground, tipped to its slope, half sunk at the middle
      const sx = groundH(fx + 0.1, fz) - groundH(fx - 0.1, fz), sz = groundH(fx, fz + 0.1) - groundH(fx, fz - 0.1), dx = cos(ay), dz = sin(ay);
      const d = norm3([dx, (dx * sx + dz * sz) * 5 + (rnd() - 0.5) * 0.2, dz]), q = cjAxis(d, rnd() * TAU), h = CJ_LEN[v] * sc * 0.5;
      js.push({ v, a: [fx - d[0] * h, groundH(fx, fz) + CJ_R * 0.5 - d[1] * h, fz - d[2] * h, sc, ...q, 0, 0.3 + 0.6 * rnd(), 0.8, CHOLLA[i + 9]] });
    }
    for (let v = 0; v < CJ_NV; v++) { start.push(out.length / IS); for (const j of js) if (j.v === v) out.push(...j.a); }
  }
  start.push(out.length / IS);
  CJF = new Float32Array(out); CJF_O = new Int32Array(start);
  seed = keep;
}

// ---- joshua trees ----
// a forked skeleton of curved branches, bark tubes along it at three levels of detail, and leaf rosettes at the branch
// tips. the leaves are built in the vertex shader from the rosette table. model space has the trunk base at the origin,
// +y up, about 5 m tall at scale 1
// shapes 0 to 3 are old many-armed trees, 4 an unbranched young spike and 5 a young tree with its first fork
const JT_NV = 6, JT_AROUND = [24, 12, 6], JT_STEP = [0.06, 0.16, 0.45];
// bark plates are about JT_CELL m across the branch; JT_ASPECT, JT_FADE and the leaf counts are in shaders.js
const JT_CELL = 0.07;
// a point at model height y gives JT_SWAY * y * y metres per unit of gust
const JT_SWAY = 0.004;
// per tree: position, scale, orientation, seed, shape, bark tint, fade distance
const JOSHUA = [], JT_BOX = [], JOSHUA_IS = 12;
// per rosette: position, size, orientation (+y along the branch), shag (negative on a skirt), branch radius, seed,
// the tree's seed, the tree's position and how much the branch tip sways. JT_ROS_O[p] is tree p's first rosette
const JT_ROS = [], JT_ROS_O = [0], JT_RS = 16, JT_TIPS = [];
const jtRng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const jtAdd = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const jtDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// a unit vector tilted from d by angle towards azimuth az
const jtTilt = (d, angle, az) => {
  const t1 = norm3(cross(d, abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(d, t1), s = sin(angle), c = cos(angle);
  return norm3([0, 1, 2].map((k) => d[k] * c + (t1[k] * cos(az) + t2[k] * sin(az)) * s));
};
// the skeleton of shape v: chains of [x, y, z, radius] points, and the tips at the chain ends as
// { p, dir, rad, size, shag, skirt }. a skirt tip sits at a fork and carries only dead leaves hanging down the branch
function jtSkeleton(v) {
  const r = jtRng(4049 + v * 7919), r2 = jtRng(6007 + v * 31), chains = [], tips = [], maxDepth = v < 4 ? 3 + (v % 2) : v - 4;
  // flare: the radius a branch starts at, easing down to rad, so a fork swells out of its parent; d0: the direction
  // it leaves in, turning towards d over the first stretch, so a fork has no kink
  const grow = (p, d, rad, len, depth, flare = rad, d0 = d) => {
    const n = max(3, ceil(len / 0.08)), pts = [[p[0], p[1], p[2], flare * (depth === 0 ? 1.9 : 1)]];
    const rEnd = rad * (depth === 0 ? 0.82 : 0.9), wob = r() * TAU, bend = 0.1 + 0.4 * r();
    let q = p, dd = d0;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      // turn from the parent's direction to the branch's own over about 0.35 m, wobble, and reach for the sky
      dd = norm3(jtAdd(dd, d, min(1, len / n / 0.35) * 1.5));
      // a branch sags under its own weight at first, then elbows up towards the tip
      const lift = depth > 0 ? bend * 1.4 * sstep(0.25, 0.8, t) - 0.25 * (1 - t) : bend * 0.4;
      dd = norm3(jtAdd(jtAdd(dd, [0, 1, 0], lift / n), [cos(wob + t * 3), 0, sin(wob + t * 3)], 0.3 / n));
      q = jtAdd(q, dd, len / n);
      const f = min(1, t * len / max(0.25, rad * 3));
      // the trunk flares into its roots over its first metre
      const root = depth === 0 ? 1 + 0.9 * max(0, 1 - t * len / 1.1) ** 2.5 : 1;
      pts.push([q[0], q[1], q[2], mix(mix(flare, rad, f * f * (3 - 2 * f)), rEnd, t) * root]);
    }
    chains.push(pts);
    // a branch ends in a rosette when deep or thin enough; the trees fork after flowering, so end segments are short.
    // an unbranched young trunk keeps its dead leaves almost to the ground
    if (depth >= maxDepth || rEnd < 0.042) { tips.push({ p: q, dir: dd, rad: rEnd, size: 0.85 + 0.3 * r(), shag: depth === 0 ? len * 0.9 : min(len + 0.3, 0.7 + 0.7 * r()) }); return; }
    // a skirt of dead leaves hangs from the fork back down this branch; old trunks are often bare
    if (depth > 0 || r2() < 0.4) tips.push({ p: q, dir: dd, rad: rEnd, size: 0.9, shag: min(len, (depth > 0 ? 0.5 : 0.3) + 0.6 * r2()), skirt: true });
    const k = r() < 0.3 ? 3 : 2, az0 = r() * TAU;
    for (let c = 0; c < k; c++) {
      // da vinci's rule: the children's cross-sections add up to the parent's
      const rc = rEnd / sqrt(k) * (0.9 + 0.2 * r()), az = az0 + (c + 0.25 * (r() - 0.5)) * TAU / k;
      // tilted out from the parent, then pulled up and away from the trunk
      const dc = norm3(jtAdd(jtAdd(jtTilt(dd, (35 + 35 * r()) * DEG, az), [0, 1, 0], 0.08), norm3([q[0], 0, q[2]]), 0.15));
      const lc = (0.4 + 1.0 * r()) * (depth === 0 ? 1.2 : 1) * (1 - depth * 0.1);
      // the child starts inside the parent's end at the parent's girth, so the joint is closed and swells
      grow(jtAdd(q, dd, -rEnd * 1.5), dc, rc, lc, depth + 1, rEnd * 0.9, dd);
    }
  };
  // a trunk with a slight lean, its base below the ground
  // old trees fork anywhere from head height to well above it; young ones are thinner and shorter
  const young = v >= 4;
  grow([0, -0.2, 0], jtTilt([0, 1, 0], (2 + 8 * r()) * DEG, r() * TAU), (young ? 0.12 : 0.19) + 0.05 * r(), (young ? 1.3 : 1.5) + (young ? 0.6 : 1.6) * r(), 0);
  return { chains, tips };
}
// the wood's shape around its centre line, relative to the radius: slow swellings and pinches, a few big burls,
// broad lumps, and at full detail the stubs of old leaf bases in loose spiral rows and shallow lengthwise ridges.
// the trunk spreads into three uneven root lobes over its first metre, and its ridges run deeper. the coarsest wood
// has too few sides for lobes and takes their mean
const jtBark = (phi, s, seed, rad, lv, trunk) => {
  const swell = 0.09 * sin(s * 1.7 + seed) + 0.05 * sin(s * 4.1 + seed * 3);
  const lump = 0.08 * sin(phi * 2 + 1.7 * sin(s * 0.9 + seed)) * sin(s * 2.3 + phi + seed) + 0.05 * sin(phi * 3 + s * 1.7 + seed * 2);
  const burl = 0.3 * max(0, sin(phi + seed * 1.3) * sin(s * 1.9 + seed * 0.7)) ** 10;
  const base = trunk ? max(0, 1 - s / 1.1) ** 2 : 0;
  const lobe = base * (lv > 1 ? 0.06 : 0.6 * max(0, sin(phi * 3 + seed + 0.5 * sin(phi + seed))) ** 1.5 + (lv ? 0 : 0.08 * sin(phi * 5 + seed * 2)) - 0.1);
  if (lv) return swell + lump + burl + lobe - 0.03;
  const ridge = abs(sin(phi * (5 + floor(rad * 20)) * 0.5 + 0.6 * sin(s * 1.9 + seed))) ** 0.5;
  const stub = max(0, sin(phi * 7 + s * 9 + seed) * sin(s * 26 - phi * 3 + seed * 2)) ** 8;
  return swell + lump + burl + lobe + (trunk ? 0.08 : 0.04) * ridge + 0.06 * stub - 0.05;
};
// one bark tube along a chain at detail lv, with frames carried along it without twisting and a cone over the end.
// the plate uv rides in the vertex: plates around in the material's fraction, plates along in the mode's, and the
// branch's plate count in the ao's whole part
function jtTube(pts, lv, seed, trunk) {
  const around = JT_AROUND[lv], step = JT_STEP[lv], seg = [], ring = [];
  let len = 0;
  for (let i = 1; i < pts.length; i++) { const l = hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); seg.push(l); len += l; }
  // resample the chain to rings about step apart
  const nr = max(2, ceil(len / step) + 1);
  for (let k = 0; k < nr; k++) {
    let s = (k / (nr - 1)) * len, i = 0;
    while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
    const t = min(1, s / seg[i]), a = pts[i], b = pts[i + 1];
    ring.push({ p: [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)], r: mix(a[3], b[3], t), s: (k / (nr - 1)) * len });
  }
  for (let k = 0; k < nr; k++) { const a = ring[max(k - 1, 0)].p, b = ring[min(k + 1, nr - 1)].p; ring[k].d = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); }
  let nrm = norm3(cross(ring[0].d, abs(ring[0].d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  for (const g of ring) { nrm = norm3(jtAdd(nrm, g.d, -jtDot(nrm, g.d))); g.u = nrm; g.w = cross(g.d, nrm); }
  const P = ring.map((g) => {
    const row = [];
    for (let j = 0; j <= around; j++) {
      const phi = (j / around) * TAU, rr_ = g.r * (1 + jtBark(phi, g.s, seed, g.r, lv, trunk)), c = cos(phi), sn = sin(phi);
      row.push([g.p[0] + (g.u[0] * c + g.w[0] * sn) * rr_, g.p[1] + (g.u[1] * c + g.w[1] * sn) * rr_, g.p[2] + (g.u[2] * c + g.w[2] * sn) * rr_]);
    }
    return row;
  });
  const nc = min(63, max(6, round(TAU * pts[pts.length >> 1][3] / JT_CELL))), pv = 1 / (JT_CELL * JT_ASPECT), v0 = (seed * 37) % 600;
  // a vertex with its plate uv; ao darkens the foot of the trunk
  const jv = (p, n, u, v) => vert(p[0], p[1], p[2], n[0], n[1], n[2], M_JBARK + 0.45 * u / 64, JT_SWAY * max(p[1], 0) ** 2, nc + 0.98 * (0.55 + 0.45 * sstep(-0.3, 1.2, p[1])), 4 + 0.45 * v / 1024);
  const ids = [];
  for (let k = 0; k < nr; k++) {
    const row = [], g = ring[k];
    for (let j = 0; j <= around; j++) {
      const jj = j % around, a = P[k][(jj + 1) % around], b = P[k][(jj + around - 1) % around], c = P[min(k + 1, nr - 1)][jj], d = P[max(k - 1, 0)][jj], q = P[k][j];
      const n = norm3(cross([c[0] - d[0], c[1] - d[1], c[2] - d[2]], [a[0] - b[0], a[1] - b[1], a[2] - b[2]]));
      if (jtDot(n, [q[0] - g.p[0], q[1] - g.p[1], q[2] - g.p[2]]) < 0) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2]; }
      row.push(jv(q, n, (j / around) * nc, g.s * pv + v0));
    }
    ids.push(row);
  }
  // counter-clockwise seen from outside, where n points
  const tri = (i, j, k, n) => {
    const A = i * VS, B = j * VS, C = k * VS, ux = MV[B] - MV[A], uy = MV[B + 1] - MV[A + 1], uz = MV[B + 2] - MV[A + 2], wx = MV[C] - MV[A], wy = MV[C + 1] - MV[A + 1], wz = MV[C + 2] - MV[A + 2];
    if ((uy * wz - uz * wy) * n[0] + (uz * wx - ux * wz) * n[1] + (ux * wy - uy * wx) * n[2] >= 0) MI.push(i, j, k); else MI.push(i, k, j);
  };
  const out = (k, j) => { const g = ring[k], q = P[k][j]; return [q[0] - g.p[0], q[1] - g.p[1], q[2] - g.p[2]]; };
  for (let k = 0; k < nr - 1; k++) for (let j = 0; j < around; j++) {
    tri(ids[k][j], ids[k + 1][j], ids[k][j + 1], out(k, j));
    tri(ids[k][j + 1], ids[k + 1][j], ids[k + 1][j + 1], out(k + 1, j + 1));
  }
  const e = ring[nr - 1], tip = jtAdd(e.p, e.d, e.r * 0.6), ti = jv(tip, e.d, 0, e.s * pv + v0 + 1);
  for (let j = 0; j < around; j++) tri(ids[nr - 1][j], ids[nr - 1][j + 1], ti, e.d);
}
// the wood of every shape at every detail, as meshes jwood<detail><shape>, and each shape's tips
function buildJoshua() {
  for (let v = 0; v < JT_NV; v++) {
    const { chains, tips } = jtSkeleton(v);
    JT_TIPS.push(tips);
    // the shape's reach: the widest and highest wood point, and a rosette's radius beyond it
    let rx = 0, ry = 0;
    for (const c of chains) for (const p of c) { rx = max(rx, hypot(p[0], p[2])); ry = max(ry, p[1]); }
    JT_BOX.push(rx + 0.8, ry + 0.8);
    for (let lv = 0; lv < 3; lv++) { beginMesh(); chains.forEach((pts, i) => jtTube(pts, lv, v * 13 + i * 2.7, i === 0)); endMesh('jwood' + lv + v); }
  }
}
// a placed tree takes the same single random draw as put(), so nothing else moves; the rest comes from its own
// generator. the 0.75 to 1.5 scale range maps to the trees' 0.6 to 1.3; 40% of the smaller ones are young
const putJoshua = (name, x, y, z, s, q) => {
  const r = rnd(), v = s < 1.1 && r < 0.4 ? 4 + floor(r * 5) : floor((r * 7.31 % 1) * 4), R = jtRng(floor(r * 4294967296) ^ 0x51ed), S = 0.6 + (s - 0.75) * 0.93;
  JOSHUA.push(x, y, z, S, q[0], q[1], q[2], q[3], r, v, 0.8 + 0.4 * R(), JT_FADE);
  for (const t of JT_TIPS[v]) {
    const p = cjRot(q, t.p), rq = cjAxis(norm3(cjRot(q, t.dir)), R() * TAU);
    JT_ROS.push(x + p[0] * S, y + p[1] * S, z + p[2] * S, t.size * (0.85 + 0.15 * S), rq[0], rq[1], rq[2], rq[3], t.shag * S * (t.skirt ? -1 : 1), t.rad * S, R(), r, x, y, z, JT_SWAY * max(t.p[1], 0) ** 2 * S);
  }
  JT_ROS_O.push(JT_ROS.length / JT_RS);
};

// where the owl sits, in the snag's own coordinates
let PERCH = [0, 4, 0];
function buildPlants() {
  // the draws the old joshua meshes took, so everything grown after them stays where it was
  for (let i = 9173; i--;) rnd();
  buildJoshua();
  // sagebrush and creosote grow from their own seed; the draws after them keep the rest of the world where it was.
  // each is grown twice from the same draws: near, and a far copy with three-sided stems and a third of the leaves
  // grown 1.6 times larger, so it keeps its outline and cover
  const keep = seed;
  for (let far = 0; far < 2; far++) {
    seed = 7349;
    const LS = far ? 1.6 : 1, SD = far ? 3 : 0, skip = (i) => far && i % 3;
    // sagebrush: a short gnarled trunk splits low into twisting grey stems that fork twice; tufts of small wedge leaves
    // crowd the twig ends into a rounded silver crown. wood carries an ao under .5, which the shading reads as bark
    const sageSway = (p) => 0.18 * min(1, max(p[1], 0) / 0.8) ** 1.5;
    const sageStem = (p, d, len, r, depth) => {
      let q = p, dd = d;
      for (let k = 0; k < 3; k++) {
        dd = norm3([dd[0] + rr(-0.35, 0.35), dd[1] + 0.04, dd[2] + rr(-0.35, 0.35)]);
        const e = jtAdd(q, dd, len / 3);
        tube(q, e, r * (1 - 0.12 * k), r * (0.88 - 0.12 * k), SD || (depth ? 3 : 5), M_SAGE, sageSway(q), sageSway(e), 1, 0.3, 0.3);
        // leaves start along the upper stems, not only at the tips
        if (depth && k) for (let i = 0; i < 6; i++) {
          const l = jtTilt(dd, rr(30, 90) * DEG, rnd() * TAU), len = rr(0.035, 0.055) * LS, wid = rr(0.012, 0.018) * LS;
          if (!skip(i)) blade(e, l, len, wid, 0.2, 1, M_SAGE, sageSway(e), sageSway(e), 1, 1.8);
        }
        q = e;
      }
      if (depth < 2) {
        for (let c = 0, k = 2 + (rnd() < 0.4); c < k; c++) sageStem(q, jtTilt(dd, rr(20, 45) * DEG, rnd() * TAU), len * rr(0.55, 0.75), r * 0.62, depth + 1);
        return;
      }
      // wedge leaves, narrow at the stem and broad at the three-toothed tip
      for (let i = 0; i < 18; i++) {
        const o = jtAdd(q, dd, -rr(0, 0.12)), l = jtTilt(dd, rr(10, 90) * DEG, rnd() * TAU), len = rr(0.04, 0.065) * LS, wid = rr(0.014, 0.02) * LS;
        if (!skip(i)) blade(o, l, len, wid, 0.2, 1, M_SAGE, sageSway(o), sageSway(o), 1, 1.8);
      }
    };
    for (let v = 0; v < 2; v++) {
      beginMesh();
      for (let i = 0, n = 5 + v + (rnd() < 0.5); i < n; i++) sageStem([rr(-0.03, 0.03), -0.03, rr(-0.03, 0.03)], jtTilt([0, 1, 0], rr(25, 60) * DEG, (i + rr(-0.3, 0.3)) * TAU / n), rr(0.24, 0.36), rr(0.018, 0.026), 0);
      endMesh('sage' + v + (far ? 'far' : ''));
    }
    // creosote: slender grey stems rise from the crown in an open vase, kinked at darker nodes; short twigs off their
    // upper half and the stems themselves carry tight clumps of small paired olive leaves
    const creoSway = (p) => 0.3 * min(1, max(p[1], 0) / 1.6) ** 1.5;
    const creoClump = (p, d) => {
      for (let i = 0; i < 9; i++) {
        const o = jtAdd(p, d, rr(-0.06, 0.06)), l = jtTilt(d, rr(40, 90) * DEG, rnd() * TAU), len = rr(0.03, 0.045) * LS, wid = rr(0.016, 0.024) * LS;
        if (!skip(i)) blade(o, l, len, wid, 0.1, 1, M_CREO, creoSway(o), creoSway(o), 1, 0.5);
      }
    };
    beginMesh();
    for (let i = 0; i < 13; i++) {
      let q = [rr(-0.06, 0.06), -0.02, rr(-0.06, 0.06)], d = rdir(0.62, 0.7);
      const L = rr(0.9, 1.8), ns = 5;
      for (let k = 0; k < ns; k++) {
        // a node kinks the stem a little; the stem leans out less as it climbs
        d = norm3([d[0] + rr(-0.15, 0.15), d[1] + 0.05, d[2] + rr(-0.15, 0.15)]);
        const e = jtAdd(q, d, L / ns);
        tube(q, e, 0.013 * (1 - 0.15 * k), 0.013 * (0.85 - 0.15 * k), SD || 4, M_CREO, creoSway(q), creoSway(e), 1, 0.3, 0.3);
        if (k >= 2) {
          creoClump(e, d);
          for (let t = 0; t < 2; t++) {
            const td = jtTilt(d, rr(30, 60) * DEG, rnd() * TAU), te = jtAdd(e, td, rr(0.1, 0.22));
            tube(e, te, 0.004, 0.002, 3, M_CREO, creoSway(e), creoSway(te), 1, 0.3, 0.3);
            creoClump(te, td);
          }
        }
        q = e;
      }
    }
    endMesh('creosote' + (far ? 'far' : ''));
  }
  seed = keep;
  for (let i = 832; i--;) rnd();
  for (let v = 0; v < 2; v++) {
    beginMesh();
    for (let i = 0; i < 46; i++) blade([0, 0.05, 0], rdir(0.05, 1.3), rr(0.4, 0.62), 0.05, 0.12, 2, M_SPIKE, 0, 0.03, 1);
    if (v) { tube([0, 0, 0], [0.05, 1.7, 0.03], 0.02, 0.012, 5, M_GRASS, 0, 0.1, 1, 0.7, 0.9); for (let i = 0; i < 16; i++) blade([0.04, rr(1.1, 1.7), 0.02], rdir(-0.6), 0.1, 0.06, 0.6, 1, M_GRASS, 0.1, 0.12, 1, 0.5); }
    endMesh('yucca' + v);
  }
  // the cholla are grown from their own seed; these draws keep the rest of the world where it was
  for (let i = 496; i--;) rnd();
  buildCholla();
  // bunchgrass: a tight base, inner blades upright, outer ones leaning out and arching over. the mode's fraction picks
  // straw, grey or green, and its own seed keeps the rest of the world where it was
  {
    const keep = seed; seed = 4111;
    for (let v = 0; v < 3; v++) {
      beginMesh();
      for (let i = 0; i < 24; i++) {
        const f = rnd(), az = rnd() * TAU, th = 0.08 + 0.95 * f * f + 0.1 * rnd(), r = 0.05 * sqrt(f), L = rr(0.22, 0.5) * (1 - 0.3 * f);
        const c = rnd(), tone = c > 0.9 ? 0.55 : 0.05 + 0.15 * rnd();
        blade([cos(az) * r, 0, sin(az) * r], norm3([cos(az) * sin(th), cos(th), sin(az) * sin(th)]), L, 0.012, 0.15 + 0.9 * f, 3, M_GRASS, 0, 0.2, 1 + tone, 0.15);
      }
      endMesh('grass' + v);
    }
    seed = keep;
    for (let i = 56; i--;) rnd();
  }
  // a dead juniper snag
  // the snag is one smooth shape: capsules along every limb, blended so the forks have no seams
  const caps = [[0.15, 1.85, 0.06, 0.9, 2.37, 0.31, 0.085, 0.07], [0.9, 2.37, 0.31, 1.5, 2.36, 0.5, 0.07, 0.055], [1.5, 2.36, 0.5, 2.1, 2.55, 0.52, 0.055, 0.03]];
  const grow2 = (p, d, len, r, depth) => {
    let q = p;
    for (let i = 0; i < 4; i++) {
      const n = [q[0] + d[0] * len / 4, q[1] + d[1] * len / 4, q[2] + d[2] * len / 4];
      caps.push([...q, ...n, r * (1 - i * 0.09), r * (1 - (i + 1) * 0.09)]); q = n;
      d = norm3([d[0] + rr(-0.3, 0.3), d[1] + rr(-0.15, 0.22), d[2] + rr(-0.3, 0.3)]);
    }
    if (depth < 2) for (let n = 2; n--;) grow2(q, norm3([d[0] + rr(-0.9, 0.9), d[1] * 0.6 + rr(0, 0.6), d[2] + rr(-0.9, 0.9)]), len * 0.62, r * 0.64, depth + 1);
  };
  grow2([0, -0.3, 0], [0.12, 1, 0.05], 3.4, 0.2, 0);
  PERCH = [1.15, 2.41, 0.4];
  const lo = [0, 1, 2].map((k) => min(...caps.map((c) => min(c[k], c[k + 3]))) - 0.3), hi = [0, 1, 2].map((k) => max(...caps.map((c) => max(c[k], c[k + 3]))) + 0.3);
  beginMesh();
  nets((x, y, z) => {
    let d = 1e9;
    for (const c of caps) d = smin(d, sdCap(x, y, z, c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]), 0.06);
    return d - 0.025 * (vnoise(x * 9 + y * 2, y * 1.2, z * 9) - 0.5);
  }, [...lo, ...hi], [0, 1, 2].map((k) => ceil((hi[k] - lo[k]) / 0.05)), () => [M_WOOD, 0, 0]);
  endMesh('snag');
}

// eye positions (x mirrored), eye size, and eyeshine colour for each animal
const KIND = {
  fox:  { eye: [0.027, 0.318, 0.272], es: 0.07, col: [0.55, 1, 0.75], side: 0.25, tint: 0, speed: 3.4, pause: [2, 7], flee: 3.2, count: 7 },
  hare: { eye: [0.05, 0.315, 0.185], es: 0.075, col: [1, 0.32, 0.12], side: 0.8, tint: 1, speed: 5, pause: [3, 9], flee: 4.2, count: 10 },
  rat:  { eye: [0.016, 0.047, 0.056], es: 0.04, col: [1, 0.45, 0.16], side: 0.6, tint: 2, speed: 1.6, pause: [1, 4], flee: 1.5, count: 26 },
  scorp: { eye: null, speed: 0.12, pause: [3, 12], flee: 0, count: 34 },
};
function buildAnimals() {
  const legs = (top, k) => (x, y, z) => [M_FUR, y < top && abs(x) > 0.012 * k ? (top - y) * 0.5 : 0, 3];
  beginMesh();
  nets((x, y, z) => {
    const ax = abs(x);
    let d = smin(sdEll(x, y - 0.225, z, 0.08, 0.082, 0.2), sdEll(x, y - 0.25, z - 0.12, 0.075, 0.085, 0.09), 0.03);
    d = smin(d, hypot(x, y - 0.3, z - 0.225) - 0.062, 0.03);
    d = smin(d, sdCap(x, y, z, 0, 0.285, 0.265, 0, 0.268, 0.345, 0.032, 0.013), 0.02);
    d = smin(d, sdEll(ax - 0.046, y - 0.385, z - 0.2, 0.03, 0.07, 0.012), 0.012);
    d = smin(d, sdCap(x, y, z, 0, 0.21, -0.19, 0, 0.11, -0.47, 0.035, 0.05), 0.03);
    d = smin(d, sdCap(ax, y, z, 0.05, 0.2, 0.13, 0.05, 0, 0.14, 0.02, 0.014), 0.015);
    return smin(d, sdCap(ax, y, z, 0.05, 0.2, -0.13, 0.055, 0, -0.15, 0.024, 0.014), 0.015);
  }, [-0.15, -0.02, -0.54, 0.15, 0.47, 0.38], [26, 42, 78], (x, y, z) => (z < -0.2 ? [M_FUR, 0, 3] : legs(0.16, 1)(x, y, z)));
  endMesh('fox');
  beginMesh();
  nets((x, y, z) => {
    const ax = abs(x);
    let d = sdEll(x, y - 0.2, z + 0.03, 0.078, 0.1, 0.18);
    d = smin(d, sdEll(x, y - 0.3, z - 0.17, 0.05, 0.055, 0.07), 0.03);
    d = smin(d, sdCap(ax, y * 1, z * 2.2, 0.028, 0.34, 0.15 * 2.2, 0.05, 0.54, 0.11 * 2.2, 0.024, 0.02), 0.01);
    d = smin(d, sdEll(ax - 0.07, y - 0.1, z + 0.12, 0.032, 0.085, 0.1), 0.02);
    d = smin(d, sdCap(ax, y, z, 0.07, 0.05, -0.1, 0.07, 0.012, 0.02, 0.016), 0.01);
    d = smin(d, sdCap(ax, y, z, 0.04, 0.18, 0.1, 0.04, 0, 0.12, 0.018, 0.013), 0.012);
    return smin(d, hypot(x, y - 0.2, z + 0.21) - 0.035, 0.02);
  }, [-0.14, -0.02, -0.28, 0.14, 0.58, 0.28], [26, 52, 50], legs(0.1, 1));
  endMesh('hare');
  beginMesh();
  nets((x, y, z) => {
    const ax = abs(x);
    let d = smin(sdEll(x, y - 0.036, z, 0.03, 0.032, 0.045), hypot(x, y - 0.042, z - 0.045) - 0.022, 0.012);
    d = smin(d, sdEll(ax - 0.017, y - 0.066, z - 0.04, 0.008, 0.012, 0.004), 0.004);
    d = smin(d, sdCap(ax, y, z, 0.022, 0.012, -0.03, 0.024, 0.006, 0.02, 0.007), 0.006);
    d = smin(d, sdCap(x, y, z, 0, 0.025, -0.04, 0, 0.045, -0.19, 0.005, 0.004), 0.006);
    return smin(d, sdEll(x, y - 0.047, z + 0.2, 0.008, 0.008, 0.018), 0.006);
  }, [-0.05, -0.004, -0.23, 0.05, 0.085, 0.08], [26, 24, 80], () => [M_FUR, 0, 0]);
  endMesh('rat');
  buildOwl();
  beginMesh();
  nets((x, y, z) => {
    const ax = abs(x);
    let d = sdEll(x, y - 0.007, z, 0.012, 0.006, 0.021);
    // tail arching over the back, sting at the tip
    const T = [[0, 0.007, -0.02], [0, 0.012, -0.034], [0, 0.026, -0.04], [0, 0.04, -0.032], [0, 0.046, -0.018], [0, 0.04, -0.008]];
    for (let i = 0; i < 5; i++) d = smin(d, sdCap(x, y, z, ...T[i], ...T[i + 1], 0.0042 - i * 0.0004), 0.002);
    d = smin(d, sdCap(ax, y, z, 0.007, 0.007, 0.018, 0.02, 0.008, 0.03, 0.003), 0.002);
    d = smin(d, sdCap(ax, y, z, 0.02, 0.008, 0.03, 0.016, 0.008, 0.046, 0.0045, 0.002), 0.002);
    for (let i = 0; i < 4; i++) { const zz = 0.012 - i * 0.008; d = min(d, sdCap(ax, y, z, 0.008, 0.007, zz, 0.022, 0.012, zz - 0.004 * (i - 1.5), 0.002), sdCap(ax, y, z, 0.022, 0.012, zz - 0.004 * (i - 1.5), 0.03, 0, zz - 0.007 * (i - 1.5), 0.0017)); }
    return d;
  }, [-0.036, -0.002, -0.05, 0.036, 0.054, 0.054], [44, 34, 62], () => [M_CHITIN, 0, 0]);
  endMesh('scorp');
}

// ---- the great horned owl: a feathered body and a separate head that turns on the neck ----
// model space has the feet on the perch at the origin, +y up and the owl facing +z. the head mesh is built
// round its neck pivot. the vertex weight carries the part for the plumage in fsM
const O_BODY = 0, O_HEAD = 1, O_EYE = 2, O_BEAK = 3, O_TALON = 4, O_TUFT = 5, O_FOOT = 6;
const owHash = (x, y) => { const v = sin(x * 127.1 + y * 311.7) * 43758.5453; return v - floor(v); };
// noise that wraps round u, so the seam at the back of each surface closes
const owRound = (u, v, a, b, o = 0) => { const r = a / TAU, p = u * TAU; return vnoise(cos(p) * r + o, sin(p) * r, v * b); };
// an upright egg widest at the folded wings, a chest that bulges forward and a tail running down behind. u goes
// round from the front, v from the belly to the neck
const owBody = (u, v) => {
  const phi = u * TAU, cf = cos(phi), sf = sin(phi);
  const y = mix(0.018, 0.38, (1 - cos(PI * v)) / 2);
  const s = pow(max(sin(PI * v), 0), v > 0.5 ? 0.3 : 0.7);
  const w = 0.118 * s * (0.8 + 0.24 * sstep(0.15, 0.62, v) - 0.04 * sstep(0.75, 1, v));
  let d = 0.1 * s * (0.86 + 0.1 * sstep(0.2, 0.55, v));
  const front = max(cf, 0), back = max(-cf, 0);
  d *= 1 + 0.16 * front * sstep(0.25, 0.55, v) * (1 - sstep(0.7, 0.95, v)) - 0.12 * back;
  let px = sf * w, py = y, pz = cf * d - 0.012;
  const tail = back * back * (1 - sstep(0.08, 0.5, v));
  py -= 0.17 * tail; pz -= 0.06 * tail; px *= 1 - 0.45 * tail;
  const fluff = front * front * sstep(0, 0.08, v) * (1 - sstep(0.08, 0.3, v));
  return [px, py - 0.008 * fluff, pz + 0.03 * fluff];
};
// the folded wings stand off the body with a soft lip where the flank feathers tuck over
const owWing = (u, v) => {
  const phi = u * TAU, a = abs(atan2(sin(phi), cos(phi)));
  const edge = 0.95 + 0.12 * (vnoise(v * 9, 3.1, 0) - 0.5) - 0.25 * sstep(0.55, 0.9, v);
  const across = sstep(edge, edge + 0.07, a) * (1 - 0.35 * sstep(edge + 0.4, PI, a));
  return 0.011 * across * sstep(0.1, 0.24, v) * (1 - sstep(0.8, 0.94, v));
};
// loose contour feathers break the outline, longer on the belly and flanks
const owFringe = (u, v) => (0.0035 + 0.003 * max(cos(u * TAU), 0)) * (owRound(u, v, 70, 34) - 0.5) + 0.002 * (owRound(u, v, 150, 70, 5) - 0.5);
// a broad round head with a flat facial disk dished between a raised ruff, cupped round each eye
const owHead = (u, v) => {
  const phi = u * TAU, cf = cos(phi), sf = sin(phi), th = PI * v, s = pow(sin(th), v < 0.5 ? 0.65 : 1);
  let px = sf * s * 0.099, py = OWL.pivot[1] + 0.072 - cos(th) * (v < 0.5 ? 0.088 : 0.08), pz = cf * s * 0.082 + 0.002;
  const flat = 0.04, z0 = pz;
  if (pz > flat) pz = flat + (pz - flat) * 0.32;
  const qy = (py - (OWL.eye[1] - 0.012)) / 0.06, q = hypot(px / 0.075, qy);
  pz += sstep(0.012, 0.034, z0) * (0.006 * exp(-(((q - 1) / 0.13) ** 2)) * (1 - 0.8 * sstep(0.2, 0.8, qy)) - 0.004 * (1 - sstep(0.45, 0.95, q)));
  for (const m of [-1, 1]) { const r = hypot(px - m * OWL.eye[0], py - OWL.eye[1]); pz -= 0.006 * exp(-r * r / 0.0005) * sstep(0, 0.03, z0); }
  px *= 1 + 0.06 * sstep(0.45, 0.68, v) * (1 - sstep(0.72, 0.95, v));
  py -= 0.01 * sstep(0.7, 1, v) * exp(-((px / 0.045) ** 2)) * (0.6 + 0.4 * max(cf, 0));
  return [px, py, pz];
};
// feathers lie in soft overlapping rows, so the outline breaks up but no crease runs round the bird
const owShingle = (u, v, around, rows, amp) => {
  const w = v * rows + 0.9 * owRound(u, v, 7, 2.3), fb = w - floor(w), fa = u * around + 0.5 * (floor(w) % 2), f2 = fa - floor(fa);
  return amp * 4 * fb * (1 - fb) * (1 - 0.6 * (2 * f2 - 1) * (2 * f2 - 1));
};
const owSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// a closed surface over u around and v from pole to pole, normals by finite differences turned away from centre c
function owSurface(P, nu, nv, part, c, shift) {
  const e = 1e-3, base = MV.length / VS;
  const nrm = (u, v) => {
    const vv = min(max(v, 2 * e), 1 - 2 * e);
    const n = norm3(cross(owSub(P(u + e, vv), P(u - e, vv)), owSub(P(u, vv + e), P(u, vv - e))));
    const o = owSub(P(u, vv), typeof c === 'function' ? c(u, vv) : c);
    return o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < 0 ? [-n[0], -n[1], -n[2]] : n;
  };
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = P(u, v), n = nrm(u, v);
    vert(p[0] - shift[0], p[1] - shift[1], p[2] - shift[2], n[0], n[1], n[2], M_FEATHER, part, 1, 0);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = base + j * (nu + 1) + i, b = a + nu + 1;
    if (j > 0) MI.push(a, a + 1, b);
    if (j < nv - 1) MI.push(a + 1, b + 1, b);
  }
}
// the surface P moved by h(u, v) along its normal
const owDisplaced = (P, h, c) => {
  const e = 1e-3;
  return (u, v) => {
    const vv = min(max(v, 2 * e), 1 - 2 * e);
    const n = norm3(cross(owSub(P(u + e, vv), P(u - e, vv)), owSub(P(u, vv + e), P(u, vv - e)))), p = P(u, v), o = owSub(P(u, vv), c);
    const k = h(u, v) * (o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < 0 ? -1 : 1);
    return [p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k];
  };
};
// a tapered tube along a curve with half-widths a(t) and b(t), pinched shut at both ends
function owTube(c, a, b, nu, nv, part, shift, side = [1, 0, 0]) {
  owSurface((u, v) => {
    const t = min(max(v, 0), 1), p = c(t), d = norm3(owSub(c(min(t + 0.01, 1)), c(max(t - 0.01, 0))));
    const s1 = norm3(cross(d, side)), s2 = norm3(cross(s1, d)), ang = -u * TAU, cap = t <= 0 || t >= 1 ? 0 : 1;
    const ka = sin(ang) * a(t) * cap, kb = cos(ang) * b(t) * cap;
    return [p[0] + s2[0] * ka + s1[0] * kb, p[1] + s2[1] * ka + s1[1] * kb, p[2] + s2[2] * ka + s1[2] * kb];
  }, nu, nv, part, (u, v) => c(min(max(v, 0), 1)), shift);
}
const owBez = (p0, p1, p2) => (t) => [0, 1, 2].map((k) => (1 - t) * (1 - t) * p0[k] + 2 * (1 - t) * t * p1[k] + t * t * p2[k]);

function buildOwl() {
  const o0 = [0, 0, 0], c0 = [0, 0.19, -0.01];
  // body, feathered feet and talons over the front of the perch
  beginMesh();
  const lump = (u, v) => 0.006 * (owRound(u, v, 18, 9) - 0.5) + 0.004 * (owRound(u, v, 41, 23, 7) - 0.5) + 0.002 * (owRound(u, v, 90, 50, 3) - 0.5);
  owSurface(owDisplaced(owBody, (u, v) => lump(u, v) + owWing(u, v) + owFringe(u, v) + owShingle(u, v, 34, 26, 0.0015), c0), 112, 84, O_BODY, c0, o0);
  for (const s of [-1, 1]) {
    const fx = s * 0.032;
    owTube(owBez([fx, 0.032, 0.03], [fx, 0.018, 0.044], [fx, 0.009, 0.056]), (t) => 0.011 * (1 - 0.3 * t), (t) => 0.009 * (1 - 0.3 * t), 12, 6, O_FOOT, o0);
    for (let k = -1; k <= 1; k++) {
      const tx = fx + k * 0.009 + s * 0.003 * k * k, a0 = [fx + k * 0.003, 0.012, 0.05], toe = [tx + k * 0.003, 0.008, 0.068 - 0.004 * k * k];
      owTube(owBez(a0, [tx, 0.011, 0.06], toe), (t) => 0.0058 * (1 - 0.25 * t) * (1 + 0.25 * (owHash(k + 3 * s, floor(t * 6)) - 0.5)), (t) => 0.0048 * (1 - 0.25 * t), 10, 6, O_FOOT, o0);
      owTube(owBez([toe[0], toe[1] + 0.001, toe[2] - 0.002], [toe[0] + k * 0.002, toe[1] + 0.001, toe[2] + 0.011], [toe[0] + k * 0.003, toe[1] - 0.016, toe[2] + 0.014]), (t) => 0.0034 * (1 - 0.8 * t) + 0.0005, (t) => 0.003 * (1 - 0.8 * t) + 0.0005, 8, 8, O_TALON, o0);
    }
  }
  endMesh('owl');
  // head, ear tufts, eyes and beak around the neck pivot
  beginMesh();
  const sh = OWL.pivot, hc = [0, sh[1] + 0.07, 0];
  owSurface(owDisplaced(owHead, (u, v) => 0.0025 * (owRound(u, v, 20, 10) - 0.5) + owShingle(u, v, 30, 16, 0.0018) * sstep(0.15, 0.4, v), hc), 72, 48, O_HEAD, hc, sh);
  // ear tufts: a loose fan of narrow feathers of uneven length, leaning out and back
  for (const s of [-1, 1]) for (let f = 0; f < 6; f++) {
    const q = f / 5, j = owHash(f * 7 + 1, s + 2), len = (0.6 + 0.4 * q) * (0.85 + 0.3 * j), lean = 0.12 + 0.35 * q + 0.1 * (j - 0.5);
    const bx = s * (0.04 + 0.016 * q), by = sh[1] + 0.124 + 0.004 * q, bz = 0.026 - 0.012 * q;
    const dx = s * sin(lean) * 0.085 * len, dy = cos(lean) * 0.085 * len;
    owTube(owBez([bx, by, bz], [bx + dx * 0.4, by + dy * 0.55, bz - 0.004], [bx + dx, by + dy, bz - 0.016 * len]), (t) => 0.0018 * (1 - t) + 0.0004,
      (t) => 0.0075 * pow(max(1 - t, 0), 0.8) * (0.7 + 0.6 * sstep(0, 0.25, t)) + 0.0006, 6, 8, O_TUFT, sh, [0, 0, 1]);
  }
  // eyes: big round globes set into the facial disk
  for (const s of [-1, 1]) {
    const ex = s * OWL.eye[0], ey = OWL.eye[1], ez = OWL.eye[2], r = OWL.eye[3];
    owSurface((u, v) => { const phi = u * TAU, th = PI * v; return [ex + sin(th) * cos(phi) * r, ey + sin(th) * sin(phi) * r, ez - cos(th) * r]; }, 24, 14, O_EYE, [ex, ey, ez], sh);
  }
  // the hooked beak, mostly buried in the facial bristles
  const by = OWL.eye[1] - 0.018;
  owTube(owBez([0, by + 0.004, 0.042], [0, by - 0.002, 0.058], [0, by - 0.02, 0.06]), (t) => 0.0075 * (1 - 0.85 * t) + 0.0005, (t) => 0.007 * (1 - 0.85 * t) + 0.0005, 12, 10, O_BEAK, sh);
  endMesh('owlhead');
}

// things that are not on any species list
function buildStrangers() {
  beginMesh();   // a small grey visitor
  nets((x, y, z) => {
    const ax = abs(x);
    let d = smin(sdEll(x, y - 1.08, z, 0.15, 0.165, 0.16), sdEll(x, y - 0.97, z - 0.02, 0.085, 0.1, 0.085), 0.05);
    d = smin(d, sdCap(x, y, z, 0, 0.86, 0, 0, 0.98, 0, 0.034), 0.02);
    d = smin(d, sdEll(x, y - 0.7, z, 0.105, 0.2, 0.07), 0.03);
    d = smin(d, sdCap(ax, y, z, 0.115, 0.85, 0, 0.175, 0.6, 0.02, 0.026, 0.021), 0.02);
    d = smin(d, sdCap(ax, y, z, 0.175, 0.6, 0.02, 0.15, 0.37, 0.07, 0.021, 0.018), 0.012);
    d = smin(d, sdEll(ax - 0.15, y - 0.33, z - 0.075, 0.022, 0.045, 0.018), 0.012);
    d = smin(d, sdCap(ax, y, z, 0.055, 0.56, 0, 0.062, 0.28, 0.012, 0.036, 0.028), 0.02);
    d = smin(d, sdCap(ax, y, z, 0.062, 0.28, 0.012, 0.06, 0.025, 0, 0.027, 0.024), 0.012);
    return smin(d, sdEll(ax - 0.06, y - 0.015, z - 0.035, 0.03, 0.02, 0.06), 0.012);
  }, [-0.27, -0.02, -0.22, 0.27, 1.28, 0.22], [40, 94, 32], () => [M_ALIEN, 0, 0]);
  endMesh('alien');
  beginMesh();   // a very tall, very thin figure
  nets((x, y, z) => {
    const ax = abs(x);
    let d = smin(sdEll(x, y - 2.86, z, 0.1, 0.135, 0.1), sdEll(x, y - 2.27, z, 0.125, 0.43, 0.085), 0.06);
    d = smin(d, sdCap(ax, y, z, 0.14, 2.56, 0, 0.21, 1.75, 0, 0.036, 0.03), 0.03);
    d = smin(d, sdCap(ax, y, z, 0.21, 1.75, 0, 0.18, 0.92, 0.06, 0.03, 0.026), 0.02);
    d = smin(d, sdCap(ax, y, z, 0.065, 1.88, 0, 0.08, 0.95, 0, 0.048, 0.04), 0.03);
    return smin(d, sdCap(ax, y, z, 0.08, 0.95, 0, 0.085, 0, 0, 0.04, 0.036), 0.02);
  }, [-0.3, -0.03, -0.2, 0.3, 3.04, 0.2], [30, 154, 20], () => [M_SHADE, 0, 0]);
  endMesh('shade');
  beginMesh();   // and something that was never in the flight plan
  nets((x, y, z) => smin(sdEll(x, y, z, 4, 0.5, 4), sdEll(x, y - 0.45, z, 1.6, 1.05, 1.6), 0.3), [-4.3, -0.8, -4.3, 4.3, 1.8, 4.3], [58, 18, 58], () => [M_UFO, 0, 0]);
  endMesh('ufo');
}

// ---- instances ----
// 12 floats each: position, scale, orientation quaternion, seed, animation phase, tint, fade distance
const IS = 12, INST = {};
const quat = (yaw, px = 0, rz = 0) => {
  const cy = cos(yaw / 2), sy = sin(yaw / 2), cx = cos(px / 2), sx = sin(px / 2), cz = cos(rz / 2), sz = sin(rz / 2);
  // q = qy * qx * qz
  const ax = cy * sx, ay = sy * cx, az = -sy * sx, aw = cy * cx;
  return [ax * cz + ay * sz, ay * cz - ax * sz, az * cz + aw * sz, aw * cz - az * sz];
};
const put = (name, x, y, z, s, q, fade = 1e9, tint = 0) => { (INST[name] ||= []).push(x, y, z, s, q[0], q[1], q[2], q[3], rnd(), 0, tint, fade); };

// HT: ground height, MT: wash / rock / vegetation / slot masks, both 2048 x 2048 over the central square kilometre
let HT, MT;
const WN = 2048, W0 = -512, WT = 0.5;
const groundH = (x, z) => {
  const fx = clamp((x - W0) / WT, 0, WN - 1.001), fz = clamp((z - W0) / WT, 0, WN - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = i + j * WN;
  return mix(mix(HT[k], HT[k + 1], u), mix(HT[k + WN], HT[k + WN + 1], u), v);
};
const maskAt = (x, z, ch) => MT[(clamp(round((x - W0) / WT), 0, WN - 1) + clamp(round((z - W0) / WT), 0, WN - 1) * WN) * 4 + ch] / 255;
const slope = (x, z) => hypot(groundH(x + 1, z) - groundH(x - 1, z), groundH(x, z + 1) - groundH(x, z - 1)) / 2;

const SPOTS = { cricket: [], rattle: [], animal: {}, glint: [] };
const PLACE = { arch: [4, -47], balanced: [-52, -30], truck: [44, 62], mill: [-92, 76], tank: [-86.8, 72.6], snag: [33, 9], panel: [116, -21], window: [-218, 62] };
function placeWorld() {
  const G = (p) => groundH(p[0], p[1]);
  put('arch', ...[PLACE.arch[0], G(PLACE.arch) - 1.5, PLACE.arch[1]], 1, quat(0.12));
  put('balanced', PLACE.balanced[0], G(PLACE.balanced) - 0.8, PLACE.balanced[1], 1, quat(1.1));
  put('window', PLACE.window[0], G(PLACE.window) - 1.5, PLACE.window[1], 1.3, quat(0.9));
  // the petroglyph slab leans against the foot of the east mesa
  for (let x = 80; x < 170; x += 0.5) if (maskAt(x, 12, 1) > 0.08 || slope(x, 12) > 0.35) { PLACE.panel = [x - 3, 12]; break; }
  put('panel', PLACE.panel[0], G(PLACE.panel) + 0.9, PLACE.panel[1], 1, quat(-PI / 2 + 0.2, -0.1));
  // the truck settles into the nearest wash
  { let best = 0; for (let i = 0; i < 400; i++) { const x = 44 + rr(-30, 30), z = 62 + rr(-30, 30), w = maskAt(x, z, 0) - hypot(x - 44, z - 62) * 0.01; if (w > best) { best = w; PLACE.truck = [x, z]; } }
    put('truck', PLACE.truck[0], G(PLACE.truck) - 0.66, PLACE.truck[1], 1, quat(2.2, 0.07, -0.1)); }
  put('mill', PLACE.mill[0], G(PLACE.mill) - 0.1, PLACE.mill[1], 1, quat(0));
  put('wheel', PLACE.mill[0], G(PLACE.mill) + 9.32, PLACE.mill[1] + 0.52, 1, quat(0));
  put('tank', PLACE.tank[0], G(PLACE.tank) - 0.12, PLACE.tank[1], 1, quat(0));
  put('snag', PLACE.snag[0], G(PLACE.snag), PLACE.snag[1], 1, quat(0));
  put('owl', PLACE.snag[0] + PERCH[0], G(PLACE.snag) + PERCH[1] - 0.05, PLACE.snag[1] + PERCH[2], OWL.scale, quat(0));
  put('owlhead', PLACE.snag[0] + PERCH[0], G(PLACE.snag) + PERCH[1] - 0.05 + OWL.pivot[1] * OWL.scale, PLACE.snag[1] + PERCH[2] + OWL.pivot[2] * OWL.scale, OWL.scale, quat(0));

  // hoodoo gardens
  for (const [cx, cz, r, n] of [[-130, 150, 62, 46], [70, -160, 36, 15], [-240, -40, 42, 17], [200, 110, 46, 20], [-20, 210, 42, 15]]) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, d = r * sqrt(rnd()), x = cx + cos(a) * d, z = cz + sin(a) * d, s = rr(0.45, 1.7) * (1.25 - d / r * 0.6);
      if (maskAt(x, z, 1) > 0.5) continue;
      put('hoodoo' + (i & 7), x, groundH(x, z) - 0.6 * s, z, s, quat(rnd() * TAU, rr(-0.04, 0.04), rr(-0.04, 0.04)));
    }
  }
  // talus boulders under the cliffs, chockstones in the slot, pebbles in the washes
  for (let i = 0; i < 60000 && (INST.boulder0?.length || 0) < 520 * IS; i++) {
    const x = rr(-500, 500), z = rr(-500, 500), rk = maskAt(x, z, 1);
    if (rk < 0.08 || rk > 0.75 || slope(x, z) > 0.9) continue;
    const s = 0.4 + 2.6 * rnd() ** 3;
    put('boulder' + (i % 3), x, groundH(x, z) + s * 0.15, z, s, quat(rnd() * TAU, rr(-0.5, 0.5), rr(-0.5, 0.5)));
  }
  for (let i = 0; i < 14; i++) { const p = slotAt(rr(0.08, 0.92)), s = rr(0.35, 0.9); put('boulder' + (i % 3), p[0] + rr(-0.6, 0.6), groundH(p[0], p[1]) + s * 0.3, p[1] + rr(-0.6, 0.6), s, quat(rnd() * TAU, rr(-1, 1), rr(-1, 1))); }
  for (let i = 0; i < 9; i++) { const a = rnd() * TAU, d = rr(9, 24), x = PLACE.balanced[0] + cos(a) * d, z = PLACE.balanced[1] + sin(a) * d, s = rr(0.6, 2.2); put('boulder' + (i % 3), x, groundH(x, z) + s * 0.1, z, s, quat(rnd() * TAU, rr(-0.5, 0.5), rr(-0.5, 0.5))); }
  for (let i = 0, n = 0; i < 400000 && n < 9000; i++) {
    const x = rr(-500, 500), z = rr(-500, 500), w = maskAt(x, z, 0), rk = maskAt(x, z, 1);
    if (rnd() > w * 0.9 + (rk > 0.05 && rk < 0.6 ? 0.5 : 0.015)) continue;
    const s = 0.05 + 0.22 * rnd() ** 2; n++;
    put('pebble', x, groundH(x, z) + s * 0.2, z, s, quat(rnd() * TAU, rr(-0.6, 0.6), rr(-0.6, 0.6)), 110);
  }
  for (let n = 0; n < 24000;) { const x = rr(-500, 500), z = rr(-500, 500); if (maskAt(x, z, 1) > 0.3) continue; const s = 0.025 + 0.09 * rnd() ** 2; n++; put('pebble', x, groundH(x, z) + s * 0.25, z, s, quat(rnd() * TAU, rr(-0.6, 0.6), rr(-0.6, 0.6)), 55); }
  buildSlot();
  // plants: thicker where the vegetation mask says so, joshua trees in groves
  const putFor = (n) => (n === 'cholla' ? putCholla : n === 'joshua' ? putJoshua : put);
  const grow = (name, count, fade, dens, smin_, smax, sink = 0) => {
    for (let i = 0, n = 0; i < count * 60 && n < count; i++) {
      const x = rr(-500, 500), z = rr(-500, 500);
      if (maskAt(x, z, 1) > 0.15 || maskAt(x, z, 0) > 0.3 || rnd() > dens(x, z, maskAt(x, z, 2)) || slope(x, z) > 0.5 || hypot(x + 21.5, z + 28) < 8) continue;
      n++; const nm = typeof name === 'string' ? name : name[n % name.length];
      putFor(nm)(nm, x, groundH(x, z) - sink, z, rr(smin_, smax), quat(rnd() * TAU, rr(-0.08, 0.08), rr(-0.08, 0.08)), fade);
    }
  };
  const grove = (x, z) => sstep(0.5, 0.62, fbm3(x / 130 + 7, 3, z / 130, 3));
  grow(['sage0', 'sage1'], 9500, 170, (x, z, v) => 0.08 + v * 0.9, 0.7, 1.7);
  grow(['grass0', 'grass1', 'grass2'], 15000, 85, (x, z, v) => 0.15 + v * 0.6, 0.6, 1.5);
  grow('creosote', 2600, 260, (x, z, v) => 0.1 + (1 - v) * 0.3, 0.6, 1.25);
  grow(['yucca0', 'yucca1', 'yucca0'], 1500, 220, (x, z, v) => 0.05 + grove(x, z) * 0.5, 0.7, 1.4);
  grow('cholla', 900, 230, (x, z, v) => 0.05 + sstep(0.45, 0.6, fbm3(x / 90, 9, z / 90 + 4, 3)) * 0.7, 0.8, 1.7);
  grow('joshua', 300, 900, (x, z, v) => (hypot(x - 2, z + 30) < 34 || (abs(x - 2) < 30 && z < 0 && z > -200) ? 0 : 0.02 + grove(x, z)), 0.75, 1.5, 0.1);
  // a few plants by hand near the start, so the first sweep of the flashlight finds something
  for (const [n, x, z, s] of [['joshua', -13, -9, 1.2], ['joshua', 17, 14, 1], ['yucca1', 7, -9, 1.1], ['cholla', -8, 6, 1.3], ['sage0', 4, -6, 1.3], ['sage1', -5, -11, 1.2], ['creosote', 12, -15, 1], ['yucca0', -10, 3, 1]]) putFor(n)(n, x, groundH(x, z), z, s, quat(rnd() * TAU), 900);
  dropCholla();

  // sounds and small lives
  for (let i = 0; i < 4000 && SPOTS.cricket.length < 48; i++) { const x = rr(-330, 330), z = rr(-330, 330); if (maskAt(x, z, 2) > 0.5 && rnd() < 0.3) SPOTS.cricket.push([x, groundH(x, z) + 0.1, z]); }
  for (let i = 0; i < 4000 && SPOTS.rattle.length < 9; i++) { const x = rr(-260, 260), z = rr(-260, 260), rk = maskAt(x, z, 1); if (rk > 0.15 && rk < 0.5) SPOTS.rattle.push([x, groundH(x, z) + 0.1, z]); }
  for (const k in KIND) {
    const A = SPOTS.animal[k] = [];
    for (let i = 0; i < 20000 && A.length < KIND[k].count; i++) {
      const near = A.length < KIND[k].count * 0.45, R = near ? 55 : 300, x = rr(-R, R), z = rr(-R, R) - (near ? 8 : 0);
      if (maskAt(x, z, 1) > 0.1 || slope(x, z) > 0.4 || hypot(x, z) < 7) continue;
      A.push([x, z]);
    }
  }
  for (let i = 0; i < 9000; i++) { const x = rr(-420, 420), z = rr(-420, 420); if (maskAt(x, z, 1) < 0.3) SPOTS.glint.push(x, groundH(x, z) + 0.012, z); }
}

// The slot canyon's walls: two curved sheets that follow the centre line, narrow at the floor, scalloped, and
// opening toward the rim. Cut into pieces so each can be culled on its own.
const SLOT_NC = 880, SLOT_NR = 60;
// smoothed wall height per column, left side then right, shared with the collision test in main.js
const SLOT_RIM = new Float32Array((SLOT_NC + 1) * 2);
function buildSlot() {
  const nrm = (s) => { const a = slotAt(s - 0.0005), b = slotAt(s + 0.0005), dx = b[0] - a[0], dz = b[1] - a[1], l = hypot(dx, dz); return [-dz / l, dx / l]; };
  // wall height per column: the highest ground found beyond the wall, smoothed along the canyon so the rim never drops
  // into a neighbouring bend
  const raw = [[], []];
  for (let i = -8; i <= SLOT_NC + 8; i++) for (const side of [-1, 1]) {
    const s = i / SLOT_NC, p = slotAt(s), n = nrm(s), fl = groundH(p[0], p[1]); let top = fl + 0.3;
    for (let k = 0; k < 4; k++) { const r = slotW0(s) + 18.5 + k * 5; top = max(top, groundH(p[0] + n[0] * side * r, p[1] + n[1] * side * r)); }
    raw[side > 0 ? 1 : 0][i + 8] = top - fl;
  }
  const rim = (i, side) => { const a = raw[side > 0 ? 1 : 0]; let t = 0; for (let k = -6; k <= 6; k++) t += a[clamp(i + 8 + k, 0, a.length - 1)]; return t / 13; };
  for (let i = 0; i <= SLOT_NC; i++) { SLOT_RIM[i] = rim(i, -1); SLOT_RIM[SLOT_NC + 1 + i] = rim(i, 1); }
  // world position of wall point (column i, row j) on one side
  const P = (i, j, side) => {
    const s = i / SLOT_NC, p = slotAt(s), n = nrm(s), fl = groundH(p[0], p[1]), Hh = rim(i, side), body = SLOT_NR - 4;
    let h, w;
    if (j <= body) { h = -0.8 + (Hh + 0.8) * (j / body) ** 1.5; w = slotHW(s, h, side, Hh); }
    else { const k = (j - body) / 4; h = Hh + 0.25 * sin(k * PI) - (j === SLOT_NR ? 1.5 : 0); w = mix(slotHW(s, Hh, side, Hh), slotW0(s) + 19.5, k); }
    return [p[0] + n[0] * side * w, fl + h, p[1] + n[1] * side * w, clamp(h / Hh, 0, 1)];
  };
  const SEG = 40;
  for (let m = 0; m * SEG < SLOT_NC; m++) {
    const cm = slotAt((m + 0.5) * SEG / SLOT_NC), y0 = groundH(cm[0], cm[1]);
    beginMesh();
    for (const side of [-1, 1]) {
      const base = MV.length / VS;
      for (let i = 0; i <= SEG; i++) for (let j = 0; j <= SLOT_NR; j++) {
        const I = m * SEG + i, p = P(I, j, side), a = P(I - 1, j, side), b = P(I + 1, j, side), c = P(I, max(j - 1, 0), side), d = P(I, min(j + 1, SLOT_NR), side);
        const n = norm3(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - c[0], d[1] - c[1], d[2] - c[2]])), f = side > 0 ? -1 : 1;
        vert(p[0] - cm[0], p[1] - y0, p[2] - cm[1], n[0] * f, n[1] * f, n[2] * f, M_ROCK, 0, 0.3 + 0.7 * p[3] ** 1.5, 0);
        if (i < SEG && j < SLOT_NR) { const q = base + i * (SLOT_NR + 1) + j; MI.push(q, q + 1, q + SLOT_NR + 1, q + 1, q + SLOT_NR + 2, q + SLOT_NR + 1); }
      }
    }
    endMesh('slot' + m); put('slot' + m, cm[0], y0, cm[1], 1, quat(0));
  }
}
