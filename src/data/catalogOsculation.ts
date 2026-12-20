// Applies src/data/catalogOsculation.json (written by scripts/generate-catalog-osculation.mjs) to the built-in
// bodies. Fills give an orbit to inventory bodies that had none; alternates add a second element set to built-in
// fixed ellipses far from the catalog epoch; replacements stand in for the curated dwarf-planet elements, which
// measured millions of km from SPK (the curated sets stay in `sourceMajorBodies`). Bodies are copied, never modified.
import data from './catalogOsculation.json' with { type: 'json' }
import type { CelestialBody, KeplerianOrbit } from '../types'

type Entry = { catalogId: string; centre: string; gmKm3S2: number; gmBasis: string; systemMembers?: string[]; orbit: KeplerianOrbit }
const fills = data.fills as unknown as Record<string, Entry>
const alternates = data.alternates as unknown as Record<string, Entry>
const replacements = data.replacements as unknown as Record<string, Entry>

export const CATALOG_OSCULATION_SOURCE = data.source
export const CATALOG_OSCULATION_EPOCH_LABEL =
  `JD ${data.source.epochJd} TDB (${data.source.epochIso.slice(0, 10)}) · two-body osculating ellipse from Orbcraft ${data.source.version} Solar catalog SPK state; not an ephemeris`

export function catalogOsculationEntry(id: string): Entry | undefined {
  return fills[id] ?? alternates[id] ?? replacements[id]
}

export function applyCatalogOsculation(bodies: readonly CelestialBody[]): CelestialBody[] {
  return bodies.map((body) => {
    const fill = fills[body.id]
    if (fill && !body.orbit) return { ...body, orbit: fill.orbit, dataEpochLabel: CATALOG_OSCULATION_EPOCH_LABEL }
    const replacement = replacements[body.id]
    if (replacement && body.orbit?.model === 'keplerian') return { ...body, orbit: replacement.orbit, dataEpochLabel: CATALOG_OSCULATION_EPOCH_LABEL }
    const alternate = alternates[body.id]
    if (alternate && body.orbit?.model === 'keplerian') return { ...body, orbit: { ...body.orbit, alternates: [alternate.orbit] } }
    return body
  })
}
