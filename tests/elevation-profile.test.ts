// Checks of the elevation profile along a great-circle route (src/lib/elevationProfile.ts).
// Run: node --experimental-strip-types --test tests/elevation-profile.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { elevationProfile, MAX_PROFILE_SAMPLES } from '../src/lib/elevationProfile.ts'

const NO_DATA = -32768
/** A 72 x 36 layer (5 degrees a cell) whose value is 100 * column index, so the elevation tells the longitude. */
function ramp(width = 72, height = 36) {
  const samples = new Int16Array(width * height)
  for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) samples[row * width + column] = column * 10
  return { level: { width, height }, samples }
}
const R = 1737400

test('along the equator the elevation follows the longitude of the cell', () => {
  const layer = ramp()
  const profile = elevationProfile([0, 0], [90, 0], R, layer)
  assert.ok(typeof profile === 'object')
  assert.equal(profile.points[0].elevation, 360)
  // longitude 90 is column 54: 540 m
  assert.equal(profile.points.at(-1)!.elevation, 540)
  assert.ok(profile.lengthM > 0 && Math.abs(profile.lengthM - Math.PI / 2 * R) < 1)
  // one sample per cell, rounded up: 18 cells of 5 degrees, 19 samples
  assert.equal(profile.points.length, 19)
  assert.equal(profile.gaps, 0)
  assert.equal(profile.fallM, 0)
  assert.equal(profile.riseM, profile.maxM! - profile.minM!)
})

test('a gap stays a gap and breaks the sums of rise and fall', () => {
  const layer = ramp()
  // latitude 1 is row 17; longitudes 180 to 240 wrap to columns 0 to 12
  const row = 17
  for (let column = 4; column < 8; column++) layer.samples[row * 72 + column] = NO_DATA
  const profile = elevationProfile([180, 1], [240, 1], R, layer)
  assert.ok(typeof profile === 'object')
  assert.ok(profile.gaps > 0)
  assert.equal(profile.valid + profile.gaps, profile.points.length)
  assert.ok(profile.points.some(point => point.elevation === null))
  // the rise is only counted between neighbouring valued samples
  const bridged = profile.maxM! - profile.minM!
  assert.ok(profile.riseM < bridged)
})

test('the route crosses the antimeridian the short way', () => {
  const profile = elevationProfile([170, 0], [-170, 0], R, ramp())
  assert.ok(typeof profile === 'object')
  assert.ok(Math.abs(profile.lengthM - 20 / 180 * Math.PI * R) < 1)
  for (const point of profile.points) assert.ok(point.lon >= 169.999 || point.lon <= -169.999)
})

test('the number of samples is bounded and never below two', () => {
  const dense = elevationProfile([0, 0], [150, 0], R, ramp(7200, 3600))
  assert.ok(typeof dense === 'object')
  assert.equal(dense.points.length, MAX_PROFILE_SAMPLES)
  const short = elevationProfile([0, 0], [0.001, 0], R, ramp())
  assert.ok(typeof short === 'object')
  assert.equal(short.points.length, 2)
})

test('degenerate routes and layers are named, not guessed', () => {
  assert.equal(elevationProfile([10, 10], [10, 10], R, ramp()), 'same-point')
  assert.equal(elevationProfile([0, 0], [180, 0], R, ramp()), 'antipodal')
  assert.equal(elevationProfile([0, 0], [10, 0], 0, ramp()), 'bad-radius')
  assert.equal(elevationProfile([0, 0], [10, 0], R, { level: { width: 72, height: 36 }, samples: new Int16Array(10) }), 'bad-layer')
})
