// ============================================================================
// renderer, camera, input and the small simulation of animals
// ============================================================================
const cv = $('c'), loadEl = $('load'), hudEl = $('hud'), tipEl = $('tip');
const say = async (s) => { loadEl.textContent = s; await new Promise((r) => setTimeout(r, 16)); };
if (!navigator.gpu) throw Error('This scene needs WebGPU. Use a current Chrome, Edge or Safari on a desktop computer.');
// ask for an adapter that can also drive a VR headset, and fall back to any adapter
const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', xrCompatible: true }) || await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
if (!adapter) throw Error('This scene needs WebGPU, and no graphics adapter is available to this browser.');
const hasTS = adapter.features.has('timestamp-query');
const gpu = await adapter.requestDevice({ requiredFeatures: hasTS ? ['timestamp-query'] : [] });
gpu.lost.then((i) => { document.body.className = 'menu err'; loadEl.textContent = 'The graphics device was lost (' + i.message + '). Reload the page.'; });
const ctx = cv.getContext('webgpu'), FMT = navigator.gpu.getPreferredCanvasFormat(), HDR = 'rgba16float', DEPTH = 'depth32float';
const AA = 4, CUBE = 2048, SHN = 2048, PW = 2400, PH = 1600;
const TU = GPUTextureUsage, BU = GPUBufferUsage, SS = GPUShaderStage;

const tex = (w, h, format, usage, mips = 1, layers = 1, samples = 1) => gpu.createTexture({ size: [w, h, layers], format, usage, mipLevelCount: mips, sampleCount: samples });
const mipN = (w, h) => 1 + floor(log2(max(w, h)));
const buf = (data, usage) => { const b = gpu.createBuffer({ size: (data.byteLength + 3) & ~3, usage: usage | BU.COPY_DST }); gpu.queue.writeBuffer(b, 0, data); return b; };
const ubuf = (n) => gpu.createBuffer({ size: n * 4, usage: BU.UNIFORM | BU.COPY_DST });
const shader = (code) => gpu.createShaderModule({ code });
const linS = gpu.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
const repS = gpu.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', maxAnisotropy: 8 });
const cmpS = gpu.createSampler({ compare: 'greater-equal', magFilter: 'linear', minFilter: 'linear' });
// full-screen pass into `view` with pipeline p and bind group bg
const fullPass = (enc, view, p, bg, more) => {
  const ps = enc.beginRenderPass({ colorAttachments: more ? [{ view, loadOp: 'clear', storeOp: 'store' }, ...more.map((v) => ({ view: v, loadOp: 'clear', storeOp: 'store' }))] : [{ view, loadOp: 'clear', storeOp: 'store' }] });
  ps.setPipeline(p); ps.setBindGroup(0, bg); ps.draw(3); ps.end();
};
const fullPipe = (code, formats, blend) => gpu.createRenderPipeline({ layout: 'auto', vertex: { module: shader(code), entryPoint: 'vsFull' }, fragment: { module: shader(code), entryPoint: 'fs', targets: formats.map((format) => ({ format, blend })) } });
// fill the mip chain of a 2D texture (or one layer of a cube)
const mipPipes = {};
const genMips = (t, format, w, h, layer = 0) => {
  const p = mipPipes[format] ||= fullPipe(SH_MIP, [format]), enc = gpu.createCommandEncoder();
  for (let l = 1, n = mipN(w, h); l < n; l++) {
    const v = (m) => t.createView({ dimension: '2d', baseMipLevel: m, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 });
    fullPass(enc, v(l), p, gpu.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: v(l - 1) }, { binding: 1, resource: linS }] }));
  }
  gpu.queue.submit([enc.finish()]);
};
const readTex = async (t, w, h, bpp) => {
  const b = gpu.createBuffer({ size: w * h * bpp, usage: BU.COPY_DST | BU.MAP_READ }), enc = gpu.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: w * bpp }, [w, h]); gpu.queue.submit([enc.finish()]);
  await b.mapAsync(GPUMapMode.READ); const out = b.getMappedRange().slice(0); b.destroy(); return out;
};

// ---- terrain: sculpted on the GPU, read back once for collision and placement ----
await say('Sculpting the desert…');
const bakeTerrain = (n, org, texel) => {
  const RT = TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING | TU.COPY_SRC;
  const h = tex(n, n, 'r32float', RT), m = tex(n, n, 'rgba8unorm', RT, mipN(n, n)), nm = tex(n, n, 'rgba8unorm', RT, mipN(n, n));
  const u = buf(new Float32Array([org, org, texel, n]), BU.UNIFORM), enc = gpu.createCommandEncoder();
  const hp = fullPipe(SH_HEIGHT, ['r32float', 'rgba8unorm']), np = fullPipe(SH_NORMAL, ['rgba8unorm']);
  fullPass(enc, h.createView(), hp, gpu.createBindGroup({ layout: hp.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } }] }), [m.createView({ baseMipLevel: 0, mipLevelCount: 1 })]);
  fullPass(enc, nm.createView({ baseMipLevel: 0, mipLevelCount: 1 }), np, gpu.createBindGroup({ layout: np.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } }, { binding: 1, resource: h.createView() }] }));
  gpu.queue.submit([enc.finish()]);
  genMips(m, 'rgba8unorm', n, n); genMips(nm, 'rgba8unorm', n, n);
  return { h, m, nm, u: buf(new Float32Array([org, org, texel, n, texel > 1 ? 1 : 0, 0, 0, 0]), BU.UNIFORM) };
};
const TIN = bakeTerrain(WN, W0, WT), TFAR = bakeTerrain(1024, -8192, 16);
HT = new Float32Array(await readTex(TIN.h, WN, WN, 4)); MT = new Uint8Array(await readTex(TIN.m, WN, WN, 4));

// ---- sky cube ----
await say('Lighting the Milky Way…');
const skyTex = tex(CUBE, CUBE, HDR, TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING | TU.COPY_SRC, mipN(CUBE, CUBE), 6);
{ const p = fullPipe(SH_GALAXY, [HDR]);
  for (let f = 0; f < 6; f++) {
    const enc = gpu.createCommandEncoder();
    fullPass(enc, skyTex.createView({ dimension: '2d', baseArrayLayer: f, arrayLayerCount: 1, baseMipLevel: 0, mipLevelCount: 1 }), p,
      gpu.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buf(new Float32Array([f, CUBE, 0, 0]), BU.UNIFORM) } }] }));
    gpu.queue.submit([enc.finish()]); genMips(skyTex, HDR, CUBE, CUBE, f);
  } }

// ---- sky light: 9 spherical harmonics of the cube's 32-texel mip, for the ambient light on the ground ----
const AMB = 3.8;
const SKYSH = await (async () => {
  const n = 32, b = gpu.createBuffer({ size: 256 * n * 6, usage: BU.COPY_DST | BU.MAP_READ }), enc = gpu.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: skyTex, mipLevel: 6 }, { buffer: b, bytesPerRow: 256, rowsPerImage: n }, [n, n, 6]); gpu.queue.submit([enc.finish()]);
  await b.mapAsync(GPUMapMode.READ); const h = new Uint16Array(b.getMappedRange());
  const f16 = (v) => { const e = (v >> 10) & 31, m = v & 1023, s = v >> 15 ? -1 : 1; return s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };
  // squared basis constants, times the cosine lobe (pi, 2pi/3, pi/4) over pi
  const K = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274].map((k, i) => k * k * (i ? i < 4 ? 2 / 3 : 0.25 : 1)), c = new Float64Array(27);
  for (let f = 0; f < 6; f++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1;
    let d = f === 0 ? [1, -v, -u] : f === 1 ? [-1, -v, u] : f === 2 ? [u, 1, v] : f === 3 ? [u, -1, -v] : f === 4 ? [u, -v, 1] : [-u, -v, -1];
    const l = hypot(...d), w = 4 / (n * n * l * l * l); d = d.map((a) => a / l);
    const [X, Y, Z] = d, Yb = [1, Y, Z, X, X * Y, Y * Z, 3 * Z * Z - 1, X * Z, X * X - Y * Y], o = f * n * 128 + y * 128 + x * 4;
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] += f16(h[o + k]) * Yb[i] * K[i] * w;
  }
  b.destroy();
  return Array.from({ length: 9 }, (_, i) => 'vec3f(' + [0, 1, 2].map((k) => c[i * 3 + k].toExponential(4)).join(',') + ')').join(',');
})();

// ---- small procedural textures ----
// tiling noise: r = soft fbm, g = fine fbm, b = cells (gravel, cracks), a = white
const noiseTex = tex(256, 256, 'rgba8unorm', TU.TEXTURE_BINDING | TU.COPY_DST | TU.RENDER_ATTACHMENT, 9);
{ const N = 256, d = new Uint8Array(N * N * 4);
  // gradient noise that wraps every p cells (value noise would leave grid-aligned creases that show as stripes)
  const tn = (x, y, p, s) => { const xi = floor(x), yi = floor(y), u = x - xi, v = y - yi, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
    const g = (i, j, dx, dy) => { const h = h3(((i % p) + p) % p, ((j % p) + p) % p, s) * TAU; return cos(h) * dx + sin(h) * dy; };
    return 0.5 + 0.8 * mix(mix(g(xi, yi, u, v), g(xi + 1, yi, u - 1, v), a), mix(g(xi, yi + 1, u, v - 1), g(xi + 1, yi + 1, u - 1, v - 1), a), b); };
  const tf = (x, y, p, s) => { let a = 0.5, t = 0; for (let o = 0; o < 4; o++) { t += a * tn(x * p, y * p, p, s + o); p *= 2; a *= 0.5; } return t / 0.9375; };
  const P = 20, pts = Array.from({ length: P * P }, (_, i) => [(i % P + rnd()) / P, (floor(i / P) + rnd()) / P]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, k = (i + j * N) * 4; let f1 = 9;
    const cx = floor(x * P), cy = floor(y * P);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = pts[((cx + a + P) % P) + ((cy + b + P) % P) * P]; let dx = abs(q[0] - x), dy = abs(q[1] - y); dx = min(dx, 1 - dx); dy = min(dy, 1 - dy); f1 = min(f1, hypot(dx, dy) * P); }
    d[k] = clamp((tf(x, y, 4, 1) - 0.5) * 1.9 + 0.5, 0, 1) * 255; d[k + 1] = clamp((tf(x, y, 16, 9) - 0.5) * 1.9 + 0.5, 0, 1) * 255; d[k + 2] = clamp(f1, 0, 1) * 255; d[k + 3] = rnd() * 256;
  }
  gpu.queue.writeTexture({ texture: noiseTex }, d, { bytesPerRow: N * 4 }, [N, N]); genMips(noiseTex, 'rgba8unorm', N, N); }
// sandstone beds: colour by height, alpha = how hard the bed is
const strataTex = tex(1024, 1, 'rgba8unorm', TU.TEXTURE_BINDING | TU.COPY_DST, 11);
{ const PAL = [[0.62, 0.50, 0.38], [0.60, 0.36, 0.24], [0.53, 0.25, 0.14], [0.40, 0.16, 0.10], [0.30, 0.13, 0.10], [0.70, 0.62, 0.52], [0.55, 0.40, 0.27], [0.58, 0.30, 0.17]];
  let d = new Float32Array(1024 * 4), i = 0, prev = PAL[2];
  while (i < 1024) {
    const n = min(1024 - i, 6 + floor(rnd() ** 2 * 90)), c = PAL[floor(rnd() * PAL.length)].map((v) => v * rr(0.85, 1.12)), hard = rnd();
    for (let j = 0; j < n; j++, i++) { const t = sstep(0, min(8, n / 2), j); for (let k = 0; k < 3; k++) d[i * 4 + k] = mix(prev[k], c[k], t); d[i * 4 + 3] = hard; }
    prev = c;
  }
  for (let l = 0, n = 1024; l < 11; l++, n >>= 1) {
    gpu.queue.writeTexture({ texture: strataTex, mipLevel: l }, Uint8Array.from(d.subarray(0, n * 4), (v) => v * 255), {}, [n, 1]);
    const e = new Float32Array(n * 2); for (let j = 0; j < n * 2; j++) e[j] = (d[j + (j & ~3)] + d[j + (j & ~3) + 4]) / 2; d = e;
  } }
