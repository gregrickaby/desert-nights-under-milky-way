# Verification commands

Read this before you run `tools/verify.mjs`. The gates and their pass marks are in `AGENTS.md` "Verification".

Build `dev.html` first, then run `node tools/verify.mjs <cmd>`:

| Command | Output |
| --- | --- |
| `smoke` | Loads the page and reports console errors |
| `views [i…]` | `view1–6.png`, the fixed critic poses at 2560×1440 (`CROP=1` adds center crops). `i` counts from 0, so `views 0` saves `view1.png` |
| `pose x y z lx ly lz light name` | One render. `y` and `ly` are heights above the ground. `light` is 0 off, 1 flashlight, 2 UV, 3 red |
| `fly [t…]` | Frames from the scripted flight (`fly-*.png`). `SEQ=1` saves a center crop and an 8x frame diff instead of the full frame, so the visual gate needs a run without it |
| `audio [scare\|fx]` | Renders the soundtrack: 60 s along the flight, 30 s for `scare`, 76 s for `fx`. Saves a report (peak level, clipping), a spectrogram and a WAV |
| `bench` | `perf-report.json` with GPU timestamps and frame times |
| `photos`, `eggs` | Long-exposure camera shots and the hidden extras |

`CHROME`, `HEADED=1`, `SIZE=WxH` and `PAGE` override the defaults. `SIZE` applies to `views`, `pose` and `fly` only; `bench` always runs at 2560×1440. Renders load with `?sdr`, because `toDataURL` clips an HDR canvas; `HDR=1` keeps HDR for checking the output path itself. The script assumes macOS Chrome with Metal.
