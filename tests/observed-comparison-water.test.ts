// Checks of the compare page's static water masks (docs/observed-comparison.md, "Water"): exact pairing with the colour
// level, level changes without a blink, cancellation, errors, the missing/unavailable paths, alpha gating without
// touching shared data, release of every image and mask, and that only a view that asks reads a mask (no request for
// other bodies or for the 3D globes and 2D map). Pure: the DOM, GPU and real pack are covered by .local/compare-water.
// Run: node --experimental-strip-types --test tests/observed-comparison-water.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ComparisonWater, gateWaterByAlpha, waterFits, type WaterOffer, type WaterPair } from '../src/features/compare/ObservedComparisonWater.ts'
import { ObservedSurfaceManager } from '../src/lib/observedSurfaceLoader.ts'
import { observedPackLoader } from '../src/lib/observedSurfaceReader.ts'
import { observedBudget } from '../src/lib/observedSurface.ts'

type Img = { width: number; height: number; name: string }
type Mask = { width: number; height: number; data: Uint8Array }
const img = (width: number, name = `img${width}`): Img => ({ width, height: width / 2, name })
const mask = (width: number, fill = 255): Mask => ({ width, height: width / 2, data: new Uint8Array(width * width / 2).fill(fill) })
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

/** A controllable read: resolve or reject it later, and see whether it was aborted. */
function deferred() {
  let resolve!: (value: Mask | undefined) => void, reject!: (error: unknown) => void
  const promise = new Promise<Mask | undefined>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function harness() {
  const log: string[] = []
  const retired: WaterPair<Img>[] = []
  const discarded: Img[] = []
  const timers: { callback: () => void; cleared: boolean }[] = []
  let changes = 0
  const water = new ComparisonWater<Img>({
    retire: pair => { retired.push(pair); log.push(`retire ${pair.image.name}${pair.water ? `+mask${pair.water.width}` : ''}`) },
    discard: image => { discarded.push(image); log.push(`discard ${image.name}`) },
    onChange: () => { changes++ },
    setTimer: callback => { const timer = { callback, cleared: false }; timers.push(timer); return timer },
    clearTimer: timer => { (timer as { cleared: boolean }).cleared = true },
  })
  const signals: AbortSignal[] = []
  const offer = (image: Img, read: () => Promise<Mask | undefined>, widths = [512, 2048], prepare: WaterOffer<Img>['prepare'] = m => m): WaterOffer<Img> => ({
    image, waterWidths: widths, prepare,
    read: signal => { signals.push(signal); log.push(`read ${image.width}`); return read() },
  })
  return { water, log, retired, discarded, timers, signals, offer, changes: () => changes }
}

test('normal: the first level shows at once, then carries the mask of exactly its size (the pack\'s own bytes)', async () => {
  const h = harness()
  const read = deferred()
  const first = img(512)
  h.water.offer('earth', h.offer(first, () => read.promise))
  assert.equal(h.water.pair('earth')?.image, first, 'not held back for the mask')
  assert.equal(h.water.pair('earth')?.status, 'loading')
  assert.equal(h.water.pair('earth')?.water, undefined)
  const published = mask(512)
  const bytes = published.data.slice()
  read.resolve(published)
  await tick()
  assert.equal(h.water.pair('earth')?.status, 'on')
  assert.equal(h.water.pair('earth')?.water, published, 'an attested-opaque level draws the shared mask itself, no copy')
  assert.deepEqual(published.data, bytes)
  assert.ok(waterFits(h.water.pair('earth')!.water!, first))
})

test('no layer at this width (every other body): no read, the disc is as before', () => {
  const h = harness()
  h.water.offer('mars', h.offer(img(512), () => { throw new Error('must not read') }, []))
  h.water.offer('earth', h.offer(img(1024), () => { throw new Error('must not read') }))
  assert.equal(h.water.pair('mars')?.status, 'none')
  assert.equal(h.water.pair('earth')?.status, 'none', 'a width without a water level is never paired with a neighbour')
  assert.deepEqual(h.log, [])
})

test('level change: the pair on screen stays until the next level\'s mask is in, then both swap together', async () => {
  const h = harness()
  const small = img(512), large = img(2048)
  h.water.offer('earth', h.offer(small, async () => mask(512)))
  await tick()
  assert.equal(h.water.pair('earth')?.status, 'on')
  const read = deferred()
  h.water.offer('earth', h.offer(large, () => read.promise))
  assert.equal(h.water.pair('earth')?.image, small, 'still the 512 pair')
  assert.equal(h.water.pair('earth')?.water?.width, 512)
  read.resolve(mask(2048))
  await tick()
  const pair = h.water.pair('earth')!
  assert.equal(pair.image, large)
  assert.equal(pair.water?.width, 2048)
  assert.equal(pair.status, 'on')
  assert.ok(h.timers[0].cleared, 'the wait timer is cleared')
  assert.deepEqual(h.log.filter(line => line.startsWith('retire')), ['retire img512+mask512'], 'old image and mask retired once')
})

test('level change: a slow mask does not hold the next level past the wait; it is attached when it comes', async () => {
  const h = harness()
  h.water.offer('earth', h.offer(img(512), async () => mask(512)))
  await tick()
  const read = deferred()
  const large = img(2048)
  h.water.offer('earth', h.offer(large, () => read.promise))
  h.timers[0].callback()
  assert.equal(h.water.pair('earth')?.image, large)
  assert.equal(h.water.pair('earth')?.status, 'loading')
  assert.equal(h.water.pair('earth')?.water, undefined, 'never the 512 mask on the 2048 image')
  read.resolve(mask(2048))
  await tick()
  assert.equal(h.water.pair('earth')?.water?.width, 2048)
})

test('cancel: a superseded level is discarded and its read aborted; a body that leaves releases all and ignores late results', async () => {
  const h = harness()
  h.water.offer('earth', h.offer(img(512), async () => mask(512)))
  await tick()
  const slow = deferred()
  const staged = img(2048, 'staged')
  h.water.offer('earth', h.offer(staged, () => slow.promise))
  // The tier drops while 2048 waits: the manager hands 512 again (a new composed copy).
  const again = img(512, 'again')
  h.water.offer('earth', h.offer(again, async () => mask(512)))
  assert.ok(h.signals[1].aborted, 'the 2048 read is aborted')
  assert.ok(h.discarded.includes(staged), 'the never-shown level is released')
  slow.resolve(mask(2048))
  await tick()
  assert.equal(h.water.pair('earth')?.image.name, 'again')
  assert.equal(h.water.pair('earth')?.water?.width, 512)

  const late = deferred()
  h.water.offer('moon', h.offer(img(512, 'moon'), () => late.promise))
  const before = h.changes()
  h.water.drop('moon')
  assert.ok(h.signals.at(-1)!.aborted)
  late.resolve(mask(512))
  await tick()
  assert.equal(h.water.pair('moon'), undefined)
  assert.equal(h.changes(), before + 1, 'only the drop itself is published')
  assert.ok(h.log.includes('retire moon'))
})

test('errors: a failed, mismatched or unpairable mask leaves the image without water, and a failed width is not read again', async () => {
  const h = harness()
  h.water.offer('earth', h.offer(img(512), async () => { throw new Error('checksum mismatch') }))
  await tick()
  assert.equal(h.water.pair('earth')?.status, 'failed')
  assert.equal(h.water.pair('earth')?.reason, 'checksum mismatch')
  assert.equal(h.water.pair('earth')?.water, undefined)
  h.water.offer('earth', h.offer(img(512, 'retry'), async () => mask(512)))
  assert.equal(h.log.filter(line => line === 'read 512').length, 1, 'not read again in this view')
  assert.equal(h.water.pair('earth')?.status, 'failed')

  h.water.offer('venus', h.offer(img(2048), async () => mask(512)))
  await tick()
  assert.equal(h.water.pair('venus')?.status, 'failed', 'a mask of another size is never attached')
  h.water.offer('titan', h.offer(img(512), async () => mask(512), [512], () => null))
  await tick()
  assert.equal(h.water.pair('titan')?.status, 'failed')
  h.water.offer('io', h.offer(img(512), async () => mask(512), [512], () => { throw new Error('tainted') }))
  await tick()
  assert.equal(h.water.pair('io')?.reason, 'tainted')
  // A synchronous throw from the reader is a failure too, not an exception out of offer().
  h.water.offer('ceres', h.offer(img(512), () => { throw new Error('sync') }, [512]))
  await tick()
  assert.equal(h.water.pair('ceres')?.status, 'failed')
})

test('unavailable: a reader without the water API (Orbcraft before the layer) draws as before', async () => {
  const h = harness()
  h.water.offer('earth', h.offer(img(512), async () => undefined))
  await tick()
  assert.equal(h.water.pair('earth')?.status, 'unavailable')
  assert.equal(h.water.pair('earth')?.water, undefined)
})

test('alpha gating: missing pixels are never water; the shared mask and the image are not written', () => {
  const m = { width: 4, height: 2, data: Uint8Array.of(255, 255, 0, 128, 255, 255, 255, 0) }
  const opaque = new Uint8ClampedArray(32).fill(255)
  assert.equal(gateWaterByAlpha(m, opaque), m, 'fully covered: the mask itself')
  const rgba = opaque.slice()
  rgba[1 * 4 + 3] = 0
  rgba[3 * 4 + 3] = 128
  rgba[5 * 4 + 3] = 51
  const before = { mask: m.data.slice(), rgba: rgba.slice() }
  const gated = gateWaterByAlpha(m, rgba)!
  assert.notEqual(gated, m)
  assert.deepEqual([...gated.data], [255, 0, 0, 64, 255, 51, 255, 0])
  assert.deepEqual(m.data, before.mask)
  assert.deepEqual(rgba, before.rgba)
  assert.equal(gateWaterByAlpha(m, new Uint8ClampedArray(8)), null, 'sizes disagree')
})

test('memory: every image and mask is released exactly once, on replacement, drop or dispose', async () => {
  const h = harness()
  const images: Img[] = []
  for (const width of [512, 2048, 512, 2048]) {
    const image = img(width, `e${images.length}`)
    images.push(image)
    h.water.offer('earth', h.offer(image, async () => mask(width)))
    await tick()
  }
  const pending = img(2048, 'pending')
  images.push(pending)
  h.water.offer('earth', h.offer(pending, () => new Promise(() => undefined)))
  const moon = img(512, 'moon')
  images.push(moon)
  h.water.offer('moon', h.offer(moon, async () => undefined, []))
  h.water.dispose()
  const released = [...h.retired.map(pair => pair.image), ...h.discarded]
  for (const image of images) assert.equal(released.filter(item => item === image).length, 1, `${image.name} released once`)
  assert.equal(h.water.ids().length, 0)
  assert.ok(h.signals.at(-1)!.aborted, 'reads in flight are aborted on dispose')
  // After dispose an offer is released at once and nothing is read.
  const late = img(512, 'late')
  h.water.offer('earth', h.offer(late, () => { throw new Error('must not read') }))
  assert.ok(h.discarded.includes(late))
})

// ---------------------------------------------------------------- the shared reader: who reads a mask

function waterPack(log: string[], { withApi = true, waterWidths = [512, 2048] } = {}) {
  const layer = { description: 'd', credit: 'NASA; x', sourceUrl: 'https://example.test/w', licenseUrl: '', downloadUrl: '', sha256: '' }
  const earth = {
    id: 'earth', name: 'Earth', naif: 399,
    color: { ...layer, levels: [512, 2048].map(width => ({ width, height: width / 2, opaque: true })) },
    water: { ...layer, levels: waterWidths.map(width => ({ width, height: width / 2 })) },
  }
  const mars = { id: 'mars', name: 'Mars', naif: 499, color: { ...layer, levels: [512, 2048].map(width => ({ width, height: width / 2 })) } }
  const bodies = [earth, mars]
  const find = (body: string | number) => bodies.find(entry => entry.id === body || entry.naif === body)
  return {
    importReader: async () => ({
      createSolarSurfaces: () => ({
        surface: find,
        image: async (body: string | number, width: number) => { log.push(`image ${find(body)?.id} ${width}`); return { width, height: width / 2 } },
        elevation: async () => undefined,
        ...(withApi ? {
          waterMask: async (body: string | number, width: number, signal?: AbortSignal) => {
            log.push(`water ${find(body)?.id} ${width} ${signal ? 'signal' : 'nosignal'}`)
            return { width, height: width / 2, data: new Uint8Array(width * width / 2) }
          },
        } : {}),
        dispose: () => { log.push('dispose') },
      }),
      surfaceElevationGrid: () => ({}),
    }) as never,
    fetchManifest: (async () => ({ ok: true, status: 200, json: async () => ({ version: 1, bodies }) })) as unknown as typeof fetch,
  }
}

test('only a view that asks reads a mask: binding and drawing bodies (3D, 2D, compare) reads none', async () => {
  const log: string[] = []
  const { importReader, fetchManifest } = waterPack(log)
  const loadPack = observedPackLoader('test://water-only-when-asked', fetchManifest, importReader, { idleMs: 0 })
  const manager = new ObservedSurfaceManager({ budget: observedBudget('max', { maxTextureSize: 4096 }), loadPack, measureTransparency: () => 0 })
  manager.bind({ id: 'earth' }, { setSurfaceImage: () => undefined })
  manager.bind({ id: 'mars' }, { setSurfaceImage: () => undefined })
  manager.setView('earth', 200)
  manager.setView('mars', 200)
  for (let i = 0; i < 10; i++) await tick()
  assert.ok(log.some(line => line.startsWith('image earth')))
  assert.equal(log.filter(line => line.startsWith('water')).length, 0, 'no mask without a request')
  assert.equal(manager.surface('earth')?.id, 'earth')
  assert.equal(manager.surface('nowhere'), undefined)
  // Asked: only an exact width of a body that has the layer is read.
  assert.equal(await manager.waterMask('mars', 512), undefined)
  assert.equal(await manager.waterMask('earth', 1024), undefined)
  assert.equal(await manager.waterMask('nowhere', 512), undefined)
  const stop = new AbortController()
  const read = await manager.waterMask('earth', 2048, stop.signal)
  assert.equal(read?.width, 2048)
  assert.deepEqual(log.filter(line => line.startsWith('water')), ['water earth 2048 signal'])
  manager.dispose()
  assert.equal(await manager.waterMask('earth', 512), undefined, 'nothing after dispose')
})

test('a reader without the water API, or a manifest without the layer, gives no mask and makes no request', async () => {
  for (const options of [{ withApi: false }, { waterWidths: [] as number[] }]) {
    const log: string[] = []
    const { importReader, fetchManifest } = waterPack(log, options)
    const loadPack = observedPackLoader(`test://water-${JSON.stringify(options)}`, fetchManifest, importReader, { idleMs: 0 })
    const manager = new ObservedSurfaceManager({ budget: observedBudget('max', { maxTextureSize: 4096 }), loadPack, measureTransparency: () => 0 })
    manager.bind({ id: 'earth' }, { setSurfaceImage: () => undefined })
    manager.setView('earth', 200)
    for (let i = 0; i < 6; i++) await tick()
    assert.equal(await manager.waterMask('earth', 512), undefined)
    assert.equal(log.filter(line => line.startsWith('water')).length, 0)
    manager.dispose()
  }
})

test('no other source file reads a water mask: the 3D globes and the 2D map stay as they were', () => {
  const root = resolve(import.meta.dirname, '../src')
  const files: string[] = []
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.tsx?$/.test(name)) files.push(path) } }
  walk(root)
  const callers = files.filter(file => /\.waterMask\(/.test(readFileSync(file, 'utf8'))).map(file => file.slice(root.length + 1).replace(/\\/g, '/')).sort()
  assert.deepEqual(callers, ['features/compare/ObservedComparison.tsx', 'lib/observedSurfaceLoader.ts'])
  const component = readFileSync(resolve(root, 'features/compare/ObservedComparison.tsx'), 'utf8')
  // The mask is asked for the width of the composed level only, through the shared manager.
  assert.match(component, /manager\.waterMask\(id, width, signal\)/)
  assert.doesNotMatch(component, /createSolarSurfaces|solar\/surface'/)
})
