# Agent instructions

A desert night under the Milky Way, rendered in real time in the browser. The goal is hyperrealism: a frame should read as a photograph of the place, not as a game. [README.md](README.md) covers what the scene contains and the controls.

## Direction

The project started as a one-file procedural demo in the spirit of [Abyssal Garden](https://github.com/Noniv/abyssal-garden) and [web-ocean](https://github.com/Noniv/web-ocean), and kept that project's limits: one HTML file, no asset files, a small bundle. Those limits are gone. The engine is being rebuilt to push current WebGPU as far as it goes.

[prompt.txt](prompt.txt) is the original brief. Its scene, sound, critters, easter eggs, camera and VR sections still describe what the place contains. Its constraints section no longer applies.

## Hard rules

- No libraries, engines or frameworks at runtime. Only open web standards: WebGPU and WGSL, Web Audio and AudioWorklet, WebXR, Web Workers, ES modules, the Fetch and Compression Streams APIs. Write the code yourself, including parsers, math and noise.
- Build and verification tools are dev dependencies and never reach the page. Keep them few. `puppeteer-core` drives Chrome for verification.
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

Each target holds through the 60 s scripted fly-through, with the flashlight on for at least half of it. Medium is the main development target and the one the owner can measure. Benchmark it on both displays: the 1080p monitor should run at or near 100%, and the Retina screen has to look sharp after upscaling. The cholla bar is set on Medium. High adds density on top, and Low scales down without changing the look.

## Engineering rules

- No garbage in the frame loop. No `new`, array or object literals, closures, spread, `map`/`filter` or template strings in the frame loop or anything it calls. Preallocate typed arrays and GPU buffers and write into them.
- Keep the GPU fed by the GPU: cull and build draw lists in compute, draw indirectly. The CPU sets uniforms and records a fixed set of passes.
- Linear HDR from start to finish, in physical units. Exposure, white balance and noise come from a camera model, not artistic tone curves.
- HDR output where the display supports it. When `matchMedia('(dynamic-range: high)')` matches, configure the canvas as `rgba16float` with `toneMapping: { mode: 'extended' }` and the `display-p3` color space, so highlights (the flashlight hotspot, bright stars, eyeshine, meteors) go above SDR white. Otherwise tone map to SDR sRGB. Both paths share one grade. The SDR picture must not look like a clipped HDR one. Follow a mid-session switch between displays, for example the Retina XDR screen and the 1080p monitor.
- Anything thin or small (spines, grass, fur, stars) must be stable in motion. Temporal anti-aliasing is part of the renderer, not an option.
- Audio: build the graph at init and reuse pooled voices. No `AudioNode` creation per event. Heavy synthesis goes in an AudioWorklet.

## Rebuild status

The rebuild has not started. Until the new engine matches the old one, the old engine stays in place and keeps working:

- `src/`, `template.html`, `build.mjs`: the legacy engine. It follows the old constraints and builds into the single file `index.html`. Fix it only if something breaks. Don't add features.
- `tools/verify.mjs`: drives the legacy `dev.html` through `window.dn`. The new engine has to expose the same hooks so the verification gates carry over.

The order for the new engine:

1. A rendering core: GPU-driven instancing, deferred or visibility-buffer shading, TAA with motion vectors, ground-truth ambient occlusion, contact shadows, flashlight shadow maps, and the sky and stars ported from the legacy engine.
2. The cholla as the proof of quality: segmented joints with tubercles, thousands of instanced translucent spines per plant, and a side-by-side render under the flashlight against a reference photo.
3. The rest of the scene, piece by piece, each one meeting the cholla's bar before the next one starts.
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

`npm run build` builds the legacy `index.html` and is the fast check while the legacy engine is the only one. It must finish without errors. `npm run build:dev` writes `dev.html` for verification.

There are no unit tests or linter. Don't add one unless asked.

## Verification

The three gates. Run them only when asked or when a change touches what they measure.

Build `dev.html` first, then run `node tools/verify.mjs <cmd>`:

| Command | Output |
| --- | --- |
| `smoke` | Loads the page and reports console errors |
| `views [i…]` | `view1–6.png`, the fixed critic poses at 2560×1440 (`CROP=1` adds center crops) |
| `pose x y z lx ly lz light name` | One render. `light` is 0 off, 1 flashlight, 2 UV, 3 red |
| `fly [t…]` | Frames from the scripted flight (`SEQ=1` adds frame diffs for shimmer) |
| `audio` | 60 s render, peak level, clipping and spectrogram |
| `bench` | `perf-report.json` with GPU timestamps and frame times (avg, p99, max) |
| `photos`, `eggs` | Long-exposure camera shots and the hidden extras |

`CHROME`, `HEADED=1`, `SIZE=WxH` and `PAGE` override the defaults. The script assumes macOS Chrome with Metal. Perf numbers from the owner's M1 Max count for the Medium tier only. High and Low need their own devices. Say which machine and tier produced every number.

- Visual: a critic subagent sees only the renders and recordings, never code or reasoning. Judge against real night and flashlight photography, not against games. It covers at least 2 sky views, 2 flashlight-on-critter views with eyeshine, 1 slot canyon view and 1 UV view, plus fly-through frames for shimmer, aliasing, popping, star flicker and banding. Iterate until nothing is above "minor".
- Audio: no clipping, clicks, dropouts or audible loops. HRTF panning, distance falloff and reverb in the slot canyon.
- Performance: `bench` must meet the target of the tier it ran on.

## Don'ts

- Don't edit `index.html` or `dev.html` directly. They're generated.
- Don't add runtime libraries, CDN scripts or assets that can't be regenerated from the repo.
- Don't trade realism for download size.
