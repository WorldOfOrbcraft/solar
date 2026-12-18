// The 2D surface map and the 3D globes draw an eclipse from the same light-time states (src/lib/shadowLightTime.ts):
// checked against the offline JPL kernel and the pinned PCK at the April 2024 total and October 2023 annular eclipses,
// a clear day after, a body with no state at the emission instant (with and without a velocity) and a missing body.
// The 3D path runs the real observedShadow.ts on stand-in markers placed as TrajectoryCanvas3D places them.
// Run: node --experimental-strip-types --test tests/shadow-consistency.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { eclipticToEquatorial } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { WGS84, Ellipsoid } from '@dajiaohuang/orbcraft/geodesy'
import { eclipseVisibility, type EclipseField } from '@dajiaohuang/orbcraft/gpu/planet-discs'
import { SpkKernel } from '../src/engine/ephemeris/spk.ts'
import { createKernelResolver } from '../src/engine/ephemeris/kernelPool.ts'
import { utcJulianDayToEt } from '../src/engine/ephemeris/timeScales.ts'
import { loadPckOrientation } from '../src/data/loaders/pckOrientation.ts'
import { AU_IN_KM } from '../src/engine/units.ts'
import { bodyFixedFromEquatorial, prepareShadow, shadowAt, shadowAxisPoint, shadowShape, type ShadowGeometry, type Vec3 } from '../src/lib/surfaceShadow.ts'
import { lightTimeOffset, shadowLightTimeState, type LightTimeState, type Xyz } from '../src/lib/shadowLightTime.ts'
import { createObservedShadow, type ObservedEclipseState } from '../src/lib/observedShadow.ts'
import { globeOrientation, localFromBodyFixed, sceneFromEcliptic } from '../src/lib/observedAttitude.ts'
import type { ShadowLightTimeOffsets } from '../src/lib/surfaceShadowSource.ts'

