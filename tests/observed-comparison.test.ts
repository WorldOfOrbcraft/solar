// Checks of the observed-sphere comparison on the compare page: radius priority, one linear scale, wrapping, what is left
// out of the figure, the view angle, the first-screen contract and the delivery (all pure; the DOM, GPU and the shared
// reader are covered by the browser run in .local/compare-spheres).
// Run: node --experimental-strip-types --test tests/observed-comparison.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BODY_PHYSICAL } from '../src/data/physical.ts'
import {
  MIN_DRAWN_DIAMETER, UNIFORM_LIGHT, centralAngle, centralPitch, formatKm, formatPixels, layoutSpheres, scaleBarKm, sphereBodyKind,
  sphereCanCarry, sphereMode, sphereRadius, sphereSeed, type LayoutItem,
} from '../src/features/compare/ObservedComparisonModel.ts'
import { naifFromBodyId } from '../src/lib/observedSurface.ts'

const solar = resolve(import.meta.dirname, '..')
const read = (path: string) => readFileSync(resolve(solar, path), 'utf8')
const KM: Record<string, number> = { jupiter: 69911, saturn: 58232, earth: 6371, mars: 3389.5, moon: 1737.4, io: 1821.49, phobos: 11.1 }
const items = (...ids: string[]): LayoutItem[] => ids.map(id => ({ id, radiusKm: KM[id] ?? null }))

test('radius priority: Solar table, then the page\'s cited radius, then the catalog with its source', () => {
  const catalog = {
    solarBody: (key: string | number) => key === 'io' || key === 501
      ? { radiusM: 1_821_490, provenance: { radiusM: { source: 'jpl-sat-phys', ref: 'moon-elements#io', basis: 'measured' } } } : undefined,
  } as unknown as Parameters<typeof sphereRadius>[1]
  // Solar's own table wins over a different cited radius and over the catalog.
  assert.deepEqual(sphereRadius({ id: 'earth', tableKm: 6371, factKm: 6371.0084 }, catalog), { km: 6371, origin: 'solar' })
  assert.equal(sphereRadius({ id: 'mercury', tableKm: BODY_PHYSICAL.mercury?.radiusKm, factKm: 2439.4 })?.origin, BODY_PHYSICAL.mercury ? 'solar' : 'solar-pack')
  // Without a table value the page's cited mean radius is used, and says so.
  assert.deepEqual(sphereRadius({ id: 'phobos', naifId: 401, factKm: 11.1 }), { km: 11.1, origin: 'solar-pack' })
  // Without either, the catalog's radius with the source it names; nothing when it has none, or is not loaded.
  const fromCatalog = sphereRadius({ id: 'io', naifId: 501 }, catalog)
  assert.equal(fromCatalog?.origin, 'orbcraft-catalog')
  assert.equal(fromCatalog?.km, 1821.49)
  assert.equal(fromCatalog?.source, 'jpl-sat-phys')
  assert.equal(sphereRadius({ id: 'io', naifId: 501 }), null)
  assert.equal(sphereRadius({ id: 'nowhere' }, catalog), null)
  // A radius that is not a positive number is never taken.
  assert.equal(sphereRadius({ id: 'x', tableKm: 0, factKm: -5 }), null)
})

test('only planets, moons, dwarf planets and asteroids can carry a measured image', () => {
  for (const type of ['planet', 'moon', 'dwarf-planet', 'asteroid']) assert.equal(sphereCanCarry({ type }), true, type)
  for (const type of ['comet', 'star', 'spacecraft', undefined]) assert.equal(sphereCanCarry({ type }), false, String(type))
  assert.equal(sphereBodyKind('dwarf-planet'), 'dwarfPlanet')
  assert.equal(sphereBodyKind('comet'), undefined)
})

