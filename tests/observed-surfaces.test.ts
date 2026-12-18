// Regression checks of the measured-surface layers shared by the 3D globes and the 2D surface map.
// Run: node --experimental-strip-types --test tests/observed-surfaces.test.ts
// The pack manifest and the Orbcraft catalog are read from the Orbcraft checkout next to this one (read only); set
// ORBCRAFT_DIR to another checkout. Checks that need them are skipped when they are absent.
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { naifFromBodyId, observedGapNote, observedProductNotes, observedSnapshot, observedStatedGaps, transparentFraction } from '../src/lib/observedSurface.ts'
import { catalogRadius, observedGlobeRadius, resetObservedCatalog, loadObservedCatalog } from '../src/lib/observedBodies.ts'
import { equirectPixelIndex, equirectPlacement, observedMapRatio, observedProbe, reprojectEquirect } from '../src/lib/observedMapRaster.ts'
import { ObservedSurfaceManager } from '../src/lib/observedSurfaceLoader.ts'
import { observedPackLoader, observedPackReaders, observedPackUsers } from '../src/lib/observedSurfaceReader.ts'
import { observedBudget } from '../src/lib/observedSurface.ts'

const orbcraft = resolve(process.env.ORBCRAFT_DIR ?? resolve(import.meta.dirname, '../../orbcraft'))
const manifestPath = resolve(orbcraft, 'public/packs/solar/surfaces/manifest.json')
const catalogPath = resolve(orbcraft, 'dist/solar-catalog.js')
type Body = { id: string; naif: number; color: { description: string; levels: { width: number }[] }; elevation?: { datum: string } }
const manifest: { version: number; bodies: Body[] } | null = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null
// The pack this site ships (public/packs/solar/surfaces), which is what the notice describes.
const sitePath = resolve(import.meta.dirname, '../public/packs/solar/surfaces/manifest.json')
const site: { version: number; bodies: Body[] } | null = existsSync(sitePath) ? JSON.parse(readFileSync(sitePath, 'utf8')) : null

test('OPAL snapshots: observing window, stated black gaps and the snapshot note come from each description as printed', { skip: !manifest }, () => {
  const giants = manifest!.bodies.filter(body => ['jupiter', 'saturn', 'uranus', 'neptune'].includes(body.id))
  assert.equal(giants.length, 4)
  for (const body of giants) {
    const snapshot = observedSnapshot(body.color.description)
    assert.ok(snapshot, `${body.id} states its observing window`)
    assert.match(snapshot.window, /^\d{4}-\d{2}-\d{2} .* UT$/)
    assert.ok(observedProductNotes(body.color.description).includes('snapshot'))
    assert.ok(observedProductNotes(body.color.description).includes('enhanced-colour'))
  }
  const jupiter = giants.find(body => body.id === 'jupiter')!
  assert.deepEqual(observedSnapshot(jupiter.color.description), { rotation: '2025a', window: '2025-12-11 07:24 to 15:22 UT' })
  const gaps = observedStatedGaps(jupiter.color.description)
  assert.equal(gaps?.percent, 7.3)
  assert.match(gaps?.where ?? '', /polar caps/)
  assert.equal(observedStatedGaps(manifest!.bodies.find(body => body.id === 'uranus')!.color.description)?.percent, 15.6)
  // Surface mosaics are not snapshots, and Pluto's grey mosaic is flagged monochrome.
  for (const id of ['mercury', 'io', 'europa', 'ganymede', 'callisto', 'pluto']) {
    const body = manifest!.bodies.find(entry => entry.id === id)!
    assert.equal(observedSnapshot(body.color.description), null, id)
    assert.ok(!observedProductNotes(body.color.description).includes('snapshot'), id)
  }
  assert.ok(observedProductNotes(manifest!.bodies.find(body => body.id === 'pluto')!.color.description).includes('monochrome'))
})

