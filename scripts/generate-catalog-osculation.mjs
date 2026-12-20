// Writes src/data/catalogOsculation.json: two-body osculating ellipses fitted to the SPK states of Orbcraft's Solar
// System catalog (`@dajiaohuang/orbcraft/solar/catalog`, JD 2461041.5 TDB = 2026-01-01). See
// src/engine/ephemeris/catalogOsculation.ts for the method and its limits.
//
// Two uses, both fallbacks for dates without a loaded kernel:
// - fills: inventory moons and small-body primaries that the site lists by identity but had no orbit for, so they
//   had no position without SPK coverage. They now get the catalog ellipse.
// - alternates: built-in fixed ellipses from a far epoch (the Moon's J2000 mean elements, the J2000 Horizons
//   elements of the Galilean moons and Titan). The catalog set joins the source set and the propagator uses
//   whichever epoch is nearer the date (src/lib/ephemeris.ts `keplerianSetAt`).
// - replacements: the curated dwarf planets, whose rounded hand-entered elements measured 2.7–15 million km from
//   SPK even at their own epoch (scripts/perf/orbit-accuracy.mjs). The catalog set becomes the orbit; the curated
//   set stays in `sourceMajorBodies`.
// Heliocentric bodies are osculated about the Sun: within a year of the epoch that is 10–1000 times closer to SPK
// than the barycentric set, whose fixed offset is the Sun's 0.006 AU from the barycentre (docs/orbit-fallbacks.md).
//
// Usage: bun scripts/generate-catalog-osculation.mjs [--check]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { solarBodies, solarState, solarCatalogSources } from '@dajiaohuang/orbcraft/solar/catalog'
import { osculateFromCatalog, catalogIndex, isOsculationSkip } from '../src/engine/ephemeris/catalogOsculation.ts'
import { sourceMajorBodies } from '../src/data/majorBodies.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputPath = path.join(root, 'src/data/catalogOsculation.json')
const check = process.argv.includes('--check')
const orbcraftVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/@dajiaohuang/orbcraft/package.json'), 'utf8')).version

/** Built-in sources whose elements are a fixed ellipse from one epoch, not an SPK fallback or a live catalog. */
const ALTERNATE_SOURCES = new Set(['jpl-satellite-mean', 'horizons'])
const REPLACED_SOURCES = new Set(['curated-approx'])
/** A source set within this many days of the catalog epoch gains nothing from a second set. */
const SAME_EPOCH_DAYS = 30

const catalog = { epochJd: solarCatalogSources.epochJd, bodies: solarBodies, state: solarState }
const index = catalogIndex(catalog)
const fills = {}, alternates = {}, replacements = {}, skipped = {}
const record = (result) => ({ catalogId: result.catalogId, centre: result.centre, gmKm3S2: result.gmKm3S2, gmBasis: result.gmBasis,
  ...(result.systemMembers.length ? { systemMembers: result.systemMembers } : {}), orbit: result.orbit })

for (const body of sourceMajorBodies) {
  const fill = !body.orbit && body.source === 'jpl-satellite-inventory'
  const keplerian = body.orbit?.model === 'keplerian'
  const alternate = keplerian && ALTERNATE_SOURCES.has(body.source) && Math.abs(body.orbit.epochJd - catalog.epochJd) > SAME_EPOCH_DAYS
  const replace = keplerian && REPLACED_SOURCES.has(body.source)
  if (!fill && !alternate && !replace) continue
  const result = osculateFromCatalog(body, catalog, { heliocentricCentre: 'sun', index })
  if (isOsculationSkip(result)) { skipped[body.id] = result.reason; continue }
  ;(fill ? fills : replace ? replacements : alternates)[body.id] = record(result)
}

const result = {
  schemaVersion: 1,
  generator: 'scripts/generate-catalog-osculation.mjs',
  method: 'src/engine/ephemeris/catalogOsculation.ts',
  label: 'Two-body osculating ellipse fitted to one SPK state (Orbcraft Solar catalog); exact at its epoch, drifts with perturbations; not an ephemeris',
  source: {
    package: '@dajiaohuang/orbcraft', version: orbcraftVersion, entry: './solar/catalog',
    epochJd: solarCatalogSources.epochJd, epochIso: solarCatalogSources.epochIso, timeScale: solarCatalogSources.timeScale,
    frame: solarCatalogSources.frame, centreNaif: solarCatalogSources.centerNaif,
    states: solarCatalogSources.catalogs.states, gm: { gm_de440: solarCatalogSources.sources.gm_de440, sbdb: solarCatalogSources.sources.sbdb.url },
  },
  sceneFrame: 'J2000 ecliptic (orbcraft/geodesy/obliquity equatorialToEcliptic, the rotation the kernel resolver uses)',
  heliocentricCentre: 'sun',
  counts: { fills: Object.keys(fills).length, alternates: Object.keys(alternates).length, replacements: Object.keys(replacements).length, skipped: Object.keys(skipped).length },
  fills, alternates, replacements, skipped,
}
const text = `${JSON.stringify(result, null, 1)}\n`
if (check) {
  const current = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8').replace(/\r\n/g, '\n') : ''
  if (current !== text) {
    console.error('src/data/catalogOsculation.json is out of date with the installed Orbcraft catalog; run bun scripts/generate-catalog-osculation.mjs')
    process.exit(1)
  }
  console.log(`catalogOsculation.json is current (${JSON.stringify(result.counts)}; orbcraft ${orbcraftVersion})`)
} else {
  fs.writeFileSync(outputPath, text)
  console.log(`Wrote ${JSON.stringify(result.counts)} to ${path.relative(root, outputPath)}`)
}
