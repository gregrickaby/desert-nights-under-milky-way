// ============================================================================
// VR: WebXR headsets, fed from the WebGPU canvas through a WebGL2 layer
// ============================================================================
// Each frame renders both eyes side by side into the canvas, copies the canvas into a WebGL2 texture and blits each
// half into the headset's framebuffer. F[CX..CZ] is the head; the eyes, hand and room-scale steps are offsets from it,
// turned by the world yaw F[VYAW] that the right stick snaps.
let xs = null, xref = null, xgl = null, xlayer = null, xtex = null, xfbo = null, texW = 0, texH = 0, vrView = 0, turnHeld = 0;
const EB = new Float32Array(9), V3 = new Float32Array(3), BT = new Uint8Array(16);
const vrPass = { colorAttachments: [{ view: null, loadOp: 'clear', storeOp: 'store' }] };
// (x, y, z) from the headset's space, turned by the world yaw, into V3
const rotY = (x, y, z) => { const c = cos(F[VYAW]), s = sin(F[VYAW]); V3[0] = x * c + z * s; V3[1] = y; V3[2] = z * c - x * s; };
const dead = (v, d) => (abs(v) > d ? v : 0);
// true on the frame button k goes down
const press = (k, on) => { const was = BT[k]; BT[k] = on ? 1 : 0; return on && !was; };
const held = (bt, i) => i < bt.length && bt[i].pressed;