test('every pack body resolves from a Solar id or its naif:<id> frame', { skip: !manifest }, () => {
  assert.equal(naifFromBodyId('naif:601'), 601)
  assert.equal(naifFromBodyId('naif:-82'), -82)
  assert.equal(naifFromBodyId('io'), undefined)
  assert.equal(naifFromBodyId('asteroid:4'), 2_000_004)
  assert.equal(naifFromBodyId('asteroid:4000000'), undefined)
  assert.equal(naifFromBodyId('naif:60x'), undefined)
  const byNaif = new Map(manifest!.bodies.map(body => [body.naif, body.id]))
  assert.equal(byNaif.get(naifFromBodyId('naif:601')!), 'mimas')
})

test('catalog radius is a one-way supplement: Solar\'s own radius wins, the catalog fills only gaps, with its source', { skip: !existsSync(catalogPath) }, async () => {
  resetObservedCatalog()
  const module = await loadObservedCatalog(() => import(pathToFileURL(catalogPath).href))
  assert.ok(module)
  // Solar's own Mercury (2439.7 km) stays even though the catalog prints 2439.4 km.
  assert.deepEqual(observedGlobeRadius({ id: 'mercury', radiusKm: 2439.7 }), { km: 2439.7, origin: 'solar' })
  const io = observedGlobeRadius({ id: 'io' })
  assert.equal(io?.km, 1821.49)
  assert.equal(io?.origin, 'orbcraft-catalog')
  assert.equal(io?.source, 'jpl-sat-phys')
  assert.equal(io?.basis, 'measured')
  assert.equal(catalogRadius({ id: 'naif:901', naifId: 901 })?.km, 606)
  // Solar numbers Vesta 2000004; the catalog keys it by SPK 20000004.
  assert.equal(catalogRadius({ id: 'asteroid-vesta', naifId: 2000004 })?.km, 261.385)
  assert.equal(catalogRadius({ id: 'no-such-body' }), null)
  resetObservedCatalog()
  assert.equal(observedGlobeRadius({ id: 'io' }), null, 'nothing is guessed without the catalog')
})

test('reprojection copies the nearest source pixel, keeps alpha 0 and clears what the map does not show', () => {
  // A 4 × 2 source: each pixel a distinct value, one transparent.
  const data = new Uint8ClampedArray(4 * 2 * 4)
  for (let i = 0; i < 8; i++) data.set([i * 10, i * 10 + 1, i * 10 + 2, i === 5 ? 0 : 255], i * 4)
  const source = { width: 4, height: 2, data }
  // Plate carrée at 1 px per 45°, origin at the north-west corner: the identity of the grid.
  const out = { width: 8, height: 4, data: new Uint8ClampedArray(8 * 4 * 4) }
  const written = reprojectEquirect(source, out, 1, ([x, y]) => [x * 45 - 180, 90 - y * 45])
  assert.equal(written, 32)
  const at = (x: number, y: number) => Array.from(out.data.slice((y * 8 + x) * 4, (y * 8 + x) * 4 + 4))
  assert.deepEqual(at(0, 0), [0, 1, 2, 255])
  assert.deepEqual(at(7, 3), [70, 71, 72, 255])
  assert.deepEqual(at(2, 2), [50, 51, 52, 0], 'a no-data pixel stays transparent, not filled')
  // An inverse that shows nothing on the right half (outside the outline).
  const clipped = { width: 8, height: 4, data: new Uint8ClampedArray(8 * 4 * 4).fill(9) }
  reprojectEquirect(source, clipped, 1, ([x, y]) => x > 4 ? [NaN, NaN] : [x * 45 - 180, 90 - y * 45])
  assert.deepEqual(Array.from(clipped.data.slice((0 * 8 + 6) * 4, (0 * 8 + 6) * 4 + 4)), [0, 0, 0, 0])
  assert.throws(() => reprojectEquirect(source, { width: 8, height: 4, data: new Uint8ClampedArray(4) }, 1, () => null))
})

