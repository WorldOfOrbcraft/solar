import { describe, expect, it, vi } from 'vitest'
import { mountViewport } from '@dajiaohuang/orbcraft/view'
import { ScreenPointIndex } from '../../src/lib/screenPointIndex'

describe('render scheduling and indexed pixel picking', () => {
  it('coalesces scene changes, flushes captures and cancels disposed draws', () => {
    const callbacks = new Map<number, FrameRequestCallback>(); let next = 0, draws = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++next, callback); return next })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { callbacks.delete(id) })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('window', { devicePixelRatio: 1, matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }) })
    const host = { getBoundingClientRect: () => ({ width: 32, height: 32 }), clientWidth: 32, clientHeight: 32 } as HTMLElement
    const renderer = mountViewport(host, { render: () => draws++, pixelRatio: () => 1 })
    try {
      for (let n = 0; n < 100; n++) renderer.invalidate()
      expect(callbacks.size).toBe(1)
      const callback = callbacks.get(next)!; callbacks.delete(next); callback(0)
      expect(draws).toBe(1)
      renderer.invalidate(); renderer.flush()
      expect(draws).toBe(2); expect(callbacks.size).toBe(0)
      renderer.invalidate(); renderer.dispose(); renderer.invalidate()
      expect(callbacks.size).toBe(0); expect(draws).toBe(2)
    } finally {
      renderer.dispose()
      vi.unstubAllGlobals()
    }
  })
  it('matches a brute-force nearest point including cell edges and overlaps', () => {
    const points = Array.from({ length: 10000 }, (_, n) => [((n * 7919) % 1040) - 10, ((n * 3571) % 800) - 10])
    points[1] = points[0]
    const index = new ScreenPointIndex(1024, 768, points.length)
    points.forEach(([x, y], n) => index.add(n, x, y))
    for (let n = 0; n < 250; n++) {
      const x = (n * 113) % 1024, y = (n * 193) % 768
      let expected = -1, distance = 81
      points.forEach(([px, py], ordinal) => { const d = (px - x) ** 2 + (py - y) ** 2; if (d < distance) { distance = d; expected = ordinal } })
      expect(index.nearest(x, y)).toBe(expected)
    }
  })
  it('clears cached memberships before reusing the index for a new frame', () => {
    const index = new ScreenPointIndex(64, 64, 2)
    index.add(0, 10, 10)
    expect(index.nearest(10, 10)).toBe(0)
    index.clear()
    index.add(1, 40, 40)
    expect(index.nearest(10, 10)).toBe(-1)
    expect(index.nearest(40, 40)).toBe(1)
  })
})
