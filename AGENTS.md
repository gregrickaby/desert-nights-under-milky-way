# Agent instructions

A desert night under the Milky Way, rendered in real time in the browser. The goal is hyperrealism: a frame should read as a photograph of the place, not as a game. The site is live at https://gregrickaby.github.io/desert-nights-under-milky-way/, with the legacy engine at the root and the new engine at `/engine/`. The project's public identity is the single self-contained `index.html`: everything made by code, in one file of about 135 KB. [README.md](README.md) leads with it and covers the scene, the controls and the build. The new engine is a separate track, mentioned only briefly there.

## Direction

The project started as a one-file procedural demo in the spirit of [Abyssal Garden](https://github.com/Noniv/abyssal-garden) and [web-ocean](https://github.com/Noniv/web-ocean), and kept that project's limits: one HTML file, no asset files, a small bundle. Those limits are gone. The new engine pushes current WebGPU as far as it goes.

[prompt.txt](prompt.txt) is the original brief. Its scene, sound, critters, easter eggs, camera and VR sections still describe what the place contains. Its constraints and target sections no longer apply; the tiers below replace them.

## Hard rules

- No libraries, engines or frameworks at runtime. Only open web standards: WebGPU and WGSL, Web Audio and AudioWorklet, WebXR, Web Workers, ES modules, the Fetch and Compression Streams APIs. Write the code yourself, including parsers, math and noise.
- Build and verification tools are dev dependencies and never reach the page. Keep them few. `puppeteer-core` drives Chrome for verification, `typescript` with `@webgpu/types` type-checks the engine, `vitest` runs the unit tests, `esbuild` builds the legacy engine, and `lefthook` runs `npm run check` before each push.
- Everything is made by code. Heavy generation (high-resolution meshes, baked textures, impulse responses) may run ahead of time and ship as files under `assets/baked/`, but those files are a cache: a bake script in the repo regenerates every one of them. No scanned, downloaded or hand-authored assets.
- The deliverable is a static site served over HTTP(S). `file://` doesn't need to work.
- Target current stable Chrome on desktop and Safari on iOS (Chrome on iOS runs WebKit, so it's the same engine). Use the newest WebGPU features they ship (`shader-f16`, `subgroups`, `timestamp-query`, indirect drawing, and newer ones as they land). Check for each one at startup. A missing feature drops to a slower path or a lower tier, never to a broken page. Don't write fallbacks for any other browser.

## Priorities

When they conflict, in this order:

1. Realism of the picture and the sound
2. Stable frame pacing at the target spec
3. Load time

Download size is not a priority, but stream and compress anything large.

### Detail tiers

Three tiers share one renderer and differ in settings: spine and blade counts, shadow and AO quality, TAA history, and how far resolution may drop. Pick the tier from the adapter's features and a short GPU timing at startup, and let the menu override it.

Output always goes to the display's native resolution (`devicePixelRatio` included). The scene renders at a dynamic internal resolution that follows the GPU frame time and is upscaled temporally to the output. When the budget allows, the internal resolution matches the output and nothing is upscaled.

| Tier | Reference device and displays | Internal resolution | Target |
| --- | --- | --- | --- |
| High | A current desktop GPU (RTX 5070 Ti class), Chrome on Windows, 1440p | 67–100% of output per axis | 120 fps: GPU ≤ 7.5 ms average, no frame over 8.3 ms |
| Medium | MacBook Pro M1 Max, Chrome on macOS: the built-in Retina screen and a 1080p external monitor | 50–100% of output per axis | 60 fps: GPU ≤ 14 ms average, no frame over 16.7 ms |
| Low | iPhone 16 Pro, Safari on iOS | 40–67% of output per axis | 60 fps: GPU ≤ 14 ms average, no frame over 16.7 ms |

Each target holds through the 60 s scripted fly-through, with the flashlight on for at least half of it. Medium is the main development target and the tier most measurements come from. Benchmark it on both displays: the 1080p monitor should run at or near 100%, and the Retina screen has to look sharp after upscaling. The cholla bar is set on Medium. High adds density on top, and Low scales down without changing the look.

## Engineering rules

- No garbage in the frame loop. No `new`, array or object literals, closures, spread, `map`/`filter` or template strings in the frame loop or anything it calls. Preallocate typed arrays and GPU buffers and write into them.
- Keep the GPU fed by the GPU: cull and build draw lists in compute, draw indirectly. The CPU sets uniforms and records a fixed set of passes.
- Linear HDR from start to finish, in physical units. Exposure, white balance and noise come from a camera model, not artistic tone curves.
- HDR output where the display supports it. When `matchMedia('(dynamic-range: high)')` matches, configure the canvas as `rgba16float` with `toneMapping: { mode: 'extended' }` and the `display-p3` color space, so highlights (the flashlight hotspot, bright stars, eyeshine, meteors) go above SDR white. Otherwise tone map to SDR sRGB. Both paths share one grade. The SDR picture must not look like a clipped HDR one. Follow a mid-session switch between displays, for example the Retina XDR screen and the 1080p monitor.
- Anything thin or small (spines, grass, fur, stars) must be stable in motion. Temporal anti-aliasing is part of the renderer, not an option.
- Audio: build the graph at init and reuse pooled voices. No `AudioNode` creation per event. Heavy synthesis goes in an AudioWorklet.

## Engine status

The new engine is under way in `engine/`. Until the new engine matches the old one, the old engine stays in place and keeps working:

- `src/`, `template.html`, `build.mjs`: the legacy engine. It follows the old constraints and builds into the single file `index.html`. Fix it only if something breaks. Don't add features.
- `engine/`: the new engine, plain ES modules and WGSL with no build step. Serve the project root with `npm run dev` (`tools/serve.mjs`, port 8080) and open `/engine/`.
  - `gpu.js`: adapter, features, HDR canvas setup and the startup tier timing.
  - `world.js`: the shared world layout, emitted as WGSL constants ahead of every shader.
  - `scene.js`: meshes and the instance list: terrain chunks, a reference lineup of spheres, a box and cylinders, scattered stand-ins, a cholla garden south of the start with a hero plant near the corridor, and a joshua tree grove with a hero tree near the start.
  - `cholla.js`: the teddy bear cholla. Tubercled joint meshes in four shapes, a smooth far mesh per shape, the areole table the spines grow from, and `growCholla()`, which places a plant's joints as instances.
  - `joshua.js`: the joshua tree. A forked skeleton of curved branches in four shapes, furrowed bark tubes along it at two levels of detail, and the branch tips where the leaf rosettes sit as instances.
  - `owl.js`: the great horned owl. A body and a head mesh, built facing +z with the feet at the origin and the part in uv.x (body, head, eye, beak, talon, tuft, foot), and `owlPerch()`, which finds the fork in a joshua skeleton the owl stands in. One owl perches in the grove behind the start, its head on the neck pivot, its yaw and pitch packed as halves into the head's extra floats (`half2` in `math.js`); `window.dn.info().owl` gives its position for the sound.
  - `sky.js`: the sky's frame (galactic axes, celestial pole, ecliptic), sidereal rotation, the bright-star catalogue in physical units, and the meteors and satellites as pure functions of sky time.
  - `renderer.js`: GPU culling into indirect draws, the G-buffer, flashlight shadow map, GTAO, sky light as spherical harmonics, compute lighting with screen-space contact shadows, stars and streaks drawn over the sky, TAAU, exposure and present, with dynamic resolution driven by GPU timestamps. The Milky Way is baked once at startup into a mipped sky-space cube.
  - `main.js`: boot, input, the frame loop and the `window.dn` hooks.
  - `resolution.js`, `shaderload.js`: the dynamic-resolution controller and the WGSL include loader, kept pure for the unit tests.
  - `shaders/`: one WGSL file per pass. `sky.wgsl` holds the sky radiance shared by lighting, the SH pass and the stars. `lighting.wgsl` holds the sky irradiance, flashlight beam and shadow lookup shared by the deferred pass and the spines. `spines.wgsl` draws the cholla spines as camera-facing translucent ribbons, generated in the vertex shader from the areole table as indexed quads of 4 shared corners at three densities picked by the cull pass, with a hair-style BSDF under the flashlight and alpha-tested shadows. `leaves.wgsl` builds the joshua leaf rosettes in the vertex shader from one instance per branch tip: live blades in a golden-angle spiral and a skirt of dead leaves down the branch, at three densities picked by the cull pass, into the g-buffer as thin two-sided surfaces that the lighting pass lets light through. `tufts.wgsl` builds bunchgrass and twiggy brush the same way from one instance per tuft, around the joshua bases and scattered near the start. The joshua wood carries a uv that counts bark plates around and along each branch, and `gbuffer.wgsl` draws checkered cork plates and cracks on it. `wind.wgsl` is the one wind every moving plant shares; cholla stay rigid. `//#include name.wgsl` pulls in shared code. `gbuffer.wgsl` also draws the owl's barred and mottled plumage per part. Critter pupils write `normal.w = 3` with their eyeshine colour as albedo, and `lighting.wgsl` turns that into one shared eyeshine lobe (`EYESHINE`, `EYESHINE_CONE`) around the flashlight beam. `?debug=ao` shows the ambient occlusion in place of the lit scene.
- `tools/verify.mjs`: drives the legacy `dev.html` by default and the new engine with `PAGE=engine`, both through `window.dn`. The new engine has `info`, `pose`, `view`, `bench` and `fly`, which for now follows the bench loop. The rest throw until their step lands.

The order for the new engine:

1. A rendering core, in three parts:
   1. Done: GPU-driven instancing, deferred shading, TAAU with motion vectors, flashlight shadow maps, histogram exposure and HDR present.
   2. Done: ground-truth ambient occlusion and contact shadows.
   3. Done: the sky and stars ported from the legacy engine.
2. The cholla as the proof of quality: segmented joints with tubercles, thousands of instanced translucent spines per plant, and a side-by-side render under the flashlight against a reference photo. In progress: joints, spines, their shading and shadows, exposure highlight protection and a first side-by-side against a reference garden photo are in. Still open: a few frames over 16.7 ms on Medium, which also show up at a held pose with a steady 9 ms average, so they look like GPU clock or contention noise rather than scene cost; and the critic pass.
3. The rest of the scene, piece by piece, each one meeting the cholla's bar before the next one starts. In progress: the joshua tree (skeleton with a root flare, swellings, burls and leaf-base stubs, plated bark, leaf rosettes with wind and translucency, dead-leaf thatch at the tips and skirts at the forks, a grove) and patchy grass and brush around it. A great horned owl perches in one of the grove's trees with barred plumage, eyeshine under the flashlight and an upper lid that blinks (`owlBlink` in `gbuffer.wgsl`; formally step 4, built early). The body has folded wings standing off its sides, belly fluff over feathered toes and a ragged outline; the ear tufts are fans of separate feathers. The head carries one broad facial disk dished inside a raised ruff, with pale brows in a V. The disk has a black rim down its sides and under the chin. It breathes, ruffles its feathers with a shake every so often, and turns and tips its head after the camera in quick saccades (`owlMove` in `instance.wgsl`, from the time, with last frame's pose at `time - dt`). The crown rounds over from the temples and dips between the tufts, freckled with uneven pale bars. Still open: the critic pass, and the breathing and ruffle checked only in held frames, not in a recording. Add new elements with the `add-element` skill in `.claude/skills/`.
4. Sound, critters, camera, easter eggs and VR, carried over and brought up to the same bar.
5. The legacy engine is deleted once the new one covers everything in the brief.

Update this section as the steps land, and describe the new layout here once it exists.

## Conventions

- World axes: +y up, +x west, +z north. The start faces −z, south towards the galactic core, and one arch must frame the core from the starting view.
- Define the world layout once and share it with every shader, so collision, placement and rendering agree.
- Dither dark gradients. The world edge must never be visible from the starting area.
- Comments say what the code does, in short lowercase lines.
- Don't remove the easter eggs. They're intentional.

## Build and check

From the project root:

```bash
npm install
```

```bash
npm run build
```

```bash
npm run check
```

`npm run check` is the fast check for the new engine. It type-checks `engine/` (plain JS with JSDoc types, `checkJs` in `tsconfig.json`, no emitted output) and runs the unit tests in `test/`. Both must pass.

`npm run build` builds the legacy `index.html` and must also finish without errors. `npm run build:dev` writes `dev.html` for verification.

CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm run build` on every push to `main` and every pull request against it. `.github/workflows/pages.yml` deploys every push to `main` to GitHub Pages: the legacy `index.html` at the root and the new engine at `/engine/`. Maintainers work on `main` and push to it. Outside contributions come as pull requests against `main`. `lefthook.yml` runs `npm run check` before each push. Leave `npm run build` to CI.

The engine stays plain JavaScript served as-is, with no compile step. Add JSDoc types where inference falls short; don't convert files to TypeScript.

Unit tests cover what runs on the CPU: math, the world layout, scene building, the resolution controller and the shader loader. Keep that logic in pure modules so it can be tested without a GPU. Rendering is checked by the verification gates below, not by unit tests. There is no linter. Don't add one unless asked.

## Verification

The three gates. Run them only when asked or when a change touches what they measure.

Build `dev.html` first, then run `node tools/verify.mjs <cmd>`. For the new engine, prefix `PAGE=engine`; no build is needed:

| Command | Output |
| --- | --- |
| `smoke` | Loads the page and reports console errors |
| `views [i…]` | `view1–6.png`, the fixed critic poses at 2560×1440 (`CROP=1` adds center crops) |
| `pose x y z lx ly lz light name` | One render. `light` is 0 off, 1 flashlight, 2 UV, 3 red |
| `fly [t…]` | Frames from the scripted flight (`SEQ=1` adds frame diffs; `HOLD=1` stops the camera first, so the diff shows only flicker) |
| `audio` | 60 s render, peak level, clipping and spectrogram |
| `bench [s [t]]` | `perf-report.json` with GPU timestamps and frame times (avg, p99, max) and per-pass times (overlapping on Apple GPUs, so compare runs, don't sum them); `t` holds the loop's pose at `t` seconds |
| `photos`, `eggs` | Long-exposure camera shots and the hidden extras |

`CHROME`, `HEADED=1`, `SIZE=WxH` and `PAGE` override the defaults. The script assumes macOS Chrome with Metal. Perf numbers from an M1 Max count for the Medium tier only. High and Low need their own devices. Say which machine and tier produced every number.

- Visual: a critic subagent sees only the renders and recordings, never code or reasoning. Judge against real night and flashlight photography, not against games. It covers at least 2 sky views, 2 flashlight-on-critter views with eyeshine, 1 slot canyon view and 1 UV view, plus fly-through frames for shimmer, aliasing, popping, star flicker and banding. Iterate until nothing is above "minor".
- Audio: no clipping, clicks, dropouts or audible loops. HRTF panning, distance falloff and reverb in the slot canyon.
- Performance: `bench` must meet the target of the tier it ran on.

## Don'ts

- Don't edit `index.html` or `dev.html` directly. They're generated.
- Don't add runtime libraries, CDN scripts or assets that can't be regenerated from the repo.
- Don't trade realism for download size.

## Review

`code-review` reads this section on top of the rules above.

- Review `.js`, `.mjs`, `.wgsl`, `.json`, and Markdown. Skip `index.html`, `dev.html`, and `assets/baked/` except its bake script.
- Frame loop: no `new`, array or object literals, closures, spread, `map`/`filter`, or template strings in the loop or anything it calls. Follow calls out of `main.js`'s loop and the renderer's per-frame code. Buffers and typed arrays are preallocated.
- GPU-driven: culling and draw lists stay in compute with indirect draws. Flag new per-object CPU work or draw calls.
- Shading: linear HDR in physical units, exposure from the camera model, no artistic tone curves. Thin things stay stable under TAA.
- WGSL: shared code goes through `//#include`, world constants come from `world.js`, and bind groups and struct layouts match the JS that writes them (sizes, alignment, padding, offsets).
- Boundaries: zero-length vectors, empty instance lists, the first and last frame, a resize or HDR display switch mid-session.
- Legacy engine: a change to `src/`, `template.html`, or `build.mjs` that adds a feature instead of fixing a break.
- Leftovers include meshes, shaders, includes, uniforms, and `window.dn` hooks.
- Blockers: the page fails to load or throws, a missing feature breaks the page instead of dropping a tier, garbage in the frame loop, or a runtime dependency or unregenerable asset ships.
- Checks: `npm run check`.
- QA: `http://localhost:8080/engine/` (or `/dev.html` for the legacy engine). Look at the frame and the console. Don't run `tools/verify.mjs` unless asked; when the diff changes what a gate measures, name the gate and its command.

## Commits

`commit` reads this section.

- Push to `main`. If on another branch, `git switch main` first; the uncommitted work comes along. CI runs `npm run check` and `npm run build`.
- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Group a WGSL change with the JS that binds or feeds it, and an engine status update in this file with the step it describes.
- Never commit `index.html` or `dev.html` on their own; they go with the `src/` change that regenerated them.
