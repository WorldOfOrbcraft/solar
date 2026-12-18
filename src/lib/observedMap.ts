// The measured layers of one body for the 2D surface map (src/features/reference/ObservedMapLayer.tsx draws them): an
// `ObservedSurfaceManager` over the shared surface reader, one level at a time for the map's size and zoom, released
// when the layer is turned off, another body is shown or the map closes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SolarElevation } from '@dajiaohuang/orbcraft/solar/surface'
import type { SurfaceImageSource } from '@dajiaohuang/orbcraft/three/planet'
import { simulationStore } from '../state/simulation-store'
import { createObservedSurfaceManager, type ObservedState, type ObservedSurfaceManager } from './observedSurfaceLoader'
import { observedBudget } from './observedSurface'
import { observedPackLoader, observedPackUrl } from './observedSurfaceReader'
import type { RgbaGrid } from './observedMapRaster'

function observedMapDevice() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return { maxTextureSize: 16384, deviceMemoryGiB: typeof memory === 'number' ? memory : undefined }
}

export type ObservedMap = {
  state: ObservedState | undefined
  image: SurfaceImageSource | null
  /** The image's pixels (for the reprojection and the probe), read once per level. */
  pixels: RgbaGrid | null
  elevation: SolarElevation | null
  /** The radius of the map's sphere in CSS pixels (d3's scale): the level read follows it. */
  setScale(radiusPixels: number): void
}

const pixelCache = new WeakMap<object, RgbaGrid | null>()
/** The pixels of a decoded image through a canvas; null where the browser refuses (memory, tainting). */
function readPixels(image: SurfaceImageSource): RgbaGrid | null {
  if (pixelCache.has(image)) return pixelCache.get(image)!
  let grid: RgbaGrid | null = null
  try {
    const width = 'naturalWidth' in image ? image.naturalWidth : image.width
    const height = 'naturalHeight' in image ? image.naturalHeight : image.height
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context) {
      context.drawImage(image, 0, 0)
      grid = { width, height, data: context.getImageData(0, 0, width, height).data }
    }
  } catch { grid = null }
  pixelCache.set(image, grid)
  return grid
}

/** The measured layers of one body for the 2D map, read while `enabled`. Another body or turning it off releases them.
 * One manager serves the layer while it is on: a quality change moves its limits in place, another body is bound to it,
 * and only turning the layer off (or closing the map) disposes it, so its reader keeps what was read for a while. */
export function useObservedMap(bodyId: string, enabled: boolean): ObservedMap {
  const quality = simulationStore.useStore(state => state.renderQuality)
  const [layers, setLayers] = useState<{ bodyId: string; image: SurfaceImageSource | null; elevation: SolarElevation | null; state: ObservedState | undefined } | null>(null)
  const managerRef = useRef<ObservedSurfaceManager | null>(null)
  const qualityRef = useRef(quality)
  const scaleRef = useRef(0)

  useEffect(() => {
    if (!enabled) return
    const manager = createObservedSurfaceManager({
      quality: qualityRef.current,
      // The 2D layer is drawn by the browser's canvas, not one GPU texture; the quality tier and memory bound it.
      device: observedMapDevice(),
      loadPack: observedPackLoader(observedPackUrl(import.meta.env.BASE_URL)),
      pixelRatio: () => Math.min(2, window.devicePixelRatio || 1),
    })
    managerRef.current = manager
    return () => {
      managerRef.current = null
      manager.dispose()
      setLayers(null)
    }
  }, [enabled])

  useEffect(() => {
    qualityRef.current = quality
    managerRef.current?.setBudget(observedBudget(quality, observedMapDevice()))
  }, [quality, enabled])

  useEffect(() => {
    const manager = managerRef.current
    if (!enabled || !manager) return
    let image: SurfaceImageSource | null = null
    let elevation: SolarElevation | null = null
    const publish = () => setLayers({ bodyId, image, elevation, state: manager.state(bodyId) })
    const unsubscribe = manager.subscribe(publish)
    manager.bind({ id: bodyId }, {
      setSurfaceImage: next => { image = next; publish() },
      setElevation: next => { elevation = next; publish() },
    })
    if (scaleRef.current > 0) manager.setView(bodyId, 2 * scaleRef.current)
    publish()
    return () => {
      unsubscribe()
      manager.unbind(bodyId)
      setLayers(null)
    }
  }, [bodyId, enabled])

  const setScale = useCallback((radius: number) => {
    const previous = scaleRef.current
    scaleRef.current = radius
    // Levels step by factors of two or more: a change under 2% cannot pick another one.
    if (previous > 0 && Math.abs(radius - previous) < previous * 0.02) return
    managerRef.current?.setView(bodyId, 2 * radius)
  }, [bodyId])

  const current = enabled && layers?.bodyId === bodyId ? layers : null
  const image = current?.image ?? null
  const pixels = useMemo(() => image ? readPixels(image) : null, [image])
  return { state: current?.state, image, pixels, elevation: current?.elevation ?? null, setScale }
}
