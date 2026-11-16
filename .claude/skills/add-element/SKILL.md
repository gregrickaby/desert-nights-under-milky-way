---
name: add-element
description: Add a new element to the new WebGPU engine (a plant, rock, critter, prop, ground cover or landform), or bring an existing one up to the realism bar. Use when the user says "next element", "let's add X", "move on to X", sends reference photos of something to build, or asks for a critique of an element in engine/.
---

# Add an element

Each element meets the cholla's bar before the next one starts (AGENTS.md step 3). Work in this order, and don't skip the critique loop at the end.

## 1. References first

- Ask for reference photos of the element at night and under a flashlight if the user hasn't sent any. Starlight and flashlight looks differ a lot.
- Write down what the photos show in memory (`plant-references.md` or a new file): colour under warm light, silhouette, surface detail at 10 cm, 1 m and 10 m, how it moves in wind, what grows around it.
- List the three things that would make it read as "a game render". In the past these were smooth pipe-like silhouettes, flat untextured albedo, a blown-out flashlight hotspot, sparse ground cover and over-regular procedural patterns.

## 2. Pick the geometry path

| Shape | Path | Example |
| --- | --- | --- |
| Solid, a few shapes reused by instancing | Mesh built on the CPU in its own module, at full detail and far. One slot per shape per level | `cholla.js` joints, `joshua.js` wood |
| Thousands of thin parts (spines, leaves, blades, hair) | No mesh. Built in the vertex shader from one instance, with the density level in `baseVertex = l << 20` | `spines.wgsl`, `leaves.wgsl`, `tufts.wgsl` |
| Fine surface detail (plates, cracks, grain) | Per pixel in `gbuffer.wgsl` from a uv the mesh carries. Displace the silhouette in the mesh itself | joshua bark: `BARK_UV`, `bark()` |

- Reuse the shared index rows when the new part is the same kind of strip. Tufts draw from the leaf indices, so check that their count stays at or below the leaf count.
- Keep generation in a pure module (`engine/<element>.js`) so tests can reach it without a GPU. Seed it from `rng()` in `math.js`. If you add random draws, use a second rng, so existing shapes don't change.

## 3. Wire it in

1. `world.js`: add slots to `SLOT`, bump `NSLOT`, and add the constants (level-of-detail distances, counts, sizes) to `WORLD`-style objects and to `wgslConsts()`. Every number the CPU and the shaders both use goes here.
2. `scene.js`: build the meshes into their slots and place the instances with `add(kind, x, y, z, scale, q, albedo, rough, metal)`. Set `.extra` on the last list entry for two more floats. Stand everything on `ground(x, z)` and keep it `clear(x, z)` of the start, the lineup and the cholla patch.
3. `shaders/cull.wgsl`: add a `kind` branch that picks the slot by distance, the shadow slot, and the bounding radius (`slots[kind].radius * scale`).
4. `renderer.js`: add a new shader to the module list, then create its pipelines and add draw loops to the g-buffer and shadow passes.
5. G-buffer output: `normal.w` is a flag. 0 is opaque, 2 is thin and translucent (light passes through to the back), and 3 is a critter's pupil. Motion vectors must include any wind, using the previous frame's `time - dt`.
6. Critter eyes must reflect the flashlight. Write flag 3 on the pupil and put the eyeshine colour in its albedo, from a constant in `world.js` (the owl's `OWL.shine` becomes `OWL_SHINE`). The lighting pass shades the pupil near black and adds the shared `EYESHINE` gain and `EYESHINE_CONE` lobe from `light.wgsl`, so every critter's shine follows the same physics. Don't add a second eyeshine path. Render a close flashlight shot to check it, and a flashlight-off shot to check the eyes go dark. Critter eyes blink too: draw the lid over the eye in `gbuffer.wgsl` from the time in `F.camPos.w` (the owl's `owlBlink()`), and drop the pupil flag under the lid so no eyeshine leaks through a closed eye. `pose` can't set the time, so check a blink by pinning the lid in a scratch copy of the shader.
7. Wind: call `windBend()` from `wind.wgsl`. Never add a second wind. Rigid things (cholla, rocks) don't move.

## 4. Hard rules that bite

- Nothing thin is narrower than a pixel. Widen it to `px * distance`, then dither coverage by `w / ww` against `ign()`, so TAA averages it out. Fade by dither before the cull distance, so nothing pops.
- Fine detail needs a far fallback: fade the procedural pattern to its mean by screen-space footprint, or it shimmers.
- WGSL: `dpdx`/`dpdy` and `textureSample` must sit in uniform control flow. Hoist them above any per-kind `if`.
- Linear HDR, physical units. Don't fix the look with tone curves. If the flashlight hotspot blows out, check albedo first (real dry bark and soil sit at 0.1–0.35), then `HIGHLIGHT` in `exposure.wgsl`. That one is global, so re-check the other elements afterwards.
- No garbage in the frame loop. Placement and meshes are built at startup only.
- Don't touch legacy `src/`.

## 5. Tests

`npm run check` must pass. Extend:

- `test/scene.test.js`: slot packing, CCW winding, bounding radii, instance kinds and counts. It loops over every mesh slot automatically. Update the `kind` checks for new instance kinds.
- A module test (`test/<element>.test.js`) for the generator's invariants, for example branches thinning from trunk to tip, or nothing below ground.

## 6. Render and critique, then iterate

New engine, no build needed. Never start a dev server. `verify.mjs` runs its own.

```bash
PAGE=engine node tools/verify.mjs smoke
```

```bash
PAGE=engine node tools/verify.mjs pose x y z lx ly lz light name
```

- Render at least: a close flashlight shot (under 1.5 m), a mid flashlight shot of the whole element, and a starlight shot with the flashlight off (light 0). Add a `fly` frame set with `HOLD=1 SEQ=1` if it has thin parts, to catch shimmer.
- Open each PNG and critique it against the reference photos, not games. Name what still reads as CG: the silhouette, surface frequency, colour, specular, contact with the ground, density around it. Fix the worst one and render again. Keep going until nothing is worse than "minor".
- Send the final renders with `SendUserFile`.
- Don't spawn a critic subagent. The owner pays for it. Do the critique inline.

## 7. Performance

```bash
PAGE=engine node tools/verify.mjs bench 20
```

Read `verification/perf-report.json`. Report GPU avg, p99 and max, labelled with the machine and tier ("M1 Max, Medium"). The Medium budget is 14 ms average with no frame over 16.7 ms. Compare against the last number in the conversation or in AGENTS.md. If the element costs more than about 1 ms, cut density at the far levels first.

## 8. Close out

- Update AGENTS.md: the file layout list, and the step 3 status with what's done and what's still open.
- Update the reference notes in memory if the photos taught something new.
- Don't commit, stage or push unless asked.
- The closing message lists what changed, the perf number with machine and tier, and the gaps still visible against the photos. Offer the next gap as the follow-up.
