// Checks of the catalog fallback ellipses (src/engine/ephemeris/catalogOsculation.ts, src/data/catalogOsculation.ts,
// src/lib/keplerianSet.ts). Run: node --experimental-strip-types --test tests/catalog-osculation.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solarBodies, solarState, solarCatalogSources } from '@dajiaohuang/orbcraft/solar/catalog'
import { equatorialToEcliptic } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { osculateFromCatalog, catalogIndex, isOsculationSkip, type OsculationCatalog } from '../src/engine/ephemeris/catalogOsculation.ts'
import { applyCatalogOsculation, catalogOsculationEntry } from '../src/data/catalogOsculation.ts'
import { keplerianSetAt } from '../src/lib/keplerianSet.ts'
import data from '../src/data/catalogOsculation.json' with { type: 'json' }
import type { CelestialBody, KeplerianOrbit } from '../src/types.ts'

const AU = 149_597_870.7
const RAD = Math.PI / 180
const catalog: OsculationCatalog = { epochJd: solarCatalogSources.epochJd, bodies: solarBodies, state: solarState }

/** Independent Kepler propagation (Newton on E), AU in the elements' frame. */
function position(orbit: KeplerianOrbit, tdb: number) {
  const M = (orbit.meanAnomalyDeg + orbit.meanMotionDegPerDay * (tdb - orbit.epochJd)) * RAD, e = orbit.eccentricity
  let E = M
  for (let i = 0; i < 50; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E))
  const x = orbit.semiMajorAxisAU * (Math.cos(E) - e), y = orbit.semiMajorAxisAU * Math.sqrt(1 - e * e) * Math.sin(E)
  const [w, O, i] = [orbit.argPeriapsisDeg * RAD, orbit.ascendingNodeDeg * RAD, orbit.inclinationDeg * RAD]
  return [
    (Math.cos(w) * Math.cos(O) - Math.sin(w) * Math.sin(O) * Math.cos(i)) * x + (-Math.sin(w) * Math.cos(O) - Math.cos(w) * Math.sin(O) * Math.cos(i)) * y,
    (Math.cos(w) * Math.sin(O) + Math.sin(w) * Math.cos(O) * Math.cos(i)) * x + (-Math.sin(w) * Math.sin(O) + Math.cos(w) * Math.cos(O) * Math.cos(i)) * y,
    Math.sin(w) * Math.sin(i) * x + Math.cos(w) * Math.sin(i) * y,
  ]
}
const relative = (id: string, centre: string) => {
  const a = solarState(id)!, b = solarState(centre)!
  return equatorialToEcliptic([0, 1, 2].map(k => a.positionKm[k] - b.positionKm[k]) as [number, number, number])
}

test('at the catalog epoch the ellipse reproduces the SPK state about the parent, for every fill and alternate', () => {
  let checked = 0
  for (const [id, entry] of Object.entries({ ...data.fills, ...data.alternates })) {
    if (entry.systemMembers) continue // a barycentre, checked below
    const truth = relative(entry.catalogId, entry.centre)
    const p = position(entry.orbit as KeplerianOrbit, entry.orbit.epochJd).map(v => v * AU)
    const error = Math.hypot(p[0] - truth[0], p[1] - truth[1], p[2] - truth[2])
    assert.ok(error < 1e-6 * Math.hypot(...truth) + 1e-3, `${id}: ${error} km`)
    checked++
  }
  assert.ok(checked > 300, `${checked} bodies`)
})

test('a heliocentric body with moons is osculated at its system barycentre', () => {
  const pluto = osculateFromCatalog({ id: 'pluto' }, catalog, { heliocentricCentre: 'sun' })
  assert.ok(!isOsculationSkip(pluto))
  assert.deepEqual(pluto.systemMembers.slice(0, 1), ['naif:901'])
  assert.equal(pluto.gmBasis, 'sun-plus-system')
  // The barycentre is within Pluto–Charon distance (19,600 km) of Pluto, well off Pluto's own centre.
  const p = position(pluto.orbit, catalog.epochJd).map(v => v * AU), truth = relative('pluto', 'sun')
  const offset = Math.hypot(p[0] - truth[0], p[1] - truth[1], p[2] - truth[2])
  assert.ok(offset > 1000 && offset < 19600, `${offset} km`)
  // Without the moons the same body is its own centre point.
  const alone = osculateFromCatalog({ id: 'pluto' }, { ...catalog, bodies: catalog.bodies.filter(b => b.parentId !== 'pluto') }, { heliocentricCentre: 'sun' })
  assert.ok(!isOsculationSkip(alone) && alone.systemMembers.length === 0 && alone.gmBasis === 'sun-plus-system')
})

test('barycentric centre uses the summed catalog GM and no Sun subtraction', () => {
  const index = catalogIndex(catalog)
  const ssb = osculateFromCatalog({ id: 'ceres' }, catalog, { heliocentricCentre: 'ssb', index })
  assert.ok(!isOsculationSkip(ssb))
  assert.equal(ssb.centre, 'ssb')
  assert.ok(Math.abs(ssb.gmKm3S2 - index.allGmKm3S2) < 1e-6)
  assert.ok(ssb.gmKm3S2 > 132712440041 && ssb.gmKm3S2 < 132712440041 * 1.0015)
})

