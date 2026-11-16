// boot, input, the frame loop and the window.dn hooks that tools/verify.mjs drives.
import { initGpu } from './gpu.js';
import { createRenderer } from './renderer.js';
import { buildScene, START } from './scene.js';
import { heightAt, OWL } from './world.js';
import { createShaderLoader } from './shaderload.js';
import { sin, cos, tan, sqrt, hypot, atan2, exp, clamp, max, half2, DEG, PI } from './math.js';

const body = document.body, loadEl = document.getElementById('load'), hud = document.getElementById('hud'), canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('c'));
const status = (t) => { loadEl.textContent = t; };

// shaders: fetched once each from shaders/
const loadShader = createShaderLoader((n) => fetch(new URL('shaders/' + n, import.meta.url)).then((r) => {
  if (!r.ok) throw Error('missing shader ' + n);
  return r.text();
}));

// camera and flashlight state, mutated in place
const cam = { x: START.x, y: 0, z: START.z, fx: 0, fy: 0, fz: -1, tanY: tan(30 * DEG) };
const light = { on: false, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1 };
const look = { yaw: START.yaw, pitch: -4 * DEG, eye: START.eye };
const keys = {};

let R = null, H = null, last = 0, dtEma = 1 / 60, capturing = false, wantW = 0, wantH = 0, time = 0;

const ground = (x, z) => heightAt(H, x, z);
const forward = () => {
  const cp = cos(look.pitch);
  cam.fx = -sin(look.yaw) * cp; cam.fy = sin(look.pitch); cam.fz = -cos(look.yaw) * cp;
};
// the flashlight is held low and to the right; its beam follows the view with a little lag
const placeLight = (dt) => {
  const rx = -cam.fz, rz = cam.fx, rl = hypot(rx, rz) || 1;
  light.x = cam.x + (rx / rl) * 0.22 + cam.fx * 0.15;
  light.y = cam.y - 0.35;
  light.z = cam.z + (rz / rl) * 0.22 + cam.fz * 0.15;
  const k = dt < 0 ? 1 : 1 - exp(-dt * 14);
  let fx = light.fx + (cam.fx - light.fx) * k, fy = light.fy + (cam.fy - light.fy) * k, fz = light.fz + (cam.fz - light.fz) * k;
  const l = hypot(fx, fy, fz) || 1;
  light.fx = fx / l; light.fy = fy / l; light.fz = fz / l;
};

// the owl's head: it holds still, then turns to the camera in a quick saccade once it is far enough off, round
// within its neck's reach either way of the body and tipping up or down after the camera's height. dt < 0 snaps
// it there. the yaw and pitch go to the head's extra floats packed as halves, last frame's then this frame's
const owl = { head: -1, x: 0, y: 0, z: 0, yaw: 0, cur: 0, pitch: 0, goal: 0, pgoal: 0, moving: false };
const wrap = (a) => a - 2 * PI * Math.round(a / (2 * PI));
function watch(dt) {
  if (owl.head < 0) return;
  const prev = half2(owl.cur, owl.pitch);
  const want = clamp(wrap(atan2(cam.x - owl.x, cam.z - owl.z) - owl.yaw), -OWL.turn, OWL.turn);
  const pwant = clamp(0.8 * atan2(cam.y - owl.y, hypot(cam.x - owl.x, cam.z - owl.z)), -OWL.pitch, OWL.pitch);
  if (dt < 0) { owl.cur = want; owl.pitch = pwant; const p = half2(want, pwant); R.writeExtra(owl.head, p, p); return; }
  if (!owl.moving && (Math.abs(want - owl.cur) > 0.35 || Math.abs(pwant - owl.pitch) > 0.15)) owl.moving = true;
  if (owl.moving) {
    owl.goal = want; owl.pgoal = pwant;
    const k = 1 - exp(-dt * 12);
    owl.cur += (owl.goal - owl.cur) * k;
    owl.pitch += (owl.pgoal - owl.pitch) * k;
    if (Math.abs(owl.goal - owl.cur) < 0.02 && Math.abs(owl.pgoal - owl.pitch) < 0.01) owl.moving = false;
  }
  R.writeExtra(owl.head, prev, half2(owl.cur, owl.pitch));
}

function move(dt) {
  const sp = (keys.ShiftLeft || keys.ShiftRight ? 6 : 1.4) * dt;
  const sx = -sin(look.yaw), sz = -cos(look.yaw);
  let f = 0, s = 0;
  if (keys.KeyW) f++; if (keys.KeyS) f--; if (keys.KeyD) s++; if (keys.KeyA) s--;
  cam.x += (sx * f - sz * s) * sp;
  cam.z += (sz * f + sx * s) * sp;
  if (keys.KeyE) look.eye += sp; if (keys.KeyQ) look.eye -= sp;
  look.eye = clamp(look.eye, 0.3, 60);
  cam.y = ground(cam.x, cam.z) + look.eye;
  forward();
}