test('pixel index is pixel-is-area with a wrapped seam', () => {
  assert.equal(equirectPixelIndex(4, 2, -180, 90), 0)
  assert.equal(equirectPixelIndex(4, 2, 180, 90), 0, '+180 is the west edge again')
  assert.equal(equirectPixelIndex(4, 2, 179.9, -90), 7)
  assert.equal(equirectPixelIndex(4, 2, 0, 0), 6)
  assert.equal(equirectPixelIndex(4, 2, 0, 91), -1)
  assert.equal(equirectPixelIndex(4, 2, NaN, 0), -1)
})

test('plate carrée is placed as one scaled image only without rotation', () => {
  const projection = (rotate: number[]) => ({ scale: () => 100, translate: () => [320, 160] as [number, number], rotate: () => rotate })
  assert.deepEqual(equirectPlacement(projection([0, 0, 0]), 'equirectangular'), { x: 320 - 100 * Math.PI, y: 160 - 50 * Math.PI, width: 200 * Math.PI, height: 100 * Math.PI })
  assert.equal(equirectPlacement(projection([10, 0, 0]), 'equirectangular'), null)
  assert.equal(equirectPlacement(projection([0, 0, 0]), 'mollweide'), null)
})

test('render ratio: half resolution while moving, a pixel budget, never above 2', () => {
  assert.equal(observedMapRatio(3, 300, 150, false), 2)
  assert.equal(observedMapRatio(2, 300, 150, true), 1)
  const ratio = observedMapRatio(2, 1000, 1000, false)
  assert.ok(ratio * ratio * 1e6 <= 600_000 + 1)
})

test('probe reads source values unchanged: colour, no data and elevation cells', () => {
  const data = new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 0])
  const image = { width: 2, height: 1, data }
  const samples = new Int16Array([-4512, -32768, 120, 7])
  const elevation = { level: { width: 2, height: 2 }, samples }
  const west = observedProbe(-90, 10, image, elevation)!
  assert.deepEqual(west.colour, [10, 20, 30])
  assert.equal(west.elevation, -4512)
  const east = observedProbe(90, 10, image, elevation)!
  assert.equal(east.colour, 'no-data')
  assert.equal(east.elevation, null)
  assert.equal(observedProbe(270, -10, image, elevation)!.longitude, -90, 'longitude wraps to (-180, 180]')
  assert.equal(observedProbe(-90, -10, null, null)!.elevation, undefined)
  assert.equal(observedProbe(0, 95, image, elevation), null)
})

// A fake pack: one body with two colour levels and one elevation level.
function fakePack(log: string[], colourWidths: number[] = [512, 2048], hold: (width: number) => boolean = () => false) {
  const surface = {
    id: 'mimas', name: 'Mimas', naif: 601,
    color: { description: 'Enhanced colour mosaic.', credit: 'c', sourceUrl: 'https://example.test/s', licenseUrl: 'https://example.test/l', downloadUrl: '', sha256: '', levels: colourWidths.map(width => ({ width, height: width / 2 })) },
    elevation: { description: 'DEM', credit: 'c', sourceUrl: 'https://example.test/e', licenseUrl: '', downloadUrl: '', sha256: '', datum: 'sphere 198.2 km', levels: [{ width: 1024, height: 512 }] },
  }
  return {
    importReader: async () => {
      log.push('import')
      return {
        createSolarSurfaces: () => ({
          surface: (body: string | number) => body === 'mimas' || body === 601 ? surface : undefined,
          image: (_body: string | number, width: number, signal?: AbortSignal) => {
            log.push(`image ${width}`)
            // A held read ends only when it is aborted: the way to see that a stale read is cancelled.
            if (hold(width)) return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => { log.push(`abort ${width}`); reject(new Error('aborted')) }, { once: true }))
            return Promise.resolve({ width, height: width / 2 })
          },
          elevation: async (_body: string | number, width: number) => { log.push(`elevation ${width}`); return { level: { width, height: width / 2 }, datum: surface.elevation.datum, samples: new Int16Array(width * width / 2) } },
          dispose: () => { log.push('dispose') },
        }),
        surfaceElevationGrid: () => { log.push('grid'); return {} },
      } as never
    },
    fetchManifest: (async () => { log.push('manifest'); return { ok: true, status: 200, json: async () => ({ version: 1, bodies: [surface] }) } }) as unknown as typeof fetch,
  }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

