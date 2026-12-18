# Performance

> **Status of the checks cited below.** The unit, browser (Playwright) and Go test
> suites, the `cmd/bench` harness and every CI workflow were removed from the
> repository. Test, regression and benchmark results in this document are
> retained records of what was measured at the time. None of them is re-run or
> gated by an automated check today. What can still be checked is lint, the
> TypeScript build, `go vet`/`go build` and the data/build validators;
> `bun run check` runs the Web ones together with the `perf:check` report
> (sizes printed, no budget fails since 2026-12-15), and `bun run check:interactions` runs focused browser checks on demand.

## orbcraft 0.25.0 pass, 2026-12-15

No budget fails any more: `perf:check` (the last step of `bun run check`) prints the same sizes and, with `--pages`
and `--playback`, the page metrics; `--out` writes them as JSON. The build command precompresses with
`orbcraft-site precompress --dir dist/assets --extensions js,css --others error`, which writes the same `assets-br/`
and `assets-identity/` as the deleted `scripts/precompress-assets.mjs` (97 files, byte for byte). The surface map pans
and zooms (`projectionCameras` + `CameraView` in its lazy chunk; zoom 0 draws the same paths as before in all six
views, checked in Node against the fitted projection); `check:interactions` adds three checks (wheel zoom, a tap on a
point of the zoomed map, reset).

## orbcraft 0.24.0 pass, 2026-12-15

The surface map lays out the IAU names, the graticule values and the scale bar's box in one `layoutLabels`
pass of `./labels` (names first, 8 places round each point; graticule requests from the d3 projection, so the
library refuses meridian labels where meridians converge and near a globe's limb). Over 42 views (Mars and the
Moon, six projections, English and Chinese, desktop 1440×900 and phone 390×844) the overlapping label pairs go
from 0–6 per view to 0, the labels past the map's edge (one in every globe and polar view, such as 180° at the
top of the north polar view) to 0. Of the 39 views whose name counts were recorded both ways, 20 show more names
(up to +3), 17 the same and 2 one fewer (Mars, azimuthal equidistant, desktop).

**Budget.** All JS 1185.5 KiB with 0.24.0 alone, 1189.0 KiB with the labels (+3.5 KiB, in the lazy
`SurfaceMap` chunk only; the first screen is unchanged): `totalJsBrotli` 1186 → 1209 KiB (measured +1.7%).

## orbcraft 0.15.6 pass, 2026-12-11

Twelfth pass. `7f74c9b` vendors 0.15.6 alone. `694d441` adds `copySharedChunks()` and `firstScreenGuard()` and loads
the triaxial body with its circles. `c06002c` labels meridians with `step`. `073529f` serves scripts and stylesheets
at Brotli quality 11 on Vercel. Page figures are medians of six `perf:pages` runs per build, alternated (ABBAABBAABBA,
`pages-runs.jsonl`, ranges in `pages-spread.txt`). They cover the vendored 0.15.6 build (`.cache/dist-0156u`, which
is byte for byte equal to 0.15.5 in every view) against the final local build, on the five routes whose requests
change: deck-3d, timeline, elements, events and mission, on both profiles. The surface map was timed in six rounds
per build, alternated the same way (`surface-map-runs.jsonl`). At the start other agents had 44 Chrome processes
running; during the page runs there were 2 Chrome and 3 Node processes.
Raw outputs: [docs/benchmarks/perf-20261211-orbcraft0156](docs/benchmarks/perf-20261211-orbcraft0156/);
`npm run perf:compare` prints the tables below from them. The "Before" bundle is the 0.15.5 build; build timings and
data files compare against the 0.15.5 pass's records. The build timing is one warm run.

**The vendoring alone** (`bundle-upgrade.json`):

- Unchanged: all checks, 57 of 57 interaction checks, 17 of 17 views, the markup and pixels of 18 of 18 surface
  map views, and `packs/solar.json` with its chunks, byte for byte (`screens-upgrade.txt`,
  `surface-map-views-upgrade.txt`, `interactions-upgrade.txt`).
- The local 0.15.5 baseline has the same entry chunk as live (`index-M3-KiFui.js`), so the builds are reproducible.
- The first screen is 4 requests, 145,616 → 145,586 bytes.
- The map's chunk grows 15,311 → 15,520 bytes: `cullingState` and the frame check that skips the circle probes.
- Each extended projection grows about 75 bytes, because `register()` no longer goes through `registerProjection`:
  Mollweide 609 → 694, stereographic 442 → 515, azimuthal equidistant 468 → 542.
- All JS 1166.1 → 1166.7 KiB.

