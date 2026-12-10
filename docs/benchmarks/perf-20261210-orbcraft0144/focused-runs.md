# Focused runs, orbcraft 0.14.4 pass (2026-12-10)

All runs on the reference Windows desktop while six other site builds and browser runs shared
the CPU, which was more loaded than in the 0.14.3 pass (mobile deck-3d TBT read 250–1,000 ms
where it read 120–260 then). Every comparison alternates the variants run by run. "Before" is
`4299c09` (orbcraft 0.14.3), "after" is `c2fb1d6` (orbcraft 0.14.4); "deferred size" is the
`TrajectoryCanvas3D` change that was measured and not committed. Every browser is the headless
Chrome of `perf:pages` under SwiftShader.

## The upgrade (`screens.txt`, `interactions.txt`, `upgrade-bundle.json`)

`perf:screens`: 17 of 17 views identical. `check:interactions`: 39 of 39. `packs/` byte for byte
the same. Of 182 files, 172 are the same once chunk hashes are ignored; the others are the
entry and the five workers (+456 bytes each: `PersistentByteStore` keeps the writes it is
waiting on so that `delete` and `clear` wait for them), `solarPack` (+32 bytes: `localeNumber`'s
negative numbers) and the manifests that name them. First screen 4 requests,
145,312 → 145,446 bytes brotli, its script 476,622 → 477,078 bytes.

## Playback and streaming (`playback.jsonl`, 6 alternating rounds)

| Scenario | Script ms/s before → after | Forced layouts /s (max of 6) | fps | frame p95 ms |
| --- | --- | --- | --- | --- |
| deck 3D desktop | 159.5 → 101.9 | 0 → 0 (0, 0) | 29.4 → 30.4 | 50 → 50 |
| deck 2D desktop | 45.8 → 47.0 | 0 → 0 (0, 0) | 62.7 → 62.7 | 16.8 → 16.7 |
| deck 3D mobile | 422.9 → 402.7 | 0 → 0 (0, 0) | 51.2 → 51.7 | 33.4 → 33.4 |
| deck 2D mobile | 224.6 → 213.5 | 0 → 0 (0, 0) | 62.3 → 62.4 | 16.8 → 16.8 |
| catalog stream desktop | 5.2 → 5.1 | 0 → 0 (0, 0) | 61.3 → 61.3 | 16.8 → 16.7 |
| catalog stream mobile | 26.1 → 33.5 | 0 → 0 (0, 0) | 61.3 → 60.4 | 16.8 → 16.8 |

No run of either build forces a layout. The 3D desktop script figure is bimodal as before; the
catalog stream's mobile script time moves with the load on the machine (26.0–26.7 in the
0.14.3 pass), and nothing in 0.14.4 runs while it streams.

## Pages: the regressions of the three-run table (`focused-pages.jsonl`, `focused-deck3d-mobile.jsonl`)

Six more alternating runs of each build:

| Route | Metric | Before (ms) | Median | After (ms) | Median |
| --- | --- | --- | ---: | --- | ---: |
| mobile deck | TBT | 252/0/125/153/165/184 | 159 | 179/0/20/0/3/0 | 1.5 |
| mobile deck-3d | TBT | 291/216/225/352/225/314 | 258 | 320/338/407/375/250/291 | 329 |
| mobile deck-3d | TBT (6 more) | 408/425/395/542/470/433 | 429 | 531/176/443/143/417/175 | 296.5 |
| mobile deck-3d | LCP | 2008/1948/1968/2052/1976/2116 | 1992 | 2072/2068/2060/2076/2028/2200 | 2070 |
| mobile deck-3d | LCP (6 more) | 2444/2232/2288/2248/2236/2288 | 2268 | 2276/2188/2184/2224/2316/2204 | 2214 |
| mobile catalog | TBT | 153/131/31/39/75/104 | 89.5 | 107/5/57/20/215/33 | 45 |
| mobile catalog | LCP | 1732/1768/1840/1804/1844/1652 | 1786 | 1684/1664/1716/1840/1792/1836 | 1754 |
| desktop catalog | LCP | 912/956/976/1056/1056/960 | 968 | 1036/1040/992/1044/1016/1000 | 1026 |