test('one linear scale: diameters keep the ratio of the radii, spheres sit on one baseline per row', () => {
  const layout = layoutSpheres(items('jupiter', 'saturn', 'earth', 'mars'), { width: 900 })
  assert.equal(layout.rows, 1)
  assert.equal(layout.largestId, 'jupiter')
  assert.ok(Math.abs(layout.largestDiameter - 176) < 1e-9)
  for (const cell of layout.cells) {
    assert.ok(Math.abs(cell.diameter - 2 * KM[cell.id] * layout.pxPerKm) < 1e-9, cell.id)
    // The sphere's lowest point is the row baseline, the same for every body of the row.
    assert.ok(Math.abs(cell.cy + cell.diameter / 2 - (layout.largestDiameter)) < 1e-9, cell.id)
    assert.ok(cell.x >= 0 && cell.x + cell.width <= layout.width + 1e-9, `${cell.id} inside the width`)
    assert.ok(cell.diameter <= cell.width + 1e-9)
    assert.ok(cell.labelY > cell.cy + cell.diameter / 2)
  }
  const earth = layout.cells.find(cell => cell.id === 'earth')!, jupiter = layout.cells.find(cell => cell.id === 'jupiter')!
  assert.ok(Math.abs(earth.diameter / jupiter.diameter - 6371 / 69911) < 1e-12)
  // Order is the picker's, left to right, and the row is centred.
  assert.deepEqual(layout.cells.map(cell => cell.id), ['jupiter', 'saturn', 'earth', 'mars'])
  const left = layout.cells[0].x, right = layout.width - (layout.cells.at(-1)!.x + layout.cells.at(-1)!.width)
  assert.ok(Math.abs(left - right) < 1e-9)
})

test('narrow widths shrink the largest sphere while that fits a row, then wrap at the same scale', () => {
  const wide = layoutSpheres(items('jupiter', 'saturn', 'earth'), { width: 900 })
  const tight = layoutSpheres(items('jupiter', 'saturn', 'earth'), { width: 400 })
  assert.equal(wide.rows, 1)
  assert.equal(tight.rows, 1)
  assert.ok(tight.largestDiameter < wide.largestDiameter && tight.largestDiameter >= 96)
  const phone = layoutSpheres(items('jupiter', 'saturn', 'earth', 'mars', 'moon', 'io'), { width: 328 })
  assert.ok(phone.rows >= 2)
  assert.equal(phone.cells.length + phone.outside.length, 6)
  for (const cell of phone.cells) {
    assert.ok(cell.x >= -1e-9 && cell.x + cell.width <= 328 + 1e-9, `${cell.id} stays inside 328 px`)
    assert.ok(Math.abs(cell.diameter - 2 * KM[cell.id] * phone.pxPerKm) < 1e-9, `${cell.id} keeps the one scale after wrapping`)
  }
  const rowNumbers = [...new Set(phone.cells.map(cell => cell.row))].sort((x, y) => x - y)
  assert.deepEqual(rowNumbers, rowNumbers.map((_, index) => index), 'rows are numbered from 0 without gaps')
  // Rows do not overlap: each starts below the previous row's labels.
  const labelBottom = (row: number) => Math.max(...phone.cells.filter(cell => cell.row === row).map(cell => cell.labelY))
  for (const cell of phone.cells.filter(cell => cell.row > 0)) assert.ok(cell.cy - cell.diameter / 2 > labelBottom(cell.row - 1))
  assert.ok(phone.height > 0)
  // Shrinking to save a row never pushes a body under one pixel: Moon beside Jupiter stays drawn on a phone.
  const keeps = layoutSpheres(items('jupiter', 'saturn', 'io', 'moon', 'mars', 'earth'), { width: 342 })
  assert.equal(keeps.cells.length + keeps.outside.length, 6)
  assert.ok(keeps.cells.length >= layoutSpheres(items('jupiter', 'saturn', 'io', 'moon', 'mars', 'earth'), { width: 342, minDiameter: 176 }).cells.length)
  assert.ok(keeps.rows <= layoutSpheres(items('jupiter', 'saturn', 'io', 'moon', 'mars', 'earth'), { width: 342, minDiameter: 176 }).rows)
  // A single body wider than the figure is clamped to it.
  assert.ok(layoutSpheres(items('earth'), { width: 120 }).largestDiameter <= 120)
})