test('2D and 3D share one reader; a 2D target gets the original samples and no display grid', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log)
  const url = 'test://pack-shared'
  const loadPack = observedPackLoader(url, fetchManifest, importReader, { idleMs: 0 })
  const budget = observedBudget('balanced', { maxTextureSize: 8192 })
  const flat = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0 })
  const globe = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0 })
  const received: string[] = []
  flat.bind({ id: 'naif:601' }, { setSurfaceImage: image => { received.push(`image ${image ? (image as { width: number }).width : 'none'}`) }, setElevation: value => { received.push(`samples ${value ? value.level.width : 'none'}`) } })
  globe.bind({ id: 'mimas' }, { setSurfaceImage: () => undefined, setTerrain: () => undefined })
  flat.setView('naif:601', 200)
  globe.setView('mimas', 40)
  for (let i = 0; i < 10; i++) await settle()
  assert.equal(log.filter(entry => entry === 'import').length, 1, 'one reader for both views')
  assert.equal(log.filter(entry => entry === 'manifest').length, 1)
  assert.equal(observedPackUsers(url), 2)
  assert.equal(flat.state('naif:601')?.status, 'ready', 'naif:601 resolves to the pack body by its NAIF ID')
  assert.ok(received.includes('samples 1024'), 'the 2D target receives the original elevation samples')
  assert.equal(log.filter(entry => entry === 'grid').length, 0, 'no display grid is built for a target without setTerrain')
  flat.unbind('naif:601')
  assert.deepEqual(received.slice(-2), ['image none', 'samples none'], 'turning the layer off removes it')
  flat.dispose()
  assert.equal(observedPackUsers(url), 1)
  assert.ok(!log.includes('dispose'), 'the other view keeps the reader')
  globe.dispose()
  assert.equal(observedPackUsers(url), 0)
  assert.ok(log.includes('dispose'), 'the last release drops the reader and its caches')
})

test('a failed manifest is forgotten and tried again', async () => {
  let calls = 0
  const url = 'test://pack-fails'
  const fetchManifest = (async () => { calls++; return { ok: false, status: 404 } }) as unknown as typeof fetch
  const loadPack = observedPackLoader(url, fetchManifest, async () => ({}) as never, { idleMs: 0 })
  const budget = observedBudget('auto', { maxTextureSize: 4096 })
  await assert.rejects(loadPack(budget, new AbortController().signal), /HTTP 404/)
  assert.equal(observedPackUsers(url), 0)
  await assert.rejects(loadPack(budget, new AbortController().signal), /HTTP 404/)
  assert.equal(calls, 2)
})

// ---------------------------------------------------------------- gaps: what a description says, never a black threshold

const MERCURY = 'MESSENGER MDIS WAC global colour mosaic v3, 665 m/px. No data (RGB = 0,0,0, about 4 % of the globe: the north polar cap above ~75N and a few scattered patches) is left black, not filled; the far south edge has mosaic artefacts. Stored as JPEG q95 4:4:4 (lossy), so no-data is near-black rather than exactly 0. The normalised source carries no per-pixel mask, so these levels have no transparency; any unobserved or near-black regions noted above are still present as pixel values, not flagged.'
const VENUS = 'Magellan SAR, C3-MIDR global mosaic. No data (DN 0, about 8 % of the globe: unmapped gaps) is left black, not filled. The normalised source carries no per-pixel mask, so these levels have no transparency.'
const MARS = 'Mars Viking Global Color Mosaic 925 m. Source gaps (if any) left black. The normalised source carries no per-pixel mask, so these levels have no transparency.'
const MASKED = 'Global mosaic. Missing data is kept as transparency: alpha 0 means the source had no data there (4.10% of the 8192-wide level); nothing was filled or invented.'

