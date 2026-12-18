// The grids shared by the measured image and the eclipse layer (src/lib/observedMapRaster.ts): byte budget, holds that
// end separately, a grace period for remounts, the measured image reading the shadow's grid, and the path chooser.
// Run: node --experimental-strip-types --test tests/observed-grid-cache.test.ts (with an Orbcraft that has
// `@dajiaohuang/orbcraft/gpu/eclipse-map`; before that, add --import ./.local/eclipse-map/shim.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { projectionDefinition } from '@dajiaohuang/orbcraft'
import { register as registerMollweide } from '@dajiaohuang/orbcraft/projections/mollweide'
import { register as registerStereographic } from '@dajiaohuang/orbcraft/projections/stereographic'
import {
  createReprojectChooser, GRID_BYTES_PER_PIXEL, heldObservedMapGrid, LON_LAT_BYTES_PER_PIXEL, observedGridBudget, observedGridStats,
  observedMapGrid, prepareShadowPlayback, shadowRasterSize, releaseObservedMapGrids, reprojectEquirect, reprojectObserved, retainObservedMapGrids, setObservedGridBudget,
} from '../src/lib/observedMapRaster.ts'

registerMollweide(); registerStereographic()
const ortho = (w: number, h: number, lon = 92.3) => projectionDefinition('orthographic' as never)!.create().rotate([lon, -35.65, 0]).precision(0.3)
  .fitExtent([[6, 6], [w - 6, h - 6]], { type: 'Sphere' } as never)
const moll = (w: number, h: number) => projectionDefinition('mollweide' as never)!.create().precision(0.3).fitExtent([[6, 6], [w - 6, h - 6]], { type: 'Sphere' } as never)
const sw = 720, sh = 360, src = new Uint8ClampedArray(sw * sh * 4)
for (let i = 0; i < sw * sh; i++) { src[4 * i] = i % 251; src[4 * i + 1] = (i >> 3) % 241; src[4 * i + 2] = (i >> 7) % 239; src[4 * i + 3] = i % 97 === 0 ? 0 : 255 }
const source = { width: sw, height: sh, data: src }
const raster = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
const MiB = 2 ** 20
const reset = () => { releaseObservedMapGrids(); setObservedGridBudget(observedGridBudget()) }

test('clock warm-up uses the precise playback grid and keeps the still image for three densities', () => {
  for (const [w, h, dpr] of [[444, 420, 1], [615, 413, 2], [615, 413, 3], [311, 315, 3]]) {
    reset()
    const projection = ortho(w, h)
    const full = shadowRasterSize(dpr, w, h, false), moving = shadowRasterSize(dpr, w, h, true)
    prepareShadowPlayback(projection, dpr, w, h)
    assert.equal(observedGridStats().bytes, 0)
    const visible = observedMapGrid(projection, full.w, full.h, full.w / w)
    prepareShadowPlayback(projection, dpr, w, h)
    const held = heldObservedMapGrid(projection, moving.w, moving.h, moving.w / w)
    assert.ok(held)
    assert.equal(held === visible, full.w === moving.w && full.h === moving.h)
    const before = observedGridStats()
    prepareShadowPlayback(projection, dpr, w, h)
    assert.deepEqual(observedGridStats(), before)
    assert.equal(heldObservedMapGrid(projection, full.w, full.h, full.w / w), visible)
    assert.equal(observedMapGrid(projection, moving.w, moving.h, moving.w / w), held)
  }
  reset()
})

test('a speculative clock grid never displaces another layer or prepares a stale view', () => {
  reset()
  const w = 444, h = 420, projection = ortho(w, h)
  const full = observedMapGrid(projection, w, h, 1)
  prepareShadowPlayback(ortho(w, h, 39), 1, w, h)
  assert.equal(observedGridStats().grids, 1)
  const companion = observedMapGrid(projection, w - 1, h, 1)
  setObservedGridBudget(2 * w * h * GRID_BYTES_PER_PIXEL)
  prepareShadowPlayback(projection, 1, w, h)
  assert.equal(heldObservedMapGrid(projection, w / 2, h / 2, 0.5), undefined)
  assert.equal(heldObservedMapGrid(projection, w - 1, h, 1), companion)
  assert.equal(heldObservedMapGrid(projection, w, h, 1), full)
  reset()
})

