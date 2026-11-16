// the frame: gpu culling, flashlight shadow map, g-buffer, ambient occlusion, sky light, joshua tree leaves, deferred lighting, stars and cholla spines, temporal upscaling to the output,
// presentation and auto exposure. everything is allocated up front; frame() only writes uniforms and
// records the same passes every time.
import { WORLD, NSLOT, SPINE0, LEAF0, GRASS0 } from './world.js';
import { areoleTable } from './cholla.js';
import { createScaleControl, taaPhases } from './resolution.js';
import { SKY_T0, skyRotation, buildStars, STAR_FLOATS, setStreaks, NSTREAK, STREAK_FLOATS, pixelSolidAngle, cubeLod } from './sky.js';
import { halton, perspectiveRevInf, perspective01, lookDir, mul4, inv4, frustumPlanes, clamp, ceil, round, sqrt, tan, min, max } from './math.js';

const U = GPUBufferUsage, T = GPUTextureUsage;

// float offsets of the Frame struct in common.wgsl
const O = { viewProj: 0, viewProjNoJit: 16, prevViewProj: 32, invViewProj: 48, lightViewProj: 64, camPos: 80, lightPos: 84, lightDir: 88, lightColor: 92, planes: 96, lplanes: 120, inSize: 144, outSize: 148, jitter: 152, params: 156, params2: 160, skyRot: 164, sky: 176, skyB: 180 };
const FRAME_FLOATS = 184;

// adapting eye: key value of the average scene luminance and the dimmest luminance it adapts to, cd/m2
const EXPO_KEY = 0.18, MIN_ADAPT = 0.0015;
// a white led flashlight, unit luminance colour and peak intensity in candela
const LIGHT_RGB = [1.0, 0.95, 0.88], LIGHT_CD = 3000;
// display peak in units of sdr white when the canvas is hdr
const HDR_PEAK = 4;

