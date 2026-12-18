// Eclipse shadows of the 2D surface map (src/lib/surfaceShadow.ts) against the offline JPL kernel and the pinned PCK:
// the April 2024 total and October 2023 annular solar eclipses at the published central-line times, a clear day after,
// a lunar eclipse on the Moon's map, the antimeridian and the raster's cost.
// Run: node --experimental-strip-types --test tests/surface-shadow.test.ts
// Measured numbers (axis offset from NASA's central line, timings) are printed and kept by .local/surface-shadow runs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { eclipticToEquatorial } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { WGS84, Ellipsoid } from '@dajiaohuang/orbcraft/geodesy'
import { SpkKernel } from '../src/engine/ephemeris/spk.ts'
import { createKernelResolver } from '../src/engine/ephemeris/kernelPool.ts'
import { utcJulianDayToEt } from '../src/engine/ephemeris/timeScales.ts'
import { loadPckOrientation } from '../src/data/loaders/pckOrientation.ts'
import { fromUnitVector } from '@dajiaohuang/orbcraft'
import { bodyFixedFromEquatorial, prepareShadow, rasterizeShadow, shadowAt, shadowAxisPoint, shadowShape, SHADE_THRESHOLD, type ShadowGeometry, type Vec3 } from '../src/lib/surfaceShadow.ts'

