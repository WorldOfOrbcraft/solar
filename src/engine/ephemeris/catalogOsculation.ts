// Two-body osculating ellipses from one SPK state of Orbcraft's Solar System catalog
// (`@dajiaohuang/orbcraft/solar/catalog`: geometric J2000/ICRF states about the solar-system barycentre at
// JD 2461041.5 TDB = 2026-01-01, read from JPL kernels; GM from gm_de440 or SBDB). The ellipse matches the SPK
// state exactly at that epoch and drifts from the real path as perturbations accumulate; it is a fallback for
// dates without a loaded kernel, not an ephemeris. Inputs are never modified.
//
// Centres. A moon is osculated about its parent body's centre with μ = GM(parent) + GM(moon). A body that orbits
// the Sun is osculated about either the Sun ('sun': μ = GM☉ + GM(system)) or the solar-system barycentre ('ssb':
// μ = the sum of every catalog GM, the usual choice for distant bodies, Murray & Dermott 1999 §2.10). When the
// catalog has moons with GM around a heliocentric body, the state osculated is that of the system barycentre
// (body + those moons, GM-weighted): Charon moves Pluto by about 2,100 km, and the 0.02 km/s of that wobble would
// otherwise bend Pluto's heliocentric ellipse by about 1 % in semi-major axis.
import { equatorialToEcliptic } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { AU_IN_KM, SECONDS_PER_DAY } from '../units.ts'
import { stateToOsculatingElements } from './osculating.ts'
import type { KeplerianOrbit, Vector3 } from '../../types'

/** The part of `@dajiaohuang/orbcraft/solar/catalog` this module reads, so tests can pass a small catalog. */
export type OsculationCatalog = {
  epochJd: number
  bodies: readonly { id: string; naif: number | null; systemNaif: number | null; parentId: string | null; gmM3S2: number | null; aliases?: readonly string[] }[]
  state: (id: string) => { positionKm: readonly [number, number, number]; velocityKmS: readonly [number, number, number] } | undefined
}

export type OsculationTarget = { id: string; naifId?: number; parentId?: string }
export type HeliocentricCentre = 'sun' | 'ssb'

export type CatalogOsculation = {
  orbit: KeplerianOrbit
  /** Catalog id of the body whose state was used (for a system: its primary). */
  catalogId: string
  /** Catalog id of the centre: the parent body, 'sun', or 'ssb'. */
  centre: string
  gmKm3S2: number
  gmBasis: 'parent-plus-body' | 'parent-only' | 'sun-plus-system' | 'sun-only' | 'all-catalog-gm'
  /** Catalog ids of the moons whose GM-weighted states moved the osculated point to the system barycentre. */
  systemMembers: string[]
}

export type OsculationSkip = { reason: 'not-in-catalog' | 'no-catalog-state' | 'parent-not-in-catalog' | 'parent-gm-unknown' | 'not-elliptic' }

type CatalogBody = OsculationCatalog['bodies'][number]

export function catalogIndex(catalog: OsculationCatalog) {
  const byId = new Map<string, CatalogBody>(), byNaif = new Map<number, CatalogBody>(), bySystem = new Map<number, CatalogBody>()
  for (const body of catalog.bodies) {
    byId.set(body.id, body)
    for (const alias of body.aliases ?? []) if (!byId.has(alias)) byId.set(alias, body)
    if (body.naif !== null) byNaif.set(body.naif, body)
    if (body.systemNaif !== null) bySystem.set(body.systemNaif, body)
  }
  const moonsOf = new Map<string, CatalogBody[]>()
  for (const body of catalog.bodies) if (body.parentId) moonsOf.set(body.parentId, [...(moonsOf.get(body.parentId) ?? []), body])
  const find = (id: string, naifId?: number) => byId.get(id) ?? (naifId !== undefined ? byNaif.get(naifId) ?? bySystem.get(naifId) : undefined)
  let allGm = 0
  for (const body of catalog.bodies) if (body.gmM3S2 !== null && Number.isFinite(body.gmM3S2)) allGm += body.gmM3S2
  return { find, moonsOf, allGmKm3S2: allGm / 1e9 }
}

const km = (gmM3S2: number | null) => gmM3S2 === null || !Number.isFinite(gmM3S2) || gmM3S2 <= 0 ? null : gmM3S2 / 1e9
const vec = ([x, y, z]: readonly number[]): Vector3 => ({ x, y, z })
const ecliptic = (v: Vector3): Vector3 => { const [x, y, z] = equatorialToEcliptic([v.x, v.y, v.z]); return { x, y, z } }

