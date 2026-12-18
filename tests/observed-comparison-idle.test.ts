import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWebglPainter, type SphereSpec } from '../src/features/compare/ObservedComparisonPaint.ts'

test('idle comparison polls without painting until a link, input or restore changes the frame', t => {
  const callbacks = new Map<number, FrameRequestCallback>()
  let next = 1
  const install = (key: string, value: unknown) => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  install('requestAnimationFrame', (fn: FrameRequestCallback) => { callbacks.set(++next, fn); return next })
  install('cancelAnimationFrame', (id: number) => callbacks.delete(id))
  const tick = () => {
    const current = [...callbacks.values()]
    assert.equal(current.length, 1)
    callbacks.clear()
    current[0](0)
  }
  const canvas = Object.assign(new EventTarget(), { width: 1, height: 1, dataset: {}, getContext: () => null })
  const calls: number[] = [], errors: string[] = []
  let ready = false, mask = false, changed = false
  const gpu = {
    render(discs: { radius: number }[]) { calls.push(discs[0].radius); changed = false; return ready },
    needsRedraw() { return changed },
    pending() { return !ready || !mask },
    status() { return ready ? 'ready' : 'compiling' },
    imageUploads: 1, skippedSurfaces: 0, get waterMaskFallbacks() { return Number(!mask) },
    dispose() {},
  }
  const api = { createPlanetDiscs: () => gpu } as unknown as Parameters<typeof createWebglPainter>[0]
  const painter = createWebglPainter(api, canvas as unknown as HTMLCanvasElement, message => errors.push(message))!
  const sphere: SphereSpec = { id: 'earth', cx: 80, cy: 80, radius: 16, angle: 0, pitch: 0,
    image: { width: 512, height: 256 } as HTMLCanvasElement }
  const frame = { width: 160, height: 160, ratio: 1 }
  painter.paint([sphere], frame)
  tick()
  for (let i = 0; i < 200; i++) tick()
  assert.deepEqual(calls, [16])
  ready = changed = true
  tick()
  assert.deepEqual(calls, [16,16])
  for (let i = 0; i < 100; i++) tick()
  assert.deepEqual(calls, [16,16])
  // Two changes during a pending poll coalesce, with the latest request taking priority.
  painter.paint([{...sphere, radius: 20}], frame)
  painter.paint([{...sphere, radius: 24}], frame)
  tick()
  assert.deepEqual(calls, [16,16,24])
  mask = changed = true
  tick()
  assert.deepEqual(calls, [16,16,24,24])
  assert.equal(painter.stats().frames, 3)
  assert.equal(callbacks.size, 0)
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  tick()
  assert.deepEqual(calls, [16,16,24,24,24])
  assert.deepEqual(errors, [])
  painter.paint([sphere], frame)
  painter.dispose()
  assert.equal(callbacks.size, 0)
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  assert.equal(callbacks.size, 0)
})