test('a body under one pixel is left out of the figure and reported, never enlarged', () => {
  const layout = layoutSpheres(items('jupiter', 'phobos', 'earth'), { width: 900 })
  const phobos = layout.outside.find(entry => entry.id === 'phobos')!
  assert.equal(phobos.reason, 'subpixel')
  assert.ok(phobos.diameter < MIN_DRAWN_DIAMETER)
  assert.ok(Math.abs(phobos.diameter - 2 * 11.1 * layout.pxPerKm) < 1e-12, 'its true size at the one scale')
  assert.deepEqual(layout.cells.map(cell => cell.id), ['jupiter', 'earth'])
  // It is the scale that decides: next to Earth the Moon is large enough to draw, and Phobos still is not.
  const earthMoon = layoutSpheres(items('earth', 'moon', 'phobos'), { width: 900 })
  assert.deepEqual(earthMoon.cells.map(cell => cell.id), ['earth', 'moon'])
  assert.equal(earthMoon.outside[0].id, 'phobos')
})

test('bodies without a radius are named outside the figure; no radius at all draws nothing', () => {
  const some = layoutSpheres([...items('earth'), { id: 'unknown', radiusKm: null }], { width: 600 })
  assert.deepEqual(some.cells.map(cell => cell.id), ['earth'])
  assert.deepEqual(some.outside, [{ id: 'unknown', reason: 'no-radius', diameter: 0 }])
  const none = layoutSpheres([{ id: 'a', radiusKm: null }, { id: 'b', radiusKm: 0 }, { id: 'c', radiusKm: Number.NaN }], { width: 600 })
  assert.equal(none.cells.length, 0)
  assert.equal(none.pxPerKm, 0)
  assert.equal(none.height, 0)
  assert.equal(none.outside.length, 3)
  assert.equal(layoutSpheres([], { width: 600 }).cells.length, 0)
  assert.doesNotThrow(() => layoutSpheres(items('earth'), { width: 0 }))
})

test('layout is a pure function of its inputs and does not touch them', () => {
  const input = items('jupiter', 'earth', 'moon')
  const copy = JSON.stringify(input)
  const a = layoutSpheres(input, { width: 700 }), b = layoutSpheres(input, { width: 700 })
  assert.deepEqual(a, b)
  assert.equal(JSON.stringify(input), copy)
  // The same bodies in another order keep the same scale.
  assert.equal(layoutSpheres(items('moon', 'earth', 'jupiter'), { width: 700 }).pxPerKm, a.pxPerKm)
})

test('scale bar: a round length 48 to 140 px wide at the scale', () => {
  for (const pxPerKm of [176 / (2 * 69911), 0.01, 3, 1e-5]) {
    const km = scaleBarKm(pxPerKm)
    assert.ok(km !== null, String(pxPerKm))
    const px = km! * pxPerKm
    assert.ok(px >= 48 && px <= 140, `${km} km = ${px} px`)
    assert.match(String(km), /^(1|2|5)(0*|e\+?\d+)?$|^0\.0*(1|2|5)$/)
  }
  assert.equal(scaleBarKm(0), null)
})

