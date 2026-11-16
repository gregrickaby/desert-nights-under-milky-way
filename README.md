# Desert Nights Under the Milky Way

An American Southwest desert night you can walk and fly through in your browser. You get a moonless sky over sandstone, hoodoos, Joshua trees and cholla, dino eggs, a flashlight, animals whose eyes shine back at you, and a camera for photographing the Milky Way.

Everything is made by code, with no engine or library: WebGPU for the picture, Web Audio for the sound.

## Status

The engine is being rebuilt from scratch. The aim is a scene that looks like a photograph, using the newest WebGPU features. It will have three detail settings: High for current desktop GPUs at 120 fps, Medium for Apple Silicon Macs like the M1 Max at 60 fps, and Low for recent iPhones in Safari. Each renders sharp at the screen's own resolution and uses HDR on displays that support it, such as the MacBook Pro's XDR screen. The rebuild will be a static site with baked, regenerable assets instead of one HTML file.

Until it catches up, the original version below still works as described. The new engine lives in [`engine`](engine). It has no build step: run `node tools/serve.mjs` from the project root and open `http://localhost:8080/engine/` in a current Chrome or Safari.

## Try it

1. Download [`index.html`](index.html).
2. Open it in a current Chrome, Edge or Safari on a desktop computer.
3. Wait a few seconds while the desert is built, then press **Step outside**.

It works offline and needs a browser with WebGPU.

### In VR

With a headset connected, the menu also shows **Enter VR**. It needs a browser with WebGPU and WebXR, such as Chrome on Windows with an OpenXR runtime (SteamVR, Meta Quest Link) or the Meta Quest Browser, and the page has to come from HTTPS or `localhost`, not from a file.

|                     |                                                                       |
| ------------------- | --------------------------------------------------------------------- |
| Move                | Left stick, where you look. Hold a grip or click a stick to go faster |
| Turn                | Right stick left and right, 30° at a time                             |
| Up and down         | Right stick up and down                                               |
| Flashlight          | Right trigger. It is in your right hand, so point it                  |
| Ultraviolet and red | Left trigger cycles white, ultraviolet and red                        |
| Viewpoints          | `A` or `X`                                                            |
| Sound               | `B` or `Y` mutes                                                      |

There is no camera, guided flight or benchmark in VR.

## Controls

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

The ground and the rock walls are solid. Plants, loose rocks, the arch and the hoodoos you pass through.

## What is out there

- The Milky Way with its bright core, dust lanes and star clouds, about nine thousand bright stars that twinkle near the horizon, green airglow, zodiacal light, and now and then a meteor or a satellite.
- Layered sandstone: mesas and buttes, an arch that frames the galactic core from where you start, a balanced rock, hoodoo gardens and a slot canyon you can fly through.
- Joshua trees, sagebrush, yucca, cholla and creosote that move in the gusts.
- Kit foxes, jackrabbits, kangaroo rats, a great horned owl on a dead snag, coyotes that keep their distance, moths and scorpions. Eyes shine only when the flashlight hits them, each animal in its own colour. Animals stop and look at the light, and run if you come close.
- A half-buried 1950s pickup, a windmill over a stock tank that mirrors the stars, and a petroglyph panel at the foot of the east mesa.
- Under ultraviolet light the scorpions glow cyan-green and a few pebbles fluoresce.
- A few things that are not on any species list. Sweep the flashlight behind rocks and the old truck, glance over your shoulder now and then, and keep an eye on the sky above the twin buttes. Turn the sound up.

## The camera

Press `C` to look through a full-frame mirrorless camera with a 16mm f/1.8 lens. Use the left and right arrows to pick a setting and up and down to change it, then press `Space`.

| Setting                | What it changes                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Shutter, 1 s to 8 min  | Brightness, and how far the stars trail as the sky turns                                          |
| Aperture, f/1.8 to f/8 | Brightness. Wide open the corners darken and corner stars smear                                   |
| ISO, 100 to 25600      | Brightness and noise. High ISO clips bright stars sooner                                          |
| White balance          | Low values give a blue night, high values a warm brown one                                        |
| Sensor                 | The astro-modified sensor records the red hydrogen nebulae that a stock sensor mostly filters out |
| Star tracker           | Turns the camera with the sky, so stars stay sharp on long exposures and the ground blurs instead |

A photo is a real long exposure. The scene is rendered many times while the sky turns, the frames are added up, and the sum is developed with shot noise, read noise, hot pixels, vignetting and the white balance you chose. You can switch the flashlight on during an exposure and move the mouse to paint the foreground with light. Press `S` on the review screen to save the photo as a PNG.

## Sound

The sound is synthesized live with the Web Audio API and placed in 3D: wind that rises in gusts, sand hiss, wind moaning through the arch and the canyon mouth, crickets and katydids that go quiet when you walk up to them, coyotes far off, an owl, a poorwill, a rattlesnake if you pass low over the wrong rock, a creaking windmill, and scurrying when an animal runs. Inside the slot canyon everything echoes.

## How it works

- The terrain is sculpted on the graphics card when the page opens and read back once for collision and for placing plants and rocks.
- The Milky Way is painted once into a cube map. Bright stars are drawn individually so they stay sharp and steady.
- Arches, hoodoos, the truck and the animals are signed distance shapes turned into meshes at load time.
- The flashlight casts real shadows and lights the dust in its beam.
- It is drawn with WebGPU directly, with no engine or 3D library.

## Build it yourself

The readable source is in [`src`](src). You need Node.js 18 or newer.

```bash
npm install
npm run build
```

That writes a new `index.html`. `npm run build:readable` writes an unminified version. `npm run build:dev` writes `dev.html` with extra tools for capturing frames, and `node tools/verify.mjs` drives it in Chrome to produce the renders and reports in `verification`.

| File                               | What is inside                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [`src/world.js`](src/world.js)     | Rock shapes, plants, animals, the truck and windmill, and where everything stands. A good place to start.         |
| [`src/shaders.js`](src/shaders.js) | The world layout at the top, then the look: terrain, sandstone, sky, flashlight and the camera's development step |
| [`src/main.js`](src/main.js)       | The renderer, movement, viewpoints, the flight path and the animals' behaviour                                    |
| [`src/photo.js`](src/photo.js)     | The camera, input and the built-in benchmark                                                                      |
| [`src/audio.js`](src/audio.js)     | The soundscape                                                                                                    |
| [`src/vr.js`](src/vr.js)           | VR: the headset session, both eyes and the controllers                                                            |
| [`src/math.js`](src/math.js)       | Noise, matrices and mesh-building helpers                                                                         |
| [`src/dev.js`](src/dev.js)         | Capture and report tools, only in `dev.html`                                                                      |

## Credits

The project started as a take on [Abyssal Garden](https://github.com/Noniv/abyssal-garden) and [web-ocean](https://github.com/Noniv/web-ocean) by Maksymilian Dendura, and kept their one-file approach until the rebuild.
