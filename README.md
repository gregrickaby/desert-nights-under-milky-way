# Desert Nights Under the Milky Way

![The Milky Way's core framed by a sandstone arch, with mesas and Joshua trees below](docs/screenshot.jpg)

An American Southwest desert night that you can walk and fly through in your browser. There's no moon, just sandstone, hoodoos, Joshua trees and cholla under the Milky Way. You carry a flashlight, animals' eyes shine back at you, and a camera lets you take long exposures of the sky.

All of it is made by code, with no images, 3D models or sound files. The whole desert fits in one HTML file of about 180 KB.

## Try it

1. Open the [live site](https://gregrickaby.github.io/desert-nights-under-milky-way/), or download [`index.html`](index.html) and open it.
2. Wait a few seconds while the desert is built, then press **Step outside**.

There's nothing to install, and the downloaded file works offline. You need a browser with WebGPU: a current Chrome or Edge on desktop, or Safari on macOS.

## Controls

|                     |                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Look                | Mouse                                                                                      |
| Move                | `W` `A` `S` `D`, up and down with `E` and `Q`, hold `Shift` to go faster                   |
| Flashlight          | `F` on and off, `U` switches to ultraviolet, `R` to a dim red that keeps your night vision |
| Camera              | `C` raises the camera, `Space` takes a photo                                               |
| Viewpoints          | `1` to `8`                                                                                 |
| Guided flight       | `G`                                                                                        |
| Sound               | `M` mutes                                                                                  |
| Stats and benchmark | `H` shows frame times, `B` runs the 60 second benchmark at 2560×1440                       |
| Menu                | `Esc`                                                                                      |

The ground and the rock walls are solid. You pass through plants, loose rocks, the arch and the hoodoos.

## What's out there

- The Milky Way with its bright core, dust lanes and star clouds. About nine thousand bright stars twinkle near the horizon. There's green airglow, zodiacal light, and now and then a meteor or a satellite.
- Layered sandstone: mesas and buttes, an arch that frames the galactic core from where you start, a balanced rock, hoodoo gardens and a slot canyon you can fly through.
- Joshua trees, sagebrush, yucca and creosote that move in the gusts, and teddy bear cholla whose golden spines catch the flashlight.
- Kit foxes, jackrabbits, kangaroo rats, a great horned owl on a dead snag, coyotes that keep their distance, moths and scorpions. Their eyes shine only when the flashlight hits them, each animal in its own color. Animals stop and look at the light, and run if you come close.
- A half-buried 1950s pickup, a windmill over a stock tank that mirrors the stars, and a petroglyph panel at the foot of the east mesa.
- Under ultraviolet light the scorpions glow cyan-green and a few pebbles fluoresce.
- A few things that aren't on any species list. Sweep the flashlight behind rocks and the old truck, glance over your shoulder now and then, and watch the sky above the twin buttes. Turn the sound up.

## The camera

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

## Sound

The sound is synthesized live and placed in 3D. You hear wind that rises in gusts, rustles the brush and blows sand in the strong ones, and wind moaning through the arch and the canyon mouth. Crickets and katydids go quiet when you walk up to them. Coyotes call far off, along with an owl and a poorwill. A rattlesnake warns you if you pass low over the wrong rock, and its buzz jumps faster if you get too close. The windmill creaks and gurgles water into its tank, and animals scurry when they run. Inside the slot canyon everything echoes.

## In VR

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

## How it works

- The terrain is sculpted on the graphics card when the page opens and read back once for collision and for placing plants and rocks.
- The Milky Way is painted once into a cube map. Bright stars are drawn one by one so they stay sharp and steady.
- Arches, hoodoos, the truck and the animals are signed distance shapes, turned into meshes at load time.
- The flashlight casts real shadows and lights the dust in its beam.
- On an HDR display, bright stars, the flashlight and eyeshine go brighter than white, in Display P3. Shadows and midtones match the SDR picture. Add `?sdr` to the address to compare.
- Everything is drawn with WebGPU directly, with no game engine or 3D library, and the sound is synthesized live with Web Audio.

## Make it your own

The readable source is in [`src`](src). To change something and rebuild `index.html`, you need [Node.js](https://nodejs.org/) 24 or newer:

```bash
npm install
npm run build
```

That writes a new `index.html`. `npm run build:readable` writes an unminified version, which is easier to debug. `npm run build:dev` writes `dev.html` with extra tools for capturing frames, and `npm run verify` drives it in Chrome to render views, flights, benchmarks and audio reports into `verification`. [`tools/verify.mjs`](tools/verify.mjs) expects Chrome on macOS; set `CHROME` to point it at another install.

`npm run dev` serves the project at `http://localhost:8080` if you'd rather not open the file directly.

| File | What's inside |
| --- | --- |
| [`src/world.js`](src/world.js) | Rock shapes, plants, animals, the truck and windmill, and where everything stands. A good place to start |
| [`src/shaders.js`](src/shaders.js) | The world layout at the top, then the look: terrain, sandstone, sky, flashlight and the camera's development step |
| [`src/main.js`](src/main.js) | The renderer, movement, viewpoints, the flight path and the animals' behavior |
| [`src/photo.js`](src/photo.js) | The camera, input and the built-in benchmark |
| [`src/audio.js`](src/audio.js) | The soundscape |
| [`src/eggs.js`](src/eggs.js) | The things that aren't on any species list |
| [`src/vr.js`](src/vr.js) | VR: the headset session, both eyes and the controllers |
| [`src/math.js`](src/math.js) | Noise, matrices and mesh-building helpers |
| [`src/dev.js`](src/dev.js) | Capture and report tools, only in `dev.html` |
| [`template.html`](template.html), [`build.mjs`](build.mjs) | The page around the scene, and the build that packs it all into `index.html` |
| [`prompt.txt`](prompt.txt) | The brief the project started from |
| [`docs`](docs) | The README screenshot. To render it again, run `npm run build:dev`, then `node tools/verify.mjs views 0` |

Each push to `main` deploys the site to GitHub Pages.

## Credits

Inspired by [Abyssal Garden](https://github.com/Noniv/abyssal-garden) and [web-ocean](https://github.com/Noniv/web-ocean) by [Maksymilian Dendura](https://github.com/Noniv).

## License

[MIT](LICENSE)