test('gaps: every way the pack words black-kept gaps is read as the source states it, on a pack without a mask', () => {
  assert.deepEqual(observedGapNote(MERCURY), { mask: 'none', stated: { percent: 4, approximate: true, where: 'the north polar cap above ~75N and a few scattered patches' } })
  assert.deepEqual(observedGapNote(VENUS), { mask: 'none', stated: { percent: 8, approximate: true, where: 'unmapped gaps' } })
  assert.deepEqual(observedGapNote(MARS), { mask: 'none', stated: { conditional: true } })
  // Other wordings of the same statement.
  assert.deepEqual(observedGapNote('Unobserved pixels (12.5 % of the map) stay black.').stated, { percent: 12.5 })
  assert.deepEqual(observedGapNote('Gaps of about 2.5% are kept black, not filled.').stated, { percent: 2.5, approximate: true })
  assert.equal(observedGapNote('No data is left black (0,0,0), not filled: 7.3 % of pixels (the polar caps, seen at grazing angles (planetocentric)).').stated?.where, 'the polar caps, seen at grazing angles (planetocentric)')
  // "near-black", "almost black" and dark low-signal regions are not statements of gaps, and no black threshold exists.
  assert.equal(observedGapNote('Stored as JPEG, so no-data is near-black rather than exactly 0.').stated, undefined)
  assert.equal(observedGapNote('Limits: no zero-valued (missing) pixels, but the polar caps are almost black or very dark in the source.').stated, undefined)
  assert.equal(observedGapNote('The source has no transparent or missing pixels and no per-pixel mask.').mask, 'none')
})

test('gaps: an old pack without a mask and a new one with alpha are told apart by what the pack says, and the share by the source', () => {
  assert.equal(observedGapNote(MASKED).mask, 'alpha')
  assert.equal(observedGapNote(MASKED).stated, undefined)
  // A rebuilt Mercury keeps the source's own sentence and adds the mask: alpha wins, the statement is still reported.
  const rebuilt = `${MERCURY.replace(/The normalised source[^]*$/, '')} ${MASKED}`
  assert.equal(observedGapNote(rebuilt).mask, 'alpha')
  assert.equal(observedGapNote(rebuilt).stated?.percent, 4)
  // A description that says both "no per-pixel mask" and "alpha" is not a mask.
  assert.equal(observedGapNote(`${MASKED} The normalised source carries no per-pixel mask, so these levels have no transparency.`).mask, 'none')
  assert.deepEqual(observedStatedGaps(MERCURY), { percent: 4, approximate: true, where: 'the north polar cap above ~75N and a few scattered patches' })
  assert.equal(observedStatedGaps(MARS), null, 'no share is stated')
})

test('gaps: only alpha 0 counts as no data; opaque black (even exactly 0,0,0) never does', () => {
  const rgba = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 5, 5, 5, 255, 200, 10, 10, 0])
  assert.equal(transparentFraction(rgba), 0.25)
  assert.equal(transparentFraction(new Uint8ClampedArray([0, 0, 0, 255, 1, 1, 1, 254])), 0)
})

test('gaps: the shipped Mercury and Venus layers name their original coverage masks and the giants carry alpha', { skip: !site }, () => {
  const note = (id: string) => observedGapNote(site!.bodies.find(body => body.id === id)!.color.description)
  for (const id of ['mercury', 'venus']) {
    const description = site!.bodies.find(body => body.id === id)!.color.description
    const file = `${id}.coverage.png`
    const mask = readFileSync(resolve(sitePath, '..', id, 'evidence', file))
    const digest = createHash('sha256').update(mask).digest('hex')
    assert.match(description, /GeoTIFF declares GDAL_NODATA = 0/)
    assert.ok(description.includes(`alpha 0 means the observation mask ${file} (sha256 ${digest}`), id)
    assert.equal(note(id).mask, 'alpha', id)
  }
  assert.equal(note('mars').mask, 'none')
  assert.equal(note('mars').stated?.conditional, true)
  for (const id of ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'europa']) assert.equal(note(id).mask, 'alpha', id)
  assert.equal(note('jupiter').stated?.percent, 7.3)
  // No body is classified as masked while also saying it has no mask, or the other way round.
  for (const body of site!.bodies) {
    const description = body.color.description
    assert.equal(observedGapNote(description).mask === 'alpha', /alpha 0 means|are transparent \(alpha 0\)/.test(description) && !/no per-pixel mask/.test(description), body.id)
  }
})

