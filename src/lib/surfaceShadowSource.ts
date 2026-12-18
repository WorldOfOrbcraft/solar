// The states behind the surface map's eclipse shadows (src/lib/surfaceShadow.ts): the mapped body, the Sun and every
// body that can shade it, from Solar's position resolver at the simulation's UTC instant, then into the mapped body's
// IAU frame by the pinned PCK. These are the states and the attitude the 3D Explorer's globes are lit and shaded by
// (src/lib/observedLight.ts, src/lib/observedShadow.ts), and the same radii (observedGlobeRadius).
//
// Light time: the Sun and each caster are taken where they were when the light now reaching the mapped body passed
// them, the body itself at t. The solver is shared with the 3D globes (src/lib/shadowLightTime.ts, Solar's
// receptionLightTime, converged to 1 µs); `shadowStatesAt` below gives both views the same states. Without it the
// Moon's shadow on Earth lands about 30 km off (it moves about 1 km/s over the 1.3 s the light takes); see
// docs/surface-shadow.md for the measured offsets.
//
// Only ephemeris states count: the JPL SPK kernels, or in the segmented Web build Solar's verified fit of them. A body
// with only a two-body forecast, a schematic orbit or nothing at this instant is never used to draw a shadow; it is
// listed as missing, so that an empty map is not read as "no eclipse".
import { eclipticToEquatorial } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { BODY_PHYSICAL } from '../data/physical'
import { kernelCoverage, kernelFilesForBodies } from '../engine/ephemeris/kernelStore'
import { approximationForBody, predictionForBody } from '../engine/ephemeris/segmentedStore'
import { AU_IN_KM } from '../engine/units'
import type { BodyId, CelestialBody, Vector3 } from '../types'
import { bodyPositionOrNull, createBodyPositionResolver } from './ephemeris'
import { observedGlobeRadius } from './observedBodies'
import { lightTimeOffset, shadowLightTimeState, type LightTimeState, type Xyz } from './shadowLightTime'
import { bodyFixedFromEquatorial, type ShadowGeometry } from './surfaceShadow'
import { SEGMENTED_WEB } from './webExecution'

export type ShadowSource =
  | { status: 'ready'; geometry: ShadowGeometry; missing: string[] }
  | { status: 'unavailable'; reason: 'no-receiver-state' | 'no-sun' | 'no-attitude' | 'no-radius'; missing: string[] }

/** Whether a body's state at the instant is an ephemeris state, and which. */
export function ephemerisKind(body: CelestialBody, utcJd: number): ShadowGeometry['source'] | null {
  if (SEGMENTED_WEB) {
    const approximation = approximationForBody(body.id, utcJd)
    return approximation.segment && !predictionForBody(body.id, utcJd) ? 'segmented' : null
  }
  return kernelCoverage(body, utcJd).model === 'jpl-spk' ? 'jpl-spk' : null
}

/**
 * Bodies that can shade the mapped body: its satellites, and for a satellite its planet and the planet's other
 * satellites. A transit of an inner planet across the Sun is left out: it removes well under a thousandth of the disc.
 */
export function shadowCandidates(receiver: CelestialBody, bodiesById: ReadonlyMap<BodyId, CelestialBody>): CelestialBody[] {
  const parent = receiver.parentId && receiver.parentId !== 'sun' ? receiver.parentId : null
  const out: CelestialBody[] = []
  for (const body of bodiesById.values()) {
    if (body.id === receiver.id || body.id === 'sun' || body.kind === 'spacecraft' || body.isCatalogBody) continue
    if (body.parentId === receiver.id || (parent && (body.id === parent || body.parentId === parent))) out.push(body)
  }
  return out
}

/** Kernel files that would give the missing candidates a state (for an explicit "load" action). */
export function missingKernelFiles(ids: readonly string[], bodiesById: ReadonlyMap<BodyId, CelestialBody>) {
  return kernelFilesForBodies(ids.map(id => bodiesById.get(id)).filter((body): body is CelestialBody => !!body))
}

export type ShadowBodyState = { body: CelestialBody; kind: ShadowGeometry['source']; radiusKm: number; state: LightTimeState }
export type ShadowStates = {
  /** The mapped body's centre at t, ECLIPJ2000 AU (Solar's resolver frame). */
  centre: Vector3
  source: ShadowGeometry['source']
  sun: LightTimeState | null
  /** Candidates with an ephemeris state at the emission instant. */
  casters: ShadowBodyState[]
  /** Candidates without one: no ephemeris state at t, at t - τ, or no radius. Never drawn from a guess. */
  missing: string[]
}

/**
 * The Sun and every candidate caster at their light-time states for a shadow on `receiverId` at a UTC Julian day, from
 * Solar's position resolver (ECLIPJ2000 AU). Both the 2D map and the 3D globes take their shadows from this.
 */
