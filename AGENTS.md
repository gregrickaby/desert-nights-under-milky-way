# Agent instructions

A desert night under the Milky Way, rendered in real time in the browser. The goal is hyperrealism: a frame should read as a photograph of the place, not as a game. The site is live at https://gregrickaby.github.io/desert-nights-under-milky-way/. The project is one self-contained `index.html`, everything made by code. [README.md](README.md) leads with it and covers the scene, the controls and the build.

## Direction

The project is a one-file procedural demo in the spirit of [Abyssal Garden](https://github.com/Noniv/abyssal-garden) and [web-ocean](https://github.com/Noniv/web-ocean). [prompt.txt](prompt.txt) is the original brief and still describes what the place contains: scene, sound, critters, easter eggs, camera and VR.

The current work raises fidelity inside the single file. A multi-file WebGPU rewrite was tried and dropped; its source is in git history at `2b51a14` under `engine/`. Port ideas and code from it into `src/` when they help: the physical-unit sky and star catalogue. Its deferred-only passes (GTAO, contact shadows, TAAU) don't fit the forward renderer.

## Hard rules

- The deliverable is one HTML file. No asset files, no second page, nothing fetched at runtime. File size may grow when realism needs it.
- No libraries, engines or frameworks at runtime. Only open web standards: WebGPU and WGSL, Web Audio and AudioWorklet, WebXR. Write the code yourself, including math and noise.
- Everything is made by code: meshes, textures and impulse responses are generated at load time. No scanned, downloaded or hand-authored assets.
- Build and verification tools are dev dependencies and never reach the page. Keep them few: `esbuild` builds the file, `puppeteer-core` drives Chrome for verification, and `lefthook` runs `npm run check` before each push.
- Target current stable Chrome on desktop and Safari on iOS. Check each optional WebGPU feature at startup; a missing one drops to a simpler path, never to a broken page.

## Priorities

When they conflict, in this order:

1. Realism of the picture and the sound
2. Stable frame pacing: 60 fps on a MacBook Pro M1 Max, the main development machine
3. Load time and file size

## Engineering rules

- No garbage in the frame loop. No `new`, array or object literals, closures, spread, `map`/`filter` or template strings in the frame loop or anything it calls. Preallocate typed arrays and GPU buffers and write into them.
- Linear HDR until the final pass. Exposure, white balance and noise come from the camera and eye model in `SH_POST`, not artistic tone curves. The eye meters each frame in `SH_EXPO` and never adapts brighter than the night exposure.
- HDR output: when `matchMedia('(dynamic-range: high)')` matches, the canvas is `rgba16float` with `toneMapping: { mode: 'extended' }` and `display-p3`; otherwise SDR sRGB. VR, the camera viewfinder and saved photos stay SDR. Both paths share one grade: the curve matches SDR through shadows and midtones, and only highlights, bright stars and their glare use the headroom. `HDR_PEAK` is an assumed headroom, since the web can't query the real one. The SDR picture must not look like a clipped HDR one. Follow a mid-session switch between displays. `?sdr` forces SDR, and `?linear` or `?encoded` overrides the canvas encoding probe.
- Thin and small things (spines, grass, fur, stars) must stay stable in motion.
- Every sound reaches the realism of the string-section jump scare: layered, humanized voices (ensembles, jitter, noise, body or formant filters, real reverb or air absorption), never a bare oscillator with linear ramps. No samples, no libraries, fixed audio graph. A sound like a 16-bit game fails. Render a WAV (`node tools/verify.mjs audio scare` or similar) so Greg can listen.
- Audio: build the graph at init and reuse pooled voices. No `AudioNode` creation per event.

## Layout

`build.mjs` concatenates `src/*.js` in a fixed order into one async function inside `template.html`, minifies the JS, the WGSL in `/*wgsl*/` literals and the CSS, and writes `index.html`.

- `src/math.js`: noise, matrices and mesh-building helpers.
- `src/shaders.js`: the world layout at the top (mesas, domes, the slot canyon, the galactic axes), then every WGSL pass: terrain, sandstone, sky bake, shadows, scene, bloom and `SH_POST`.
- `src/world.js`: meshes for rocks, plants, animals, the truck and windmill, and where everything stands.
- `src/main.js`: the renderer, input, viewpoints, the flight path and the animals.
- `src/eggs.js`, `src/photo.js`, `src/audio.js`, `src/vr.js`: the easter eggs, the long-exposure camera and benchmark, the soundscape, and VR.
- `src/dev.js`: the `window.dn` hooks for `tools/verify.mjs`, only in `dev.html`.

## Conventions

- World axes: +y up, +x west, +z north. The start faces −z, south towards the galactic core, and one arch must frame the core from the starting view.
- Define the world layout once and share it with every shader, so collision, placement and rendering agree.
- Dither dark gradients. The world edge must never be visible from the starting area.
- Comments say what the code does, in short lowercase lines.
- Don't remove the easter eggs. They're intentional.

## Build and check

```bash
npm install
npm run check
```

`npm run check` bundles and minifies in memory to catch syntax errors and writes nothing. `npm run build` writes `index.html`, `npm run build:readable` an unminified one, and `npm run build:dev` writes `dev.html` with the verification hooks. `npm run dev` serves the project root on port 8080; QA at `http://localhost:8080/dev.html` after `npm run build:dev`.

CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm run build` on every pull request. `.github/workflows/pages.yml` builds `index.html` and deploys it alone to GitHub Pages. Every change comes as a pull request. Leave `npm run build` to CI.

There are no unit tests and no linter. Don't add either unless asked.

## Verification

The three gates. Run them only when asked or when a change touches what they measure. Build `dev.html` first, then run `node tools/verify.mjs <cmd>`:

| Command | Output |
| --- | --- |
| `smoke` | Loads the page and reports console errors |
| `views [i…]` | `view1–6.png`, the fixed critic poses at 2560×1440 (`CROP=1` adds center crops) |
| `pose x y z lx ly lz light name` | One render. `light` is 0 off, 1 flashlight, 2 UV, 3 red |
| `fly [t…]` | Frames from the scripted flight (`SEQ=1` adds frame diffs) |
| `audio [scare\|fx]` | 60 s render, peak level, clipping and spectrogram |
| `bench` | `perf-report.json` with GPU timestamps and frame times |
| `photos`, `eggs` | Long-exposure camera shots and the hidden extras |

`CHROME`, `HEADED=1`, `SIZE=WxH` and `PAGE` override the defaults. Renders load with `?sdr`, because `toDataURL` clips an HDR canvas; `HDR=1` keeps HDR for checking the output path itself. The script assumes macOS Chrome with Metal. Say which machine produced every perf number.

- Visual: a critic subagent sees only the renders, never code or reasoning. Judge against real night and flashlight photography, not against games. Cover at least 2 sky views, 2 flashlight-on-critter views with eyeshine, 1 slot canyon view and 1 UV view, plus fly-through frames for shimmer, aliasing, popping, star flicker and banding. Iterate until nothing is above "minor".
- Audio: no clipping, clicks, dropouts or audible loops. HRTF panning, distance falloff and reverb in the slot canyon.
- Performance: on the M1 Max, `bench` shows GPU ≤ 14 ms average and no frame over 16.7 ms.
- A/B timing alternates old and new builds run by run (A, B, A, B), same size and mode, and reports the `perf-report.json` fields plus headless or headed. A look change goes behind a URL flag, off by default, with up to three options on one contact sheet for the user to pick; remove the flag once the pick ships.
- `docs/techniques.md` records each look or perf approach tried (pose, commit, judge, status, result); read it before that kind of work. `docs/decisions.md` lists looks and features the user decided or rejected, in their words; never re-propose a rejection.

## Don'ts

- Don't edit `index.html` or `dev.html` directly. They're generated.
- Don't split the page into more than one file, and don't add runtime libraries, CDN scripts or asset files.

## Review

Local reviews and the GitHub review (`.github/workflows/claude-code-review.yml`) both follow [docs/review.md](docs/review.md), on top of the rules above and this section. Comment `@claude review` for another pass. Both Claude workflows need the `CLAUDE_CODE_OAUTH_TOKEN` secret.

- Review `.js`, `.mjs`, `.json`, `.yml` and Markdown. Skip `index.html` and `dev.html`.
- Frame loop: no garbage in `main.js`'s frame loop or anything it calls. Buffers and typed arrays are preallocated.
- WGSL: bind groups and struct layouts match the JS that writes them (sizes, alignment, padding, offsets). World constants come from the layout at the top of `shaders.js`.
- Shading: linear HDR, exposure from the camera and eye model, and the SDR and HDR paths sharing one grade.
- Boundaries: zero-length vectors, the first frame, a resize or HDR display switch mid-session, VR and photo mode.
- Leftovers: meshes, shaders, uniforms and `window.dn` hooks nothing uses.
- Blockers: the page fails to load or throws, a missing feature breaks the page, garbage in the frame loop, a second file or a runtime dependency ships.
- Checks: `npm run check`.
- QA: `npm run build:dev`, then `http://localhost:8080/dev.html`. Look at the frame and the console. Don't run `tools/verify.mjs` unless asked; when the diff changes what a gate measures, name the gate and its command.

## Commits

`commit` reads this section.

- Ships by PR: work on a branch (`issue-<n>` for an issue), open a PR with `gh pr create`, and never commit or push to `main`. Once `claude[bot]` approves the last push and each finding is settled, turn on auto-merge (`gh pr merge --auto --merge`). Turn it off before another push, and never merge directly. Greg merges PRs that get no review: Dependabot, forks, and PRs that edit `claude-code-review.yml`. CI runs `npm run check` and `npm run build` on each PR; the merge deploys to GitHub Pages.
- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Commit `index.html` with the `src/` change that regenerated it, never on its own. `dev.html` is ignored.
