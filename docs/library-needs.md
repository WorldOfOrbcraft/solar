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
- Still missing: the site kit's precompress layout (`assets-identity/`, `assets-br/` rewrites) and a no-immutable option; 0.24's `precompressed: [{path, cacheControl}]` covers only the must-revalidate header, so `scripts/precompress-assets.mjs` stays.
- New: pan and zoom for a map whose d3 projection the page builds and fits itself. `mapCameras(kind)` drives `createProjection(kind, camera)`; the surface map's polar views are `stereographic` turned to a pole with `clipAngle(90)` and every view is `fitExtent`ed to its box, which those cameras do not reproduce. A camera model over a page's own projection factory (pan = rotate for azimuthal views, translate for cylindrical; zoom = scale about an anchor; a fitted camera at zoom 0) would let the map adopt `createCameraController` and `attachGestures` without changing its framing.
- Not adopted: `xxxLabel` constants in place of `xxxName` for the projection choices (same text, +0.1 KiB); the extended projections keep the entries' own `register()`, which the library documents as lighter than `registerProjection(definition)`.
