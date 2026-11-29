# Desert Nights Under the Milky Way

![The Milky Way's core framed by a sandstone arch, with mesas and Joshua trees below](docs/screenshot.jpg)

An American Southwest desert night that you can walk and fly through in your browser. There's no moon, just sandstone, hoodoos, Joshua trees and cholla under the Milky Way. You carry a flashlight, animals' eyes shine back at you, and a camera lets you take long exposures of the sky.

Everything is made by code. There's no engine, library or asset file: WebGPU draws the picture and Web Audio makes the sound.

Try it at [gregrickaby.github.io/desert-nights-under-milky-way](https://gregrickaby.github.io/desert-nights-under-milky-way/).

You need a browser with WebGPU: a current Chrome or Edge on desktop, or Safari on macOS and iOS.

## Two versions

The repo holds two engines.

- The original, at the [site root](https://gregrickaby.github.io/desert-nights-under-milky-way/). It's complete: the whole scene, sound, animals, the camera, easter eggs and VR, in one self-contained HTML file.
- The new engine, at [`/engine/`](https://gregrickaby.github.io/desert-nights-under-milky-way/engine/). It's a rewrite that aims for a frame you could mistake for a photograph. It's a work in progress. So far it has the sky, the terrain, a cholla garden, a Joshua tree grove with grass and brush, and a great horned owl.

The original stays in place until the new engine covers everything it does, and then it will be removed.

## The original

1. Open the [site](https://gregrickaby.github.io/desert-nights-under-milky-way/), or download [`index.html`](index.html) and open it. The downloaded file also works offline.
2. Wait a few seconds while the desert is built, then press **Step outside**.

### Controls

|                     |                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Look                | Mouse                                                                                      |
| Move                | `W` `A` `S` `D`, up and down with `E` and `Q`, hold `Shift` to go faster                   |
| Flashlight          | `F` on and off, `U` switches to ultraviolet, `R` to a dim red that keeps your night vision |
| Camera              | `C` raises the camera, `Space` takes a photo                                               |
| Viewpoints          | `1` to `6`                                                                                 |
| Guided flight       | `G`                                                                                        |
| Sound               | `M` mutes                                                                                  |
| Stats and benchmark | `H` shows frame times, `B` runs the 60 second benchmark at 2560×1440                       |
| Menu                | `Esc`                                                                                      |

The ground and the rock walls are solid. You pass through plants, loose rocks, the arch and the hoodoos.

### What's out there

- The Milky Way with its bright core, dust lanes and star clouds. About nine thousand bright stars twinkle near the horizon. There's green airglow, zodiacal light, and now and then a meteor or a satellite.
- Layered sandstone: mesas and buttes, an arch that frames the galactic core from where you start, a balanced rock, hoodoo gardens and a slot canyon you can fly through.
- Joshua trees, sagebrush, yucca, cholla and creosote that move in the gusts.
- Kit foxes, jackrabbits, kangaroo rats, a great horned owl on a dead snag, coyotes that keep their distance, moths and scorpions. Their eyes shine only when the flashlight hits them, each animal in its own colour. Animals stop and look at the light, and run if you come close.
- A half-buried 1950s pickup, a windmill over a stock tank that mirrors the stars, and a petroglyph panel at the foot of the east mesa.
- Under ultraviolet light the scorpions glow cyan-green and a few pebbles fluoresce.
- A few things that aren't on any species list. Sweep the flashlight behind rocks and the old truck, glance over your shoulder now and then, and watch the sky above the twin buttes. Turn the sound up.

### The camera

Press `C` to look through a full-frame mirrorless camera with a 16mm f/1.8 lens. Use the left and right arrows to pick a setting and up and down to change it, then press `Space`.

| Setting                | What it changes                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Shutter, 1 s to 8 min  | Brightness, and how far the stars trail as the sky turns                                          |
| Aperture, f/1.8 to f/8 | Brightness. Wide open, the corners darken and corner stars smear                                  |
| ISO, 100 to 25600      | Brightness and noise. High ISO clips bright stars sooner                                          |
| White balance          | Low values give a blue night, high values a warm brown one                                        |
| Sensor                 | The astro-modified sensor records the red hydrogen nebulae that a stock sensor mostly filters out |
| Star tracker           | Turns the camera with the sky, so stars stay sharp on long exposures and the ground blurs instead |

A photo is a real long exposure. The scene is rendered many times while the sky turns, and the frames are added up. Then the sum is developed with shot noise, read noise, hot pixels, vignetting and the white balance you chose. You can switch the flashlight on during an exposure and move the mouse to paint the foreground with light. Press `S` on the review screen to save the photo as a PNG.

### Sound

The sound is synthesized live and placed in 3D. You hear wind that rises in gusts, sand hiss, and wind moaning through the arch and the canyon mouth. Crickets and katydids go quiet when you walk up to them. Coyotes call far off, along with an owl and a poorwill. A rattlesnake warns you if you pass low over the wrong rock, the windmill creaks, and animals scurry when they run. Inside the slot canyon everything echoes.

### In VR

With a headset connected, the menu also shows **Enter VR**. You need a browser with WebGPU and WebXR, such as Chrome on Windows with an OpenXR runtime (SteamVR, Meta Quest Link), or the Meta Quest Browser. The page has to come from HTTPS or `localhost`, not from a file.

|                     |                                                                       |
| ------------------- | --------------------------------------------------------------------- |
| Move                | Left stick, where you look. Hold a grip or click a stick to go faster |
| Turn                | Right stick left and right, 30° at a time                             |
| Up and down         | Right stick up and down                                               |
| Flashlight          | Right trigger. It's in your right hand, so point it                   |
| Ultraviolet and red | Left trigger cycles white, ultraviolet and red                        |
| Viewpoints          | `A` or `X`                                                            |
| Sound               | `B` or `Y` mutes                                                      |

There's no camera, guided flight or benchmark in VR.

## The new engine

Open [`/engine/`](https://gregrickaby.github.io/desert-nights-under-milky-way/engine/) and click the canvas to capture the mouse.

|            |                                                                          |
| ---------- | ------------------------------------------------------------------------ |
| Look       | Mouse                                                                    |
| Move       | `W` `A` `S` `D`, up and down with `E` and `Q`, hold `Shift` to go faster |
| Flashlight | `F`                                                                      |
| Stats      | `H`                                                                      |

Add `?debug=ao` to the address to see the ambient occlusion in place of the lit scene.

How it differs from the original:

- The GPU culls the scene, picks the level of detail and builds the draw lists itself. The CPU only sets a few values each frame.
- Shading runs in linear HDR in physical units, with exposure from a camera model. On HDR displays, highlights such as the flashlight hotspot and bright stars go above normal white.
- Temporal anti-aliasing keeps spines, leaves, grass and stars steady in motion. The scene renders at a resolution that follows the GPU's frame time and is upscaled to the screen.
- There are three detail tiers. High targets current desktop GPUs at 120 fps, Medium targets Apple Silicon laptops at 60 fps, and Low targets recent iPhones at 60 fps. The page picks one from a short GPU test at startup.
- The cholla has tubercled joints and thousands of translucent spines per plant. The Joshua trees have plated bark and leaf rosettes that move in the wind. The owl blinks, breathes and turns its head to follow you, and its eyes shine in the flashlight.

## Run it locally

You need [Node.js](https://nodejs.org/) 24 or newer.

```bash
npm install
npm run dev
```

Then open `http://localhost:8080/` for the original or `http://localhost:8080/engine/` for the new engine. The new engine has no build step, so edits show up on reload.

| Command             | What it does                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `npm run dev`       | Serves the project at `http://localhost:8080`                                                 |
| `npm run check`     | Type-checks the new engine and runs the unit tests                                            |
| `npm run build`     | Rebuilds the original's `index.html` from [`src`](src). `build:readable` skips minification   |
| `npm run build:dev` | Writes `dev.html`, the original with extra capture tools                                      |
| `npm run verify`    | Drives Chrome to render fixed views, flights, benchmarks and audio reports into `verification` |

[`tools/verify.mjs`](tools/verify.mjs) expects Chrome on macOS. Set `CHROME` to point it at another install, and `PAGE=engine` to test the new engine.

## Project layout

| Path                           | What's inside                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| [`engine`](engine)             | The new engine: plain ES modules and WGSL shaders, served as they are                            |
| [`engine/shaders`](engine/shaders) | One WGSL file per render pass                                                                |
| [`test`](test)                 | Unit tests for the new engine's CPU code: math, the world layout, scene building, the plants and the owl |
| [`src`](src)                   | The original engine's source. [`src/world.js`](src/world.js) is a good place to start             |
| [`template.html`](template.html), [`build.mjs`](build.mjs) | Build the original into one `index.html`                             |
| [`tools`](tools)               | The dev server and the verification script                                                        |
| [`docs`](docs)                   | The README screenshot: `npm run build:dev`, then `node tools/verify.mjs views 0`                           |
| [`prompt.txt`](prompt.txt)     | The original brief the project started from                                                       |
| [`AGENTS.md`](AGENTS.md)       | The project's rules and engine status, written for coding agents and useful for people too        |

Each push to `main` runs the checks and deploys the site to GitHub Pages.

## Credits

Inspired by [Abyssal Garden](https://github.com/Noniv/abyssal-garden) and [web-ocean](https://github.com/Noniv/web-ocean) by [Maksymilian Dendura](https://github.com/Noniv).

## License

[MIT](LICENSE)