function sizeToWindow() {
  if (wantW && wantH) { R.resize(wantW, wantH); return; }
  const dpr = devicePixelRatio || 1;
  R.resize(Math.max(1, Math.round(canvas.clientWidth * dpr)), Math.max(1, Math.round(canvas.clientHeight * dpr)));
}

function tick(t) {
  requestAnimationFrame(tick);
  if (capturing) return;
  const dt = last ? Math.min((t - last) / 1000, 0.25) : 1 / 60;
  last = t;
  dtEma += (dt - dtEma) * 0.05;
  time += dt;
  sizeToWindow();
  if (bench.on) bench.step(dt); else move(dt);
  placeLight(dt);
  watch(dt);
  R.frame(cam, light, dt, time, 0);
}

// a fixed pose: positions and the look target are metres, heights relative to the ground below them
function setPose(x, y, z, lx, ly, lz, lightMode) {
  cam.x = x; cam.z = z; look.eye = y; cam.y = ground(x, z) + y;
  const dx = lx - x, dy = ground(lx, lz) + ly - cam.y, dz = lz - z;
  look.yaw = atan2(-dx, -dz); look.pitch = atan2(dy, hypot(dx, dz));
  forward();
  light.on = lightMode > 0;
  light.fx = cam.fx; light.fy = cam.fy; light.fz = cam.fz;
  placeLight(-1);
}

// renders a still: history and exposure reset, then enough frames for both to settle
function still(w, h) {
  capturing = true;
  R.fixedScale = 1;
  R.resize(w, h);
  R.setScale(R.gpu.tier.maxScale);
  for (let i = 0; i < 64; i++) { watch(i === 0 ? -1 : 1 / 60); R.frame(cam, light, 1 / 60, time, i === 0 ? 1 : i < 8 ? 2 : 0); }
  const url = canvas.toDataURL('image/png');
  R.fixedScale = 0;
  capturing = false;
  return url;
}

// the critic poses: x, height, z, look x, look height, look z, light
const VIEWS = [
  [0, 1.6, 0, 0, 1.6, -100, 0],
  [0, 1.6, 0, 0, 0.3, -8, 1],
  [0.6, 1.2, -4.5, 1.2, 0.35, -7, 1],
  [0, 1.6, 0, 0, 60, -40, 0],
  [0.5, 1.6, -15, -0.5, 0.8, -9, 1],
  [40, 25, 60, 0, 1, -40, 0],
];

// benchmark: a scripted loop around the start, flashlight on for the second half
function benchPose(t, len) {
  const a = (t / len) * 2 * PI, rad = 14;
  cam.x = sin(a) * rad; cam.z = -8 + cos(a) * rad; look.eye = 1.6 + 0.4 * sin(a * 3);
  cam.y = ground(cam.x, cam.z) + look.eye;
  look.yaw = a + PI * 0.5 + 0.3 * sin(a * 2); look.pitch = -6 * DEG + 4 * DEG * sin(a * 5);
  forward();
  light.on = t > len * 0.5;
}
// frames from the benchmark loop at t seconds: a second of motion to fill the history, then n frames in a row;
// hold stops the camera half a second before them while time runs on, so any change between them is flicker
function fly(t, n, w, h, hold) {
  capturing = true;
  R.fixedScale = 1;
  R.resize(w, h);
  R.setScale(R.gpu.tier.maxScale);
  const out = [];
  for (let i = -60; i < n; i++) {
    const ft = max(t + i / 60, 0);
    const still = hold && i >= -30;
    benchPose(still ? t - 0.5 : ft, 20);
    placeLight(i === -60 || still ? -1 : 1 / 60);
    watch(i === -60 ? -1 : 1 / 60);
    R.frame(cam, light, 1 / 60, ft, i === -60 ? 1 : 0);
    if (i >= 0) out.push(canvas.toDataURL('image/png'));
  }
  R.fixedScale = 0;
  capturing = false;
  return out;
}

const bench = {
  on: false, t: 0, len: 20, at: -1, n: 0, gpu: new Float32Array(20000), pass: new Float32Array(20000 * 8), dt: new Float32Array(20000), gn: 0, scale: 0, done: null,
  step(dt) {
    this.t += dt;
    // at >= 0 holds the loop's pose at that time, for the steady cost of one view
    benchPose(this.at >= 0 ? this.at : this.t, this.at >= 0 ? 20 : this.len);
    if (this.n < this.dt.length) this.dt[this.n++] = dt * 1000;
    this.scale += R.scale;
    if (this.t >= this.len) { this.on = false; R.onGpuTime = null; this.done(); }
  },
};
const stats = (a, n) => {
  if (!n) return null;
  const s = Array.from(a.subarray(0, n)).sort((x, y) => x - y);
  let sum = 0; for (const v of s) sum += v;
  return { avg: +(sum / n).toFixed(3), p99: +s[Math.min(n - 1, Math.floor(n * 0.99))].toFixed(3), max: +s[n - 1].toFixed(3) };
};