test('budget from the memory hint; one grid may take half of it', () => {
  assert.equal(observedGridBudget(), 32 * MiB)
  assert.equal(observedGridBudget(8), 48 * MiB)
  assert.equal(observedGridBudget(4), 32 * MiB)
  assert.equal(observedGridBudget(2), 16 * MiB)
  assert.equal(observedGridBudget(0.5), 16 * MiB)
})

test('bytes, not a count: the least recently used grids go when the budget is passed; a grid over half the budget is not held', () => {
  reset()
  const sizes = [[200, 200], [210, 200], [220, 200], [230, 200]] as const
  const bytes = (w: number, h: number) => w * h * GRID_BYTES_PER_PIXEL
  setObservedGridBudget(bytes(210, 200) + bytes(220, 200) + bytes(230, 200) + 10)
  const grids = sizes.map(([w, h]) => observedMapGrid(ortho(w, h), w, h, 1))
  assert.equal(observedGridStats().grids, 3)
  assert.equal(observedGridStats().bytes, bytes(210, 200) + bytes(220, 200) + bytes(230, 200))
  assert.equal(heldObservedMapGrid(ortho(200, 200), 200, 200, 1), undefined, 'the oldest went')
  assert.equal(heldObservedMapGrid(ortho(230, 200), 230, 200, 1), grids[3])
  // 1029 × 1029 device pixels would take 26 MB; with a 16 MB budget it is made, used, not held.
  setObservedGridBudget(observedGridBudget(2))
  const big = observedMapGrid(ortho(1029, 1029), 1029, 1029, 1)
  assert.equal(big.width, 1029)
  assert.equal(heldObservedMapGrid(ortho(1029, 1029), 1029, 1029, 1), undefined)
  assert.ok(observedGridStats().bytes <= observedGridBudget(2))
  reset()
})

test('one grid per raster size: a drag (a new projection each frame) keeps only the latest; other sizes stay', () => {
  reset()
  const rest = observedMapGrid(ortho(300, 300), 300, 300, 1)
  for (let lon = 0; lon < 40; lon += 4) observedMapGrid(ortho(150, 150, lon), 150, 150, 0.5)
  assert.equal(observedGridStats().grids, 2)
  assert.equal(observedGridStats().bytes, (300 * 300 + 150 * 150) * GRID_BYTES_PER_PIXEL)
  assert.equal(heldObservedMapGrid(ortho(300, 300), 300, 300, 1), rest)
  assert.ok(heldObservedMapGrid(ortho(150, 150, 36), 150, 150, 0.5))
  assert.equal(heldObservedMapGrid(ortho(150, 150, 32), 150, 150, 0.5), undefined)
  reset()
})

test('holds: closing one layer leaves the other\'s grids; the last hold lets them go after the grace period, a remount within it keeps them', async () => {
  reset()
  const w = 120, h = 120, p = ortho(w, h)
  const image = retainObservedMapGrids(false, 20)
  const shadow = retainObservedMapGrids(true, 20)
  assert.equal(observedGridStats().shadowHolders, 1)
  const grid = observedMapGrid(p, w, h, 1)
  shadow()
  shadow() // a second call is a no-op
  assert.equal(observedGridStats().holders, 1)
  assert.equal(observedGridStats().shadowHolders, 0)
  await sleep(40)
  assert.equal(heldObservedMapGrid(p, w, h, 1), grid, 'the measured image still holds it')
  image()
  const again = retainObservedMapGrids(true, 20) // strict mode / the next eclipse: back at once
  await sleep(40)
  assert.equal(heldObservedMapGrid(p, w, h, 1), grid, 'remounted within the grace period: not rebuilt')
  again()
  await sleep(40)
  assert.equal(observedGridStats().grids, 0)
  assert.equal(observedGridStats().bytes, 0)
})

