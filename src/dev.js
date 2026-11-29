// ============================================================================
// development tools: only in dev.html (npm run build:dev), never in index.html
// ============================================================================
// window.dn lets a script (tools/verify.mjs) hold poses, grab frames, take photos and render the soundtrack.
gpu.addEventListener('uncapturederror', (e) => console.error('GPU: ' + e.error.message));
{
  let waitN = 0, waitR = null, hold = -1;
  const frames = (n) => new Promise((r) => { waitN = n; waitR = r; });
  const prevFrame = onFrame;
  onFrame = (dtr) => { prevFrame(dtr); if (waitR && --waitN <= 0) { const r = waitR; waitR = null; r(); } };
  const draw = render;
  render = () => { if (hold >= 0) { flyAt(hold); F[LYAW] = F[YAW]; F[LPIT] = F[PIT]; } draw(); };
  const begin = (w, h) => { eggsOn = false; auto = true; started = true; openMenu(false); fixedSize = true; fixedW = w; fixedH = h; rscale = 1; flying = 0; bench = false; if (mode) setMode(0); };
  window.dn = {
    dbg: () => ({ nGlow, glow: Array.from(dynGlow.slice(0, 36)), cam: [F[CX], F[CY], F[CZ]], lp: Array.from(GF.slice(O_LP, O_LP + 12)), anim: Array.from(animData.slice(0, 12)) }),
    // show one of the strangers in front of the camera at a viewpoint, for a test render
    async egg(k, w = 1600, h = 900) {
      begin(w, h); hold = -1; goView(0); light = k < 2 ? 1 : 0; exSnap = 2; eggsOn = true;
      if (k === 0) { light = 0; F[PIT] = F[LPIT] = -0.05; E[A_X] = F[CX] + 0.8; E[A_Z] = F[CZ] - 6; E[A_ON] = 1; E[A_T] = -0.3; E[S_T] = 99; await frames(6); }
      if (k === 1) { light = 0; F[PIT] = F[LPIT] = 0.03; E[S_X] = F[CX] - 2.5; E[S_Z] = F[CZ] - 18; E[S_ON] = 2; E[S_LOOK] = 0; E[A_T] = 99; await frames(6); }
      if (k === 2) { F[YAW] = F[LYAW] = atan2(170 + F[CX], 345 + F[CZ]); F[PIT] = 0.42; E[U_ON] = 1; E[U_T] = -3; await frames(6); }
      const u = cv.toDataURL('image/png'); eggsOn = false; E[A_ON] = E[S_ON] = E[U_ON] = 0; return u;
    },
    // the eye's adaptation: exposure now, the exposure the meter asks for before the clamp, the key luminance and the 99th percentile
    async expo() {
      const b = gpu.createBuffer({ size: 16, usage: BU.COPY_DST | BU.MAP_READ }), enc = gpu.createCommandEncoder();
      enc.copyBufferToBuffer(exBuf, 0, b, 0, 16); gpu.queue.submit([enc.finish()]); await b.mapAsync(GPUMapMode.READ);
      const [now, want, key, p99] = new Float32Array(b.getMappedRange().slice(0)); b.destroy(); return { now, want, key, p99 };
    },
    info: () => ({ place: PLACE, truckY: groundH(...PLACE.truck), tris: TRIS, hasTS, out: PF[10], peak: outPeak, outLinear, outProbe, gpu: adapter.info ? `${adapter.info.vendor} ${adapter.info.architecture} ${adapter.info.device} ${adapter.info.description}` : '' }),
    // a fixed viewpoint
    async view(i, w = 2560, h = 1440) { begin(w, h); hold = -1; goView(i); await frames(8); return cv.toDataURL('image/png'); },
    // an arbitrary pose: position, look-at point, flashlight 0 off / 1 on / 2 ultraviolet / 3 red
    async pose(x, y, z, lx, ly, lz, l = 0, w = 2560, h = 1440) {
      begin(w, h); hold = -1; y += groundH(x, z); ly += groundH(lx, lz); F[CX] = x; F[CY] = y; F[CZ] = z; F[YAW] = F[LYAW] = atan2(x - lx, z - lz); F[PIT] = F[LPIT] = atan2(ly - y, hypot(lx - x, lz - z));
      light = l ? 1 : 0; lamp = l > 1 ? l - 1 : 0; exSnap = 2; await frames(8); return cv.toDataURL('image/png');
    },
    // the flight frozen at time t, then n consecutive frames from there
    async fly(t, n = 1, w = 2560, h = 1440) {
      begin(w, h); hold = t; exSnap = 2; await frames(4); const out = [cv.toDataURL('image/png')];
      for (let i = 1; i < n; i++) { hold = t + i / 60; await frames(1); out.push(cv.toDataURL('image/png')); }
      hold = -1; return out;
    },
    // take a photo from viewpoint i with the given settings (indices into the option lists)
    async photo(i, cam) {
      begin(1920, 1080); hold = -1; goView(i); if (cam.light !== undefined) { light = cam.light ? 1 : 0; }
      CAM.forEach((_, k) => { if (cam.set[k] !== undefined) CAM[k] = cam.set[k]; });
      await frames(4); setMode(1); await frames(2); startExposure();
      while (mode !== 3) await frames(1);
      const url = shotEl.toDataURL('image/jpeg', 0.92), label = $('ex').textContent; setMode(0); return { url, label };
    },
    async bench() { begin(2560, 1440); fixedSize = false; hold = -1; delete window.benchResult; startFlight(true); while (!window.benchResult) await frames(30); return window.benchResult; },
    // render the first 60 s of the soundtrack along the flight, offline, and measure it
    // mode 'scare': 30 s with the visitor's riser and stabs at 6 s and the tall one's stab at 22 s
    // mode 'fx': 76 s from the start pose, each effect in turn (see FX); both return a wav too
    async audio(mode) {
      const scare = mode === 'scare', fx = mode === 'fx', sr = 44100, T = scare ? 30 : fx ? 76 : 60, oc = new OfflineAudioContext(2, sr * T, sr), snd = mkSound(oc);
      if (fx) snd.hold();
      F[WHEEL] = 0;
      for (let t = 0; t < T; t += 0.1) {
        flyAt(fx ? 0 : t); F[TIME] = t; F[GUST] = clamp(0.35 + 0.4 * sin(t * 0.11) + 0.3 * sin(t * 0.047 + 2) + 0.15 * sin(t * 0.31 + 1), 0, 1);
        if (fx) {
          const at = (s) => abs(t - s) < 0.05, x = F[CX], y = F[CY], z = F[CZ];
          F[GUST] = 0.3;
          // 9-15 s walking up to a rattlesnake's rock from 8.5 m to 2.5 m, 17-26 s by the windmill in a strong wind
          if (t > 9 && t < 15) { const p = SPOTS.rattle[0]; F[CX] = p[0] + 8.5 - (t - 9); F[CY] = p[1] + 1.2; F[CZ] = p[2]; }
          if (t > 17 && t < 26) { F[CX] = PLACE.mill[0] + 14; F[CZ] = PLACE.mill[1]; F[CY] = groundH(F[CX], F[CZ]) + 1.7; F[GUST] = 0.8; }
          if (at(1)) snd.click(t + 0.1, 1); if (at(2.5)) snd.click(t + 0.1, 2);
          if (at(4)) snd.scurry(x + 3, y - 1.5, z - 4, true, t + 0.1); if (at(6.5)) snd.scurry(x - 1, y - 1.5, z - 3, false, t + 0.1);
          if (at(28)) snd.owls(t + 0.1); if (at(44)) snd.pack(t + 0.1); if (at(58)) snd.ufo(t + 0.1, -170, 190, -345); if (at(71)) snd.beam(t + 0.1, x, y - 1, z - 7);
        }
        F[WHEEL] += 0.1 * wheelRate(F[GUST]);
        snd.tick(t);
        if (fx && abs(t - 36) < 0.05) snd.poorwill(t + 0.1);
        if (!fx && (abs(t - 10.5) < 0.05 || abs(t - 46) < 0.05)) snd.click(t + 0.1, 1);
        if (!fx && abs(t - 16) < 0.05) snd.scurry(F[CX] + 3, F[CY] - 1.5, F[CZ] - 4, true, t + 0.1);
        if (!fx && abs(t - 33) < 0.05) snd.scurry(F[CX] + 1, F[CY] - 1.5, F[CZ] - 3, false, t + 0.1);
        if (scare && abs(t - 6) < 0.05) snd.riser(t + 0.1);
        if (scare && abs(t - 22) < 0.05) snd.sting(t + 0.1, 1);
      }
      const b = await oc.startRendering(), ch = [b.getChannelData(0), b.getChannelData(1)], n = b.length;
      let peak = 0, clipped = 0, sum = 0, jump = 0;
      for (const c of ch) for (let i = 0; i < n; i++) { const a = abs(c[i]); if (a > peak) peak = a; if (a >= 0.999) clipped++; sum += a * a; if (i && abs(c[i] - c[i - 1]) > jump) jump = abs(c[i] - c[i - 1]); }
      // spectrogram: 1200 columns of a 2048-point FFT, log frequency 40 Hz .. 16 kHz
      const FN = 2048, Wd = 1200, Hh = 420, c = document.createElement('canvas'); c.width = Wd; c.height = Hh; const g = c.getContext('2d'), img = g.createImageData(Wd, Hh);
      const re = new Float32Array(FN), im = new Float32Array(FN), win = Float32Array.from({ length: FN }, (_, i) => 0.5 - 0.5 * cos(TAU * i / FN));
      const fft = () => {
        for (let i = 1, j = 0; i < FN; i++) { let bit = FN >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; } }
        for (let len = 2; len <= FN; len <<= 1) { const ang = -TAU / len; for (let i = 0; i < FN; i += len) for (let k = 0; k < len / 2; k++) { const wr = cos(ang * k), wi = sin(ang * k), a = i + k, bb = a + len / 2, xr = re[bb] * wr - im[bb] * wi, xi = re[bb] * wi + im[bb] * wr; re[bb] = re[a] - xr; im[bb] = im[a] - xi; re[a] += xr; im[a] += xi; } }
      };
      for (let x = 0; x < Wd; x++) {
        const s0 = floor(x / Wd * (n - FN));
        for (let i = 0; i < FN; i++) { re[i] = (ch[0][s0 + i] + ch[1][s0 + i]) * 0.5 * win[i]; im[i] = 0; }
        fft();
        for (let y = 0; y < Hh; y++) {
          const f = 40 * (16000 / 40) ** (1 - y / Hh), k = clamp(round(f / sr * FN), 1, FN / 2 - 1), db = 20 * Math.log10(hypot(re[k], im[k]) / (FN / 4) + 1e-9), v = clamp((db + 100) / 80, 0, 1), o = (x + y * Wd) * 4;
          img.data[o] = 255 * clamp(v * 3 - 1, 0, 1); img.data[o + 1] = 255 * clamp(v * 3 - 2, 0, 1); img.data[o + 2] = 255 * clamp(v < 0.5 ? v * 2 : 2 - v * 2 + (v - 0.66) * 3, 0, 1); img.data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      const db = (v) => +(20 * Math.log10(v + 1e-12)).toFixed(2);
      const v = new DataView(new ArrayBuffer(44 + n * 4)), w = (o, str) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, str.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
      for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) v.setInt16(44 + i * 4 + c * 2, clamp(ch[c][i], -1, 1) * 32767, true);
      const wav = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(new Blob([v.buffer], { type: 'audio/wav' })); });
      return { wav, seconds: T, sampleRate: sr, peak: +peak.toFixed(4), peakDb: db(peak), rmsDb: db(sqrt(sum / (2 * n))), clippedSamples: clipped, largestSampleJump: +jump.toFixed(4), spectrogram: c.toDataURL('image/png') };
    },
  };
}
