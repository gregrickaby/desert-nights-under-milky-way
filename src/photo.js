// ============================================================================
// the camera: a full-frame mirrorless body with a 16mm f/1.8 lens on a tripod
// ============================================================================
// A photo is a real long exposure: the scene is rendered many times while the sky turns, the frames are summed,
// and the sum is developed with the sensor's noise, the lens's faults and the chosen white balance.
const SHUT = [1, 2, 4, 8, 15, 20, 30, 60, 120, 240, 480], APER = [1.8, 2, 2.8, 4, 5.6, 8], ISOS = [100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600];
const WBK = [2800, 3200, 3600, 3900, 4300, 4800, 5500, 6500, 7500], SENS = ['Astro-modified', 'Stock'], TRK = ['Off', 'On'];
const OPT = [SHUT, APER, ISOS, WBK, SENS, TRK], LABEL = ['Shutter', 'Aperture', 'ISO', 'White balance', 'Sensor', 'Star tracker'];
const CAM = [5, 0, 5, 3, 0, 0];   // 20 s, f/1.8, ISO 3200, 3900 K, modified sensor, no tracker
let sel = 0;
const KE = 200, FULL = 39500;      // electrons per unit of light per second at f/1, and the brightest value a pixel holds at ISO 100
const expoF = () => SHUT[CAM[0]] / (APER[CAM[1]] * APER[CAM[1]]) * ISOS[CAM[2]] / 100;
const camExposure = () => clamp(expoF() * KE / FULL, 0.004, 60);
const camGrain = () => 0.22 * sqrt(ISOS[CAM[2]] / 3200);
const camHa = () => (CAM[4] ? 0.2 : 1);
const camWB = (A, o) => { const k = WBK[CAM[3]]; A[o] = (k / 5000) ** 0.65; A[o + 1] = 1; A[o + 2] = (5000 / k) ** 1.05; };
const fmtS = (i, v) => (i === 0 ? v + '″' : i === 1 ? 'F' + v : i === 3 ? v + 'K' : '' + v);
const barEl = $('bar'), mtrEl = $('mtr');
const drawBar = () => {
  barEl.innerHTML = OPT.map((o, i) => `<span class="${i === sel ? 'sel' : ''}"><b>${LABEL[i]}</b>${fmtS(i, o[CAM[i]])}</span>`).join('');
  const ev = log2(expoF() / (20 / 3.24 * 32)), trail = SHUT[CAM[0]] * 7.2921e-5 * (PW / 2) / (CAMT * 1.5);
  mtrEl.textContent = `${ev >= 0 ? '+' : ''}${ev.toFixed(1)} EV   ${CAM[5] ? 'tracking the sky: the ground will blur' : trail < 2.5 ? 'stars stay sharp' : 'stars will trail ' + trail.toFixed(0) + ' px'}`;
};

// photo targets: single-sampled, because the sub-frames are jittered and summed
const RT = TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING;
const pColor = tex(PW, PH, HDR, RT), pDepth = tex(PW, PH, DEPTH, TU.RENDER_ATTACHMENT), pAcc = tex(PW, PH, HDR, RT);
const photoPass = { colorAttachments: [{ view: pColor.createView(), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }], depthStencilAttachment: { view: pDepth.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' } };
const accPipe = fullPipe(SH_ACC, [HDR], { color: { srcFactor: 'constant', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } });
const accBG = gpu.createBindGroup({ layout: accPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: pColor.createView() }] });
const accPass = { colorAttachments: [{ view: pAcc.createView(), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] }, accK = [0, 0, 0, 0];
const photoCv = document.createElement('canvas'); photoCv.width = PW; photoCv.height = PH;
const photoCtx = photoCv.getContext('webgpu'); photoCtx.configure({ device: gpu, format: FMT, alphaMode: 'opaque' });
const devPipe = fullPipe(SH_DEV, [FMT]), devU = ubuf(12), DF = new Float32Array(12);
const devBG = gpu.createBindGroup({ layout: devPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: devU } }, { binding: 1, resource: pAcc.createView() }, { binding: 2, resource: linS }] });
const shotEl = $('shot'); shotEl.width = PW; shotEl.height = PH; const shot2d = shotEl.getContext('2d');
const small = document.createElement('canvas'); small.width = 240; small.height = 160; const small2d = small.getContext('2d', { willReadFrequently: true }), hist2d = $('hist').getContext('2d');

