// Recovery of the compare page's sphere painter (docs/observed-comparison.md, "Recovery"): every request is visible at
// once through the temporary software layer, the GPU takes over again by itself after a slow compile, a context loss
// or a late water program, polls slow down by wall clock but never stop while something compiles, the software layer is
// redrawn only for a new request, and every timer is released. Pure: a fake GPU, fake canvases and a fake clock; the
// real browser runs are in .local/compare-recovery.
// Run: node --experimental-strip-types --test tests/observed-comparison-recovery.test.ts
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createWebglPainter, type Drawn, type SphereSpec } from '../src/features/compare/ObservedComparisonPaint.ts'
import { FAST_POLL_MS, SLOWEST_POLL_MS, SLOW_AFTER_MS, SLOW_POLL_MS, gpuOutcome, pollDelay } from '../src/features/compare/ObservedComparisonRecovery.ts'

type Api = Parameters<typeof createWebglPainter>[0]

/** Animation frames, timers and the clock, all under the test's control. */
function clock(t: TestContext) {
  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, { at: number; fn: () => void }>()
  let id = 0, time = 0
  const install = (key: string, value: unknown) => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => { if (saved) Object.defineProperty(globalThis, key, saved); else Reflect.deleteProperty(globalThis, key) })
  }
  install('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++id, fn); return id })
  install('cancelAnimationFrame', (key: number) => { frames.delete(key) })
  install('setTimeout', (fn: () => void, ms = 0) => { timers.set(++id, { at: time + ms, fn }); return id })
  install('clearTimeout', (key: number) => { timers.delete(key) })
  install('performance', { now: () => time })
  return {
    get pending() { return frames.size + timers.size },
    get timers() { return [...timers.values()].map(timer => timer.at - time) },
    /** One animation frame of 16 ms, then any timer that is due. */
    frame() {
      time += 16
      const current = [...frames.values()]
      frames.clear()
      for (const fn of current) fn(time)
      for (const [key, timer] of [...timers]) if (timer.at <= time) { timers.delete(key); timer.fn() }
    },
    /** Lets `ms` pass frame by frame. */
    run(ms: number) { const end = time + ms; while (time < end) this.frame() },
  }
}

function fakeCanvas(withContext = true) {
  let drawn = 0
  const canvas = Object.assign(new EventTarget(), {
    width: 1, height: 1, dataset: {} as Record<string, string>, style: { visibility: '' },
    getContext: (kind: string) => kind === '2d' && withContext
      ? { setTransform() {}, clearRect() { drawn++ } }
      : null,
  })
  return { canvas, get clears() { return drawn } }
}

/** A planet-discs stand-in: compiles until `ready`, water until `water`, loses its context on demand. */
function fakeGpu() {
  const state = { ready: false, water: false, lost: false, failed: false, skip: 0, changed: false, renders: 0, throws: false }
  const options: unknown[] = []
  const gpu = {
    render() {
      state.renders++
      state.changed = false
      if (state.throws) throw new Error('boom')
      return state.ready && !state.lost && !state.failed
    },
    needsRedraw() { return state.changed && !state.lost },
    pending() { return !state.lost && !state.failed && (!state.ready || !state.water) },
    status() { return state.lost ? 'lost' : state.failed ? 'failed' : state.ready ? 'ready' : 'compiling' },
    get imageUploads() { return 3 },
    get skippedSurfaces() { return state.ready ? state.skip : 0 },
    get waterMaskFallbacks() { return state.ready && !state.water ? 1 : 0 },
    releaseImage() {},
    dispose() {},
  }
  const softDraws: string[] = []
  const api = {
    createPlanetDiscs: (_canvas: unknown, option: unknown) => { options.push(option); return gpu },
    drawPlanetCanvas: (_context: unknown, disc: { radius: number }) => { softDraws.push(`r${disc.radius}`) },
    clearPlanetCanvasCaches: () => {},
  } as unknown as Api
  return { state, api, options, softDraws, gpu }
}

const sphere = (id: string, radius = 16): SphereSpec => ({ id, cx: 80, cy: 80, radius, angle: 0, pitch: 0, image: { width: 512, height: 256 } as HTMLCanvasElement })
const frame = { width: 160, height: 160, ratio: 1 }
const three = [sphere('earth', 30), sphere('mars', 16), sphere('moon', 8)]

function setup(t: TestContext) {
  const time = clock(t)
  const gpu = fakeGpu()
  const main = fakeCanvas()
  const layer = fakeCanvas()
  const errors: string[] = [], drawn: Drawn[] = []
  const painter = createWebglPainter(gpu.api, main.canvas as unknown as HTMLCanvasElement, message => errors.push(message),
    { layer: layer.canvas as unknown as HTMLCanvasElement, onDrawn: next => drawn.push(next) })!
  return { time, gpu, main, layer, errors, drawn, painter }
}

