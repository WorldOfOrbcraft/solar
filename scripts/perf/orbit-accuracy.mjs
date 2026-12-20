// Position error of the fallback ellipses against the local SPK kernels (public/data/ephemerides).
// For each body whose fallback comes from Orbcraft's Solar catalog (src/data/catalogOsculation.json), and for the
// built-in bodies that carry a catalog set beside their own source elements, this propagates each element set to
// a list of TDB dates and compares the position with the SPK state about the same centre (the parent body, or the
// Sun), in km. Columns: the source set, the catalog set about the Sun, about the barycentre, and the set the site
// selects (nearest epoch). Truth is the site's own kernel resolver over the full manifest; a body or date the
// kernels do not cover is left out and counted.
// Usage: bun scripts/perf/orbit-accuracy.mjs [--json out.json] [--limit N]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { solarBodies, solarState, solarCatalogSources } from '@dajiaohuang/orbcraft/solar/catalog'
import { SpkKernel } from '../../src/engine/ephemeris/spk.ts'
import { createKernelResolver } from '../../src/engine/ephemeris/kernelPool.ts'
import { orbitToHeliocentricVector, keplerianSetAt } from '../../src/lib/ephemeris.ts'
import { osculateFromCatalog, catalogIndex, isOsculationSkip } from '../../src/engine/ephemeris/catalogOsculation.ts'
import { sourceMajorBodies, majorBodies } from '../../src/data/majorBodies.ts'
import { bodyNaifId } from '../../src/data/ephemerisTargets.ts'
import { AU_IN_KM } from '../../src/engine/units.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined }
const limit = Number(arg('--limit') ?? Infinity)
const EPOCH = solarCatalogSources.epochJd
// TDB − UTC from 2017 on: 37 leap seconds + 32.184 s (the periodic TDB−TT term, < 2 ms, is ignored).
const TDB_MINUS_UTC_DAYS = 69.184 / 86400
const OFFSETS = [-1800, -365, -180, -30, -7, 0, 7, 30, 180, 365, 1800]

const catalog = { epochJd: EPOCH, bodies: solarBodies, state: solarState }
const index = catalogIndex(catalog)
const applied = new Map(majorBodies.map(body => [body.id, body]))
const source = new Map(sourceMajorBodies.map(body => [body.id, body]))
const targets = []
for (const body of applied.values()) {
  const orbit = body.orbit
  if (orbit?.model !== 'keplerian') continue
  const own = source.get(body.id)?.orbit
  const catalogSet = orbit.derivation === 'catalog-osculating' ? orbit : orbit.alternates?.find(set => set.derivation === 'catalog-osculating')
  if (!catalogSet) continue
  const group = !own ? 'filled' : orbit.derivation === 'catalog-osculating' ? 'replaced' : 'alternate'
  targets.push({ body, own: own?.model === 'keplerian' ? own : null, group })
}
targets.splice(limit)

const naifOf = (id) => {
  if (id === 'sun' || id === undefined) return 10
  const body = applied.get(id)
  return body ? bodyNaifId(body) : undefined
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/data/ephemeris-manifest-full.json'), 'utf8'))
const wanted = new Set(targets.flatMap(({ body }) => [naifOf(body.id), naifOf(body.parentId)]).filter(id => id !== undefined))
const files = manifest.files.filter(file => file.core || file.targets.some(target => wanted.has(target)) || file.dependencyOnly)
const started = performance.now()
const kernels = files.map(file => {
  const bytes = fs.readFileSync(path.join(root, 'public/data/ephemerides', file.path))
  return { id: file.id, sha256: file.sha256, solutionKernelIds: file.solutionKernelIds, dependencyOnly: file.dependencyOnly,
    kernel: new SpkKernel(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) }
})
console.log(`${targets.length} bodies, ${kernels.length} kernels loaded in ${((performance.now() - started) / 1000).toFixed(1)} s`)

const err = (orbit, jdUtc, truth) => {
  const p = orbitToHeliocentricVector(orbit, jdUtc)
  return Math.hypot(p.x * AU_IN_KM - truth.x, p.y * AU_IN_KM - truth.y, p.z * AU_IN_KM - truth.z)
}
const rows = []
let uncovered = 0
for (const offset of OFFSETS) {
  const tdb = EPOCH + offset, jdUtc = tdb - TDB_MINUS_UTC_DAYS
  const resolver = createKernelResolver(kernels, (tdb - 2451545) * 86400)
  for (const { body, own, group } of targets) {
    const target = naifOf(body.id), centre = naifOf(body.parentId)
    const truth = target !== undefined && centre !== undefined ? resolver.relative(target, centre)?.position : null
    if (!truth) { uncovered++; continue }
    const sun = osculateFromCatalog(body, catalog, { heliocentricCentre: 'sun', index })
    const ssb = body.parentId ? sun : osculateFromCatalog(body, catalog, { heliocentricCentre: 'ssb', index })
    const distanceKm = Math.hypot(truth.x, truth.y, truth.z)
    rows.push({ id: body.id, group, offset, distanceKm,
      own: own ? err(own, jdUtc, truth) : null,
      sun: isOsculationSkip(sun) ? null : err(sun.orbit, jdUtc, truth),
      ssb: isOsculationSkip(ssb) ? null : err(ssb.orbit, jdUtc, truth),
      selected: err(body.orbit, jdUtc, truth),
      relative: err(body.orbit, jdUtc, truth) / distanceKm,
      selectedSet: keplerianSetAt(body.orbit, jdUtc).derivation ?? 'source' })
  }
}

const quantile = (values, q) => { const sorted = values.filter(v => v !== null).sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null }
const fmt = (v) => v === null ? '—' : v >= 1e6 ? `${(v / 1e6).toFixed(2)}e6` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(v < 10 ? 2 : 0)
console.log(`\nPosition error in km (median / 90th percentile) about the propagation centre; ${uncovered} body-dates without SPK coverage.`)
const pct = (v) => v === null ? '—' : `${(100 * v).toPrecision(2)} %`
for (const group of ['filled', 'alternate', 'replaced']) {
  const inGroup = rows.filter(row => row.group === group)
  if (!inGroup.length) continue
  console.log(`\n${group} (${new Set(inGroup.map(row => row.id)).size} bodies)`)
  console.log('days from 2026-01-01 | source set | catalog about Sun | catalog about SSB | selected | selected / distance from centre')
  for (const offset of OFFSETS) {
    const at = inGroup.filter(row => row.offset === offset)
    if (!at.length) continue
    const cell = (key) => `${fmt(quantile(at.map(row => row[key]), 0.5))} / ${fmt(quantile(at.map(row => row[key]), 0.9))}`
    console.log(`${String(offset).padStart(6)} | ${cell('own')} | ${cell('sun')} | ${cell('ssb')} | ${cell('selected')} | ${pct(quantile(at.map(row => row.relative), 0.5))} / ${pct(quantile(at.map(row => row.relative), 0.9))}`)
  }
}
console.log('\nBuilt-in bodies with a catalog set, source → selected (km):')
for (const id of [...new Set(rows.filter(row => row.group !== 'filled').map(row => row.id))]) {
  const at = rows.filter(row => row.id === id)
  console.log(`${id.padEnd(10)} ${at.map(row => `${row.offset}: ${fmt(row.own)}→${fmt(row.selected)}`).join('  ')}`)
}
const out = arg('--json')
if (out) fs.writeFileSync(out, JSON.stringify({ epochJd: EPOCH, offsets: OFFSETS, uncovered, rows }, null, 1))