/**
 * Osculating elements of `target` about the centre the site propagates it from (its `parentId`, else the Sun),
 * in the scene's J2000 ecliptic frame, at the catalog epoch (TDB).
 */
export function osculateFromCatalog(target: OsculationTarget, catalog: OsculationCatalog, options: { heliocentricCentre: HeliocentricCentre; index?: ReturnType<typeof catalogIndex> }): CatalogOsculation | OsculationSkip {
  const index = options.index ?? catalogIndex(catalog)
  const body = index.find(target.id, target.naifId)
  if (!body) return { reason: 'not-in-catalog' }
  const own = catalog.state(body.id)
  if (!own) return { reason: 'no-catalog-state' }
  const heliocentric = !target.parentId || target.parentId === 'sun'
  const parent = heliocentric ? index.find('sun') : index.find(target.parentId!)
  if (!parent) return { reason: 'parent-not-in-catalog' }
  const parentState = catalog.state(parent.id)
  if (!parentState) return { reason: 'parent-not-in-catalog' }

  let position = vec(own.positionKm), velocity = vec(own.velocityKmS)
  const bodyGm = km(body.gmM3S2)
  let systemGm = bodyGm ?? 0
  const systemMembers: string[] = []
  if (heliocentric && bodyGm !== null) {
    // GM-weighted barycentre of the body and its catalog moons that have both a GM and a state.
    let px = position.x * bodyGm, py = position.y * bodyGm, pz = position.z * bodyGm
    let vx = velocity.x * bodyGm, vy = velocity.y * bodyGm, vz = velocity.z * bodyGm
    for (const moon of index.moonsOf.get(body.id) ?? []) {
      const gm = km(moon.gmM3S2), state = catalog.state(moon.id)
      if (gm === null || !state) continue
      px += state.positionKm[0] * gm; py += state.positionKm[1] * gm; pz += state.positionKm[2] * gm
      vx += state.velocityKmS[0] * gm; vy += state.velocityKmS[1] * gm; vz += state.velocityKmS[2] * gm
      systemGm += gm
      systemMembers.push(moon.id)
    }
    if (systemMembers.length) {
      position = { x: px / systemGm, y: py / systemGm, z: pz / systemGm }
      velocity = { x: vx / systemGm, y: vy / systemGm, z: vz / systemGm }
    }
  }

  let centre: string, gm: number, gmBasis: CatalogOsculation['gmBasis']
  if (heliocentric && options.heliocentricCentre === 'ssb') {
    centre = 'ssb'; gm = index.allGmKm3S2; gmBasis = 'all-catalog-gm'
  } else {
    const parentGm = km(parent.gmM3S2)
    if (parentGm === null) return { reason: 'parent-gm-unknown' }
    position = { x: position.x - parentState.positionKm[0], y: position.y - parentState.positionKm[1], z: position.z - parentState.positionKm[2] }
    velocity = { x: velocity.x - parentState.velocityKmS[0], y: velocity.y - parentState.velocityKmS[1], z: velocity.z - parentState.velocityKmS[2] }
    centre = heliocentric ? 'sun' : parent.id
    gm = parentGm + systemGm
    gmBasis = heliocentric ? (systemGm > 0 ? 'sun-plus-system' : 'sun-only') : (bodyGm !== null ? 'parent-plus-body' : 'parent-only')
  }
  const p = ecliptic(position), v = ecliptic(velocity)
  const elements = stateToOsculatingElements(
    { x: p.x / AU_IN_KM, y: p.y / AU_IN_KM, z: p.z / AU_IN_KM },
    { x: v.x * SECONDS_PER_DAY / AU_IN_KM, y: v.y * SECONDS_PER_DAY / AU_IN_KM, z: v.z * SECONDS_PER_DAY / AU_IN_KM },
    gm * SECONDS_PER_DAY ** 2 / AU_IN_KM ** 3,
  )
  if (!elements) return { reason: 'not-elliptic' }
  return {
    orbit: { model: 'keplerian', epochJd: catalog.epochJd, epochTimeScale: 'TDB', ...elements, derivation: 'catalog-osculating' },
    catalogId: body.id, centre, gmKm3S2: gm, gmBasis, systemMembers,
  }
}

export function isOsculationSkip(value: CatalogOsculation | OsculationSkip): value is OsculationSkip {
  return 'reason' in value
}