test('poll cadence: every frame at first, then slowly by wall clock, never stopping', () => {
  assert.equal(pollDelay(0), 'frame')
  assert.equal(pollDelay(FAST_POLL_MS - 1), 'frame')
  assert.equal(pollDelay(FAST_POLL_MS), SLOW_POLL_MS)
  assert.equal(pollDelay(SLOW_AFTER_MS), SLOWEST_POLL_MS)
  assert.equal(pollDelay(3_600_000), SLOWEST_POLL_MS)
  assert.equal(gpuOutcome({ status: 'ready', ok: true, skipped: 0, pending: true }), 'complete')
  assert.equal(gpuOutcome({ status: 'ready', ok: true, skipped: 1, pending: true }), 'compiling')
  assert.equal(gpuOutcome({ status: 'ready', ok: true, skipped: 1, pending: false }), 'upload')
  assert.equal(gpuOutcome({ status: 'compiling', ok: false, skipped: 0, pending: true }), 'compiling')
  assert.equal(gpuOutcome({ status: 'lost', ok: false, skipped: 0, pending: false }), 'lost')
  assert.equal(gpuOutcome({ status: 'failed', ok: false, skipped: 0, pending: false }), 'failed')
})

test('options: deferred, mapped-only, with the image budget', t => {
  const { gpu, painter } = setup(t)
  assert.deepEqual(gpu.options, [{ deferCompile: true, mappedOnly: true, imageCacheBytes: 128 * 1024 * 1024 }])
  painter.dispose()
})

test('a slow compile shows the software discs on the first frame, then the GPU takes over without input', t => {
  const { time, gpu, main, layer, errors, drawn, painter } = setup(t)
  painter.paint(three, frame)
  time.frame()
  // First frame: nothing waits for the GPU. All three spheres are drawn in software, the GPU canvas is hidden.
  assert.deepEqual(gpu.softDraws, ['r30', 'r16', 'r8'])
  assert.equal(layer.canvas.style.visibility, '')
  assert.equal(main.canvas.style.visibility, 'hidden')
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'compiling' })
  // Fifteen seconds of compiling: polls slow down but continue; the software layer is not redrawn by polls.
  time.run(15_000)
  assert.equal(gpu.softDraws.length, 3)
  assert.equal(gpu.state.renders, 1)
  assert.equal(time.pending, 1)
  assert.ok(time.timers[0] <= SLOWEST_POLL_MS)
  // The programs link: the next poll draws on the GPU and hides the software layer; water still compiles.
  gpu.state.ready = gpu.state.changed = true
  time.run(SLOWEST_POLL_MS + 16)
  assert.equal(gpu.state.renders, 2)
  assert.equal(main.canvas.style.visibility, '')
  assert.equal(layer.canvas.style.visibility, 'hidden')
  assert.equal(layer.canvas.width, 1)
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'water-pending' })
  assert.equal(main.canvas.dataset.frames, '1')
  assert.equal(main.canvas.dataset.waterFallbacks, '1')
  // The water program is late too (well past the old 600-frame limit): it is still picked up.
  time.run(30_000)
  assert.equal(gpu.state.renders, 2)
  gpu.state.water = gpu.state.changed = true
  time.run(SLOWEST_POLL_MS + 16)
  assert.equal(gpu.state.renders, 3)
  assert.equal(main.canvas.dataset.waterFallbacks, '0')
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'ready' })
  // Nothing left to wait for: no poll, no timer.
  assert.equal(time.pending, 0)
  assert.deepEqual(errors, [])
  painter.dispose()
})

test('a mask linked by the post-draw status read wakes the last frame even with no work left', t => {
  const { time, gpu, main, drawn, painter } = setup(t)
  gpu.state.ready = true
  let fallback = 0
  const render = gpu.gpu.render
  gpu.gpu.render = () => {
    fallback = gpu.state.water ? 0 : 1
    return render()
  }
  Object.defineProperty(gpu.gpu, 'waterMaskFallbacks', { get: () => fallback })
  const status = gpu.gpu.status
  gpu.gpu.status = () => {
    // The driver finished after the first draw. That draw still lacks the mask.
    if (gpu.state.renders === 1 && !gpu.state.water) gpu.state.water = gpu.state.changed = true
    return status()
  }
  painter.paint(three, frame)
  time.frame()
  assert.equal(main.canvas.dataset.waterFallbacks, '1')
  time.frame()
  assert.equal(main.canvas.dataset.waterFallbacks, '0')
  assert.equal(gpu.state.renders, 2)
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'ready' })
  assert.equal(time.pending, 0)
  painter.dispose()
})