// the slowest frames as [seconds into the run, ms, [ms per pass]], to tell a startup hitch from a steady cost
const worst = (a, n, len, k) => Array.from({ length: n }, (_, i) => i).sort((x, y) => a[y] - a[x]).slice(0, k)
  .map((i) => [+(i / n * len).toFixed(2), +a[i].toFixed(2), Array.from(bench.pass.subarray(i * 8, i * 8 + 8), (x) => +x.toFixed(2))]);
// average ms per pass over the run: cull, shadow, gbuffer, lighting, stars and spines, taa, present, exposure
const passAvg = (n) => Array.from({ length: 8 }, (_, p) => {
  let s = 0; for (let i = 0; i < n; i++) s += bench.pass[i * 8 + p];
  return +(s / max(n, 1)).toFixed(3);
});
// per frame, the gpu time spent inside the passes, without the gaps between them
const busy = (n) => {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) for (let p = 0; p < 8; p++) b[i] += bench.pass[i * 8 + p];
  return b;
};

const info = () => ({
  engine: 'core', tier: R.gpu.tier.name, tierBenchMs: R.gpu.benchMs, hdr: R.gpu.hdr, format: R.gpu.format,
  encodingProbe: R.gpu.probe, linearOut: R.gpu.linearOut,
  adapter: { vendor: R.gpu.info.vendor, architecture: R.gpu.info.architecture, description: R.gpu.info.description },
  features: R.gpu.features, output: [R.outW, R.outH], internal: [R.inW, R.inH], scale: R.scale, instances: R.instanceCount,
  owl: { x: owl.x, y: owl.y, z: owl.z, above: owl.y - ground(owl.x, owl.z), headYaw: owl.cur, headPitch: owl.pitch },
});

const notYet = (what) => () => { throw Error(what + ' is not in the new engine yet'); };

/** @type {any} */ (window).dn = {
  info,
  pose: (x, y, z, lx, ly, lz, lightMode, w, h) => { setPose(x, y, z, lx, ly, lz, lightMode); return still(w, h); },
  view: (i, w, h) => { setPose(...VIEWS[i]); return still(w, h); },
  bench: (seconds, at) => new Promise((done) => {
    bench.len = seconds || 20; bench.at = at ?? -1; bench.t = 0; bench.n = 0; bench.gn = 0; bench.scale = 0;
    R.onGpuTime = (ms) => { if (bench.gn < bench.gpu.length) { bench.pass.set(R.passMs, bench.gn * 8); bench.gpu[bench.gn++] = ms; } };
    bench.done = () => done({
      tier: R.gpu.tier.name, budgetMs: R.gpu.tier.budgetMs, seconds: bench.len, frames: bench.n,
      output: [R.outW, R.outH], meanScale: +(bench.scale / bench.n).toFixed(3),
      gpuMs: stats(bench.gpu, bench.gn), frameMs: stats(bench.dt, bench.n), passMs: passAvg(bench.gn), busyMs: stats(busy(bench.gn), bench.gn), slowGpu: worst(bench.gpu, bench.gn, bench.len, 8),
    });
    bench.on = true;
  }),
  fly, photo: notYet('the camera'), egg: notYet('the easter eggs'), audio: notYet('sound'),
};

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyF') light.on = !light.on;
  if (e.code === 'KeyH') hud.hidden = !hud.hidden;
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
canvas.addEventListener('click', () => canvas.requestPointerLock?.());
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  look.yaw -= e.movementX * 0.0022;
  look.pitch = clamp(look.pitch - e.movementY * 0.0022, -1.5, 1.5);
});

// exact device pixels when the browser reports them
new ResizeObserver((es) => {
  const e = es[0], b = e.devicePixelContentBoxSize?.[0];
  if (b) { wantW = b.inlineSize; wantH = b.blockSize; } else { wantW = 0; wantH = 0; }
}).observe(canvas);

setInterval(() => {
  if (!R || hud.hidden) return;
  const g = R.gpuMs ? R.gpuMs.toFixed(2) + ' ms gpu · ' : '';
  hud.textContent = (1 / dtEma).toFixed(0) + ' fps · ' + g + R.inW + '×' + R.inH + ' → ' + R.outW + '×' + R.outH + ' · ' + R.gpu.tier.name + (R.gpu.hdr ? ' · hdr' : '');
}, 500);

try {
  status('starting webgpu…');
  const gpu = await initGpu(canvas, loadShader);
  status('baking terrain…');
  R = await createRenderer(gpu, canvas, loadShader);
  H = R.H;
  const scene = buildScene(H);
  R.setScene(scene);
  owl.head = scene.owl.head; owl.yaw = scene.owl.yaw;
  owl.x = scene.owl.pos[0]; owl.y = scene.owl.pos[1]; owl.z = scene.owl.pos[2];
  forward();
  cam.y = ground(cam.x, cam.z) + look.eye;
  light.fx = cam.fx; light.fy = cam.fy; light.fz = cam.fz;
  sizeToWindow();
  status('');
  body.classList.add('ready');
  requestAnimationFrame(tick);
} catch (e) {
  console.error(e);
  status(e.message);
  body.classList.add('err');
}
