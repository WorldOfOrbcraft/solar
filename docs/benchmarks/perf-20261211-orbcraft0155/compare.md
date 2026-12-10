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

