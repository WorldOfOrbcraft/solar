# Library needs (orbcraft)

## After the 0.20.0 upgrade (2026-12-12)

- Site kit: Solar still writes its own vercel.json and Brotli layout (`scripts/precompress-assets.mjs`, assets-identity/ and assets-br/ rewrites with must-revalidate). `orbcraft-site precompress` would need that rewrite layout and a no-immutable option before Solar can move to `site.config.mjs`.
- Still kept as site registrations (unchanged since 0.14.3): `spaceProfile` body facts, `approvalYear`, IAU descriptors, relation label casing, the `discovered-by` target type.

## After the 0.23.0 upgrade (2026-12-15)

- Local angle constants now come from `RAD`/`DEG` of the main entry. Still site-side: an arcsecond/obliquity constant set (`OBLIQUITY` in `kernelPool.ts` and `subsolar.ts`). ~~A bounded unit-vector → RA/Dec helper (`gaiaCollection.ts`, `subsolar.ts`)~~ — resolved in 0.24.0: `fromUnitVectorTo(v, 'positive')` and `fromUnitVector` of the main entry.
- Site kit precompress layout (above) is still missing.

## After the 0.24.0 upgrade (2026-12-15)

- Resolved: unit vector → RA/Dec (`fromUnitVectorTo`, `fromUnitVector`); the surface map's labels, graticule values and scale-bar avoidance in one pass (`layoutLabels`, `graticuleLabelRequests`, `pointLabelCandidates` of `./labels`); a source for display radii (`bodyPresets` of `./geodesy/bodies`, checked equal to the pinned pck00011 in `scripts/checks/surface-map.mjs`; Solar's evidence chain keeps the kernel).
- Still missing: an obliquity/arcsecond constant set (J2000 IAU 1976 ε = 84381.448″).
- ~~Still missing: the site kit's precompress layout (`assets-identity/`, `assets-br/` rewrites) and a no-immutable option~~ — resolved in 0.25.0: `orbcraft-site precompress --dir dist/assets --extensions js,css --others error` writes the same layout byte for byte; `scripts/precompress-assets.mjs` is deleted.
- ~~New: pan and zoom for a map whose d3 projection the page builds and fits itself.~~ — resolved in 0.25.0: `projectionCameras(make, {pan})` of `./view/interact` with `CameraView` of `./react/camera` (adopted, below). `mapCameras(kind)` drives `createProjection(kind, camera)`; the surface map's polar views are `stereographic` turned to a pole with `clipAngle(90)` and every view is `fitExtent`ed to its box, which those cameras do not reproduce. A camera model over a page's own projection factory (pan = rotate for azimuthal views, translate for cylindrical; zoom = scale about an anchor; a fitted camera at zoom 0) would let the map adopt `createCameraController` and `attachGestures` without changing its framing.
- Not adopted: `xxxLabel` constants in place of `xxxName` for the projection choices (same text, +0.1 KiB); the extended projections keep the entries' own `register()`, which the library documents as lighter than `registerProjection(definition)`.

## After the 0.25.0 upgrade (2026-12-15)

- Resolved: the surface map pans and zooms over its own framing (`projectionCameras` + `CameraView`; zoom 0 draws the
  same paths as the fitted projection); precompression without a configuration (`orbcraft-site precompress --dir`).
- Closed (budgets do not block, owner 2026-12-15): `scripts/perf/check.mjs` prints the sizes and page metrics and fails
  on none; no budget need remains.
- Still missing: an obliquity/arcsecond constant set (J2000 IAU 1976 ε = 84381.448″); `kernelPool.ts` and
  `subsolar.ts` keep theirs.