// petroglyphs, drawn with a 2D canvas: spirals, bighorn sheep, figures, a sun, a snake
const glyphTex = tex(512, 256, 'rgba8unorm', TU.TEXTURE_BINDING | TU.COPY_DST | TU.RENDER_ATTACHMENT, 10);
{ const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256); g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  const line = (w, ...p) => { g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
  const spiral = (x, y, r, turns) => { g.lineWidth = 5; g.beginPath(); for (let a = 0; a < turns * TAU; a += 0.15) g.lineTo(x + cos(a) * r * a / (turns * TAU), y + sin(a) * r * a / (turns * TAU)); g.stroke(); };
  const sheep = (x, y, s, f) => { g.fillRect(x - 20 * s, y - 8 * s, 40 * s, 15 * s); for (const lx of [-17, -9, 9, 17]) line(4 * s, x + lx * s, y + 6 * s, x + lx * s, y + 22 * s);
    line(5 * s, x + 18 * s * f, y - 5 * s, x + 28 * s * f, y - 14 * s); g.lineWidth = 3.5 * s; g.beginPath(); g.arc(x + 23 * s * f, y - 22 * s, 11 * s, f > 0 ? PI * 0.6 : PI * 1.7, f > 0 ? PI * 1.9 : PI * 0.4, f < 0); g.stroke(); line(3 * s, x - 20 * s * f, y - 6 * s, x - 25 * s * f, y - 11 * s); };
  const man = (x, y, s) => { g.beginPath(); g.moveTo(x - 13 * s, y - 20 * s); g.lineTo(x + 13 * s, y - 20 * s); g.lineTo(x + 6 * s, y + 22 * s); g.lineTo(x - 6 * s, y + 22 * s); g.fill(); g.beginPath(); g.arc(x, y - 30 * s, 8 * s, 0, TAU); g.fill();
    line(4 * s, x - 13 * s, y - 18 * s, x - 24 * s, y - 2 * s, x - 22 * s, y + 8 * s); line(4 * s, x + 13 * s, y - 18 * s, x + 24 * s, y - 2 * s, x + 22 * s, y + 8 * s); line(3 * s, x - 5 * s, y - 38 * s, x - 9 * s, y - 50 * s); line(3 * s, x + 5 * s, y - 38 * s, x + 9 * s, y - 50 * s); };
  spiral(86, 80, 46, 3.5); spiral(440, 176, 30, 2.5);
  sheep(210, 78, 1.25, 1); sheep(300, 62, 0.9, 1); sheep(266, 124, 0.75, -1); sheep(150, 190, 1, 1);
  man(388, 84, 1.2); man(452, 78, 0.8); man(60, 196, 0.9);
  g.lineWidth = 4; g.beginPath(); g.arc(250, 205, 15, 0, TAU); g.stroke(); for (let a = 0; a < TAU; a += TAU / 10) line(3.5, 250 + cos(a) * 21, 205 + sin(a) * 21, 250 + cos(a) * 31, 205 + sin(a) * 31);
  g.lineWidth = 5; g.beginPath(); for (let x = 300; x < 410; x += 3) g.lineTo(x, 215 + sin((x - 300) * 0.16) * 11); g.stroke();
  for (const [x, y] of [[330, 160], [344, 150], [356, 164], [338, 176], [120, 136], [133, 128], [470, 120], [20, 110], [34, 120], [178, 30], [196, 22]]) { g.beginPath(); g.arc(x, y, 4.5, 0, TAU); g.fill(); }
  gpu.queue.copyExternalImageToTexture({ source: c }, { texture: glyphTex }, [512, 256]); genMips(glyphTex, 'rgba8unorm', 512, 256); }

// ---- meshes and instances ----
await say('Raising rock…'); buildRocks();
await say('Parking a truck in a wash…'); buildSetPieces();
await say('Growing joshua trees…'); buildPlants(); buildAnimals(); buildStrangers();
await say('Scattering plants and stones…'); placeWorld();
const meshVB = buf(new Float32Array(MV), BU.VERTEX), meshIB = buf(new Uint32Array(MI), BU.INDEX);
const TRIS = MI.length / 3;
MV = MI = null;

// Instances are sorted into 64 m cells so only nearby, visible cells are drawn. TY rows: first index, index count,
// first instance, instance count, back-face culled?, shadow distance; TC = first instance of each cell (257 per type).
const CN = 16, CS = 64, NCELL = CN * CN;
const BACK = /^(arch|window|hoodoo|balanced|boulder|pebble|panel|truck|fox|hare|rat|owl|scorp|snag)/, NOSHADOW = /^(grass|pebble)/;
const names = Object.keys(INST), EGGS = ['alien', 'shade', 'ufo'], NT = names.length + 8;
const TY = new Float32Array(NT * 6), TC = new Int32Array(NT * (NCELL + 1));
// a type with a <name>far mesh draws it in cells whose nearest edge is past NEAR_D m, so whole 64 m cells switch
// together and full detail reaches about NEAR_D + 90 m inside the camera's cell: first index and index count, or -1
const TF = new Int32Array(NT * 2).fill(-1), NEAR_D = 24;
// dynamic animals take fixed slots after the static instances
const AN = [], ANK = Object.keys(KIND); let nStatic = 0, nAnimal = 0;
for (const n of names) nStatic += INST[n].length / IS;
for (const k of ANK) nAnimal += KIND[k].count;
nAnimal += EGGS.length;
const instData = new Float32Array((nStatic + nAnimal) * IS), animData = instData.subarray(nStatic * IS);
{ let at = 0;
  names.forEach((n, t) => {
    const a = INST[n], c = a.length / IS, cell = new Int32Array(c), ord = new Int32Array(c), m = MESH[n];
    for (let i = 0; i < c; i++) { cell[i] = clamp(floor((a[i * IS] - W0) / CS), 0, CN - 1) + CN * clamp(floor((a[i * IS + 2] - W0) / CS), 0, CN - 1); ord[i] = i; }
    ord.sort((x, y) => cell[x] - cell[y]);
    if (MESH[n + 'far']) { TF[t * 2] = MESH[n + 'far'].first; TF[t * 2 + 1] = MESH[n + 'far'].count; }
    TY.set([m.first, m.count, at, c, BACK.test(n) ? 1 : 0, NOSHADOW.test(n) ? 0 : /^(sage|creosote|yucca)/.test(n) ? 45 : 110], t * 6);
    for (let i = 0, k = 0; k <= NCELL; k++) { while (i < c && cell[ord[i]] < k) i++; TC[t * (NCELL + 1) + k] = at + i; }
    for (let i = 0; i < c; i++) instData.set(a.slice(ord[i] * IS, ord[i] * IS + IS), (at + i) * IS);
    at += c;
  });
  ANK.forEach((k, j) => {
    const t = names.length + j, m = MESH[k], c = KIND[k].count;
    TY.set([m.first, m.count, at, c, 1, 60], t * 6);
    for (let i = 0; i < c; i++) AN.push({ k, kind: KIND[k], home: SPOTS.animal[k][i] || [rr(-40, 40), rr(-60, 20)] });
    at += c;
  });
  EGGS.forEach((k, j) => { const m = MESH[k]; TY.set([m.first, m.count, at++, 1, 1, 60], (names.length + ANK.length + j) * 6); }); }
