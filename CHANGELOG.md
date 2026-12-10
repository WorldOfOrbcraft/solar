# Changelog

All notable changes to Solar Atlas are documented here. The project follows semantic versioning after the prototype phase.

## Unreleased

### 2026-12-10 — surface map of IAU features

- The body inspector's Physical tab has a button under the IAU features that opens a map of the
  body (loaded only then): equirectangular (simple cylindrical, the default), Mollweide
  (equal-area), orthographic or azimuthal equidistant about a chosen feature, and north or south
  polar stereographic hemispheres, from orbcraft's projection catalogue; the choice is the `smap`
  URL parameter, and a link with it opens the inspector on the map.
- A 30° graticule, a scale bar and dashed circles of the gazetteer's diameters, all on the body's
  cited mean radius; feature labels keep clear of the scale bar (`placeMapLabels` with
  `keepOut`). Great-circle distance and initial bearing between any two features, with the route.
  Bodies without a cited mean radius (Pluto) get no distance or scale.
- Day and night at the simulation time, on request: the Sun's direction from the site's
  ephemerides (SPK or its segmented approximation, never a schematic or catalog orbit), the
  body's orientation from the pinned pck00011 IAU rotation model, the night side as a geometric
  hemisphere (a spherical body, no refraction, terrain or light time). The ground observer's
  WGS84 altitudes stay with the backend.
- `npm run check` adds `scripts/checks/surface-map.mjs` (the subsolar point at the June solstice
  of 2026 0.003° from the Tropic and 0.13° from local apparent noon, 392 feature distances against a
  haversine, a rotation model for every body with features); `check:interactions` adds 11
  checks (57 in all); `npm run perf:surface-map` times opening the map, switching projections
  and turning on day and night.
- All JS 1126.3 → 1168.2 KiB brotli (+41.9 KiB, all in lazy chunks); the `totalJsBrotli` budget is
  1188 KiB. The first screen is still 4 requests (+177 bytes brotli). The map's d3 projections
  come from its own copy of d3-geo, so the `d3-geo` chunk shared with the content pack and the
  command palette stays at 2.0 KiB.

### 2026-12-10 — orbcraft 0.15.2

- Library: orbcraft 0.15.2, which moves the angle helpers out of the projection registry's
  module. The nine workers that import only `wrapAngle` or `wrapSigned` are back to their 0.14.4
  bytes, the `d3-geo` chunk to 2.0 KiB and the deck, events, mission and about pages to their
  0.14.4 request counts. All JS 1194.3 → 1126.3 KiB brotli; the `totalJsBrotli` budget comes back
  from 1215 to 1145 KiB.

### 2026-12-10 — orbcraft 0.15.0