- Not adopted: `./projections/catalog` (the surface map offers six fixed views with its own wording, not a picker of
  the library's projections); the trajectory canvas's `placeMapLabels` (few labels, no overlap reported).
- Open, site side: the surface map's camera is not in the URL (`smap` holds the projection only).

## After the 0.26.0 upgrade (2026-12-15)

- Resolved: the obliquity constant set (`./geodesy/obliquity`: `OBLIQUITY_J2000_RADIANS`, `OBLIQUITY_J2000_ARCSECONDS.iau1976`,
  `equatorialToEcliptic`, `eclipticToEquatorial`). The seven site copies of `84381.448 / 3600 * Math.PI / 180` and the
  inline rotation of `kernelPool.ts` and `subsolar.ts` are gone; the covariance and ensemble code (which needs the rotation as
  a 6×6 matrix) takes the constant only. The values are the same bit for bit (checked in Node), so no receipt, pack or digest
  changed.
- Resolved: the surface map's camera in the URL, with `formatCamera` / `parseCamera` (`scam=longitude,latitude,zoom`,
  zoom limited to the map's 0–5). `createCameraUrl` / `mountCameraView({url})` write `history.replaceState` themselves,
  which would race the app's own debounced scene URL (`encodeUrlState`); the functions without history are the part
  that fit.
- Resolved: the trajectory canvas's names through `createMapLabels().point(..., {candidates: mapLabelCandidates})` with
  `MAP_LABEL_LAYOUT` (the same four places and gaps as `placeMapLabels`, held by the library's test); the element is
  pinned at the label's `box`. `placeMapLabels` is no longer imported anywhere in the site.
- Resolved: `xxxLabel` constants (`equirectangularLabel` …) in place of `xxxName` for the six views' wording.
- Still not adopted: `./projections/catalog` (six fixed views of the site's own, not a picker), `registerProjection(definition)`
  for the three extended maps (the entries' own `register()` is the lighter one).
- Still missing: a rotation matrix for the obliquity (`eclipticToEquatorialMatrix`), which the covariance code builds by
  hand from `cos`/`sin` of `OBLIQUITY_J2000_RADIANS`.


## After the 0.27.0 upgrade (2026-12-15)

- Adopted: `styles/tokens.css`, `base.css`, `components.css`, `ui.css`. Solar's dark mint-and-brass palette is now a `:root`
  of `--oc-*` overrides (`App.css`); `--subtle` and `--accent-2` stay site tokens (no role in the frozen table). The site's
  own `.sr-only`, focus rings, reduced-motion rule and the timeline's `.oc-evidence`/`.oc-relations` patches are gone; the
  timeline's `max-height` on the relations stays. `--oc-line-height: normal` keeps the app's dense type (base.css's 1.5
  made every panel 5–12 % taller).
- Adopted: `StateMessage` for the route fallback, the workspace error boundary, the catalog's render-unavailable and
  empty states and the dataset card while it loads; `Badge` for "full version"; `LanguageToggle` for the header switch;
  `ZoomControls` for the surface map's + and −. The surface map's SVG colours read the `--oc-map-*` tokens.
- Not adopted: `SiteShell` and the shell router. Solar's routes live in its scene URL (`?page=…&v=4…`, written by
  `encodeUrlState` with the camera, time and selection), not in paths; `NavItem.to` and `Link` are path based. A shell whose
  navigation takes an `onNavigate`/`isCurrent` pair (or a query-key router) would let the header move without changing the
  published links.
- Not adopted: `ScaleBar` and `drawScaleBar`: the surface map's bar is SVG inside the map and takes part in the label
  layout (`layoutLabels` keeps names off it); an HTML bar over the map would leave that layout.
- Still missing: a rotation matrix for the obliquity (`eclipticToEquatorialMatrix`).

## After the 0.47.0 round (2026-12-20): catalog fallbacks, relief, route profile

- Adopted: `./solar/catalog` states and GM for fallback ellipses (`docs/orbit-fallbacks.md`); `./terrain/shade`
  (`shadeElevationGrid`, `hillshadeLight`) for the 2D relief base; `./geodesy` `interpolateGreatCircle` for the route profile.
- Still missing: a state → osculating elements function (the site keeps `src/engine/ephemeris/osculating.ts`, NAIF
  OSCELT relations) and its inverse in the library.
- Still missing: catalog states at more than one epoch (or short Chebyshev segments). A fixed ellipse from the single
  2026-01-01 state loses inner moons' phase within months (fills: 0.8 % of the orbit radius at 180 days, 15 % at five years).
- Catalog gaps that leave bodies without a fallback: no GM for Eris and six binary primaries (their seven moons are
  skipped), no state for three inventory records.
- `shadeElevationGrid` runs on the main thread (about 0.1 s for 2048 × 1024); an async or worker form with the same
  output would keep a level change off the frame.
