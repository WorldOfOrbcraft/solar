# Library needs (orbcraft)

## After the 0.20.0 upgrade (2026-12-12)

- Site kit: Solar still writes its own vercel.json and Brotli layout (`scripts/precompress-assets.mjs`, assets-identity/ and assets-br/ rewrites with must-revalidate). `orbcraft-site precompress` would need that rewrite layout and a no-immutable option before Solar can move to `site.config.mjs`.
- Still kept as site registrations (unchanged since 0.14.3): `spaceProfile` body facts, `approvalYear`, IAU descriptors, relation label casing, the `discovered-by` target type.

## After the 0.23.0 upgrade (2026-12-15)

- Local angle constants now come from `RAD`/`DEG` of the main entry. Still site-side: an arcsecond/obliquity constant set (`OBLIQUITY` in `kernelPool.ts` and `subsolar.ts`) and a bounded unit-vector → RA/Dec helper (`gaiaCollection.ts`, `subsolar.ts`); a celestial `fromUnitVector` in degrees with RA in [0, 360) would replace both.
- Site kit precompress layout (above) is still missing.
