// The 2D eclipse layer drawn over Orbcraft's map grid (`observedMapGrid`, src/lib/observedMapRaster.ts) against the
// reference path (`projection.invert` per pixel) on the map's own projections, the 2024 total eclipse: the same bytes,
// the same counts, the probe's visibility at d3's point of each shaded pixel, the antimeridian, and a held grid.
// Run: node --experimental-strip-types --test tests/surface-shadow-grid.test.ts (with an Orbcraft that has
// `@dajiaohuang/orbcraft/gpu/eclipse-map`; before that, add --import ./.local/eclipse-map/shim.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { eclipticToEquatorial } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { projectionDefinition } from '@dajiaohuang/orbcraft'
import { register as registerMollweide } from '@dajiaohuang/orbcraft/projections/mollweide'
import { register as registerStereographic } from '@dajiaohuang/orbcraft/projections/stereographic'
import { register as registerAzimuthalEquidistant } from '@dajiaohuang/orbcraft/projections/azimuthal-equidistant'
import { SpkKernel } from '../src/engine/ephemeris/spk.ts'
import { createKernelResolver } from '../src/engine/ephemeris/kernelPool.ts'
import { utcJulianDayToEt } from '../src/engine/ephemeris/timeScales.ts'
import { loadPckOrientation } from '../src/data/loaders/pckOrientation.ts'
import { bodyFixedFromEquatorial, prepareShadow, rasterizeShadow, shadowAt, shadowShape, SHADE_THRESHOLD, type ShadowGeometry, type Vec3 } from '../src/lib/surfaceShadow.ts'
import { observedMapGrid, releaseObservedMapGrids, reprojectEquirect, reprojectEquirectGrid } from '../src/lib/observedMapRaster.ts'