test('skips are named: unknown body, parent without GM, unbound orbit', () => {
  assert.deepEqual(osculateFromCatalog({ id: 'nowhere' }, catalog, { heliocentricCentre: 'sun' }), { reason: 'not-in-catalog' })
  const noGm: OsculationCatalog = { ...catalog, bodies: catalog.bodies.map(b => b.id === 'mars' ? { ...b, gmM3S2: null } : b) }
  assert.deepEqual(osculateFromCatalog({ id: 'naif:401', parentId: 'mars' }, noGm, { heliocentricCentre: 'sun' }), { reason: 'parent-gm-unknown' })
  // 2I/Borisov is hyperbolic: no ellipse is made for it.
  assert.deepEqual(osculateFromCatalog({ id: 'borisov' }, catalog, { heliocentricCentre: 'sun' }), { reason: 'not-elliptic' })
  for (const reason of Object.values(data.skipped)) assert.ok(['not-in-catalog', 'no-catalog-state', 'parent-not-in-catalog', 'parent-gm-unknown', 'not-elliptic'].includes(reason))
})

test('the catalog inputs are not modified', () => {
  const before = JSON.stringify(solarState('io'))
  osculateFromCatalog({ id: 'io', parentId: 'jupiter' }, catalog, { heliocentricCentre: 'sun' })
  assert.equal(JSON.stringify(solarState('io')), before)
})

test('nearest epoch selection; ties keep the source set', () => {
  const source = { model: 'keplerian', epochJd: 2451545, semiMajorAxisAU: 1, eccentricity: 0.1, inclinationDeg: 0, ascendingNodeDeg: 0, argPeriapsisDeg: 0, meanAnomalyDeg: 0, meanMotionDegPerDay: 1 } as KeplerianOrbit
  const later = { ...source, epochJd: 2461041.5, derivation: 'catalog-osculating' as const }
  const orbit = { ...source, alternates: [later] }
  assert.equal(keplerianSetAt(orbit, 2451545 + 10), orbit)
  assert.equal(keplerianSetAt(orbit, 2461041.5 - 10), later)
  assert.equal(keplerianSetAt(orbit, (2451545 + 2461041.5) / 2), orbit)
  assert.equal(keplerianSetAt(source, 2461041.5), source)
  assert.equal(keplerianSetAt(orbit, Number.NaN), orbit)
})

test('applying the data copies bodies and keeps source sets', () => {
  const io: CelestialBody = { id: 'io', name: 'Io', kind: 'moon', color: '#fff', size: 1, source: 'horizons', parentId: 'jupiter',
    orbit: { model: 'keplerian', epochJd: 2451545, semiMajorAxisAU: 0.0028, eccentricity: 0.004, inclinationDeg: 2, ascendingNodeDeg: 0, argPeriapsisDeg: 0, meanAnomalyDeg: 0, meanMotionDegPerDay: 203 } }
  const fillId = Object.keys(data.fills)[0]
  const inventory: CelestialBody = { id: fillId, name: fillId, kind: 'moon', color: '#fff', size: 1, source: 'jpl-satellite-inventory' }
  const ceres: CelestialBody = { ...io, id: 'ceres', source: 'curated-approx', parentId: undefined }
  const input = [io, inventory, ceres]
  const frozen = JSON.stringify(input)
  const [ioOut, inventoryOut, ceresOut] = applyCatalogOsculation(input)
  assert.equal(JSON.stringify(input), frozen)
  assert.ok(ioOut.orbit?.model === 'keplerian' && ioOut.orbit.epochJd === 2451545 && ioOut.orbit.alternates?.[0].derivation === 'catalog-osculating')
  assert.ok(inventoryOut.orbit?.model === 'keplerian' && inventoryOut.orbit.derivation === 'catalog-osculating' && inventoryOut.dataEpochLabel?.includes('not an ephemeris'))
  assert.ok(ceresOut.orbit?.model === 'keplerian' && ceresOut.orbit.derivation === 'catalog-osculating')
  assert.equal(catalogOsculationEntry('ceres')?.centre, 'sun')
  // A body that already has an orbit is never filled.
  const owned = applyCatalogOsculation([{ ...inventory, orbit: io.orbit }])[0]
  assert.equal(owned.orbit, io.orbit)
})

test('the data file records its catalog and counts', () => {
  assert.equal(data.source.epochJd, solarCatalogSources.epochJd)
  assert.equal(data.source.states.sha256, solarCatalogSources.catalogs.states.sha256)
  assert.equal(data.counts.fills, Object.keys(data.fills).length)
  assert.equal(data.counts.alternates, Object.keys(data.alternates).length)
  assert.equal(data.counts.replacements, Object.keys(data.replacements).length)
  assert.ok(data.counts.fills >= 300)
})
