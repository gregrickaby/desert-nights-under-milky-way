# Verification commands

Read this before you run `tools/verify.mjs`. The gates and their pass marks are in `AGENTS.md` "Verification".

Build `dev.html` first, then run `node tools/verify.mjs <cmd>`:

| Command | Output |
| --- | --- |
| `smoke` | Loads the page and reports console errors |
| `views [i…]` | `view1–6.png`, the fixed critic poses at 2560×1440 (`CROP=1` adds center crops) |
| `pose x y z lx ly lz light name` | One render. `light` is 0 off, 1 flashlight, 2 UV, 3 red |
| `fly [t…]` | Frames from the scripted flight (`SEQ=1` adds frame diffs) |
| `audio [scare\|fx]` | 60 s render, peak level, clipping and spectrogram |
| `bench` | `perf-report.json` with GPU timestamps and frame times |
| `photos`, `eggs` | Long-exposure camera shots and the hidden extras |

`CHROME`, `HEADED=1`, `SIZE=WxH` and `PAGE` override the defaults. Renders load with `?sdr`, because `toDataURL` clips an HDR canvas; `HDR=1` keeps HDR for checking the output path itself. The script assumes macOS Chrome with Metal.