test('the measured image reads the grid the shadow made (no inverse), counts its longitude table, and draws what per-pixel draws', () => {
  reset()
  const w = 300, h = 300, p = ortho(w, h)
  const shadowGrid = observedMapGrid(p, w, h, 1) // the eclipse layer drew first
  let calls = 0
  const counting = new Proxy(ortho(w, h), { get: (target, key) => key === 'invert' ? (q: [number, number]) => { calls++; return target.invert!(q) } : Reflect.get(target, key) })
  const a = raster(w, h), b = raster(w, h)
  const drawn = reprojectObserved(source, b, counting as never, 'orthographic', 1)
  assert.equal(drawn.path, 'held')
  assert.equal(calls, 0)
  assert.equal(heldObservedMapGrid(p, w, h, 1), shadowGrid)
  assert.equal(observedGridStats().bytes, w * h * (GRID_BYTES_PER_PIXEL + LON_LAT_BYTES_PER_PIXEL))
  const n = reprojectEquirect(source, a, 1, q => p.invert!(q) as [number, number])
  assert.equal(drawn.written, n)
  let differ = 0
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 3] !== b.data[i + 3]) differ++
  assert.ok(differ <= 4, `${differ} pixels (ties on source-pixel edges only)`)
  reset()
})

test('shared: with the eclipse layer on at this size the measured image makes the grid once, and the shadow finds it', () => {
  reset()
  const w = 260, h = 130, p = moll(w, h)
  const drawn = reprojectObserved(source, raster(w, h), p, 'mollweide', 1, { shadow: true })
  assert.equal(drawn.path, 'shared')
  assert.equal(observedMapGrid(moll(w, h), w, h, 1), heldObservedMapGrid(p, w, h, 1))
  assert.equal(observedGridStats().grids, 1)
  reset()
})

test('fresh draws: per-pixel for Mollweide and a fresh grid for azimuthal views at first; then this machine\'s times decide', () => {
  reset()
  const chooser = createReprojectChooser()
  const w = 200, h = 100
  const first = reprojectObserved(source, raster(w, h), moll(w, h), 'mollweide', 1, { chooser })
  assert.equal(first.path, 'invert')
  assert.equal(observedGridStats().grids, 0, 'per-pixel holds nothing')
  assert.equal(reprojectObserved(source, raster(200, 200), ortho(200, 200), 'orthographic', 1, { chooser }).path, 'grid')
  // Times say the grid is the faster path for Mollweide here: after a probe of each, the grid wins.
  const c = createReprojectChooser()
  c.record('mollweide', 'invert', 10, 1e5)
  c.record('mollweide', 'grid', 5, 1e5)
  assert.equal(c.pick('mollweide'), 'grid')
  // A view with no closed form: the grid would invert per pixel anyway, so it is not tried again.
  c.record('bonne', 'grid', 1, 1e5, 'invert')
  for (let i = 0; i < 50; i++) assert.equal(c.pick('bonne'), 'invert')
  // Every 24th fresh draw of a view tries the other path, so a slower guess is corrected.
  const d = createReprojectChooser()
  const picks = Array.from({ length: 48 }, () => d.pick('orthographic'))
  assert.deepEqual(picks.map((x, i) => x === 'invert' ? i + 1 : 0).filter(Boolean), [24, 48])
  reset()
})

test('over the budget the measured image draws per pixel and holds nothing', () => {
  reset()
  setObservedGridBudget(observedGridBudget(2)) // 16 MB: an 8 MB grid with its longitudes does not fit
  const w = 460, h = 460, p = ortho(w, h)
  const drawn = reprojectObserved(source, raster(w, h), p, 'orthographic', 1, { shadow: true })
  assert.equal(drawn.path, 'invert')
  assert.equal(observedGridStats().grids, 0)
  reset()
})