const instVB = buf(instData, BU.VERTEX);
// cholla: every plant picks a tier each frame by how big a pixel is at its distance. tier 0 draws tubercled joints,
// 1 smooth joints, 2 the plant's far mesh plus its fallen joints, 3 the far mesh alone. the nearest plants win the
// close-up tiers. plants out of view but near enough to throw a flashlight shadow into it are drawn in the shadow pass only.
// joint buckets are tier * 4 + shape, with 12 + shape for tier 2 beyond shadow reach and 16 + shape for shadow-only
// joints; far buckets are template * 3 plus
// 0 shadow-only, 1 seen and within shadow reach, 2 seen beyond it
const NCH = CHOLLA.length / CHOLLA_IS, CH = new Float32Array(CHOLLA), CJ_CAP0 = 4, CJ_CAP1 = 16, CH_SH = 45;
let cjMax = 0, cfMax = 0;
for (let t = 0; t < CJ_NT; t++) cjMax = max(cjMax, CJT_O[t * 5 + 4] - CJT_O[t * 5]);
for (let p = 0; p < NCH; p++) cfMax = max(cfMax, CJF_O[p * 4 + 4] - CJF_O[p * 4]);
const NCJ = (CJ_CAP0 + CJ_CAP1) * cjMax + NCH * cfMax;
const cjData = new Float32Array(NCJ * IS), cfData = new Float32Array(NCH * IS);
const chTier = new Int8Array(NCH), chSeen = new Uint8Array(NCH), chWin = new Uint8Array(NCH), chD = new Float32Array(NCH);
const cjN = new Int32Array(20), cjAt = new Int32Array(20), cjFill = new Int32Array(20), cfN = new Int32Array(CJ_NT * 3), cfAt = new Int32Array(CJ_NT * 3), cfFill = new Int32Array(CJ_NT * 3);
const cjVB = gpu.createBuffer({ size: NCJ * IS * 4, usage: BU.VERTEX | BU.COPY_DST }), cfVB = gpu.createBuffer({ size: NCH * IS * 4, usage: BU.VERTEX | BU.COPY_DST });
// first index and index count of each bucket's mesh; shadow-only joints are smooth
const CJM = new Int32Array(40), CFM = new Int32Array(CJ_NT * 2);
// spines: the areole table, and one ribbon of 4 corners per spine, CJ_MAXA areoles of 8 spines at most per joint
const areoBuf = buf(CJA, BU.STORAGE), SPI = new Uint16Array(CJ_MAXA * 8 * 6);
for (let q = 0; q < CJ_MAXA * 8; q++) SPI.set([4 * q, 4 * q + 1, 4 * q + 2, 4 * q + 1, 4 * q + 3, 4 * q + 2], q * 6);
const spineIB = buf(SPI, BU.INDEX);
for (let k = 0; k < 20; k++) { const m = MESH[(k < 4 ? 'cjointHi' : 'cjointLo') + (k & 3)]; CJM[k * 2] = m.first; CJM[k * 2 + 1] = m.count; }
for (let t = 0; t < CJ_NT; t++) { CFM[t * 2] = MESH['cfar' + t].first; CFM[t * 2 + 1] = MESH['cfar' + t].count; }
// joshua trees: every tree picks a tier each frame by how big a pixel is at its distance. tier 0 draws the full-detail
// wood and every leaf, 1 the mid wood and 150 leaves to a rosette, 2 and 3 the far wood with 60 or 20; the nearest trees
// win the close-up tiers. trees out of view but near enough to throw a flashlight shadow into it are drawn in the shadow
// pass only. wood buckets are (wood detail * JT_NV + shape) * 3 plus a group, leaf buckets density * 3 plus a group:
// 0 shadow-only, 1 seen and within shadow reach, 2 seen beyond it
const NJT = JOSHUA.length / JOSHUA_IS, JTD = new Float32Array(JOSHUA), JRO = new Int32Array(JT_ROS_O), JT_CAP0 = 4, JT_CAP1 = 12, JT_SH = 45, JT_SHD = 100;
const JT_PX = [0.006, 0.02, 0.07], jtRaw = new Int8Array(NJT).fill(-1), jtTier = new Int8Array(NJT), jtSeen = new Uint8Array(NJT), jtWin = new Uint8Array(NJT), jtD = new Float32Array(NJT);
const JWB = 9 * JT_NV, jwN = new Int32Array(JWB), jwAt = new Int32Array(JWB), jwFill = new Int32Array(JWB), jlN = new Int32Array(12), jlAt = new Int32Array(12), jlFill = new Int32Array(12);
const jwData = new Float32Array(NJT * IS), jlData = new Uint32Array(JRO[NJT]);
const jwVB = gpu.createBuffer({ size: NJT * IS * 4, usage: BU.VERTEX | BU.COPY_DST }), jlVB = gpu.createBuffer({ size: JRO[NJT] * 4, usage: BU.VERTEX | BU.COPY_DST });
const rosBuf = buf(new Float32Array(JT_ROS), BU.STORAGE), JWM = new Int32Array(6 * JT_NV);
for (let k = 0; k < 3 * JT_NV; k++) { const m = MESH['jwood' + floor(k / JT_NV) + (k % JT_NV)]; JWM[k * 2] = m.first; JWM[k * 2 + 1] = m.count; }
// the leaves of a rosette at each density, one after another: rows of edge, fold and edge vertices along each leaf
const JLF = new Int32Array(5), JLI = [];
for (let l = 0; l < 4; l++) {
  JLF[l] = JLI.length;
  for (let q = 0, R = JT_ROWS[l]; q < JT_LEAVES[l]; q++) for (let k = 0; k < R - 1; k++) {
    const a = (q * R + k) * 3, b = a + 3;
    JLI.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
}
JLF[4] = JLI.length;
const leafIB = buf(new Uint16Array(JLI), BU.INDEX);
// lowest and highest ground in every cell, for culling
const cellLo = new Float32Array(NCELL).fill(1e9), cellHi = new Float32Array(NCELL).fill(-1e9);
for (let j = 0; j < WN; j += 4) for (let i = 0; i < WN; i += 4) { const c = (i >> 7) + CN * (j >> 7), h = HT[i + j * WN]; if (h < cellLo[c]) cellLo[c] = h; if (h > cellHi[c]) cellHi[c] = h; }

// terrain grids: one per level of detail, each with a skirt that hides cracks between levels
const GRID = [128, 64, 32, 16].map((n) => {
  const v = [], ix = [], N1 = n + 1;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push(i / n, j / n, 0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = i + j * N1; ix.push(a, a + N1, a + 1, a + 1, a + N1, a + N1 + 1); }
  const edge = (f) => { const b = v.length / 3; for (let i = 0; i <= n; i++) { const a = f(i); v.push(v[a * 3], v[a * 3 + 1], 1); if (i < n) ix.push(a, f(i + 1), b + i, f(i + 1), b + i + 1, b + i); } };
  edge((i) => i); edge((i) => i + n * N1); edge((i) => i * N1); edge((i) => i * N1 + n);
  return { vb: buf(new Float32Array(v), BU.VERTEX), ib: buf(new Uint32Array(ix), BU.INDEX), n: ix.length };
});
const NFAR = 64, chunkData = new Float32Array((NCELL + NFAR) * 4);
for (let i = 0; i < NCELL; i++) chunkData.set([W0 + (i % CN) * CS, W0 + floor(i / CN) * CS, CS, 0], i * 4);
for (let i = 0; i < NFAR; i++) chunkData.set([-8192 + (i % 8) * 2048, -8192 + floor(i / 8) * 2048, 2048, 0], (NCELL + i) * 4);
const chunkVB = buf(chunkData, BU.VERTEX);

// bright stars: direction, brightness; colour, twinkle seed
const NSTAR = 9000, starData = new Float32Array(NSTAR * 8);
{ const kelvin = (t) => { t /= 100; return [t <= 66 ? 1 : clamp(1.293 * (t - 60) ** -0.1332, 0, 1), t <= 66 ? clamp(0.39 * Math.log(t) - 0.632, 0, 1) : clamp(1.13 * (t - 60) ** -0.0755, 0, 1), t >= 66 ? 1 : clamp(0.543 * Math.log(t - 10) - 1.196, 0, 1)]; };
  const gal = (l, b) => GC.map((_, i) => GC[i] * cos(b) * cos(l) + GB[i] * cos(b) * sin(l) + GP[i] * sin(b));
  const special = [[gal(-0.14, 0.26), 130, 3600], [gal(0.25, -0.1), 330, 5400], [gal(0.62, 0.09), 120, 5000], [gal(1.17, 0.33), 200, 9600], [gal(0.83, 0.15), 150, 7500], [gal(-0.5, 0.9), 190, 4300], [gal(1.5, 0.05), 160, 8500]];
  for (let i = 0; i < NSTAR; i++) {
    let d, I, T;
    if (i < special.length) [d, I, T] = special[i];
    else {
      do { const y = rr(-1, 1), a = rnd() * TAU, r = sqrt(1 - y * y); d = [r * cos(a), y, r * sin(a)]; } while (rnd() > 0.3 + 0.7 * exp(-abs(Math.asin(d[0] * GP[0] + d[1] * GP[1] + d[2] * GP[2])) / 0.3));
      I = min(0.34 * 10 ** (-0.4 * max(2 * Math.log10(rnd() + 1e-6), -7.4)), 260); T = 2800 + 9500 * rnd() ** 1.6;
    }
    const c = kelvin(T).map((v) => v ** 1.5), m = max(...c);
    starData.set([d[0], d[1], d[2], I, c[0] / m, c[1] / m, c[2] / m, rnd()], i * 8);
  } }
const starVB = buf(starData, BU.VERTEX);
const streakData = new Float32Array(4 * 12), streakVB = buf(streakData, BU.VERTEX);
// glowing dots: 256 dynamic slots (eyes, moths), then the fixed spider glints
const NDYN = 256, NGLINT = SPOTS.glint.length / 3, glowData = new Float32Array((NDYN + NGLINT) * 12), dynGlow = glowData.subarray(0, NDYN * 12);
for (let i = 0; i < NGLINT; i++) glowData.set([SPOTS.glint[i * 3], SPOTS.glint[i * 3 + 1], SPOTS.glint[i * 3 + 2], 0.003, 0.5, 1, 0.85, 1, rnd(), 0, 0, 0], (NDYN + i) * 12);
const glowVB = buf(glowData, BU.VERTEX);

// ---- pipelines ----
await say('Compiling shaders…');
const bgl = (entries) => gpu.createBindGroupLayout({ entries: entries.map((e, binding) => ({ binding, ...e })) });
const VF = SS.VERTEX | SS.FRAGMENT;
const BGL_SCENE = bgl([{ visibility: VF, buffer: {} }, { visibility: VF, sampler: {} }, { visibility: VF, texture: {} }, { visibility: SS.FRAGMENT, texture: {} },
  { visibility: VF, texture: { sampleType: 'depth' } }, { visibility: VF, sampler: { type: 'comparison' } }, { visibility: SS.FRAGMENT, texture: { viewDimension: 'cube' } }, { visibility: SS.FRAGMENT, texture: {} }]);
const BGL_TERR = bgl([{ visibility: VF, buffer: {} }, { visibility: SS.VERTEX, texture: { sampleType: 'unfilterable-float' } }, { visibility: SS.FRAGMENT, texture: {} }, { visibility: SS.FRAGMENT, texture: {} }]);
const BGL_SHG = bgl([{ visibility: SS.VERTEX, buffer: {} }]);
const PL_SCENE = gpu.createPipelineLayout({ bindGroupLayouts: [BGL_SCENE] }), PL_TERR = gpu.createPipelineLayout({ bindGroupLayouts: [BGL_SCENE, BGL_TERR] });
const PL_SH = gpu.createPipelineLayout({ bindGroupLayouts: [BGL_SHG] }), PL_SHT = gpu.createPipelineLayout({ bindGroupLayouts: [BGL_SHG, BGL_TERR] });
// the cholla's areole table, after the terrain's bindings in group 1
const BGL_SPINE = gpu.createBindGroupLayout({ entries: [{ binding: 4, visibility: SS.VERTEX, buffer: { type: 'read-only-storage' } }] });
const PL_SPINE = gpu.createPipelineLayout({ bindGroupLayouts: [BGL_SCENE, BGL_SPINE] }), PL_SHS = gpu.createPipelineLayout({ bindGroupLayouts: [BGL_SHG, BGL_SPINE] });
const va = (stride, step, loc, n) => ({ arrayStride: stride, stepMode: step, attributes: Array.from({ length: n.length }, (_, i) => ({ shaderLocation: loc + i, offset: n.slice(0, i).reduce((a, b) => a + b, 0) * 4, format: 'float32x' + n[i] })) });
const VB_MESH = [va(40, 'vertex', 0, [3, 3, 4]), va(48, 'instance', 3, [4, 4, 4])], VB_TERR = [va(12, 'vertex', 0, [3]), va(16, 'instance', 1, [4])];
const VB_STAR = [va(32, 'instance', 0, [4, 4])], VB_3 = [va(48, 'instance', 0, [4, 4, 4])];
const VB_ID = [{ arrayStride: 4, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'uint32' }] }];
const scM = shader(SH_SCENE.replace('SKYSH_', SKYSH).replace('AMBV_', AMB.toFixed(3))), shM = shader(SH_SHADOW);
const ADD = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
const OVER = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
const pipe = (layout, module, vs, fs, buffers, samples, o = {}) => gpu.createRenderPipelineAsync({
  layout, vertex: { module, entryPoint: vs, buffers }, fragment: fs ? { module, entryPoint: fs, targets: o.depth ? [] : [{ format: HDR, blend: o.blend }] } : undefined,
  primitive: { topology: o.strip ? 'triangle-strip' : 'triangle-list', cullMode: o.cull || 'none' },
  depthStencil: { format: DEPTH, depthWriteEnabled: !o.blend && !o.sky, depthCompare: o.sky ? 'greater-equal' : o.blend ? 'greater-equal' : 'greater' }, multisample: { count: samples },
});
const scenePipes = async (s) => {
  const p = await Promise.all([
    pipe(PL_TERR, scM, 'vsT', 'fsT', VB_TERR, s), pipe(PL_SCENE, scM, 'vsM', 'fsM', VB_MESH, s, { cull: 'back' }), pipe(PL_SCENE, scM, 'vsM', 'fsM', VB_MESH, s),
    pipe(PL_SCENE, scM, 'vsSky', 'fsSky', [], s, { sky: 1 }), pipe(PL_SCENE, scM, 'vsStar', 'fsStar', VB_STAR, s, { blend: ADD, strip: 1 }),
    pipe(PL_SCENE, scM, 'vsStreak', 'fsStreak', VB_3, s, { blend: ADD, strip: 1 }), pipe(PL_SCENE, scM, 'vsGlow', 'fsGlow', VB_3, s, { blend: ADD, strip: 1 }),
    pipe(PL_SCENE, scM, 'vsMote', 'fsGlow', [], s, { blend: ADD, strip: 1 }), pipe(PL_SPINE, scM, 'vsSpine', 'fsSpine', VB_3, s, { blend: OVER }),
    pipe(PL_SPINE, scM, 'vsLeaf', 'fsM', VB_ID, s),
  ]);
  return { terr: p[0], back: p[1], both: p[2], sky: p[3], star: p[4], streak: p[5], glow: p[6], mote: p[7], spine: p[8], leaf: p[9] };
};
const [PMS, PSS, shTerr, shMesh, shSpine, shLeaf] = await Promise.all([scenePipes(AA), scenePipes(1), pipe(PL_SHT, shM, 'vsT', null, VB_TERR, 1), pipe(PL_SH, shM, 'vsM', null, VB_MESH, 1),
  pipe(PL_SHS, shM, 'vsSpine', 'fsSpine', VB_3, 1, { depth: 1 }), pipe(PL_SHS, shM, 'vsLeaf', null, VB_ID, 1)]);
const postSdr = fullPipe(SH_POST, [FMT]), postHdr = fullPipe(SH_POST, [HDR]), glDown = fullPipe(SH_BLOOMD, [HDR]), glUp = fullPipe(SH_BLOOMU, [HDR], ADD);

// ---- per-view uniforms ----
const GN = 84, O_VP = 0, O_LVP = 16, O_SKY = 32, O_CAM = 48, O_RX = 52, O_RY = 56, O_RZ = 60, O_LP = 64, O_LD = 68, O_LU = 72, O_RES = 76, O_MISC = 80;
const GF = new Float32Array(GN), gMain = ubuf(GN), gPhoto = ubuf(GN);
const shadowTex = tex(SHN, SHN, DEPTH, TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING), shadowView = shadowTex.createView();
const sceneBG = (g) => gpu.createBindGroup({ layout: BGL_SCENE, entries: [{ binding: 0, resource: { buffer: g } }, { binding: 1, resource: repS }, { binding: 2, resource: noiseTex.createView() },
  { binding: 3, resource: strataTex.createView() }, { binding: 4, resource: shadowView }, { binding: 5, resource: cmpS }, { binding: 6, resource: skyTex.createView({ dimension: 'cube' }) }, { binding: 7, resource: glyphTex.createView() }] });
const bgMain = sceneBG(gMain), bgPhoto = sceneBG(gPhoto);
const bgSpine = gpu.createBindGroup({ layout: BGL_SPINE, entries: [{ binding: 4, resource: { buffer: areoBuf } }] });
const bgRos = gpu.createBindGroup({ layout: BGL_SPINE, entries: [{ binding: 4, resource: { buffer: rosBuf } }] });
const bgShMain = gpu.createBindGroup({ layout: BGL_SHG, entries: [{ binding: 0, resource: { buffer: gMain } }] }), bgShPhoto = gpu.createBindGroup({ layout: BGL_SHG, entries: [{ binding: 0, resource: { buffer: gPhoto } }] });
const terrBG = (t) => gpu.createBindGroup({ layout: BGL_TERR, entries: [{ binding: 0, resource: { buffer: t.u } }, { binding: 1, resource: t.h.createView() }, { binding: 2, resource: t.nm.createView() }, { binding: 3, resource: t.m.createView() }] });
const bgTin = terrBG(TIN), bgTfar = terrBG(TFAR);
const postU = ubuf(12), PF = new Float32Array(12);
// the eye's metering: histogram, adapted exposure (now, goal, key luminance, 99th percentile) and its uniforms
const exMod = shader(SH_EXPO), histPipe = gpu.createComputePipeline({ layout: 'auto', compute: { module: exMod, entryPoint: 'histogram' } });
const adaptPipe = gpu.createComputePipeline({ layout: 'auto', compute: { module: exMod, entryPoint: 'adapt' } });
const histBuf = gpu.createBuffer({ size: 1024, usage: BU.STORAGE }), exBuf = buf(new Float32Array([1, 1, 0, 0]), BU.STORAGE | BU.COPY_SRC);
const exU = ubuf(4), EXU = new Float32Array(4), exPass = {};
const adaptBG = gpu.createBindGroup({ layout: adaptPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: exU } }, { binding: 2, resource: { buffer: histBuf } }, { binding: 3, resource: { buffer: exBuf } }] });
let histBG, exSnap = 0;

// ---- frame state: every per-frame number lives in one Float64Array, so the frame loop allocates nothing ----
let fi = 0;
const CX = fi++, CY = fi++, CZ = fi++, YAW = fi++, PIT = fi++, VX = fi++, VY = fi++, VZ = fi++, MXA = fi++, MYA = fi++, TIME = fi++, LAST = fi++, DT = fi++,
  SKYT = fi++, GUST = fi++, WINDT = fi++, WHEEL = fi++, LYAW = fi++, LPIT = fi++, FLT = fi++, GPUMS = fi++, EMA = fi++, TANY = fi++, SPEED = fi++, FLEEX = fi++, FLEEZ = fi++, FLEET = fi++,
  VYAW = fi++, HX = fi++, HY = fi++, HZ = fi++, AXF = fi++, AXS = fi++, AXU = fi++, AXB = fi++, LHX = fi++, LHY = fi++, LHZ = fi++;