const solar = resolve(import.meta.dirname, '..')
const bytes = (path: string) => { const b = readFileSync(resolve(solar, path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const kernel = { id: 'de440s', kernel: new SpkKernel(bytes('public/data/ephemerides/de440s-2000-01-01-2051-01-01.bsp')) }
const pck = await loadPckOrientation(bytes('src/data/pck00011.tpc'))
// Solar's own radii (src/data/physical.ts), as the 3D globes and the map take them.
const RADIUS = { sun: 695700, earth: 6371.0, moon: 1737.4 }
const NAIF = { sun: 10, earth: 399, moon: 301 }
const jd = (iso: string) => Date.parse(iso) / 86400000 + 2440587.5
const wgs84 = new Ellipsoid(WGS84.a, WGS84.f)

/** The geometry surfaceShadowSource.ts builds, from the same kernel, transforms and PCK, without the browser stores. */
function geometryAt(iso: string, receiver: 'earth' | 'moon', caster: 'earth' | 'moon', lightTime = true): ShadowGeometry {
  const utc = jd(iso)
  const et = utcJulianDayToEt(utc)
  const state = (id: keyof typeof NAIF, t: number) => createKernelResolver([kernel], t).relative(NAIF[id], 10)!.position
  const centre = state(receiver, et)
  // The Sun and the caster at t - distance / c (two fixed iterations), the mapped body at t; the shared solver
  // surfaceShadowSource.ts uses (src/lib/shadowLightTime.ts) agrees to 0.01 km (tests/shadow-consistency.test.ts).
  const at = (id: keyof typeof NAIF) => {
    let p = state(id, et)
    for (let i = 0; lightTime && i < 2; i++) p = state(id, et - Math.hypot(p.x - centre.x, p.y - centre.y, p.z - centre.z) / 299_792.458)
    return p
  }
  const rotation = pck.evaluate(NAIF[receiver], et)!.j2000ToBodyFixed
  const local = (p: { x: number; y: number; z: number }): Vec3 => bodyFixedFromEquatorial(eclipticToEquatorial([p.x - centre.x, p.y - centre.y, p.z - centre.z]), rotation)
  return { epochUtcJd: utc, receiverId: receiver, receiverRadiusKm: RADIUS[receiver], sunKm: local(at('sun')), sunRadiusKm: RADIUS.sun,
    casters: [{ id: caster, positionKm: local(at(caster)), radiusKm: RADIUS[caster] }], source: 'jpl-spk', lightTime }
}
const earthShape = shadowShape('earth', RADIUS.earth)
const dms = (deg: number, min: number) => Math.sign(deg) * (Math.abs(deg) + min / 60)

// NASA GSFC (Espenak) central-line tables, geodetic WGS 84; the same points the 3D eclipse check reads.
const CASES = [
  { name: 'total 2024-04-08', at: '2024-04-08T18:54:00Z', lon: dms(-92, 17.6), lat: dms(35, 39.2), kind: 'total' },
  { name: 'annular 2023-10-14', at: '2023-10-14T17:30:00Z', lon: dms(-89, 3.4), lat: dms(18, 41.8), kind: 'annular' },
] as const

for (const c of CASES) test(`${c.name}: the Moon's shadow axis meets the map near NASA's central line, and the probe reads ${c.kind}`, () => {
  const prepared = prepareShadow(geometryAt(c.at, 'earth', 'moon'), earthShape)
  assert.ok(prepared.field && prepared.field.count === 1)
  const axis = shadowAxisPoint(prepared, 'moon')
  assert.ok(axis)
  const offsetKm = wgs84.inverse([c.lon, c.lat], axis).distance / 1000
  const instantaneous = shadowAxisPoint(prepareShadow(geometryAt(c.at, 'earth', 'moon', false), earthShape), 'moon')!
  const instantKm = wgs84.inverse([c.lon, c.lat], instantaneous).distance / 1000
  console.log(`# ${c.name}: axis ${axis[0].toFixed(3)}, ${axis[1].toFixed(3)}; NASA ${c.lon.toFixed(3)}, ${c.lat.toFixed(3)}; offset ${offsetKm.toFixed(2)} km (without light time ${instantKm.toFixed(2)} km)`)
  assert.ok(offsetKm < 10, `axis ${offsetKm} km from NASA's central line`)
  assert.ok(instantKm > 20, 'light time moves the axis by tens of km')
  const reading = shadowAt(prepared, c.lon, c.lat)!
  console.log(`#   probe at NASA point: kind ${reading.kind}, visibility ${reading.visibility}, Sun altitude ${reading.sunAltitudeDeg.toFixed(2)}°`)
  assert.equal(reading.kind, c.kind)
  if (c.kind === 'total') assert.equal(reading.visibility, 0)
  else {
    const moon = reading.contacts[0]
    // Annular: the uncovered ring is 1 - (b/a)²; NASA gives magnitude 0.952 at greatest eclipse.
    const expected = 1 - (moon.casterRadiusDeg / moon.sunRadiusDeg) ** 2
    assert.ok(Math.abs(reading.visibility! - expected) < 1e-4, `${reading.visibility} vs ${expected}`)
    assert.ok(moon.casterRadiusDeg / moon.sunRadiusDeg > 0.93 && moon.casterRadiusDeg / moon.sunRadiusDeg < 0.97)
  }
  // 1500 km off the line, still in the penumbra: partial and some disc left.
  const off = shadowAt(prepared, c.lon, c.lat + 13.5)!
  assert.equal(off.kind, 'partial')
  assert.ok(off.visibility! > 0 && off.visibility! < 1)
})

test('a day later the Moon casts no shadow on Earth: no field, visibility 1 everywhere in daylight', () => {
  const prepared = prepareShadow(geometryAt('2023-10-15T17:30:00Z', 'earth', 'moon'), earthShape)
  assert.equal(prepared.field, undefined)
  const reading = shadowAt(prepared, dms(-89, 3.4), dms(18, 41.8))!
  assert.equal(reading.kind, 'none')
  assert.equal(reading.visibility, 1)
  const out = { width: 360, height: 180, data: new Uint8ClampedArray(360 * 180 * 4) }
  const stats = rasterizeShadow(prepared, out, 1, ([x, y]) => [x - 180, 90 - y])
  assert.equal(stats.shaded, 0)
  assert.equal(stats.evaluated, 0)
})

test('the Moon\'s map: Earth\'s umbra at the total lunar eclipse of 2025-03-14 06:58 UTC (greatest eclipse)', () => {
  const prepared = prepareShadow(geometryAt('2025-03-14T06:58:00Z', 'moon', 'earth'), shadowShape('moon', RADIUS.moon))
  assert.ok(prepared.field)
  // Earth's shadow axis passes beside the Moon (gamma about 0.35); the sub-solar point is under the umbra.
  assert.equal(shadowAxisPoint(prepared, 'earth'), null)
  const s = prepared.geometry.sunKm
  const [lon, lat] = fromUnitVector([s[0] / Math.hypot(...s), s[1] / Math.hypot(...s), s[2] / Math.hypot(...s)])
  const reading = shadowAt(prepared, lon, lat)!
  console.log(`# lunar eclipse: sub-solar point on the Moon ${lon.toFixed(2)}, ${lat.toFixed(2)}; ${reading.kind}, visibility ${reading.visibility}`)
  assert.equal(reading.kind, 'total')
  assert.equal(reading.visibility, 0)
  // The whole near side faces the Earth: the umbra covers the Moon, so every sunlit pixel is shaded.
  const out = { width: 360, height: 180, data: new Uint8ClampedArray(360 * 180 * 4) }
  const stats = rasterizeShadow(prepared, out, 1, ([x, y]) => [x - 180, 90 - y])
  assert.ok(stats.shaded > 0 && stats.central > 0, JSON.stringify(stats))
})

test('a shadow centred on the antimeridian is drawn on both edges of a plate carrée and reads the same either side', () => {
  const R = 1000
  // Sun far along -x (lon 180), caster between: the axis meets the surface at 180° E, 0°.
  const geometry: ShadowGeometry = { epochUtcJd: 0, receiverId: 'test', receiverRadiusKm: R, sunKm: [-1.496e8, 0, 0], sunRadiusKm: 695700,
    casters: [{ id: 'c', positionKm: [-20 * R, 0, 0], radiusKm: 0.2 * R }], source: 'jpl-spk', lightTime: false }
  const prepared = prepareShadow(geometry, shadowShape('test', R))
  const east = shadowAt(prepared, 179.5, 0)!, west = shadowAt(prepared, -179.5, 0)!
  assert.ok(east.visibility! < 1)
  assert.ok(Math.abs(east.visibility! - west.visibility!) < 1e-6)
  assert.deepEqual(shadowAxisPoint(prepared, 'c')!.map(v => Math.round(Math.abs(v) * 1e6) / 1e6), [180, 0])
  const w = 720, h = 360
  const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  rasterizeShadow(prepared, out, 1, ([x, y]) => [x / 2 - 180, 90 - y / 2])
  const alpha = (x: number, y: number) => out.data[(y * w + x) * 4 + 3]
  assert.ok(alpha(0, h / 2) > 0 && alpha(w - 1, h / 2) > 0)
  assert.equal(alpha(w / 2, h / 2), 0)
  // Mirror symmetry about the antimeridian.
  for (const dx of [0, 5, 20]) assert.equal(alpha(dx, h / 2), alpha(w - 1 - dx, h / 2))
})

test('raster cost: 800 × 400 plate carrée of the 2024 eclipse, and the cone test skips pixels the shadow cannot reach', () => {
  const prepared = prepareShadow(geometryAt('2024-04-08T18:54:00Z', 'earth', 'moon'), earthShape)
  const w = 800, h = 400
  const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  const invert = ([x, y]: [number, number]): [number, number] => [x * 360 / w - 180, 90 - y * 180 / h]
  let stats = rasterizeShadow(prepared, out, 1, invert)
  const runs: number[] = []
  for (let i = 0; i < 5; i++) { const t = performance.now(); stats = rasterizeShadow(prepared, out, 1, invert, stats.scratch); runs.push(performance.now() - t) }
  runs.sort((a, b) => a - b)
  console.log(`# raster 800x400: median ${runs[2].toFixed(1)} ms (min ${runs[0].toFixed(1)}), pixels ${stats.pixels}, evaluated ${stats.evaluated}, shaded ${stats.shaded}, central ${stats.central}, minimum ${stats.minimum}`)
  assert.ok(stats.evaluated < stats.pixels * 0.5)
  // Every shaded pixel was evaluated, and the cone admits few that end unshaded (it is only 2% wider than the penumbra).
  assert.ok(stats.shaded <= stats.evaluated && stats.shaded > 0.8 * stats.evaluated, JSON.stringify(stats))
  assert.ok(stats.central > 0 && stats.minimum === 0)
  // Brute force without the cone test over a coarser grid: nothing the cone skipped is shaded.
  const field = prepared.field!
  let missed = 0
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const [lon, lat] = invert([x + 0.5, y + 0.5])
    const r = shadowAt(prepared, lon, lat)!
    const drawn = out.data[(y * w + x) * 4 + 3] > 0
    if (r.visibility !== null && r.visibility < SHADE_THRESHOLD && !drawn) missed++
  }
  assert.equal(missed, 0)
  assert.ok(field.count === 1)
})
