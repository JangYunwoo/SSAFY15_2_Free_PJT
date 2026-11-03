# Casino first-entry texture delivery

Under a **20 Mbps download limit and 40 ms latency**, a fresh browser reaches the first completed casino frame in **19.22 s before and 5.12 s after**, a 73.4% reduction. This is a real `CasinoInterior` scene fixture, not a measurement of login, travel, or the whole game startup.

## Result

Five samples per side ran in alternating order. Every sample used a newly started Chrome process and a new profile. Browser command-line identity and process shutdown were checked. HTTP caching stayed enabled and the static server sent cacheable responses.

| Measurement | Original PNGs | Runtime WebP |
| --- | ---: | ---: |
| Median construction through first GPU-completed frame | 19,221.7 ms | 5,119.9 ms |
| Range | 18,835.8–21,809.3 ms | 4,905.3–5,733.7 ms |
| Resource Timing transferred asset bytes | 38,912,430 | 7,153,906 |
| Unique asset requests | 16 | 16 |
| Missing textures, failed requests, browser errors, canceled transfers | 0 | 0 |

[All ten samples](runs.json) retain stage timings, resource sizes, per-core load, renderer identity, and scene counts. [Stage medians](metrics.json) and the [summary](summary.json) are generated from those samples. The 16 resources are twelve artwork files and four GLBs. The transferred-byte metric is `PerformanceResourceTiming.transferSize`, so cached bodies do not inflate the total. CDP completion-byte totals are also retained and include the page bundle loaded before the timed region.

The network is the main limiter under this condition. Removing 31,758,524 transferred bytes saves about 12.70 seconds at 2.5 MB/s. Smaller decoded images also reduce work beyond the transfer. A separate, excluded [CPU profile](baseline.cpuprofile) identified texture upload and shader-driver calls as substantial costs, with sampled `texSubImage2D` at 698 ms and `getProgramInfoLog` at 681 ms. These profile samples are not included in the timing result.

The host has an Intel Core Ultra 9 185H with 22 logical cores and Intel Arc graphics through ANGLE Direct3D11. Coordinated builds and browsers were stopped. Other host work remained active. Mean CPU load during a sample ranged from 34.9% to 86.6%. The ranges remain separated despite that noise.

## Change and visual tradeoff

The game loads twelve derived WebP textures capped at 768 pixels on the longest edge, encoded at quality 90. Their total size drops from 33,263,902 to 1,505,378 bytes. Their pixel count drops from 18,870,121 to 5,338,368. [Per-file dimensions and sizes](textures.json) come from the generator. Original PNG files remain available.

Only artwork URLs change in the five casino modules. Meshes, material parameters, UV handling, lighting, colliders, positions, and entry preparation stay unchanged. Each run contains 2,779 meshes, 1,039,779 vertices, 624,766 triangles, 248 textured meshes, 37 textures, three lights, 42 colliders, and 23 interaction spots.

The smaller art has slightly softer fine ornament at close range. The cashier lettering, game marks, colors, and layout remain readable in the reviewed views. Compare the [entry before](entry-before.png) and [after](entry-after.png), [cashier before](cashier-before.png) and [after](cashier-after.png), and [table before](table-before.png) and [after](table-after.png). The primary comparison uses the same third-person entry pose on both sides, matching the separate camera change. An additional [first-person check](first-person.json) rendered all assets without errors. Its [screenshot](first-person.png) is outside the measured sample set.

## Limits and rejected attempts

The fixture constructs the real room, awaits `prepareEntry`, calls the same `compileAsync` warmup as the engine, updates the camera, renders, and waits for `gl.finish` and an animation frame. The timed region includes real asset requests and their first render. It excludes module download, world startup, authentication, travel, transition overlays, and gameplay network state. The renderer settings are antialiasing, a 1280×720 viewport, device scale 1, and PCF shadows. The browser cache starts cold, but the operating-system file cache and graphics-driver cache are not reset.

A preliminary unthrottled localhost comparison was **inconclusive**. Its medians were 1,704.6 and 1,567.5 ms, with ranges of 1,612.2–1,945.9 and 1,281.8–2,082.3 ms. [Those five pairs](localhost-runs.json) used disabled HTTP caching and are not the primary production-condition result. No unconditional 8% speedup is claimed.

Two earlier experiments were reverted. Reusing duplicate floor models and preparing transparent walls before shader warmup did not establish an overall entry-time improvement. Neither change is in this patch.

## Verification and replay

The new asset regression fails on the original PNG URLs and passes with the runtime assets. It verifies real WebP headers, dimensions, preserved aspect ratio, retained originals, and byte limits. Existing model-load and texture-load failure tests remain green. [Before](regression-before.txt) and [after](regression-after.txt) outputs are retained. The repository selector chose 46 test files and executed 359 passing cases. The [selected-test log](related-tests.txt) and [production-build log](build.txt) are retained.

From `frontend`, run the following commands. The baseline substitutes only the five changed artwork modules from commit `8ffa6d9eb8189287a009fedabcc540f31a6ee6b8`. Both sides use the same Vite 6.4.1 production build, ES2022 target, minification, dependency tree, scene fixture, and renderer settings.

```sh
python scripts/optimize-casino-textures.py
node scripts/casino-entry-benchmark.mjs --build baseline --source-ref 8ffa6d9eb8189287a009fedabcc540f31a6ee6b8 --output ../tmp/casino-entry-check
node scripts/casino-entry-benchmark.mjs --build candidate --output ../tmp/casino-entry-check
node scripts/casino-entry-benchmark.mjs --runs 5 --download-mbps 20 --latency-ms 40 --output ../tmp/casino-entry-check
node scripts/casino-entry-benchmark.mjs --single --first-person --side candidate --output ../tmp/casino-entry-check
```

Texture generation used Pillow 12.3.0. Chrome runs headless on the actual Intel GPU, as recorded in each result. `--profile --side baseline` captures a separate CPU profile. `--single --inspect --side candidate` captures the close views. These inspection runs do not overwrite the ten-sample report.