// ---------------------------------------------------------------- one manager across a quality change; readers kept while idle

const tick = async (times = 12) => { for (let i = 0; i < times; i++) await settle() }
type Applied = { widths: string[]; target: Parameters<ObservedSurfaceManager['bind']>[1] }
function recorder(): Applied {
  const widths: string[] = []
  return { widths, target: { setSurfaceImage: image => { widths.push(image ? String((image as { width: number }).width) : 'none') } } }
}

// A fake Earth pack whose colour levels each have a water level of the same width.
function fakeWaterPack(log: string[], widths: number[] = [512, 2048]) {
  const surface = {
    id: 'earth', name: 'Earth', naif: 399,
    color: { description: 'Blue Marble.', credit: 'c', sourceUrl: 'https://example.test/s', licenseUrl: 'https://example.test/l', downloadUrl: '', sha256: '', levels: widths.map(width => ({ width, height: width / 2 })) },
    water: { description: 'Land/water mask.', credit: 'c', sourceUrl: '', licenseUrl: '', downloadUrl: '', sha256: '', levels: widths.map(width => ({ width, height: width / 2 })) },
  }
  return {
    importReader: async () => ({
      createSolarSurfaces: () => ({
        surface: (body: string | number) => body === 'earth' || body === 399 ? surface : undefined,
        image: async (_body: string | number, width: number) => { log.push(`image ${width}`); return { width, height: width / 2 } },
        elevation: async () => undefined,
        waterMask: async (_body: string | number, width: number) => { log.push(`water ${width}`); return { width, height: width / 2, level: { width, height: width / 2 }, data: new Uint8Array(width * width / 2) } },
        dispose: () => undefined,
      }),
      surfaceElevationGrid: () => ({}),
    }) as never,
    fetchManifest: (async () => ({ ok: true, status: 200, json: async () => ({ version: 1, bodies: [surface] }) })) as unknown as typeof fetch,
  }
}
function waterRecorder() {
  const events: string[] = []
  let image = 0
  const target = {
    setSurfaceImage: (value: unknown) => { image = value ? (value as { width: number }).width : 0; events.push(`image ${image || 'none'}`) },
    setWaterMask: (mask: { width: number } | null) => {
      // A mask may only go onto the colour level of exactly its width.
      if (mask) assert.equal(mask.width, image, 'the mask has the width of the colour level on the globe')
      events.push(`water ${mask ? mask.width : 'none'}`)
    },
  }
  return { events, target }
}

test('3D glint: each colour level gets the water mask of exactly its width; none on gaps, none for other targets', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakeWaterPack(log)
  const loadPack = observedPackLoader('test://pack-water', fetchManifest, importReader, { idleMs: 0 })
  const budget = observedBudget('max', { maxTextureSize: 8192 })
  const manager = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0 })
  const globe = waterRecorder()
  manager.bind({ id: 'earth' }, globe.target)
  manager.setView('earth', 1000)
  await tick(20)
  assert.equal(globe.events.filter(event => event.startsWith('image ')).at(-1), 'image 2048')
  assert.equal(globe.events.at(-1), 'water 2048', 'the finest level ends with its own mask')
  const mid = globe.events.indexOf('image 2048')
  assert.ok(globe.events.slice(mid).every(event => event !== 'water 512'), 'no 512 mask over the 2048 level')
  manager.unbind('earth')
  assert.equal(globe.events.at(-1), 'water none', 'turning the layer off removes the mask')
  manager.dispose()

  // A first level with transparent pixels: a pixel without data must not glint.
  const gaps = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0.1 })
  const gapped = waterRecorder()
  gaps.bind({ id: 'earth' }, gapped.target)
  gaps.setView('earth', 1000)
  await tick(20)
  assert.ok(!gapped.events.some(event => event.startsWith('water ')), gapped.events.join())
  gaps.dispose()

  // A flat map (no setWaterMask) never reads the water layer.
  log.length = 0
  const flat = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0 })
  flat.bind({ id: 'earth' }, recorder().target)
  flat.setView('earth', 1000)
  await tick(20)
  assert.ok(!log.some(entry => entry.startsWith('water ')), log.join())
  flat.dispose()
})

