// Frame conventions, sunlight and mesh resolution of the 3D Explorer's globes (src/lib/observedAttitude.ts).
// Run: node --experimental-strip-types --test tests/observed-light.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { eclipticToEquatorial, OBLIQUITY_J2000_RADIANS } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { bodyFixedFromLocal, eclipticFromBodyFixed, globeAttitude, globeOrientation, globePhotometry, localFromBodyFixed, lonLatOf,
  nextGlobeSegments, rotateByQuaternion, sceneFromEcliptic, segmentsForDiameter, type Vec3 } from '../src/lib/observedAttitude.ts'
import { loadPckOrientation } from '../src/data/loaders/pckOrientation.ts'
import { subsolarPoint } from '../src/features/reference/subsolar.ts'

const pck = readFileSync(resolve(import.meta.dirname, '../src/data/pck00011.tpc'))
const models = await loadPckOrientation(pck.buffer.slice(pck.byteOffset, pck.byteOffset + pck.byteLength))
const DEG = Math.PI / 180
const near = (actual: number, expected: number, tolerance: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} not within ${tolerance} of ${expected}`)
// atan2(|a × b|, a · b): exact near 0° (acos of a rounded cosine cannot resolve below ~1e-6°).
const angleBetween = (a: Vec3, b: Vec3) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]),
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / DEG
const wrap180 = (degrees: number) => ((degrees + 540) % 360) - 180
const determinant = (a: Vec3, b: Vec3, c: Vec3) => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])

test('globe-local axes are IAU body-fixed (y, z, x): a proper rotation; Orbcraft unitPosition puts 90° E on +X and 0° E on +Z', () => {
  assert.deepEqual(localFromBodyFixed([1, 0, 0]), [0, 0, 1])
  assert.deepEqual(localFromBodyFixed([0, 1, 0]), [1, 0, 0])
  assert.deepEqual(localFromBodyFixed([0, 0, 1]), [0, 1, 0])
  assert.equal(determinant(localFromBodyFixed([1, 0, 0]), localFromBodyFixed([0, 1, 0]), localFromBodyFixed([0, 0, 1])), 1)
  assert.deepEqual(bodyFixedFromLocal(localFromBodyFixed([0.3, -0.2, 0.9])), [0.3, -0.2, 0.9])
  // The scene map is proper (lib/sceneFrame3d): the Explorer draws ECLIPJ2000 itself, not its mirror image.
  assert.equal(determinant(sceneFromEcliptic([1, 0, 0]), sceneFromEcliptic([0, 1, 0]), sceneFromEcliptic([0, 0, 1])), 1)
})

test('Earth at J2000.0: subsolar point matches the equation of time and the solar declination', () => {
  // Apparent solar longitude 280.37° at 2000-01-01 12:00 TT (Astronomical Almanac); latitude ~0.
  const lambda = 280.37 * DEG
  const sun: Vec3 = [Math.cos(lambda), Math.sin(lambda), 0]
  const rotation = models.evaluate(399, 0)!.j2000ToBodyFixed
  const attitude = globeAttitude(sun, rotation)!
  assert.equal(attitude.attitude, 'iau')
  const [lon, lat] = attitude.subsolar!
  near(lat, Math.asin(Math.sin(OBLIQUITY_J2000_RADIANS) * Math.sin(lambda)) / DEG, 0.01, 'declination')
  // Equation of time −3.3 min: apparent noon at Greenwich comes 3.3 min after mean noon, so the Sun is 0.8° east.
  near(lon, 0.8, 0.35, 'subsolar longitude (IAU W model vs. mean sidereal time)')
  // The same as the 2D surface map's subsolar point (features/reference/subsolar.ts).
  const map = subsolarPoint(sun, rotation)!
  near(lon, map[0], 1e-9, 'longitude vs. surface map')
  near(lat, map[1], 1e-9, 'latitude vs. surface map')
})

test('Mars pole and phase: pole from pck00011 in the scene, subsolar longitude sweeps west at the sidereal day', () => {
  const at = models.evaluate(499, 8.0e8)!
  // Pole direction in J2000 equatorial from RA/Dec, compared with the turn's image of globe north.
  const ra = at.poleRightAscensionDegrees * DEG, dec = at.poleDeclinationDegrees * DEG
  const poleEquatorial: Vec3 = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]
  const poleEcliptic = eclipticFromBodyFixed([0, 0, 1], at.j2000ToBodyFixed)
  near(angleBetween(eclipticToEquatorial(poleEcliptic) as unknown as Vec3, poleEquatorial), 0, 1e-9, 'pole')
  const sun: Vec3 = [-1.2, 0.9, 0.05]
  const first = globeAttitude(sun, at.j2000ToBodyFixed)!
  near(angleBetween(rotateByQuaternion([0, 1, 0], first.quaternion), sceneFromEcliptic(poleEcliptic)), 0, 1e-9, 'north → scene pole')
  near(angleBetween(rotateByQuaternion(first.lightLocal, first.quaternion), sceneFromEcliptic(sun)), 0, 1e-9, 'light → scene Sun')
  // One hour later, same Sun direction: Mars turns 360°/24.6229 h eastward, so the subsolar longitude falls by ~14.62°.
  const later = globeAttitude(sun, models.evaluate(499, 8.0e8 + 3600)!.j2000ToBodyFixed)!
  near(wrap180(later.subsolar![0] - first.subsolar![0]), -360 / 24.6229, 0.01, 'hourly subsolar drift')
  near(later.subsolar![1], first.subsolar![1], 1e-4, 'subsolar latitude steady over an hour')
})

test('phase follows the body: a quarter orbit moves the Sun a quarter turn across the globe', () => {
  const rotation = models.evaluate(499, 8.0e8)!.j2000ToBodyFixed
  const a = globeAttitude([1, 0, 0], rotation)!, b = globeAttitude([0, 1, 0], rotation)!
  near(angleBetween(a.lightLocal, b.lightLocal), 90, 1e-9, 'light turns with the Sun direction')
  near(angleBetween(rotateByQuaternion(b.lightLocal, b.quaternion), sceneFromEcliptic([0, 1, 0])), 0, 1e-9, 'lit side faces the Sun')
})

test('the turn is proper (the image is never mirrored) and continuous through a Sun over the pole', () => {
  const rotation = models.evaluate(599, 1.2e8)!.j2000ToBodyFixed
  const pole = eclipticFromBodyFixed([0, 0, 1], rotation)
  for (const sun of [[1, 2, 3], [-3, 0.1, 0.4], pole, [pole[0] + 1e-6, pole[1], pole[2]]] as Vec3[]) {
    const { quaternion } = globeAttitude(sun, rotation)!
    const x = rotateByQuaternion([1, 0, 0], quaternion), y = rotateByQuaternion([0, 1, 0], quaternion), z = rotateByQuaternion([0, 0, 1], quaternion)
    near(determinant(x, y, z), 1, 1e-9, 'determinant')
  }
  const over = globeAttitude(pole, rotation)!
  near(over.subsolar![1], 90, 1e-6, 'Sun at the zenith of the pole')
  assert.ok(globeOrientation(rotation))
})

test('without an orientation model the light is still the real Sun and nothing about the globe frame is claimed', () => {
  const attitude = globeAttitude([0.2, -1, 0.1], null)!
  assert.equal(attitude.attitude, 'sun-only')
  assert.equal(attitude.subsolar, null)
  assert.deepEqual(attitude.quaternion, [0, 0, 0, 1])
  near(angleBetween(attitude.lightLocal, sceneFromEcliptic([0.2, -1, 0.1])), 0, 1e-5, 'light in scene axes')
  assert.equal(globeAttitude([0, 0, 0], null), null)
  assert.equal(globeAttitude([NaN, 0, 0], null), null)
  assert.deepEqual(lonLatOf([-1, 0, 0]), [180, 0])
})

test('segments: markers keep the tier count, large globes double up to the tier ceiling, and shrinking needs hysteresis', () => {
  assert.equal(segmentsForDiameter(20, 16, 'auto'), 16)
  assert.equal(segmentsForDiameter(0, 16, 'auto'), 16)
  assert.equal(segmentsForDiameter(1000, 16, 'auto'), 128)
  assert.equal(segmentsForDiameter(1000, 32, 'balanced'), 128)
  assert.equal(segmentsForDiameter(1e6, 64, 'max'), 384)
  // Silhouette sagitta within half a device pixel wherever the ceiling allows.
  for (const diameter of [50, 200, 800, 3000]) {
    const n = segmentsForDiameter(diameter, 16, 'max')
    assert.ok(diameter / 2 * (1 - Math.cos(Math.PI / n)) <= 0.5 + 1e-9, `${diameter}px with ${n}`)
  }
  // A slow zoom out does not rebuild on every frame: the count holds until the globe has halved below the threshold.
  let segments = 128, changes = 0
  for (let diameter = 1000; diameter > 10; diameter *= 0.98) {
    const next = nextGlobeSegments(segments, diameter, 16, 'auto')
    if (next !== segments) changes++
    segments = next
  }
  assert.ok(changes <= 3, `${changes} rebuilds`)
  assert.equal(nextGlobeSegments(128, 1000, 16, 'auto'), 128)
  assert.equal(nextGlobeSegments(16, 1000, 16, 'auto'), 128)
})

test('photometry: solar only with both the Sun and a measured image; markers stay evenly lit', () => {
  assert.equal(globePhotometry(true, true), 'solar')
  assert.equal(globePhotometry(true, false), 'map')
  assert.equal(globePhotometry(false, true), 'map')
})