const xrFrame = (now, xf) => {
  if (!xs) return;
  xs.requestAnimationFrame(xrFrame);
  const pose = xf.getViewerPose(xref);
  if (!pose) return;
  const dtr = advance(now), dt = F[DT], views = pose.views, nv = min(views.length, 2), hm = pose.transform.matrix;
  const vp0 = xlayer.getViewport(views[0]); vrW = vp0.width; vrH = vp0.height;
  resize();
  // recenter after a viewpoint: keep the head where it is and turn the world so you face the viewpoint's way
  if (vrC) { F[VYAW] = F[YAW] - atan2(hm[8], hm[10]); F[HX] = hm[12]; F[HY] = hm[13]; F[HZ] = hm[14]; vrC = 0; }
  // walking around the room moves the head, but not into rock
  rotY(hm[12] - F[HX], hm[13] - F[HY], hm[14] - F[HZ]); F[HX] = hm[12]; F[HY] = hm[13]; F[HZ] = hm[14];
  const nx = F[CX] + V3[0], nz = F[CZ] + V3[2]; F[CY] += V3[1];
  if (groundH(nx, nz) + 0.15 < F[CY]) { F[CX] = nx; F[CZ] = nz; }
  // controllers: left stick moves, right stick snap-turns and rises or sinks, grip or stick click goes faster,
  // right trigger flashlight, left trigger cycles white, ultraviolet and red, A or X next viewpoint, B or Y mute
  F[AXF] = F[AXS] = F[AXU] = F[AXB] = 0;
  let hand = null;
  const srcs = xs.inputSources;
  for (let i = 0; i < srcs.length; i++) {
    const src = srcs[i], gp = src.gamepad, r = src.handedness === 'right' ? 1 : 0;
    if (r) hand = xf.getPose(src.targetRaySpace, xref);
    if (!gp) continue;
    const ax = gp.axes, bt = gp.buttons, n = ax.length, x = n > 3 ? ax[2] : n > 1 ? ax[0] : 0, y = n > 3 ? ax[3] : n > 1 ? ax[1] : 0, k = r * 8;
    if (r) {
      F[AXU] = -dead(y, 0.25);
      if (!turnHeld && abs(x) > 0.7) { F[VYAW] -= (x > 0 ? 1 : -1) * 30 * DEG; turnHeld = 1; } else if (abs(x) < 0.3) turnHeld = 0;
    } else { F[AXS] = dead(x, 0.15); F[AXF] = -dead(y, 0.15); }
    if (held(bt, 1) || held(bt, 3)) F[AXB] = 1;
    if (press(k, held(bt, 0))) { if (r) light ^= 1; else { lamp = (lamp + 1) % 3; light = 1; } clickSound(); }
    if (press(k + 1, held(bt, 4))) { vrView = (vrView + 1) % VIEW.length; goView(vrView); }
    if (press(k + 2, held(bt, 5))) toggleMute();
  }
  // a viewpoint chosen this frame recenters on the next one
  if (!vrC) {
    rotY(-hm[8], -hm[9], -hm[10]); F[YAW] = atan2(-V3[0], -V3[2]); F[PIT] = asin(clamp(V3[1], -1, 1));
    move(dt);
  }
  basis(CB, F[YAW], F[PIT]);
  // the flashlight is in the right hand, or held low by the head when there is no controller
  if (hand) {
    const m = hand.transform.matrix;
    rotY(m[12] - F[HX], m[13] - F[HY], m[14] - F[HZ]); F[LHX] = F[CX] + V3[0]; F[LHY] = F[CY] + V3[1]; F[LHZ] = F[CZ] + V3[2];
    rotY(-m[8], -m[9], -m[10]); F[LYAW] = atan2(-V3[0], -V3[2]); F[LPIT] = asin(clamp(V3[1], -1, 1));
  } else {
    let d = F[YAW] - F[LYAW]; d -= round(d / TAU) * TAU; const k = 1 - exp(-dt * 14); F[LYAW] += d * k; F[LPIT] += (F[PIT] - F[LPIT]) * k;
    F[LHX] = F[CX] + CB[0] * 0.13 - CB[3] * 0.15 + CB[6] * 0.1; F[LHY] = F[CY] + CB[1] * 0.13 - CB[4] * 0.15 + CB[7] * 0.1; F[LHZ] = F[CZ] + CB[2] * 0.13 - CB[5] * 0.15 + CB[8] * 0.1;
  }
  F[ADAPT] += ((light && !lamp ? 0.45 : 1) - F[ADAPT]) * (1 - exp(-dt * (light ? 2.5 : 0.22)));
  simulate(dt); turnOwl();
  // each eye is its own submit, so it can reuse the main uniforms and targets; the second eye reuses the shadow map
  const hx = F[CX], hy = F[CY], hz = F[CZ], tv = ctx.getCurrentTexture().createView();
  PF[0] = EXPO * F[ADAPT]; PF[1] = 0; PF[2] = (F[TIME] * 60) % 1000; PF[3] = 0; PF[7] = rw / vrW;
  for (let i = 0; i < nv; i++) {
    const v = views[i], em = v.transform.matrix, pr = v.projectionMatrix, last = i === nv - 1;
    rotY(em[0], em[1], em[2]); EB[0] = V3[0]; EB[1] = V3[1]; EB[2] = V3[2];
    rotY(em[4], em[5], em[6]); EB[3] = V3[0]; EB[4] = V3[1]; EB[5] = V3[2];
    rotY(-em[8], -em[9], -em[10]); EB[6] = V3[0]; EB[7] = V3[1]; EB[8] = V3[2];
    rotY(em[12] - F[HX], em[13] - F[HY], em[14] - F[HZ]); F[CX] = hx + V3[0]; F[CY] = hy + V3[1]; F[CZ] = hz + V3[2];
    // the eye's off-axis projection: the same reversed-depth infinite perspective, with its centre shifted
    setView(gMain, EB, rw, rh, 1 / pr[5], pr[8], pr[9], F[SKYT], 0, 1, 0, pr[5] / pr[0]);
    buildLists(light && i === 0);
    const enc = gpu.createCommandEncoder();
    if (hasTS) mainPass.timestampWrites = i === 0 && !light ? mainTS : undefined;
    drawScene(enc, mainPass, PMS, bgMain, bgShMain, i > 0); glare(enc);
    PF[8] = i * vrW; gpu.queue.writeBuffer(postU, 0, PF);
    vrPass.colorAttachments[0].view = tv; vrPass.colorAttachments[0].loadOp = i ? 'load' : 'clear'; vrPass.timestampWrites = last ? postPass.timestampWrites : undefined;
    const ps = enc.beginRenderPass(vrPass); ps.setViewport(i * vrW, 0, vrW, vrH, 0, 1); ps.setPipeline(postPipe); ps.setBindGroup(0, postBG); ps.draw(3); ps.end();
    const read = last && hasTS && !qBusy;
    if (read) { enc.resolveQuerySet(qs, 0, 2, qb, 0); enc.copyBufferToBuffer(qb, 0, qr, 0, 16); }
    gpu.queue.submit([enc.finish()]);
    if (read) { qBusy = true; qr.mapAsync(GPUMapMode.READ).then(qDone); }
  }
  F[CX] = hx; F[CY] = hy; F[CZ] = hz;
  // canvas to the headset, flipped because the canvas starts at the top and GL at the bottom
  const g = xgl;
  g.bindTexture(g.TEXTURE_2D, xtex);
  if (texW !== W || texH !== H) { texW = W; texH = H; g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, cv); }
  else g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, g.RGBA, g.UNSIGNED_BYTE, cv);
  g.bindFramebuffer(g.READ_FRAMEBUFFER, xfbo); g.bindFramebuffer(g.DRAW_FRAMEBUFFER, xlayer.framebuffer);
  for (let i = 0; i < nv; i++) {
    const vp = xlayer.getViewport(views[i]);
    g.blitFramebuffer(i * vrW, vrH, (i + 1) * vrW, 0, vp.x, vp.y, vp.x + vp.width, vp.y + vp.height, g.COLOR_BUFFER_BIT, g.LINEAR);
  }
  tuneRes(dtr);
};

