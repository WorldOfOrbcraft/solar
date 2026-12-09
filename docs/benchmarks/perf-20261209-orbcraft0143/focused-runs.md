# Focused runs, orbcraft 0.14.3 pass (2026-12-09)

All runs on the reference Windows desktop while six other site builds and browser runs shared
the CPU; every comparison alternates the variants run by run. "Before" is `2320cd3`
(orbcraft 0.14.2), "0.14.3" is `78cceb0` (the library alone), "after" is `2006d7c`. Every
browser is the headless Chrome of `perf:pages` under SwiftShader.

## Playback and streaming (`npm run perf:playback`, 6 rounds, the three builds in rotating order)

Five seconds measured from one second after the clock starts (or after the catalog's expanded
snapshot starts streaming). Script is `ScriptDuration` per second; a forced layout is a
`Layout` trace event that carries the stack of the script that asked for it. Raw lines:
`playback.jsonl`. Medians, with the six runs in brackets where it matters:

| Scenario | Metric | Before | 0.14.3 | After |
| --- | --- | ---: | ---: | ---: |
| deck 3D desktop | script ms/s | 131.7 [244/172/281/91/86/83] | 92.1 | 97.4 |
| | forced layouts /s | 6.9 | 0 | 0 |
| | forced layout ms/s | 1.71 | 0 | 0 |
| deck 2D desktop | script ms/s | 45.4 | 44.3 | 42.0 |
| | forced layouts /s | 9.0 | 9.1 | 0 |
| | forced layout ms/s | 2.46 | 2.46 | 0 |
| deck 3D mobile (4× CPU) | script ms/s | 381.8 | 365.2 | 363.3 |
| | forced layouts /s | 8.6 | 0 | 0 |
| | forced layout ms/s | 11.48 | 0 | 0 |
| deck 2D mobile (4× CPU) | script ms/s | 209.9 | 196.0 | 182.0 |
| | forced layouts /s | 8.7 | 8.5 | 0 |
| | forced layout ms/s | 10.85 | 10.11 | 0 |
| catalog stream desktop | script ms/s | 4.5 | 5.2 | 5.5 |
| | forced layout ms/s | 0.17 | 0.17 | 0 |
| catalog stream mobile | script ms/s | 26.4 | 26.7 | 26.0 |
| | forced layout ms/s | 1.48 | 0.72 | 0 |

Frames per second and frame p95 are unchanged in every scenario (3D desktop 28–30 fps and
33–50 ms under SwiftShader; 2D and the catalog 61–63 fps, p95 16.8 ms). All layouts per second
fall by the forced ones only (2D desktop 11.2 → 10.5, 3D desktop 7.9 → 7.7): what is left is
the browser's own layout in the rendering step. The 3D desktop script figure before is bimodal
(83–281 ms/s); the four runs over 170 ms/s are runs where the frame drew more often.

Where the forced layouts came from: before, `mountViewport`'s own `getBoundingClientRect()` in
every frame (3D) and the 2D deck's `viewport.flush()` after each clock snapshot (about 9 a
second) and in its continuous loop; on 0.14.3 only the 2D deck's `flush()` was left. After:
none in 36 runs of each scenario.

## Mobile deck-3d load: layout in the long tasks (3 alternating runs, `load-layout.txt`)

Long tasks of the first 6 s of the mobile deck-3d load (4× CPU, 9 Mbps / 150 ms):

| Run | Long tasks before / after | Layout in them, ms | Forced by script, ms |
| --- | --- | --- | --- |
| 1 | 7 (693 ms) / 8 (663 ms) | 303.9 / 268.2 | 0.4 / 1.2 |
| 2 | 9 (733 ms) / 9 (802 ms) | 270.4 / 302.9 | 0.4 / 0.6 |
| 3 | 8 (826 ms) / 9 (746 ms) | 268.4 / 276.9 | 93.3 / 0.6 |

Script asks for layout once (the viewport's first read, under a millisecond). In some runs the
Explorer's mount reads `container.clientWidth` before the browser has laid the page out, and
that read then carries the first full layout of the Explorer (412 of 450 objects, 93–105 ms);
in the other runs the same layout happens in the next rendering step instead. It is moved,
not added. The rest of the layout time is the browser's own: a first layout of 48 objects
(about 110 ms at 4× CPU) and a layout of 1,182 objects when the panels fill in (about 70 ms).

## Pages: the regressions of the three-run table (6 more alternating runs, `focused-pages.json`)

| Route | Metric | Before (ms) | Median | After (ms) | Median |
| --- | --- | --- | ---: | --- | ---: |
| desktop deck-3d | TBT | 234/411/382/463/326/390 | 386 | 351/427/401/338/457/545 | 414 |
| desktop catalog | LCP | 672/676/684/512/684/672 | 674 | 640/728/684/684/680/512 | 682 |
| desktop elements | TBT | 459/470/529/516/675/632 | 522.5 | 426/497/550/591/520/457 | 508.5 |
| desktop elements | LCP | 1272/1260/1320/1348/1300/1416 | 1310 | 1052/1304/1344/1220/1312/1256 | 1280 |
| mobile deck | TBT | 121/116/112/23/107/0 | 109.5 | 107/115/101/28/103/107 | 105 |
| mobile deck-3d | TBT | 216/250/230/223/186/238 | 226.5 | 237/256/120/156/177/228 | 202.5 |
| mobile catalog | TBT | 90/79/77/159/13/9 | 78 | 77/93/82/12/74/68 | 75.5 |
| mobile catalog | LCP | 1652/1616/1528/1608/1688/1624 | 1620 | 1560/1628/1640/1720/1592/1660 | 1634 |
| mobile elements | TBT | 314/221/49/399/58/205 | 213 | 195/65/51/196/201/241 | 195.5 |
| mobile events | TBT | 73/0/0/83/68/74 | 70.5 | 0/0/65/0/66/63 | 31.5 |

## Canvases (`npm run perf:canvases`)

0.14.3 against after, fixed date (the catalog's caption prints the wall clock): deck 2D and
3D at JD 2461000.5, the two element-space canvases, the Gaia plot after "Open Pleiades-area
example" and the catalog plot are identical byte for byte, except SwiftShader's noise: the
same build against itself differs in up to 12 pixels by 1/255 in the deck, and once the
element-space 3D preview was captured before the planets' positions had arrived. Every canvas
follows its box after window resizes (1000×700, 1440×900, 1280×860), the inspector opened
and closed, its host hidden and shown after a resize, a route left and entered again, and a
phone turned to landscape and back, in both builds. The Mission Lab's porkchop map is not in
the run: its transfer does not finish in headless Chrome on this machine, and the canvas only
draws from the viewport's render callback, with no read of its own.

The same check against 0.14.2 (the library change alone) was clean: element-space at 1440,
1000 and 1280 px wide gives the same bitmap and box in all three builds within 100 ms of the
resize.

## Library function on this site's data

`viewGeometry`, the region culling corrections and `sendCached` have nothing to act on here:
no Solar canvas draws through a d3 projection or `planeFrameProjection` (the orbit, catalog
and Gaia canvases use their own cameras in WebGL), and there is no server. `localeNumber`
has no use either: the one `Intl.NumberFormat` (`src/lib/formatDistance.ts`) rounds to six
significant digits, which `localeNumber` does not do, and no `NumberFormat` or
`toLocaleString` shows in the mobile catalog or deck profiles (`perf:profile`, top 400
functions). The legs split does not reach the first screen: only the timeline imports
`portalEndpoints`, and its chunk is unchanged.
