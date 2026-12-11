# Library needs (orbcraft)

## After the 0.20.0 upgrade (2026-12-12)

- Site kit: Solar still writes its own vercel.json and Brotli layout (`scripts/precompress-assets.mjs`, assets-identity/ and assets-br/ rewrites with must-revalidate). `orbcraft-site precompress` would need that rewrite layout and a no-immutable option before Solar can move to `site.config.mjs`.
- Still kept as site registrations (unchanged since 0.14.3): `spaceProfile` body facts, `approvalYear`, IAU descriptors, relation label casing, the `discovered-by` target type.