const solar = resolve(import.meta.dirname, '..')
const bytes = (path: string) => { const b = readFileSync(resolve(solar, path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const kernel = { id: 'de440s', kernel: new SpkKernel(bytes('public/data/ephemerides/de440s-2000-01-01-2051-01-01.bsp')) }
const pck = await loadPckOrientation(bytes('src/data/pck00011.tpc'))
const RADIUS = { sun: 695700, earth: 6371.0, moon: 1737.4 }
const NAIF = { sun: 10, earth: 399, moon: 301 } as const
type Id = keyof typeof NAIF
const jd = (iso: string) => Date.parse(iso) / 86400000 + 2440587.5
const dms = (deg: number, min: number) => Math.sign(deg) * (Math.abs(deg) + min / 60)
const wgs84 = new Ellipsoid(WGS84.a, WGS84.f)
const earthShape = shadowShape('earth', RADIUS.earth)
// Barycentric (NAIF 0) ECLIPJ2000 km: an inertial frame, as the light-time equation assumes.
const stateAt = (id: Id, et: number) => createKernelResolver([kernel], et).relative(NAIF[id], 0)
const CASES = [
  { name: 'total 2024-04-08 18:54', at: '2024-04-08T18:54:00Z', lon: dms(-92, 17.6), lat: dms(35, 39.2), kind: 'total' },
  { name: 'annular 2023-10-14 17:30', at: '2023-10-14T17:30:00Z', lon: dms(-89, 3.4), lat: dms(18, 41.8), kind: 'annular' },
] as const

type Mode = 'instantaneous' | 'fixed-2' | 'shared'
/** States of the Sun and Moon for Earth at `iso`: no light time, the previous fixed two iterations, or the shared solver. */
function statesAt(iso: string, mode: Mode, receiver: Id = 'earth') {
  const et = utcJulianDayToEt(jd(iso))
  const centre = stateAt(receiver, et)!.position
  let evaluations = 0
  const at = (id: Id, offset: number) => { if (offset) evaluations++; return stateAt(id, et + offset)?.position ?? null }
  const one = (id: Id): LightTimeState => {
    if (mode === 'shared') return shadowLightTimeState({ receiver: centre, unitKm: 1, positionAt: offset => at(id, offset) })!
    let p = at(id, 0)!
    const now = p
    for (let i = 0; mode === 'fixed-2' && i < 2; i++) p = at(id, -Math.hypot(p.x - centre.x, p.y - centre.y, p.z - centre.z) / 299_792.458)!
    return { position: p, instantaneous: now, mode: mode === 'fixed-2' ? 'retarded' : 'instantaneous', lightTimeSeconds: 0, evaluations: 0 }
  }
  const other: Id = receiver === 'earth' ? 'moon' : 'earth'
  const sun = one('sun'), caster = one(other)
  return { et, centre, sun, caster, other, receiver, evaluations }
}
type States = ReturnType<typeof statesAt>

/** The 2D map's geometry from those states (as shadowSourceAt builds it). */
function geometryOf(s: States): ShadowGeometry {
  const rotation = pck.evaluate(NAIF[s.receiver], s.et)!.j2000ToBodyFixed
  const local = (p: Xyz): Vec3 => bodyFixedFromEquatorial(eclipticToEquatorial([p.x - s.centre.x, p.y - s.centre.y, p.z - s.centre.z]), rotation)
  return { epochUtcJd: 0, receiverId: s.receiver, receiverRadiusKm: RADIUS[s.receiver], sunKm: local(s.sun.position), sunRadiusKm: RADIUS.sun,
    casters: [{ id: s.other, positionKm: local(s.caster.position), radiusKm: RADIUS[s.other] }], source: 'jpl-spk', lightTime: true }
}

/**
 * The 3D path: markers at their states at t in the scene (relative AU, Earth as reference, sceneFromEcliptic), the
 * globe turned by the PCK, then the real observedShadow with or without light-time offsets. Returns the field it set.
 */
function globeField(s: States, offsets: ShadowLightTimeOffsets | null) {
  const rotation = pck.evaluate(NAIF[s.receiver], s.et)!.j2000ToBodyFixed
  const scene = (p: Xyz) => new THREE.Vector3(...sceneFromEcliptic([(p.x - s.centre.x) / AU_IN_KM, (p.y - s.centre.y) / AU_IN_KM, (p.z - s.centre.z) / AU_IN_KM]))
  const target = new THREE.Object3D(); target.userData.bodyId = s.receiver
  const caster = new THREE.Object3D(); caster.userData.physicalRadiusKm = RADIUS[s.other]; caster.position.copy(scene(s.caster.instantaneous))
  const sun = scene(s.sun.instantaneous)
  let field: EclipseField | undefined
  const globe = { planet: { radiusM: RADIUS[s.receiver] * 1000 }, quaternion: new THREE.Quaternion(...globeOrientation(rotation)!), userData: {} as Record<string, unknown>,
    setEclipse(value: EclipseField | undefined) { field = value } }
  const update = createObservedShadow()
  let calls = 0
  const provider = offsets ? () => { calls++; return offsets } : undefined
  update(globe as never, target, sun, new Map([[s.receiver, target], [s.other, caster]]), 2_460_000.5, provider)
  // A camera drag redraws at the same epoch: the offsets are not computed again.
  update(globe as never, target, sun, new Map([[s.receiver, target], [s.other, caster]]), 2_460_000.5, provider)
  return { field, state: globe.userData.observedEclipse as ObservedEclipseState | null, calls }
}
const offsetsOf = (s: States, missing = false): ShadowLightTimeOffsets => {
  const au = (o: [number, number, number]) => o.map(v => v / AU_IN_KM) as [number, number, number]
  return { epochUtcJd: 0, receiverId: s.receiver, sun: au(lightTimeOffset(s.sun)), casters: new Map(missing ? [] : [[s.other, au(lightTimeOffset(s.caster))]]),
    candidates: [s.other], missing: missing ? [s.other] : [] }
}
/** Visibility the globe's shader reads at a map position: the WGS 84 surface point in globe-local receiver radii. */
function globeVisibility(field: EclipseField | undefined, lon: number, lat: number) {
  const p = earthShape.body.surfacePoint([lon, lat]).map(v => v / 1000 / RADIUS.earth) as Vec3
  const [x, y, z] = localFromBodyFixed(p)
  return field ? eclipseVisibility(field, x, y, z) : 1
}

for (const c of CASES) test(`${c.name}: light time before and after, and the 3D globe reads the 2D probe's visibility`, () => {
  const offsets: Record<Mode, number> = { instantaneous: 0, 'fixed-2': 0, shared: 0 }
  let shared: States | null = null
  for (const mode of ['instantaneous', 'fixed-2', 'shared'] as const) {
    const s = statesAt(c.at, mode)
    if (mode === 'shared') shared = s
    const axis = shadowAxisPoint(prepareShadow(geometryOf(s), earthShape), 'moon')!
    offsets[mode] = wgs84.inverse([c.lon, c.lat], axis).distance / 1000
  }
  const s = shared!
  console.log(`# ${c.name}: axis offset from NASA ${offsets.instantaneous.toFixed(2)} km instantaneous, ${offsets['fixed-2'].toFixed(2)} km fixed 2 iterations, ${offsets.shared.toFixed(2)} km shared solver`)
  console.log(`#   light time Sun ${s.sun.lightTimeSeconds.toFixed(3)} s (${s.sun.evaluations} evaluations), Moon ${s.caster.lightTimeSeconds.toFixed(6)} s (${s.caster.evaluations}); offsets Sun ${Math.hypot(...lightTimeOffset(s.sun)).toFixed(1)} km, Moon ${Math.hypot(...lightTimeOffset(s.caster)).toFixed(3)} km`)
  assert.ok(offsets.instantaneous > 25, 'without light time the axis is tens of km off')
  assert.ok(offsets.shared < 10)
  assert.ok(Math.abs(offsets.shared - offsets['fixed-2']) < 0.01, 'the converged solver agrees with the earlier two iterations')
  assert.equal(s.sun.mode, 'retarded'); assert.equal(s.caster.mode, 'retarded')

  // 2D probe vs 3D globe on a line across the track: same field, same visibility.
  const prepared = prepareShadow(geometryOf(s), earthShape)
  const retarded = globeField(s, offsetsOf(s))
  const instant = globeField(s, null)
  assert.equal(retarded.state?.lightTime, 'retarded')
  assert.deepEqual(retarded.state?.instantaneous, [])
  assert.equal(retarded.calls, 1, 'offsets once per receiver and epoch')
  assert.equal(instant.state?.lightTime, 'instantaneous')
  let worst = 0, worstInstant = 0
  for (let k = -60; k <= 60; k++) {
    const lat = c.lat + k * 0.05
    const probe = shadowAt(prepared, c.lon, lat)!.visibility!
    worst = Math.max(worst, Math.abs(globeVisibility(retarded.field, c.lon, lat) - probe))
    worstInstant = Math.max(worstInstant, Math.abs(globeVisibility(instant.field, c.lon, lat) - probe))
  }
  console.log(`#   3D vs 2D visibility on a 6° line across the track: max |Δ| ${worst.toExponential(2)} with light time, ${worstInstant.toFixed(3)} without`)
  assert.ok(worst < 2e-3, `3D ${worst} from the 2D probe`)
  assert.ok(worstInstant > 1e-3 && worstInstant > 100 * worst, `light time changes the 3D visibility by ${worstInstant}`)
  const probe = shadowAt(prepared, c.lon, c.lat)!
  assert.equal(probe.kind, c.kind)
})

test('a clear day: no field in either view, visibility 1 at the same point', () => {
  const s = statesAt('2023-10-15T17:30:00Z', 'shared')
  const prepared = prepareShadow(geometryOf(s), earthShape)
  assert.equal(prepared.field, undefined)
  assert.equal(shadowAt(prepared, dms(-89, 3.4), dms(18, 41.8))!.visibility, 1)
  const globe = globeField(s, offsetsOf(s))
  assert.equal(globe.field, undefined)
  assert.equal(globe.state, null)
})

test('no state at the emission instant: the velocity estimate is labelled and within a centimetre; without a velocity the state at t is used and labelled', () => {
  const et = utcJulianDayToEt(jd(CASES[0].at))
  const centre = stateAt('earth', et)!.position
  const now = stateAt('moon', et)!
  const exact = shadowLightTimeState({ receiver: centre, unitKm: 1, positionAt: o => stateAt('moon', et + o)?.position ?? null })!
  const onlyNow = (o: number) => o === 0 ? now.position : null
  const velocity = shadowLightTimeState({ receiver: centre, unitKm: 1, positionAt: onlyNow, velocityPerSecond: now.velocity })!
  const none = shadowLightTimeState({ receiver: centre, unitKm: 1, positionAt: onlyNow })!
  const err = (a: Xyz, b: Xyz) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  console.log(`# Moon at the 2024 eclipse: velocity estimate ${(err(velocity.position, exact.position) * 1e6).toFixed(3)} mm from the retarded state; state at t ${err(none.position, exact.position).toFixed(3)} km`)
  assert.equal(velocity.mode, 'velocity')
  // ½·a·τ²: the Moon's barycentric acceleration (~6 mm/s²) over 1.2 s.
  assert.ok(err(velocity.position, exact.position) < 1e-5, 'under a centimetre')
  assert.equal(none.mode, 'instantaneous')
  assert.deepEqual(none.position, now.position)
  assert.ok(err(none.position, exact.position) > 1, 'about a kilometre uncorrected')
  // A body with no state at t at all is missing, not placed.
  assert.equal(shadowLightTimeState({ receiver: centre, unitKm: 1, positionAt: () => null }), null)
  // Real coverage edge: 100 s after the kernel starts, the Sun's emission instant (about 490 s earlier) is outside it.
  const start = utcJulianDayToEt(jd('2000-01-01T00:00:00Z')) - 64.184 + 100
  const atStart = stateAt('earth', start)
  if (atStart && stateAt('sun', start - 600) === null) {
    const edge = shadowLightTimeState({ receiver: atStart.position, unitKm: 1, positionAt: o => stateAt('sun', start + o)?.position ?? null })!
    console.log(`# kernel start + 100 s: the Sun's light-time state is '${edge.mode}'`)
    assert.equal(edge.mode, 'instantaneous')
  } else console.log('# kernel start edge not reachable in this kernel; covered by the stand-in above')
})

test('3D fallback: a candidate with no light-time state keeps its drawn position and is listed', () => {
  const s = statesAt(CASES[0].at, 'shared')
  const partial = globeField(s, offsetsOf(s, true))
  assert.equal(partial.state?.lightTime, 'partial')
  assert.deepEqual(partial.state?.instantaneous, ['moon'])
  const instant = globeField(s, null)
  // Without the Moon's offset only the Sun moves: its offset is ~25 000 km at 1 AU (about 3 arcsec, metres on Earth).
  const a = globeVisibility(partial.field, CASES[0].lon, CASES[0].lat), b = globeVisibility(instant.field, CASES[0].lon, CASES[0].lat)
  assert.ok(Math.abs(a - b) < 0.05, `${a} vs ${b}`)
})

test('cost: the shared solver evaluates the ephemeris no more often than the fixed two iterations', () => {
  for (const c of CASES) {
    const s = statesAt(c.at, 'shared')
    const fixed = statesAt(c.at, 'fixed-2')
    console.log(`# ${c.name}: ephemeris evaluations beyond t: shared ${s.evaluations} (Sun ${s.sun.evaluations}, Moon ${s.caster.evaluations}), fixed ${fixed.evaluations}`)
    assert.ok(s.evaluations <= fixed.evaluations)
  }
  const runs = (mode: Mode) => { const t = performance.now(); for (let i = 0; i < 200; i++) statesAt(CASES[0].at, mode); return (performance.now() - t) / 200 }
  runs('shared'); runs('fixed-2')
  const shared = runs('shared'), fixed = runs('fixed-2'), instant = runs('instantaneous')
  console.log(`# per instant (Sun + Moon, kernel resolver per evaluation): instantaneous ${instant.toFixed(3)} ms, fixed 2 iterations ${fixed.toFixed(3)} ms, shared ${shared.toFixed(3)} ms`)
})