export async function createRenderer(gpu, canvas, loadShader) {
  const { device, tier } = gpu;
  const ts = gpu.has('timestamp-query');
  const mod = async (name) => device.createShaderModule({ label: name, code: await loadShader(name) });
  const [mGen, mCull, mG, mShadow, mLight, mTaa, mPresent, mExpo, mAo, mSkyBake, mSkyMip, mSkySh, mStars, mSpines, mLeaves, mTufts] = await Promise.all(
    ['terrain-gen.wgsl', 'cull.wgsl', 'gbuffer.wgsl', 'shadow.wgsl', 'light.wgsl', 'taa.wgsl', 'present.wgsl', 'exposure.wgsl', 'gtao.wgsl',
      'sky-bake.wgsl', 'sky-mip.wgsl', 'sky-sh.wgsl', 'stars.wgsl', 'spines.wgsl', 'leaves.wgsl', 'tufts.wgsl'].map(mod));

  // height map, baked on the gpu and read back for collision and placement
  const hres = WORLD.hres;
  const hmap = device.createTexture({ size: [hres, hres], format: 'r32float', usage: T.STORAGE_BINDING | T.TEXTURE_BINDING | T.COPY_SRC });
  const H = await (async () => {
    const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: mGen, entryPoint: 'main' } });
    const rb = device.createBuffer({ size: hres * hres * 4, usage: U.MAP_READ | U.COPY_DST });
    const enc = device.createCommandEncoder();
    const p = enc.beginComputePass();
    p.setPipeline(pipe);
    p.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: hmap.createView() }] }));
    p.dispatchWorkgroups(hres / 8, hres / 8);
    p.end();
    enc.copyTextureToBuffer({ texture: hmap }, { buffer: rb, bytesPerRow: hres * 4 }, [hres, hres]);
    device.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ);
    const h = new Float32Array(rb.getMappedRange().slice(0));
    rb.unmap(); rb.destroy();
    return h;
  })();

  // the milky way, baked once into a sky-space cube with a full mip chain
  const skySize = tier.skySize, skyMips = Math.log2(skySize) + 1;
  const skyTex = device.createTexture({ size: [skySize, skySize, 6], format: 'rgba16float', mipLevelCount: skyMips, usage: T.STORAGE_BINDING | T.TEXTURE_BINDING });
  await (async () => {
    const [bake, mip] = await Promise.all([
      device.createComputePipelineAsync({ layout: 'auto', compute: { module: mSkyBake, entryPoint: 'main' } }),
      device.createComputePipelineAsync({ layout: 'auto', compute: { module: mSkyMip, entryPoint: 'main' } }),
    ]);
    const level = (l) => skyTex.createView({ dimension: '2d-array', baseMipLevel: l, mipLevelCount: 1 });
    const enc = device.createCommandEncoder();
    let p = enc.beginComputePass();
    p.setPipeline(bake);
    p.setBindGroup(0, device.createBindGroup({ layout: bake.getBindGroupLayout(0), entries: [{ binding: 0, resource: level(0) }] }));
    p.dispatchWorkgroups(skySize / 8, skySize / 8, 6);
    p.end();
    for (let l = 1; l < skyMips; l++) {
      p = enc.beginComputePass();
      p.setPipeline(mip);
      p.setBindGroup(0, device.createBindGroup({ layout: mip.getBindGroupLayout(0), entries: [{ binding: 0, resource: level(l - 1) }, { binding: 1, resource: level(l) }] }));
      const n = max(1, skySize >> l);
      p.dispatchWorkgroups(ceil(n / 8), ceil(n / 8), 6);
      p.end();
    }
    device.queue.submit([enc.finish()]);
  })();
  const skyView = skyTex.createView({ dimension: 'cube' });
  const skySmp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  // sky light as nine spherical harmonics, rebuilt every frame on the gpu
  const shBuf = device.createBuffer({ size: 9 * 16, usage: U.STORAGE });
  // the bright stars, and the meteors and satellites written every frame
  const starData = buildStars();
  const nStars = starData.length / STAR_FLOATS;
  const starBuf = device.createBuffer({ size: starData.byteLength, usage: U.STORAGE | U.COPY_DST });
  device.queue.writeBuffer(starBuf, 0, starData);
  const streakF = new Float32Array(NSTREAK * STREAK_FLOATS);
  const streakBuf = device.createBuffer({ size: streakF.byteLength, usage: U.STORAGE | U.COPY_DST });
  // where every cholla joint shape grows its spines
  const areoleData = areoleTable();
  const areoleBuf = device.createBuffer({ size: areoleData.byteLength, usage: U.STORAGE | U.COPY_DST });
  device.queue.writeBuffer(areoleBuf, 0, areoleData);

  const r = { H, gpu, scale: tier.maxScale, gpuMs: 0, cpuMs: 0, inW: 0, inH: 0, outW: 0, outH: 0, frameNo: 0, fixedScale: 0, onGpuTime: null };

  // per-frame uniforms
  const F = new Float32Array(FRAME_FLOATS);
  const frameBuf = device.createBuffer({ size: FRAME_FLOATS * 4, usage: U.UNIFORM | U.COPY_DST });
  // exposure state: this frame, last frame, average luminance
  const expoBuf = device.createBuffer({ size: 16, usage: U.STORAGE | U.COPY_DST });
  device.queue.writeBuffer(expoBuf, 0, new Float32Array([EXPO_KEY / MIN_ADAPT, EXPO_KEY / MIN_ADAPT, MIN_ADAPT, 0]));
  const histBuf = device.createBuffer({ size: 256 * 4, usage: U.STORAGE });

  const linear = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const cmpSampler = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
  const shadowMap = device.createTexture({ size: [tier.shadowSize, tier.shadowSize], format: 'depth32float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });

  // pipelines
  const instLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', hasDynamicOffset: true } },
      { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    ],
  });
  const instPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [instLayout] });
  const vbLayout = [{ arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }] }];
  const prim = { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' };
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, VX = GPUShaderStage.VERTEX;
  const spineEntries = [
    { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
    { binding: 1, visibility: VX, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: VX, buffer: { type: 'read-only-storage', hasDynamicOffset: true } },
    { binding: 3, visibility: VX, buffer: { type: 'read-only-storage' } },
  ];
  const spineShadowLayout = device.createBindGroupLayout({ entries: spineEntries });
  const spineLayout = device.createBindGroupLayout({ entries: [...spineEntries,
    { binding: 4, visibility: VX, buffer: { type: 'read-only-storage' } },
    { binding: 5, visibility: VX, texture: { sampleType: 'depth' } },
    { binding: 6, visibility: VX, sampler: { type: 'comparison' } },
    { binding: 7, visibility: VX, buffer: { type: 'read-only-storage' } }] });
  const spineConst = { SHADOW_SIZE: tier.shadowSize };
  const leafLayout = device.createBindGroupLayout({ entries: spineEntries.slice(0, 3) });
  const leafPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [leafLayout] });
  const leafPrim = { topology: 'triangle-list', cullMode: 'none' };

  const r2 = await Promise.all([
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mCull, entryPoint: 'main', constants: { CAP: 64 } } }),
    device.createRenderPipelineAsync({
      layout: instPipeLayout, primitive: prim,
      vertex: { module: mG, entryPoint: 'vs', buffers: vbLayout },
      fragment: { module: mG, entryPoint: 'fs', targets: [{ format: 'rgba8unorm-srgb' }, { format: 'rgba16float' }, { format: 'rg16float' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
    }),
    device.createRenderPipelineAsync({
      layout: instPipeLayout, primitive: prim,
      vertex: { module: mShadow, entryPoint: 'vs', buffers: vbLayout },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
    }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mLight, entryPoint: 'main', constants: { DEBUG_AO: new URLSearchParams(location.search).get('debug') === 'ao' } } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mTaa, entryPoint: 'main' } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mExpo, entryPoint: 'histogram' } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mExpo, entryPoint: 'adapt' } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mAo, entryPoint: 'main', constants: { SLICES: tier.aoSlices, STEPS: tier.aoSteps } } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: mSkySh, entryPoint: 'main' } }),
    ...['Star', 'Streak'].map((n) => device.createRenderPipelineAsync({
      layout: 'auto', primitive: { topology: 'triangle-strip' },
      vertex: { module: mStars, entryPoint: 'vs' + n },
      fragment: { module: mStars, entryPoint: 'fs' + n, targets: [{ format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' },
    })),
    // spines: premultiplied over the lit frame, in front of the g-buffer depth without writing it
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [spineLayout] }), primitive: { topology: 'triangle-list' },
      vertex: { module: mSpines, entryPoint: 'vs', constants: spineConst },
      fragment: { module: mSpines, entryPoint: 'fs', constants: spineConst, targets: [{ format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater' },
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [spineShadowLayout] }), primitive: { topology: 'triangle-list' },
      vertex: { module: mSpines, entryPoint: 'vsShadow', constants: spineConst },
      fragment: { module: mSpines, entryPoint: 'fsShadow', constants: spineConst, targets: [] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
    }),
    // leaves: two-sided blades into the g-buffer and the shadow map
    device.createRenderPipelineAsync({
      layout: leafPipeLayout, primitive: leafPrim,
      vertex: { module: mLeaves, entryPoint: 'vs', constants: spineConst },
      fragment: { module: mLeaves, entryPoint: 'fs', constants: spineConst, targets: [{ format: 'rgba8unorm-srgb' }, { format: 'rgba16float' }, { format: 'rg16float' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
    }),
    device.createRenderPipelineAsync({
      layout: leafPipeLayout, primitive: leafPrim,
      vertex: { module: mLeaves, entryPoint: 'vsShadow', constants: spineConst },
      fragment: { module: mLeaves, entryPoint: 'fsShadow', constants: spineConst, targets: [] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
    }),
    // grass and brush tufts: the same as the leaves
    device.createRenderPipelineAsync({
      layout: leafPipeLayout, primitive: leafPrim,
      vertex: { module: mTufts, entryPoint: 'vs', constants: spineConst },
      fragment: { module: mTufts, entryPoint: 'fs', constants: spineConst, targets: [{ format: 'rgba8unorm-srgb' }, { format: 'rgba16float' }, { format: 'rg16float' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
    }),
    device.createRenderPipelineAsync({
      layout: leafPipeLayout, primitive: leafPrim,
      vertex: { module: mTufts, entryPoint: 'vsShadow', constants: spineConst },
      fragment: { module: mTufts, entryPoint: 'fsShadow', constants: spineConst, targets: [] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
    }),
  ]);
  const [, gPipe, shadowPipe, lightPipe, taaPipe, histPipe, adaptPipe, aoPipe, shPipe, starPipe, streakPipe, spinePipe, spineShadowPipe, leafPipe, leafShadowPipe, tuftPipe, tuftShadowPipe] = r2;
  const shBG = device.createBindGroup({ layout: shPipe.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: skyView }, { binding: 2, resource: skySmp }, { binding: 3, resource: { buffer: shBuf } }] });
  const starBG = device.createBindGroup({ layout: starPipe.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: { buffer: starBuf } }, { binding: 2, resource: { buffer: expoBuf } }] });
  const streakBG = device.createBindGroup({ layout: streakPipe.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: frameBuf } }, { binding: 2, resource: { buffer: expoBuf } }, { binding: 3, resource: { buffer: streakBuf } }] });
  let cullPipe = r2[0];

  // the present pipeline depends on the canvas format, which changes when the window moves between displays
  const presentPipes = {};
  const presentPipe = (format) => presentPipes[format] || (presentPipes[format] = device.createRenderPipeline({
    layout: 'auto', primitive: { topology: 'triangle-list' },
    vertex: { module: mPresent, entryPoint: 'vs' }, fragment: { module: mPresent, entryPoint: 'fs', targets: [{ format }], constants: { LINEAR_OUT: gpu.linearOut } },
  }));
  presentPipe(gpu.format);

  // timestamps around each pass, read back through a ring so the cpu never waits. passMs holds each pass's
  // time: cull, shadow, gbuffer, lighting, stars and spines, taa, present, exposure
  const RING = 3, NPASS = 8, QB = NPASS * 16;
  const qs = ts ? device.createQuerySet({ type: 'timestamp', count: 2 * NPASS }) : null;
  const qResolve = ts ? device.createBuffer({ size: QB, usage: U.QUERY_RESOLVE | U.COPY_SRC }) : null;
  const qRead = [], qBusy = new Uint8Array(RING), qLight = new Uint8Array(RING), qDone = [];
  r.passMs = new Float32Array(NPASS);
  for (let k = 0; k < RING; k++) {
    if (!ts) break;
    const b = device.createBuffer({ size: QB, usage: U.MAP_READ | U.COPY_DST });
    qRead.push(b);
    qDone.push(() => {
      const t = new BigInt64Array(b.getMappedRange(), 0, 2 * NPASS);
      const ms = Number(t[2 * NPASS - 1] - t[0]) / 1e6;
      for (let i = 0; i < NPASS; i++) r.passMs[i] = Number(t[2 * i + 1] - t[2 * i]) / 1e6;
      // the shadow pass only runs with the light on
      if (!qLight[k]) r.passMs[1] = 0;
      b.unmap(); qBusy[k] = 0;
      if (ms > 0 && ms < 1000) { r.gpuMs = ms; if (r.onGpuTime) r.onGpuTime(ms); }
    });
  }
  let qNext = 0;

  // scene buffers and the bind groups that depend on them
  let S = null, instBuf, slotBuf, argsBuf, argsTemplate, visBuf, vtxBuf, idxBuf, cullBG, gBG, sBG, spineBG, spineShadowBG, leafBG;
  const dynOff = new Uint32Array(2 * NSLOT), extra = new Float32Array(2);
  // rewrites the two extra floats of instance i, for the few things that move: the owl's head
  r.writeExtra = (i, a, b) => { extra[0] = a; extra[1] = b; device.queue.writeBuffer(instBuf, i * 64 + 56, extra); };
  r.setScene = (scene) => {
    S = scene;
    const mk = (data, usage) => { const b = device.createBuffer({ size: max(16, ceil(data.byteLength / 16) * 16), usage: usage | U.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
    instBuf = mk(scene.inst, U.STORAGE);
    slotBuf = mk(scene.slots, U.STORAGE);
    vtxBuf = mk(scene.vertices, U.VERTEX);
    idxBuf = mk(scene.indices, U.INDEX);
    // draw arguments: index count, instance count (filled by the cull pass), first index, base vertex, first instance
    const tpl = new Uint32Array(2 * NSLOT * 5), sl = new Uint32Array(scene.slots.buffer);
    for (let d = 0; d < 2 * NSLOT; d++) { const s = d % NSLOT; tpl[d * 5] = sl[s * 4]; tpl[d * 5 + 2] = sl[s * 4 + 1]; tpl[d * 5 + 3] = sl[s * 4 + 2]; }
    argsTemplate = mk(tpl, U.COPY_SRC);
    argsBuf = device.createBuffer({ size: tpl.byteLength, usage: U.STORAGE | U.INDIRECT | U.COPY_DST });
    visBuf = device.createBuffer({ size: 2 * NSLOT * scene.cap * 4, usage: U.STORAGE });
    for (let d = 0; d < 2 * NSLOT; d++) dynOff[d] = d * scene.cap * 4;
    cullPipe = device.createComputePipeline({ layout: 'auto', compute: { module: mCull, entryPoint: 'main', constants: { CAP: scene.cap } } });
    cullBG = device.createBindGroup({ layout: cullPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: { buffer: instBuf, size: scene.inst.byteLength } },
      { binding: 2, resource: { buffer: slotBuf } }, { binding: 3, resource: { buffer: argsBuf } }, { binding: 4, resource: { buffer: visBuf } }] });
    const ib = (layout) => device.createBindGroup({ layout, entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: { buffer: instBuf, size: scene.inst.byteLength } },
      { binding: 2, resource: { buffer: visBuf, size: scene.cap * 4 } }, { binding: 3, resource: hmap.createView() }] });
    gBG = ib(instLayout); sBG = gBG;
    const spineRes = [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: { buffer: instBuf, size: scene.inst.byteLength } },
      { binding: 2, resource: { buffer: visBuf, size: scene.cap * 4 } }, { binding: 3, resource: { buffer: areoleBuf } }];
    spineShadowBG = device.createBindGroup({ layout: spineShadowLayout, entries: spineRes });
    leafBG = device.createBindGroup({ layout: leafLayout, entries: spineRes.slice(0, 3) });
    spineBG = device.createBindGroup({ layout: spineLayout, entries: [...spineRes,
      { binding: 4, resource: { buffer: expoBuf } }, { binding: 5, resource: shadowView }, { binding: 6, resource: cmpSampler },
      { binding: 7, resource: { buffer: shBuf } }] });
    r.instanceCount = scene.count;
  };

  // render targets. internal targets are sized for the largest internal resolution the tier allows and
  // rendered into with a viewport, so dynamic resolution never reallocates.
  let gAlbedo, gNormal, gMotion, gDepth, aoTex, hdr, hist = [null, null];
  let aoBG, lightBG, histBG, adaptBG, taaBG = [null, null], presentBG = [null, null];
  let allocW = 0, allocH = 0, resetHistory = 1;
  const views = {};
  r.resize = (w, h) => {
    if (w === r.outW && h === r.outH) return;
    r.outW = w; r.outH = h;
    canvas.width = w; canvas.height = h;
    const iw = ceil(w * tier.maxScale), ih = ceil(h * tier.maxScale);
    for (const t of [gAlbedo, gNormal, gMotion, gDepth, aoTex, hdr, hist[0], hist[1]]) t?.destroy();
    const tex = (format, usage, tw, th) => device.createTexture({ size: [tw, th], format, usage });
    gAlbedo = tex('rgba8unorm-srgb', T.RENDER_ATTACHMENT | T.TEXTURE_BINDING, iw, ih);
    gNormal = tex('rgba16float', T.RENDER_ATTACHMENT | T.TEXTURE_BINDING, iw, ih);
    gMotion = tex('rg16float', T.RENDER_ATTACHMENT | T.TEXTURE_BINDING, iw, ih);
    gDepth = tex('depth32float', T.RENDER_ATTACHMENT | T.TEXTURE_BINDING, iw, ih);
    aoTex = tex('rgba16float', T.STORAGE_BINDING | T.TEXTURE_BINDING, iw, ih);
    hdr = tex('rgba16float', T.STORAGE_BINDING | T.TEXTURE_BINDING | T.RENDER_ATTACHMENT, iw, ih);
    hist[0] = tex('rgba16float', T.STORAGE_BINDING | T.TEXTURE_BINDING, w, h);
    hist[1] = tex('rgba16float', T.STORAGE_BINDING | T.TEXTURE_BINDING, w, h);
    allocW = iw; allocH = ih;
    views.albedo = gAlbedo.createView(); views.normal = gNormal.createView(); views.motion = gMotion.createView();
    views.depth = gDepth.createView(); views.ao = aoTex.createView(); views.hdr = hdr.createView();
    views.hist0 = hist[0].createView(); views.hist1 = hist[1].createView();
    gPass.colorAttachments[0].view = views.albedo; gPass.colorAttachments[1].view = views.normal;
    gPass.colorAttachments[2].view = views.motion; gPass.depthStencilAttachment.view = views.depth;
    starPass.colorAttachments[0].view = views.hdr; starPass.depthStencilAttachment.view = views.depth;
    lightBG = device.createBindGroup({ layout: lightPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: views.albedo }, { binding: 2, resource: views.normal },
      { binding: 3, resource: views.depth }, { binding: 4, resource: shadowView }, { binding: 5, resource: cmpSampler },
      { binding: 6, resource: { buffer: expoBuf } }, { binding: 7, resource: views.hdr }, { binding: 8, resource: views.ao },
      { binding: 9, resource: skyView }, { binding: 10, resource: skySmp }, { binding: 11, resource: { buffer: shBuf } }] });
    aoBG = device.createBindGroup({ layout: aoPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: views.normal }, { binding: 2, resource: views.depth }, { binding: 3, resource: views.ao }] });
    histBG = device.createBindGroup({ layout: histPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: views.hdr }, { binding: 2, resource: { buffer: histBuf } }, { binding: 3, resource: { buffer: expoBuf } }] });
    adaptBG = device.createBindGroup({ layout: adaptPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 2, resource: { buffer: histBuf } }, { binding: 4, resource: { buffer: expoBuf } }] });
    for (let k = 0; k < 2; k++) {
      const src = k ? views.hist1 : views.hist0, dst = k ? views.hist0 : views.hist1;
      // taaBG[k] reads history k and writes the other one
      taaBG[k] = device.createBindGroup({ layout: taaPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: views.hdr }, { binding: 2, resource: views.depth },
        { binding: 3, resource: views.motion }, { binding: 4, resource: src }, { binding: 5, resource: linear },
        { binding: 6, resource: { buffer: expoBuf } }, { binding: 7, resource: dst }] });
    }
    makePresentBG();
    resetHistory = 1;
    setScale(r.scale);
  };
  let presentFormat = '';
  const makePresentBG = () => {
    presentFormat = gpu.format;
    const p = presentPipe(presentFormat);
    for (let k = 0; k < 2; k++) presentBG[k] = device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: k ? views.hist1 : views.hist0 }, { binding: 2, resource: { buffer: expoBuf } }] });
  };
  const shadowView = shadowMap.createView();

  // jitter: halton (2, 3), more phases when upscaling further so every output pixel gets covered
  const JMAX = 32, jx = new Float32Array(JMAX), jy = new Float32Array(JMAX);
  for (let i = 0; i < JMAX; i++) { jx[i] = halton(i + 1, 2) - 0.5; jy[i] = halton(i + 1, 3) - 0.5; }
  let phases = 8;
  const scaleCtl = createScaleControl(tier, ts);
  const setScale = (s) => {
    r.scale = clamp(s, tier.minScale, tier.maxScale);
    r.inW = min(allocW, max(8, round(r.outW * r.scale)));
    r.inH = min(allocH, max(8, round(r.outH * r.scale)));
    phases = taaPhases(tier.taaPhases, r.outW, r.outH, r.inW, r.inH, JMAX);
    scaleCtl.scale = r.scale;
  };
  r.setScale = setScale;

  // dynamic resolution: follow the averaged gpu time towards the tier budget
  const controlScale = (dtMs) => {
    if (r.fixedScale) return;
    const s = scaleCtl.step(ts ? r.gpuMs : dtMs);
    if (s !== r.scale) setScale(s);
  };

  // matrices, preallocated
  const P = new Float32Array(16), PJ = new Float32Array(16), V = new Float32Array(16), VP = new Float32Array(16), VPJ = new Float32Array(16);
  const prevVP = new Float32Array(16), LP = new Float32Array(16), LV = new Float32Array(16), LVP = new Float32Array(16), INV = new Float32Array(16);
  let havePrev = false;

  // pass descriptors, reused every frame
  const cullPass = { timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } : undefined };
  const gPass = {
    colorAttachments: [
      { view: null, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
      { view: null, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
      { view: null, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
    ],
    depthStencilAttachment: { view: null, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
    timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 } : undefined,
  };
  const shadowPass = { colorAttachments: [], depthStencilAttachment: { view: shadowView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } : undefined };
  const lightPass = { timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 6, endOfPassWriteIndex: 7 } : undefined };
  const taaPass = { timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 10, endOfPassWriteIndex: 11 } : undefined };
  const starPass = {
    colorAttachments: [{ view: null, loadOp: 'load', storeOp: 'store' }],
    depthStencilAttachment: { view: null, depthReadOnly: true },
    timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 8, endOfPassWriteIndex: 9 } : undefined,
  };
  const presentPass = { colorAttachments: [{ view: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }], timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 12, endOfPassWriteIndex: 13 } : undefined };
  const expoPass = { timestampWrites: ts ? { querySet: qs, beginningOfPassWriteIndex: 14, endOfPassWriteIndex: 15 } : undefined };
  const cmdArr = [null];

  const lightCol = LIGHT_RGB, lumC = 0.2126 * lightCol[0] + 0.7152 * lightCol[1] + 0.0722 * lightCol[2];
  let cur = 0;

  // cam: { x, y, z, fx, fy, fz, tanY }; light: { on, x, y, z, fx, fy, fz }
  // reset: 1 restarts history and exposure, 2 only exposure, 3 only history (a new internal resolution)
  r.frame = (cam, light, dt, time, reset) => {
    if (gpu.format !== presentFormat) makePresentBG();
    const W = r.inW, Hh = r.inH, aspect = W / Hh;
    const ji = r.frameNo % phases, jxx = jx[ji], jyy = jy[ji];

    // camera
    lookDir(V, cam.x, cam.y, cam.z, cam.fx, cam.fy, cam.fz);
    perspectiveRevInf(P, cam.tanY, aspect, 0.05, 0, 0);
    perspectiveRevInf(PJ, cam.tanY, aspect, 0.05, (2 * jxx) / W, (-2 * jyy) / Hh);
    mul4(VP, P, V); mul4(VPJ, PJ, V); inv4(INV, VPJ);
    if (!havePrev || reset === 1) prevVP.set(VP);
    F.set(VPJ, O.viewProj); F.set(VP, O.viewProjNoJit); F.set(prevVP, O.prevViewProj); F.set(INV, O.invViewProj);
    frustumPlanes(F, O.planes, VP, true);

    // flashlight
    lookDir(LV, light.x, light.y, light.z, light.fx, light.fy, light.fz);
    perspective01(LP, tan(0.66), 1, 0.05, 80);
    mul4(LVP, LP, LV);
    F.set(LVP, O.lightViewProj);
    frustumPlanes(F, O.lplanes, LVP, false);

    F[O.camPos] = cam.x; F[O.camPos + 1] = cam.y; F[O.camPos + 2] = cam.z; F[O.camPos + 3] = time;
    F[O.lightPos] = light.x; F[O.lightPos + 1] = light.y; F[O.lightPos + 2] = light.z; F[O.lightPos + 3] = light.on ? 1 : 0;
    F[O.lightDir] = light.fx; F[O.lightDir + 1] = light.fy; F[O.lightDir + 2] = light.fz; F[O.lightDir + 3] = LIGHT_CD;
    F[O.lightColor] = lightCol[0] / lumC; F[O.lightColor + 1] = lightCol[1] / lumC; F[O.lightColor + 2] = lightCol[2] / lumC; F[O.lightColor + 3] = 1;
    F[O.inSize] = W; F[O.inSize + 1] = Hh; F[O.inSize + 2] = 1 / W; F[O.inSize + 3] = 1 / Hh;
    F[O.outSize] = r.outW; F[O.outSize + 1] = r.outH; F[O.outSize + 2] = 1 / r.outW; F[O.outSize + 3] = 1 / r.outH;
    F[O.jitter] = jxx; F[O.jitter + 1] = jyy;
    F[O.params] = r.frameNo; F[O.params + 1] = gpu.hdr ? 1 : 0; F[O.params + 2] = gpu.hdr ? HDR_PEAK : 1; F[O.params + 3] = tier.shadowTaps;
    const rs = reset || (resetHistory ? 3 : 0);
    F[O.params2] = min(dt, 0.25); F[O.params2 + 1] = MIN_ADAPT; F[O.params2 + 2] = EXPO_KEY; F[O.params2 + 3] = rs;
    resetHistory = 0;
    // the sky turns with sidereal time; stars are gaussians about 0.75 output pixels wide, never under half an internal pixel
    const skyT = SKY_T0 + time;
    skyRotation(F, O.skyRot, skyT);
    F[O.sky] = skyT; F[O.sky + 1] = 1; F[O.sky + 2] = 0; F[O.sky + 3] = cubeLod(cam.tanY, Hh, skySize);
    F[O.skyB] = max(0.55, 0.75 * Hh / r.outH); F[O.skyB + 1] = pixelSolidAngle(cam.tanY, Hh); F[O.skyB + 2] = max(r.outH / 1080, 1) * Hh / r.outH; F[O.skyB + 3] = 0;
    device.queue.writeBuffer(frameBuf, 0, F);
    setStreaks(streakF, skyT);
    device.queue.writeBuffer(streakBuf, 0, streakF);

    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(argsTemplate, 0, argsBuf, 0, 2 * NSLOT * 20);

    let p = enc.beginComputePass(cullPass);
    p.setPipeline(cullPipe); p.setBindGroup(0, cullBG); p.dispatchWorkgroups(ceil(S.count / 64)); p.end();

    if (light.on) {
      const rp = enc.beginRenderPass(shadowPass);
      rp.setPipeline(shadowPipe); rp.setVertexBuffer(0, vtxBuf); rp.setIndexBuffer(idxBuf, 'uint32');
      for (let s = 0; s < SPINE0; s++) { const d = NSLOT + s; rp.setBindGroup(0, sBG, dynOff, d, 1); rp.drawIndexedIndirect(argsBuf, d * 20); }
      rp.setPipeline(spineShadowPipe);
      for (let s = SPINE0; s < LEAF0; s++) { const d = NSLOT + s; rp.setBindGroup(0, spineShadowBG, dynOff, d, 1); rp.drawIndexedIndirect(argsBuf, d * 20); }
      rp.setPipeline(leafShadowPipe);
      for (let s = LEAF0; s < GRASS0; s++) { const d = NSLOT + s; rp.setBindGroup(0, leafBG, dynOff, d, 1); rp.drawIndexedIndirect(argsBuf, d * 20); }
      rp.setPipeline(tuftShadowPipe);
      for (let s = GRASS0; s < NSLOT; s++) { const d = NSLOT + s; rp.setBindGroup(0, leafBG, dynOff, d, 1); rp.drawIndexedIndirect(argsBuf, d * 20); }
      rp.end();
    }

    const gp = enc.beginRenderPass(gPass);
    gp.setViewport(0, 0, W, Hh, 0, 1);
    gp.setScissorRect(0, 0, W, Hh);
    gp.setPipeline(gPipe); gp.setVertexBuffer(0, vtxBuf); gp.setIndexBuffer(idxBuf, 'uint32');
    for (let s = 0; s < SPINE0; s++) { gp.setBindGroup(0, gBG, dynOff, s, 1); gp.drawIndexedIndirect(argsBuf, s * 20); }
    gp.setPipeline(leafPipe);
    for (let s = LEAF0; s < GRASS0; s++) { gp.setBindGroup(0, leafBG, dynOff, s, 1); gp.drawIndexedIndirect(argsBuf, s * 20); }
    gp.setPipeline(tuftPipe);
    for (let s = GRASS0; s < NSLOT; s++) { gp.setBindGroup(0, leafBG, dynOff, s, 1); gp.drawIndexedIndirect(argsBuf, s * 20); }
    gp.end();

    p = enc.beginComputePass(lightPass);
    p.setPipeline(aoPipe); p.setBindGroup(0, aoBG); p.dispatchWorkgroups(ceil(W / 8), ceil(Hh / 8));
    p.setPipeline(shPipe); p.setBindGroup(0, shBG); p.dispatchWorkgroups(1);
    p.setPipeline(lightPipe); p.setBindGroup(0, lightBG); p.dispatchWorkgroups(ceil(W / 8), ceil(Hh / 8));
    p.end();

    const sp = enc.beginRenderPass(starPass);
    sp.setViewport(0, 0, W, Hh, 0, 1);
    sp.setScissorRect(0, 0, W, Hh);
    sp.setPipeline(starPipe); sp.setBindGroup(0, starBG); sp.draw(4, nStars);
    sp.setPipeline(streakPipe); sp.setBindGroup(0, streakBG); sp.draw(4, NSTREAK);
    sp.setPipeline(spinePipe); sp.setIndexBuffer(idxBuf, 'uint32');
    for (let s = SPINE0; s < LEAF0; s++) { sp.setBindGroup(0, spineBG, dynOff, s, 1); sp.drawIndexedIndirect(argsBuf, s * 20); }
    sp.end();

    p = enc.beginComputePass(taaPass);
    p.setPipeline(taaPipe); p.setBindGroup(0, taaBG[cur]); p.dispatchWorkgroups(ceil(r.outW / 8), ceil(r.outH / 8));
    p.end();
    cur ^= 1;

    presentPass.colorAttachments[0].view = gpu.ctx.getCurrentTexture().createView();
    const pp = enc.beginRenderPass(presentPass);
    pp.setPipeline(presentPipes[presentFormat]); pp.setBindGroup(0, presentBG[cur]); pp.draw(3); pp.end();

    p = enc.beginComputePass(expoPass);
    p.setPipeline(histPipe); p.setBindGroup(0, histBG); p.dispatchWorkgroups(ceil(W / 32), ceil(Hh / 32));
    p.setPipeline(adaptPipe); p.setBindGroup(0, adaptBG); p.dispatchWorkgroups(1);
    p.end();

    let q = -1;
    if (ts && !qBusy[qNext]) { q = qNext; qLight[q] = light.on ? 1 : 0; enc.resolveQuerySet(qs, 0, 2 * NPASS, qResolve, 0); enc.copyBufferToBuffer(qResolve, 0, qRead[q], 0, QB); }
    cmdArr[0] = enc.finish();
    device.queue.submit(cmdArr);
    if (q >= 0) { qBusy[q] = 1; qRead[q].mapAsync(GPUMapMode.READ).then(qDone[q]); qNext = (qNext + 1) % RING; }

    prevVP.set(VP); havePrev = true;
    r.frameNo++;
    controlScale(dt * 1000);
  };
  r.resetHistory = () => { resetHistory = 1; };
  return r;
}