Mobile deck-3d went one way in the first six and the other way in the next six; all of these
are noise of figures that were bimodal before. Desktop deck-3d's transfer (606 → 817 KiB) is
bimodal in both builds (606.3 or 816.8 KiB in each).

## Build steps (`before-build.json`, `after-build.json`)

Medians of three warm runs, each after a warm-up, alternating the vendored library:
1,392 (1392/1375/1398) → 1,414 ms (1470/1414/1407), every step within 19 ms.

## `TrajectoryCanvas3D` without the mount read (not committed)

The change: the camera starts at aspect 1 and the renderer is not sized at mount; the
viewport's first `onResize` sets the aspect and redoes the framing that depends on it (content
radius below 1 AU), later sizes refitting as before (below 0.1 AU).

**Pictures** (`canvases-mount.txt`, `canvases-deck3d-sequence.txt`; `perf:canvases --sequence
deck-3d`). Deck 3D at JD 2461000.5 after mount, three window sizes, the inspector opened and
closed, the host hidden, resized and shown, and on a phone after mount, landscape and portrait:
identical apart from SwiftShader's noise (54 pixels at 2/255 after the inspector closed in one
run; the same build against itself gave 74 pixels at 2/255 there, 61 at 9/255 in landscape).
Every canvas followed its box in both builds.

The element-space mini 3D view differed in 130,151 pixels in one run. That view's framing
depends on load order, not on the change: the fit runs at mount with no positions (the Sun
close up), and is redone only when the selection's bodies arrive after the canvas has mounted.
With logging builds of both, each build showed both outcomes (0.14.4: a second fit in 3 of 17
runs; deferred size: 7 of 15), and in the 12 runs that saved the picture, pictures with the
same fits were byte for byte identical between the builds. The deferred size made the mount task shorter and so the second
fit somewhat more frequent. One run also showed a third framing (the refit with only part of
the bodies placed). This is a defect of its own, recorded under remaining limits.

**Load** (`mount-load-layout.txt`, 4 alternating traces of the first 6 s, 4× CPU):

| Run | Long tasks 0.14.4 / deferred | Longest ms | Layout in long tasks ms | Forced by script |
| --- | --- | --- | --- | --- |
| 1 | 12 (2,347) / 12 (2,053) | 385 / 265 | 654.4 / 611.1 | viewport / viewport |
| 2 | 13 (2,145) / 15 (2,320) | 283 / 293 | 658.0 / 576.8 | viewport / viewport |
| 3 | 14 (2,225) / 15 (2,380) | 309 / 475 | 653.0 / 731.8 | viewport / viewport |
| 4 | 13 (2,324) / 12 (2,433) | 464 / 314 | 652.8 / 684.1 | TrajectoryCanvas3D + viewport (3.9 ms) / viewport |

The mount's read forced a layout in 1 of 4 runs here, and cheaply; the deferred build never
forces it, but the layout time inside long tasks is the same.

**Pages** (`mount-pages.jsonl`, 8 alternating runs of mobile deck-3d):

| | TBT ms | Median | Longest task ms | Median |
| --- | --- | ---: | --- | ---: |
| 0.14.4 | 319/504/513/1016/551/574/449/603 | 532 | 189/221/246/447/229/239/199/263 | 234 |
| deferred size | 1023/598/715/574/520/458/968/565 | 586 | 446/306/235/267/277/239/443/254 | 272 |

No measurable improvement, so the change was reverted.

## `GaiaPlot` and `frame()` (`gaia-width-sweep*.txt`, `gaia-forced-layout.txt`)

The draw sizes the plot from `clientWidth`, an integer that Chromium snaps to device pixels by
the element's position; `frame()` gives the fractional border box. Across 1,123 window widths
and pixel ratios on the about page, `round(frame width × ratio)` picks a different bitmap side
in 82 of 267 widths at 1.25 and 42 of 267 at 1.5 (one pixel each); `round(round(frame width) ×
ratio)` matches `clientWidth` in all 1,123. The match is observed, not guaranteed: snapping
depends on the box's position, which `frame()` does not carry. And the gain is nothing worth
measuring: over the whole 8 s load of the Pleiades example, `GaiaPlot` forces 1–2 layouts
(1.3–3.2 ms in four runs, desktop and 4× CPU). It stays as it is.
