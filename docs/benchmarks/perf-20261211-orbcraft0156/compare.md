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