const F = new Float64Array(fi);
// the windmill wheel's turning rate in rad/s for a gust strength; the picture and the sound share it
const wheelRate = (g) => 0.25 + 2.6 * g;
// camera basis (right, up, forward), flashlight basis, scratch matrices
const CB = new Float32Array(9), LB = new Float32Array(9), PB = new Float32Array(9), M0 = new Float32Array(16), M1 = new Float32Array(16), M2 = new Float32Array(16), PLN = new Float32Array(20);
let W = 0, H = 0, rw = 0, rh = 0, rscale = 1, menu = true, mode = 0, light = 0, lamp = 0, hud = false, flying = 0, bench = false, started = false;
// VR: session running, recenter on the next pose, size of one eye's view
let vrOn = false, vrC = 0, vrW = 0, vrH = 0;
let msColor, msDepth, hdrTex, msColorV, msDepthV, hdrV, postBG, glTex, glV0, postPipe = postSdr;
// glare chain: six levels from half resolution down, each with its pass, bind group and target-size uniform
const GLN = 6, glDn = [], glUpP = [], glDnBG = [], glUpBG = [], glU = Array.from({ length: GLN }, () => ubuf(4));
const EXPO = 0.6, FOVT = tan(31 * DEG), CAMT = 12 / 16;

// ---- output: hdr on a high dynamic range display, sdr everywhere else ----
// sdr white is 1; on hdr the shoulder rolls highlights off towards HDR_PEAK times that, an assumed headroom
// since the web can't query the real one. ?sdr forces sdr
const HDR_PEAK = 4, QS = new URLSearchParams(location.search), hdrQ = matchMedia('(dynamic-range: high)');
let outPeak = 1, outLinear = false, outProbe = -1;
const postBind = () => gpu.createBindGroup({ layout: postPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: postU } }, { binding: 1, resource: hdrV }, { binding: 2, resource: linS }, { binding: 3, resource: glV0 }, { binding: 4, resource: { buffer: exBuf } }] });
// how the browser reads a float canvas: one cleared to 0.5 is read back through a 2d canvas.
// about 128 means srgb-encoded values, about 188 linear ones. ?linear or ?encoded forces it
try {
  const c = document.createElement('canvas'); c.width = c.height = 4;
  const x = c.getContext('webgpu'); x.configure({ device: gpu, format: HDR, alphaMode: 'opaque', colorSpace: 'display-p3', toneMapping: { mode: 'extended' } });
  const enc = gpu.createCommandEncoder();
  enc.beginRenderPass({ colorAttachments: [{ view: x.getCurrentTexture().createView(), clearValue: [0.5, 0.5, 0.5, 1], loadOp: 'clear', storeOp: 'store' }] }).end();
  gpu.queue.submit([enc.finish()]);
  const d = document.createElement('canvas'); d.width = d.height = 4;
  const g2 = d.getContext('2d', { colorSpace: 'display-p3', willReadFrequently: true }); g2.drawImage(c, 0, 0);
  outProbe = g2.getImageData(1, 1, 1, 1, { colorSpace: 'display-p3' }).data[1]; outLinear = outProbe > 158;
} catch (e) { console.warn('canvas encoding probe failed, assuming srgb-encoded: ' + e.message); }
if (QS.has('linear')) outLinear = true;
if (QS.has('encoded')) outLinear = false;
// the headset gets the canvas through an 8-bit webgl copy, so vr always gets sdr
const configureOut = () => {
  let hdr = hdrQ.matches && !vrOn && !QS.has('sdr');
  if (hdr) {
    ctx.configure({ device: gpu, format: HDR, alphaMode: 'opaque', colorSpace: 'display-p3', toneMapping: { mode: 'extended' } });
    // without extended tone mapping the canvas would clip at sdr white, so that browser gets sdr
    hdr = ctx.getConfiguration?.()?.toneMapping?.mode === 'extended';
  }
  if (!hdr) ctx.configure({ device: gpu, format: FMT, alphaMode: 'opaque', colorSpace: 'srgb', toneMapping: { mode: 'standard' } });
  postPipe = hdr ? postHdr : postSdr; outPeak = hdr ? HDR_PEAK : 1;
  // post uniforms: highlight peak, and the output as 0 sdr, 1 hdr srgb-encoded, 2 hdr linear
  PF[9] = outPeak; PF[10] = hdr ? (outLinear ? 2 : 1) : 0;
  if (hdrV) postBG = postBind();
};
configureOut();
// the window can move between an hdr screen and an sdr monitor mid-session
hdrQ.addEventListener('change', configureOut);

const basis = (B, yaw, pit) => {
  const cp = cos(pit), fx = -sin(yaw) * cp, fy = sin(pit), fz = -cos(yaw) * cp;
  const rl = hypot(fz, fx), rx = -fz / rl, rz = fx / rl;
  B[0] = rx; B[1] = 0; B[2] = rz; B[3] = -rz * fy; B[4] = rz * fx - rx * fz; B[5] = rx * fy; B[6] = fx; B[7] = fy; B[8] = fz;
};
const resize = () => {
  let dpr = min(devicePixelRatio || 1, 2); const cw = cv.clientWidth, ch = cv.clientHeight;
  dpr = min(dpr, sqrt(2560 * 1440 * 1.02 / (cw * ch)));
  // in VR the canvas holds both eyes side by side, and the scene targets are one eye's size
  const w = vrOn ? vrW * 2 : bench || fixedSize ? fixedW : max(16, round(cw * dpr)), h = vrOn ? vrH : bench || fixedSize ? fixedH : max(16, round(ch * dpr));
  const nw = max(16, round((vrOn ? vrW : w) * rscale)), nh = max(16, round(h * rscale));
  if (w !== W || h !== H) { W = cv.width = w; H = cv.height = h; layoutCam(); }
  if (nw === rw && nh === rh) return;
  rw = nw; rh = nh;
  for (const t of [msColor, msDepth, hdrTex, glTex]) t?.destroy();
  msColor = tex(rw, rh, HDR, TU.RENDER_ATTACHMENT, 1, 1, AA); msDepth = tex(rw, rh, DEPTH, TU.RENDER_ATTACHMENT, 1, 1, AA); hdrTex = tex(rw, rh, HDR, TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING);
  msColorV = msColor.createView(); msDepthV = msDepth.createView(); hdrV = hdrTex.createView();
  const gw = max(32, rw >> 1), gh = max(32, rh >> 1);
  glTex = tex(gw, gh, HDR, TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING, GLN);
  const gv = Array.from({ length: GLN }, (_, i) => glTex.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  for (let i = 0; i < GLN; i++) {
    gpu.queue.writeBuffer(glU[i], 0, new Float32Array([1 / max(1, gw >> i), 1 / max(1, gh >> i), 0, 0]));
    glDn[i] = { colorAttachments: [{ view: gv[i], loadOp: 'clear', storeOp: 'store' }] };
    glDnBG[i] = gpu.createBindGroup({ layout: glDown.getBindGroupLayout(0), entries: [{ binding: 0, resource: i ? gv[i - 1] : hdrV }, { binding: 1, resource: linS }, { binding: 2, resource: { buffer: glU[i] } }] });
    if (i) {
      glUpP[i] = { colorAttachments: [{ view: gv[i - 1], loadOp: 'load', storeOp: 'store' }] };
      glUpBG[i] = gpu.createBindGroup({ layout: glUp.getBindGroupLayout(0), entries: [{ binding: 0, resource: gv[i] }, { binding: 1, resource: linS }, { binding: 2, resource: { buffer: glU[i - 1] } }] });
    }
  }
  glV0 = gv[0]; postBG = postBind();
  histBG = gpu.createBindGroup({ layout: histPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: exU } }, { binding: 1, resource: hdrV }, { binding: 2, resource: { buffer: histBuf } }] });
  mainPass.colorAttachments[0].view = msColorV; mainPass.colorAttachments[0].resolveTarget = hdrV; mainPass.depthStencilAttachment.view = msDepthV;
};
let fixedSize = false, fixedW = 2560, fixedH = 1440;
// metres per pixel at one metre from the last view set
let VMPP = 0.001;
// the 3:2 frame of the camera inside the window
const layoutCam = () => {
  const cw = cv.clientWidth, ch = cv.clientHeight, fw = min(cw, ch * 1.5), m = (cw - fw) / 2;
  $('ml').style.width = $('mr').style.width = m + 'px'; $('fr').style.left = m + 'px'; $('fr').style.width = fw + 'px';
};

// ---- per-view setup ----
// Fills the uniform block for a view from camera basis B at the camera position, and extracts the frustum planes.
const setView = (gb, B, w, h, tanY, jx, jy, skyT, ha, tw, span, asp = w / h) => {
  VMPP = 2 * tanY / h;
  perspective(M0, tanY, asp, 0.08, jx, jy); viewFrom(M1, F[CX], F[CY], F[CZ], B, 0); mul4(M2, M0, M1); GF.set(M2, O_VP);
  rotAxis(M0, POLE[0], POLE[1], POLE[2], -7.2921e-5 * skyT); GF.set(M0, O_SKY);
  GF[O_CAM] = F[CX]; GF[O_CAM + 1] = F[CY]; GF[O_CAM + 2] = F[CZ]; GF[O_CAM + 3] = F[TIME] % 3600;
  // sky rays; the jx, jy terms shift the centre for an off-axis view such as a VR eye
  for (let i = 0; i < 3; i++) { GF[O_RX + i] = B[i] * tanY * asp; GF[O_RY + i] = B[3 + i] * tanY; GF[O_RZ + i] = B[6 + i] + B[i] * jx * tanY * asp + B[3 + i] * jy * tanY; }
  GF[O_RX + 3] = 0; GF[O_RY + 3] = ha; GF[O_RZ + 3] = skyT;
  // flashlight: held low and to the right, with its own basis; in VR it is placed once per frame for both eyes
  const lx = vrOn ? F[LHX] : F[CX] + CB[0] * 0.13 - CB[3] * 0.15 + CB[6] * 0.1, ly = vrOn ? F[LHY] : F[CY] + CB[1] * 0.13 - CB[4] * 0.15 + CB[7] * 0.1, lz = vrOn ? F[LHZ] : F[CZ] + CB[2] * 0.13 - CB[5] * 0.15 + CB[8] * 0.1;
  basis(LB, F[LYAW], F[LPIT]);
  GF[O_LP] = lx; GF[O_LP + 1] = ly; GF[O_LP + 2] = lz; GF[O_LP + 3] = light ? 1000 : 0;
  GF[O_LD] = LB[6]; GF[O_LD + 1] = LB[7]; GF[O_LD + 2] = LB[8]; GF[O_LD + 3] = lamp;
  GF[O_LU] = LB[3]; GF[O_LU + 1] = LB[4]; GF[O_LU + 2] = LB[5]; GF[O_LU + 3] = tw;
  perspective(M0, tan(48 * DEG), 1, 0.06, 0, 0); viewFrom(M1, lx, ly, lz, LB, 0); mul4(M2, M0, M1); GF.set(M2, O_LVP);
  GF[O_RES] = w; GF[O_RES + 1] = h; GF[O_RES + 2] = max(h / 1080, 1); GF[O_RES + 3] = F[WHEEL];
  GF[O_MISC] = F[GUST]; GF[O_MISC + 1] = F[WINDT]; GF[O_MISC + 2] = span; GF[O_MISC + 3] = gb === gMain && !mode ? outPeak : 1;
  // frustum planes from the view-projection matrix: left, right, bottom, top, and in front of the camera
  for (let i = 0; i < 4; i++) {
    const a = GF[O_VP + i * 4 + 3], x = GF[O_VP + i * 4], y = GF[O_VP + i * 4 + 1];
    PLN[i] = a + x; PLN[4 + i] = a - x; PLN[8 + i] = a + y; PLN[12 + i] = a - y; PLN[16 + i] = a;
  }
  setStreaks(skyT, span);
  gpu.queue.writeBuffer(gb, 0, GF); gpu.queue.writeBuffer(streakVB, 0, streakData);
};
// is the box (x0..x1, y0..y1, z0..z1) at least partly inside the frustum?
const boxIn = (x0, y0, z0, x1, y1, z1) => {
  for (let p = 0; p < 20; p += 4) { const a = PLN[p], b = PLN[p + 1], c = PLN[p + 2]; if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + PLN[p + 3] < 0) return false; }
  return true;
};

