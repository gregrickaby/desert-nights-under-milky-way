// Drives dev.html in Chrome and saves renders, photos, the audio report and the benchmark to verification.
//   node tools/verify.mjs smoke | views | fly | photos | audio [scare|fx] | bench | pose x y z lx ly lz light name
// Build dev.html first: npm run build:dev. PAGE=engine runs the new engine instead (QUERY=?tier=low and so on).
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(root, 'verification');
mkdirSync(out, { recursive: true });
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const headless = process.env.HEADED ? false : 'new';
const browser = await puppeteer.launch({
  executablePath: CHROME, headless, defaultViewport: null, protocolTimeout: 600000,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1600,940', '--autoplay-policy=no-user-gesture-required', '--enable-webgpu-developer-features',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') { errors.push(t); console.log(`[${m.type()}] ${t.slice(0, 1500)}`); } });
page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror] ' + e.message); });
const t0 = Date.now();
// PAGE=engine serves the new engine over http for the run; anything else is a file next to the repo root
let server = null, url;
if (process.env.PAGE === 'engine') {
  const { serve } = await import('./serve.mjs');
  server = await serve(0);
  url = `http://127.0.0.1:${server.address().port}/engine/${process.env.QUERY || ''}`;
} else url = pathToFileURL(path.join(root, process.env.PAGE || 'dev.html')).href;
await page.goto(url);
try { await page.waitForFunction(() => document.body.classList.contains('ready') || document.body.classList.contains('err'), { timeout: 120000 }); } catch { console.log('timeout waiting for load'); }
const state = await page.evaluate(() => ({ cls: document.body.className, load: document.getElementById('load').textContent, info: window.dn?.info() }));
console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`, JSON.stringify(state));
const save = (name, url) => { const f = path.join(out, name); writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); console.log('saved ' + f); };
const [cmd, ...arg] = process.argv.slice(2);
// image helpers run in the page: a 1:1 crop, and the difference of two frames amplified 8x
const crop = (u, x, y, w, h) => page.evaluate(async (u, x, y, w, h) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, -x, -y); return c.toDataURL('image/png'); }, u, x, y, w, h);
const diff = (a, b) => page.evaluate(async (a, b) => {
  const ld = async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [c, g, g.getImageData(0, 0, c.width, c.height)]; };
  const [c, g, A] = await ld(a), [, , B] = await ld(b);
  for (let i = 0; i < A.data.length; i += 4) for (let k = 0; k < 3; k++) A.data[i + k] = Math.min(255, Math.abs(A.data[i + k] - B.data[i + k]) * 8);
  g.putImageData(A, 0, 0); return c.toDataURL('image/png');
}, a, b);
const SZ = process.env.SIZE ? process.env.SIZE.split('x').map(Number) : [2560, 1440];
try {
  if (state.cls.includes('err')) throw Error('page failed to start');
  if (cmd === 'views') for (const i of (arg.length ? arg.map(Number) : [0, 1, 2, 3, 4, 5])) { const u = await page.evaluate((i, w, h) => dn.view(i, w, h), i, ...SZ); save(`view${i + 1}.png`, u); if (process.env.CROP) save(`view${i + 1}-crop.png`, await crop(u, SZ[0] / 4, SZ[1] / 4, SZ[0] / 2, SZ[1] / 2)); }
  if (cmd === 'pose') save(`${arg[7] || 'pose'}.png`, await page.evaluate((a, w, h) => dn.pose(...a, w, h), arg.slice(0, 7).map(Number), ...SZ));
  if (cmd === 'fly') {
    const times = arg.length ? arg.map(Number) : [2, 7, 12, 16, 22, 27, 31, 36, 41, 46, 50, 54, 57, 59.5];
    for (const t of times) { const f = await page.evaluate((t, n, w, h, hold) => dn.fly(t, n, w, h, hold), t, process.env.SEQ ? 3 : 1, ...SZ, !!process.env.HOLD); if (f.length > 1) { save(`seq-${t}-frame-crop.png`, await crop(f[0], SZ[0] / 4, SZ[1] / 4, SZ[0] / 2, SZ[1] / 2)); save(`seq-${t}-diff-x8.png`, await diff(f[0], f[1])); } else save(`fly-${String(t).padStart(4, '0')}.png`, f[0]); }
  }
  if (cmd === 'photos') {
    // shutter, aperture, ISO, white balance, sensor, tracker (indices into the option lists in photo.js)
    const shots = { 'photo-default-20s-f1.8-iso3200': [5, 0, 5, 3, 0, 0], 'photo-short-4s-iso800': [2, 0, 3, 3, 0, 0], 'photo-trails-480s-f4-iso400': [10, 3, 2, 3, 0, 0],
      'photo-tracked-240s-f2.8-iso800': [9, 2, 3, 3, 0, 1], 'photo-stock-sensor-6500K': [5, 0, 5, 7, 1, 0], 'photo-iso25600-2s': [1, 0, 8, 3, 0, 0] };
    for (const [name, set] of Object.entries(shots)) { if (arg.length && !arg.some((a) => name.includes(a))) continue; const r = await page.evaluate((s) => dn.photo(0, { set: s }), set); console.log(r.label); save(name + '.jpg', r.url); }
  }
  if (cmd === 'dbg') { await page.evaluate(() => dn.view(2, 1280, 720)); console.log(JSON.stringify(await page.evaluate(() => dn.dbg()))); }
  if (cmd === 'eggs') for (const k of [0, 1, 2]) save(`egg-${k}.png`, await page.evaluate((k) => dn.egg(k), k));
  if (cmd === 'audio') {
    // audio scare: the jump-scare cues instead of the flight; audio fx: every effect in turn; both saved as a wav to listen to
    const m = ['scare', 'fx'].includes(arg[0]) ? arg[0] : '', pre = m ? 'audio-' + m : 'audio', r = await page.evaluate((m) => dn.audio(m), m);
    save(pre + '-spectrogram.png', r.spectrogram); if (r.wav) save(pre + '.wav', r.wav); delete r.spectrogram; delete r.wav;
    writeFileSync(path.join(out, pre + '-report.json'), JSON.stringify(r, null, 2)); console.log(r);
  }
  // bench [seconds [t]]: t holds the loop's pose at t seconds
  if (cmd === 'bench') { const r = await page.evaluate((a) => dn.bench(a[0], a[1]), arg.map(Number)); r.gpuInfo = state.info; writeFileSync(path.join(out, 'perf-report.json'), JSON.stringify(r, null, 2)); console.log(JSON.stringify(r, null, 2)); }
} catch (e) { console.log('FAILED: ' + e.message); }
console.log(`${errors.length} console errors/warnings`);
await browser.close();
server?.close();
