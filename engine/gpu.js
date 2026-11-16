// device setup: adapter features, the detail tier and the canvas (hdr or sdr).

// features used when the adapter has them; each one has a slower path when it doesn't
/** @type {GPUFeatureName[]} */
const WANTED = ['timestamp-query', 'shader-f16', 'subgroups', 'indirect-first-instance', 'float32-filterable', 'rg11b10ufloat-renderable'];

// per-tier settings. one renderer, different numbers.
export const TIERS = {
  high: { name: 'high', minScale: 0.67, maxScale: 1, budgetMs: 7.5, shadowSize: 4096, shadowTaps: 16, taaPhases: 8, aoSlices: 3, aoSteps: 8, skySize: 2048 },
  medium: { name: 'medium', minScale: 0.5, maxScale: 1, budgetMs: 14, shadowSize: 2048, shadowTaps: 12, taaPhases: 8, aoSlices: 2, aoSteps: 6, skySize: 2048 },
  low: { name: 'low', minScale: 0.4, maxScale: 0.67, budgetMs: 14, shadowSize: 1024, shadowTaps: 8, taaPhases: 8, aoSlices: 1, aoSteps: 6, skySize: 1024 },
};

export async function initGpu(canvas, loadShader) {
  if (!navigator.gpu) throw Error('This browser has no WebGPU.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw Error('No WebGPU adapter.');
  const features = WANTED.filter((f) => adapter.features.has(f));
  const L = adapter.limits;
  const device = await adapter.requestDevice({
    requiredFeatures: features,
    requiredLimits: {
      maxStorageBufferBindingSize: L.maxStorageBufferBindingSize,
      maxBufferSize: L.maxBufferSize,
      maxTextureDimension2D: L.maxTextureDimension2D,
      maxColorAttachmentBytesPerSample: L.maxColorAttachmentBytesPerSample,
      maxStorageTexturesPerShaderStage: L.maxStorageTexturesPerShaderStage,
    },
  });
  device.lost.then((i) => { if (i.reason !== 'destroyed') document.body.classList.add('err'); console.error('GPU device lost: ' + i.message); });
  device.addEventListener('uncapturederror', (e) => console.error('GPU: ' + e.error.message));

  const has = (f) => device.features.has(f);
  const info = adapter.info || {};
  const gpu = { adapter, device, has, info, features, sdrFormat: navigator.gpu.getPreferredCanvasFormat(), hdr: false };

  // canvas: rgba16float with extended tone mapping on hdr displays, the preferred 8-bit format otherwise
  const ctx = canvas.getContext('webgpu');
  const hdrQuery = matchMedia('(dynamic-range: high)');
  // ?sdr forces the sdr path, for comparing the two on an hdr display
  const forceSdr = new URLSearchParams(location.search).has('sdr');
  gpu.ctx = ctx;
  gpu.configure = () => {
    gpu.hdr = hdrQuery.matches && !forceSdr;
    gpu.format = gpu.hdr ? 'rgba16float' : gpu.sdrFormat;
    ctx.configure({
      device, format: gpu.format, alphaMode: 'opaque',
      colorSpace: gpu.hdr ? 'display-p3' : 'srgb',
      toneMapping: { mode: gpu.hdr ? 'extended' : 'standard' },
    });
  };
  gpu.configure();
  // the window can move between the xdr screen and an sdr monitor mid-session
  hdrQuery.addEventListener('change', () => gpu.configure());

  probeEncoding(gpu);
  gpu.tier = await pickTier(gpu, loadShader);
  return gpu;
}

// how the browser reads an hdr canvas: a float16 canvas cleared to 0.5 grey is copied into a 2d canvas and read
// back. about 128 means it reads srgb-encoded values, about 188 means linear ones. ?linear or ?encoded forces it.
function probeEncoding(gpu) {
  const q = new URLSearchParams(location.search);
  gpu.probe = -1;
  gpu.linearOut = false;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const x = c.getContext('webgpu');
    x.configure({ device: gpu.device, format: 'rgba16float', alphaMode: 'opaque', colorSpace: 'display-p3', toneMapping: { mode: 'extended' } });
    const enc = gpu.device.createCommandEncoder();
    enc.beginRenderPass({ colorAttachments: [{ view: x.getCurrentTexture().createView(), clearValue: [0.5, 0.5, 0.5, 1], loadOp: 'clear', storeOp: 'store' }] }).end();
    gpu.device.queue.submit([enc.finish()]);
    const d = document.createElement('canvas');
    d.width = d.height = 4;
    const g = d.getContext('2d', { colorSpace: 'display-p3', willReadFrequently: true });
    g.drawImage(c, 0, 0);
    gpu.probe = g.getImageData(1, 1, 1, 1, { colorSpace: 'display-p3' }).data[1];
    gpu.linearOut = gpu.probe > 158;
  } catch (e) {
    console.warn('canvas encoding probe failed, assuming srgb-encoded: ' + e.message);
  }
  if (q.has('linear')) gpu.linearOut = true;
  if (q.has('encoded')) gpu.linearOut = false;
}

// tier from the platform and a short compute timing. the fma chain is latency bound: it measured 10.4 ms on an m1 max;
// a high-class desktop gpu should come in under 4 ms. phones are forced to low.
async function pickTier(gpu, loadShader) {
  const force = new URLSearchParams(location.search).get('tier');
  if (force && TIERS[force]) { gpu.benchMs = -1; return TIERS[force]; }
  const { device, has } = gpu;
  const mobile = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  const module = device.createShaderModule({ code: await loadShader('tierbench.wgsl') });
  const pipe = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
  const out = device.createBuffer({ size: 4096 * 256 * 16, usage: GPUBufferUsage.STORAGE });
  const bg = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: out } }] });
  const ts = has('timestamp-query');
  const qs = ts ? device.createQuerySet({ type: 'timestamp', count: 2 }) : null;
  const qb = ts ? device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }) : null;
  const rb = ts ? device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }) : null;
  let best = Infinity;
  for (let run = 0; run < 4; run++) {
    const enc = device.createCommandEncoder();
    const p = enc.beginComputePass(ts ? { timestampWrites: { querySet: qs, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : {});
    p.setPipeline(pipe); p.setBindGroup(0, bg); p.dispatchWorkgroups(4096); p.end();
    if (ts) { enc.resolveQuerySet(qs, 0, 2, qb, 0); enc.copyBufferToBuffer(qb, 0, rb, 0, 16); }
    const t0 = performance.now();
    device.queue.submit([enc.finish()]);
    let ms;
    if (ts) { await rb.mapAsync(GPUMapMode.READ); const t = new BigInt64Array(rb.getMappedRange()); ms = Number(t[1] - t[0]) / 1e6; rb.unmap(); }
    else { await device.queue.onSubmittedWorkDone(); ms = performance.now() - t0; }
    // the first run includes pipeline warm-up
    if (run > 0 && ms > 0) best = Math.min(best, ms);
  }
  out.destroy(); qs?.destroy(); qb?.destroy(); rb?.destroy();
  gpu.benchMs = best;
  let tier = best < 4 ? TIERS.high : best < 20 ? TIERS.medium : TIERS.low;
  if (mobile) tier = TIERS.low;
  return tier;
}