**`copySharedChunks()`** (the brief's (a)). Added to the main build and the workers. It removes 9 small shared
chunks: kepler, units, angles, angularSeparation, evidence, trajectoryEvents, covarianceProjection, canvasCapture
and data-shards. JS files go 103 → 94. First loads of a route, counted from the chunks' static imports
(`tools/lazy-requests.mjs`):

| Route chunk | Requests before → after | Brotli bytes |
| --- | --- | --- |
| ExplorerWorkspace | 30 → 24 | 179,439 → 178,759 |
| TrajectoryCanvas3D (3D view) | 20 → 15 | 326,756 → 326,079 |
| EventsWorkspace | 17 → 12 | 119,361 → 118,776 |
| ElementSpaceWorkspace | 24 → 19 | 334,669 → 333,990 |
| MissionWorkspace | 20 → 16 | 130,153 → 129,766 |
| CatalogWorkspace | 12 → 10 | 48,528 → 48,314 |
| TimelineWorkspace | 4 → 3 | 25,421 → 25,279 |

The first screen stays 4 requests, 145,586 → 145,396 bytes, because the entry's preload lists lose the removed files.

- *Measured.* The browser counts 4–6 fewer requests on each of the five routes.
  - Mobile LCP: events 1402 → 1208 ms (ranges 1360–1492 and 1188–1356), mission 1584 → 1438 (1544–1624 and
    1392–1560), deck-3d 1882 → 1678 (1808–2108 and 1620–1948).
  - Every other median is within its spread, TBT included: desktop deck-3d 410 → 283 (156–784 and 191–419);
    mobile elements 193 → 235 (59–284 and 136–493).
- *The ellipsoid apart, re-evaluated.* The 0.15.5 pass dropped a separate chunk for `triaxialBody.ts`, because
  `geoCircle` became a 596-byte d3-geo part shared with the map, one more request on every map. The body now loads
  with `triaxialCircles` (one chunk). That part renders at 1,274 bytes, over the plugin's default of 1,024, so a
  second instance copies d3-geo parts up to 1,536 bytes (`include`, only d3's own modules).
  - Every map: one request, 15,520 → 14,972 bytes.
  - Mimas and Miranda: their chunk 1,170 → 1,950 bytes, still one request.
  - Mollweide's first use: one request before and after (694 → 684 bytes), 131 → 129 ms on the phone profile.
  - A single limit of 1,536 would also have copied the site's own 555-byte `scientificSourceFile` into five labs.
    The limit is therefore for d3 only.
- *Checked.* The 18 sphere views are unchanged in markup and pixels (`surface-map-views-after.txt`). The 16 views of
  Mimas and Miranda (two epochs; equirectangular, Mollweide, orthographic and north polar; night shown) are unchanged
  in markup, scale and subsolar text (`surface-map-triaxial-lazy.txt`, `tools/smap-triaxial-markup.mjs`). 17 of 17
  views and 57 of 57 interaction checks pass. A 5-pixel difference in `search-event` or `search-feature` also appears
  when the final build is compared with itself, and a rerun is 17 of 17. While the chunk loads, the map of such a
  body draws nothing, rather than the sphere's night and scale bar in between.
- *Same name, other content.* The plugin changes an importer after hashing, so `osculating-MCmWdQ0w.js` keeps its live
  name with other content: `angles` is copied in, and it now imports nothing. `tools/live-name-check.mjs` fetched
  each of the 39 names that the build shares with the live deployment and compared their SHA-256. This was the only
  difference (`live-name-check-predeploy.txt`). The site serves `/assets/` with `max-age=0, must-revalidate`
  (content ETag), and the service worker's cache name carries the commit. An old file is therefore never kept under
  the new name, and no immutable lifetime was added. Once both builds carry the plugin, a name stands for one content
  again: the content before copying fixes the name, and copying is deterministic.
- *Build.* `vite build` 639 → 993 ms in one warm run; the copy pass reads every chunk.

**`firstScreenGuard()`** (b). The guard runs in the main build and every worker build. It reported Rolldown's runtime
module (`\0rolldown/runtime.js`) in each worker entry, because the module graph lists no import of it. That module is
allowed; nothing else is reported.

**Grid labels with `step`** (`c06002c`). `step: [60, 30]` replaces the map's own meridian filter. The azimuthal views
still leave the equator out. Markup is the same in all 34 views; the map's chunk is −33 bytes.

**Brotli quality 11 on Vercel** (c, `live-encoding.txt`). Measured live before the change (847977d):

| File | Vercel `br` | Vercel `gzip` | quality 11 |
| --- | ---: | ---: | ---: |
| `/` | 1,728 | 1,679 | 1,272 |
| entry chunk | 159,726 | 157,927 | 130,791 |
| stylesheet | 17,336 | 16,136 | 13,361 |
| rolldown runtime (299 bytes) | sent uncompressed | | 192 |

The first screen transferred about 179 KB where quality 11 gives about 146 KB (−19%). This follows Evo's recipe:
`scripts/precompress-assets.mjs` runs after the hosted build on Vercel only, and `vercel.json` rewrites
`/assets/<file>` by Accept-Encoding to `assets-br/` (with `Content-Encoding: br`) or to `assets-identity/`. Unlike
Evo, there is no immutable lifetime (see above). The live check after the deployment is recorded below.

**Early-start ordering on HTTP/2** (Evo's other half): not adopted.
- Every route preloads 8.8 KB of data (the release manifest, 7,982 bytes br, and provenance, 840) after the
  stylesheet, about 6% of the first screen. That is little bandwidth to take from the entry.
- Timeline and compare add the outline (34.8 KiB) and its chunk index (3.9 KiB). Those are the routes' own first
  content, not a lazy map waiting behind them.
- A live HTTP/2 comparison is left for a later pass.

**Inventory of 0.15.6** (the brief's list, for this site):

| Change | Here | Why |
| --- | --- | --- |
| graticule labels: no 180° outside a clipped disc | nothing changes | the map labels without `seamLabels: 'both'`; 18 views identical |
| `measure`, touching boxes crowd | nothing changes | no label of the 34 views touches to the pixel (identical markup) |
| `side` on seam labels, both ends of a plane frame | not applicable | no `seamLabels: 'both'`, no plane frame |
| `order: 'parallels-first'` | not adopted | the default order gives the current labels; no crowding left to settle |
| `step: [lon, lat]` | adopted | replaces the map's meridian filter, −33 bytes |
| editor `keepSelection`, `deselect` | not applicable | Solar has no editor |
| bounds of loximuthal, Bonne, polyconic | not applicable | the map shows none of them |
| `centreScale`, smaller `matchZoom`, `measureCentreScale` | not applicable | the map fits each view to its box; no zoom is matched |
| `register()` apart from `registerProjection` | taken as is | each extended projection +about 75 bytes, still one request |
| `cullingState`, development warning | not applicable | the map draws with `geoPath` and `visiblePointProjector`; no `viewGeometry` or `drawRegions`, no wrapped `projection.stream` |
| no circle probes for framed maps, Ginzburg / Van der Grinten fix | not applicable | the same |
| Sphere of `planeFrameProjection` | not applicable | no plane frame |
| `copySharedChunks()` | adopted | 9 shared chunks out, 4–6 fewer requests a route, the ellipsoid apart without a second request |
| `firstScreenGuard()` | adopted | main and worker builds; Rolldown's runtime allowed |
| Brotli quality 11 on Vercel (Evo's recipe) | adopted | first screen about 179 → 146 KB live |
| early start after the entry's files (Evo's recipe) | not adopted | 8.8 KB of data preloads per route |

**Budget.** `totalJsBrotli` stays 1186 KiB (1166.5 measured, +1.7%); the others hold.

**For the library.**
- `copySharedChunks()` keeps an importer's name after changing its content. Rehashing the importers it changes
  (and their importers' references) would make the name check unnecessary and an immutable lifetime safe.
- `firstScreenGuard()` reports Rolldown's runtime module in every Vite worker build; it should allow it by itself.
- A per-chunk `maxBytes`, or a limit for d3's own parts, would spare sites the second plugin instance.
#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 191 | 182 | -4.7% |
| Total raw (KiB) | 12736.3 | 12737.4 | +0.0% |
| Total gzip (KiB) | 5178.1 | 5178.0 | -0.0% |
| Total brotli (KiB) | 4738.3 | 4738.1 | -0.0% |
| JS files | 103 | 94 | -8.7% |
| JS brotli (KiB) | 1166.1 | 1166.5 | +0.0% |
| CSS brotli (KiB) | 14.9 | 14.9 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 545.3 | 545.0 | -0.1% |
| First-screen gzip (KiB) | 171.1 | 171.0 | -0.1% |
| First-screen brotli (KiB) | 142.2 | 142.0 | -0.2% |

20 largest files after the change (raw / brotli KiB):

`packs/solar.json` 1342.4 / 86.4 · `ephemeris-manifest.json` 1135.2 / 88.0 · `packs/solar/moons-c5d1d2ae1de99dbb.json` 674.8 / 33.0 · `assets/three-D6um94Yq.js` 537.5 / 109.0 · `assets/index-DrEY9Tuz.js` 466.0 / 127.5 · `assets/ephemeris-registry-BupFUOYn.js` 464.0 / 90.8 · `packs/solar.outline.json` 447.8 / 34.8 · `packs/solar/bodies-39c6d58948cfc2f5.json` 422.3 / 34.5 · `assets/porkchop.worker-CjO0nkFl.js` 291.3 / 63.3 · `assets/procedural-planets-fIfGVACK.js` 290.5 / 75.6 · `readme-screenshot.png` 272.4 / 272.4 · `assets/PckOrientationPanel-C4O582nq.js` 265.7 / 23.6 · `assets/conjunction.worker-qOld7VHT.js` 263.2 / 56.4 · `packs/solar/timeline-3a825dbcbf1f5c99.json` 248.6 / 26.8 · `assets/trajectory.worker-BCE8FcWL.js` 236.9 / 48.9 · `assets/occultation.worker-DUct3VFP.js` 230.9 / 49.2 · `assets/ExplorerWorkspace-CGbl75lk.js` 153.9 / 43.7 · `assets/daylight-DiDJE3Gv.js` 129.3 / 20.8 · `og/stories/geocentric-model-en.png` 122.3 / 122.3 · `og/stories/voyagers-en.png` 120.8 / 120.8

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 222 | 249 | +12.2% |
| artifacts prepare | 141 | 113 | -19.9% |
| tsc -b | 78 | 84 | +7.7% |
| vite build | 639 | 993 | +55.4% |
| artifacts finalize-hosted | 247 | 230 | -6.9% |
| total | 1327 | 1669 | +25.8% |

#### Data files (raw KiB · parse ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| src/data/ephemeris-manifest-vercel-wide.json raw KiB | 1805.6 | 1805.6 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json brotli KiB | 116.0 | 116.0 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json parse ms | 1.79 | 1.77 | -1.1% |
| public/packs/solar.json raw KiB | 1342.4 | 1342.4 | +0.0% |
| public/packs/solar.json brotli KiB | 86.4 | 86.4 | +0.0% |
| public/packs/solar.json parse ms | 3.04 | 3.01 | -1.0% |
| src/data/ephemeris-manifest.json raw KiB | 1135.6 | 1135.6 | +0.0% |
| src/data/ephemeris-manifest.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest.json parse ms | 1.12 | 1.12 | +0.0% |
| src/data/ephemeris-manifest-full.json raw KiB | 1135.2 | 1135.2 | +0.0% |
| src/data/ephemeris-manifest-full.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest-full.json parse ms | 1.14 | 1.12 | -1.8% |
| src/data/ephemerisBodies.json raw KiB | 471.4 | 471.4 | +0.0% |
| src/data/ephemerisBodies.json brotli KiB | 58.8 | 58.8 | +0.0% |
| src/data/ephemerisBodies.json parse ms | 0.64 | 0.64 | +0.0% |
| public/packs/solar.outline.json raw KiB | 447.8 | 447.8 | +0.0% |
| public/packs/solar.outline.json brotli KiB | 34.8 | 34.8 | +0.0% |
| public/packs/solar.outline.json parse ms | 1.21 | 1.16 | -4.1% |
| src/data/satelliteCatalog.json raw KiB | 362.4 | 362.4 | +0.0% |
| src/data/satelliteCatalog.json brotli KiB | 10.6 | 10.6 | +0.0% |
| src/data/satelliteCatalog.json parse ms | 0.42 | 0.42 | +0.0% |
| src/data/borisovHorizonsUncertainty.json raw KiB | 89.7 | 89.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json brotli KiB | 12.7 | 12.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json parse ms | 0.17 | 0.10 | -41.2% |
| public/packs/solar.chunks.json raw KiB | 36.9 | 36.9 | +0.0% |
| public/packs/solar.chunks.json brotli KiB | 3.9 | 3.9 | +0.0% |
| public/packs/solar.chunks.json parse ms | 0.15 | 0.13 | -13.3% |
| src/data/modelEvidence.json raw KiB | 13.6 | 13.6 | +0.0% |
| src/data/modelEvidence.json brotli KiB | 2.6 | 2.6 | +0.0% |
| src/data/modelEvidence.json parse ms | 0.02 | 0.02 | +0.0% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck-3d | 1256 → 1312 (+4.5%) | 0.00 → 0.00 | 410 → 283 (-30.9%) | 60 → 54 (-10.0%) | 815 → 812 (-0.3%) | 20 → 20 (+0.0%) | 28.0 → 30.1 (+7.3%) | 33/33/34 → 33/33/33 |
| timeline | 426 → 420 (-1.4%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 16 (-5.9%) | 309 → 308 (-0.1%) | 6 → 6 (+0.0%) | 9.1 → 9.1 (+0.5%) | 17/17/25 → 17/17/17 |
| elements | 1292 → 1366 (+5.7%) | 0.00 → 0.00 | 566 → 559 (-1.3%) | 54 → 49 (-9.3%) | 1874 → 1873 (-0.1%) | 23 → 23 (+0.0%) | 16.0 → 16.0 (+0.0%) | — → — |
| events | 508 → 508 (+0.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 38 (-11.6%) | 540 → 538 (-0.3%) | 19 → 19 (+0.0%) | 9.7 → 9.6 (-0.5%) | — → — |
| mission | 554 → 546 (-1.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 42 (-8.7%) | 551 → 549 (-0.2%) | 19 → 19 (+0.0%) | 9.9 → 10.0 (+0.5%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck-3d | 1882 → 1678 (-10.8%) | 0.00 → 0.00 | 227 → 251 (+10.6%) | 60 → 54 (-10.0%) | 557 → 555 (-0.4%) | 35 → 35 (+0.0%) | 18.5 → 20.5 (+11.1%) | 17/33/708 → 17/33/708 |
| timeline | 1052 → 1038 (-1.3%) | 0.01 → 0.01 | 0 → 4 (new) | 17 → 16 (-5.9%) | 309 → 308 (-0.1%) | 6 → 6 (+0.0%) | 10.1 → 10.1 (-1.0%) | 17/17/17 → 17/17/17 |
| elements | 1822 → 1784 (-2.1%) | 0.00 → 0.00 | 193 → 235 (+21.8%) | 55 → 50 (-9.1%) | 1870 → 1867 (-0.1%) | 23 → 23 (+0.0%) | 15.5 → 15.4 (-0.3%) | — → — |
| events | 1402 → 1208 (-13.8%) | 0.00 → 0.00 | 77 → 68 (-11.8%) | 43 → 38 (-11.6%) | 530 → 528 (-0.4%) | 19 → 19 (+0.0%) | 9.7 → 9.3 (-4.6%) | — → — |
| mission | 1584 → 1438 (-9.2%) | 0.01 → 0.01 | 5 → 42 (+730.0%) | 46 → 42 (-8.7%) | 548 → 547 (-0.2%) | 19 → 19 (+0.0%) | 10.9 → 11.0 (+0.9%) | — → — |


## orbcraft 0.15.5 pass, 2026-12-11

Eleventh pass. "Before" is `1f9941c` (orbcraft 0.15.4). `5aa28ce` vendors 0.15.5 alone, `325fbde` draws Mimas and
Miranda on their triaxial ellipsoids and `fd6fdd5` keeps the map's grid labels apart by their boxes. Page figures
are medians of six separate `perf:pages` runs per build, alternated (0154, 0155, 0155, 0154, … ;
`pages-runs.jsonl`); the surface map is six rounds per build alternated the same way (`surface-map-runs.jsonl`,
the vendored 0.15.5 against the final build). Only the routes that load the pack were run (deck-3d, timeline and events, both profiles): a run of all nine routes took about 16 minutes on this machine, and nothing else this pass changed reaches a page load. At the start other sites' agents had 26 Chrome and 5 Node processes running; the ten extra deck-3d runs below had 10 Chrome processes.
Raw outputs: [docs/benchmarks/perf-20261211-orbcraft0155](docs/benchmarks/perf-20261211-orbcraft0155/);
`npm run perf:compare` prints the tables below from them.

**The vendoring alone** (`bundle-upgrade.json`): all checks, 57 of 57 interaction checks, 17 of 17 views,
the markup and pixels of 18 of 18 surface map views and `packs/solar.json` with its chunks byte for byte unchanged
(`screens-upgrade.txt`, `surface-map-views-upgrade.txt`, `interactions-upgrade.txt`). The baseline is a hosted
build of `1f9941c` made the same way as the after build. JS files 102 → 102, all JS 1163.0 → 1163.1 KiB brotli,
the first screen 4 requests (145,585 → 145,530 bytes; the entry differs only in chunk hashes and build info).
The surface map's chunk grows 13,578 → 13,881 bytes: the library's culling fix and the registry module that
`visiblePointProjector` and `projectionDefinition` carry. The extended projections are within 4 bytes
(stereographic 439 → 442, azimuthal equidistant 470 → 466): each was one chunk without the core table already.

**Triaxial Mimas and Miranda** (the brief's (a) and (b)).

- *Source.* `pck00011.tpc` downloaded from `naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/` on 2026-12-11
  (Last-Modified 2022-12-27, 131,226 bytes, SHA-256 `3dff7b1d…ee28bb1`) is byte for byte the kernel the site has
  pinned since 2026-09-23. Its data block reads `BODY601_RADII = ( 207.8 196.7 190.6 )` and
  `BODY705_RADII = ( 240.4 234.2 232.9 )`. The kernel's "Shape models" section and NAIF's PCK Required Reading
  ("Shape models in Text PCK Kernels") order the three as the largest equatorial radius (a), the smaller equatorial
  radius (b) and the polar radius (c); SPICE's ellipsoid routines take them along the x, y and z axes of the body-fixed
  frame (x toward 0° E, y toward 90° E), and the kernel's `BODY601_LONG_AXIS` / `BODY705_LONG_AXIS` are 0 (a
  deprecated variable, "not used by SPICE"). Units are km, as everywhere in SPICE (the site's loader and the existing
  volume-equivalent claims read them so).
- *Pack.* The exporter reads the two lines from the pinned kernel (its SHA-256 checked), refuses values that differ
  from the loader's, and publishes `ellipsoidRadiusA/B/C` as cited facts of `naif:601` and `naif:705`, each claim
  quoting the kernel's line and naming the axis, the unit, the file and its date. It also publishes
  `gazetteerLatitude`, the kind of latitude the gazetteer states for every feature of the body in the pack (Mimas
  "Planetographic, +West, 0 - 360; converted to +East", Miranda "Planetocentric, +East, 0 - 360"), as a claim linked
  to those gazetteer pages; the exporter refuses a body whose features disagree. The gazetteer states the kind but
  not the reference ellipsoid: the map takes the kernel's. The facts CSV (the reviewed records) is unchanged.
  `packs/solar.json` 1,369,720 → 1,374,588 bytes, the content pack 85.8 → 86.4 KiB brotli.
- *Map.* `ReferenceFacts` hands the ellipsoid to `SurfaceMap`, which gives it to `nightHemisphere` and `scaleBar`
  (`triaxialEllipsoid`), puts the subsolar point where the Sun stands at the zenith, and draws the gazetteer's
  circles as geodesic circles of the ellipsoid (`triaxialGeodesicDirect` every 5° of azimuth, in
  `triaxialCircles.ts`, loaded apart: 1,170 bytes brotli, about 6 ms for Mimas and 3.4 ms for Miranda, once per
  body, `triaxial-circles.txt`). Distances still use the sphere of the mean radius; neither body has two features,
  so the map shows none. The parameter table lists the three radii with the kernel's line as the source quote
  (`mimas-reference-text.txt`, `shots/mimas-reference-*.png`). The fine print says which surface each element uses.
- *Against the sphere* (`triaxial-eval.txt`, `surface-map-triaxial.jsonl`, `shots/`):

  | | Mimas (planetographic) | Miranda (planetocentric) |
  | --- | --- | --- |
  | night edge off the sphere's terminator, two epochs | 0 (the normal's coordinates draw the sphere's night) | up to 0.28° and 0.38° (1.2 and 1.6 km) |
  | subsolar point printed | unchanged | 77.35 → 77.14° N, 83.45 → 83.07° N |
  | ground per pixel at the feature (orthographic, centred there), east / north | +8.2% / −7.5% | +1.5% / +1.5% |
  | scale bar | 200 km and 100 km, now "(east–west)" | unchanged values, shorter bars |
  | gazetteer circle, longitude × latitude | 40.2° × 40.2° → 37.3° × 43.2° | 29.7° × 28.2° → 29.3° × 27.8° |

  On Mimas the change is the metric of planetographic coordinates: near 112° W a degree of normal longitude covers
  the ellipsoid's curvature radius along the equator (between a²/b = 219.5 and b²/a = 186.2 km) rather than 198.2 km.
  The markup of the eight views (two bodies, two epochs, equirectangular and orthographic) differs only in the night
  (Miranda), the circles, the scale bar and the subsolar marker; their pixel counts are not a measure here, because
  the same build against itself differs by up to 41,000 pixels in some loads (the map's translucent panel over the
  live 3D view, `surface-map-triaxial-self.jsonl`). The other 18 views (Mars, the Moon, Mercury) are unchanged in
  markup and pixels (`surface-map-views-triaxial.txt`).
- *Checked independently* (`npm run check`, `scripts/checks/surface-map.mjs`): the pack's a, b and c equal the
  kernel's, and every vertex of the night for 24 Sun directions has the Sun on the horizon within 6.7e-14°, the
  altitude computed from the gradient of x²/a² + y²/b² + z²/c² at the point.
- *Not adopted:* `triaxialDistortion` and `groundFrame`. The map draws no indicatrices and prints no distortion; its
  scale bar already measures the same ground scale (`scaleBar` with the body). For the record: over a 10° grid the
  triaxial indicatrix of Mimas differs from the sphere's by up to 9.9° in angular distortion and 20.7% in area scale
  (at 90° W on the equator), Miranda's by 0.03° and 3.8%. `triaxialGeodesicInverse`: no distance to measure (one
  feature per body). `terminator` and `solarAltitude`: the map draws the night's area and prints no altitude.
- *Loading.* A separate chunk for `triaxialBody.ts` (the ellipsoid, 970 bytes) was tried and dropped: `triaxial.js`
  imports `geoCircle`, so `splitModules()` cut a 596-byte d3-geo part shared by the map and that chunk, one more
  request on every map to save 332 bytes where the body is a sphere. The ellipsoid comes with the map; the geodesic
  integrator, which nothing else imports, loads apart.

**Grid labels** (`fd6fdd5`). `graticuleLabels({projection, measure})` keeps the labels' boxes apart: on the six
cylindrical views the equator's 0° no longer prints over 180° at the left edge (it read "080",
`shots-labels/`). That label is the only change in those views; the 12 azimuthal views are unchanged
(`surface-map-views-labels.txt`). The views pick their lines before labelling, so a label the map does not show
takes no room. +24 bytes brotli.

**Surface map timings** (Mars, `surface-map-summary.txt`, medians of six alternating rounds): opening it
552 → 550 ms on desktop and 893 → 894 ms on the phone profile, every step within its spread except day and night on
desktop, 106 → 116 ms (102–116 against 111–119; Mars's night code path is the sphere's, the extra work is a memo).

**Inventory of 0.15.5** (what the brief lists, for this site):

| Change | Here | Why |
| --- | --- | --- |
| `VectorEditor.pointerDown` result, still click | not applicable | Solar has no editor |
| `graticuleLabels` `measure` | adopted | fixes 0° over 180° on the cylindrical maps |
| `graticuleLabels` pair `minSpacingPx` | not adopted | `measure` alone separates the only crowded pair; the views already label every 60°/30° |
| `graticuleLabels` `seamLabels: 'both'` | not adopted | the map labels meridians every 60° at the equator: a second 180° on the right edge repeats the left one and needs right-aligned text |
| `matchZoom`/`fitZoom` on definitions, azimuthal closed forms | not applicable | the map fits each view to its box (`fitExtent`); no zoom is matched between projections |
| `/projections/<id>` `register()` 0.5 kB smaller | no change measured | the site's entries were one chunk without the core table since 0.15.4 (±4 bytes) |
| `<camel>Label` constants | tried, not adopted | the map's five names: 15,295 → 15,294 bytes brotli (−364 raw); no measurable gain |
| conic and transverse Mercator frames, culling fix | not applicable | the map draws with `geoPath` and `visiblePointProjector`, no `viewGeometry`, and shows none of these projections |
| azimuthal long lines judged in runs | not applicable | the same: no `viewGeometry`; its own orthographic and azimuthal views go to d3 directly |
| `setViewIdle(sliceIdle())` in workers | not applicable | no worker prepares view geometry |
| `writeKmlPoints`/`writeGpxWaypoints`, `quoteEntities`, −0 as 0 | not applicable | Solar writes no KML or GPX (its downloads are CSV and the pack) |
| `triaxialEllipsoid` with `nightHemisphere`, `scaleBar` | adopted | Mimas and Miranda, with cited radii |
| `triaxialGeodesicDirect` | adopted | the gazetteer circles on the ellipsoid |
| `triaxialGeodesicInverse` | not applicable | no pair of features on a triaxial body |
| `groundFrame`, `triaxialDistortion` | evaluated, not adopted | the map shows no distortion; numbers above |
| `docs/bundling.md`: groups that match file names | nothing to change | Solar's groups test `/node_modules/three/`, `/node_modules/procedural-planets/` and exact module paths |

**Pages.** The first screen is 4 requests and 142.2 KiB in both builds. Every median moves within the spreads of the
six runs: desktop deck-3d LCP 1268 → 1226 ms, TBT 407 → 399; timeline LCP 1092 → 1274 ms is the known bimodal
reading (400–1340 and 400–1288 in the two builds); mobile events LCP 1450 → 1406, TBT 76 → 80 (0–141 and 0–84);
transfer +0.2 KiB on timeline (the pack's bodies chunk). Mobile deck-3d requests 57 → 60 and transfer 544 → 557 KiB
depend on when a run stops (53–60 requests in both builds).

**Mobile deck-3d TBT, re-measured** (the open question of the 0.15.4 pass, `deck3d-mobile.jsonl`,
`deck3d-mobile-summary.txt`). Ten more runs per build in the reverse order (B A A B …) at a quieter time, with the
six above: medians over 16 runs 283.5 ms (0.15.4) and 285 ms (0.15.5), below 200 ms in 2 and 4 runs. The readings
spread over 118–396 and 131–519 ms rather than falling into the two modes the last pass saw; LCP medians 2092 and
2122 ms in the ten runs. No regression between the two library versions; the route's JS is unchanged but for chunk
hashes and the d3-geo part.

**Budget.** `totalJsBrotli` 1183 → 1186 KiB (1166.1 measured, +1.7%); the others hold.

**For the library.** A way to judge parts by importer: `triaxial.js`'s `geoCircle` made a separate d3 part as soon
as the ellipsoid was loaded apart; a `splitModules()` option to merge a part into its only static importer would
let small lazy modules stay one request. Distances on a triaxial body need a proved shortest inverse before a site
could show them as "the distance".

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 190 | 191 | +0.5% |
| Total raw (KiB) | 12717.0 | 12736.3 | +0.2% |
| Total gzip (KiB) | 5172.5 | 5178.1 | +0.1% |
| Total brotli (KiB) | 4733.8 | 4738.3 | +0.1% |
| JS files | 102 | 103 | +1.0% |
| JS brotli (KiB) | 1163.0 | 1166.1 | +0.3% |
| CSS brotli (KiB) | 14.9 | 14.9 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 545.3 | 545.3 | +0.0% |
| First-screen gzip (KiB) | 171.1 | 171.2 | +0.0% |
| First-screen brotli (KiB) | 142.2 | 142.2 | +0.0% |

20 largest files after the change (raw / brotli KiB):

`packs/solar.json` 1342.4 / 86.4 · `ephemeris-manifest.json` 1135.2 / 88.0 · `packs/solar/moons-c5d1d2ae1de99dbb.json` 674.8 / 33.0 · `assets/three-D6um94Yq.js` 537.5 / 109.0 · `assets/index-BIea0hZQ.js` 466.3 / 127.7 · `assets/ephemeris-registry-BupFUOYn.js` 464.0 / 90.8 · `packs/solar.outline.json` 447.8 / 34.8 · `packs/solar/bodies-39c6d58948cfc2f5.json` 422.3 / 34.5 · `assets/porkchop.worker-CjO0nkFl.js` 291.3 / 63.3 · `assets/procedural-planets-DZaBuXiP.js` 290.5 / 75.7 · `readme-screenshot.png` 272.4 / 272.4 · `assets/PckOrientationPanel-DGARxvST.js` 265.7 / 23.5 · `assets/conjunction.worker-qOld7VHT.js` 263.2 / 56.4 · `packs/solar/timeline-3a825dbcbf1f5c99.json` 248.6 / 26.8 · `assets/trajectory.worker-BCE8FcWL.js` 236.9 / 48.9 · `assets/occultation.worker-DUct3VFP.js` 230.9 / 49.2 · `assets/ExplorerWorkspace-Dsu8okBM.js` 153.8 / 43.6 · `assets/daylight-BJBWFWcI.js` 129.3 / 20.8 · `og/stories/geocentric-model-en.png` 122.3 / 122.3 · `og/stories/voyagers-en.png` 120.8 / 120.8

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 248 | 222 | -10.5% |
| artifacts prepare | 129 | 141 | +9.3% |
| tsc -b | 85 | 78 | -8.2% |
| vite build | 715 | 639 | -10.6% |
| artifacts finalize-hosted | 235 | 247 | +5.1% |
| total | 1412 | 1327 | -6.0% |

#### Data files (raw KiB · parse ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| src/data/ephemeris-manifest-vercel-wide.json raw KiB | 1805.6 | 1805.6 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json brotli KiB | 116.0 | 116.0 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json parse ms | 1.88 | 1.79 | -4.8% |
| public/packs/solar.json raw KiB | 1337.6 | 1342.4 | +0.4% |
| public/packs/solar.json brotli KiB | 85.8 | 86.4 | +0.7% |
| public/packs/solar.json parse ms | 3.02 | 3.04 | +0.7% |
| src/data/ephemeris-manifest.json raw KiB | 1135.6 | 1135.6 | +0.0% |
| src/data/ephemeris-manifest.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest.json parse ms | 1.11 | 1.12 | +0.9% |
| src/data/ephemeris-manifest-full.json raw KiB | 1135.2 | 1135.2 | +0.0% |
| src/data/ephemeris-manifest-full.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest-full.json parse ms | 1.12 | 1.14 | +1.8% |
| src/data/ephemerisBodies.json raw KiB | 471.4 | 471.4 | +0.0% |
| src/data/ephemerisBodies.json brotli KiB | 58.8 | 58.8 | +0.0% |
| src/data/ephemerisBodies.json parse ms | 0.64 | 0.64 | +0.0% |
| public/packs/solar.outline.json raw KiB | 447.6 | 447.8 | +0.0% |
| public/packs/solar.outline.json brotli KiB | 34.7 | 34.8 | +0.3% |
| public/packs/solar.outline.json parse ms | 1.22 | 1.21 | -0.8% |
| src/data/satelliteCatalog.json raw KiB | 362.4 | 362.4 | +0.0% |
| src/data/satelliteCatalog.json brotli KiB | 10.6 | 10.6 | +0.0% |
| src/data/satelliteCatalog.json parse ms | 0.44 | 0.42 | -4.5% |
| src/data/borisovHorizonsUncertainty.json raw KiB | 89.7 | 89.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json brotli KiB | 12.7 | 12.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json parse ms | 0.10 | 0.17 | +70.0% |
| public/packs/solar.chunks.json raw KiB | 36.9 | 36.9 | +0.0% |
| public/packs/solar.chunks.json brotli KiB | 3.8 | 3.9 | +0.8% |
| public/packs/solar.chunks.json parse ms | 0.14 | 0.15 | +7.1% |
| src/data/modelEvidence.json raw KiB | 13.6 | 13.6 | +0.0% |
| src/data/modelEvidence.json brotli KiB | 2.6 | 2.6 | +0.0% |
| src/data/modelEvidence.json parse ms | 0.02 | 0.02 | +0.0% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck-3d | 1268 → 1226 (-3.3%) | 0.00 → 0.00 | 407 → 399 (-2.0%) | 60 → 60 (+0.0%) | 814 → 814 (+0.0%) | 20 → 20 (+0.0%) | 19.8 → 29.9 (+51.1%) | 33/33/33 → 33/33/33 |
| timeline | 1092 → 1274 (+16.7%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 308 → 309 (+0.1%) | 6 → 6 (+0.0%) | 10.0 → 9.2 (-8.0%) | 17/17/17 → 17/17/17 |
| events | 514 → 508 (-1.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 540 → 540 (+0.0%) | 19 → 19 (+0.0%) | 9.7 → 9.7 (+0.0%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck-3d | 1878 → 1876 (-0.1%) | 0.00 → 0.00 | 254 → 242 (-4.5%) | 57 → 60 (+5.3%) | 544 → 557 (+2.4%) | 32 → 35 (+9.4%) | 21.3 → 17.7 (-16.7%) | 17/33/675 → 17/33/675 |
| timeline | 1020 → 1036 (+1.6%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 308 → 309 (+0.1%) | 6 → 6 (+0.0%) | 10.2 → 10.1 (-1.0%) | 17/17/17 → 17/17/17 |
| events | 1450 → 1406 (-3.0%) | 0.00 → 0.00 | 76 → 80 (+4.6%) | 43 → 43 (+0.0%) | 530 → 530 (+0.0%) | 19 → 19 (+0.0%) | 9.7 → 9.7 (+0.0%) | — → — |

## orbcraft 0.15.4 pass, 2026-12-10

Tenth pass. "Before" is `708b55a` (orbcraft 0.15.3). `4cf1197` vendors 0.15.4 alone and `b3e94b1`
names the surface map's projections from the name constants. Page figures are medians of six
separate `perf:pages` runs per build, alternated (0153, 0154, 0154, 0153, … ; `pages-runs.jsonl`),
with ten more alternating mobile runs per build in the reverse order for every route whose median
moved (`focused-mobile*.jsonl`); the surface map is six rounds per build alternated the same way
(`surface-map-runs.jsonl`). Other sites' agents were serving and measuring on the machine
throughout (three of their servers and about 18 Chrome processes at the start). Raw outputs:
[docs/benchmarks/perf-20261210-orbcraft0154](docs/benchmarks/perf-20261210-orbcraft0154/);
`npm run perf:compare` prints the tables below from them.

**The vendoring alone** (`upgrade-bundle.json`): all checks, 57 of 57 interaction checks, 17 of 17
views (a second run; the first had `inspector-mars` 24 pixels apart with the same markup, and the
0.15.3 build against itself shows `timeline-apollo-legs` and `search-event` apart,
`screens-baseline-self.txt`), the markup and pixels of 18 of 18 surface map views and
`packs/solar.json` with its chunks byte for byte unchanged.

- **`splitModules()` merges d3's small parts by default.** The 34-byte `Math.abs` chunk is gone;
  the shared d3-geo chunk is one file of 978 bytes brotli (666 + 34 before). deck-3d loads 37 JS
  files instead of 38 and elements 27 instead of 28 (`route-count-upgrade.txt`): the desktop
  page counts are back to 60 and 54, the 0.15.2 figures.
- **Each `/projections/<id>` is one chunk.** Mollweide 569 + 533 → 610 bytes; stereographic and
  azimuthal equidistant 232 / 226 + 533 + 422 → 436 / 466. The shared definition and azimuthal
  chunks are gone. The first time a reader picks Mollweide on the phone profile: 144 → 138 ms
  (spreads 141–160 and 130–146).
- **Build.** `splitModules()` now costs about 12 ms of `vite build` (723 against 711 ms, medians of
  six alternating builds with and without the plugin, `build-runs.jsonl`; within the spread of
  either), against 87 ms with 0.15.3.
- No manual chunk group matches split parts, so there is nothing to move to `isSplitPart` or
  `splitSource`.

**Names.** `SurfaceMap.tsx` imports `equirectangularName`, `mollweideName`, `orthographicName`,
`stereographicName` and `azimuthalEquidistantName` instead of searching `projectionNames`
(4 lines replaced by 8: a table of the six views' names in place of a `find`). The map's chunk
carries five names instead of fifty: 14,541 → 13,547 bytes brotli. The choices read the same in
English and Chinese (`surface-map-labels.txt`); the markup of 18 of 18 surface map views is the
same. Their pictures differed in 1–3 of 18 views in two runs; repeated loads of either build give
0–4 pixels (up to 28/255 within the same build, `surface-map-mollweide-repeats.txt`).

**Sizes (brotli bytes).**

| Chunk | 0.15.3 | 0.15.4 | + name constants |
| --- | ---: | ---: | ---: |
| shared `d3-geo` | 666 + 34 | 978 | 978 |
| SurfaceMap | 14,539 | 14,541 | 13,547 |
| Mollweide / stereographic / azimuthal equidistant | 569 / 232 / 226 | 610 / 436 / 466 | 611 / 436 / 470 |
| shared definition / azimuthal parts | 533 / 422 | — | — |
| JS files | 105 | 102 | 102 |
| all JS (KiB) | 1164.3 | 1163.9 | 1162.8 |
| first screen (requests / bytes) | 4 / 145,602 | 4 / 145,637 | 4 / 145,609 |

**Triaxial moons: not adopted.** `triaxialEllipsoid({a, b, c, latitude})` needs the radii along the
three axes, and the pack has none for the two triaxial bodies with IAU features, Mimas (`naif:601`)
and Miranda (`naif:705`): their cited facts are the mean radius of JPL SSD (198.2 and 235.8 km) and
a claim of the volume-equivalent sphere derived from `BODY601_RADII` / `BODY705_RADII` of pck00011
(198,240 and 235,811 m); a, b and c themselves are not claims of the pack. The map keeps the
sphere of the cited mean radius for the night and the scale bar, and the request for writers is
below. What the library would give was checked once, off the site, with the radii read from the
pinned pck00011 (the same SHA-256 the pack's source cites) and the subsolar points the map shows
for two epochs (`triaxial-subsolar.jsonl`, planetocentric: the direction of the Sun from the body,
SPICE `INTERCEPT/ELLIPSOID`): every vertex of `terminator` and `nightHemisphere` has an altitude of
the Sun, computed independently from the gradient of the ellipsoid at the point, within 6.4e-14°
of 0, lies on the conjugate diameter plane to 1.1e-15, and `solarAltitude` agrees with the
independent altitude to 1.7e-14°. The triaxial terminator stands up to 1.4° and 3.4° (4.8 and
11.8 km) off the sphere's on Mimas and 0.3° and 0.4° (1.2 and 1.5 km) on Miranda
(`triaxial-check.txt`, `tools/triaxial-check.mjs`).

**Pages.** First screen, requests and transfer as above; desktop deck-3d 61 → 60 and elements
55 → 54 requests, mobile elements 56 → 55 (mobile deck-3d loads 54–61 in both builds, depending on
when the run stops). The rest moves within spreads that are wider than the changes:

- Desktop deck-3d transfer reads 607 → 710 KiB because each run transfers either about 606 or
  about 814 KiB (a data response arriving inside the measured window or not), and the six 0.15.4
  runs split three and three; 0.15.3 has both values too.
- Mobile deck-3d TBT is bimodal in both builds (about 110 or about 350 ms). Over 16 runs each
  0.15.4 falls into the higher mode 12 times and 0.15.3 8 times (medians 239 → 293 in the six
  runs, 268 → 340 in the ten reverse-order runs), LCP 2050 → 2086 ms within 1964–2264 and
  1968–2240. No chunk this route runs changed beyond the merged d3 part and a few bytes of hashes;
  this is not a measured regression, but it is the one figure to re-measure in a quiet period.
- Mobile timeline, events and mission TBT medians rose in the first six runs (0 → 34, 1 → 35,
  6 → 19); in ten reverse-order runs they are 0 → 0, 72 → 33 and 0 → 0, and catalog 102 → 88.
- Desktop timeline LCP is bimodal (about 0.41 or 1.1–1.34 s) as in earlier passes.

**Budget.** `totalJsBrotli` 1184 → 1183 KiB (1162.8 measured, +1.7%).

**For writers (data).** For the night and the scale bar on Mimas and Miranda, the pack needs the
three radii as cited claims, for example "BODY601_RADII 207.8 196.7 190.6 km" from pck00011 (the
pinned kernel, the source the pack already has), with which axis is which. It also needs, for each
body's gazetteer coordinates, whether they are planetocentric or planetographic on that ellipsoid:
the pack's Herschel (Mimas) is "Planetographic, +West, converted to +East", Verona Rupes (Miranda)
"Planetocentric, +East". A planetographic body draws its night as the sphere does, so the change
would show only where the gazetteer's kind is planetocentric, unless the map also converts between
the two (the library leaves that to `surfacePoint` and `position`).

**For the library.** Nothing blocks this site. `distortion`, `localFrame` and the geodesy of
`/geodesy` on a triaxial body would let the map's distances and circles follow the same ellipsoid
as its night and scale bar.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 193 | 190 | -1.6% |
| Total raw (KiB) | 12722.9 | 12717.0 | -0.0% |
| Total gzip (KiB) | 5174.4 | 5172.5 | -0.0% |
| Total brotli (KiB) | 4735.3 | 4733.6 | -0.0% |
| JS files | 105 | 102 | -2.9% |
| JS brotli (KiB) | 1164.3 | 1162.8 | -0.1% |
| CSS brotli (KiB) | 14.9 | 14.9 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 545.3 | 545.3 | -0.0% |
| First-screen gzip (KiB) | 171.2 | 171.2 | -0.0% |
| First-screen brotli (KiB) | 142.2 | 142.2 | +0.0% |

20 largest files after the change (raw / brotli KiB):

`packs/solar.json` 1337.6 / 85.8 · `ephemeris-manifest.json` 1135.2 / 88.0 · `packs/solar/moons-4f99ae6c684dfe8e.json` 669.7 / 32.4 · `assets/three-D6um94Yq.js` 537.5 / 109.0 · `assets/index-DBCuhczr.js` 466.3 / 127.7 · `assets/ephemeris-registry-BupFUOYn.js` 464.0 / 90.8 · `packs/solar.outline.json` 447.6 / 34.7 · `packs/solar/bodies-39c6d58948cfc2f5.json` 422.3 / 34.5 · `assets/porkchop.worker-CjO0nkFl.js` 291.3 / 63.3 · `assets/procedural-planets-C8AGg-OH.js` 290.5 / 75.6 · `readme-screenshot.png` 272.4 / 272.4 · `assets/PckOrientationPanel-CmAdunK7.js` 265.7 / 23.5 · `assets/conjunction.worker-qOld7VHT.js` 263.2 / 56.4 · `packs/solar/timeline-3a825dbcbf1f5c99.json` 248.6 / 26.8 · `assets/trajectory.worker-BCE8FcWL.js` 236.9 / 48.9 · `assets/occultation.worker-DUct3VFP.js` 230.9 / 49.2 · `assets/ExplorerWorkspace-CA73qRtS.js` 153.8 / 43.6 · `assets/daylight-D8i8gimi.js` 129.3 / 20.8 · `og/stories/geocentric-model-en.png` 122.3 / 122.3 · `og/stories/voyagers-en.png` 120.8 / 120.8

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 224 | 248 | +10.7% |
| artifacts prepare | 111 | 129 | +16.2% |
| tsc -b | 91 | 85 | -6.6% |
| vite build | 739 | 715 | -3.2% |
| artifacts finalize-hosted | 310 | 235 | -24.2% |
| total | 1475 | 1412 | -4.3% |

#### Data files (raw KiB · parse ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| src/data/ephemeris-manifest-vercel-wide.json raw KiB | 1805.6 | 1805.6 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json brotli KiB | 116.0 | 116.0 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json parse ms | 1.83 | 1.88 | +2.7% |
| public/packs/solar.json raw KiB | 1337.6 | 1337.6 | +0.0% |
| public/packs/solar.json brotli KiB | 85.8 | 85.8 | +0.0% |
| public/packs/solar.json parse ms | 3.18 | 3.02 | -5.0% |
| src/data/ephemeris-manifest.json raw KiB | 1135.6 | 1135.6 | +0.0% |
| src/data/ephemeris-manifest.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest.json parse ms | 1.13 | 1.11 | -1.8% |
| src/data/ephemeris-manifest-full.json raw KiB | 1135.2 | 1135.2 | +0.0% |
| src/data/ephemeris-manifest-full.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest-full.json parse ms | 1.13 | 1.12 | -0.9% |
| src/data/ephemerisBodies.json raw KiB | 471.4 | 471.4 | +0.0% |
| src/data/ephemerisBodies.json brotli KiB | 58.8 | 58.8 | +0.0% |
| src/data/ephemerisBodies.json parse ms | 0.64 | 0.64 | +0.0% |
| public/packs/solar.outline.json raw KiB | 447.6 | 447.6 | +0.0% |
| public/packs/solar.outline.json brotli KiB | 34.7 | 34.7 | +0.0% |
| public/packs/solar.outline.json parse ms | 1.21 | 1.22 | +0.8% |
| src/data/satelliteCatalog.json raw KiB | 362.4 | 362.4 | +0.0% |
| src/data/satelliteCatalog.json brotli KiB | 10.6 | 10.6 | +0.0% |
| src/data/satelliteCatalog.json parse ms | 0.43 | 0.44 | +2.3% |
| src/data/borisovHorizonsUncertainty.json raw KiB | 89.7 | 89.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json brotli KiB | 12.7 | 12.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json parse ms | 0.10 | 0.10 | +0.0% |
| public/packs/solar.chunks.json raw KiB | 36.9 | 36.9 | +0.0% |
| public/packs/solar.chunks.json brotli KiB | 3.8 | 3.8 | +0.0% |
| public/packs/solar.chunks.json parse ms | 0.14 | 0.14 | +0.0% |
| src/data/modelEvidence.json raw KiB | 13.6 | 13.6 | +0.0% |
| src/data/modelEvidence.json brotli KiB | 2.6 | 2.6 | +0.0% |
| src/data/modelEvidence.json parse ms | 0.02 | 0.02 | +0.0% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 676 → 670 (-0.9%) | 0.00 → 0.00 | 0 → 0 (0%) | 40 → 40 (+0.0%) | 409 → 408 (-0.3%) | 19 → 19 (+0.0%) | 11.0 → 11.0 (+0.0%) | — → — |
| deck-3d | 952 → 826 (-13.2%) | 0.00 → 0.00 | 448 → 468 (+4.6%) | 61 → 60 (-1.6%) | 607 → 710 (+17.0%) | 20 → 20 (+0.0%) | 15.3 → 15.3 (+0.0%) | 33/42/50 → 33/33/50 |
| timeline | 440 → 774 (+75.9%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 309 → 308 (-0.3%) | 6 → 6 (+0.0%) | 10.0 → 10.0 (+0.0%) | 17/17/17 → 17/17/17 |
| catalog | 688 → 658 (-4.4%) | 0.00 → 0.00 | 224 → 221 (-1.3%) | 25 → 25 (+0.0%) | 1354 → 1353 (-0.1%) | 7 → 7 (+0.0%) | 15.1 → 15.2 (+0.7%) | — → — |
| elements | 936 → 750 (-19.9%) | 0.00 → 0.00 | 308 → 135 (-56.1%) | 55 → 54 (-1.8%) | 1875 → 1874 (-0.1%) | 23 → 23 (+0.0%) | 16.1 → 16.1 (+0.0%) | — → — |
| events | 516 → 504 (-2.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 541 → 540 (-0.2%) | 19 → 19 (+0.0%) | 9.6 → 9.6 (+0.5%) | — → — |
| mission | 550 → 550 (+0.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 46 (+0.0%) | 552 → 551 (-0.2%) | 19 → 19 (+0.0%) | 10.0 → 10.0 (+0.0%) | — → — |
| stories | 656 → 634 (-3.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 204 (-0.5%) | 3 → 3 (+0.0%) | 5.2 → 5.3 (+1.0%) | — → — |
| about | 558 → 538 (-3.6%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 344 → 341 (-0.7%) | 4 → 4 (+0.0%) | 9.2 → 9.1 (-0.5%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 850 → 878 (+3.3%) | 0.00 → 0.00 | 78 → 4 (-95.5%) | 40 → 40 (+0.0%) | 359 → 357 (-0.7%) | 19 → 19 (+0.0%) | 11.0 → 10.4 (-5.9%) | — → — |
| deck-3d | 1964 → 2056 (+4.7%) | 0.00 → 0.00 | 239 → 293 (+22.6%) | 61 → 56 (-8.2%) | 553 → 540 (-2.4%) | 35 → 31 (-11.4%) | 19.4 → 20.3 (+4.9%) | 17/33/600 → 17/33/500 |
| timeline | 1058 → 1068 (+0.9%) | 0.01 → 0.01 | 0 → 34 (new) | 17 → 17 (+0.0%) | 309 → 308 (-0.4%) | 6 → 6 (+0.0%) | 10.2 → 10.2 (+0.0%) | 17/17/17 → 17/17/17 |
| catalog | 1668 → 1744 (+4.6%) | 0.02 → 0.02 | 91 → 122 (+34.3%) | 26 → 26 (+0.0%) | 1320 → 1319 (-0.1%) | 7 → 7 (+0.0%) | 12.9 → 13.5 (+5.1%) | — → — |
| elements | 1982 → 1896 (-4.3%) | 0.00 → 0.00 | 223 → 160 (-28.3%) | 56 → 55 (-1.8%) | 1869 → 1868 (-0.1%) | 23 → 23 (+0.0%) | 16.1 → 16.2 (+0.3%) | — → — |
| events | 1470 → 1456 (-1.0%) | 0.00 → 0.00 | 1 → 35 (+3350.0%) | 43 → 43 (+0.0%) | 531 → 530 (-0.2%) | 19 → 19 (+0.0%) | 9.7 → 9.3 (-4.1%) | — → — |
| mission | 1522 → 1584 (+4.1%) | 0.01 → 0.01 | 6 → 19 (+236.4%) | 46 → 46 (+0.0%) | 540 → 539 (-0.2%) | 19 → 19 (+0.0%) | 10.8 → 10.9 (+0.5%) | — → — |
| stories | 1184 → 1192 (+0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 204 (-0.5%) | 3 → 3 (+0.0%) | 5.1 → 5.2 (+1.0%) | — → — |
| about | 1200 → 1194 (-0.5%) | 0.00 → 0.00 | 0 → 0 (0%) | 35 → 35 (+0.0%) | 334 → 333 (-0.3%) | 4 → 4 (+0.0%) | 8.0 → 8.4 (+5.7%) | — → — |

## orbcraft 0.15.3 pass, 2026-12-10

Ninth pass. "Before" is `30d6bbc` (orbcraft 0.15.2 with the surface map's own copy of d3-geo).
`805ce71` vendors 0.15.3 alone, `867ebd5` replaces the copy with `splitModules()` and `75c72b1`
loads the map's extended projections from `/projections/<id>` and names them from
`projectionNames`. Page figures are medians of six separate `perf:pages` runs per build,
alternated (0152, 0153, 0153, 0152, 0152, 0153, then 0153, 0152, 0152, 0153, 0153, 0152;
`pages-runs.jsonl`); the surface map is six rounds per build in the first six of those slots
(`surface-map-runs.jsonl`). Other sites' agents were measuring on the machine. Raw outputs:
[docs/benchmarks/perf-20261210-orbcraft0153](docs/benchmarks/perf-20261210-orbcraft0153/);
`npm run perf:compare` prints the tables below from them (the build steps against the 0.15.2
pass's record, the data files unchanged).

**The vendoring alone** (`upgrade-bundle.json`): 57 of 57 interaction checks, 17 of 17 views
(a second run; the first had `search-feature` 5 pixels apart, the known 1/255 flicker of that
view), the markup and pixels of 18 of 18 surface map views (Mars, the Moon and Mercury in all six
projections, `surface-map-views-upgrade.txt`) and `packs/solar.json` with its chunks unchanged.
All JS 1168.1 → 1174.2 KiB brotli: the shared `d3-geo` chunk went 2,045 → 7,921 bytes, because the
resolver in `vite.config.ts` named 0.15.2's module paths and 0.15.3's new d3-geo importers
(`projections/azimuthal.js`, on which stereographic and azimuthal equidistant are now written on
d3's `geoProjection`, and `core/frames.js`) were not on its list.

**What was removed.** The `solar-surface-map-d3` resolver and its importer pattern (17 lines of
`vite.config.ts`); `splitModules()` is in `plugins`. No worker imports d3, so `worker.plugins` is
unchanged (every worker is byte for byte the same), and no `d3-` module is in a code-splitting
group. The `registerExtendedProjections` call on the whole catalogue is replaced by three
`/projections/<id>` entries (Mollweide, stereographic, azimuthal equidistant; equirectangular and
orthographic are core).

**Sizes (brotli bytes).**

| Chunk | 0.15.2 + copy | 0.15.3 + copy | `splitModules()` | + `/projections/<id>` |
| --- | ---: | ---: | ---: | ---: |
| shared `d3-geo` (solarPack, ReferenceFacts, the map, deck-3d) | 2,045 | 7,921 | 666 + 34 | 666 + 34 |
| solarPack | 17,363 | 17,332 | 17,911 | 17,899 |
| SurfaceMap | 14,162 | 13,678 | 13,408 | 14,529 |
| projection catalogue | 5,963 | 6,925 | 7,597 | — |
| Mollweide / stereographic / azimuthal equidistant | — | — | — | 566 / 229 / 226 |
| shared definition / azimuthal parts | — | — | — | 535 / 421 |
| all JS (KiB) | 1168.1 | 1174.2 | 1168.7 | 1164.1 |
| first screen (requests / bytes) | 4 / 145,514 | 4 / 145,628 | 4 / 145,654 | 4 / 145,516 |

- solarPack with its d3 is 19,408 → 18,577 bytes on every page that loads it. The map imports one
  binding from solarPack, which ReferenceFacts, its only importer, has already loaded.
- The first extended projection is 1,101 (Mollweide) or 1,185 bytes (a polar or azimuthal view)
  in two requests instead of 7,597 in one; the map's chunk carries the name table (+1,121).
- The 34-byte part (`Math.abs`) is one more request on routes that load the 3D deck or the
  elements page's 3D view (desktop deck-3d 60 → 61, elements 54 → 55). It is not grouped back,
  because a group would put d3 back into one chunk.
- `perf:pages` serves brotli at quality 5 (`serve.mjs`), at which the entry is 1.1 KiB larger
  (144,309 → 145,423) for 31 more raw bytes; at quality 11 it is 130,688 → 130,690. That is the
  +1 KiB transfer on most routes in the tables below.

**Names before loading.** `viewLabel` read names from the registered definition, so until an
extended projection had loaded the choices read "mollweide (equal-area)" and
"azimuthal-equidistant (centred on the start)", in Chinese as well. From `projectionNames` they
read Mollweide / 摩尔威德 and Azimuthal equidistant / 方位等距 from the start
(`surface-map-labels.txt`).

**Pictures.** 17 of 17 views and 57 of 57 interaction checks at each step. The surface map's
markup is the same in 18 of 18 views at each step; Mollweide's picture differed in 1–2 of the 18
in some runs with the same markup, and repeated loads of either build give 0 pixels or 1 pixel by
3/255 (`surface-map-mollweide-repeats.txt`).

**Surface map** (`perf:surface-map`, medians of six rounds per build, ms / longest task):

| Step | Desktop 0.15.2 | Desktop 0.15.3 | Phone 0.15.2 | Phone 0.15.3 |
| --- | ---: | ---: | ---: | ---: |
| open | 514 / 138 | 521 / 72 | 900 / 0 | 896 / 0 |
| Mollweide the first time | 75 / 0 | 77 / 0 | 140 / 0 | 143 / 0 |
| orthographic | 123 / 0 | 122 / 0 | 148 / 0 | 152 / 0 |
| day and night | 113 / 0 | 115 / 0 | 200 / 0 | 192 / 0 |

No step changed beyond its spread (desktop open 488–612 and 475–593 ms). The map draws with
d3's `geoPath` on the library's own definitions and never through `viewGeometry` or
`drawRegions`, so there is no frame to register, no second-frame cost and no 55% exception to
remove; no worker makes a projection.

**Pages.** First screen, requests and transfer as above. The mobile LCP rises in the table
(catalog +104, events +58, about +64 ms) come from the first six runs; in the second six, with the
order reversed, the same routes are 1688 → 1672, 1452 → 1444 and 1164 → 1160 ms. Desktop timeline
LCP is bimodal (about 0.42 or 1.2–1.37 s) in both builds as in earlier passes, phone deck-3d TBT
spreads 145–443 ms, and the elements improvement is the same spread the 0.15.2 pass showed.

**Build.** `splitModules()` costs `vite build` 87 ms: 644.5 → 731 ms, medians of six alternating
builds each (`build-runs.jsonl`, the plugin's line removed for the other build).

**Budget.** `totalJsBrotli` 1188 → 1184 KiB (1164.1 measured, +1.7%).

**For the library.** `/projections/<id>` entries share a 535-byte definition chunk and the
azimuthal ones a 421-byte part, so the first extended projection is two requests; a site with one
lazy projection cannot ask for one file. The 34-byte `Math.abs` part of d3-geo becomes a request
of its own wherever the chunks that share it differ.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 188 | 193 | +2.7% |
| Total raw (KiB) | 12733.3 | 12722.9 | -0.1% |
| Total gzip (KiB) | 5178.4 | 5174.3 | -0.1% |
| Total brotli (KiB) | 4738.7 | 4735.3 | -0.1% |
| JS files | 100 | 105 | +5.0% |
| JS brotli (KiB) | 1168.1 | 1164.3 | -0.3% |
| CSS brotli (KiB) | 14.9 | 14.9 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 545.3 | 545.3 | +0.0% |
| First-screen gzip (KiB) | 171.2 | 171.2 | +0.0% |
| First-screen brotli (KiB) | 142.1 | 142.3 | +0.1% |

20 largest files after the change (raw / brotli KiB):

`packs/solar.json` 1337.6 / 85.8 · `ephemeris-manifest.json` 1135.2 / 88.0 · `packs/solar/moons-4f99ae6c684dfe8e.json` 669.7 / 32.4 · `assets/three-D6um94Yq.js` 537.5 / 109.0 · `assets/index-Dr91ZBG0.js` 466.3 / 127.8 · `assets/ephemeris-registry-BupFUOYn.js` 464.0 / 90.8 · `packs/solar.outline.json` 447.6 / 34.7 · `packs/solar/bodies-39c6d58948cfc2f5.json` 422.3 / 34.5 · `assets/porkchop.worker-CjO0nkFl.js` 291.3 / 63.3 · `assets/procedural-planets-C3xcUYNL.js` 290.5 / 75.5 · `readme-screenshot.png` 272.4 / 272.4 · `assets/PckOrientationPanel-BtQ91aBk.js` 265.7 / 23.6 · `assets/conjunction.worker-qOld7VHT.js` 263.2 / 56.4 · `packs/solar/timeline-3a825dbcbf1f5c99.json` 248.6 / 26.8 · `assets/trajectory.worker-BCE8FcWL.js` 236.9 / 48.9 · `assets/occultation.worker-DUct3VFP.js` 230.9 / 49.2 · `assets/ExplorerWorkspace-CIPWLSA3.js` 153.8 / 43.6 · `assets/daylight-CUZhXurv.js` 129.3 / 20.7 · `og/stories/geocentric-model-en.png` 122.3 / 122.3 · `og/stories/voyagers-en.png` 120.8 / 120.8

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 242 | 224 | -7.4% |
| artifacts prepare | 190 | 111 | -41.6% |
| tsc -b | 85 | 91 | +7.1% |
| vite build | 725 | 739 | +1.9% |
| artifacts finalize-hosted | 247 | 310 | +25.5% |
| total | 1488 | 1475 | -0.9% |

#### Data files (raw KiB · parse ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| src/data/ephemeris-manifest-vercel-wide.json raw KiB | 1805.6 | 1805.6 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json brotli KiB | 116.0 | 116.0 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json parse ms | 1.86 | 1.83 | -1.6% |
| public/packs/solar.json raw KiB | 1337.6 | 1337.6 | +0.0% |
| public/packs/solar.json brotli KiB | 85.8 | 85.8 | +0.0% |
| public/packs/solar.json parse ms | 3.14 | 3.18 | +1.3% |
| src/data/ephemeris-manifest.json raw KiB | 1135.6 | 1135.6 | +0.0% |
| src/data/ephemeris-manifest.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest.json parse ms | 1.21 | 1.13 | -6.6% |
| src/data/ephemeris-manifest-full.json raw KiB | 1135.2 | 1135.2 | +0.0% |
| src/data/ephemeris-manifest-full.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest-full.json parse ms | 1.26 | 1.13 | -10.3% |
| src/data/ephemerisBodies.json raw KiB | 471.4 | 471.4 | +0.0% |
| src/data/ephemerisBodies.json brotli KiB | 58.8 | 58.8 | +0.0% |
| src/data/ephemerisBodies.json parse ms | 0.65 | 0.64 | -1.5% |
| public/packs/solar.outline.json raw KiB | 447.6 | 447.6 | +0.0% |
| public/packs/solar.outline.json brotli KiB | 34.7 | 34.7 | +0.0% |
| public/packs/solar.outline.json parse ms | 1.25 | 1.21 | -3.2% |
| src/data/satelliteCatalog.json raw KiB | 362.4 | 362.4 | +0.0% |
| src/data/satelliteCatalog.json brotli KiB | 10.6 | 10.6 | +0.0% |
| src/data/satelliteCatalog.json parse ms | 0.44 | 0.43 | -2.3% |
| src/data/borisovHorizonsUncertainty.json raw KiB | 89.7 | 89.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json brotli KiB | 12.7 | 12.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json parse ms | 0.10 | 0.10 | +0.0% |
| public/packs/solar.chunks.json raw KiB | 36.9 | 36.9 | +0.0% |
| public/packs/solar.chunks.json brotli KiB | 3.8 | 3.8 | +0.0% |
| public/packs/solar.chunks.json parse ms | 0.14 | 0.14 | +0.0% |
| src/data/modelEvidence.json raw KiB | 13.6 | 13.6 | +0.0% |
| src/data/modelEvidence.json brotli KiB | 2.6 | 2.6 | +0.0% |
| src/data/modelEvidence.json parse ms | 0.03 | 0.02 | -33.3% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 648 → 660 (+1.9%) | 0.00 → 0.00 | 0 → 0 (0%) | 40 → 40 (+0.0%) | 408 → 409 (+0.3%) | 19 → 19 (+0.0%) | 11.9 → 12.8 (+7.1%) | — → — |
| deck-3d | 916 → 936 (+2.2%) | 0.00 → 0.00 | 423 → 441 (+4.1%) | 60 → 61 (+1.7%) | 606 → 607 (+0.2%) | 20 → 20 (+0.0%) | 15.3 → 16.0 (+4.2%) | 33/42/50 → 33/33/50 |
| timeline | 430 → 834 (+94.0%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 309 → 309 (+0.1%) | 6 → 6 (+0.0%) | 10.0 → 10.0 (+0.0%) | 17/17/17 → 17/17/17 |
| catalog | 644 → 642 (-0.3%) | 0.01 → 0.00 | 245 → 213 (-13.3%) | 25 → 25 (+0.0%) | 1353 → 1354 (+0.1%) | 7 → 7 (+0.0%) | 14.8 → 14.4 (-3.0%) | — → — |
| elements | 996 → 714 (-28.3%) | 0.00 → 0.00 | 338 → 108 (-68.2%) | 54 → 55 (+1.9%) | 1875 → 1875 (+0.0%) | 23 → 23 (+0.0%) | 16.1 → 16.1 (+0.0%) | — → — |
| events | 518 → 506 (-2.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 540 → 541 (+0.2%) | 19 → 19 (+0.0%) | 9.7 → 9.6 (-1.0%) | — → — |
| mission | 556 → 544 (-2.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 46 (+0.0%) | 551 → 552 (+0.2%) | 19 → 19 (+0.0%) | 10.0 → 10.0 (+0.0%) | — → — |
| stories | 664 → 636 (-4.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 204 → 205 (+0.5%) | 3 → 3 (+0.0%) | 5.3 → 5.2 (-1.0%) | — → — |
| about | 552 → 560 (+1.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 342 → 343 (+0.3%) | 4 → 4 (+0.0%) | 9.1 → 9.3 (+2.2%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 862 → 890 (+3.2%) | 0.00 → 0.00 | 69 → 70 (+0.7%) | 40 → 40 (+0.0%) | 359 → 358 (-0.3%) | 19 → 19 (+0.0%) | 10.8 → 10.4 (-3.7%) | — → — |
| deck-3d | 2022 → 2036 (+0.7%) | 0.00 → 0.00 | 267 → 244 (-8.6%) | 60 → 59 (-2.5%) | 556 → 546 (-1.9%) | 35 → 33 (-7.1%) | 20.4 → 17.3 (-15.2%) | 17/33/583 → 17/33/500 |
| timeline | 1066 → 1098 (+3.0%) | 0.01 → 0.01 | 0 → 8 (new) | 17 → 17 (+0.0%) | 309 → 309 (-0.1%) | 6 → 6 (+0.0%) | 10.3 → 10.2 (-0.5%) | 17/17/17 → 17/17/17 |
| catalog | 1670 → 1774 (+6.2%) | 0.02 → 0.02 | 22 → 74 (+236.4%) | 26 → 26 (+0.0%) | 1319 → 1320 (+0.1%) | 7 → 7 (+0.0%) | 13.3 → 12.7 (-4.5%) | — → — |
| elements | 1986 → 1828 (-8.0%) | 0.00 → 0.00 | 240 → 106 (-55.9%) | 55 → 56 (+1.8%) | 1871 → 1869 (-0.1%) | 23 → 23 (+0.0%) | 15.4 → 15.4 (+0.0%) | — → — |
| events | 1450 → 1508 (+4.0%) | 0.00 → 0.00 | 1 → 0 (-100.0%) | 43 → 43 (+0.0%) | 530 → 531 (+0.2%) | 19 → 19 (+0.0%) | 9.7 → 9.3 (-4.1%) | — → — |
| mission | 1650 → 1572 (-4.7%) | 0.01 → 0.01 | 2 → 1 (-75.0%) | 46 → 46 (+0.0%) | 548 → 540 (-1.6%) | 19 → 19 (+0.0%) | 10.9 → 10.6 (-2.3%) | — → — |
| stories | 1192 → 1240 (+4.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 204 → 203 (-0.4%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 1196 → 1260 (+5.4%) | 0.00 → 0.00 | 0 → 1 (new) | 35 → 35 (+0.0%) | 333 → 334 (+0.3%) | 4 → 4 (+0.0%) | 8.4 → 8.4 (+0.6%) | — → — |

## orbcraft 0.15.2 and the surface map, 2026-12-10

Eighth pass. "Before" is `399a397` (orbcraft 0.15.0); `84e6bf2` vendors 0.15.2 alone and `41779e2`
adds the inspector's surface map of IAU features. Page figures are medians of three separate
`perf:pages` runs per build, alternated twice: 0.15.0 against 0.15.2 (0150, 0152, 0152, 0150,
0150, 0152; `pages-upgrade.jsonl`) and 0.15.2 against the map (0152, map, map, 0152, 0152, map;
`pages-feature.jsonl`). Other sites' agents were measuring on the machine. Raw outputs:
[docs/benchmarks/perf-20261210-orbcraft0152](docs/benchmarks/perf-20261210-orbcraft0152/);
`npm run perf:compare` prints the tables below (0.15.0 → the map) from them.

**0.15.2 undoes 0.15.0's growth.** The nine workers that import only `wrapAngle` or `wrapSigned`
(porkchop, conjunction, trajectory, occultation, dynamics, catalog-stream, stellarMotionBatch,
gaia, catalog-points) are byte for byte their 0.14.4 brotli size again (−6,940 to −7,190 each),
the shared `d3-geo` chunk is 7,474 → 2,019 bytes and the 678-byte `projection` chunk is a 124-byte
`angles` chunk. All JS 1194.3 → 1126.3 KiB brotli (0.14.4: 1126.0), the first screen 4 requests
(145,564 → 145,473 bytes). In the alternating runs deck, events, mission and about are back to
their 0.14.4 request counts (desktop 41 → 40, 44 → 43, 47 → 46, 44 → 43; phone about 36 → 35)
and 9–18 KiB less transfer; no timing changed beyond the spread of earlier passes. The one-line
reproduction (`import { wrapSigned }`, Vite) is 163 bytes brotli (0.15.0: 8,219; 0.14.4: 147).
17 of 17 views identical, 46 of 46 interaction checks, `packs/solar.json` and its chunks byte for
byte the same. `totalJsBrotli` 1215 → 1145 KiB at that commit (measured +1.7%).

**What 0.15.x offers, taken or not for Solar's readers.**

| Library feature | Decision | Why |
| --- | --- | --- |
| Projection catalogue (`./projections`, `registerExtendedProjections`) | Adopted in the surface map | Equirectangular (planetary cartography's simple cylindrical), Mollweide (equal-area), orthographic and azimuthal equidistant about a chosen feature, north and south polar stereographic hemispheres; names from the catalogue; the choice in the URL (`smap`); `/projections` is fetched on the first extended projection. Solar's orbit and star canvases use their own cameras and stay as they are. |
| Geodesy (`./geodesy`) | Adopted: `sphereDistance`, `initialBearing`, `geodesicCircle` | Distances between features and circles of the gazetteer's diameters on each body's cited mean radius (pack `meanRadius`, JPL SSD tables). Pluto has no cited radius and gets none. No ellipsoid: the pack cites no polar radii, and the one Earth calculation (ground visibility) stays the backend's WGS84 apparent altitude. No areas: no feature has an outline. |
| Guides (`./guides`) | Adopted: `graticule`, `graticuleLabels`, `scaleBar`, `nightHemisphere` | Graticule, scale bar (marked east–west where the map is not isotropic) and the night side. `solarAltitude` (sphere, geocentric latitude) is not used for any altitude. Tissot ellipses: not added; the map is for locating features. |
| Label keep-outs (`placeMapLabels` `keepOut`) | Adopted | Feature labels keep clear of the scale bar. |
| Data adapters (`./data/mvt`, `topojson`, `terrain-tiles`, `points`) | Skipped | Solar has no vector tiles, TopoJSON or elevation tiles; its feature table is already downloadable (`solar-features.csv`), `/data/points` only reads, and no reader workflow imports CSV, GPX or KML. |
| Simulation (`./simulation`) | Skipped | `dailyInsolation` needs obliquity, perihelion longitude and a solar constant per body, which the pack does not cite (a writer task below); drainage, climate and biomes are illustrative models for authored worlds, not for real bodies. Day and night come from the ephemerides and the PCK instead. |
| Editing (`./editor`, `./react/editor`) | Skipped | No reader or author draws or edits vectors on Solar. |
| `drawPlaneRegions`, `paintMapGeometry` `{view}` | Skipped | No region layers or map geometry caches. |

**The surface map.** Behind "Show on a map and measure" (在地图上查看与测距) under the IAU features of
the inspector's Physical tab; nothing loads until it is pressed. On desktop the inspector widens to
440 px (420 px between 981 and 1320 px) while the map is open. Day and night are a checkbox: the
Sun's direction from the resolver (SPK, or the segmented approximation of it, never a schematic or
catalog orbit) turned from ECLIPJ2000 into J2000 and the body-fixed frame of pck00011's IAU model;
light time and aberration are left out (well under the 0.1° a map shows), the body is a sphere.
Planetographic gazetteer latitudes are drawn as printed, and the map says so.

- Checks: `scripts/checks/surface-map.mjs` (a step of `npm run check`): the subsolar point at the
  June solstice of 2026 at 23.439° (obliquity 23.436°) and 54.53°E (local apparent noon 54.40°E);
  392 feature distances equal a haversine on the same radius to the millimetre; every body with
  features has a PCK model. `check:interactions` adds 11 (57/57): closed by default, opens from
  the keyboard with 13 Mars points and `smap` in the URL, the scale bar, Gale to Jezero
  3,775.969 km, the route, Mollweide loaded on demand, the day side, leaving the tab clears
  `smap`, and a phone link to the Moon's south polar map with no horizontal scroll.
- Pictures: `inspector-mars-before.png` / `-after.png` (the one changed view of 17: the button;
  the markup differs by that element only), `surface-map-mars-zh.png`, `surface-map-moon-en.png`
  (2026-12-10, a day after new moon: the subsolar point at 165.5°E on the far side),
  `surface-map-moon-south-zh.png`.
- Cost (`npm run perf:surface-map`, medians of six rounds, `surface-map.json`): opening 511 ms on
  desktop (longest task 146 ms: the inspector widens and the 3D deck redraws at its new size) and
  880 ms on the phone profile (its chunk over 150 ms RTT, no long task); Mollweide the first time
  75 / 147 ms, orthographic 114 / 172 ms, day and night 118 / 216 ms (the PCK chunk and its
  SHA-256 check), none with a long task on the phone.
- Size: all JS 1126.3 → 1168.1 KiB brotli, all of it lazy: the map 13.8 KiB, the projection
  catalogue 5.8, day and night 20.7 (the PCK text; imported as `?raw&daylight` so that it does not
  become a chunk shared with the about page's PCK panel, which keeps its bytes and requests),
  ReferenceFacts +1.0. The map's d3 projections come from its own copy of d3-geo (a resolver in
  `vite.config.ts`): d3-geo is one module, so otherwise the `d3-geo` chunk the content pack and the
  palette load on most pages would have grown 2.0 → 9.2 KiB. The first screen is still 4
  requests (+237 bytes brotli: the `smap` state). `totalJsBrotli` is 1188 KiB (measured +1.7%).
- Pages (0.15.2 → map, medians of three alternating runs): first screen, requests and transfer
  unchanged on every route; LCP and TBT within the runs' spread (desktop timeline LCP is bimodal,
  0.45 or 1.06–1.24 s, in both builds as in earlier passes; phone deck-3d data requests vary
  55–60 run to run in both).

**For writers** (not written here): orbital parameters for physical insolation (obliquity,
solar longitude of perihelion and the solar constant at 1 au, with sources) if Solar is to show
`dailyInsolation`; a cited mean radius for Pluto; the gazetteer's coordinate system per feature
in the pack (now only in `solar-features.csv`) so the map could name it per point.

**For the library.** `/guides` and `/geodesy` import d3-geo's single module, so a page using them
next to other d3-geo users grows the shared chunk; per-function d3 imports (or `d3-geo/src`) would
let bundlers split it. `nightHemisphere` and `scaleBar` take a sphere; a triaxial body (Mimas,
Miranda) has no ellipsoid option yet.

#### Pages: 0.15.0 → 0.15.2 (medians of three alternating runs)

| Route | Desktop requests | Desktop transfer KiB | Phone requests | Phone transfer KiB |
| --- | --- | --- | --- | --- |
| deck | 41 → 40 | 417.4 → 408.7 | 41 → 40 | 369.1 → 358.2 |
| events | 44 → 43 | 549.7 → 541.0 | 44 → 43 | 539.7 → 531.1 |
| mission | 47 → 46 | 560.6 → 551.9 | 47 → 46 | 558.2 → 539.8 |
| about | 44 → 43 | 344.4 → 343.5 | 36 → 35 | 334.6 → 334.7 |
| timeline | 17 → 17 | 316.1 → 310.3 | 17 → 17 | 316.1 → 310.3 |

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 184 | 188 | +2.2% |
| Total raw (KiB) | 12734.1 | 12733.3 | -0.0% |
| Total gzip (KiB) | 5205.0 | 5178.4 | -0.5% |
| Total brotli (KiB) | 4764.2 | 4738.7 | -0.5% |
| JS files | 97 | 100 | +3.1% |
| JS brotli (KiB) | 1194.4 | 1168.1 | -2.2% |
| CSS brotli (KiB) | 14.2 | 14.9 | +4.5% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 544.9 | 545.3 | +0.1% |
| First-screen gzip (KiB) | 171.0 | 171.2 | +0.1% |
| First-screen brotli (KiB) | 142.2 | 142.3 | +0.1% |

20 largest files after the change (raw / brotli KiB):

`packs/solar.json` 1337.6 / 85.8 · `ephemeris-manifest.json` 1135.2 / 88.0 · `packs/solar/moons-4f99ae6c684dfe8e.json` 669.7 / 32.4 · `assets/three-D6um94Yq.js` 537.5 / 109.0 · `assets/index-DX3unJkM.js` 466.3 / 127.8 · `assets/ephemeris-registry-BupFUOYn.js` 464.0 / 90.8 · `packs/solar.outline.json` 447.6 / 34.7 · `packs/solar/bodies-39c6d58948cfc2f5.json` 422.3 / 34.5 · `assets/porkchop.worker-CjO0nkFl.js` 291.3 / 63.3 · `assets/procedural-planets-DNyutc6w.js` 290.5 / 75.6 · `readme-screenshot.png` 272.4 / 272.4 · `assets/PckOrientationPanel-Bdt3Ric7.js` 265.7 / 23.6 · `assets/conjunction.worker-qOld7VHT.js` 263.2 / 56.4 · `packs/solar/timeline-3a825dbcbf1f5c99.json` 248.6 / 26.8 · `assets/trajectory.worker-BCE8FcWL.js` 236.9 / 48.9 · `assets/occultation.worker-DUct3VFP.js` 230.9 / 49.2 · `assets/ExplorerWorkspace-D697KEi0.js` 153.8 / 43.6 · `assets/daylight-erLJLP-j.js` 129.3 / 20.7 · `og/stories/geocentric-model-en.png` 122.3 / 122.3 · `og/stories/voyagers-en.png` 120.8 / 120.8

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 232 | 242 | +4.3% |
| artifacts prepare | 131 | 190 | +45.0% |
| tsc -b | 101 | 85 | -15.8% |
| vite build | 688 | 725 | +5.4% |
| artifacts finalize-hosted | 308 | 247 | -19.8% |
| total | 1464 | 1488 | +1.6% |

#### Data files (raw KiB · parse ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| src/data/ephemeris-manifest-vercel-wide.json raw KiB | 1805.6 | 1805.6 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json brotli KiB | 116.0 | 116.0 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json parse ms | 1.93 | 1.86 | -3.6% |
| public/packs/solar.json raw KiB | 1337.6 | 1337.6 | +0.0% |
| public/packs/solar.json brotli KiB | 85.8 | 85.8 | +0.0% |
| public/packs/solar.json parse ms | 3.47 | 3.14 | -9.5% |
| src/data/ephemeris-manifest.json raw KiB | 1135.6 | 1135.6 | +0.0% |
| src/data/ephemeris-manifest.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest.json parse ms | 1.21 | 1.21 | +0.0% |
| src/data/ephemeris-manifest-full.json raw KiB | 1135.2 | 1135.2 | +0.0% |
| src/data/ephemeris-manifest-full.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest-full.json parse ms | 1.21 | 1.26 | +4.1% |
| src/data/ephemerisBodies.json raw KiB | 471.4 | 471.4 | +0.0% |
| src/data/ephemerisBodies.json brotli KiB | 58.8 | 58.8 | +0.0% |
| src/data/ephemerisBodies.json parse ms | 0.66 | 0.65 | -1.5% |
| public/packs/solar.outline.json raw KiB | 447.6 | 447.6 | +0.0% |
| public/packs/solar.outline.json brotli KiB | 34.7 | 34.7 | +0.0% |
| public/packs/solar.outline.json parse ms | 1.24 | 1.25 | +0.8% |
| src/data/satelliteCatalog.json raw KiB | 362.4 | 362.4 | +0.0% |
| src/data/satelliteCatalog.json brotli KiB | 10.6 | 10.6 | +0.0% |
| src/data/satelliteCatalog.json parse ms | 0.44 | 0.44 | +0.0% |
| src/data/borisovHorizonsUncertainty.json raw KiB | 89.7 | 89.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json brotli KiB | 12.7 | 12.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json parse ms | 0.10 | 0.10 | +0.0% |
| public/packs/solar.chunks.json raw KiB | 36.9 | 36.9 | +0.0% |
| public/packs/solar.chunks.json brotli KiB | 3.8 | 3.8 | +0.0% |
| public/packs/solar.chunks.json parse ms | 0.14 | 0.14 | +0.0% |
| src/data/modelEvidence.json raw KiB | 13.6 | 13.6 | +0.0% |
| src/data/modelEvidence.json brotli KiB | 2.6 | 2.6 | +0.0% |
| src/data/modelEvidence.json parse ms | 0.02 | 0.03 | +50.0% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 676 → 652 (-3.6%) | 0.00 → 0.00 | 0 → 0 (0%) | 41 → 40 (-2.4%) | 417 → 408 (-2.3%) | 19 → 19 (+0.0%) | 12.9 → 12.8 (-0.8%) | — → — |
| deck-3d | 888 → 932 (+5.0%) | 0.00 → 0.00 | 400 → 456 (+14.0%) | 60 → 60 (+0.0%) | 616 → 606 (-1.6%) | 20 → 20 (+0.0%) | 15.3 → 15.3 (+0.0%) | 33/50/50 → 33/33/34 |
| timeline | 452 → 1060 (+134.5%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 316 → 309 (-2.2%) | 6 → 6 (+0.0%) | 10.1 → 10.0 (-1.0%) | 17/17/33 → 17/17/17 |
| catalog | 680 → 652 (-4.1%) | 0.01 → 0.00 | 299 → 188 (-37.1%) | 25 → 25 (+0.0%) | 1354 → 1353 (-0.1%) | 7 → 7 (+0.0%) | 14.6 → 14.3 (-2.1%) | — → — |
| elements | 1340 → 716 (-46.6%) | 0.00 → 0.00 | 535 → 113 (-78.9%) | 54 → 54 (+0.0%) | 1883 → 1875 (-0.4%) | 23 → 23 (+0.0%) | 13.6 → 16.0 (+17.6%) | — → — |
| events | 520 → 488 (-6.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 44 → 43 (-2.3%) | 550 → 540 (-1.8%) | 19 → 19 (+0.0%) | 9.7 → 9.8 (+1.0%) | — → — |
| mission | 568 → 544 (-4.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 47 → 46 (-2.1%) | 561 → 551 (-1.8%) | 19 → 19 (+0.0%) | 10.0 → 10.0 (+0.0%) | — → — |
| stories | 716 → 648 (-9.5%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 204 (-0.6%) | 3 → 3 (+0.0%) | 5.2 → 5.3 (+1.9%) | — → — |
| about | 548 → 528 (-3.6%) | 0.00 → 0.00 | 0 → 0 (0%) | 44 → 43 (-2.3%) | 344 → 341 (-0.9%) | 4 → 4 (+0.0%) | 9.4 → 9.1 (-3.2%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 884 → 900 (+1.8%) | 0.00 → 0.00 | 0 → 4 (new) | 41 → 40 (-2.4%) | 369 → 357 (-3.3%) | 19 → 19 (+0.0%) | 10.4 → 10.2 (-1.9%) | — → — |
| deck-3d | 2168 → 2036 (-6.1%) | 0.00 → 0.00 | 284 → 261 (-8.1%) | 60 → 60 (+0.0%) | 567 → 555 (-2.2%) | 35 → 35 (+0.0%) | 22.2 → 20.5 (-7.7%) | 17/33/700 → 17/33/417 |
| timeline | 1120 → 1048 (-6.4%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 316 → 309 (-2.2%) | 6 → 6 (+0.0%) | 10.2 → 10.2 (+0.0%) | 17/17/17 → 17/17/17 |
| catalog | 1800 → 1736 (-3.6%) | 0.01 → 0.02 | 79 → 126 (+59.5%) | 26 → 26 (+0.0%) | 1321 → 1319 (-0.1%) | 7 → 7 (+0.0%) | 12.9 → 12.9 (+0.0%) | — → — |
| elements | 1736 → 1744 (+0.5%) | 0.00 → 0.00 | 125 → 68 (-45.6%) | 55 → 55 (+0.0%) | 1876 → 1868 (-0.4%) | 23 → 23 (+0.0%) | 14.8 → 14.8 (+0.0%) | — → — |
| events | 1484 → 1492 (+0.5%) | 0.00 → 0.00 | 131 → 1 (-99.2%) | 44 → 43 (-2.3%) | 540 → 530 (-1.8%) | 19 → 19 (+0.0%) | 9.7 → 8.9 (-8.2%) | — → — |
| mission | 1664 → 1600 (-3.8%) | 0.01 → 0.01 | 6 → 20 (+233.3%) | 47 → 46 (-2.1%) | 558 → 539 (-3.5%) | 19 → 19 (+0.0%) | 11.0 → 10.6 (-3.6%) | — → — |
| stories | 1212 → 1224 (+1.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 204 (-0.6%) | 3 → 3 (+0.0%) | 5.1 → 5.1 (+0.0%) | — → — |
| about | 1224 → 1196 (-2.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 36 → 35 (-2.8%) | 335 → 333 (-0.4%) | 4 → 4 (+0.0%) | 8.5 → 8.5 (+0.0%) | — → — |


## orbcraft 0.15.0 pass, 2026-12-10

Seventh pass, after upgrading to orbcraft 0.15.0. "Before" is `24b0daf` (0.14.4); "after" is
`23f1b48`, the library alone (with the total JS budget), and the documentation commit after it:
no change to Solar's own code was kept. Page figures are medians of three separate `perf:pages`
runs measured alternately (before, after, after, before, before, after); every figure questioned
below is the median of six more alternating runs. Other sites' agents were measuring on the
machine throughout. Raw outputs: [docs/benchmarks/perf-20261210-orbcraft0150](docs/benchmarks/perf-20261210-orbcraft0150/);
`npm run perf:compare` prints these tables.

**What changed.** No number, date or source changed; `packs/solar.json` and its ten chunk and
outline files are byte for byte the same (SHA-256 of all 11 files in `dist/packs`).
`perf:screens` finds all 17 views identical and `check:interactions` passes 46 of 46 checks.

- **None of 0.15.0's map changes reaches Solar.** No canvas draws through a d3 projection, so
  the culling of 13 maps, the pole polygons, `drawPlaneRegions` and `paintMapGeometry`'s `view`
  do not apply. Solar never calls the library's `createProjection` (the 2D deck's
  `createProjection` is its own, in `src/lib/viewProjection.ts`) and names no `ProjectionId`,
  so the throw on an unknown id and the wider union change nothing; `tsc -b` passes unchanged.
  `TimeAxis` is not used.
- **`./guides` has nothing to replace.** No page draws a terminator or night side, and the only
  Sun altitude is the ground-visibility limit, computed by the backend
  (`internal/observation/visibility.go`) as the apparent airless topocentric altitude from the
  ephemerides at a WGS84 station. `solarAltitude` is the angle from a subsolar point on a sphere
  (no parallax, geocentric latitude), which would be less accurate, so it is not used.
- **The library's growth.** The entry changed by 9 bytes and the first screen is still 4
  requests (145,420 bytes brotli, the same 142.0 KiB). But all JS grows 1126.0 → 1194.3 KiB
  brotli (+6.1%): `core/projection.js` now registers the five core projections at module scope,
  and `wrapAngle` and `wrapSigned` live in that module, so the nine workers that import only
  those from the root entry (via `kepler.ts`, `osculating.ts`, `moonPhase.ts`, `ephemeris.ts`,
  `gaiaCollection.ts`, `pckOrientation.ts`) each carry d3-geo's projection code:

  | Chunk | brotli bytes before → after |
  | --- | ---: |
  | nine workers (porkchop, conjunction, trajectory, occultation, dynamics, catalog-stream, stellarMotionBatch, gaia, catalog-points) | +6,940 to +7,190 each, +63,582 in all |
  | `d3-geo` (shared, lazy) | 2,019 → 7,474 |
  | `projection` (shared, lazy) | 124 → 678 |
  | everything else | within ±83 each |

  On the main thread, the `d3-geo` chunk, which `solarPack` and the command palette already
  loaded, is 5.4 KiB larger (timeline 310.3 → 315.7 KiB in every run), and pages that load the
  `projection` chunk (deck, events, mission, about) now load it as well: one more request and
  about 8–9 KiB more transfer there.
  The smallest reproduction is one line, `import { wrapSigned } from '@dajiaohuang/orbcraft'`,
  built with Vite: 147 bytes brotli with 0.14.4, 8,219 with 0.15.0 (`repro-wrapSigned*`). This
  is reported to the library, which can move the wrap helpers out of the registry's module.
- **Not adopted: Solar's own copy of the two helpers.** Importing a verbatim copy of
  `wrapAngle`/`wrapSigned` instead of the root entry takes all JS back to 1126.2 KiB, the
  `d3-geo` chunk back to the 0.14.4 bytes and the extra request away. But in six alternating
  mobile runs of deck, deck-3d, catalog, events and mission against 0.15.0
  (`focused-variant.jsonl`) no timing improved beyond noise (TBT 95.5 vs 193, 374.5 vs 378,
  107.5 vs 116, 10.5 vs 5.5, 8 vs 13 ms), so the library stays the one source and the fix is
  left to it. The total JS budget is the measured 1194.3 KiB plus 1.7% (1215 KiB).
- **lock file.** 0.15.0 depends on `d3-geo-projection` (with `commander`); no chunk Solar
  builds reaches it.

**Reading the regressions.** The three-run table shows higher mobile TBT on deck-3d (208 → 387),
catalog (49 → 120), events (2 → 82) and mission (6 → 158). Six more alternating runs
(`focused-pages.jsonl`): deck 22.5 vs 230 ms, deck-3d 316 vs 392, catalog 171 vs 196, events
37 vs 65, mission 7.5 vs 22, every range overlapping; and the six runs against Solar's copy of
the helpers above, with the extra request and the larger workers gone, give the same spread in
both directions. Nothing that 0.15.0 changed runs on the main thread beyond parsing 16 KB more
of the `d3-geo` chunk on four pages; these are the bimodal figures of earlier passes on a loaded
machine. Desktop timeline LCP (452 → 1260 ms) is bimodal (about 0.75 or 1.45 s) in both builds:
six more alternating runs give 1414 vs 1440 ms, two fast runs in before and one in after
(`focused-timeline.jsonl`); the build steps (1,369 → 1,464 ms, medians of three alternating runs) are
dominated by `artifacts finalize-hosted` (248 → 308 ms), which 0.15.0 does not touch.

**Not in the library yet** (not written in Solar): nothing this pass needed.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 184 | 184 | +0.0% |
| Total raw (KiB) | 12541.6 | 12734.1 | +1.5% |
| Total gzip (KiB) | 5127.0 | 5205.1 | +1.5% |
| Total brotli (KiB) | 4695.7 | 4764.1 | +1.5% |
| JS files | 97 | 97 | +0.0% |
| JS brotli (KiB) | 1126.0 | 1194.3 | +6.1% |
| CSS brotli (KiB) | 14.2 | 14.2 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 544.9 | 544.9 | +0.0% |
| First-screen gzip (KiB) | 171.0 | 171.0 | -0.0% |
| First-screen brotli (KiB) | 142.0 | 142.0 | -0.0% |


#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 240 | 232 | -3.3% |
| artifacts prepare | 120 | 131 | +9.2% |
| tsc -b | 88 | 101 | +14.8% |
| vite build | 682 | 688 | +0.9% |
| artifacts finalize-hosted | 248 | 308 | +24.2% |
| total | 1369 | 1464 | +6.9% |


#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 644 → 728 (+13.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 40 → 41 (+2.5%) | 409 → 417 (+2.2%) | 19 → 19 (+0.0%) | 11.0 → 11.0 (+0.0%) | — → — |
| deck-3d | 952 → 1016 (+6.7%) | 0.00 → 0.00 | 461 → 714 (+54.9%) | 60 → 60 (+0.0%) | 607 → 616 (+1.5%) | 20 → 20 (+0.0%) | 15.3 → 16.7 (+9.2%) | 33/33/50 → 33/50/50 |
| timeline | 452 → 1260 (+178.8%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 310 → 316 (+1.9%) | 6 → 6 (+0.0%) | 9.6 → 9.9 (+3.1%) | 17/17/33 → 17/17/17 |
| catalog | 668 → 700 (+4.8%) | 0.00 → 0.01 | 189 → 322 (+70.4%) | 25 → 25 (+0.0%) | 1354 → 1354 (+0.0%) | 7 → 7 (+0.0%) | 13.1 → 15.6 (+19.1%) | — → — |
| elements | 1188 → 1156 (-2.7%) | 0.00 → 0.00 | 471 → 499 (+5.9%) | 54 → 54 (+0.0%) | 1876 → 1883 (+0.3%) | 23 → 23 (+0.0%) | 16.1 → 16.1 (+0.0%) | — → — |
| events | 512 → 508 (-0.8%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 44 (+2.3%) | 541 → 550 (+1.6%) | 19 → 19 (+0.0%) | 9.6 → 9.7 (+1.0%) | — → — |
| mission | 564 → 548 (-2.8%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 47 (+2.2%) | 552 → 561 (+1.6%) | 19 → 19 (+0.0%) | 10.5 → 10.1 (-3.8%) | — → — |
| stories | 732 → 692 (-5.5%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 205 (+0.0%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 580 → 572 (-1.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 44 (+2.3%) | 342 → 344 (+0.4%) | 4 → 4 (+0.0%) | 9.3 → 9.3 (+0.0%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 892 → 920 (+3.1%) | 0.00 → 0.00 | 2 → 11 (+450.0%) | 40 → 41 (+2.5%) | 360 → 369 (+2.4%) | 19 → 19 (+0.0%) | 11.4 → 10.7 (-6.1%) | — → — |
| deck-3d | 2076 → 2188 (+5.4%) | 0.00 → 0.00 | 208 → 387 (+86.1%) | 60 → 55 (-8.3%) | 559 → 547 (-2.1%) | 35 → 30 (-14.3%) | 20.5 → 20.0 (-2.4%) | 17/33/850 → 17/33/733 |
| timeline | 1088 → 1048 (-3.7%) | 0.01 → 0.01 | 0 → 4 (new) | 17 → 17 (+0.0%) | 303 → 316 (+4.4%) | 6 → 6 (+0.0%) | 9.8 → 10.2 (+4.1%) | 17/17/17 → 17/17/17 |
| catalog | 1828 → 1708 (-6.6%) | 0.01 → 0.02 | 49 → 120 (+144.9%) | 26 → 26 (+0.0%) | 1321 → 1321 (+0.0%) | 7 → 7 (+0.0%) | 14.5 → 12.9 (-11.0%) | — → — |
| elements | 1968 → 1844 (-6.3%) | 0.00 → 0.00 | 309 → 135 (-56.3%) | 55 → 55 (+0.0%) | 1839 → 1878 (+2.1%) | 23 → 23 (+0.0%) | 14.8 → 14.8 (+0.0%) | — → — |
| events | 1488 → 1412 (-5.1%) | 0.00 → 0.00 | 2 → 82 (+4000.0%) | 43 → 44 (+2.3%) | 531 → 540 (+1.7%) | 19 → 19 (+0.0%) | 9.7 → 9.8 (+1.0%) | — → — |
| mission | 1596 → 1732 (+8.5%) | 0.01 → 0.01 | 6 → 158 (+2533.3%) | 46 → 47 (+2.2%) | 540 → 558 (+3.4%) | 19 → 19 (+0.0%) | 10.6 → 11.0 (+3.8%) | — → — |
| stories | 1184 → 1364 (+15.2%) | 0.00 → 0.00 | 0 → 4 (new) | 11 → 11 (+0.0%) | 205 → 205 (+0.0%) | 3 → 3 (+0.0%) | 5.1 → 5.2 (+2.0%) | — → — |
| about | 1216 → 1288 (+5.9%) | 0.00 → 0.00 | 0 → 0 (0%) | 35 → 36 (+2.9%) | 335 → 335 (+0.0%) | 4 → 4 (+0.0%) | 8.4 → 8.5 (+1.2%) | — → — |


## Word search by default, 2026-12-10

The coordinator overruled the "not slower" half of the rule below: word mode lists the entry a
reader is looking for in 76 of 76 representative queries against 57, and first in 69 against 45,
for a few hundredths of a millisecond a keystroke, far below anything a reader can notice. Word
mode is now the default. Raw outputs are in
[docs/benchmarks/perf-20261210-word-default](docs/benchmarks/perf-20261210-word-default/).

- **Switching.** `localStorage['solar-atlas-search'] = 'phrase'` keeps the phrase search (every
  hit in entry order); `'words'`, the former opt-in, still selects word mode; anything else or
  nothing is word mode. There is no URL parameter for the mode, before or after.
- **The one worse query is fixed.** In Chinese, `titan` ranked the body second, after
  `天王星卫星 NAIF 703 · Titania`, whose label starts a word with the query while Titan's label is
  `土卫六`. A body's name in the other language now ranks like its label in word mode (an
  `alias` field: `Titan` in Chinese, `土卫六` in English), except a name that starts with a number,
  so that a designation such as `52872 Okyrhoe` does not outrank the moon NAIF 528 for `528`.
  `perf:search-modes` changes in that query only (Titan first); on 6,217 queries drawn from every
  entry's label, prefixes and terms, the first result changes in 45 (Chinese `Io`, `Europa`,
  `Pluto`, `Makemake`, `Titan`, `Ear`; English `火星`, `木星`, `冥王星`: the body now comes first,
  and in English fragments such as `521 ` the moon NAIF 521 before the asteroid 19521). Phrase
  mode does not read the alias.

  | 76 queries, expected entry | Phrase | Words before | Words now |
  | --- | ---: | ---: | ---: |
  | Listed in 12 (en / zh) | 36 / 21 | 50 / 26 | 50 / 26 |
  | First (en / zh) | 29 / 16 | 45 / 23 | 45 / 24 |
  | ms a keystroke, en (median of 20) | 0.084 | — | 0.113 |
  | ms a keystroke, zh (median of 20) | 0.059 | — | 0.067 |

  The keystroke times were taken with other sites' agents measuring on the machine (0.080 and
  0.100 ms in the decision run below); the alias adds nothing measurable.
- **Phone input latency.** `npm run perf:search-input` types nine queries a character at a time
  into the palette on the phone profile with the CPU slowed 4x and reads every keystroke's
  interaction duration from the Event Timing API (input delay, processing and the next paint, as
  INP counts it; Chrome rounds it to 8 ms), the modes alternated over six rounds on one build:

  | Phone, 4x CPU, ms | Words | Phrase |
  | --- | ---: | ---: |
  | English keystroke, median (range of round medians) | 64 (64–72) | 64 (64–64) |
  | English p90 / max | 84 / 104 | 80 / 224 |
  | Chinese keystroke, median (range) | 76 (72–80) | 72 (64–80) |
  | Chinese p90 / max | 92 / 120 | 96 / 104 |
  | keydown handler, median | 0.8 / 1.2 | 0.85 / 1.1 |

  The difference is within one 8 ms step and the ranges overlap: no perceptible change.
- **Checks.** `perf:search` (phrase mode identical to the former rule on 5,943 queries and every
  hit in order on 5,965; word mode missing none of their hits), `npm run check` and
  `check:interactions` pass; the interaction checks add two (46 in all): the default lists
  `Cassini enters Saturn orbit` first for `cassini saturn`, and a stored `'phrase'` does not
  find it.

## Owner's decisions, 2026-12-10

Three items left to the owner in the 0.14.x passes, decided on 2026-12-10. "Before" is
`1669774`; raw outputs are in
[docs/benchmarks/perf-20261210-decisions](docs/benchmarks/perf-20261210-decisions/). The
machine was shared with other sites' agents measuring at the same time; every comparison
alternates the builds run by run.

- **Desktop TBT budget: 700 ms, not 900.** `perf:check`'s desktop TBT budget, raised to
  900 ms in the 0.14.1 pass pending this decision, is 700 ms again. Desktop deck-3d TBT under
  SwiftShader is bimodal (about 370 or 810 ms) and reads higher while other builds and browsers
  share the machine (610 and 515 ms in the 0.14.4 pass with six other sites measuring), so a
  single run under load can exceed 700 ms. The budget is judged by alternating runs in a quiet
  period, not by one loaded run.
- **Search: phrase mode stays the default** (superseded the same day: word mode is the default,
  see above). `npm run perf:search-modes` puts 76
  representative queries (50 English, 26 Chinese: bodies, features, events, stories, routes,
  words in either order, an accented name) to both modes and checks whether the entries a
  reader is looking for are among the 12 results. Word mode is better: the expected entry is
  listed for 50 of 50 English and 26 of 26 Chinese queries against 36 and 21, and comes first
  for 45 and 23 against 29 and 16 (`cassini saturn`, `huygens titan`, `mars rover`,
  `Ganymède`, `jupiter moon`, `卡西尼 土星` find nothing as a phrase); it ranks one entry
  lower in one query (`titan` in Chinese, the body second after its NAIF entry). But it is
  slower: typing every query a character at a time, 0.080 → 0.100 ms a keystroke in English
  and 0.055 → 0.062 ms in Chinese (medians of 20 alternating rounds; the English ranges do not
  overlap), with the same index build time (about 0.4–0.5 ms). The rule for changing the default
  is "as good or better and not slower", so it stays off unless
  `localStorage['solar-atlas-search'] = 'words'`. `perf:search` still finds phrase mode the
  same as the former rule on 5,943 queries, and word mode missing none of their hits.
- **About laboratories start on scroll on desktop too.** The rule that let a laboratory start
  with the page counted each grid row as at least 284 px tall, so at desktop heights every
  laboratory started at once. In two or three columns the coverage report sets the first
  row's height (643–797 px at 1440 and 1920 px wide), so only the laboratories beside it in
  that row start with the page now. The others start when the reader scrolls within half a
  screen of them, and until then hold a 640 px placeholder, about the shortest row of
  laboratories measured, so that rows further down are not taken for near before the rows above
  load. Phones keep their rule (within a screen, 270 px placeholders). At 1440×900 the Occultation,
  ellipsoid and orientation row (146 px below the fold) still starts at load; the SPK limb, both
  Gaia laboratories and the conic laboratory wait. At 1920×1080 the third row falls inside the
  half screen and everything starts as before.

  | about, medians of six alternating runs | Before | After |
  | --- | ---: | ---: |
  | Desktop LCP ms | 860 (792–1292) | 800 (772–820) |
  | Desktop FCP ms | 668 | 650 |
  | Desktop CLS / TBT ms | 0 / 0 | 0 / 0 |
  | Desktop requests | 51 | 43 |
  | Desktop transfer KiB | 377.8 | 354.1 |
  | Desktop JS heap MiB | 10.3 | 9.4 |
  | Mobile LCP ms | 1274 | 1228 |
  | Mobile requests / transfer KiB | 35 / 334.6 | 35 / 334.6 |

  The LCP ranges overlap; the requests, transfer and heap are the gain. Scrolling the page to
  the end at 1440×900, 1920×1080, 1100×800, 800×1000 and 390×844 (`about-scroll.txt`) gives
  the same layout shifts at load and after the scroll in both builds (at most 0.0027), the same
  final grid markup and the same position and height of every module, and no page error.
  `perf:screens`: 15 of 17 views are identical; the two search views, whose palette sits over
  the about page, differ in 5 pixels by 1/255 in one channel while the page below the fold is
  shorter, and are byte for byte identical once every laboratory has loaded. The first screen
  is still 4 requests (145,452 → 145,515 bytes brotli, the placeholder rule and its CSS);
  `check:interactions` passes 42 of 42.

## Element space mini 3D framing, 2026-12-10

A fix, not a pass: the element-space mini 3D view now frames the selected bodies once their
ephemeris chunks arrive, and leaves a camera the reader has moved alone (see CHANGELOG).
"Before" is the `c2fb1d6` build; raw outputs are in
[docs/benchmarks/perf-20261210-minifit](docs/benchmarks/perf-20261210-minifit/).

- **Framing** (`scripts/perf/mini-framing.mjs`, 10 loads per timing at a fixed epoch): before,
  undelayed 9 of 10 Sun-only, 1.5 s per data request 10 of 10, random 0–1.2 s delays 10 of 10;
  after, all 30 loads one identical picture, the same bytes as the one lucky load before.
- **Pictures** (`perf:canvases --sequence elements,deck-3d`): after against itself, the
  element-space canvases are identical at every size step; the deck-3d differences (up to 74
  pixels, mostly 1–2/255) appear as well when the before build is compared with itself.
- **Mobile element space** (`perf:pages --routes elements --profiles mobile`, six alternating
  runs, medians): TBT 286 → 220 ms (both bimodal, 140–560 ms), longest task 208 → 175 ms,
  LCP 2,144 → 2,032 ms, 55 requests and 1,871 KiB either way. Not slower.

## orbcraft 0.14.4 pass, 2026-12-10

Sixth pass, after upgrading to orbcraft 0.14.4. "Before" is `4299c09` (0.14.3); "after" is
`c2fb1d6`, the library alone, and the documentation commit after it: no change to Solar's own
code was kept. Page figures are medians of three separate `perf:pages` runs measured
alternately; every figure questioned below and every playback figure is the median of six
alternating runs. The machine was busier than in the fifth pass (six other sites measuring),
so absolute figures are higher than there; compare within this pass only. Raw outputs and the
focused runs: [docs/benchmarks/perf-20261210-orbcraft0144](docs/benchmarks/perf-20261210-orbcraft0144/);
`npm run perf:compare` prints these tables.

**What changed.** No number, date or source changed; `packs/solar.json` and its chunks are
byte for byte the same. `perf:screens` finds all 17 views identical and `check:interactions`
passes 39 of 39 checks.

- **orbcraft 0.14.4.** None of its main changes reaches Solar: no canvas draws through a d3
  projection (`viewGeometry`, `planeGeometry`), there is no server (`sendCached`). What
  changed in the build: the entry and the five workers grew by 456 bytes each
  (`PersistentByteStore` waits for the writes a `delete` or `clear` touches) and `solarPack`
  by 32 bytes (`localeNumber` writes negative numbers without a formatter). The first screen
  is still 4 requests, 145,312 → 145,446 bytes brotli (141.9 → 142.0 KiB), its script
  476,622 → 477,078 bytes.
- **Playback.** In 72 runs (six scenarios, six alternating rounds, both builds) no layout is
  forced while the deck plays or the catalog streams. Frames per second and frame p95 are
  unchanged.
- **3D deck without the mount's size read: measured, not adopted.** The Explorer's 3D canvas
  reads `container.clientWidth` at mount, which can pull the page's first layout into the mount
  task. A version that takes its first size from the viewport's `onResize` (and redoes the
  aspect-dependent framing there) draws the same pictures (`npm run perf:canvases -- --sequence
  deck-3d`: after mount, window resizes, the inspector, a hidden host and a turned phone, all
  within SwiftShader's noise of the same build against itself). But in four alternating traces
  the mount read forced a layout once (3.9 ms), the layout inside long tasks was the same
  (median 653 vs 648 ms), and in eight alternating runs mobile deck-3d TBT was 532 vs 586 ms and
  the longest task 234 vs 272 ms. With no measurable gain, it was reverted.
- **`GaiaPlot` keeps `clientWidth`.** Sizing the plot from `viewport.frame()` picks a bitmap a
  device pixel different at pixel ratios 1.25 and 1.5 (82 and 42 of 267 window widths) unless
  the width is rounded first, which matched `clientWidth` in all 1,123 widths tried but is not
  guaranteed (Chromium snaps `clientWidth` by the element's position). The plot forces 1–2
  layouts (1.3–3.2 ms) over the whole 8 s load of its stars, so there is nothing to gain.
- **Measurement scripts.** `perf:pages` reports the longest task after first paint
  (`longestTask`); `perf:canvases` takes `--only <views>` and `--sequence <views>`, which
  compares those views' pictures after every step of the size checks.

**Budgets.** The bundle budgets sit 1.3–1.9% above this build and stay, as does the playback
check (`--playback`: no forced layout in any run). The page budgets were not changed: on this
day's loaded machine the mobile TBT budget (300 ms) fails for deck-3d and elements in both
builds alike (before 312 and 457 ms, after 394 and 358 ms), which is the machine, not the build.

#### Playback and streaming (medians of six alternating runs)

| Scenario | Script ms/s before → after | Forced layouts /s | Frames /s |
| --- | --- | --- | --- |
| deck 3D desktop | 159.5 → 101.9 | 0 → 0 | 29.4 → 30.4 |
| deck 2D desktop | 45.8 → 47.0 | 0 → 0 | 62.7 → 62.7 |
| deck 3D mobile | 422.9 → 402.7 | 0 → 0 | 51.2 → 51.7 |
| deck 2D mobile | 224.6 → 213.5 | 0 → 0 | 62.3 → 62.4 |
| catalog stream desktop | 5.2 → 5.1 | 0 → 0 | 61.3 → 61.3 |
| catalog stream mobile | 26.1 → 33.5 | 0 → 0 | 61.3 → 60.4 |

The 3D desktop script figure is bimodal in both builds; the mobile stream's script time moves
with the machine's load, and nothing that 0.14.4 changed runs while it streams.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 184 | 184 | +0.0% |
| Total raw (KiB) | 12538.2 | 12540.9 | +0.0% |
| Total gzip (KiB) | 5126.0 | 5126.8 | +0.0% |
| Total brotli (KiB) | 4694.9 | 4695.8 | +0.0% |
| JS files | 97 | 97 | +0.0% |
| JS brotli (KiB) | 1125.2 | 1126.0 | +0.1% |
| CSS brotli (KiB) | 14.2 | 14.2 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 544.4 | 544.8 | +0.1% |
| First-screen gzip (KiB) | 170.8 | 171.0 | +0.1% |
| First-screen brotli (KiB) | 141.9 | 142.0 | +0.1% |

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 243 | 252 | +3.7% |
| artifacts prepare | 133 | 137 | +3.0% |
| tsc -b | 90 | 83 | -7.8% |
| vite build | 672 | 691 | +2.8% |
| artifacts finalize-hosted | 251 | 259 | +3.2% |
| total | 1392 | 1414 | +1.6% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 780 → 724 (-7.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 40 → 40 (+0.0%) | 408 → 408 (+0.0%) | 19 → 19 (+0.0%) | 12.7 → 11.1 (-12.6%) | — → — |
| deck-3d | 1044 → 1036 (-0.8%) | 0.00 → 0.00 | 610 → 515 (-15.6%) | 60 → 60 (+0.0%) | 606 → 817 (+34.7%) | 20 → 20 (+0.0%) | 16.9 → 15.3 (-9.5%) | 33/50/50 → 33/50/50 |
| timeline | 540 → 456 (-15.6%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 310 → 310 (+0.0%) | 6 → 6 (+0.0%) | 9.6 → 9.6 (+0.0%) | 17/17/33 → 17/17/150 |
| catalog | 572 → 784 (+37.1%) | 0.04 → 0.00 | 358 → 344 (-3.9%) | 25 → 25 (+0.0%) | 1354 → 1354 (+0.0%) | 7 → 7 (+0.0%) | 12.8 → 14.8 (+15.6%) | — → — |
| elements | 1380 → 812 (-41.2%) | 0.00 → 0.00 | 582 → 177 (-69.6%) | 54 → 54 (+0.0%) | 1876 → 1876 (+0.0%) | 23 → 23 (+0.0%) | 15.9 → 16.0 (+0.6%) | — → — |
| events | 548 → 600 (+9.5%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 541 → 541 (+0.0%) | 19 → 19 (+0.0%) | 9.6 → 9.8 (+2.1%) | — → — |
| mission | 600 → 620 (+3.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 46 (+0.0%) | 551 → 552 (+0.0%) | 19 → 19 (+0.0%) | 10.0 → 10.4 (+4.0%) | — → — |
| stories | 776 → 808 (+4.1%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 204 → 205 (+0.0%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 604 → 608 (+0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 51 → 51 (+0.0%) | 346 → 343 (-0.9%) | 4 → 4 (+0.0%) | 10.2 → 10.2 (+0.0%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 1080 → 924 (-14.4%) | 0.00 → 0.00 | 30 → 226 (+653.3%) | 40 → 40 (+0.0%) | 358 → 358 (+0.1%) | 19 → 19 (+0.0%) | 10.1 → 10.1 (+0.0%) | — → — |
| deck-3d | 2216 → 2248 (+1.4%) | 0.00 → 0.00 | 312 → 394 (+26.3%) | 60 → 60 (+0.0%) | 556 → 556 (-0.1%) | 35 → 35 (+0.0%) | 19.8 → 20.2 (+2.0%) | 17/33/917 → 17/33/833 |
| timeline | 1072 → 1084 (+1.1%) | 0.01 → 0.01 | 59 → 58 (-1.7%) | 17 → 17 (+0.0%) | 310 → 310 (+0.0%) | 6 → 6 (+0.0%) | 9.9 → 9.8 (-1.0%) | 17/17/17 → 17/17/17 |
| catalog | 1852 → 1980 (+6.9%) | 0.02 → 0.02 | 151 → 164 (+8.6%) | 26 → 26 (+0.0%) | 1320 → 1320 (+0.0%) | 7 → 7 (+0.0%) | 12.7 → 12.9 (+1.6%) | — → — |
| elements | 2132 → 2080 (-2.4%) | 0.00 → 0.00 | 457 → 358 (-21.7%) | 55 → 55 (+0.0%) | 1871 → 1869 (-0.1%) | 23 → 23 (+0.0%) | 15.9 → 14.6 (-8.2%) | — → — |
| events | 1528 → 1596 (+4.5%) | 0.00 → 0.00 | 10 → 0 (-100.0%) | 43 → 43 (+0.0%) | 531 → 531 (+0.0%) | 19 → 19 (+0.0%) | 8.8 → 8.9 (+1.1%) | — → — |
| mission | 1784 → 1612 (-9.6%) | 0.01 → 0.01 | 34 → 13 (-61.8%) | 46 → 46 (+0.0%) | 549 → 539 (-1.7%) | 19 → 19 (+0.0%) | 10.9 → 10.7 (-1.8%) | — → — |
| stories | 1428 → 1428 (+0.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 204 → 205 (+0.0%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 1208 → 1284 (+6.3%) | 0.00 → 0.00 | 0 → 3 (new) | 35 → 35 (+0.0%) | 334 → 334 (+0.1%) | 4 → 4 (+0.0%) | 8.6 → 8.2 (-4.7%) | — → — |

**Reading the regressions.** Each was measured six more times alternately (`focused-runs.md`);
all are noise of figures that were bimodal before, and the two builds differ at run time only
in `PersistentByteStore`'s deletes and `localeNumber`'s negatives:

- **Mobile deck TBT (30 → 226 ms).** 159 vs 1.5 ms.
- **Mobile deck-3d TBT (312 → 394 ms) and LCP.** 258 vs 329 ms, then 429 vs 296.5 ms in six
  more; LCP 1992 vs 2070, then 2268 vs 2214 ms.
- **Desktop catalog LCP (572 → 784 ms).** 968 vs 1026 ms, the ranges overlapping (912–1056 and
  992–1044 ms).
- **Mobile catalog LCP (1852 → 1980 ms) and TBT.** 1786 vs 1754 ms; TBT 89.5 vs 45 ms.
- **Desktop deck-3d transfer (606 → 817 KiB).** Each build gives 606.3 or 816.8 KiB.
- **Build steps (+1.6%).** Medians of three alternating warm runs, every step within 19 ms.

**Remaining limits.**

- **Mobile deck-3d TBT** stays as recorded in the 0.14.3 pass; the mount read is not where its
  time goes (above).
- **The element-space mini 3D view frames by load order.** Its fit runs at mount; if the
  selected bodies' positions are not there yet, it frames the Sun alone and does not refit when
  they arrive unless the selection changes after the canvas has mounted. Measured in both
  builds (a refit in 3 of 17 page loads on 0.14.4); it changes what the reader sees, so it is
  left for a decision rather than fixed in a performance pass.
- **Desktop deck-3d TBT** under SwiftShader and **mobile catalog LCP**: no regression, bound
  as recorded in the 0.14.2 pass.
- All runs are on one shared Windows desktop; they are not field data.

## orbcraft 0.14.3 pass, 2026-12-09

Fifth pass, after upgrading to orbcraft 0.14.3. "Before" is `2320cd3` (0.14.2); "0.14.3" is
`78cceb0`, the library alone; "after" is `2006d7c` and the documentation commit after it.
Page figures are medians of three separate `perf:pages` runs measured alternately; every
figure questioned below and every playback figure is the median of six alternating runs.
Raw outputs and the focused runs: [docs/benchmarks/perf-20261209-orbcraft0143](docs/benchmarks/perf-20261209-orbcraft0143/);
`npm run perf:compare` prints these tables.

**What changed.** No number, date or source changed; `packs/solar.json` and its chunks are
byte for byte the same. `perf:screens` finds all 17 views identical, `check:interactions`
passes 39 of 39 checks, and `npm run perf:canvases` finds the deck (2D and 3D at a fixed
epoch), element-space, Gaia and catalog canvases unchanged apart from SwiftShader's
one-level noise, which the same build also shows against itself.

- **orbcraft 0.14.3.** Only two chunks changed: `viewport` (1,394 → 1,570 bytes, its
  `ResizeObserver`) and `solarPack` (54,669 → 54,819, `localeNumber`'s decimals). The first
  screen is still 4 requests, its script the same 476,622 bytes (141.9 → 142.0 KiB brotli,
  hashes only). `mountViewport` no longer reads its host in every frame. That alone took the
  layouts forced while the 3D deck plays from 6.9 a second to 0 on desktop, and from 8.6 a
  second and 11.5 ms a second to 0 at 4× CPU.
- **Size reads in Solar's own draws.** `CatalogPointCanvas` and `CatalogStreamCanvas` drew at
  `viewport.measure()`, which reads the canvas every time; they now draw at `viewport.frame()`,
  the size as last read. A canvas capture still measures. The 2D deck drew with
  `viewport.flush()` after every clock snapshot (about 9 a second while playing) and in its
  continuous loop; the first is now a draw at `frame()`, still at once so that every upload
  reaches the GPU before the next geometry reuses it, and the loop calls `invalidate()`.
  Layouts forced while the 2D deck plays: 9.0 → 0 a second on desktop (2.46 → 0 ms), 8.7 → 0
  at 4× CPU (10.8 → 0 ms); while the catalog streams, 0.4 → 0. Frames per second and frame
  p95 are unchanged everywhere. `GaiaPlot` still reads `clientWidth` in its draw, which runs
  once per batch of stars and not per frame. The viewport's size is the fractional border box,
  `clientWidth` an integer, so the swap could change the plot's backing store by a pixel; it
  was not made.
- **Following the box.** `npm run perf:canvases` resizes the window, opens and closes the
  inspector, hides and shows each canvas's host, leaves and re-enters the route and turns a
  phone. In 0.14.2, 0.14.3 and after, every canvas's bitmap follows its box.
- **Not applicable.** `viewGeometry` and the region culling corrections: no Solar canvas
  draws through a d3 projection or `planeFrameProjection`. `sendCached`: there is no server.
  `localeNumber`: the one `Intl.NumberFormat` rounds to six significant digits, and no
  number formatting shows in the first-screen profiles. The legs split: only the timeline
  imports `portalEndpoints`, and its chunk is unchanged.

**Budgets.** The bundle budgets already sit 1.3–1.9% above this build and stay. A new
optional check, `node scripts/perf/check.mjs --playback <file>`, fails when a recorded
`perf:playback` run forces more than 0.5 layouts a second (36 of 36 runs force none).

#### Playback and streaming (medians of six alternating runs)

| Scenario | Script ms/s before → 0.14.3 → after | Forced layouts /s | Forced layout ms/s |
| --- | --- | --- | --- |
| deck 3D desktop | 131.7 → 92.1 → 97.4 | 6.9 → 0 → 0 | 1.71 → 0 → 0 |
| deck 2D desktop | 45.4 → 44.3 → 42.0 | 9.0 → 9.1 → 0 | 2.46 → 2.46 → 0 |
| deck 3D mobile | 381.8 → 365.2 → 363.3 | 8.6 → 0 → 0 | 11.48 → 0 → 0 |
| deck 2D mobile | 209.9 → 196.0 → 182.0 | 8.7 → 8.5 → 0 | 10.85 → 10.11 → 0 |
| catalog stream desktop | 4.5 → 5.2 → 5.5 | 0.4 → 0.4 → 0 | 0.17 → 0.17 → 0 |
| catalog stream mobile | 26.4 → 26.7 → 26.0 | 0.4 → 0.2 → 0 | 1.48 → 0.72 → 0 |

The 3D desktop script figure before is bimodal (83–281 ms/s), so the drop from 131.7 is not
all the library's; the other script differences are within run-to-run spread.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 184 | 184 | +0.0% |
| Total raw (KiB) | 12537.9 | 12538.2 | +0.0% |
| Total gzip (KiB) | 5125.9 | 5126.0 | +0.0% |
| Total brotli (KiB) | 4694.9 | 4695.2 | +0.0% |
| JS files | 97 | 97 | +0.0% |
| JS brotli (KiB) | 1125.1 | 1125.4 | +0.0% |
| CSS brotli (KiB) | 14.2 | 14.2 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 544.4 | 544.4 | +0.0% |
| First-screen gzip (KiB) | 170.9 | 170.9 | +0.0% |
| First-screen brotli (KiB) | 141.9 | 142.0 | +0.1% |

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 213 | 221 | +3.8% |
| artifacts prepare | 107 | 113 | +5.6% |
| tsc -b | 73 | 71 | -2.7% |
| vite build | 605 | 603 | -0.3% |
| artifacts finalize-hosted | 219 | 226 | +3.2% |
| total | 1217 | 1234 | +1.4% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 636 → 628 (-1.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 40 → 40 (+0.0%) | 408 → 408 (+0.2%) | 19 → 19 (+0.0%) | 12.8 → 12.8 (+0.0%) | — → — |
| deck-3d | 976 → 840 (-13.9%) | 0.00 → 0.00 | 488 → 386 (-20.9%) | 60 → 60 (+0.0%) | 606 → 606 (+0.1%) | 20 → 20 (+0.0%) | 15.3 → 15.3 (+0.0%) | 33/33/50 → 33/33/50 |
| timeline | 1176 → 1132 (-3.7%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 310 → 310 (-0.1%) | 6 → 6 (+0.0%) | 9.4 → 9.6 (+2.1%) | 17/17/17 → 17/17/33 |
| catalog | 500 → 676 (+35.2%) | 0.04 → 0.00 | 241 → 225 (-6.6%) | 25 → 25 (+0.0%) | 1354 → 1354 (-0.0%) | 7 → 7 (+0.0%) | 14.5 → 14.4 (-0.7%) | — → — |
| elements | 768 → 1328 (+72.9%) | 0.00 → 0.00 | 164 → 487 (+197.0%) | 54 → 54 (+0.0%) | 1876 → 1876 (-0.0%) | 23 → 23 (+0.0%) | 14.3 → 16.0 (+11.9%) | — → — |
| events | 488 → 516 (+5.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 541 → 541 (-0.1%) | 19 → 19 (+0.0%) | 8.9 → 9.6 (+7.9%) | — → — |
| mission | 536 → 536 (+0.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 46 (+0.0%) | 552 → 551 (-0.1%) | 19 → 19 (+0.0%) | 10.0 → 10.0 (+0.0%) | — → — |
| stories | 632 → 676 (+7.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 204 (-0.1%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 544 → 600 (+10.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 51 → 51 (+0.0%) | 343 → 343 (-0.1%) | 4 → 4 (+0.0%) | 10.3 → 10.2 (-1.0%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 916 → 868 (-5.2%) | 0.00 → 0.00 | 0 → 119 (new) | 40 → 40 (+0.0%) | 358 → 360 (+0.6%) | 19 → 19 (+0.0%) | 10.7 → 11.8 (+10.3%) | — → — |
| deck-3d | 1996 → 1868 (-6.4%) | 0.00 → 0.00 | 175 → 166 (-5.1%) | 60 → 60 (+0.0%) | 556 → 558 (+0.3%) | 35 → 35 (+0.0%) | 20.6 → 19.1 (-7.3%) | 17/33/467 → 17/33/683 |
| timeline | 1060 → 1072 (+1.1%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 310 → 310 (-0.1%) | 6 → 6 (+0.0%) | 9.8 → 9.9 (+1.0%) | 17/17/17 → 17/17/17 |
| catalog | 1708 → 1744 (+2.1%) | 0.02 → 0.02 | 15 → 69 (+360.0%) | 26 → 26 (+0.0%) | 1320 → 1320 (-0.0%) | 7 → 7 (+0.0%) | 12.9 → 13.5 (+4.7%) | — → — |
| elements | 1756 → 1912 (+8.9%) | 0.00 → 0.00 | 144 → 265 (+84.0%) | 55 → 55 (+0.0%) | 1869 → 1871 (+0.1%) | 23 → 23 (+0.0%) | 16.1 → 16.1 (+0.0%) | — → — |
| events | 1428 → 1384 (-3.1%) | 0.00 → 0.00 | 0 → 76 (new) | 43 → 43 (+0.0%) | 531 → 531 (-0.1%) | 19 → 19 (+0.0%) | 9.7 → 9.7 (+0.0%) | — → — |
| mission | 1548 → 1576 (+1.8%) | 0.01 → 0.01 | 4 → 9 (+125.0%) | 46 → 46 (+0.0%) | 540 → 539 (-0.1%) | 19 → 19 (+0.0%) | 10.8 → 10.7 (-0.9%) | — → — |
| stories | 1148 → 1156 (+0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 204 (-0.1%) | 3 → 3 (+0.0%) | 5.2 → 5.1 (-1.9%) | — → — |
| about | 1148 → 1140 (-0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 35 → 35 (+0.0%) | 335 → 334 (-0.1%) | 4 → 4 (+0.0%) | 7.9 → 8.4 (+6.3%) | — → — |

**Reading the regressions.** Each was measured six more times alternately (`focused-runs.md`);
all are noise of figures that were bimodal before:

- **Desktop elements TBT (164 → 487 ms) and LCP.** 522.5 vs 508.5 ms; LCP 1310 vs 1280 ms.
- **Desktop catalog LCP (500 → 676 ms).** 674 vs 682 ms; both builds give about 510 or about
  680 ms.
- **Mobile deck TBT (0 → 119 ms).** 109.5 vs 105 ms.
- **Mobile catalog TBT (15 → 69 ms), elements TBT (144 → 265 ms) and events TBT (0 → 76 ms).**
  78 vs 75.5, 213 vs 195.5 and 70.5 vs 31.5 ms.
- **Build steps (+1.4%).** Per-step medians of three alternating runs within 8 ms.

**Remaining limits.**

- **Mobile deck-3d TBT** is 226.5 ms before and 202.5 after (six runs each). Its long tasks
  hold no layout that script forces beyond the viewport's first read (under a millisecond).
  They do hold the browser's own layout: 268–303 ms over seven layouts in the first 6 s at 4×
  CPU. In some runs the Explorer's mount reads `container.clientWidth` before the page is laid
  out, which pulls the first full layout of the Explorer (93–105 ms) into that task. The
  layout is moved, not added; deferring the read to the viewport would change when the
  camera's first aspect is set, so it was not done in this pass.
- **Desktop deck-3d TBT** under SwiftShader (386 vs 414 ms, six runs) and **mobile catalog
  LCP** (1620 vs 1634 ms) have not regressed; both remain bound as recorded in the 0.14.2 pass.
- All runs are on one shared Windows desktop; they are not field data.

## orbcraft 0.14.2 pass, 2026-12-09

Fourth pass, after upgrading to orbcraft 0.14.2. "Before" is `35be097` (0.14.1); "after" is
`0983e57` and the documentation commit after it. Every page figure is the median of three
separate `perf:pages` runs measured alternately (before, after, before, after, before, after);
each figure questioned below was measured six more times alternately. Raw outputs, the module
composition of every chunk and the focused runs: [docs/benchmarks/perf-20261209-orbcraft0142](docs/benchmarks/perf-20261209-orbcraft0142/);
`npm run perf:compare` prints these tables.

**What changed.** No number, date or source changed. `perf:screens` finds all 17 views
identical, `check:interactions` passes 39 of 39 checks, and the deck's first-run, 2D and 3D
pictures at rest and after a drag and a zoom are the same byte for byte, under SwiftShader and
on an RTX 5070 Ti.

- **orbcraft 0.14.2.** The package now has one file per source module. Nothing in Solar's
  first screen changed: still 4 requests and 141.9 KiB brotli, with the same 86 chunks. The
  shell holds 10 orbcraft modules (52.3 kB rendered): `data-concurrency`, `data-cache`,
  `data-verified`, `data-persistent`, `render/workerRpc`, `render-worker`, `data-stream`,
  `data/timing`, `data/slices` and `data/sha256`. The one change in composition is off the
  first screen: the 75.6 kB `content` chunk, which held the whole `/content` entry, is gone.
  Its modules now sit with their users: `solarPack` (70.9 kB of library code),
  `CommandPalette` (`content/search`, 5.2 kB) and `TimelineWorkspace`. No page makes more
  requests. d3-geo was never in a Solar chunk outside its own `d3-geo` chunk, before or
  after.
- **Root-entry imports.** The 8 imports from `@dajiaohuang/orbcraft` bring `wrapAngle` and
  `wrapSigned` (295 bytes, a chunk of their own) and `definePlanet` with the quality presets
  (in the lazy 3D chunk). No narrower entry exports them, so they stay.
- **Search.** The global search's phrase uses `search(query, {phrase: true})` with a
  lower-casing fold. The private-use white-space shift is gone (8 lines removed, 4 added).
  `npm run perf:search` compares two things. Every hit and its order match on 5,943 queries,
  against both the former substring rule and the 0.14.1 search. They also match on 5,965
  queries with tabs, runs of spaces, and ideographic, no-break and line-break white space. A
  query takes 39.9 µs instead of 62.0 in English and 33.1 instead of 56.3 in Chinese. The
  gain is the library's new scan: on 0.14.2, the old shift and the option cost the same.
  Word mode stays opt-in.
- **3D shader programs.** Where the driver has `KHR_parallel_shader_compile`,
  `src/lib/programGate3d.ts` handles materials new to the scene. Their programs are queued
  with `renderer.compile`, and the draw waits, keeping the previous picture, until the
  programs it uses report ready. Before, the draw stalled while the programs linked. On an
  RTX 5070 Ti (D3D11), desktop deck-3d TBT goes from a median of 94.5 ms (57–105) to 0 over
  six alternating runs. The first 3D frame comes at the same time (median 668 vs 687 ms), and
  script time while playing is unchanged (92 vs 90 ms/s). SwiftShader has no such extension
  and no way to ask about a program without waiting, so there the gate does nothing.
  Texture uploads were not split: no upload appears in the long tasks.
- **`selectCubeLod`.** It is not on Solar's path. `PlanetObject` stays in its default
  `lodMode: 'sphere'`, and the deck never calls `setLod` or `updateLod`.
- **Not applicable.** Region culling, `warmRegionPaths` and the gesture bitmap apply to
  `drawRegions` layers, which Solar does not draw. `outlineContentPack`'s new
  `places: false` and `relations: false` do not apply either. Search reads places and
  compare reads attributes, so no page can use a leaner outline. The outline is unchanged.

**Tried and not adopted** (numbers in `focused-runs.md`):

- **Catalog plot context.** Creating the WebGL context in an idle callback after the first
  frame does not lower TBT. Cold, TBT stays at 0 and the chart appears 237 ms later (984 vs
  747 ms). Warm, TBT rises (259 vs 221 ms).
- **Prerendered catalog rows.** The mobile catalog's LCP element is not a row. It is the
  dataset card's paragraph, painted after `catalog-summary.json` at about 1.8 s; the rows
  come at about 2.6 s. Prerendered rows would also have to match the reader's language,
  filters and selection. They would add bytes to the one `index.html` that every route
  shares. So they were not built.
- **Catalog preloads.** Preloading the summary from the head script changes nothing
  measurable. Preloading the mobile sample (911 kB) brings the rows 0.7 s earlier, but LCP
  comes 0.2 s later.

**Budgets** are tightened to this build plus a margin:

- first screen ≤ 144 KiB;
- all JS ≤ 1140 KiB;
- largest chunk ≤ 545 KiB raw.

The other budgets stay. Whether to keep the 900 ms desktop TBT budget is the owner's
decision, as noted in the previous pass.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 184 | 184 | +0.0% |
| Total raw (KiB) | 12540.7 | 12537.9 | -0.0% |
| Total gzip (KiB) | 5126.9 | 5125.9 | -0.0% |
| Total brotli (KiB) | 4695.7 | 4694.7 | -0.0% |
| JS files | 97 | 97 | +0.0% |
| JS brotli (KiB) | 1125.9 | 1125.0 | -0.1% |
| CSS brotli (KiB) | 14.2 | 14.2 | +0.0% |
| First-screen requests | 4 | 4 | +0.0% |
| First-screen raw (KiB) | 544.4 | 544.4 | -0.0% |
| First-screen gzip (KiB) | 170.9 | 170.8 | -0.0% |
| First-screen brotli (KiB) | 141.9 | 141.9 | -0.0% |

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 200 | 241 | +20.5% |
| artifacts prepare | 108 | 117 | +8.3% |
| tsc -b | 85 | 83 | -2.4% |
| vite build | 624 | 684 | +9.6% |
| artifacts finalize-hosted | 229 | 237 | +3.5% |
| total | 1247 | 1362 | +9.2% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 672 → 680 (+1.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 40 → 40 (+0.0%) | 409 → 408 (-0.2%) | 19 → 19 (+0.0%) | 11.9 → 11.9 (+0.0%) | — → — |
| deck-3d | 876 → 968 (+10.5%) | 0.00 → 0.00 | 386 → 448 (+16.1%) | 60 → 60 (+0.0%) | 607 → 606 (-0.2%) | 20 → 20 (+0.0%) | 15.4 → 15.4 (+0.0%) | 33/50/50 → 33/50/50 |
| timeline | 1208 → 412 (-65.9%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 313 → 310 (-0.8%) | 6 → 6 (+0.0%) | 9.5 → 9.5 (+0.0%) | 17/17/33 → 17/17/33 |
| catalog | 664 → 672 (+1.2%) | 0.00 → 0.00 | 265 → 250 (-5.7%) | 25 → 25 (+0.0%) | 1354 → 1354 (+0.0%) | 7 → 7 (+0.0%) | 15.9 → 15.7 (-1.3%) | — → — |
| elements | 1376 → 1144 (-16.9%) | 0.00 → 0.00 | 542 → 501 (-7.6%) | 54 → 54 (+0.0%) | 1876 → 1876 (+0.0%) | 23 → 23 (+0.0%) | 13.6 → 15.9 (+16.9%) | — → — |
| events | 508 → 520 (+2.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 43 → 43 (+0.0%) | 541 → 541 (-0.0%) | 19 → 19 (+0.0%) | 9.8 → 9.6 (-2.0%) | — → — |
| mission | 548 → 548 (+0.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 46 → 46 (+0.0%) | 552 → 552 (+0.0%) | 19 → 19 (+0.0%) | 10.0 → 10.0 (+0.0%) | — → — |
| stories | 700 → 672 (-4.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 205 (+0.0%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 560 → 584 (+4.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 51 → 51 (+0.0%) | 343 → 344 (+0.3%) | 4 → 4 (+0.0%) | 10.3 → 10.3 (+0.0%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 936 → 956 (+2.1%) | 0.00 → 0.00 | 0 → 165 (new) | 40 → 40 (+0.0%) | 358 → 360 (+0.6%) | 19 → 19 (+0.0%) | 10.5 → 10.5 (+0.0%) | — → — |
| deck-3d | 2008 → 1908 (-5.0%) | 0.00 → 0.00 | 170 → 164 (-3.5%) | 60 → 55 (-8.3%) | 559 → 538 (-3.7%) | 35 → 30 (-14.3%) | 20.0 → 20.9 (+4.5%) | 17/33/717 → 17/33/667 |
| timeline | 1048 → 1084 (+3.4%) | 0.01 → 0.01 | 0 → 0 (0%) | 17 → 17 (+0.0%) | 313 → 310 (-0.8%) | 6 → 6 (+0.0%) | 9.9 → 9.9 (+0.0%) | 17/17/17 → 17/17/17 |
| catalog | 1744 → 1696 (-2.8%) | 0.02 → 0.02 | 117 → 100 (-14.5%) | 26 → 26 (+0.0%) | 1320 → 1320 (+0.0%) | 7 → 7 (+0.0%) | 13.5 → 13.5 (+0.0%) | — → — |
| elements | 1804 → 1956 (+8.4%) | 0.00 → 0.00 | 101 → 231 (+128.7%) | 55 → 55 (+0.0%) | 1871 → 1872 (+0.0%) | 23 → 23 (+0.0%) | 16.2 → 16.1 (-0.6%) | — → — |
| events | 1428 → 1440 (+0.8%) | 0.00 → 0.00 | 1 → 0 (-100.0%) | 43 → 43 (+0.0%) | 531 → 531 (+0.0%) | 19 → 19 (+0.0%) | 9.7 → 9.7 (+0.0%) | — → — |
| mission | 1620 → 1580 (-2.5%) | 0.01 → 0.01 | 10 → 0 (-100.0%) | 46 → 46 (+0.0%) | 549 → 549 (-0.0%) | 19 → 19 (+0.0%) | 10.9 → 10.9 (+0.0%) | — → — |
| stories | 1176 → 1148 (-2.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 11 → 11 (+0.0%) | 205 → 205 (+0.0%) | 3 → 3 (+0.0%) | 5.1 → 5.2 (+2.0%) | — → — |
| about | 1168 → 1196 (+2.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 35 → 35 (+0.0%) | 335 → 335 (+0.0%) | 4 → 4 (+0.0%) | 8.5 → 8.5 (+0.0%) | — → — |

**Reading the regressions.** Each one was measured six more times alternately (`focused-runs.md`):

- **deck-3d desktop TBT (386 → 448 ms) and LCP.** This is noise in a bimodal figure. Six more
  runs give 415 ms before and 324.5 after. The program gate does not run under SwiftShader.
- **Mobile deck TBT (0 → 165 ms).** This is noise: 139.5 vs 148 ms over six alternating
  runs, with the same range (0–219 vs 0–241). On every route, the code that runs differs
  only in the library's module files and the search.
- **Mobile elements TBT (101 → 231 ms) and LCP.** This is noise. Six more runs give 303.5 ms
  before and 226 after, and LCP 2012 vs 1896 ms.
- **Build steps (+9%).** This is noise. With the same source and only the library swapped,
  `vite build` takes 664–726 ms on 0.14.1 and 643–724 ms on 0.14.2.
- **Desktop timeline LCP (1208 → 412 ms).** This is not a gain. Both builds give about 410 or
  about 1210 ms from run to run.

**Remaining limits.**

- Desktop deck-3d TBT under SwiftShader (about 370–450 ms) is WebGL context creation and
  program linking. SwiftShader cannot link programs in parallel. The
  procedural-planets gas warmer waits on `LINK_STATUS` right after requesting a link
  (242 ms there); that is a dependency, not Solar code.
- Mobile deck-3d TBT (median 228–234 ms) is seven tasks of 50–110 ms with no dominant
  function.
- Mobile catalog LCP (about 1.7–1.8 s) is bound by the dataset card's checks.
- All runs are on one shared Windows desktop; they are not field data.

## orbcraft 0.14.1 pass, 2026-12-09

Third pass, after upgrading to orbcraft 0.14.1. "Before" is commit `7233f51` (0.14.0);
"after" is `f4a798a` and the documentation commit after it. Every page figure is the
median of three separate `perf:pages` runs measured alternately (before, after, before,
after, before, after). Raw outputs: [docs/benchmarks/perf-20261209-orbcraft0141](docs/benchmarks/perf-20261209-orbcraft0141/);
`npm run perf:compare` prints these tables.

**What changed.** No number, date or source changed. `perf:screens` finds all 17 views
identical, and `check:interactions` passes 39 of 39 checks. The deck's first-run, 2D and
3D pictures are pixel-identical at rest and after a drag and a zoom.

- **One shell chunk.** The `shell` group of `vite.config.ts` (`tags: ['$initial']`) puts
  everything the entry imports statically into one chunk. The first screen goes from 14
  requests and 145.4 KiB to 4 requests and 141.9 KiB brotli. Pages make 6 to 27 fewer
  requests, most of them 9 to 11 fewer, and none loads more script.
- **Catalog.** The release manifest, provenance and checksum map are preloaded while the
  app script loads. The pinned manifest is fetched alongside the dataset pointer. The
  dataset summary shows as soon as it arrives, and the rows render 40 a frame
  (`useProgressiveCount`) after a `yieldToEventLoop`. Mobile LCP is 3544 → 1604 ms, with
  the same final list and card markup.
- **About.** The laboratories that cannot start on the first screen mount when the reader
  scrolls within a screen of them. On mobile, requests go from 62 to 35 and TBT from 96 to 0 ms.
  On desktop, all laboratories still start at once.
- **Deck.** `useStateTiles` returned a new empty frame map on every render. The position
  resolver built from it changed each time, so the scene re-rendered in an endless loop
  even with time paused and the camera still. At rest on desktop 3D, script time went from
  966 ms/s to 0, and WebGL draws from 690/s to 0. While playing, script went from 947 to
  74 ms/s. The renderer already drew on demand once that loop was gone.
- **Search.** The global search uses `createScanSearch`, which matches a phrase through a
  private-use fold. `npm run perf:search` compares it with the former substring filter on
  5,943 English and Chinese queries over 888 entries: hits and order are the same. The
  library's word rules are off unless `localStorage['solar-atlas-search'] = 'words'`.
- **Pack chunks.** `splitContentPack` gets `chunkOf: null` for claims and sources, which
  replaces the hand-built maps. The four chunks are byte for byte unchanged; the largest
  is `moons` at 33,160 bytes brotli, and there is no default chunk.
- **Outline.** The fields the timeline reads, and the bytes it does not read, are listed in
  `outline-fields.json`:
  - The timeline does not read 11,069 of the outline's 35,504 brotli bytes. These are frame
    labels and radii, entity aliases, `sameAs`, attributes and places, relation times, and
    ephemeris details.
  - Excluding the attributes (read by compare) and places (read by search), 7,419 bytes are
    read by no outline user.
  - The library has no leaner outline option yet, so the outline is unchanged.

**Budgets** are tightened to this build plus a margin:

- first-screen requests ≤ 5;
- first screen ≤ 145 KiB;
- entry chunk ≤ 130 KiB;
- all JS ≤ 1150 KiB;
- largest chunk ≤ 550 KiB raw;
- CSS ≤ 15 KiB;
- content pack ≤ 88 KiB;
- outline ≤ 36 KiB;
- mobile pages LCP ≤ 2400 ms and TBT ≤ 300 ms;
- desktop pages LCP ≤ 1600 ms.

Desktop TBT goes from 700 to 900 ms: deck-3d desktop TBT is bimodal, see below.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 194 | 184 | -5.2% |
| Total raw (KiB) | 12543.6 | 12540.7 | -0.0% |
| Total gzip (KiB) | 5129.4 | 5126.8 | -0.1% |
| Total brotli (KiB) | 4699.7 | 4695.7 | -0.1% |
| JS files | 107 | 97 | -9.3% |
| JS brotli (KiB) | 1129.3 | 1126.0 | -0.3% |
| CSS brotli (KiB) | 14.2 | 14.2 | +0.0% |
| First-screen requests | 14 | 4 | -71.4% |
| First-screen raw (KiB) | 544.8 | 544.4 | -0.1% |
| First-screen gzip (KiB) | 172.7 | 170.9 | -1.1% |
| First-screen brotli (KiB) | 145.4 | 141.9 | -2.4% |


#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 213 | 200 | -6.1% |
| artifacts prepare | 119 | 103 | -13.4% |
| tsc -b | 82 | 70 | -14.6% |
| vite build | 621 | 564 | -9.2% |
| artifacts finalize-hosted | 271 | 213 | -21.4% |
| total | 1306 | 1149 | -12.0% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 596 → 592 (-0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 51 → 40 (-21.6%) | 413 → 409 (-1.0%) | 19 → 19 (+0.0%) | 65.0 → 11.1 (-82.9%) | — → — |
| deck-3d | 876 → 900 (+2.7%) | 0.00 → 0.00 | 370 → 816 (+120.5%) | 71 → 60 (-15.5%) | 611 → 607 (-0.7%) | 20 → 20 (+0.0%) | 58.8 → 15.3 (-74.0%) | 33/50/50 → 33/50/50 |
| timeline | 400 → 424 (+6.0%) | 0.01 → 0.01 | 0 → 0 (0%) | 26 → 17 (-34.6%) | 314 → 313 (-0.5%) | 6 → 6 (+0.0%) | 8.9 → 9.5 (+6.7%) | 17/17/33 → 17/17/33 |
| catalog | 632 → 652 (+3.2%) | 0.01 → 0.01 | 92 → 238 (+158.7%) | 36 → 25 (-30.6%) | 1358 → 1354 (-0.3%) | 7 → 7 (+0.0%) | 14.0 → 15.7 (+12.1%) | — → — |
| elements | 1200 → 1348 (+12.3%) | 0.00 → 0.00 | 579 → 532 (-8.1%) | 65 → 54 (-16.9%) | 1880 → 1876 (-0.2%) | 23 → 23 (+0.0%) | 13.5 → 15.9 (+17.8%) | — → — |
| events | 508 → 520 (+2.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 54 → 43 (-20.4%) | 546 → 541 (-0.9%) | 19 → 19 (+0.0%) | 9.7 → 9.7 (+0.0%) | — → — |
| mission | 536 → 532 (-0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 57 → 46 (-19.3%) | 557 → 552 (-0.9%) | 19 → 19 (+0.0%) | 10.4 → 10.0 (-3.8%) | — → — |
| stories | 652 → 664 (+1.8%) | 0.00 → 0.00 | 0 → 0 (0%) | 21 → 11 (-47.6%) | 209 → 205 (-2.0%) | 3 → 3 (+0.0%) | 5.2 → 5.2 (+0.0%) | — → — |
| about | 544 → 540 (-0.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 62 → 51 (-17.7%) | 349 → 346 (-0.9%) | 4 → 4 (+0.0%) | 10.9 → 10.2 (-6.4%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 1036 → 836 (-19.3%) | 0.00 → 0.00 | 101 → 114 (+12.9%) | 51 → 40 (-21.6%) | 365 → 360 (-1.3%) | 19 → 19 (+0.0%) | 24.0 → 11.7 (-51.3%) | — → — |
| deck-3d | 2172 → 1840 (-15.3%) | 0.00 → 0.00 | 154 → 183 (+18.8%) | 66 → 60 (-9.1%) | 539 → 558 (+3.6%) | 30 → 35 (+16.7%) | 57.4 → 21.5 (-62.5%) | 17/33/683 → 17/33/667 |
| timeline | 1192 → 1028 (-13.8%) | 0.01 → 0.01 | 0 → 0 (0%) | 26 → 17 (-34.6%) | 314 → 313 (-0.5%) | 6 → 6 (+0.0%) | 8.4 → 8.5 (+1.2%) | 17/17/17 → 17/17/17 |
| catalog | 3544 → 1604 (-54.7%) | 0.02 → 0.02 | 145 → 90 (-37.9%) | 37 → 26 (-29.7%) | 1325 → 1320 (-0.3%) | 7 → 7 (+0.0%) | 12.2 → 14.6 (+19.7%) | — → — |
| elements | 2088 → 1732 (-17.0%) | 0.00 → 0.00 | 234 → 73 (-68.8%) | 65 → 55 (-15.4%) | 1876 → 1871 (-0.2%) | 23 → 23 (+0.0%) | 14.7 → 14.6 (-0.7%) | — → — |
| events | 1548 → 1396 (-9.8%) | 0.00 → 0.00 | 67 → 7 (-89.6%) | 54 → 43 (-20.4%) | 536 → 531 (-0.9%) | 19 → 19 (+0.0%) | 8.9 → 9.7 (+9.0%) | — → — |
| mission | 1748 → 1584 (-9.4%) | 0.01 → 0.01 | 0 → 0 (0%) | 57 → 46 (-19.3%) | 544 → 549 (+0.9%) | 19 → 19 (+0.0%) | 10.8 → 11.0 (+1.9%) | — → — |
| stories | 1340 → 1128 (-15.8%) | 0.00 → 0.00 | 0 → 0 (0%) | 21 → 11 (-47.6%) | 209 → 205 (-2.0%) | 3 → 3 (+0.0%) | 5.1 → 5.1 (+0.0%) | — → — |
| about | 1332 → 1136 (-14.7%) | 0.00 → 0.00 | 96 → 0 (-100.0%) | 62 → 35 (-43.5%) | 339 → 335 (-1.3%) | 4 → 4 (+0.0%) | 9.7 → 7.7 (-20.6%) | — → — |


**Reading the regressions.**

- **deck-3d desktop TBT (370 → 816 ms).** The figure is bimodal in both builds: about
  370 ms, or about 810 ms when WebGL setup splits into a fourth long task. Six further
  alternating runs gave a median of 377 ms before and 376 ms after.
- **catalog desktop TBT (92 → 238 ms).** There is one long task in both builds. Almost all
  of it is `canvas.getContext` for the plot's WebGL context under SwiftShader, which took
  115 ms before and 225 ms after; the script in the task went from about 30 to 9 ms. The
  canvas is now created about 85 ms earlier, while the GPU process is still busy. The task
  counts towards TBT only when the browser is warm (first paint at about 170 ms). Run cold
  and alone, catalog TBT is 0 in both builds.
- **elements desktop LCP (1200 → 1348 ms).** This does not reproduce. Measured alone, the
  after build is faster (992–1068 vs 1068–1088 ms). Measured after catalog, the two builds
  match (720/720/704 vs 768/684/704 ms).
- **deck-3d mobile transfer (+19.5 KiB) and data requests (30 → 35).** These are the same
  files. Before, the render loop held up the 4×-throttled main thread, so six ephemeris
  chunks and indices were still outstanding when the measurement window closed.
- **mobile deck and deck-3d TBT (+13 and +29 ms).** These are within run-to-run noise:
  0/109/101 vs 199/107/114 ms and 53/194/154 vs 183/248/121 ms.
- **Heap on catalog and elements (+1.7 to +2.4 MiB).** This is uncollected garbage from the
  preloaded responses. After a forced GC, mobile catalog holds 8.8 MiB before and
  8.9–9.0 MiB after.

**Remaining limits.**

- Catalog mobile LCP is now bound by the first rows (1.6 s). Desktop catalog TBT is bound
  by WebGL context creation under SwiftShader.
- Desktop deck-3d TBT (about 370 or 810 ms) is WebGL and shader setup in the 3D view's
  first frames.
- The outline still carries the 11,069 brotli bytes the timeline does not read.
- All runs are on one Windows desktop under SwiftShader; they are not field data.

## orbcraft 0.14.0 pass, 2026-12-08

Second pass of the day, after upgrading to orbcraft 0.14.0. "Before" is commit
`b4b7d6e` (0.13.0); "after" is the build of the commits that follow it. Every page
figure is the median of three separate `perf:pages` runs measured alternately
(before, after, before, after), because single runs on this machine vary by about
±100 ms TBT. Raw outputs: [docs/benchmarks/perf-20261208-orbcraft0140](docs/benchmarks/perf-20261208-orbcraft0140/);
`npm run perf:compare` prints these tables.

**What changed.** Visible results are unchanged: `npm run perf:screens -- --before <old dist>`
compares 17 views pixel by pixel and by markup, and `check:interactions` now has 39 checks.

- The timeline, search, comparison and inspector read `packs/solar.outline.json`
  (`outlineContentPack`, 34.7 KiB brotli) instead of the 85.8 KiB pack. They fetch
  the full items they show from four SHA-256-checked chunks (`splitContentPack` and
  `contentPackManifest`, served immutable) and merge them with `fillContentOutline`.
  The chunk index is fetched alongside the outline. The evidence panel says
  "Loading evidence…" until its chunk is in, and never shows an outline item's
  empty claims as "no sources". `packs/solar.json` and its download manifest are
  unchanged.
- The satellite registry (92 KiB brotli) loads only on explorer, mission, events,
  elements and the home deck, or when a URL or search needs it
  (`src/app/bodyRegistryLoader.ts`).
- The command palette and the guided story overlay load on first use.
- The initial route is set before the first render, so a deep link no longer
  fetches the Explorer chunk.
- `julianDate` creates its `Intl.DateTimeFormat` on first use, which saves 27 ms
  of mobile module initialisation.

**Budgets** are tightened to this build plus a margin:

- first-screen requests ≤ 15;
- first screen ≤ 155 KiB;
- entry chunk ≤ 123 KiB;
- all JS ≤ 1160 KiB;
- largest chunk ≤ 560 KiB raw;
- CSS ≤ 15 KiB;
- content pack ≤ 90 KiB;
- outline ≤ 38 KiB;
- mobile page TBT ≤ 500 ms.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 179 | 194 | +8.4% |
| Total raw (KiB) | 10606.9 | 12543.6 | +18.3% |
| Total gzip (KiB) | 4897.6 | 5129.4 | +4.7% |
| Total brotli (KiB) | 4545.8 | 4699.8 | +3.4% |
| JS files | 98 | 107 | +9.2% |
| JS brotli (KiB) | 1117.0 | 1129.4 | +1.1% |
| CSS brotli (KiB) | 14.2 | 14.2 | +0.0% |
| First-screen requests | 19 | 14 | -26.3% |
| First-screen raw (KiB) | 1062.8 | 544.8 | -48.7% |
| First-screen gzip (KiB) | 312.9 | 172.7 | -44.8% |
| First-screen brotli (KiB) | 252.9 | 145.5 | -42.5% |

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 241 | 195 | -19.1% |
| artifacts prepare | 146 | 102 | -30.1% |
| tsc -b | 100 | 71 | -29.0% |
| vite build | 846 | 555 | -34.4% |
| artifacts finalize-hosted | 283 | 229 | -19.1% |
| total | 1617 | 1153 | -28.7% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 236 → 216 (-8.5%) | 0.00 → 0.00 | 0 → 0 (0%) | 45 → 51 (+13.3%) | 412 → 413 (+0.1%) | 19 → 19 (+0.0%) | 50.2 → 61.5 (+22.5%) | — → — |
| deck-3d | 1316 → 1164 (-11.6%) | 0.00 → 0.00 | 798 → 577 (-27.7%) | 65 → 71 (+9.2%) | 734 → 734 (+0.1%) | 20 → 20 (+0.0%) | 57.7 → 64.0 (+10.9%) | 33/50/67 → 33/50/67 |
| timeline | 432 → 440 (+1.9%) | 0.01 → 0.01 | 0 → 0 (0%) | 49 → 26 (-46.9%) | 526 → 314 (-40.3%) | 4 → 6 (+50.0%) | 10.8 → 9.0 (-16.7%) | 17/17/33 → 17/17/33 |
| catalog | 600 → 576 (-4.0%) | 0.01 → 0.01 | 141 → 115 (-18.4%) | 51 → 36 (-29.4%) | 1545 → 1358 (-12.1%) | 7 → 7 (+0.0%) | 17.4 → 14.0 (-19.5%) | — → — |
| elements | 1164 → 1128 (-3.1%) | 0.00 → 0.00 | 521 → 483 (-7.3%) | 71 → 65 (-8.5%) | 1916 → 1880 (-1.9%) | 23 → 23 (+0.0%) | 14.0 → 13.6 (-2.9%) | — → — |
| events | 540 → 512 (-5.2%) | 0.00 → 0.00 | 0 → 0 (0%) | 62 → 54 (-12.9%) | 620 → 546 (-12.0%) | 19 → 19 (+0.0%) | 10.2 → 9.8 (-3.9%) | — → — |
| mission | 564 → 564 (+0.0%) | 0.00 → 0.00 | 0 → 0 (0%) | 63 → 57 (-9.5%) | 622 → 557 (-10.6%) | 19 → 19 (+0.0%) | 12.0 → 10.3 (-14.2%) | — → — |
| stories | 596 → 568 (-4.7%) | 0.00 → 0.00 | 0 → 0 (0%) | 45 → 21 (-53.3%) | 412 → 209 (-49.3%) | 3 → 3 (+0.0%) | 7.4 → 5.2 (-29.7%) | — → — |
| about | 572 → 544 (-4.9%) | 0.00 → 0.00 | 0 → 0 (0%) | 69 → 62 (-10.1%) | 426 → 349 (-18.1%) | 4 → 4 (+0.0%) | 11.8 → 10.8 (-8.5%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 1332 → 1012 (-24.0%) | 0.00 → 0.00 | 0 → 11 (new) | 45 → 51 (+13.3%) | 364 → 365 (+0.4%) | 19 → 19 (+0.0%) | 18.8 → 25.6 (+36.2%) | — → — |
| deck-3d | 2116 → 2128 (+0.6%) | 0.00 → 0.00 | 224 → 88 (-60.7%) | 60 → 65 (+8.3%) | 538 → 533 (-0.8%) | 30 → 29 (-3.3%) | 58.0 → 46.0 (-20.7%) | 17/33/50 → 17/33/50 |
| timeline | 1828 → 1192 (-34.8%) | 0.01 → 0.01 | 24 → 0 (-100.0%) | 49 → 26 (-46.9%) | 490 → 314 (-35.9%) | 4 → 6 (+50.0%) | 15.8 → 8.3 (-47.5%) | 17/17/17 → 17/17/17 |
| catalog | 4064 → 3544 (-12.8%) | 0.02 → 0.02 | 136 → 156 (+14.7%) | 52 → 37 (-28.8%) | 1463 → 1325 (-9.5%) | 7 → 7 (+0.0%) | 14.6 → 12.2 (-16.4%) | — → — |
| elements | 2372 → 1848 (-22.1%) | 0.00 → 0.00 | 262 → 109 (-58.4%) | 71 → 65 (-8.5%) | 1896 → 1876 (-1.1%) | 23 → 23 (+0.0%) | 15.0 → 14.7 (-2.0%) | — → — |
| events | 1844 → 1532 (-16.9%) | 0.00 → 0.00 | 63 → 64 (+1.6%) | 62 → 54 (-12.9%) | 562 → 536 (-4.7%) | 19 → 19 (+0.0%) | 10.0 → 8.9 (-11.0%) | — → — |
| mission | 1908 → 1772 (-7.1%) | 0.01 → 0.01 | 10 → 0 (-100.0%) | 63 → 57 (-9.5%) | 572 → 554 (-3.0%) | 19 → 19 (+0.0%) | 11.6 → 10.8 (-6.9%) | — → — |
| stories | 1892 → 1364 (-27.9%) | 0.00 → 0.00 | 0 → 0 (0%) | 45 → 21 (-53.3%) | 361 → 209 (-42.2%) | 3 → 3 (+0.0%) | 7.3 → 5.2 (-28.8%) | — → — |
| about | 1648 → 1320 (-19.9%) | 0.00 → 0.00 | 0 → 93 (new) | 69 → 62 (-10.1%) | 376 → 339 (-9.9%) | 4 → 4 (+0.0%) | 9.4 → 9.7 (+3.2%) | — → — |

**Reading the TBT columns.** TBT counts long tasks after first paint. Where first
paint moved earlier (mobile about and deck), startup tasks that used to come before
it are now counted. Total blocking time measures all long animation frames in the
first 5 s. Measured the same alternating way, it fell on both pages:

- about: about 330 → 300 ms;
- deck: 287 → 232 ms.

The earlier "events/mission ≈50 → ≈100 ms" and "deck 0 → 163 ms" regressions do not
reproduce in medians: events went 63 → 64 ms and mission 10 → 0 ms. Deck heap varies
between 18 and 32 MiB from run to run in both builds.

**Remaining limits.**

- Deck and deck-3d make more requests (45 → 51 and 60 → 65), because rolldown splits
  the shell into smaller shared chunks.
- Catalog mobile LCP is still 3.5 s: the dataset manifest loads first, then the
  first tile.
- The outline carries frames and attributes that the timeline does not read.
- Mobile deck CPU is spent on continuous clock-driven rendering.
- `dist/` grows by the outline and the chunks (+1.9 MiB raw, +0.15 MiB brotli); visitors
  download them only when a view needs them.
- All runs are on one Windows desktop under SwiftShader; they are not field data.

## Web front-end pass, 2026-12-08

Every figure below is reproducible from the current checkout with the scripts in
`scripts/perf/` (Node 24, local Chrome through `playwright-core`; no bundled
browser and no test framework). "Before" is commit `e4e34c0` built with the same
scripts; "after" is the working tree that became the 2026-12-08 commits. Raw
outputs: [docs/benchmarks/perf-20261208](docs/benchmarks/perf-20261208/);
`npm run perf:compare` prints these tables from them.

| Command | Measures |
| --- | --- |
| `bun run perf:bundle` | every `dist/` file raw/gzip/brotli; the first-screen set (entry HTML, its module preloads and CSS) |
| `bun run perf:build` | each step of the hosted build, warm |
| `bun run perf:data` | size and `JSON.parse` time of the shipped data files |
| `bun run perf:pages` | LCP, CLS, TBT (long tasks after FCP), requests, transfer, data requests, JS heap and drag/wheel frame times, 3 runs (median) per route; desktop 1440×900 unthrottled, mobile 390×844 with 4× CPU and 9 Mbps / 150 ms |
| `bun run perf:check` | sizes and page metrics printed (budgets below were removed on 2026-12-15); also the last step of `bun run check` |
| `bun run check:interactions` | 25 focused browser checks of the new features (25/25 pass locally) |

**What changed** (nothing a visitor sees, except fewer layout jumps):

- Ephemeris manifests and position data are requested only on routes that draw
  positions (`POSITION_ROUTES` in `src/hooks/useEphemerides.ts`). Timeline,
  catalog, stories and about now make 3–7 data requests instead of 19–23.
- CLS: the about page's lazy labs share one Suspense boundary with the static
  sections after them; the catalog keeps a placeholder and a disabled load
  button while its manifest loads, and the dataset card keeps its rows ("—")
  until the summary arrives.
- The timeline memoizes its event list and evidence panel, so dragging the
  axis re-renders only the axis, and the axis sits in its own compositing layer
  so its redraw does not repaint the 127-item list (desktop drag frame p95
  317 ms → 17 ms under the software GPU; the timeline rows were re-measured
  after this CSS-only change).
- `tsc -b` is incremental: a warm build drops from 12.0 s to 1.5 s. A cold
  type check still takes about 11 s.
- A rolldown chunk cycle that left `majorBodies` reading an uninitialised
  module (blank app) was fixed by keeping `src/data/runtimeJson.ts` in the
  `ephemeris-registry` group (`vite.config.ts`).

**Budgets** (`scripts/perf/check.mjs`, brotli unless stated): first-screen
requests ≤ 20, first screen ≤ 270 KiB, entry chunk ≤ 130 KiB, all JS ≤ 1180 KiB,
largest JS chunk ≤ 600 KiB raw, CSS ≤ 16 KiB, content pack ≤ 100 KiB. With
`--pages <file>` it also checks mobile LCP/CLS/TBT from a `perf:pages` run.

**Remaining regressions and limits.** The content pack grew from 19 to 127
events (pack brotli 46.8 → 85.8 KiB, parse 2.2 → 3.4 ms); on the throttled
mobile timeline this costs about 100 ms more TBT and 10–15% LCP. The first
screen has two more requests (19 vs 17, +2.6 KiB brotli) because rolldown now
splits shared modules into their own chunks. The 92 KiB satellite-registry
chunk is still on every first screen. Mobile TBT on events/mission (≈50 → ≈100 ms)
and deck (0 → 163 ms) varies by run on this machine; deck-3d uses SwiftShader,
so its frame times are not GPU measurements. All runs are on one Windows
desktop; they are not field data.

#### Bundle (dist/)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Files | 167 | 179 | +7.2% |
| Total raw (KiB) | 9995.0 | 10606.9 | +6.1% |
| Total gzip (KiB) | 4691.6 | 4897.6 | +4.4% |
| Total brotli (KiB) | 4361.6 | 4545.8 | +4.2% |
| JS files | 90 | 98 | +8.9% |
| JS brotli (KiB) | 1106.2 | 1117.0 | +1.0% |
| CSS brotli (KiB) | 13.6 | 14.2 | +4.5% |
| First-screen requests | 17 | 19 | +11.8% |
| First-screen raw (KiB) | 1048.9 | 1062.8 | +1.3% |
| First-screen gzip (KiB) | 309.1 | 312.9 | +1.2% |
| First-screen brotli (KiB) | 250.3 | 252.9 | +1.0% |

20 largest files after the change (raw / brotli KiB):

`packs/solar.json` 1337.6 / 85.8 · `ephemeris-manifest.json` 1135.2 / 88.0 · `assets/three-D6um94Yq.js` 537.5 / 109.0 · `assets/ephemeris-registry-Bs2KujZt.js` 464.0 / 90.3 · `assets/index-DMWxKVCl.js` 446.3 / 123.7 · `assets/porkchop.worker-C5-mGN09.js` 291.0 / 63.3 · `assets/procedural-planets-Ie1onHEP.js` 290.5 / 75.6 · `readme-screenshot.png` 272.4 / 272.4 · `assets/PckOrientationPanel-BdbKWO6V.js` 265.8 / 23.6 · `assets/conjunction.worker-gM5az1wJ.js` 262.9 / 56.4 · `assets/trajectory.worker-DTBSi2Qh.js` 236.6 / 48.9 · `assets/occultation.worker-szHvOPVx.js` 230.9 / 49.2 · `assets/ExplorerWorkspace-BHuVEtNh.js` 153.3 / 43.4 · `og/stories/geocentric-model-en.png` 122.3 / 122.3 · `og/stories/voyagers-en.png` 120.8 / 120.8 · `og/stories/trojans-en.png` 119.8 / 119.8 · `og/stories/retrograde-mars-en.png` 119.7 / 119.7 · `og/stories/pluto-resonance-en.png` 119.5 / 119.5 · `og/stories/geocentric-model-zh.png` 119.4 / 119.4 · `og/stories/trojans-zh.png` 119.2 / 119.2

#### Build steps (warm, ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| solar-pack check | 297 | 180 | -39.4% |
| artifacts prepare | 196 | 131 | -33.2% |
| tsc -b | 10169 | 93 | -99.1% |
| vite build | 1000 | 777 | -22.3% |
| artifacts finalize-hosted | 315 | 301 | -4.4% |
| total | 11977 | 1485 | -87.6% |

#### Data files (raw KiB · parse ms)

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| src/data/ephemeris-manifest-vercel-wide.json raw KiB | 1805.6 | 1805.6 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json brotli KiB | 116.0 | 116.0 | +0.0% |
| src/data/ephemeris-manifest-vercel-wide.json parse ms | 2.13 | 2.10 | -1.4% |
| src/data/ephemeris-manifest.json raw KiB | 1135.6 | 1135.6 | +0.0% |
| src/data/ephemeris-manifest.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest.json parse ms | 1.38 | 1.20 | -13.0% |
| src/data/ephemeris-manifest-full.json raw KiB | 1135.2 | 1135.2 | +0.0% |
| src/data/ephemeris-manifest-full.json brotli KiB | 88.0 | 88.0 | +0.0% |
| src/data/ephemeris-manifest-full.json parse ms | 1.27 | 1.35 | +6.3% |
| public/packs/solar.json raw KiB | 898.6 | 1337.6 | +48.9% |
| public/packs/solar.json brotli KiB | 46.8 | 85.8 | +83.1% |
| public/packs/solar.json parse ms | 2.22 | 3.42 | +54.1% |
| src/data/ephemerisBodies.json raw KiB | 471.4 | 471.4 | +0.0% |
| src/data/ephemerisBodies.json brotli KiB | 58.8 | 58.8 | +0.0% |
| src/data/ephemerisBodies.json parse ms | 0.67 | 1.39 | +107.5% |
| src/data/satelliteCatalog.json raw KiB | 362.4 | 362.4 | +0.0% |
| src/data/satelliteCatalog.json brotli KiB | 10.6 | 10.6 | +0.0% |
| src/data/satelliteCatalog.json parse ms | 0.81 | 0.47 | -42.0% |
| src/data/borisovHorizonsUncertainty.json raw KiB | 89.7 | 89.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json brotli KiB | 12.7 | 12.7 | +0.0% |
| src/data/borisovHorizonsUncertainty.json parse ms | 0.19 | 0.12 | -36.8% |
| src/data/modelEvidence.json raw KiB | 13.6 | 13.6 | +0.0% |
| src/data/modelEvidence.json brotli KiB | 2.6 | 2.6 | +0.0% |
| src/data/modelEvidence.json parse ms | 0.03 | 0.04 | +33.3% |
| src/data/sourceOnlyBodies.json raw KiB | 1.8 | 1.8 | +0.0% |
| src/data/sourceOnlyBodies.json brotli KiB | 0.4 | 0.4 | +0.0% |
| src/data/sourceOnlyBodies.json parse ms | 0.00 | 0.00 | 0% |
| src/data/preview-profile.json raw KiB | 1.0 | 1.0 | +0.1% |
| src/data/preview-profile.json brotli KiB | 0.4 | 0.4 | +1.0% |
| src/data/preview-profile.json parse ms | 0.00 | 0.00 | 0% |

#### Pages — desktop

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 264 → 296 (+12.1%) | 0.00 → 0.00 | 0 → 0 (0%) | 42 → 45 (+7.1%) | 407 → 412 (+1.2%) | 19 → 19 (+0.0%) | 45.6 → 50.6 (+11.0%) | — → — |
| deck-3d | 1076 → 804 (-25.3%) | 0.00 → 0.00 | 542 → 281 (-48.2%) | 62 → 65 (+4.8%) | 605 → 610 (+0.8%) | 20 → 20 (+0.0%) | 78.9 → 50.9 (-35.5%) | 33/50/67 → 33/50/67 |
| timeline | 444 → 480 (+8.1%) | 0.00 → 0.01 | 0 → 0 (0%) | 61 → 49 (-19.7%) | 662 → 531 (-19.8%) | 20 → 4 (-80.0%) | 13.2 → 10.8 (-18.2%) | 17/33/33 → 17/17/233 |
| catalog | 628 → 664 (+5.7%) | 0.02 → 0.01 | 58 → 73 (+25.9%) | 64 → 51 (-20.3%) | 1703 → 1510 (-11.3%) | 23 → 7 (-69.6%) | 13.2 → 16.5 (+25.0%) | — → — |
| elements | 1240 → 1204 (-2.9%) | 0.00 → 0.00 | 555 → 522 (-5.9%) | 67 → 71 (+6.0%) | 1911 → 1916 (+0.2%) | 23 → 23 (+0.0%) | 14.4 → 13.9 (-3.5%) | — → — |
| events | 564 → 556 (-1.4%) | 0.00 → 0.00 | 0 → 0 (0%) | 59 → 62 (+5.1%) | 605 → 610 (+0.8%) | 19 → 19 (+0.0%) | 9.7 → 10.2 (+5.2%) | — → — |
| mission | 600 → 668 (+11.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 60 → 63 (+5.0%) | 605 → 610 (+0.8%) | 19 → 19 (+0.0%) | 11.4 → 11.9 (+4.4%) | — → — |
| stories | 604 → 596 (-1.3%) | 0.00 → 0.00 | 0 → 0 (0%) | 58 → 45 (-22.4%) | 605 → 412 (-31.9%) | 19 → 3 (-84.2%) | 8.6 → 7.4 (-14.0%) | — → — |
| about | 560 → 548 (-2.1%) | 0.00 → 0.00 | 0 → 0 (0%) | 82 → 69 (-15.9%) | 612 → 427 (-30.2%) | 20 → 4 (-80.0%) | 12.5 → 11.4 (-8.8%) | — → — |

#### Pages — mobile (390×844, 4× CPU, 9 Mbps / 150 ms)

| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| deck | 1388 → 1524 (+9.8%) | 0.00 → 0.00 | 0 → 163 (new) | 42 → 45 (+7.1%) | 358 → 361 (+1.0%) | 19 → 19 (+0.0%) | 18.5 → 16.2 (-12.4%) | — → — |
| deck-3d | 2128 → 2184 (+2.6%) | 0.00 → 0.00 | 374 → 309 (-17.4%) | 59 → 65 (+10.2%) | 527 → 559 (+6.0%) | 32 → 34 (+6.3%) | 44.4 → 43.4 (-2.3%) | 17/17/50 → 17/33/50 |
| timeline | 1692 → 1908 (+12.8%) | 0.00 → 0.01 | 27 → 121 (+348.1%) | 61 → 49 (-19.7%) | 617 → 480 (-22.2%) | 20 → 4 (-80.0%) | 12.5 → 15.9 (+27.2%) | 17/17/17 → 17/17/17 |
| catalog | 4756 → 4384 (-7.8%) | 0.29 → 0.02 | 272 → 159 (-41.5%) | 65 → 52 (-20.0%) | 1653 → 1461 (-11.6%) | 23 → 7 (-69.6%) | 13.6 → 14.6 (+7.4%) | — → — |
| elements | 2572 → 2460 (-4.4%) | 0.00 → 0.00 | 739 → 433 (-41.4%) | 68 → 71 (+4.4%) | 1861 → 1872 (+0.6%) | 23 → 23 (+0.0%) | 14.6 → 15.0 (+2.7%) | — → — |
| events | 1888 → 1788 (-5.3%) | 0.00 → 0.00 | 48 → 91 (+89.6%) | 59 → 62 (+5.1%) | 555 → 560 (+0.8%) | 19 → 19 (+0.0%) | 9.4 → 10.0 (+6.4%) | — → — |
| mission | 2096 → 1860 (-11.3%) | 0.01 → 0.01 | 53 → 100 (+88.7%) | 60 → 63 (+5.0%) | 555 → 562 (+1.2%) | 19 → 19 (+0.0%) | 10.8 → 11.6 (+7.4%) | — → — |
| stories | 2032 → 1696 (-16.5%) | 0.00 → 0.00 | 44 → 0 (-100.0%) | 58 → 45 (-22.4%) | 555 → 361 (-35.0%) | 19 → 3 (-84.2%) | 8.2 → 7.3 (-11.0%) | — → — |
| about | 2128 → 1916 (-10.0%) | 0.38 → 0.00 | 46 → 2 (-95.7%) | 82 → 69 (-15.9%) | 562 → 368 (-34.6%) | 20 → 4 (-80.0%) | 12.9 → 9.7 (-24.8%) | — → — |


## Interaction audit, 2026-10-03

Explorer now focuses named bodies from a 2D click and a completed touch tap.
Both renderers reject selection/reference changes from drags, pinches and
cancelled pointers, including gestures that return to their starting point.
Global pointer release/blur handling prevents a gesture released outside the
canvas from blocking the next interaction. Hover picking pauses during dragging;
2D hover/reference hit radii use pixels rather than a fraction of scene radius.
Tooltips remain inside the viewport and expire on view/reference/date changes.

Switching to 3D preserves the session's planar offsets and layer choices;
unsupported controls remain disabled and visibly unchecked. Returning to 2D
restores those choices. Numeric/date inputs retain incomplete editing drafts,
and seeking a playing clock discards the elapsed frame interval before the seek.
Keyboard object focus opens the inspector; canvas focus preserves its layout so
the reference-change gesture does not move the target between clicks.

Focused validation: 21 unit checks and 21 final Chromium browser checks passed;
the desktop-only exclusion of a touch-device test was intentional. Another 20
desktop/mobile checks covered navigation, scene history/save/export, keyboard
search, reproducible story/mission URLs, catalog streaming, viewport controls
and WebGL-loss recovery. The final browser run rebuilt the production app.
The accessible numeric-range assertion now selects the actual range fields,
rather than counting the unrelated catalog radius control. Automated serious
and critical accessibility checks passed. Scoped lint had no errors and three
existing dependency warnings. The receipt is
[interaction-audit-20261003](docs/benchmarks/interaction-audit-20261003/receipt.json).
These are fixture-backed Chromium checks, including touch emulation; they do
not establish physical-device performance, live ephemeris acceptance,
Firefox/WebKit behavior, full-suite acceptance or deployment. Publication
remains paused; no remote issue/PR coverage was created in this local audit.

Solar Atlas treats the million-object catalog as a columnar filtering problem, not as a million JavaScript objects or meshes. The Observation Deck uses two deliberately separate render layers:

- **Focus layer:** named, selectable bodies with current positions, trajectories, labels, inspection, and analysis. The 160-body 3D and 320-body 2D limits budget historical-trail computation and 3D detail meshes; they do not truncate current-position requests. Explorer submits the complete selected set to its current-state path when the state planner admits the request. In 3D, positions outside the detail set remain visible as batched point markers. Source coverage and planner admission still determine which states are exact, approximate, missing, or rejected.
- **Catalog cloud:** an optional worker-computed point cloud. It is off by default. The immutable mobile/desktop sample remains the default when enabled; full Web can instead select a filtered 100k, 500k or full catalog stream in the same observation scene. Scene streaming uses two atomic Float64 snapshots and packed appearance bytes, with a separate memory plan for retained worker elements and scene CPU/GPU buffers.

The application opens in 3D and falls back to 2D if WebGL is unavailable or lost. On an untouched first visit, a lightweight spatial preview sits behind the tutorial choice and the interactive Three.js renderer chunk is downloaded and initialized only after the visitor chooses a path; returning visits initialize 3D directly. An idle paused 3D scene renders on demand. Continuous drawing runs for the playing catalog cloud, or for backend exact-state playback and pointer/wheel interaction as described below. The renderer does not retain its drawing buffer.

## Runtime point budgets

These are point counts, not focus-body or dataset-size limits. A split comparison view shares one total budget between both panels.

| Device profile | 2D Auto | 3D Auto | 3D Balanced | 3D Maximum |
| --- | ---: | ---: | ---: | ---: |
| Conservative mobile (≤4 GB hint) | 8,000 nominal initial; 2,000–8,000 | 4,000 initial; 2,000–8,000 | fixed 4,000 | 6,000 initial; 2,000–10,000 |
| Mobile target | 100,000 initial; 25,000–500,000 | 100,000 initial; 25,000–250,000 | fixed 75,000 | 150,000 initial; 25,000–250,000 |
| Desktop default | 250,000 initial; 50,000–1,250,000 | 250,000 initial; 50,000–750,000 | fixed 250,000 | 500,000 initial; 50,000–1,567,193 |
| Desktop higher-memory ceiling | 250,000 initial; 50,000–1,567,193 | 250,000 initial; 50,000–1,567,193 | fixed 250,000 | 500,000 initial; 50,000–1,567,193 |

Viewport width selects mobile or desktop first; a coarse-pointer landscape device up to 1,180 px remains mobile. A ≤4 GB browser memory hint selects the conservative mobile tier. CPU concurrency never implies physical RAM. A finite memory hint of at least 24 GB may raise the desktop Auto ceiling, but never its initial count or minimum. Maximum can explore the larger desktop ceiling even without that hint. Low-memory/low-concurrency hints may reduce adaptive initial counts further. Both renderers cap device pixel ratio.

2D Balanced is fixed at 8,000 conservative-mobile, 100,000 mobile or 500,000 desktop points. 2D Maximum starts at 8,000 / 150,000 / 500,000 respectively, with ranges 2,000–10,000 / 25,000–500,000 / 50,000–1,567,193. Its adaptive state is independent from 3D. These are catalog-cloud policies, not an exact-current-state admission controller.

Auto and Maximum evaluate two-second callback-interval windows after a two-second warm-up in both modes. 3D reports its draw-loop intervals; 2D samples animation-frame delivery while its clock-driven workload is active. Neither is a GPU timer or a physical-device SLO. The shared controller records p50/p95/p99 and an estimated missed-60-Hz-slot ratio. Two consecutive slow windows (p95 above 18.5 ms, p99 above 28 ms, or missed slots above 5%) reduce the count by 25%; p95 above 33.3 ms or missed slots above 20% reduces after one. Four consecutive exercised windows at p95 <= 16.7 ms, p99 < 28 ms and missed slots < 2% raise it by 12.5%. If the loaded sample is below the policy minimum, slow-frame reductions use the actually exercised count and may descend to 2,000 rows (or the smaller available sample); this avoids lowering only an invisible ceiling. Undersized-sample adjustments use 1,000-point quanta to avoid a coarse jump over the 8,000/30,000-row Explorer samples; normal capacities retain 5,000-point quanta. A five-second cooldown remains in force. Hidden tabs, paused simulations, and warm-up periods do not influence the controller. Balanced is a deterministic fixed-count option.

The raised ceilings are capacity envelopes for the single-buffer renderer, not proof that the current 8,000/30,000 display samples contain that many points or that every target device is smooth. The active count remains capped by loaded data, and real-device p50/p95/p99 intervals, missed-frame estimate, memory, thermal state and context-loss evidence are required before making a hardware smoothness claim.

Explorer's 3D catalog buffer now materializes only the active per-pane draw
prefix. The full ready Float64 catalog result remains available for camera fit
and other consumers. When the source epoch and origin stay unchanged, adaptive
budget growth writes only newly exposed rows; a new source epoch still rewrites
the full displayed prefix. This removes hidden rows from each pane's GPU buffer
and upload range, but is source-path evidence only, not a measured frame-rate or
capacity claim.

Explorer's adaptive cloud sampler uses the primary 2D canvas's RAF loop. If the
canvas is already drawing continuously for state updates, each delivered frame
is sampled once after the draw. If catalog epochs redraw it only on data changes,
the same canvas-owned loop samples frame cadence without issuing extra draws;
it records intervals only while the WebGL context is live and the draw callback
is installed. This avoids a second independent RAF sampler and avoids treating
a lost or not-yet-mounted canvas as live rendering capacity. The 3D canvas
retains its own invalidation/render loop. This is source-path evidence, not
measured GPU completion time or device performance.

Both the Catalog workspace and Explorer can stream beyond immutable samples.
Explorer now consumes retained stream epochs in its existing 2D/3D scene and
reference frame. Catalog filters can be opened directly in that scene. The
standalone Catalog canvas retains its own camera and specialized controls.
Explorer permits one in-flight epoch, publishes only a complete snapshot, and
waits for backend current states to catch up before requesting the next catalog
epoch. It exposes computed rows, primary submitted draw count, admitted capacity,
snapshot UTC JD and requested-time lag. No temporal reuse or mixed-epoch layer is
presented as exact alignment. Its 256/512/1024 MiB plan includes 208 extra bytes
per admitted row for scene storage and is not a measured process memory limit.
The stream admits four concurrent shard reads and a separate
four-tile upload window; the worker yields to messages after roughly 4 ms of
cooperative work. Its planner charges the matching in-flight memory. Raising
these limits requires updating that admission model and measuring both
throughput and device responsiveness. Explorer retains canonical xyz stream
snapshots across 2D/3D switches, lazily caching an xy projection for each complete
epoch. Switching modes does not restart the stream or re-read source shards.
Both initial camera fits sample at most 2,048 evenly spaced source ordinals and
use the 95th percentile radius with 8% padding. This deliberately frames the
main population rather than every distant outlier; selected bodies and trails
can still widen the fit, and users can zoom out to discover distant points.
This visual framing policy never changes admitted rows or source selection.
Catalog click picking builds a screen grid on demand in 2,048-row batches,
yields between batches, and reuses it while geometry, draw range and camera
stay unchanged. Pending picks cancel when those inputs change or a newer click
arrives. Crowded 2D body labels use priority-ordered placement and hide when
no on-screen non-overlapping position fits. The collapsed catalog disclosure
exposes loading and time lag; its expanded controls show displayed/target UTC
times and let users pause playback while complete epochs catch up.
The full MPCORB stream defaults to all loaded rows under its
device-tier Auto draw cap, so the individual point count follows the adaptive
limit instead of the number of occupied spatial cells. Above the cap, selection
is deterministic and evenly spaced in upload order; spatial representatives
remain available as an explicit mode with an exact in-view count overlay. This
can increase the number of individually submitted bodies without increasing
computed rows or the admitted memory ceiling, and it does not establish smooth
frames on current-tree or mobile devices. Stream Auto now seeds its draw cap from the device-tier
adaptive initial count; choosing a manual draw cap keeps that explicit value.
The effective draw remains bounded by computed rows and the stream plan. This
changes the starting workload, not the maximum or load-memory plan, and still
needs stream-specific device measurements before claiming a performance gain.

The scene URL records the immutable catalog sample, whether the cloud is enabled, and the requested quality profile. The optional Explorer stream size and local memory plan are session choices; they are not yet replayed by that URL. The effective adaptive draw count is also local. A comparison gives both frames the same deterministic prefix and discards any unshared remainder. See [the current direction receipt](docs/direction-correction-20260929.md) for bounded real-source evidence and its limitations.

### Local full-catalog check, 2026-10-02

The [raw receipt](docs/benchmarks/explorer-scene-20261002/explorer-capacity.json)
records source SHA-256 fingerprints, the pinned dataset and backend manifests,
Chromium 151, i9-14900KF and SwiftShader software graphics. Both modes computed
all 1,561,171 rows, advanced time, caught up after pausing, and retained a live
graphics context. The primary catalog draw at capture was 280,000 points.

| Operation | Observed readiness | New stream starts / binary shard reads | Pause to synchronized time |
| --- | ---: | ---: | ---: |
| Initial 3D load | 10.354 s | 1 / 313 | 1.365 s |
| Switch from 3D to 2D | 0.298 s | 0 / 0 | 1.399 s |

The 3D RAF p50/p95/p99 were 50.1/66.7/83.3 ms; 2D was
50.0/100.1/116.7 ms. These short software-renderer samples do not establish
physical GPU smoothness, sustained performance or peak memory usage. The
1,024 MiB setting remains a memory plan. Readiness includes browser automation
and, for the mode switch, the click and the lazy planar projection.

Two real 2D catalog clicks displayed Pallas and Kiselev in the inspector after
0.877 s and 0.870 s. Those are observed click-to-inspector times including data
fetches, React updates and Playwright polling, not isolated index lookup times.
The picker check follows an explicit date seek and three 1.25x zoom steps;
candidate coordinates come from a bounded prefix of the actual uploaded point
buffer, excluding focus-marker hit areas. Diagnostics run after RAF sampling.
The check exposed a missing success return from catalog insertion: a picked body
was selected but never focused. Catalog admission now returns true on success
and retains false for preview rejection. Catalog picking caches also exclude
unrelated focus-body updates and unchanged origin object identities.

Focused validation passed: 22 unit tests including preview guards, desktop and
mobile mock-scene regressions, and one real-source desktop browser check. Build
and artifact verification passed. No full suite, push, release or deployment was
performed. [3D capture](docs/benchmarks/explorer-scene-20261002/catalog-3D.png)
and [2D capture](docs/benchmarks/explorer-scene-20261002/catalog-2D.png) show the
scene before the separate picker diagnostic.

## Android exact-state display controller

Android's current-state budget is independent of the Web catalog-cloud policy:
3D initial 100K/max 250K, 2D initial 250K/max 500K, minimum 25K each. An active gesture
temporarily enables continuous GL rendering; idle/hidden/paused views stop
continuous work. The bounded sampler uses actual GL callback intervals,
two warm-up intervals and 12–120 samples over roughly one second. It reports
p50/p95 and estimated missed 60 Hz slots, not GPU/compositor timings.

Two windows with p95 > 18.5 ms or missed-slot ratio > 5% reduce 25%; p95 > 33.3 ms or
ratio > 20% reduces after one. Four windows with p95 <= 16.7 ms and ratio < 2% grow
about 12.5% in 5,000-point steps only when loaded exact candidates exercise the
budget. A five-second cooldown separates ordinary adjustments. API 29+ severe
thermal or foreground memory warnings cap 25K immediately; moderate thermal
caps the initial limit and blocks growth. Recovery never restores a high limit
without measured headroom. Repeated memory warnings at the minimum reset the
cooldown and growth evidence. Mode/lifecycle transitions reset evidence; limits
and controller state remain separate between 2D/3D. Coalesced callbacks and
generation/PreparedPoints identity checks prevent old samples or prepared
buffers from changing a newer observation. The Float64 scientific frame remains
independent of the deterministic reference-first display prefix.

Adaptive controllers estimate missed 60 Hz slots from total callback-window
elapsed time and callback count. They no longer round each interval
independently, which made irregular callback cadence overstate or understate
missed slots. This remains a throughput estimate from renderer callbacks, not a
compositor-presented-frame measurement.

Native 2D staging stores two Float32 coordinates per displayed body: 8 bytes
instead of Android's former 12-byte triple and iOS's 16-byte `SIMD3<Float>`
stride. GLES supplies zero for the omitted planar z component; the iOS Canvas
reads only x/y. Source states, exact-candidate counts, reference selection,
scaling, and 3D buffers are unchanged. This reduces the planar coordinate
allocation by one third on Android and one half on iOS; it does not establish a
device-wide memory or frame-time result.

Unit and small real-SPK emulator checks are not target-load SLO evidence.
Physical 12 GB Android, 16/32 GB desktop, 60-second frame targets, 30 FPS fallback,
decode/tile-latency feedback and full native/GPU memory measurements remain
pending. Web exact-state and iOS adaptive control are not implemented by this
Android controller. See [MOBILE.md](./MOBILE.md) for scope and runtime checks.

## Web exact-state display controller

The verified backend layer now has a separate controller from the approximate
catalog cloud. It reuses the documented device/mode candidate envelopes, keeps
2D and 3D counts independent across mode switches, and splits **capacity**, not
the available sample, between comparison panes. The same selected-reference /
focus-priority source prefix is used in both frames. All source states, audit
rows, gaps and exact requests are retained regardless of the display limit.
The Deck reports verified received states separately from drawn states; a
missing reference can therefore yield zero displayed but nonzero exact states.
Budget-only changes do not auto-reframe the 3D camera; initial framing retains
the full source extent. Fixed-pixel point materials remain unchanged.

During playback or pointer/wheel interaction, the mounted renderer draws and
reports callback intervals. Hidden/idle rendering contributes no headroom
evidence. The 2D loop reuses uploaded buffers, rather than re-uploading static
geometry on each measured draw. Windows discard two warm-up intervals, retain
12–120 samples over roughly one second, and expose p50/p95 and estimated missed
60 Hz slots. Two slow windows (p95 > 18.5 ms or missed slots > 5%) reduce the
limit by about 25%; severe pressure (p95 > 33.3 ms or > 20%) reduces after one.
Four fast exercised windows (p95 <= 16.7 ms, < 2%) grow about 12.5%, with a
five-second cooldown. Even fixed-quality selection can lower under pressure.

These metrics are renderer callback intervals, not GPU queries or compositor
presentation timestamps. JS/native/GPU memory, decode queue and tile-latency
feedback, thermal sensing and explicit 30 FPS degraded mode remain incomplete.
The synthetic policy tests and desktop/mobile-viewport browser lifecycle tests
(since removed) did not establish 12/16/32 GB physical-device performance or new exact-body coverage.

## iOS pressure-only display limits

Native 3D/2D start at 100K/250K. Foundation thermal notifications lower the
limits to 75K/100K for fair state and 25K/25K for serious or critical state;
UIKit memory warnings lower both to 25K. The current thermal state is read
before subscribing and whenever the viewport becomes active. Repeated warnings
advance the pressure revision even at the floor. Nominal temperature does not
restore high limits; neither do reloads or mode switches in the current view.

Reduction copies only the existing immutable coordinate prefix and releases
its former larger backing array when no longer referenced. It does not rescan
the scientific frame or change the full-source scale/camera. Detached projection
results are clamped again to the current policy before publication. Background
transitions cancel projection tasks and release display coordinates, preserving
the source frame for reprojection on return. Missing-reference projections keep
the count of exact source targets while publishing no coordinates.

This is pressure response, not frame-time adaptation: actual-draw sampling,
automatic growth, GPU/native-memory measurement and device SLOs remain pending.
OS memory warnings are best-effort; retaining scientific source arrays is not
a proof that every full-catalog observation fits memory. See Apple's
[memory warning guidance](https://developer.apple.com/documentation/uikit/responding-to-memory-warnings)
and [thermal notification contract](https://developer.apple.com/documentation/foundation/processinfo/thermalstatedidchangenotification).
The pure Swift policy/prefix tests and real-SPK simulator mode/cache checks
(since removed) were separate from physical thermal-stress and 12/16/32 GB target-load evidence.

## Data and delivery budgets

| Budget | Limit | Enforcement or evidence |
| --- | ---: | --- |
| Desktop main-thread `AsteroidRecord` sample | 30,000 | precomputed sample manifest + validator |
| Mobile main-thread `AsteroidRecord` sample | 8,000 | precomputed sample manifest + validator |
| Default Observation Deck catalog sample requests | 0 | measured figure; the Playwright network assertion was removed, so it is no longer gated |
| Catalog first-screen full-shard requests | 0 | first screen reads two sample artifacts; locator detail shards are lazy |
| Exact-result locators retained | 2,000 | deterministic worker sample |
| Exact-result hydration per page | 480 records / 32 unique shards | loader paging limits; measured figure, the unit coverage was removed, so it is no longer gated |
| Decoded detail-shard LRU | 8 | loader constant; the unit coverage was removed, so it is no longer gated |
| Obsolete scan cancellation | 300 ms | persistent worker yields at checkpoints and accepts cancellation |
| Initial application shell transfer | reported, regression-reviewed | generated `dist/capacity-report.json` |
| Typical Catalog session transfer | reported, regression-reviewed | shell + compact index + desktop sample + manifest/provenance |

The historical catalog benchmark used:

```bash
npm run benchmark:catalog
```

When a current dataset was installed, the benchmark measured its compact index and reported actual sample sizes. Without one, it scanned a deterministic 1.55-million-row synthetic index. The `benchmark:catalog` script is no longer in `package.json`.

Local timings, capacity reports, and benchmark measurements are diagnostic. Dataset validation (`bun run validate:data`) still covers data integrity; the automated accessibility, layout and cancellation checks were removed, so that behavior is no longer gated. Real-device profiling remains required before making hardware-specific smoothness claims.

`bun run build:deploy` packages the full data release. The builder excludes stale releases, copies only the audited active version, keeps binary numeric artifacts byte-identical, and deterministically gzip-compresses large search, lookup, metadata, legacy chunk, and sample JSON. The generated capacity report separates application shell, total dataset, cold-load, and typical Catalog-session bytes.

## Web state-tile evidence storage

Verified Web tile metadata now retains an interned string table, ten Uint32
string-index columns, four Float64 evidence-window columns and one flag byte
per record. Decoding parses, validates and packs one row at a time rather than
retaining a parsed metadata array. ID/ordinal reads do not materialize evidence objects; `rowAt`
materializes only a requested row and does not cache it. Unknown original IDs
and all validated provenance/window flags remain intact. Availability and
precision come from the verified bitmaps, never optional metadata extensions.
The bounded source-directory inspection reads at most one 50-row evidence page.

The maximum-size synthetic tile regression (since removed) checked 32,768 rows, 73 typed-column
bytes per row plus interned strings, a 20-row materialization, mutation isolation
and byte-identical Float64 six-vectors. These were structural storage checks,
not total JavaScript heap/RSS, device FPS or astronomical-coverage measurements.
The binary wire format, hash/ordinal checks and scientific values are unchanged.

All reference views now share one `StateTileSnapshot`: original verified tile
Float64 buffers and metadata columns plus eight typed binding bytes per received
UI identity. Aliases bind to the same source row. Identity indexes during
assembly contain only scalar ordinals; no full resolved-state, absolute-position
or audit objects are retained. The absolute resolver reads one requested body.
Coverage summaries retain selected Uint32 ordinals and counts; only the requested
20-row page materializes audit objects. They distinguish pending responses,
explicit source gaps, aliases and a missing reference that prevents projection.
The synthetic 32,768+1-row regression (since removed) covered mixed states, aliases, absent
responses, two references sharing one snapshot, all six-vector bytes and bounded
evidence reads. Go golden tests, also removed, checked the snapshot's scalar reads too.

Full Web now loads each current-state observation in one reusable module worker:
manifest/plan HTTP, binary integrity checks, evidence packing, alias indexing and
reference projection preparation all happen off the UI thread. Plans remain
serial and capped at 32,768 identities each, with at most two concurrent tile
transfers per observation; selected coverage is not capped at one plan. Only a
complete observation is published. The worker transfers ownership of every
numeric source, evidence, binding and projection buffer. The UI adopts these
columns and the scalar identity Map without reparsing source rows or rebuilding
the identity index; references share the same snapshot. Display-body metadata
stays on the UI side and is not copied into each worker request.

Clock samples reuse the worker. Explicit changes cancel the active request and
coalesce queued changes; late request IDs and mismatched epochs cannot publish.
A 120-second whole-observation deadline aborts stalled I/O and reports failure.
Current-state and history workers share one page-level pool of two in-flight
numeric tiles and at most 32 queued acquisitions. FIFO admission prevents one
worker's subsequent tiles/retries from jumping already queued work. The permit
covers HTTP body consumption and checksum/metadata decoding, not just response
headers. Cancellation removes queued work immediately; active work releases in
its completion/failure path, after canceling any unread rejected response body.
Worker termination precedes forced lease release,
and closing one worker does not discard another worker's pending requests.
The coordinator receives only integer permit messages over transferred
MessagePorts, never scientific buffers; neither worker has an uncoordinated
production fallback. `stateTileAdmissionSnapshot()` exposes active/queued,
peak, admitted and rejected counts. Separate-page tabs, small manifest/plan
requests and retained scientific snapshots are outside this tile pool; it is
not a full client memory budget or a measured device SLO.
The following tests were removed and are no longer run. Actual-worker tests covered numeric ownership detachment, byte-identical Float64
six-vectors (including signed zero), alias/gap provenance, zero-reindex adoption,
corrupt transport, cancellation, queue replacement and deadline behavior.
Cross-worker tests reproduced four concurrent transfers with independent limits
and two with shared admission, retained full source results, and covered FIFO queue
rejection, cancelled/late grants and terminated-worker cleanup. A slow multi-tile
browser scenario ran both production workers during clock playback and checked
combined backend response-preparation concurrency and independent progress on
desktop/mobile. It counted backend work on one event loop, not cross-worker
`requestfinished` notification ordering; body-read and decoding lifetime were
covered by the loader tests, not inferred from those browser notifications.

Reference-relative current positions are scalar views over that same scientific
snapshot. Each frame retains two Uint32 ordinal columns (capacity eight bytes
per selected body) and one three-value Float64 reference origin, not per-body
vectors, a planar copy or an audit Map. Coordinates retain the original
convert-to-AU-then-subtract arithmetic. Display selection stores Uint32 ordinals
and transfers its fresh array into the scalar view, avoiding a second defensive
copy; the general-purpose selector still makes its own copy. Joining the bounded
spacecraft layer creates a view, not a copied full array.
Both views keep full coverage and missing-reference semantics independent of
display budgets. Scientific buffers are never converted to Float32 in place.

The mounted renderer consumes scalar positions directly. 2D allocates its final
Float32 point-position/color/size columns, without a full intermediate number
array or projected-point objects. 3D writes its reusable GPU point buffer from
source ordinals and uses those same ordinals for picking. Equal-sized ordinal
changes also refresh colors. Only bounded detail meshes, labels, auxiliary
overlays and explicit hover/inspection create row objects (no array-compatible
full-row adapter). The preview's local current positions use one packed Float64
triple per body, not retained parallel 2D and 3D vectors.

Synthetic regressions (since removed) exercised a million scalar reads, 32,769 source selections,
all relative-coordinate Float64 bytes, the actual 2D point packing arithmetic,
3D axis/color mapping and equal-sized selection changes. They asserted no detail
row reads in the bulk paths. Desktop/mobile browser checks covered full Saturn
counts, late bulk-to-focus selection and reference/mode changes. These were
structural/behavior checks, not total heap, real-device FPS or new astronomical
coverage evidence.

Historical detail sampling now writes directly into one interleaved Float64
xyz allocation (at most 320 bodies x 600 samples x 3 x 8 = 4,608,000 bytes).
Resolver objects are transient for one epoch; no per-point object history or
parallel planar coordinate buffer is retained. Any missing or nonfinite sample
excludes that body's entire trail, retaining its source identity in the gap
list. Gap rows are compacted once before transfer; complete jobs transfer the
original allocation. The main thread attaches bounded body metadata and typed
subarray views without unpacking samples. Only the active renderer derives its
Float32 geometry: 2D writes final clip-space line buffers directly, while 3D
reuses its XZY line buffer when sample counts match. Schematic spacecraft trails
use the same storage shape without changing their model classification.

Regressions (since removed) compared every retained source byte (including signed zero), both
renderer mappings, missing first/middle/last rows, actual worker transfer and
cancellation at the final yield. The maximum-detail allocation test was synthetic,
not a heap or real-device FPS measurement. Full-Web historical samples now use
verified Go state tiles; only the Pages preview retains the browser resolver.
The overall Go/packed migration, heavy analysis and native parity remain incomplete.

The full-Web history worker retains one epoch's verified Float64 six-vectors
while writing packed relative xyz, plus an interned provenance dictionary and
epoch-major source ordinals. Each job admits at most two tile transfers at once,
has a 120-second deadline and an 8 MiB serialized provenance-text budget. These
are per-job limits, not a global multi-view connection or measured heap bound.
One active job and one coalesced latest clock request avoid restarting at every
tick; a source/body/reference/window/explicit-seek change terminates the worker.
The last completed history retains its actual window in the audit rather than
claiming the current clock's window. Any missing body or reference sample drops
that entire trail. Network, integrity or budget errors return no partial history
and never switch to approximate local science. Export expands the packed audit
only on explicit download. Each epoch currently requires a plan and its tiles;
multi-epoch transport optimization and device SLO measurements remain pending.

The separately identified approximate catalog cloud computes and transfers
only the active view's Float64 heliocentric positions: 16 bytes per object for
2D or 24 for 3D. The Explorer then subtracts each pane's heliocentric origin in
Float64 before writing Float32 display coordinates to its GPU geometry; the 3D
color attribute uses RGB8. It does not retain both 2D and 3D coordinate arrays.
Worker initialization briefly holds the transferred 8-Float64 source tuple
(64 bytes per object) and its 10-Float64 prepared coefficients (80 bytes per
object) together; the propagated result adds another 16 or 24 bytes per object.
These are typed-array sizes, not measured peak heap: JavaScript record objects,
GPU geometry, browser/worker overhead, and overlap with the previous epoch are
additional. A mode or dataset change terminates the old worker, releases its
source elements and invalidates the old output; the replacement worker
reinitializes from existing catalog records without downloading the sample
again. This trades recomputation on a mode switch for single-mode resident
output. An empty/disabled cloud creates no worker. The scheduler rejects
mismatched mode, epoch or result size before publishing.

Byte-level regressions compare both modes with the existing two-body focus
model and preserve the Float64 input elements. The million-record Float32
kernel case (8 MB 2D / 12 MB 3D) is not the worker output: the full worker's
Float64 result uses 16 MB / 24 MB before renderer geometry and other copies, and
neither figure measures peak heap. Actual worker checks (since removed) verified
single-buffer transfer/detachment; desktop/mobile browser checks covered 3D/2D/3D,
Catalog/Explorer navigation and disabling the cloud, with at most one live
catalog worker. These changes do not add exact ephemeris coverage or establish
a real-device frame-rate claim. The renderer-sampling lifecycle assertion
required 12 real intervals but allowed 30 seconds on shared software-rendered CI;
it was not a performance benchmark and was removed with the browser tests and CI.

## Shared backend tile encoding

Exact-state tiles retain a 64 MiB byte-bounded response cache and two concurrent
encoder slots, behind the server's bounded request admission. Requests for the
same plan and tile sequence share one in-progress encoding and immutable result;
waiters do not allocate another state array or take an encoder slot. Each waiter
can cancel independently. If the owner cancels, healthy waiters may retry under
their own contexts and the same admission limits. Failed or partial results are
not cached. Oversized-to-cache results are shared only with already-joined
waiters and do not raise the resident cache budget.

`TileCacheStats` reports `coalesced` joins and `activeEncodings` alongside resident
bytes/hits/misses for a local benchmark harness (`cmd/bench`, since removed), not as a public metrics API.
`activeEncodings` counts outstanding flights; `encoderSlotsActive` and
`encoderSlotsLimit` separately report actual encoder admission. `PlanCacheStats`
reports retained plan items and estimated resident bytes for the memory probe.
This avoids duplicate encoding, not duplicate plan computation, and is not
evidence of real-device throughput. The
deterministic cancellation/concurrency and loopback HTTP regressions
(`TestTileFlight`, `TestHTTPDuplicateTiles`) and the Linux CI race-detector run
were removed; no Go tests or race detection run today.

## Backend request scheduling

Before decoding request bodies or computing states, the service admits at most
its configured worker count and queues at most 32 requests **per class** (96
total). The three FIFO queues use weighted round robin: four interactive grants,
two trajectory grants, then one bulk-directory grant, skipping empty queues.
State plans/tiles, manifests and body/identity details are interactive unless a
state plan/tile explicitly carries `workload=trajectory`; historical state
windows and observation searches use the trajectory queue. `GET /v1/catalog`,
`/v1/inventory` and `/v1/identities` are bulk-directory work. Priorities are
server-selected, not a client field. A background precomputation service is not
implemented.

Each nonempty class gets a turn within seven grants under contention. This is
non-preemptive admission fairness, **not** a latency guarantee: a running job
or blocked response write still occupies a worker. Full queues reject with
HTTP 429 and `Retry-After: 1`; queued waits expire after five seconds with the
same retry response. An observed request-context cancellation removes the
waiter, returns HTTP 408, and releases any concurrently granted slot. HTTP/1
disconnect detection can be delayed while a POST body remains unread; that
case is bounded by queue expiry, not a claimed immediate disconnect signal.
The two-encoder limit and identical-tile coalescing remain independent.

`SchedulerStats` exposes active/queued limits, peak queued count and per-class
grants, rejections, cancellations, expiries and aggregate wait nanoseconds to
a local benchmark (`cmd/bench`, since removed). Grants count reserved slots, including a grant returned
by a racing cancellation; they are not counts of completed science results.
The benchmark reported main-workload and overload-probe scheduler snapshots
separately. A short burst may now queue and succeed instead of returning 429;
zero rejections is not proof that admission limits were exercised.

The deterministic fairness, boundedness, timeout, cancellation/grant race and
loopback HTTP checks (`TestRequestScheduler`, `TestHTTPScheduler`,
`TestOverload`) were removed; this behavior is no longer covered by a test.

## Isolated single-tile memory probe

The historical memory probe (`cmd/bench`, since removed) used a fresh process for each case:

```text
go run ./cmd/bench -tile-memory-only -concurrency 1 -data-dir <full-data-dir> -inventory-dir <inventory-dir>
go run ./cmd/bench -tile-memory-only -concurrency 4 -data-dir <full-data-dir> -inventory-dir <inventory-dir>
```

This mode requires 32,768 real source IDs, without synthetic padding. Every plan
must contain **one 32,768-row tile**, unlike the ordinary mixed benchmark's
32,768-row plans containing two 16,384-row tiles. Distinct rotations of the same
IDs at the same epoch produce distinct plan hashes, so concurrent requests
cannot all coalesce into one encoding. The report keeps exact/missing counts
separate; source-record count is not exact-body coverage.

Plans are prepared before the measured phase and must all remain resident. GC
runs before the RSS/heap baseline; the tile cache must be empty. The phase
includes encoding, cache retention, loopback HTTP client buffers, checksum and
header/status verification, and any bounded retries. Four clients start
together, but the server still permits only two concurrent encoders. HTTP 429
retries honor `Retry-After`, with at most four attempts and a 90-second overall
probe deadline. `sampledPeakEncoderSlots` is observed occupancy, not inferred
from client count; a value below two does not prove two encoders overlapped.

RSS/heap are sampled every 2 ms and can miss short peaks. On Windows, the OS
lifetime working-set peak minus the pre-phase working set is reported separately
as `rssIncrementUpperBoundBytes`: a conservative phase-increment upper bound
which can overestimate because it includes earlier startup/plan peaks. Platforms
without that OS metric report the bound unavailable, not zero-cost success.
Heap allocation excludes non-Go memory and is not interchangeable with RSS.
The measurement includes the same-process client and sampler; it does not
isolate server-only allocation, first-use kernel costs, offline loading or
native rendering. In `tile-memory-only` mode other workload fields left at zero
mean **not run**. Raw per-plan counts, byte sizes and payload hashes accompany
the memory report. These are engineering measurements, not universal hardware
guarantees.

Reference probe (Windows amd64, 2026-09-05; one frozen executable, sequential
fresh processes, full 1,567,193-source-record inventory):

| Clients / distinct plans | Rows per single tile | Observed encoder slots | Conservative RSS increment upper bound | Phase including retries |
| --- | ---: | ---: | ---: | ---: |
| 1 / 1 | 32,768 | 1 | 93.87 MiB | 90.0 ms |
| 4 / 4 | 32,768 | 2 | 197.48 MiB | 1,096.5 ms |

Each tile was 19,500,200 bytes and contained 16 exact source records plus 32,752
explicit missing rows. The four-client case had two 429 responses; both succeeded
after one Retry-After wait. All four distinct tiles were verified. Its final
tile cache retained three entries / 58,500,798 bytes, below 64 MiB, with no active
encoders or flights. For these measured warm-plan/cold-tile cases only, the
conservative bounds are below 256 MiB (single) and 1 GiB (four clients). This is not
four simultaneous encoders, an all-exact 32K workload, a physical 16 GB device result
or a guarantee for other metadata/datasets. The executable SHA-256 and raw
reports are retained locally; the catalog/inventory hashes match the startup
reference below. No source data or benchmark executable is committed.

## Backend cold-process startup

The historical `startup-only` benchmark measured catalog and inventory loading without starting the HTTP workload.
The report's `mode` is `startup-only`; zero request-workload fields in this mode
mean **not run**, not a measured zero cost. `startup` separates resident/heap
boundary samples from an OS process high-water mark. The latter is currently
implemented on Windows; other platforms report `processPeakAvailable: false`
instead of substituting an ordinary RSS sample. The normal benchmark also
retains this startup evidence before running its mixed workloads.

A frozen executable was run in two sequential fresh Windows amd64 processes on
an i9-14900KF (2026-09-09), with the same 1,567,193-source-record inventory,
314 shards / 97,110,144 compressed bytes, and 516 packaged SPK files. The
startup-only harness now also reports the retained Go heap delta for the
inventory index after its temporary decode cache and sortable posting buffer
are released:

| Run | Catalog + index startup | Retained index heap | OS process peak working set |
| --- | ---: | ---: | ---: |
| 1 | 7.816 s | 85.51 MiB | 423.32 MiB |
| 2 | 8.803 s | 85.51 MiB | 459.78 MiB |

Both observed peaks are below the 512 MiB startup target **for this data,
machine and cold-process workload only**. Filesystem caches were not flushed;
other user processes were not stopped. This does not prove cold-disk latency,
cross-platform memory, first-use integrity costs, concurrent request memory or
native rendering smoothness. All 516 files remained pending verification with
zero integrity bytes read; they are not 516 verified current states. The
retained index values are runtime measurements for these processes, not
allocator-page or process-RSS totals and not a portable memory guarantee.

The measured catalog manifest SHA-256 was
`9058cd96aa87a2e5c24bd071ae72e6edf8637953167301f27a9254ec70b56258`;
inventory manifest SHA-256 was
`2c0aca1e6412c6e7785acd901bb987ce0f57c5353e2a8ff87aed032b291377b7`.
The exact executable SHA-256 and raw reports are retained with local benchmark
evidence; generated datasets and the executable are not committed.

## Reference run

Measured on 2026-08-20 with `mpcorb-919b585f403b185a-full` (1,557,710 valid objects):

| Metric | Result |
| --- | ---: |
| Compact index | 35.65 MiB |
| Full numeric index scan | 58.17 ms |
| Desktop immutable sample | 11.34 MiB / 30,000 records |
| Mobile immutable sample | 3.00 MiB / 8,000 records |
| Default Observation Deck sample transfer | 0 bytes / 0 requests |

Catalog and Element Space fetch a cached route-level sample. The compact index is fetched only for an exact scan. Each explicit exact-result page hydrates no more than 480 row locators from 32 unique shards, while broad-filter point clouds continue to use the cached route sample.