test('quality change: the levels shown go to the new target at once and reads continue upward, never from 512', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log, [512, 2048, 4096])
  const url = 'test://pack-quality'
  const loadPack = observedPackLoader(url, fetchManifest, importReader, { idleMs: 0 })
  const manager = new ObservedSurfaceManager({ budget: observedBudget('auto', { maxTextureSize: 8192 }), loadPack, measureTransparency: () => 0 })
  const first = recorder()
  manager.bind({ id: 'mimas' }, first.target)
  manager.setView('mimas', 1000)
  await tick()
  assert.deepEqual(first.widths, ['512', '2048'], 'auto stops at 2048')
  assert.equal(manager.state('mimas')?.limit.tier, 'auto')
  log.length = 0

  // The new tier builds a new surface in the same turn: the old one is replaced, the budget moves.
  manager.unbind('mimas', { clear: false })
  manager.setBudget(observedBudget('max', { maxTextureSize: 8192 }))
  const second = recorder()
  manager.bind({ id: 'mimas' }, second.target)
  assert.deepEqual(second.widths, ['2048'], 'shown before any await: no flicker back to 512')
  manager.setView('mimas', 1000)
  await tick()
  assert.deepEqual(second.widths, ['2048', '4096'])
  assert.deepEqual(log.filter(entry => entry.startsWith('image ')), ['image 4096'], 'nothing already read is read again')
  assert.equal(log.filter(entry => entry === 'import').length, 1, 'a reader for the other cache budget')
  assert.equal(log.filter(entry => entry === 'dispose').length, 1, 'the superseded reader is released at once')
  assert.equal(observedPackReaders(url), 1)
  assert.equal(manager.state('mimas')?.limit.tier, 'max')
  assert.equal(manager.state('mimas')?.image?.width, 4096)

  // Back to auto: the level above the limit is replaced by the largest one that fits, seen or not.
  manager.unbind('mimas', { clear: false })
  manager.setBudget(observedBudget('auto', { maxTextureSize: 8192 }))
  const third = recorder()
  manager.bind({ id: 'mimas' }, third.target)
  assert.deepEqual(third.widths, [], '4096 is above the auto cap: it is not handed over')
  manager.setView('mimas', 1000)
  await tick()
  assert.equal(third.widths.at(-1), '2048')
  assert.ok(!third.widths.includes('4096'))
  manager.dispose()
  assert.equal(observedPackUsers(url), 0)
})

test('quality change: a level on the target now is replaced by one that fits when only the limit moves', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log, [512, 2048, 4096])
  const url = 'test://pack-downshift'
  const loadPack = observedPackLoader(url, fetchManifest, importReader, { idleMs: 0 })
  const manager = new ObservedSurfaceManager({ budget: observedBudget('max', { maxTextureSize: 8192 }), loadPack, measureTransparency: () => 0 })
  const target = recorder()
  manager.bind({ id: 'mimas' }, target.target)
  manager.setView('mimas', 1000)
  await tick()
  assert.equal(target.widths.at(-1), '4096')
  manager.setBudget(observedBudget('auto', { maxTextureSize: 8192 }))
  await tick()
  assert.equal(target.widths.at(-1), '2048', 'the oversized level is replaced without a new target')
  assert.equal(manager.state('mimas')?.image?.width, 2048)
  manager.dispose()
})