export function shadowStatesAt(receiverId: string, utcJd: number, bodiesById: ReadonlyMap<BodyId, CelestialBody>):
  | { status: 'ready'; states: ShadowStates }
  | { status: 'unavailable'; reason: 'no-receiver-state'; missing: string[] } {
  const receiver = bodiesById.get(receiverId)
  const candidates = receiver ? shadowCandidates(receiver, bodiesById) : []
  const source = receiver && Number.isFinite(utcJd) ? ephemerisKind(receiver, utcJd) : null
  if (!receiver || !source) return { status: 'unavailable', reason: 'no-receiver-state', missing: candidates.map(body => body.id) }
  const registry = bodiesById as Map<BodyId, CelestialBody>
  const resolvers = new Map<number, (id: BodyId) => Vector3>()
  const resolverAt = (jd: number) => {
    let resolve = resolvers.get(jd)
    if (!resolve) resolvers.set(jd, resolve = createBodyPositionResolver(registry, jd))
    return resolve
  }
  const centre = bodyPositionOrNull(resolverAt(utcJd), receiverId)
  if (!centre) return { status: 'unavailable', reason: 'no-receiver-state', missing: candidates.map(body => body.id) }
  // Offsets are seconds of the UTC day the resolver takes. A caster's state at the emission instant must itself be an
  // ephemeris state (one whose segment or kernel starts inside the light time is missing, not extrapolated); the Sun
  // is the resolver's own (the segmented build's heliocentric origin).
  const state = (id: BodyId, gate: CelestialBody | null) => shadowLightTimeState({
    receiver: centre, unitKm: AU_IN_KM,
    positionAt: offset => {
      const jd = utcJd + offset / 86_400
      return offset === 0 || !gate || ephemerisKind(gate, jd) ? bodyPositionOrNull(resolverAt(jd), id) : null
    },
  })
  const sunState = bodiesById.has('sun') ? state('sun', null) : null
  const casters: ShadowBodyState[] = []
  const missing: string[] = []
  let worst: ShadowGeometry['source'] = source
  for (const body of candidates) {
    const kind = ephemerisKind(body, utcJd)
    const km = observedGlobeRadius(body)?.km
    const light = kind && km && km > 0 ? state(body.id, body) : null
    if (!kind || !light || light.mode !== 'retarded' || !(km && km > 0)) { missing.push(body.id); continue }
    if (kind === 'segmented') worst = 'segmented'
    casters.push({ body, kind, radiusKm: km, state: light })
  }
  return { status: 'ready', states: { centre, source: worst, sun: sunState?.mode === 'retarded' ? sunState : null, casters, missing } }
}

/**
 * The geometry at a UTC Julian day. `j2000ToBodyFixed` is the PCK's row-major rotation for the mapped body at that
 * instant (observedAttitudeModels), or null when the PCK has no model.
 */
export function shadowSourceAt(receiverId: string, utcJd: number, bodiesById: Map<BodyId, CelestialBody>, j2000ToBodyFixed: readonly number[] | null): ShadowSource {
  const receiver = bodiesById.get(receiverId)
  if (!receiver || !Number.isFinite(utcJd)) return { status: 'unavailable', reason: 'no-receiver-state', missing: [] }
  const radius = observedGlobeRadius(receiver)?.km
  if (!(radius && radius > 0)) return { status: 'unavailable', reason: 'no-radius', missing: [] }
  if (!ephemerisKind(receiver, utcJd)) return { status: 'unavailable', reason: 'no-receiver-state', missing: shadowCandidates(receiver, bodiesById).map(body => body.id) }
  if (!j2000ToBodyFixed) return { status: 'unavailable', reason: 'no-attitude', missing: [] }
  const resolved = shadowStatesAt(receiverId, utcJd, bodiesById)
  if (resolved.status !== 'ready') return { status: 'unavailable', reason: 'no-receiver-state', missing: resolved.missing }
  const { centre, sun, casters, missing, source } = resolved.states
  if (!sun) return { status: 'unavailable', reason: 'no-sun', missing: [] }
  // ECLIPJ2000 AU relative to the mapped body → km → J2000 equatorial → IAU body-fixed.
  const local = (p: Xyz) =>
    bodyFixedFromEquatorial(eclipticToEquatorial([(p.x - centre.x) * AU_IN_KM, (p.y - centre.y) * AU_IN_KM, (p.z - centre.z) * AU_IN_KM]), j2000ToBodyFixed)
  return {
    status: 'ready', missing,
    geometry: {
      epochUtcJd: utcJd, receiverId, receiverRadiusKm: radius, sunKm: local(sun.position), sunRadiusKm: BODY_PHYSICAL.sun.radiusKm,
      casters: casters.map(({ body, radiusKm, state }) => ({ id: body.id, positionKm: local(state.position), radiusKm })), source, lightTime: true,
    },
  }
}

/** Light-time offsets for the 3D globes (src/lib/observedShadow.ts): emission minus reception, ECLIPJ2000 AU. */
export type ShadowLightTimeOffsets = {
  epochUtcJd: number
  receiverId: string
  /** The Sun's offset, or null when its state at the emission instant is unknown (the globe then says so). */
  sun: readonly [number, number, number] | null
  /** Offsets of the candidates that have an ephemeris state at the emission instant. */
  casters: ReadonlyMap<string, readonly [number, number, number]>
  /** Every candidate caster (the same set as the 2D map's). */
  candidates: readonly string[]
  /** Candidates with no ephemeris state here; the 3D globe draws them at their scene state, labelled instantaneous. */
  missing: readonly string[]
}

export function shadowLightTimeOffsets(receiverId: string, utcJd: number, bodiesById: ReadonlyMap<BodyId, CelestialBody>): ShadowLightTimeOffsets | null {
  const receiver = bodiesById.get(receiverId)
  if (!receiver) return null
  const candidates = shadowCandidates(receiver, bodiesById).map(body => body.id)
  const resolved = shadowStatesAt(receiverId, utcJd, bodiesById)
  if (resolved.status !== 'ready') return { epochUtcJd: utcJd, receiverId, sun: null, casters: new Map(), candidates, missing: resolved.missing }
  const { sun, casters, missing } = resolved.states
  return {
    epochUtcJd: utcJd, receiverId, sun: sun ? lightTimeOffset(sun) : null,
    casters: new Map(casters.map(({ body, state }) => [body.id, lightTimeOffset(state)])), candidates, missing,
  }
}