test('a refused mapped image and a permanently unavailable water shader do not report compilation', t => {
  const { time, gpu, drawn, painter } = setup(t)
  gpu.state.ready = gpu.state.water = true
  gpu.state.skip = 1
  const render = gpu.gpu.render
  gpu.gpu.render = () => render() && !gpu.state.skip
  painter.paint(three, frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'upload' })
  assert.equal(time.pending, 0)
  gpu.state.skip = 0
  Object.defineProperty(gpu.gpu, 'waterMaskFallbacks', { get: () => 1 })
  painter.paint(three, frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'water-unavailable' })
  assert.equal(time.pending, 0)
  painter.dispose()
})

test('dragging during a compile redraws the software layer once per request, on the next frame even during a slow poll', t => {
  const { time, gpu, painter } = setup(t)
  painter.paint(three, frame)
  time.run(5_000)
  assert.equal(gpu.softDraws.length, 3)
  for (let step = 0; step < 900; step++) {
    // Two inputs in one frame coalesce to the latest.
    painter.paint(three.map(spec => ({ ...spec, angle: step })), frame)
    painter.paint(three.map(spec => ({ ...spec, angle: step + 0.5 })), frame)
    time.frame()
  }
  assert.equal(gpu.softDraws.length, 3 + 900 * 3)
  assert.equal(time.pending, 1)
  painter.dispose()
  assert.equal(time.pending, 0)
})

test('context loss shows the software discs at once and the restore brings the GPU back without input', t => {
  const { time, gpu, main, layer, errors, drawn, painter } = setup(t)
  gpu.state.ready = gpu.state.water = true
  painter.paint(three, frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'ready' })
  assert.equal(gpu.softDraws.length, 0)
  gpu.state.lost = true
  main.canvas.dispatchEvent(new Event('webglcontextlost'))
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'lost' })
  assert.equal(gpu.softDraws.length, 3)
  assert.equal(main.canvas.style.visibility, 'hidden')
  assert.equal(main.canvas.dataset.gpu, 'lost')
  // While lost nothing polls; the software figure stays for as long as it takes.
  time.run(20_000)
  assert.equal(time.pending, 0)
  assert.equal(gpu.softDraws.length, 3)
  // The browser restores the context; the programs relink in the background.
  gpu.state.lost = false
  gpu.state.ready = false
  main.canvas.dispatchEvent(new Event('webglcontextrestored'))
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'compiling' })
  assert.equal(gpu.softDraws.length, 3, 'the same request is not drawn again')
  gpu.state.ready = gpu.state.changed = true
  time.run(100)
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'ready' })
  assert.equal(layer.canvas.style.visibility, 'hidden')
  assert.equal(time.pending, 0)
  assert.deepEqual(errors, [])
  painter.dispose()
})

test('failure, a throwing render and a refused upload show the software discs instead of an empty figure', t => {
  const { time, gpu, errors, drawn, painter } = setup(t)
  gpu.state.failed = true
  painter.paint(three, frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'failed: failed' })
  assert.equal(time.pending, 0)
  gpu.state.failed = false
  gpu.state.ready = gpu.state.water = true
  gpu.state.throws = true
  painter.paint([sphere('earth', 31)], frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'error: boom' })
  gpu.state.throws = false
  gpu.state.skip = 1
  painter.paint([sphere('earth', 32)], frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'software', reason: 'upload' })
  assert.equal(time.pending, 0)
  // A new image (or view) retries the GPU.
  gpu.state.skip = 0
  painter.paint([sphere('earth', 33)], frame)
  time.frame()
  assert.deepEqual(drawn.at(-1), { by: 'gpu', reason: 'ready' })
  assert.deepEqual(gpu.softDraws, ['r30', 'r16', 'r8', 'r31', 'r32'])
  assert.deepEqual(errors, [])
  painter.dispose()
})

test('without a software layer the painter keeps its old contract and gives up by wall clock', t => {
  const time = clock(t)
  const gpu = fakeGpu()
  const main = fakeCanvas()
  const errors: string[] = []
  const painter = createWebglPainter(gpu.api, main.canvas as unknown as HTMLCanvasElement, message => errors.push(message))!
  painter.paint(three, frame)
  time.run(9_000)
  assert.deepEqual(errors, [])
  time.run(3_000)
  assert.deepEqual(errors, ['WebGL2 discs did not become ready'])
  assert.equal(gpu.softDraws.length, 0)
  painter.dispose()
  assert.equal(time.pending, 0)
})

test('dispose releases every frame, timer and listener, also from a slow poll and while lost', t => {
  const { time, gpu, main, layer, painter } = setup(t)
  painter.paint(three, frame)
  time.run(12_000)
  assert.equal(time.pending, 1)
  painter.dispose()
  assert.equal(time.pending, 0)
  assert.equal(layer.canvas.style.visibility, 'hidden')
  main.canvas.dispatchEvent(new Event('webglcontextrestored'))
  main.canvas.dispatchEvent(new Event('webglcontextlost'))
  assert.equal(time.pending, 0)
  painter.paint(three, frame)
  assert.equal(time.pending, 0)
  assert.equal(gpu.state.renders, 1)
})