test('a handed-over level lives only to the end of the turn: a body that is gone keeps nothing alive', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log, [512, 2048])
  const loadPack = observedPackLoader('test://pack-handoff', fetchManifest, importReader, { idleMs: 0 })
  const manager = new ObservedSurfaceManager({ budget: observedBudget('auto', { maxTextureSize: 8192 }), loadPack, measureTransparency: () => 0 })
  const first = recorder()
  manager.bind({ id: 'mimas' }, first.target)
  manager.setView('mimas', 1000)
  await tick()
  manager.unbind('mimas', { clear: false })
  await settle()
  const later = recorder()
  manager.bind({ id: 'mimas' }, later.target)
  assert.deepEqual(later.widths, [], 'a target bound in a later turn starts from the reader')
  // Clearing a body drops the handover as well.
  manager.setView('mimas', 1000)
  await tick()
  manager.unbind('mimas', { clear: false })
  manager.unbind('mimas')
  const cleared = recorder()
  manager.bind({ id: 'mimas' }, cleared.target)
  assert.deepEqual(cleared.widths, [])
  manager.dispose()
})

test('a closed layer keeps its reader for the idle time: reopening reads nothing again and starts at the largest level held', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log, [512, 2048])
  const url = 'test://pack-idle'
  const loadPack = observedPackLoader(url, fetchManifest, importReader, { idleMs: 60 })
  const budget = observedBudget('auto', { maxTextureSize: 8192 })
  const closed = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0 })
  const first = recorder()
  closed.bind({ id: 'mimas' }, first.target)
  closed.setView('mimas', 1000)
  await tick()
  assert.deepEqual(first.widths, ['512', '2048'])
  closed.unbind('mimas')
  closed.dispose()
  assert.equal(observedPackUsers(url), 0)
  assert.equal(observedPackReaders(url), 1, 'the reader waits')
  assert.ok(!log.includes('dispose'))

  log.length = 0
  const reopened = new ObservedSurfaceManager({ budget, loadPack, measureTransparency: () => 0 })
  const second = recorder()
  reopened.bind({ id: 'mimas' }, second.target)
  reopened.setView('mimas', 1000)
  await tick()
  assert.deepEqual(second.widths, ['2048'], 'straight to the level the reader holds, no 512 step')
  assert.ok(!log.includes('import') && !log.includes('manifest'), 'the same reader, no new manifest')
  reopened.dispose()
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(observedPackReaders(url), 0, 'after the idle time the caches are dropped')
  assert.ok(log.includes('dispose'))
})

test('a reader that is closed and is not reopened is dropped after the idle time, with its reads cancelled', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log, [512, 2048], width => width === 2048)
  const url = 'test://pack-cancel'
  const loadPack = observedPackLoader(url, fetchManifest, importReader, { idleMs: 30 })
  const manager = new ObservedSurfaceManager({ budget: observedBudget('auto', { maxTextureSize: 8192 }), loadPack, measureTransparency: () => 0 })
  const target = recorder()
  manager.bind({ id: 'mimas' }, target.target)
  manager.setView('mimas', 1000)
  await tick()
  assert.deepEqual(target.widths, ['512'])
  assert.ok(log.includes('image 2048') && !log.includes('abort 2048'), '2048 is in flight')
  manager.dispose()
  assert.ok(log.includes('abort 2048'), 'closing cancels the read')
  await new Promise(resolve => setTimeout(resolve, 90))
  assert.equal(observedPackReaders(url), 0)
  assert.equal(log.filter(entry => entry === 'dispose').length, 1)
})

test('a view that lets go while its reader is still being made does not leave one behind', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = fakePack(log)
  const url = 'test://pack-early'
  const loadPack = observedPackLoader(url, fetchManifest, importReader, { idleMs: 10_000 })
  const controller = new AbortController()
  const pending = loadPack(observedBudget('auto', { maxTextureSize: 4096 }), controller.signal)
  controller.abort()
  await assert.rejects(pending)
  assert.equal(observedPackUsers(url), 0)
  assert.equal(observedPackReaders(url), 0, 'an aborted request is not waited for')
})