const vrEnd = () => {
  xs = xlayer = null; vrOn = false; rscale = 1; F[AXF] = F[AXS] = F[AXU] = F[AXB] = 0; BT.fill(0); configureOut();
  openMenu(true); resize();
  requestAnimationFrame((t) => { F[LAST] = t; requestAnimationFrame(frame); });
};
const vrStart = async () => {
  if (xs) return;
  let s;
  try { s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] }); }
  catch (e) { tip('VR did not start: ' + e.message); return; }
  try {
    if (!xgl) {
      xgl = document.createElement('canvas').getContext('webgl2', { xrCompatible: true, alpha: false, antialias: false, depth: false });
      if (!xgl) throw Error('WebGL2 is not available');
      xtex = xgl.createTexture(); xgl.bindTexture(xgl.TEXTURE_2D, xtex);
      xgl.texParameteri(xgl.TEXTURE_2D, xgl.TEXTURE_MIN_FILTER, xgl.LINEAR); xgl.texParameteri(xgl.TEXTURE_2D, xgl.TEXTURE_MAG_FILTER, xgl.LINEAR);
      xfbo = xgl.createFramebuffer(); xgl.bindFramebuffer(xgl.READ_FRAMEBUFFER, xfbo);
      xgl.framebufferTexture2D(xgl.READ_FRAMEBUFFER, xgl.COLOR_ATTACHMENT0, xgl.TEXTURE_2D, xtex, 0);
    }
    xlayer = new XRWebGLLayer(s, xgl, { antialias: false, depth: false, alpha: false });
    s.updateRenderState({ baseLayer: xlayer });
    xref = await s.requestReferenceSpace('local-floor').catch(() => s.requestReferenceSpace('local'));
  } catch (e) { xlayer = null; s.end().catch(() => {}); tip('VR did not start: ' + e.message); return; }
  xs = s; s.addEventListener('end', vrEnd);
  if (flying) stopFlight(); if (mode) setMode(0);
  if (!started) { started = true; $('go').textContent = 'Resume'; }
  startAudio(); openMenu(false);
  vrOn = true; configureOut(); vrC = 1; texW = texH = 0; tune = 0; F[LAST] = performance.now();
  s.requestAnimationFrame(xrFrame);
};
// the VR button only shows when a headset can be used
navigator.xr?.isSessionSupported('immersive-vr').then((ok) => ok && body.add('xr'), () => {});
$('vr').onclick = vrStart;