test('the view angle: longitude is east-positive facing the viewer, latitude positive shows the north pole', async () => {
  const { locateOnPlanetDisc, projectOnPlanetDisc } = await import('@dajiaohuang/orbcraft/gpu/planet-discs')
  const disc = (lon: number, lat: number) => ({ x: 100, y: 100, radius: 50, angle: centralAngle(lon), pitch: centralPitch(lat) })
  for (const [lon, lat] of [[0, 0], [90, 0], [180, 0], [270, 0], [37, 25], [300, -60]] as const) {
    const centre = locateOnPlanetDisc(disc(lon, lat), 100, 100)!
    assert.ok(Math.abs(((centre.lon - lon + 540) % 360) - 180) < 1e-6, `centre longitude for ${lon},${lat}: ${centre.lon}`)
    assert.ok(Math.abs(centre.lat - lat) < 1e-6, `centre latitude for ${lon},${lat}: ${centre.lat}`)
  }
  // East is to the right of the centre; the north pole is up when latitude is positive.
  const east = projectOnPlanetDisc(disc(0, 0), 30, 0), pole = projectOnPlanetDisc(disc(0, 60), 0, 90)
  assert.ok(east.x > 100 && east.depth > 0)
  assert.ok(pole.y < 100 && pole.depth > 0)
  assert.equal(centralAngle(-90), centralAngle(270))
  assert.equal(centralPitch(120), Math.PI / 2)
})

test('mode: the measured sphere only once a level is on it; otherwise an outline and the reason', () => {
  const planet = { type: 'planet' }
  const image = { width: 512, loadingWidth: 0, goalWidth: 2048, availableWidths: [512, 2048], credit: '', sourceUrl: '', licenseUrl: '', description: '', notes: [], noDataFraction: null }
  assert.equal(sphereMode(planet, undefined, false), 'loading')
  assert.equal(sphereMode(planet, { status: 'pending' }, false), 'loading')
  assert.equal(sphereMode(planet, { status: 'loading', image: { ...image, width: 0 } }, false), 'loading')
  assert.equal(sphereMode(planet, { status: 'ready', image }, true), 'sphere')
  assert.equal(sphereMode(planet, { status: 'loading', image }, true), 'sphere', 'a higher level is still coming')
  assert.equal(sphereMode(planet, { status: 'ready', image }, false), 'loading', 'the copy for drawing is not there yet')
  assert.equal(sphereMode(planet, { status: 'unavailable' }, false), 'no-surface')
  assert.equal(sphereMode(planet, { status: 'error' }, false), 'error')
  assert.equal(sphereMode({ type: 'comet' }, { status: 'ready', image }, true), 'unsupported')
})

test('illumination and seeds are fixed, so a frame is reproducible', () => {
  assert.ok(Math.abs(Math.hypot(...UNIFORM_LIGHT) - 1) < 0.01)
  assert.ok(UNIFORM_LIGHT[2] > 0.8, 'lit mostly from the viewer: the measured image stays readable')
  assert.equal(sphereSeed('earth'), sphereSeed('earth'))
  assert.notEqual(sphereSeed('earth'), sphereSeed('mars'))
  assert.equal(formatKm(6371, false), '6,371 km')
  assert.equal(formatKm(11.1, false), '11.1 km')
  assert.equal(formatKm(0.5, true), '0.5 km')
  assert.equal(formatPixels(0.058, false), '0.06 px')
  assert.equal(formatPixels(176, true), '176 px')
})