registerMollweide(); registerStereographic(); registerAzimuthalEquidistant()
const solar = resolve(import.meta.dirname, '..')
const bytes = (path: string) => { const b = readFileSync(resolve(solar, path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const kernel = { id: 'de440s', kernel: new SpkKernel(bytes('public/data/ephemerides/de440s-2000-01-01-2051-01-01.bsp')) }
const pck = await loadPckOrientation(bytes('src/data/pck00011.tpc'))
const RADIUS = { sun: 695700, earth: 6371.0, moon: 1737.4 }
const NAIF = { sun: 10, earth: 399, moon: 301 }
const jd = (iso: string) => Date.parse(iso) / 86400000 + 2440587.5

/** As tests/surface-shadow.test.ts: the Sun and the Moon light-time retarded, the PCK attitude. */
function geometryAt(iso: string): ShadowGeometry {
  const utc = jd(iso), et = utcJulianDayToEt(utc)
  const state = (id: keyof typeof NAIF, t: number) => createKernelResolver([kernel], t).relative(NAIF[id], 10)!.position
  const centre = state('earth', et)
  const at = (id: keyof typeof NAIF) => { let p = state(id, et); for (let i = 0; i < 2; i++) p = state(id, et - Math.hypot(p.x - centre.x, p.y - centre.y, p.z - centre.z) / 299_792.458); return p }
  const rotation = pck.evaluate(NAIF.earth, et)!.j2000ToBodyFixed
  const local = (p: { x: number; y: number; z: number }): Vec3 => bodyFixedFromEquatorial(eclipticToEquatorial([p.x - centre.x, p.y - centre.y, p.z - centre.z]), rotation)
  return { epochUtcJd: utc, receiverId: 'earth', receiverRadiusKm: RADIUS.earth, sunKm: local(at('sun')), sunRadiusKm: RADIUS.sun,
    casters: [{ id: 'moon', positionKm: local(at('moon')), radiusKm: RADIUS.moon }], source: 'jpl-spk', lightTime: true }
}

// SurfaceMap's views (BASE and baseProjection), centred on the 2024 central line, at the fixture's size.
const VIEWS = [['equirectangular', 'equirectangular', 444, 222], ['mollweide', 'mollweide', 444, 222], ['orthographic', 'orthographic', 432, 432],
  ['north-polar', 'stereographic', 432, 432], ['azimuthal-equidistant', 'azimuthal-equidistant', 432, 432]] as const
function map(view: string, id: string, w: number, h: number, zoom = 1) {
  const p = projectionDefinition(id as never)!.create()
  if (view === 'north-polar') p.rotate([0, -90, 0]).clipAngle(90)
  else if (view === 'orthographic' || view === 'azimuthal-equidistant') p.rotate([92.3, -35.65, 0])
  p.precision(0.3).fitExtent([[6, 6], [w - 6, h - 6]], { type: 'Sphere' } as never)
  if (zoom !== 1) p.scale(p.scale() * zoom)
  return p
}
const prepared = prepareShadow(geometryAt('2024-04-08T18:54:00Z'), shadowShape('earth', RADIUS.earth))

for (const [view, id, w, h] of VIEWS) for (const zoom of [1, 4]) test(`${view} ×${zoom}: the grid draws the reference path's bytes, and the probe reads the picture`, () => {
  const p = map(view, id, w, h, zoom)
  const a = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }, b = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  const reference = rasterizeShadow(prepared, a, 1, q => p.invert!(q))
  const grid = observedMapGrid(p, w, h, 1)
  assert.equal(grid.method, 'analytic', grid.fallback)
  assert.equal(grid.projection, id)
  const fast = rasterizeShadow(prepared, b, 1, grid)
  for (const key of ['pixels', 'evaluated', 'shaded', 'central', 'minimum'] as const) assert.equal(fast[key], reference[key], key)
  assert.deepEqual(b.data, a.data)
  // Picture and probe: shadowAt at d3's point of a shaded pixel reads the drawn visibility (stored as float32).
  let worst = 0, probed = 0
  const vis = fast.scratch.pass.visibility
  for (let i = 0; i < w * h; i += 11) {
    if (!(vis[i] >= 0 && vis[i] < SHADE_THRESHOLD)) continue
    const q = p.invert!([(i % w) + 0.5, Math.floor(i / w) + 0.5])!
    worst = Math.max(worst, Math.abs(shadowAt(prepared, q[0], q[1])!.visibility! - vis[i])); probed++
  }
  assert.ok(worst < 1e-7, `probe ${worst} from the picture`)
  if (zoom === 1) assert.ok(probed > 100)
})

test('a held grid: the same projection parameters in a fresh object find it; a new instant draws without inverting', () => {
  const [view, id, w, h] = VIEWS[2]
  const grid = observedMapGrid(map(view, id, w, h), w, h, 1)
  assert.equal(observedMapGrid(map(view, id, w, h), w, h, 1), grid)
  let calls = 0
  const p = map(view, id, w, h)
  const counting = new Proxy(p, { get: (target, key) => key === 'invert' ? (q: [number, number]) => { calls++; return target.invert!(q) } : Reflect.get(target, key) })
  const later = prepareShadow(geometryAt('2024-04-08T18:55:00Z'), shadowShape('earth', RADIUS.earth))
  const out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  rasterizeShadow(later, out, 1, observedMapGrid(counting, w, h, 1))
  assert.equal(calls, 0)
  releaseObservedMapGrids()
  assert.notEqual(observedMapGrid(map(view, id, w, h), w, h, 1), grid)
  releaseObservedMapGrids()
})

test('antimeridian: the 2023-04-20 penumbra on both edges of the plate carrée, grid and reference alike', () => {
  const at = prepareShadow(geometryAt('2023-04-20T05:30:00Z'), shadowShape('earth', RADIUS.earth))
  const w = 444, h = 222, p = map('equirectangular', 'equirectangular', w, h)
  const a = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }, b = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  rasterizeShadow(at, a, 1, q => p.invert!(q))
  rasterizeShadow(at, b, 1, observedMapGrid(p, w, h, 1))
  assert.deepEqual(b.data, a.data)
  const column = (x: number) => { let n = 0; for (let y = 0; y < h; y++) if (b.data[(y * w + x) * 4 + 3] > 0) n++; return n }
  assert.ok(column(7) > 5 && column(w - 8) > 5, `${column(7)} / ${column(w - 8)}`)
  releaseObservedMapGrids()
})

test('the measured image over the grid: the same pixels as reprojectEquirect per pixel', () => {
  const sw = 720, sh = 360, src = new Uint8ClampedArray(sw * sh * 4)
  for (let i = 0; i < sw * sh; i++) { src[4 * i] = i % 251; src[4 * i + 1] = (i >> 3) % 241; src[4 * i + 2] = (i >> 7) % 239; src[4 * i + 3] = i % 97 === 0 ? 0 : 255 }
  for (const [view, id, w, h] of VIEWS) {
    const p = map(view, id, w, h, 2)
    const a = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }, b = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
    const n = reprojectEquirect({ width: sw, height: sh, data: src }, a, 1, q => p.invert!(q))
    const m = reprojectEquirectGrid({ width: sw, height: sh, data: src }, b, observedMapGrid(p, w, h, 1))
    // A pixel may take the other of two source pixels only where d3's point lies on the edge between them (a tie,
    // equally near) or on a pole (where longitude means nothing).
    let ties = 0
    for (let i = 0; i < w * h; i++) {
      const o = 4 * i
      if (a.data[o] === b.data[o] && a.data[o + 1] === b.data[o + 1] && a.data[o + 2] === b.data[o + 2] && a.data[o + 3] === b.data[o + 3]) continue
      const q = p.invert!([(i % w) + 0.5, Math.floor(i / w) + 0.5])!
      const u = ((q[0] + 180) % 360 + 360) % 360 / 360 * sw, v = (90 - q[1]) / 180 * sh
      assert.ok(Math.abs(Math.abs(q[1]) - 90) < 1e-9 || Math.min(Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v))) < 1e-9, `${view} pixel ${i}: ${q}`)
      ties++
    }
    assert.equal(m, n, view)
    assert.ok(ties <= 4, `${view}: ${ties} ties`)
  }
  releaseObservedMapGrids()
})