- Library: orbcraft 0.15.0 (vendored tarball; it brings `d3-geo-projection` into the lock file,
  which nothing in Solar's build includes). `packs/solar.json` and its chunks are byte for byte
  the same and the first screen is still 4 requests (the entry +9 bytes raw).
- All JS grows 1126.0 → 1194.3 KiB brotli: the library's root entry now registers its five core
  projections when it loads, so the nine workers that import only `wrapAngle` or `wrapSigned`
  from it each carry d3-geo's projection code (+7.0 KiB), and the shared `d3-geo` and
  `projection` chunks grow by 6.0 KiB (one more request on deck, events, mission and about). The
  `totalJsBrotli` budget is 1215 KiB (measured +1.7%). A copy of the two helpers in Solar would
  undo the growth but gave no measurable timing gain in six alternating mobile runs, so the fix
  is left to the library.
- Solar uses none of 0.15.0's culling changes, does not call the library's `createProjection` or
  name a `ProjectionId`, and has no terminator, night side or spherical Sun altitude to hand to
  `./guides` (the ground-visibility Sun limit is the backend's apparent topocentric altitude on
  the WGS84 ellipsoid).

### 2026-12-10 — word search by default

- Global search matches every query word in any order and lists the best match first by
  default: the expected entry is listed in 76 of 76 representative queries against 57 as a
  phrase and first in 69 against 45 (`cassini saturn`, `mars rover`, `Ganymède`, `卡西尼 土星`
  now find their entries). A keystroke costs a few hundredths of a millisecond more; on a phone
  profile with the CPU slowed 4x the input latency is unchanged within Chrome's 8 ms step.
  `localStorage['solar-atlas-search'] = 'phrase'` keeps the phrase search; `'words'` still
  selects word mode.
- In word mode a body's name in the other language ranks like its label, so `titan` lists Titan
  first in Chinese (it came second, after Titania), as do `Io`, `Europa` or `Pluto`, and `火星`
  lists Mars first in English. Names that start with a number are left out.
- `npm run perf:search-input` measures search input latency on the phone profile;
  `check:interactions` adds two search-mode checks (46 in all).

### 2026-12-10 — owner's decisions: about laboratories, search mode, desktop TBT budget

- About: on desktop and tablet widths only the laboratories beside the coverage report in the
  grid's first row start with the page; the others start when the reader scrolls within half a
  screen of them, as phones already did (within a screen). At 1440×900 the page loads with
  43 requests instead of 51 (377.8 → 354.1 KiB); the first screen, the finished page and its
  layout shifts are unchanged. Not-yet-loaded laboratories hold a 640 px placeholder in two or
  three columns.
- Search: phrase mode stays the default. Word mode finds the expected entry in 76 of 76
  representative queries against 57 (first place 68 against 45) but takes 12–25% longer a
  keystroke, and the rule for changing the default asks for both. `npm run perf:search-modes`
  repeats the comparison.
- `perf:check`: the desktop TBT budget is 700 ms again, not 900; loaded-machine runs can exceed
  it, and the budget is judged by alternating runs in a quiet period.

### 2026-12-10 — element space frames its mini 3D view once positions arrive

- The mini 3D view on the element-space page framed whatever was positioned at mount, often
  only the Sun: the selected bodies' positions come from ephemeris chunks that can arrive
  later, the page did not recompute them on the ephemeris revision, and the canvas did not
  refit while the selection stayed the same. The page now recomputes them, and the 3D canvas
  refits when bodies it had not framed gain positions, unless the reader has turned or zoomed
  the camera since the last fit. Before: 29 of 30 loads framed only the Sun; after: 30 of 30
  loads (undelayed, slowed and out-of-order data) give one identical picture of the selection.
- `check:interactions` adds three element-space checks (42 in all): late positions are framed,
  a camera turned before they arrive is kept, no page errors. `scripts/perf/mini-framing.mjs`
  counts the pictures under the three timings.

### 2026-12-10 — orbcraft 0.14.4

- Library: orbcraft 0.14.4 (vendored tarball). Pictures, interactions, `packs/solar.json` and
  its chunks are unchanged; the first screen is still 4 requests (142.0 KiB brotli). Only the
  entry, the workers (`PersistentByteStore`) and the `solarPack` chunk (`localeNumber`) changed.
- No layout is forced while the deck plays or the catalog streams, in 72 alternating runs.
- Measured and not adopted: the 3D deck taking its first size from the viewport instead of
  reading the container at mount (same pictures, no measurable TBT gain), and the Gaia plot
  sizing from `viewport.frame()` (a pixel's risk for 1–3 ms over a whole load).
- `perf:pages` reports the longest task; `perf:canvases` takes `--only` and `--sequence`.
  The tables are in PERFORMANCE.md.

### 2026-12-09 — orbcraft 0.14.3 and no layout forced while the deck plays

- Library: orbcraft 0.14.3 (vendored tarball). The first screen is unchanged (4 requests,
  142.0 KiB brotli); only the `viewport` and `solarPack` chunks changed.
- The catalog canvases and the 2D deck draw at the size the viewport last read, and the 2D
  deck's continuous loop invalidates instead of flushing. With the library's own change, no
  layout is forced while the deck plays or the catalog streams (2D mobile: 8.7 a second and
  10.8 ms to 0; 3D mobile: 8.6 and 11.5 ms to 0). Pictures and canvas sizes are unchanged.
- New measurement scripts: `npm run perf:playback` and `npm run perf:canvases`; the budget
  check takes `--playback`. The tables are in PERFORMANCE.md.

### 2026-12-09 — orbcraft 0.14.2, phrase search and 3D programs linked off the main thread

- Library: orbcraft 0.14.2 (vendored tarball). The first screen is unchanged (4 requests,
  141.9 KiB brotli). The `/content` chunk is split among the chunks that use it.
- Global search matches the phrase with `search(query, {phrase: true})`. Results and order
  are the same on 5,943 queries and on 5,965 queries with unusual white space. A query
  takes 39.9 instead of 62.0 µs.
- The 3D deck lets new shader programs link off the main thread where the driver supports
  it. Desktop deck-3d TBT on an RTX 5070 Ti goes from 94.5 ms to 0, with the same pictures.
- Budgets are tightened. The tables and the experiments not adopted are in PERFORMANCE.md.

### 2026-12-09 — orbcraft 0.14.1, a four-request first screen and an idle deck

- Library: orbcraft 0.14.1 (vendored tarball).
- Global search matches with `createScanSearch`. Results and order are the same on 5,943
  queries (`npm run perf:search`). The library's word rules can be turned on with
  `localStorage['solar-atlas-search'] = 'words'`; they are off by default.
- Pack chunks: claims and sources follow the items that cite them (`chunkOf: null`).
  The chunks, `packs/solar.json` and its manifest are byte for byte unchanged.
- Performance:
  - First screen 14 → 4 requests and 145.4 → 141.9 KiB brotli (one shell chunk).
  - Mobile catalog LCP 3544 → 1604 ms: data preloads, the summary shown early, and the
    rows rendered 40 a frame.
  - Mobile about 62 → 35 requests and TBT 96 → 0 ms: laboratories below the first screen
    mount when scrolled near.
  - The deck no longer re-renders in a loop when nothing moves. On desktop 3D at rest,
    script time is 966 → 0 ms/s; while playing, it is 947 → 74 ms/s.
  - Budgets are tightened.
  - Tables are in PERFORMANCE.md.

### 2026-12-08 — orbcraft 0.14.0 and a lighter first screen

- Library: orbcraft 0.14.0 (vendored tarball). The Solar vocabulary is built on
  `spaceProfile`, and keeps only the body fact attributes, IAU feature fields and
  heading-case relation labels the library does not have. The pack audit uses
  `validateContentPack` and `auditContentPack` instead of its own id, reference
  and bilingual checks.
- Content delivery: the timeline, search, comparison and inspector read a content
  outline (`outlineContentPack`). They fetch the full items they show from four
  SHA-256-checked chunks (`splitContentPack`, `contentPackManifest`,
  `fillContentOutline`). Evidence shows "Loading evidence…" until its chunk
  arrives. `packs/solar.json` and its manifest are unchanged.
- Performance:
  - First screen 19 → 14 requests and 252.9 → 145.5 KiB brotli.
  - The satellite registry, command palette and guided story overlay load only
    where they are used.
  - Mobile LCP is down on several pages: timeline 1828 → 1192 ms, stories
    1892 → 1364 ms, about 1648 → 1320 ms, elements 2372 → 1848 ms.
  - Budgets are tightened.
  - New `perf:screens` (pixel and markup equivalence of two builds) and
    `perf:profile`.
  - Tables are in PERFORMANCE.md.

### 2026-12-08 — reviewed content, comparison and data downloads

- Content: 108 mission/discovery events, 317 body parameters with printed
  uncertainties and 48 IAU surface features, each written by a sub-agent,
  re-read from the original page by an independent checker and reviewed by the
  lead; SBDB elements re-read at full precision with epoch, Gazetteer coordinates
  re-read from the page default and converted to east-positive longitude. Pack
  events 19 → 127; Cassini's Phoebe flyby and MESSENGER's impact join the SPK
  evidence. See docs/content-review-20261208.md.
- Features: timeline kind/target/text filters, `event` deep links and an
  "open this day in the Observation Deck" link; side-by-side body comparison
  (`?page=compare&cmp=…`); a data download page with CSV exports and published
  SHA-256 checksums; cited parameters and IAU features in the inspector's
  Physical tab; timeline events and surface features in global search.
- Performance: ephemeris manifests and coefficients load only on routes that
  show positions (timeline/catalog/stories/about no longer make 19–20 ephemeris
  requests); mobile layout shift on catalog 0.29 → 0.02 and about 0.38 → 0;
  timeline axis drags no longer re-render or repaint the event list (desktop
  frame p95 317 → 17 ms); incremental `tsc -b` (warm type check 10.2 s →
  0.1 s); measurement scripts in `scripts/perf/` and a `perf:check` budget gate.
  Before/after tables are in PERFORMANCE.md.
- Repository health: `npm run check` runs every check; explicit `strict`;
  removed unreferenced modules and exports; minor dependency upgrades; the build
  time comes from `SOURCE_DATE_EPOCH` or the commit time so identical inputs give
  identical bytes; a chunk-initialisation cycle between the ephemeris registry
  and its decoder is prevented by keeping the decoder in the registry chunk.

- Replace the removed 510-row current-state JSON adapter with exact-only,
  hash-bound binary state tiles: plans cover up to 32,768 identities, resolve
  real exact/missing counts before publication, and make retries byte-stable.

- Read and crop original SPK type 21 modified-difference records with independent CSPICE position/velocity fixtures, strict malformed-record checks and preserved segment precedence.
- Add source-consistent Eris/Haumea primary centers through 2030-01-02 TDB, with lazy Web/backend files and explicit system/primary identity mapping. Keep Makemake's unresolved primary-center coverage gap visible; do not equate generic type 21 support with all-body coverage.

- Fix near-satellite 3D camera/marker/clipping scales and portrait refitting without changing physical coordinates or restoring distance fog.
- Shorten expanded moon-preset histories to resolve fast revolutions at default sampling; keep partial arcs and manual sampling limits explicit.
- Use km/hour readouts for close distances and fast periods, parent-relative apsis terminology, and active-SPK versus fallback Earth-center labels in the shared web/native UI.

- Publish the current v4 scene schema from generated knowledge/privacy pages and PWA shortcuts.

### Added

- Opt-in, reproducible JPL all-body source inventory with asteroid/comet and satellite records, explicit unresolved identities and missing geometry, bounded compressed shards, source-count/integrity validation, and separately evaluated bundled-kernel availability. This developer inventory does not imply runtime all-body coverage or increase normal web/native startup downloads.
- Authoritative, checksum-pinned JPL SPK geometric position/velocity evaluation without a runtime N-body integrator; 63 covered selectable body centers, including 31 newly selectable moons and 15 additional large asteroids.
- UTC/TAI/TT/TDB conversion with explicit future leap-second uncertainty, parent-relative osculating diagnostics, and separate reception light-time / stellar-aberration readouts.
- Seven new 3D presets, a lazy Web/backend SPK pack, reproducible range extraction, and independent Horizons/center-chain/coverage regression tests.
- Whole-window kernel selection for trails, events and porkchop maps to avoid artificial extrema at model boundaries; uncovered objects and dates retain labelled approximate fallback.
- An optional worker-propagated asteroid catalog cloud in the Observation Deck, rendered as one GPU point buffer instead of one mesh or trajectory per catalog object.
- Auto, Balanced, and Maximum 3D performance profiles with separate mobile/desktop budgets, conservative capability hints, frame-time adaptation, and deterministic unit coverage.
- Reproducible v4 scene fields for catalog-cloud intent and quality profile, plus browser coverage for the default no-download path and 2D/3D replay.
- Independent Android and iOS native source projects with a first exact-current-state tile vertical slice; no Web shell or native SPK package is claimed.
- Native lifecycle and local-cache behavior remain platform-specific and limited to the current first slice.
- Native static project checks and platform validation commands are documented; no signed or published release is claimed.

### Changed

- The application now opens directly in the 3D Observation Deck; advanced controls remain collapsed, first-time visitors choose between the tutorial and immediate exploration, and WebGL failure still falls back to 2D.
- All built-in presets and public internal entry links now prefer 3D unless a URL or an explicitly authored teaching step requests 2D.
- Focus trajectories are capped independently at 160 bodies in 3D and 320 in 2D, while catalog points use larger view- and device-specific budgets and share their total across split views.
- Paused 3D scenes render on demand. Continuous animation is limited to a playing simulation with the catalog cloud enabled, and the renderer no longer preserves its drawing buffer.
- The untouched first-visit choice uses a lightweight spatial preview and defers downloading and initializing the interactive Three.js renderer until the visitor starts the tutorial or chooses independent exploration; returning visitors still enter 3D directly.
- The Moon remains derived from JPL mean elements and DE440 Earth–Moon mass partitioning; Io, Europa, Ganymede, Callisto, and Titan now use reproducible parent-centered JPL Horizons osculating-element queries at JD 2451545.0 TDB with explicit fixed-ellipse limitations.
- Native projects now use independent platform-native first-slice clients without a Web shell or packaged SPK files. Exact current-state tiles use the manifest/plan protocol; manifest and plan loading remains online while verified tiles may be reused from the bounded native cache.

### Fixed

- Removed distance fog from the 3D renderer so zooming out no longer fades distant bodies, trajectories, or catalog points into the scene background.

### Documentation

- Rebuilt the English and Chinese README as mirrored product, science, data, performance, validation, deployment, and contribution references, with a current runtime screenshot and explicit guarantee boundaries.
- Expanded the performance guide to distinguish immutable sample size, catalog-point budget, and focus-trajectory budget without making hardware-specific smoothness guarantees.
- Added mirrored Android/iOS delivery guides and source-level privacy notices, and linked their contribution, offline, permission, validation, and release boundaries from the main documentation.
- Documented that iOS builds require macOS and Xcode, and that signing, store submission, publication, and completed real-device validation are not currently claimed.

## 0.11.0 — 2026-08-20

### Added

- A bilingual six-stage core course, “From geocentrism to the geocentric frame,” covering the historical model’s predictive power, heliocentric evidence, the model/frame distinction, and modern GCRS use with Library of Congress, NASA, IAU, and JPL sources.
- A dedicated core-course badge, static bilingual knowledge pages, independent social cards, and regression coverage for course structure and both guided-learning entry points.

### Changed

- The visitor Learn path, default Stories selection, and final first-run onboarding action now begin with the geocentrism course before learners continue to retrograde motion, resonances, small-body structure, and missions.
- Deployment Lighthouse coverage now audits the core geocentrism knowledge page.

## 0.10.0 — 2026-08-20

### Added

- Seven six-stage guided courses that remain open across workspaces, highlight the relevant view or controls, reveal explanations on demand, expose terms and primary sources, and close with a knowledge checkpoint.
- Global keyboard search across workspaces, curated bodies, featured catalog records, stories, and glossary terms; a local versioned scene library with JSON import/export; and full five-section body profiles.
- Local event-refinement curves, keyboard-accessible element-space inspection and distribution summaries, and a click/keyboard-selectable porkchop opportunity card that applies its dates to the mission solver.
- A public machine-readable scientific-validation report backed by JPL Horizons fixtures, Lambert benchmarks, and ephemeris contracts, plus bilingual crawlable validation pages.
- Per-story and per-object 1200×630 social cards, complete static object knowledge pages, Lighthouse CI budgets, and dedicated guided-story and usability issue forms.

### Changed

- Story links now preserve an active guide outside the Stories workspace, so “open this scene” begins a continuous question → observation → operation → evidence → boundary → follow-up flow instead of dropping the lesson context.
- Deployments publish scientific-validation evidence and run Lighthouse against the visitor home and a static exhibit in addition to lint, unit, browser, capacity, and production-smoke gates.
- Evidence, the README, the bilingual documentation, and the roadmap now describe model validation separately from dataset validation.

### Fixed

- WebGL creation or context loss now falls back to a usable 2D Explorer, worker exceptions surface recovery state, and lazy workspaces have route-local retry/home error boundaries.
- Story-guide, command-palette, element-chart, porkchop, and profile interactions preserve keyboard and automated accessibility coverage.
- Windows asset generation reads UTF-8 story data explicitly and fails on errors, preventing corrupted Chinese social-card labels.
- The application shell no longer depends on cross-origin web fonts, keeping the first-install offline experience and zero-third-party Lighthouse budget deterministic.

## 0.9.1 — 2026-08-20

### Added

- A bilingual visitor home, three intent-based starting paths, a one-time guide, four-item mobile navigation, keyboard scene controls, route focus restoration, and dynamic object/story/mission titles.
- URL schema v3 with browser Back/Forward semantics, shareable story steps and mission setups, legacy v2 replay, and build identity in Evidence and exports.
- Seven four-step observation-first stories with primary sources and explicit limits for two-body, coordinate-frame, resonance, Trojan, NEO, Pluto, and spacecraft claims.
- Bilingual crawlable story/object/model/data/about pages, sitemap, hreflang, canonical/OG metadata, JSON-LD, generated raster icons, and social preview.
- First-install offline regression coverage, an update-ready prompt, axe checks, a scheduled Chromium/Firefox/WebKit matrix, community templates, and an audited rollback workflow.

### Changed

- Production builds copy only the pinned active asteroid release and gzip large JSON shards, keeping the full GitHub Pages artifact under an enforced 700 MiB ceiling.
- The deployment gate reuses the exact tested build, archives build/capacity evidence, and creates a deduplicated incident when the production smoke test fails.
- User-facing workspace labels, scientific contracts, result states, and accessibility names now share the English/Chinese translation system.

### Fixed

- Discrete route, story, focus, and mission changes now create history entries while continuous camera/time/filter updates replace the current entry.
- Service Worker activation removes only Solar Atlas caches, preserves unrelated same-origin projects, and keeps the application shell usable on the first offline reload.
- Runtime failures now preserve the scene URL and provide safe reload/home recovery actions.

## 0.9.0-beta.2 — 2026-08-20

### Added

- Cross-platform deterministic dataset archives with byte-for-byte repeatability tests and immutable Release asset verification.
- Bounded exact-result hydration pages, worker reset/retry controls, event sampling adequacy diagnostics, and browser-based production smoke coverage.
- Full search/lookup locator-to-metadata validation, including semantic bucket membership and duplicate detection.
- Lambert residual, bracket width, convergence status, and extreme-geometry regression tests.

### Changed

- Exact compact-index scans materialize at most 480 records from 32 unique shards per page; broad-filter point clouds keep using the precomputed sample.
- English name search requires two letters under prefix-v2, while permanent and provisional designations remain available immediately.
- Dataset release identity now includes parser version, and parser provenance uses a stable script-content digest.

### Fixed

- Re-running an existing dataset release can no longer pin a locally computed SHA for different Release bytes.
- Failed compact-index requests are evicted so retries work, and completed/cancelled worker request IDs are cleaned up.
- Lambert solutions that exhaust the iteration limit no longer appear feasible.
- Long event windows now warn when the 720-sample ceiling cannot resolve the selected fast bodies.

## 0.9.0-beta.1 — 2026-08-20

### Added

- Exact compact-index result hydration through deterministic locator sampling and bounded shard reads.
- Schema-v3 dataset capabilities, row locators, two-character search prefixes, summary statistics, and full semantic validation.
- JPL Horizons event fixtures, a classical Lambert benchmark, adaptive event sampling, and classified Lambert failure modes.
- Structured dataset pin with archive SHA-256 verification and post-deployment production smoke tests.

### Changed

- Catalog samples load only in Catalog and Element Space; Explorer, Mission, and Stories no longer pay the catalog startup cost.
- Catalog scans reuse a persistent worker and compact-index cache, while search candidates apply exact numeric filters through locators.
- Event exports distinguish numerical refinement half-width from unestimated physical prediction uncertainty and identify each apsis central body.
- Data publication runs lint, unit, build, E2E, and catalog benchmark gates before publishing or pinning a release.

### Fixed

- Exact filtered totals and visible records now come from the same full-data match set.
- Filter changes immediately discard stale exact records and fall back to the immutable base sample.
- Flat sampled extrema are collapsed so a sampling plateau cannot create duplicate physical events.

## 0.8.0-beta.1 — 2026-08-19

### Added

- Compact catalog index for exact numeric counts without downloading every metadata and orbital shard.
- Precomputed 30,000-record desktop and 8,000-record mobile stratified samples plus a catalog summary.
- Explicit Loaded, Text matches, and Exact filtered total result metrics.
- JPL approximate-element validity warnings outside 1800–2050.
- Event exports with dataset version, algorithm version, inputs, sample interval, and estimated timing error.
- Enforced performance budgets and a repeatable compact-index benchmark.

### Changed

- Dataset publication now commits the immutable release pin directly to `main` and explicitly dispatches production deployment.
- `deploy.yml` is the sole production quality gate; the duplicate CI workflow was removed.
- Event analysis now uses coarse candidate detection followed by local refinement and fresh propagation at each refined Julian Day.
- Scene URLs preserve a requested dataset version when that version is unavailable in the current deployment.

### Fixed

- Stale catalog scans can no longer overwrite state after filters, sample budget, or dataset version changes.
- Search result counts are no longer presented as exact post-filter totals.