const outlinePath = resolve(solar, 'public/packs/solar.outline.json')
test('the bodies the page can compare: which get a sphere, which an outline, and which have no radius', { skip: !existsSync(outlinePath) }, async () => {
  const outline = JSON.parse(readFileSync(outlinePath, 'utf8')) as { entities: { id: string; type: string; sameAs?: { naif?: number }; attributes?: Record<string, unknown> }[] }
  const FACTS = ['meanRadius', 'equatorialRadius', 'mass', 'gm', 'bulkDensity', 'geometricAlbedo', 'siderealRotationPeriod', 'siderealOrbitPeriod', 'semiMajorAxis', 'eccentricity', 'inclination', 'equatorialGravity', 'escapeVelocity']
  const compared = outline.entities.filter(entity => FACTS.some(name => typeof entity.attributes?.[name] === 'number'))
  assert.ok(compared.length >= 40, `the page offers ${compared.length} bodies`)
  const catalog = await import('@dajiaohuang/orbcraft/solar/catalog')
  const manifest = JSON.parse(read('public/packs/solar/surfaces/manifest.json')) as { bodies: { id: string; naif: number }[] }
  const surfaceFor = (id: string, naif: number | undefined) => manifest.bodies.some(body => body.id === id || (naif !== undefined && body.naif === naif))
  const rows = compared.map(entity => {
    const naifId = naifFromBodyId(entity.id) ?? entity.sameAs?.naif
    const radius = sphereRadius({
      id: entity.id, type: entity.type, naifId,
      tableKm: BODY_PHYSICAL[entity.id]?.radiusKm,
      factKm: typeof entity.attributes?.meanRadius === 'number' ? entity.attributes.meanRadius : undefined,
    }, catalog as unknown as Parameters<typeof sphereRadius>[1])
    return { id: entity.id, type: entity.type, radius, carries: sphereCanCarry(entity), surface: surfaceFor(entity.id, naifId) }
  })
  // Every planet and moon the page offers has a radius to draw from.
  for (const row of rows.filter(row => row.type === 'planet' || row.type === 'moon')) assert.ok(row.radius, `${row.id} has a radius`)
  // A comet nucleus never takes a global image.
  assert.ok(rows.filter(row => row.type === 'comet').every(row => !row.carries))
  // The pack's bodies that the page offers are drawable kinds.
  for (const row of rows.filter(row => row.surface)) assert.ok(row.carries, `${row.id}: a pack body is a drawable kind`)
  for (const id of ['mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'io', 'europa', 'ganymede', 'callisto', 'titan']) {
    assert.ok(rows.find(row => row.id === id)?.surface, `${id} has a measured surface in the pack`)
  }
  const summary = {
    offered: rows.length,
    sphere: rows.filter(row => row.surface).map(row => row.id),
    outlineWithRadius: rows.filter(row => !row.surface && row.radius).map(row => `${row.id}(${row.radius!.origin})`),
    noRadius: rows.filter(row => !row.radius).map(row => row.id),
  }
  console.log(JSON.stringify(summary))
})

test('first-screen contract: the compare route reaches the sphere view only through a lazy slot', () => {
  const workspace = read('src/features/compare/CompareWorkspace.tsx')
  assert.match(workspace, /from '\.\/ObservedComparisonSlot'/)
  assert.doesNotMatch(workspace, /from '\.\/ObservedComparison'|planet-discs|observedSurfaceLoader|observedSurfaceReader/)
  const slot = read('src/features/compare/ObservedComparisonSlot.tsx')
  assert.match(slot, /lazy\(\(\) => import\('\.\/ObservedComparison'\)/)
  assert.doesNotMatch(slot, /^import .* from '\.\/ObservedComparison'/m)
  assert.match(slot, /IntersectionObserver/)
  assert.match(slot, /requestIdleCallback/)
  // The GPU and Canvas code and the shared reader are loaded by the section itself, on first draw.
  const paint = read('src/features/compare/ObservedComparisonPaint.ts')
  assert.match(paint, /import\('@dajiaohuang\/orbcraft\/gpu\/planet-discs'\)/)
  assert.doesNotMatch(paint, /^import (?!type).* from '@dajiaohuang\/orbcraft\/gpu\/planet-discs'/m)
})

test('the section reuses the shared observed readers and adds no second Atlas reader', () => {
  const component = read('src/features/compare/ObservedComparison.tsx')
  assert.match(component, /observedPackLoader\(observedPackUrl\(/)
  assert.match(component, /createObservedSurfaceManager/)
  assert.match(component, /ObservedSurfaceNotice/)
  assert.match(component, /elevationMinPixels: Number\.POSITIVE_INFINITY/)
  for (const file of ['ObservedComparison.tsx', 'ObservedComparisonPaint.ts', 'ObservedComparisonModel.ts', 'ObservedComparisonSlot.tsx']) {
    const text = read(`src/features/compare/${file}`)
    assert.doesNotMatch(text, /createSolarSurfaces|solar\/surface'/, `${file} must not open the pack by itself`)
  }
})