let eN = 0, eI = 0, eF = 0, eTotal = 0, eT0 = 0, eT = 0, shots = 0;
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = floor(i / b); } return r; };
const setMode = (m) => { mode = m; const c = document.body.classList; c.toggle('cam', m === 1); c.toggle('expo', m === 2); c.toggle('rev', m === 3); if (m === 1) { drawBar(); layoutCam(); } };
const startExposure = () => {
  eT = SHUT[CAM[0]]; eT0 = F[SKYT];
  const trail = eT * 7.2921e-5 * (PW / 2) / (CAMT * 1.5);
  // the exposure runs for a few real seconds, long enough to paint with the beam, sampled often enough for a smooth stroke
  eTotal = clamp(eT / 4, 2, 15); eN = clamp(max(ceil(trail * 2.4), ceil(eTotal * 30)), 16, 256); eI = eF = 0;
  basis(CB, F[YAW], F[PIT]);
  $('et').textContent = `Exposing ${eT} s   (move the mouse to paint with the flashlight)`;
  setMode(2); shutterSound();
};
const progEl = $('prog').firstChild;
const subFrame = (i) => {
  const t = eT * (i + 0.5) / eN;
  PB.set(CB);
  if (CAM[5]) {
    // the tracker turns the camera with the sky, about the celestial pole
    rotAxis(M0, POLE[0], POLE[1], POLE[2], -7.2921e-5 * (t - eT / 2));
    for (let v = 0; v < 9; v += 3) { const x = CB[v], y = CB[v + 1], z = CB[v + 2]; PB[v] = M0[0] * x + M0[4] * y + M0[8] * z; PB[v + 1] = M0[1] * x + M0[5] * y + M0[9] * z; PB[v + 2] = M0[2] * x + M0[6] * y + M0[10] * z; }
  }
  setView(gPhoto, PB, PW, PH, CAMT, (halton(i + 1, 2) - 0.5) * 2 / PW, (halton(i + 1, 3) - 0.5) * 2 / PH, eT0 + t - eT / eN / 2, camHa(), 0, eT / eN);
  buildLists(light);
  const enc = gpu.createCommandEncoder();
  drawScene(enc, photoPass, PSS, bgPhoto, bgShPhoto);
  accPass.colorAttachments[0].loadOp = i ? 'load' : 'clear';
  const ps = enc.beginRenderPass(accPass); accK[0] = accK[1] = accK[2] = 1 / eN;
  ps.setPipeline(accPipe); ps.setBindGroup(0, accBG); ps.setBlendConstant(accK); ps.draw(3); ps.end();
  gpu.queue.submit([enc.finish()]);
};
const exposeStep = () => {
  eF += F[DT];
  for (let n = 0; n < 2 && eI < eN && eI <= eF * eN / eTotal; n++) subFrame(eI++);
  progEl.style.width = min(100, eF / eTotal * 100) + '%';
  if (eI >= eN && eF >= eTotal) develop();
};
const develop = () => {
  const N = APER[CAM[1]], iso = ISOS[CAM[2]];
  DF[0] = KE * eT / (N * N); DF[1] = iso / 100 / FULL; DF[2] = ++shots * 7.13; DF[3] = eT;
  camWB(DF, 4); DF[7] = [0.45, 0.32, 0.15, 0.06, 0.03, 0.02][CAM[1]];
  DF[8] = [4, 2.8, 1.2, 0.3, 0, 0][CAM[1]]; DF[9] = PW; DF[10] = PH; DF[11] = 2 + 450 / iso;
  gpu.queue.writeBuffer(devU, 0, DF);
  const enc = gpu.createCommandEncoder();
  fullPass(enc, photoCtx.getCurrentTexture().createView(), devPipe, devBG);
  gpu.queue.submit([enc.finish()]);
  // copy the developed frame to a 2D canvas at once: it is what the review shows and what gets saved
  shot2d.drawImage(photoCv, 0, 0);
  small2d.drawImage(shotEl, 0, 0, 240, 160);
  const d = small2d.getImageData(0, 0, 240, 160).data, h = new Float32Array(64 * 3); let mx = 1;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) h[(d[i + c] >> 2) * 3 + c]++;
  for (let i = 3; i < 63 * 3; i++) mx = max(mx, h[i]);
  hist2d.clearRect(0, 0, 160, 48); hist2d.globalCompositeOperation = 'lighter';
  for (let c = 0; c < 3; c++) { hist2d.fillStyle = ['#d33', '#3b3', '#36e'][c]; for (let i = 0; i < 64; i++) { const v = min(1, h[i * 3 + c] / mx) * 46; hist2d.fillRect(i * 2.5, 48 - v, 2.5, v); } }
  $('ex').textContent = `16mm   ${eT}″   F${N}   ISO ${iso}   ${WBK[CAM[3]]}K   ${SENS[CAM[4]]}${CAM[5] ? '   tracked' : ''}`;
  F[SKYT] = eT0 + eT; setMode(3);
};
const savePhoto = () => shotEl.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `desert-night-${eT}s-f${APER[CAM[1]]}-iso${ISOS[CAM[2]]}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/png');

// ============================================================================
// input, menu and start-up
// ============================================================================
const body = document.body.classList;
let auto = false;   // true when a script drives the page (no pointer lock, no menu)
let tipT = 0;
const tip = (s) => { tipEl.textContent = s; tipEl.className = 'on'; clearTimeout(tipT); tipT = setTimeout(() => (tipEl.className = ''), 7000); };
const openMenu = (m) => { menu = m; body.toggle('menu', m); key.fill(0); setVol(m ? 0.08 : 0.4); };
const startFlight = (b) => {
  if (mode) setMode(0);
  bench = b; flying = 1; F[FLT] = 0; rscale = 1; if (b) benchStart();
};
// leave the flight early; a benchmark cut short reports nothing
const stopFlight = () => { flying = 0; if (bench) { bench = false; hudEl.textContent = ''; } };
addEventListener('keydown', (e) => {
  const c = e.code;
  if (c === 'KeyM') { toggleMute(); return; }
  if (c === 'KeyH') { hud = !hud; hudEl.textContent = ''; return; }
  if (menu || e.repeat && !c.startsWith('Arrow')) return;
  // no camera, flight or benchmark in VR
  if (vrOn && (c === 'KeyC' || c === 'KeyG' || c === 'KeyB' || c === 'Space')) return;
  if (mode === 3) { if (c === 'KeyS') savePhoto(); else if (c === 'Space' || c === 'Enter' || c === 'KeyC') setMode(1); e.preventDefault(); return; }
  if (mode === 2) { if (c === 'KeyF') { light ^= 1; clickSound(); } return; }
  if (mode === 1 && c.startsWith('Arrow')) {
    if (c === 'ArrowLeft') sel = (sel + 5) % 6; else if (c === 'ArrowRight') sel = (sel + 1) % 6;
    else CAM[sel] = clamp(CAM[sel] + (c === 'ArrowUp' ? 1 : -1), 0, OPT[sel].length - 1);
    drawBar(); e.preventDefault(); return;
  }
  if (c in KEYS) { key[KEYS[c]] = 1; e.preventDefault(); }
  else if (c === 'KeyF') { light ^= 1; clickSound(); }
  else if (c === 'KeyU') { lamp = lamp === 1 ? 0 : 1; if (lamp) light = 1; clickSound(); }
  else if (c === 'KeyR') { lamp = lamp === 2 ? 0 : 2; if (lamp) light = 1; clickSound(); }
  else if (c === 'KeyC') { if (flying) stopFlight(); setMode(mode ? 0 : 1); }
  else if (c === 'Space' && mode === 1) { startExposure(); e.preventDefault(); }
  else if (c === 'KeyG' || c === 'KeyB') { if (flying) stopFlight(); else startFlight(c === 'KeyB'); }
  else if (/^Digit[1-8]$/.test(c)) { stopFlight(); if (mode) setMode(0); goView(+c[5] - 1); }
});
addEventListener('keyup', (e) => { if (e.code in KEYS) key[KEYS[e.code]] = 0; });
addEventListener('mousemove', (e) => { if (document.pointerLockElement === cv) { F[MXA] += e.movementX; F[MYA] += e.movementY; } });
// close the menu only once the mouse is captured; chrome refuses a lock for a moment after esc
const lockMouse = () => { const p = cv.requestPointerLock(); if (p) p.catch(() => {}); else openMenu(false); };
addEventListener('mousedown', () => {
  if (menu || auto || vrOn || !started) return;
  if (document.pointerLockElement !== cv) lockMouse(); else if (mode === 1) startExposure();
});
addEventListener('blur', () => key.fill(0));
addEventListener('resize', layoutCam);
document.addEventListener('pointerlockchange', () => { if (!auto && started) openMenu(document.pointerLockElement !== cv); });
$('go').onclick = () => {
  if (!started) { started = true; $('go').textContent = 'Resume'; tip('F flashlight   ·   C camera   ·   1–8 viewpoints'); }
  startAudio(); lockMouse();
};

// first frame, then show the start button
goView(0); F[EMA] = 16.7; F[SKYT] = 40;
basis(LB, F[LYAW], F[LPIT]);
render();
await gpu.queue.onSubmittedWorkDone();
body.add('ready');
requestAnimationFrame((t) => { F[LAST] = t; requestAnimationFrame(frame); });

// ---- built-in benchmark: B flies the scripted path at 2560x1440 and reports frame and GPU times ----
const LOGN = 1 << 16, logFrame = new Float32Array(LOGN), logGpu = new Float32Array(LOGN);
let nFrame = 0, nGpuLog = 0;
const benchStart = () => { nFrame = nGpuLog = 0; fixedSize = false; hudEl.textContent = 'Benchmark running: 60 s at 2560x1440'; };
onFrame = (dtr) => { if (bench && F[FLT] > 0.5 && nFrame < LOGN) logFrame[nFrame++] = dtr; };
onGpuTime = (ms) => { if (bench && F[FLT] > 0.5 && nGpuLog < LOGN) logGpu[nGpuLog++] = ms; };
benchDone = () => {
  const st = (a, n) => { const s = Array.from(a.subarray(0, n)).sort((x, y) => x - y); let sum = 0; for (const v of s) sum += v; return { n, avg: sum / n, p99: s[min(n - 1, floor(n * 0.99))], max: s[n - 1] }; };
  const fm = (o) => `avg ${o.avg.toFixed(2)}  p99 ${o.p99.toFixed(2)}  max ${o.max.toFixed(2)} ms  (${o.n} samples)`;
  const f = st(logFrame, nFrame), g = nGpuLog ? st(logGpu, nGpuLog) : null;
  hudEl.textContent = `Fly-through ${rw}x${rh}\nframe  ${fm(f)}\nGPU    ${g ? fm(g) : 'timestamp-query unavailable'}\n${powerStr()}`;
  window.benchResult = { width: rw, height: rh, frame: f, gpu: g, power: powerStr() };
  resize();
};
