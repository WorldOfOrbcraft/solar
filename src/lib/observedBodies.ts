// Which bodies can carry a measured surface, and the radius their globe is drawn from.
//
// Solar's own cited radius (`src/data/physical.ts`, through the body registry) always wins. Only a body Solar has no
// radius for takes one from Orbcraft's Solar System catalog (`@dajiaohuang/orbcraft/solar/catalog`: JPL planetary and
// satellite physical parameters, SBDB, or pck00011), and only one the catalog itself states with its source. That is a
// one-way supplement for drawing the globe: nothing is written back to Solar's registry or physical table, and a body
// the catalog has no radius for keeps its marker. The catalog (about 200 kB) is loaded only when such a body is first
// watched, never with the first screen.
import type { CelestialBody } from '../types'
import { naifFromBodyId } from './observedSurface.ts'

type Catalog = typeof import('@dajiaohuang/orbcraft/solar/catalog')
export type ObservedRadius = {
  km: number
  /** 'solar': Solar's own physical table. 'orbcraft-catalog': the shared catalog, with the source it names. */
  origin: 'solar' | 'orbcraft-catalog'
  /** Catalog source id and reference (`jpl-sat-phys`, `public/packs/solar/moon-elements/catalog.json#io`). */
  source?: string
  ref?: string
  basis?: 'measured' | 'derived'
}

let catalog: Catalog | null = null
let loading: Promise<Catalog | null> | null = null
let failure: string | null = null

/** Starts reading the catalog once; resolves to null (and records why) when it cannot be read. */
export function loadObservedCatalog(load: () => Promise<Catalog> = () => import('@dajiaohuang/orbcraft/solar/catalog')): Promise<Catalog | null> {
  if (catalog) return Promise.resolve(catalog)
  loading ??= load().then(module => { catalog = module; failure = null; return module }, (error: unknown) => {
    failure = error instanceof Error ? error.message : String(error)
    loading = null
    return null
  })
  return loading
}
export function observedCatalogReady() { return catalog !== null }
export function observedCatalogFailure() { return failure }
/** For checks: forget the loaded catalog. */
export function resetObservedCatalog(module: Catalog | null = null) { catalog = module; loading = null; failure = null }

/** Kinds that can carry a measured global image. Stars never do. */
export function canCarryObservedSurface(body: Pick<CelestialBody, 'kind'>) {
  return body.kind === 'planet' || body.kind === 'dwarfPlanet' || body.kind === 'moon' || body.kind === 'asteroid'
}

// Solar numbers numbered asteroids 2000000 + n (as in its body inventory); the catalog uses the SPK small-body ID 20000000 + n.
function catalogKeys(body: Pick<CelestialBody, 'id' | 'naifId'>): (string | number)[] {
  const keys: (string | number)[] = [body.id]
  const naif = body.naifId ?? naifFromBodyId(body.id)
  if (naif !== undefined) {
    keys.push(naif)
    if (naif > 2_000_000 && naif < 3_000_000) keys.push(20_000_000 + (naif - 2_000_000))
  }
  return keys
}

/** The catalog's own radius of a body (when the catalog is loaded and states one), unchanged apart from m → km. */
export function catalogRadius(body: Pick<CelestialBody, 'id' | 'naifId'>, from: Catalog | null = catalog): ObservedRadius | null {
  if (!from) return null
  for (const key of catalogKeys(body)) {
    const entry = from.solarBody(key)
    if (!entry) continue
    const provenance = entry.provenance.radiusM
    if (!(entry.radiusM !== null && entry.radiusM > 0) || !provenance) return null
    return { km: entry.radiusM / 1000, origin: 'orbcraft-catalog', source: provenance.source, ref: provenance.ref, basis: provenance.basis }
  }
  return null
}

/** The radius a globe of this body is drawn from: Solar's own first, else the catalog's (null when neither has one). */
export function observedGlobeRadius(body: Pick<CelestialBody, 'id' | 'naifId' | 'radiusKm'>, from: Catalog | null = catalog): ObservedRadius | null {
  if (body.radiusKm && body.radiusKm > 0) return { km: body.radiusKm, origin: 'solar' }
  return catalogRadius(body, from)
}