// meteors and satellites are pure functions of sky time, so a long exposure can replay them
const sdir = (o, k, t) => {   // point at angle t on a great circle picked by k
  const a = h3(k, 3, 1) * TAU, b = Math.acos(h3(k, 5, 2) * 2 - 1), nx = sin(b) * cos(a), ny = cos(b), nz = sin(b) * sin(a);
  const l = hypot(nz, nx) || 1, ux = -nz / l, uz = nx / l, vx = ny * uz, vy = nz * ux - nx * uz, vz = -ny * ux, c = cos(t), s = sin(t);
  streakData[o] = ux * c + vx * s; streakData[o + 1] = vy * s; streakData[o + 2] = uz * c + vz * s;
};
const setStreaks = (st, span) => {
  streakData.fill(0);
  // one meteor at most every 9 s
  const k = floor(st / 9), t0 = (k + h3(k, 1, 7) * 0.8) * 9, dur = 0.4 + 0.6 * h3(k, 2, 7), ph = h3(k, 9, 4) * TAU, len = 0.12 + 0.2 * h3(k, 4, 4);
  if (span > 0 ? t0 >= st && t0 < st + span : st >= t0 && st < t0 + dur) {
    const u = span > 0 ? 1 : (st - t0) / dur;
    sdir(0, k + 1000, ph + len * max(u - 0.45, 0)); sdir(4, k + 1000, ph + len * u);
    streakData[3] = 1.5; streakData[7] = (2 + 9 * h3(k, 6, 6)) * (span > 0 ? dur / span : sin(u * PI) ** 0.5); streakData[8] = 0.75; streakData[9] = 1; streakData[10] = 0.85; streakData[11] = span > 0 ? 0.4 : 1;
  }
  // a satellite every 50 s, crossing for 34 s and fading as it enters the Earth's shadow
  const j = floor(st / 50), s0 = j * 50 + 8 * h3(j, 8, 8), u = (st - s0) / 34;
  if (u > 0 && u < 1) {
    const w = 0.011, a0 = h3(j, 7, 3) * TAU + (st - s0) * w;
    sdir(12, j + 5000, a0); sdir(16, j + 5000, a0 + max(span, 0.03) * w);
    streakData[15] = 1.1; streakData[19] = 1.3 * sstep(0, 0.15, u) * sstep(1, 0.7, u); streakData[20] = 1; streakData[21] = 0.95; streakData[22] = 0.85; streakData[23] = 0;
  }
};

// ---- draw lists, rebuilt every frame into fixed arrays ----
const MAXD = 4096, DL = new Int32Array(MAXD * 4), DS = new Int32Array(MAXD * 4), CL = new Int32Array(NCELL + NFAR);
let nBack = 0, nBoth = 0, nSB = 0, nSN = 0;
// push runs of visible cells of type t; `test` picks the cells
const cellVis = new Uint8Array(NCELL), cellSh = new Uint8Array(NCELL);
// the same split into cells near enough for full detail and the rest
const visN = new Uint8Array(NCELL), visF = new Uint8Array(NCELL), shN = new Uint8Array(NCELL), shF = new Uint8Array(NCELL);
const runs = (A, n, t, vis, far = 0) => {
  const o = t * (NCELL + 1), fi_ = far ? TF[t * 2] : TY[t * 6], ic = far ? TF[t * 2 + 1] : TY[t * 6 + 1];
  let start = -1, end = -1;
  for (let c = 0; c <= NCELL; c++) {
    const a = TC[o + c], b = c < NCELL ? TC[o + c + 1] : a;
    if (c < NCELL && vis[c] && b > a) { if (start < 0) start = a; end = b; }
    else if (start >= 0 && (c === NCELL || b > a)) { if (n < MAXD) { A[n * 4] = fi_; A[n * 4 + 1] = ic; A[n * 4 + 2] = start; A[n * 4 + 3] = end - start; n++; } start = -1; }
  }
  return n;
};
// one joint into bucket k with halo h: from a template in plant space when o is the plant's offset into CH, else copied as it is
const cjOut = (k, A, j, o, h) => {
  const s = j * IS, w = cjFill[k]++ * IS;
  if (o < 0) { for (let c = 0; c < IS; c++) cjData[w + c] = A[s + c]; cjData[w + 8] = h; return; }
  const S = CH[o + 3], qx = CH[o + 4], qy = CH[o + 5], qz = CH[o + 6], qw = CH[o + 7], vx = A[s] * S, vy = A[s + 1] * S, vz = A[s + 2] * S;
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx), bx = A[s + 4], by = A[s + 5], bz = A[s + 6], bw = A[s + 7];
  cjData[w] = CH[o] + vx + qw * tx + qy * tz - qz * ty; cjData[w + 1] = CH[o + 1] + vy + qw * ty + qz * tx - qx * tz; cjData[w + 2] = CH[o + 2] + vz + qw * tz + qx * ty - qy * tx;
  cjData[w + 3] = A[s + 3] * S;
  cjData[w + 4] = qw * bx + qx * bw + qy * bz - qz * by; cjData[w + 5] = qw * by - qx * bz + qy * bw + qz * bx;
  cjData[w + 6] = qw * bz + qx * by - qy * bx + qz * bw; cjData[w + 7] = qw * bw - qx * bx - qy * by - qz * bz;
  cjData[w + 8] = h; cjData[w + 9] = A[s + 9]; cjData[w + 10] = A[s + 10]; cjData[w + 11] = CH[o + 9];
};
// of the n plants with tiers T, seen flags S and distances D, keep the cap nearest of tier t, the seen ones first,
// and move the rest down a tier; W is scratch. returns how far away the nearest seen plant that lost its place is
const capTier = (T, S, D, W, n, t, cap) => {
  let k = 0, c = 1e9;
  for (let p = 0; p < n; p++) { W[p] = 0; if (T[p] === t) k++; }
  if (k <= cap) return c;
  for (k = 0; k < cap; k++) {
    let b = -1;
    for (let p = 0; p < n; p++) if (T[p] === t && !W[p] && (b < 0 || D[p] + (S[p] ? 0 : 1e4) < D[b] + (S[b] ? 0 : 1e4))) b = p;
    W[b] = 1;
  }
  for (let p = 0; p < n; p++) if (T[p] === t && !W[p]) { T[p] = t + 1; if (S[p] && D[p] < c) c = D[p]; }
  return c;
};
// one over where the middle tier's cap cuts off, eased so the cutoff never jumps; plants near it hand their spines
// to the halo before they lose their place. 0 while the cap keeps every plant; it snaps after a jump, as the eye does
let chIc = 0;
// sort the cholla into tiers and buckets, and upload this frame's instances. keep reuses the last view's tiers,
// so both eyes in VR draw a plant the same way; a plant only this eye sees gets at most the far mesh
const listCholla = (shadows, keep) => {
  const cx = F[CX], cy = F[CY], cz = F[CZ];
  for (let p = 0; p < NCH; p++) {
    const o = p * CHOLLA_IS, x = CH[o], y = CH[o + 1], z = CH[o + 2], d = hypot(x - cx, y - cy, z - cz), px = d * VMPP;
    const seen = d < CH[o + 9] && boxIn(x - 1.6, y - 0.3, z - 1.6, x + 1.6, y + 3, z + 1.6);
    let t = px < 0.005 ? 0 : px < 0.014 ? 1 : px < 0.035 ? 2 : 3;
    if (keep) t = !seen ? -1 : chTier[p] < 0 ? max(t, 2) : chTier[p];
    // a shadow gains nothing from the tubercles
    else if (!seen) t = shadows && d < CH_SH ? max(t, 1) : -1;
    chTier[p] = t; chSeen[p] = seen ? 1 : 0; chD[p] = d;
  }
  if (!keep) { capTier(chTier, chSeen, chD, chWin, NCH, 0, CJ_CAP0); const c = capTier(chTier, chSeen, chD, chWin, NCH, 1, CJ_CAP1); chIc += ((c < 1e9 ? 1 / c : 0) - chIc) * (exSnap > 0 ? 1 : min(F[DT] * 6, 1)); }
  cjN.fill(0); cfN.fill(0);
  for (let p = 0; p < NCH; p++) {
    const t = chTier[p], tm = CH[p * CHOLLA_IS + 8];
    if (t < 0) continue;
    const j = !chSeen[p] ? 16 : t === 2 && chD[p] >= CH_SH ? 12 : t * 4;
    if (t >= 2) cfN[tm * 3 + (chSeen[p] ? (chD[p] < CH_SH ? 1 : 2) : 0)]++;
    if (t <= 1) for (let v = 0; v < CJ_NV; v++) cjN[j + v] += CJT_O[tm * 5 + v + 1] - CJT_O[tm * 5 + v];
    if (t <= 1 || (t === 2 && chSeen[p])) for (let v = 0; v < CJ_NV; v++) cjN[j + v] += CJF_O[p * 4 + v + 1] - CJF_O[p * 4 + v];
  }
  for (let k = 0, a = 0; k < 20; k++) { cjAt[k] = cjFill[k] = a; a += cjN[k]; }
  for (let k = 0, a = 0; k < CJ_NT * 3; k++) { cfAt[k] = cfFill[k] = a; a += cfN[k]; }
  for (let p = 0; p < NCH; p++) {
    const t = chTier[p];
    if (t < 0) continue;
    const o = p * CHOLLA_IS, tm = CH[o + 8], j = !chSeen[p] ? 16 : t === 2 && chD[p] >= CH_SH ? 12 : t * 4;
    // the spines thin out to the halo over the far end of the middle tier, or as a plant nears the cap's cutoff;
    // beyond it the halo is all there is
    const px = chD[p] * VMPP, hc = (chD[p] * chIc - 0.8) / 0.2;
    const h = t === 0 ? 0 : t === 1 ? min(max((px - 0.010) / 0.004, hc, 0), 1) : 1, hs = h * h * (3 - 2 * h);
    if (t >= 2) {
      const w = cfFill[tm * 3 + (chSeen[p] ? (chD[p] < CH_SH ? 1 : 2) : 0)]++ * IS;
      for (let c = 0; c < 8; c++) cfData[w + c] = CH[o + c];
      cfData[w + 8] = 1; cfData[w + 9] = 0; cfData[w + 10] = 1; cfData[w + 11] = CH[o + 9];
    }
    if (t <= 1) for (let v = 0; v < CJ_NV; v++) for (let i = CJT_O[tm * 5 + v]; i < CJT_O[tm * 5 + v + 1]; i++) cjOut(j + v, CJT, i, o, hs);
    if (t <= 1 || (t === 2 && chSeen[p])) for (let v = 0; v < CJ_NV; v++) for (let i = CJF_O[p * 4 + v]; i < CJF_O[p * 4 + v + 1]; i++) cjOut(j + v, CJF, i, -1, hs);
  }
  if (cjFill[19]) gpu.queue.writeBuffer(cjVB, 0, cjData, 0, cjFill[19] * IS);
  if (cfFill[CJ_NT * 3 - 1]) gpu.queue.writeBuffer(cfVB, 0, cfData, 0, cfFill[CJ_NT * 3 - 1] * IS);
};
// sort the joshua trees into tiers and buckets, and upload this frame's wood instances and rosette ids. keep works as
// for the cholla
const listJoshua = (shadows, keep) => {
  const cx = F[CX], cy = F[CY], cz = F[CZ];
  for (let p = 0; p < NJT; p++) {
    const o = p * JOSHUA_IS, x = JTD[o], y = JTD[o + 1], z = JTD[o + 2], S = JTD[o + 3], d = hypot(x - cx, y + 2.5 * S - cy, z - cz), px = d * VMPP;
    const bx = JT_BOX[JTD[o + 9] * 2] * S, seen = d < JTD[o + 11] && boxIn(x - bx, y - 0.5, z - bx, x + bx, y + JT_BOX[JTD[o + 9] * 2 + 1] * S, z + bx);
    // a tier changes only once the tree is 15% past its threshold, so a swaying head doesn't flip the leaf density
    let t = px < JT_PX[0] ? 0 : px < JT_PX[1] ? 1 : px < JT_PX[2] ? 2 : 3;
    const pr = jtRaw[p];
    if (pr >= 0 && pr !== t) t = pr < t ? (px > JT_PX[pr] * 1.15 ? t : pr) : (px < JT_PX[pr - 1] * 0.87 ? t : pr);
    jtRaw[p] = t;
    if (keep) t = !seen ? -1 : jtTier[p] < 0 ? max(t, 2) : jtTier[p];
    else if (!seen) t = shadows && d < JT_SH ? 2 : -1;
    jtTier[p] = t; jtSeen[p] = seen ? 1 : 0; jtD[p] = d;
  }
  if (!keep) { capTier(jtTier, jtSeen, jtD, jtWin, NJT, 0, JT_CAP0); capTier(jtTier, jtSeen, jtD, jtWin, NJT, 1, JT_CAP1); }
  jwN.fill(0); jlN.fill(0);
  for (let p = 0; p < NJT; p++) {
    const t = jtTier[p];
    if (t < 0) continue;
    const gr = !jtSeen[p] ? 0 : jtD[p] < JT_SHD ? 1 : 2;
    jwN[(min(t, 2) * JT_NV + JTD[p * JOSHUA_IS + 9]) * 3 + gr]++; jlN[t * 3 + gr] += JRO[p + 1] - JRO[p];
  }
  for (let k = 0, a = 0; k < JWB; k++) { jwAt[k] = jwFill[k] = a; a += jwN[k]; }
  for (let k = 0, a = 0; k < 12; k++) { jlAt[k] = jlFill[k] = a; a += jlN[k]; }
  for (let p = 0; p < NJT; p++) {
    const t = jtTier[p];
    if (t < 0) continue;
    const o = p * JOSHUA_IS, gr = !jtSeen[p] ? 0 : jtD[p] < JT_SHD ? 1 : 2, w = jwFill[(min(t, 2) * JT_NV + JTD[o + 9]) * 3 + gr]++ * IS;
    for (let c = 0; c < 8; c++) jwData[w + c] = JTD[o + c];
    jwData[w + 8] = JTD[o + 8]; jwData[w + 9] = 0; jwData[w + 10] = JTD[o + 10]; jwData[w + 11] = JTD[o + 11];
    for (let i = JRO[p], l = t * 3 + gr; i < JRO[p + 1]; i++) jlData[jlFill[l]++] = i;
  }
  if (jwFill[JWB - 1]) gpu.queue.writeBuffer(jwVB, 0, jwData, 0, jwFill[JWB - 1] * IS);
  if (jlFill[11]) gpu.queue.writeBuffer(jlVB, 0, jlData, 0, jlFill[11]);
};
const buildLists = (shadows, keep) => {
  const cx = F[CX], cz = F[CZ];
  for (let c = 0; c < NCELL; c++) {
    const x0 = W0 + (c % CN) * CS, z0 = W0 + (c >> 4) * CS, dx = max(x0 - cx, 0, cx - x0 - CS), dz = max(z0 - cz, 0, cz - z0 - CS), d = hypot(dx, dz);
    cellVis[c] = boxIn(x0 - 30, cellLo[c] - 4, z0 - 30, x0 + CS + 30, cellHi[c] + 50, z0 + CS + 30) ? 1 : 0;
    cellSh[c] = d < 100 ? 1 : 0;
    const near = d < NEAR_D ? 1 : 0;
    visN[c] = cellVis[c] & near; visF[c] = cellVis[c] & (1 - near); shN[c] = cellSh[c] & near; shF[c] = cellSh[c] & (1 - near);
    // terrain level of detail by distance
    CL[c] = cellVis[c] ? (d < 110 ? 0 : d < 300 ? 1 : d < 650 ? 2 : 3) : -1;
  }
  for (let i = 0; i < NFAR; i++) {
    const x0 = -8192 + (i % 8) * 2048, z0 = -8192 + (i >> 3) * 2048, d = hypot(max(x0 - cx, 0, cx - x0 - 2048), max(z0 - cz, 0, cz - z0 - 2048));
    CL[NCELL + i] = boxIn(x0, -60, z0, x0 + 2048, 420, z0 + 2048) ? (d < 1500 ? 1 : d < 4000 ? 2 : 3) : -1;
  }
  nBack = nBoth = nSB = nSN = 0;
  for (let t = 0; t < names.length; t++) {
    if (TY[t * 6 + 4]) nBack = runs(DL, nBack, t, cellVis);
    if (shadows && TY[t * 6 + 5] > 0 && TY[t * 6 + 4]) nSB = runs(DS, nSB, t, cellSh);
  }
  nBoth = nBack; nSN = nSB;
  for (let t = 0; t < names.length; t++) {
    if (TY[t * 6 + 4]) continue;
    const lod = TF[t * 2] >= 0;
    nBoth = lod ? runs(DL, runs(DL, nBoth, t, visN), t, visF, 1) : runs(DL, nBoth, t, cellVis);
    if (shadows && TY[t * 6 + 5] > 0) nSN = lod ? runs(DS, runs(DS, nSN, t, shN), t, shF, 1) : runs(DS, nSN, t, cellSh);
  }
  // animals: one run per kind, always drawn
  for (let j = 0; j < ANK.length + EGGS.length; j++) {
    const t = names.length + j;
    let n = nBoth++; DL[n * 4] = TY[t * 6]; DL[n * 4 + 1] = TY[t * 6 + 1]; DL[n * 4 + 2] = TY[t * 6 + 2]; DL[n * 4 + 3] = TY[t * 6 + 3];
    n = nSN++; DS[n * 4] = TY[t * 6]; DS[n * 4 + 1] = TY[t * 6 + 1]; DS[n * 4 + 2] = TY[t * 6 + 2]; DS[n * 4 + 3] = TY[t * 6 + 3];
  }
  listCholla(shadows, keep); listJoshua(shadows, keep);
};
const drawTerrain = (ps, shadow) => {
  ps.setVertexBuffer(1, chunkVB);
  for (let l = 0; l < 4; l++) {
    let bound = false;
    for (let far = 0; far < 2; far++) {
      if (shadow && far) break;
      let bg = false;
      for (let c = far ? NCELL : 0, e = far ? NCELL + NFAR : NCELL; c < e; c++) {
        if (CL[c] !== l || (shadow && !cellSh[c])) continue;
        if (!bound) { ps.setVertexBuffer(0, GRID[l].vb); ps.setIndexBuffer(GRID[l].ib, 'uint32'); bound = true; }
        if (!bg) { ps.setBindGroup(1, far ? bgTfar : bgTin); bg = true; }
        ps.drawIndexed(GRID[l].n, 1, 0, 0, c);
      }
    }
  }
};
// the cholla buckets. the shadow pass draws smooth joints in place of tubercled ones, plus the shadow-only plants,
// and leaves out far meshes and fallen joints beyond its reach. leaves instVB bound again
const drawCholla = (ps, shadow) => {
  ps.setVertexBuffer(1, cjVB);
  for (let k = 0; k < (shadow ? 20 : 16); k++) if (cjN[k] && !(shadow && k >= 12 && k < 16)) { const m = (shadow && k < 4 ? k + 4 : k) * 2; ps.drawIndexed(CJM[m + 1], cjN[k], CJM[m], 0, cjAt[k]); }
  ps.setVertexBuffer(1, cfVB);
  for (let t = 0; t < CJ_NT; t++) {
    const b = t * 3 + (shadow ? 0 : 1), n = cfN[b] + cfN[b + 1];
    if (n) ps.drawIndexed(CFM[t * 2 + 1], n, CFM[t * 2], 0, cfAt[b]);
  }
  ps.setVertexBuffer(1, instVB);
};
// the spines of the near two tiers, 8 or 3 to an areole; the shadow pass leaves out the plants nobody sees.
// the base vertex tells the shader the joint shape and density
const drawSpines = (ps) => {
  ps.setBindGroup(1, bgSpine); ps.setVertexBuffer(0, cjVB); ps.setIndexBuffer(spineIB, 'uint16');
  for (let k = 0; k < 8; k++) if (cjN[k]) ps.drawIndexed(CJA_N[k & 3] * (k < 4 ? 8 : 3) * 6, cjN[k], 0, (k < 4 ? k & 3 : 4 + (k & 3)) << 20, cjAt[k]);
};
// joshua wood on the mesh pipeline: the seen groups, or in the shadow pass the shadowing ones. leaves instVB bound again
const drawJoshua = (ps, shadow) => {
  ps.setVertexBuffer(1, jwVB);
  for (let k = 0; k < 3 * JT_NV; k++) { const b = k * 3 + (shadow ? 0 : 1), n = jwN[b] + jwN[b + 1]; if (n) ps.drawIndexed(JWM[k * 2 + 1], n, JWM[k * 2], 0, jwAt[b]); }
  ps.setVertexBuffer(1, instVB);
};
// the leaves, one draw per density; the base vertex tells the shader the density. a shadow gains nothing from the densest set
const drawLeaves = (ps, shadow) => {
  ps.setBindGroup(1, bgRos); ps.setVertexBuffer(0, jlVB); ps.setIndexBuffer(leafIB, 'uint16');
  for (let l = 0; l < 4; l++) { const b = l * 3 + (shadow ? 0 : 1), n = jlN[b] + jlN[b + 1], d = shadow ? max(l, 1) : l; if (n) ps.drawIndexed(JLF[d + 1] - JLF[d], n, JLF[d], d << 20, jlAt[b]); }
};
const drawRuns = (ps, A, a, b) => { for (let i = a; i < b; i++) ps.drawIndexed(A[i * 4 + 1], A[i * 4 + 3], A[i * 4], 0, A[i * 4 + 2]); };
const shadowPass = { colorAttachments: [], depthStencilAttachment: { view: shadowView, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' } };
const mainPass = { colorAttachments: [{ view: null, resolveTarget: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'discard' }], depthStencilAttachment: { view: null, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' } };
const postPass = { colorAttachments: [{ view: null, loadOp: 'clear', storeOp: 'store' }] };
// shadow map, then the scene, into `pass`; noSh reuses the shadow map already drawn this frame
const drawScene = (enc, pass, P, bg, bgSh, noSh) => {
  if (light && !noSh) {
    const ps = enc.beginRenderPass(shadowPass);
    ps.setBindGroup(0, bgSh);
    ps.setPipeline(shTerr); drawTerrain(ps, true);
    ps.setPipeline(shMesh); ps.setVertexBuffer(0, meshVB); ps.setVertexBuffer(1, instVB); ps.setIndexBuffer(meshIB, 'uint32'); drawRuns(ps, DS, 0, nSN); drawCholla(ps, true); drawJoshua(ps, true);
    ps.setPipeline(shLeaf); drawLeaves(ps, true);
    ps.setPipeline(shSpine); drawSpines(ps);
    ps.end();
  }
  const ps = enc.beginRenderPass(pass);
  ps.setBindGroup(0, bg);
  ps.setPipeline(P.terr); drawTerrain(ps, false);
  ps.setVertexBuffer(0, meshVB); ps.setVertexBuffer(1, instVB); ps.setIndexBuffer(meshIB, 'uint32');
  ps.setPipeline(P.back); drawRuns(ps, DL, 0, nBack); drawCholla(ps, false); drawJoshua(ps, false);
  ps.setPipeline(P.both); drawRuns(ps, DL, nBack, nBoth);
  ps.setPipeline(P.leaf); drawLeaves(ps, false);
  ps.setPipeline(P.sky); ps.draw(3);
  ps.setPipeline(P.star); ps.setVertexBuffer(0, starVB); ps.draw(4, NSTAR);
  ps.setPipeline(P.streak); ps.setVertexBuffer(0, streakVB); ps.draw(4, 4);
  // the spines blend over everything behind them, the sky and stars included, and write no depth
  ps.setPipeline(P.spine); drawSpines(ps);
  ps.setPipeline(P.glow); ps.setVertexBuffer(0, glowVB); ps.draw(4, light ? NDYN + NGLINT : NDYN);
  if (light) { ps.setPipeline(P.mote); ps.draw(4, 5000); }
  ps.end();
};

// ---- GPU timing ----
const qs = hasTS ? gpu.createQuerySet({ type: 'timestamp', count: 2 }) : null, qb = hasTS ? gpu.createBuffer({ size: 16, usage: BU.QUERY_RESOLVE | BU.COPY_SRC }) : null;
const qr = hasTS ? gpu.createBuffer({ size: 16, usage: BU.COPY_DST | BU.MAP_READ }) : null;
let qBusy = false;
const qDone = () => { const t = new BigInt64Array(qr.getMappedRange()); F[GPUMS] = Number(t[1] - t[0]) / 1e6; qr.unmap(); qBusy = false; onGpuTime(F[GPUMS]); };
let onGpuTime = (ms) => {};
if (hasTS) { shadowPass.timestampWrites = { querySet: qs, beginningOfPassWriteIndex: 0 }; postPass.timestampWrites = { querySet: qs, endOfPassWriteIndex: 1 }; }
const mainTS = hasTS ? { querySet: qs, beginningOfPassWriteIndex: 0 } : undefined;

// meter the resolved scene and adapt the eye to it; a snap jumps straight to the goal
const meter = (enc) => {
  EXU[0] = min(F[DT], 0.25); EXU[1] = exSnap > 0 ? 1 : 0; EXU[2] = EXPO; if (exSnap > 0) exSnap--;
  gpu.queue.writeBuffer(exU, 0, EXU);
  const cp = enc.beginComputePass(exPass);
  cp.setPipeline(histPipe); cp.setBindGroup(0, histBG); cp.dispatchWorkgroups(ceil(rw / 32), ceil(rh / 32));
  cp.setPipeline(adaptPipe); cp.setBindGroup(0, adaptBG); cp.dispatchWorkgroups(1); cp.end();
};
// blur the resolved scene down the glare chain and add it back up
const glare = (enc) => {
  for (let i = 0; i < GLN; i++) { const ps = enc.beginRenderPass(glDn[i]); ps.setPipeline(glDown); ps.setBindGroup(0, glDnBG[i]); ps.draw(3); ps.end(); }
  for (let i = GLN - 1; i > 0; i--) { const ps = enc.beginRenderPass(glUpP[i]); ps.setPipeline(glUp); ps.setBindGroup(0, glUpBG[i]); ps.draw(3); ps.end(); }
};

// ---- one frame of the normal view ----
let render = () => {
  resize();
  const cam = mode === 1;
  F[TANY] = cam ? (W / H >= 1.5 ? CAMT : CAMT * 1.5 / (W / H)) : FOVT;
  basis(CB, F[YAW], F[PIT]);
  setView(gMain, CB, rw, rh, F[TANY], 0, 0, F[SKYT], cam ? camHa() : 0, 1, 0);
  buildLists(light);
  const enc = gpu.createCommandEncoder();
  if (hasTS) mainPass.timestampWrites = light ? undefined : mainTS;
  drawScene(enc, mainPass, PMS, bgMain, bgShMain); glare(enc); meter(enc);
  PF[0] = cam ? camExposure() : EXPO; PF[1] = cam ? 1 : 0; PF[2] = (F[TIME] * 60) % 1000; PF[3] = cam ? camGrain() : 0;
  if (cam) camWB(PF, 4); PF[7] = rw / W; PF[8] = 0;
  gpu.queue.writeBuffer(postU, 0, PF);
  postPass.colorAttachments[0].view = ctx.getCurrentTexture().createView();
  const ps = enc.beginRenderPass(postPass); ps.setPipeline(postPipe); ps.setBindGroup(0, postBG); ps.draw(3); ps.end();
  const read = hasTS && !qBusy;
  if (read) { enc.resolveQuerySet(qs, 0, 2, qb, 0); enc.copyBufferToBuffer(qb, 0, qr, 0, 16); }
  gpu.queue.submit([enc.finish()]);
  if (read) { qBusy = true; qr.mapAsync(GPUMapMode.READ).then(qDone); }
};

// ---- viewpoints (keys 1-8) and the scripted flight ----
// position, look-at point, flashlight (0 off, 1 on, 2 ultraviolet, 3 red); heights are above the ground
const gy = (x, z, h) => groundH(x, z) + h;
const VIEW = [
  [0, 1.7, 7, 3, 21, -47, 0],           // the arch frames the galactic core
  [-34, 1.2, 42, -60, 75, -20, 0],      // lying back under the band
  [-17, 1.05, -24, -22.6, 0.3, -28.2, 1], // foxes, hares and kangaroo rats caught in the beam
  [PLACE.snag[0] + PERCH[0] + 1.3, 1.75, PLACE.snag[1] + PERCH[2] + 2.3, PLACE.snag[0] + PERCH[0], PERCH[1] + 0.22, PLACE.snag[1] + PERCH[2], 1],   // the owl on its snag
  [...slotAt(0.405).flatMap((v, i) => (i ? [1.8, v] : [v])), ...slotAt(0.47).flatMap((v, i) => (i ? [9, v] : [v])), 1],     // inside the slot canyon
  [9, 0.5, -17, 9.9, 0.02, -18.4, 2],   // scorpions under ultraviolet
  [PLACE.truck[0] - 4, 1.6, PLACE.truck[1] + 6, PLACE.truck[0], 0.8, PLACE.truck[1], 1],   // the old truck in its wash
  [PLACE.mill[0] + 3, 1.6, PLACE.mill[1] + 19, PLACE.mill[0], 7, PLACE.mill[1], 0],      // the windmill against the core
];
const goView = (i) => {
  const v = VIEW[i];
  F[CX] = v[0]; F[CZ] = v[2]; F[CY] = gy(v[0], v[2], v[1]);
  const dx = v[3] - v[0], dy = gy(v[3], v[5], v[4]) - F[CY], dz = v[5] - v[2];
  F[YAW] = F[LYAW] = atan2(-dx, -dz); F[PIT] = F[LPIT] = atan2(dy, hypot(dx, dz));
  F[VX] = F[VY] = F[VZ] = 0; vrC = 1; light = v[6] ? 1 : 0; lamp = v[6] > 1 ? v[6] - 1 : 0; exSnap = 2;
  stage(i);
};
// time, position, look-at for the flight; built once the ground is known
const FLY = [];
{ const P = (t, x, h, z, lx, lh, lz) => FLY.push(t, x, gy(x, z, h), z, lx, gy(lx, lz, lh), lz);
  P(0, 0, 1.7, 9, 3, 22, -47); P(4, 2, 2.5, -14, 4, 24, -60); P(8, 4, 7, -47, 0, 14, -130); P(11, -22, 5, -66, -52, 9, -30);
  P(14, -44, 3, -50, -52, 6, -30); P(17, -14, 3, -22, 60, 2, -30); P(20.5, 78, 4.5, -29, 126, 8, -33); P(23.5, slotAt(0)[0] - 14, 3.2, slotAt(0)[1] + 1, ...[slotAt(0.03)[0], 1.5, slotAt(0.03)[1]]);
  for (let i = 0; i <= 20; i++) { const s = 0.01 + i * 0.0255, p = slotAt(s), q = slotAt(s + 0.04); P(25.5 + i * 0.85, p[0], 1.7, p[1], q[0], 1.9 + (i > 17 ? (i - 17) * 6 : 0), q[1]); }
  const r = slotAt(0.53);
  P(45, r[0], 84, r[1], r[0] - 60, 70, r[1] + 80); P(48, 200, 62, 70, -130, 4, 150); P(51.5, -60, 16, 132, -130, 4, 150); P(54, -112, 7, 112, -92, 8, 76);
  P(56, -74, 5, 92, -92, 8.5, 76); P(58.2, 20, 3, 74, PLACE.truck[0], 0.8, PLACE.truck[1]); P(60, 30, 2, 40, 3, 20, -47); }
const FLYT = 60, NF = FLY.length / 7, P6 = new Float64Array(6);
const flyAt = (t) => {
  let i = 0; while (i < NF - 2 && FLY[(i + 1) * 7] <= t) i++;
  const t0 = FLY[i * 7], t1 = FLY[(i + 1) * 7], u = clamp((t - t0) / (t1 - t0), 0, 1), a = max(i - 1, 0) * 7, b = i * 7, c = (i + 1) * 7, d = min(i + 2, NF - 1) * 7;
  // Catmull-Rom with tangents scaled for uneven key times
  const ka = (t1 - t0) / max(t1 - FLY[a], 1e-3), kd = (t1 - t0) / max(FLY[d] - t0, 1e-3), u2 = u * u, u3 = u2 * u;
  for (let k = 0; k < 6; k++) {
    const p0 = FLY[a + 1 + k], p1 = FLY[b + 1 + k], p2 = FLY[c + 1 + k], p3 = FLY[d + 1 + k], m1 = (p2 - p0) * ka, m2 = (p3 - p1) * kd;
    P6[k] = (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2;
  }
  F[CX] = P6[0]; F[CY] = max(P6[1], groundH(P6[0], P6[2]) + 0.5); F[CZ] = P6[2];
  const dx = P6[3] - P6[0], dy = P6[4] - F[CY], dz = P6[5] - P6[2];
  F[YAW] = atan2(-dx, -dz); F[PIT] = atan2(dy, hypot(dx, dz));
  light = t > 10.5 && t < 46 ? 1 : 0; lamp = 0;
};

// ---- animals ----
// per animal: x, z, heading, state (0 pause, 1 walk, 2 stare, 3 flee), timer, target x, z, gait phase, hop height
const AS = 10, AD = new Float32Array(AN.length * AS);
AN.forEach((a, i) => { AD[i * AS] = a.home[0]; AD[i * AS + 1] = a.home[1]; AD[i * AS + 2] = rnd() * TAU; AD[i * AS + 4] = rnd() * 4; });
const owlPos = [PLACE.snag[0] + PERCH[0], groundH(PLACE.snag[0], PLACE.snag[1]) + PERCH[1] - 0.02, PLACE.snag[1] + PERCH[2]];
const OWL_EYE = [OWL.eye[0] * OWL.scale, (OWL.eye[1] - OWL.pivot[1]) * OWL.scale, (OWL.eye[2] + OWL.eye[3]) * OWL.scale];
let owlYaw = 0, nGlow = 0, scurry = (x, y, z, big) => {}, sting = (k) => {}, scare = () => {}, scareIn = () => -1e9, ufoSound = (x, y, z) => {}, beamSound = (x, y, z) => {}, eggSim = (dt) => {};
const eye = (x, y, z, size, col, kind, dx, dy, dz) => {
  if (nGlow >= NDYN) return; const o = nGlow++ * 12;
  dynGlow[o] = x; dynGlow[o + 1] = y; dynGlow[o + 2] = z; dynGlow[o + 3] = size; dynGlow[o + 4] = col[0]; dynGlow[o + 5] = col[1]; dynGlow[o + 6] = col[2]; dynGlow[o + 7] = kind; dynGlow[o + 8] = dx; dynGlow[o + 9] = dy; dynGlow[o + 10] = dz;
};
const COY = [[-70, -95], [88, 20], [-25, 120], [95, -110]], COYC = [0.7, 1, 0.45], OWLC = [1, 0.5, 0.14], MOTHC = [0.9, 0.86, 0.75];
const lit = (x, y, z, range) => {
  if (!light) return false;
  const dx = x - GF[O_LP], dy = y - GF[O_LP + 1], dz = z - GF[O_LP + 2], d = hypot(dx, dy, dz);
  return d < range && (dx * GF[O_LD] + dy * GF[O_LD + 1] + dz * GF[O_LD + 2]) / d > 0.955;
};
const simulate = (dt) => {
  nGlow = 0;
  const cx = F[CX], cy = F[CY], cz = F[CZ];
  for (let i = 0; i < AN.length; i++) {
    const o = i * AS, K = AN[i].kind; let x = AD[o], z = AD[o + 1], hd = AD[o + 2], st = AD[o + 3];
    const gyv = groundH(x, z), dcx = cx - x, dcz = cz - z, dc = hypot(dcx, dcz, cy - gyv);
    AD[o + 4] -= dt;
    if (K.flee && dc < K.flee && st !== 3) {
      // run from whoever is too close
      st = 3; AD[o + 4] = rr(2.5, 4.5); const a = atan2(-dcx, -dcz) + rr(-0.7, 0.7); AD[o + 5] = x + sin(a) * 30; AD[o + 6] = z + cos(a) * 30;
      scurry(x, gyv, z, K.speed > 3);
    } else if (st < 2 && K.eye && lit(x, gyv + 0.2, z, 48)) { st = 2; AD[o + 4] = rr(2.5, 6); }
    else if (AD[o + 4] <= 0) {
      if (st === 0) {
        st = 1; AD[o + 4] = rr(2, 8); const a = rnd() * TAU, d = rr(3, 12), tx = AN[i].home[0] * 0.3 + x * 0.7 + sin(a) * d, tz = AN[i].home[1] * 0.3 + z * 0.7 + cos(a) * d;
        if (maskAt(tx, tz, 1) < 0.1 && hypot(tx - cx, tz - cz) > (K.flee || 0) + 2) { AD[o + 5] = tx; AD[o + 6] = tz; } else st = 0;
      } else { st = 0; AD[o + 4] = rr(K.pause[0], K.pause[1]); }
    }
    let sp = 0, want = hd;
    if (st === 1 || st === 3) {
      const tx = AD[o + 5] - x, tz = AD[o + 6] - z, d = hypot(tx, tz);
      if (d < 0.4) { st = 0; AD[o + 4] = rr(K.pause[0], K.pause[1]); }
      else { want = atan2(tx, tz); sp = K.speed * (st === 3 ? 2.3 : 1); }
    } else if (st === 2) want = atan2(dcx, dcz);
    let dh = want - hd; dh -= round(dh / TAU) * TAU; hd += clamp(dh, -dt * (st === 2 ? 4 : 7), dt * (st === 2 ? 4 : 7));
    if (sp > 0) {
      const nx = x + sin(hd) * sp * dt, nz = z + cos(hd) * sp * dt;
      if (maskAt(nx, nz, 1) < 0.25) { x = nx; z = nz; AD[o + 7] += sp * dt * (K.speed > 4 ? 5 : K.speed < 1 ? 60 : 14); } else { st = 0; AD[o + 4] = 1; }
    }
    AD[o] = x; AD[o + 1] = z; AD[o + 2] = hd; AD[o + 3] = st;
    const hop = sp > 0 && K.tint ? abs(sin(AD[o + 7] * (K.tint === 1 ? 0.5 : 1))) * (K.tint === 1 ? 0.16 : 0.035) : 0, y = groundH(x, z) + hop, q = i * IS;
    animData[q] = x; animData[q + 1] = y; animData[q + 2] = z; animData[q + 3] = K.eye ? 1 : 1.7;
    animData[q + 4] = 0; animData[q + 5] = sin(hd / 2); animData[q + 6] = 0; animData[q + 7] = cos(hd / 2);
    animData[q + 8] = i * 0.37; animData[q + 9] = K.tint === 0 ? AD[o + 7] : 0; animData[q + 10] = K.tint || 0; animData[q + 11] = 260;
    if (K.eye && dc < 90) {
      const s = sin(hd), c = cos(hd), e = K.eye;
      for (let m = -1; m <= 1; m += 2) eye(x + c * e[0] * m + s * e[2], y + e[1], z - s * e[0] * m + c * e[2], K.es, K.col, 0, c * K.side * m + s, 0.15, -s * K.side * m + c);
    }
  }
  // the owl turns its head to whoever is looking, and coyotes watch from a distance
  const want = atan2(cx - owlPos[0], cz - owlPos[2]); owlYaw += clamp(clamp(want, -OWL.turn, OWL.turn) - owlYaw, -dt * 1.5, dt * 1.5);
  const os = sin(owlYaw), oc = cos(owlYaw), nx = OWL.pivot[2] * OWL.scale;
  for (let m = -1; m <= 1; m += 2) eye(owlPos[0] + oc * OWL_EYE[0] * m + os * (OWL_EYE[2] - nx), owlPos[1] + OWL.pivot[1] * OWL.scale - 0.03 + OWL_EYE[1], owlPos[2] + nx - os * OWL_EYE[0] * m + oc * (OWL_EYE[2] - nx), 0.05, OWLC, 0, os, 0, oc);
  for (let i = 0; i < COY.length; i++) {
    const x = COY[i][0], z = COY[i][1], dx = cx - x, dz = cz - z, d = hypot(dx, dz) || 1, y = groundH(x, z) + 0.55 + 0.05 * sin(F[TIME] * 0.3 + i);
    if (d < 38) { const a = atan2(-dx, -dz) + rr(-1, 1); COY[i][0] = clamp(x + sin(a) * 90, -400, 400); COY[i][1] = clamp(z + cos(a) * 90, -400, 400); }
    for (let m = -1; m <= 1; m += 2) eye(x + (dz / d) * 0.035 * m, y, z - (dx / d) * 0.035 * m, 0.08, COYC, 0, dx / d, 0, dz / d);
  }
  // moths come to the light, but hardly see red
  for (let i = 0; i < (lamp === 2 ? 0 : 12); i++) {
    const t = F[TIME] * (0.7 + i * 0.07) + i * 9, r = 0.25 + 0.5 * h3(i, 1, 1), a = 1.3 + 2.6 * h3(i, 2, 2) + 0.5 * sin(t * 0.6);
    const u = cos(t * 2.1) * r + 0.2 * sin(t * 5.3), v = sin(t * 1.7) * r * 0.8 + 0.15 * sin(t * 6.1);
    eye(GF[O_LP] + LB[6] * a + LB[0] * u + LB[3] * v, GF[O_LP + 1] + LB[7] * a + LB[1] * u + LB[4] * v, GF[O_LP + 2] + LB[8] * a + LB[2] * u + LB[5] * v, 0.008, MOTHC, 2, i * 0.13, 0, 0);
  }
  eggSim(dt);
  for (let o = nGlow * 12; o < NDYN * 12; o += 12) dynGlow[o + 1] = -1e6;
  gpu.queue.writeBuffer(instVB, nStatic * IS * 4, animData); gpu.queue.writeBuffer(glowVB, 0, dynGlow);
};
// the owl's body is static; its head turns on the neck to follow owlYaw
const owlAt = (() => { const t = names.indexOf('owlhead'); return TY[t * 6 + 2]; })(), owlQ = new Float32Array(4);
const turnOwl = () => { owlQ[1] = sin(owlYaw / 2); owlQ[3] = cos(owlYaw / 2); gpu.queue.writeBuffer(instVB, (owlAt * IS + 4) * 4, owlQ); };
// put animals where a viewpoint expects them
const stage = (v) => {
  const setA = (k, n, x, z) => { let i = AN.findIndex((a) => a.k === k) + n; AD[i * AS] = x; AD[i * AS + 1] = z; AD[i * AS + 3] = 2; AD[i * AS + 4] = 30; AD[i * AS + 2] = atan2(F[CX] - x, F[CZ] - z); AN[i].home = [x, z]; };
  if (v === 2) { setA('fox', 0, -21.9, -26.6); setA('fox', 1, -23.6, -31); setA('hare', 0, -24.4, -26.6); setA('hare', 1, -26.4, -31.4); setA('rat', 0, -19.5, -26.7); setA('rat', 1, -20.6, -26.5); }
  if (v === 3) { owlYaw = clamp(atan2(F[CX] - owlPos[0], F[CZ] - owlPos[2]), -OWL.turn, OWL.turn); setA('rat', 2, PLACE.snag[0] - 1.4, PLACE.snag[1] + 1.6); setA('rat', 3, PLACE.snag[0] + 0.9, PLACE.snag[1] + 2.2); setA('fox', 2, PLACE.snag[0] + 3.5, PLACE.snag[1] - 4); }
  if (v === 5) for (let n = 0; n < 5; n++) { const i = AN.findIndex((a) => a.k === 'scorp') + n, x = 9.3 + [0.5, -0.2, 0.9, 0.25, 1.3][n], z = -18 - [0.3, 0.75, 0.9, 1.5, 0.1][n]; AD[i * AS] = x; AD[i * AS + 1] = z; AD[i * AS + 2] = n * 1.9; AD[i * AS + 4] = 9; AD[i * AS + 3] = 0; AN[i].home = [x, z]; }
};

// ---- movement: the ground and rock walls are solid, everything else you pass through ----
const SLN = 176, SLC = new Float32Array((SLN + 1) * 2); for (let i = 0; i <= SLN; i++) SLC.set(slotAt(i / SLN), i * 2);
const KEYS = { KeyW: 0, KeyS: 1, KeyA: 2, KeyD: 3, KeyE: 4, KeyQ: 5, ShiftLeft: 6, ShiftRight: 6, ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3 }, key = new Uint8Array(8);
const move = (dt) => {
  F[YAW] -= F[MXA] * 0.0022 * (mode === 1 ? 0.8 : 1); F[PIT] = clamp(F[PIT] - F[MYA] * 0.0022, -1.5, 1.5); F[MXA] = F[MYA] = 0;
  // keys, plus the VR thumbsticks
  const sp = key[6] || F[AXB] ? 30 : 5.5, f = clamp(key[0] - key[1] + F[AXF], -1, 1), s = clamp(key[3] - key[2] + F[AXS], -1, 1), u = clamp(key[4] - key[5] + F[AXU], -1, 1);
  const cp = cos(F[PIT]), fx = -sin(F[YAW]) * cp, fy = sin(F[PIT]), fz = -cos(F[YAW]) * cp, rx = cos(F[YAW]), rz = -sin(F[YAW]);
  const k = 1 - exp(-dt * 6);
  F[VX] += ((fx * f + rx * s) * sp - F[VX]) * k; F[VY] += ((fy * f + u) * sp - F[VY]) * k; F[VZ] += ((fz * f + rz * s) * sp - F[VZ]) * k;
  // step in pieces short enough not to tunnel through thin walls
  const n = ceil(hypot(F[VX], F[VZ]) * dt / 0.4) || 1, h = dt / n, R = 0.45;
  for (let i = 0; i < n; i++) {
    const y = F[CY] + F[VY] * h; let x = F[CX] + F[VX] * h, z = F[CZ] + F[VZ] * h;
    // gentle slopes lift the camera; anything steeper is a wall to slide along
    const lift = hypot(F[VX], F[VZ]) * h * 1.2 + 0.02;
    if (groundH(x, z) + R > y + lift) {
      if (groundH(x, F[CZ]) + R <= y + lift) { z = F[CZ]; F[VZ] *= 0.5; } else if (groundH(F[CX], z) + R <= y + lift) { x = F[CX]; F[VX] *= 0.5; } else { x = F[CX]; z = F[CZ]; F[VX] *= 0.5; F[VZ] *= 0.5; }
    }
    F[CX] = x; F[CZ] = z; F[CY] = max(y, groundH(x, z) + R);
  }
  // the slot canyon's curved walls are a mesh, so they get their own test: stay within the wall's half-width
  if (F[CX] > 118 && F[CX] < 462 && F[CZ] > -85 && F[CZ] < 5 && maskAt(F[CX], F[CZ], 3) > 0.5) {
    let best = 1e9, bi = 0, bt = 0;
    for (let i = 0; i < SLN; i++) {
      const ax = SLC[i * 2], az = SLC[i * 2 + 1], dx = SLC[i * 2 + 2] - ax, dz = SLC[i * 2 + 3] - az, t = clamp(((F[CX] - ax) * dx + (F[CZ] - az) * dz) / (dx * dx + dz * dz), 0, 1), d = hypot(F[CX] - ax - dx * t, F[CZ] - az - dz * t);
      if (d < best) { best = d; bi = i; bt = t; }
    }
    const ax = SLC[bi * 2], az = SLC[bi * 2 + 1], dx = SLC[bi * 2 + 2] - ax, dz = SLC[bi * 2 + 3] - az, bx = ax + dx * bt, bz = az + dz * bt, s = (bi + bt) / SLN;
    const side = (F[CX] - bx) * -dz + (F[CZ] - bz) * dx > 0 ? 1 : -1, fl = groundH(bx, bz);
    // the same smoothed wall height the mesh is built from
    const rc = min(s * SLOT_NC, SLOT_NC - 1e-3), ri = floor(rc), ro = side > 0 ? SLOT_NC + 1 : 0;
    const Hh = mix(SLOT_RIM[ro + ri], SLOT_RIM[ro + ri + 1], rc - ri), h = F[CY] - fl;
    if (h < Hh + 0.3) { const lim = max(slotHW(s, h, side, Hh) - 0.45, 0.2); if (best > lim) { F[CX] = bx + (F[CX] - bx) * lim / best; F[CZ] = bz + (F[CZ] - bz) * lim / best; } }
  }
  const r = hypot(F[CX], F[CZ]); if (r > 480) { F[CX] *= 480 / r; F[CZ] *= 480 / r; }
  F[CY] = min(F[CY], 260);
};

// ---- the frame loop ----
let tune = 0, fpsN = 0;
// clocks and wind for a frame at time `now`; returns the real frame time in ms
const advance = (now) => {
  const dtr = now - F[LAST]; F[LAST] = now;
  const dt = min(dtr / 1000, 0.1); F[DT] = dt; F[TIME] += dt; F[SKYT] += dt;
  F[EMA] += (dtr - F[EMA]) * 0.05;
  // wind: slow gusts shared by the plants, the windmill and the sound
  F[GUST] = clamp(0.35 + 0.4 * sin(F[TIME] * 0.11) + 0.3 * sin(F[TIME] * 0.047 + 2) + 0.15 * sin(F[TIME] * 0.31 + 1), 0, 1);
  F[WINDT] += dt * (0.5 + F[GUST]); F[WHEEL] += dt * wheelRate(F[GUST]);
  return dtr;
};
// resolution follows the frame time (never during a benchmark); a headset gets a tighter budget
const tuneRes = (dtr) => {
  if (bench || fixedSize || (tune += dtr) <= 700) return;
  tune = 0; const ms = hasTS && F[GPUMS] > 0 ? F[GPUMS] : F[EMA] - 4;
  if (ms > (vrOn ? 10 : 15) && rscale > 0.5) rscale = max(0.5, rscale * 0.9); else if (hasTS && ms < (vrOn ? 6 : 8) && rscale < 1) rscale = min(1, rscale * 1.06);
};
const frame = (now) => {
  if (vrOn) return;
  requestAnimationFrame(frame);
  const dtr = advance(now), dt = F[DT];
  if (mode < 2) {
    if (flying) { F[FLT] += dt; flyAt(F[FLT]); F[LYAW] = F[YAW]; F[LPIT] = F[PIT]; if (F[FLT] >= FLYT) endFlight(); }
    else if (!menu) move(dt);
    // the flashlight follows the view with a little lag, like a hand
    if (!flying) { let d = F[YAW] - F[LYAW]; d -= round(d / TAU) * TAU; const k = 1 - exp(-dt * 14); F[LYAW] += d * k; F[LPIT] += (F[PIT] - F[LPIT]) * k; }
  } else if (mode === 2) { F[LYAW] -= F[MXA] * 0.0022; F[LPIT] = clamp(F[LPIT] - F[MYA] * 0.0022, -1.5, 1.5); F[MXA] = F[MYA] = 0; }
  simulate(dt); turnOwl();
  if (mode === 2) exposeStep(); else if (mode < 2) render();
  onFrame(dtr);
  tuneRes(dtr);
};
// power source from the battery status api, where the browser has it; chrome may cap frame rate on battery
let batt = null;
navigator.getBattery?.().then((b) => { batt = b; }, () => {});
const powerStr = () => !batt ? 'power unknown' : batt.charging ? 'on AC power' : `on battery ${round(batt.level * 100)}%`;
// the stats overlay updates from a timer, outside the frame loop
setInterval(() => { if (hud) hudEl.textContent = `${(1000 / F[EMA]).toFixed(0)} fps   frame ${F[EMA].toFixed(1)} ms   GPU ${hasTS ? F[GPUMS].toFixed(2) + ' ms' : 'n/a'}\n${rw}x${rh}  ${(TRIS / 1e6).toFixed(2)}M triangles in meshes  draws ${nBoth}\n${powerStr()}`; }, 400);
let onFrame = (dtr) => {};
const endFlight = () => { flying = 0; if (bench) { bench = false; benchDone(); } };
let benchDone = () => {};
