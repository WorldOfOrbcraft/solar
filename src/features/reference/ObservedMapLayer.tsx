// The measured surface under the IAU surface map: the pack's global colour image (and, for the probe, its elevation)
// drawn by the map's own projection, so that labels, graticule, circles and night lie on it exactly. The same shared
// reader as the 3D globes (src/lib/observedSurfaceReader.ts) serves it, through an `ObservedSurfaceManager` that reads
// one level at a time for the map's size and zoom and drops everything when the layer is turned off or the map closes.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { GeoProjection } from 'd3-geo'
import type { ObservedMap } from '../../lib/observedMap'
import { equirectPlacement, observedGridBudget, observedGridStats, observedMapRatio, observedProbe, reprojectObserved, retainObservedMapGrids,
  setObservedGridBudget, type ObservedProbe } from '../../lib/observedMapRaster'

/** Draws the image under the map. Plate carrée is a scaled image; every other view is reprojected pixel by pixel with
 * the map's own inverse, at a lower resolution while the map moves, then again at full resolution once it rests. The
 * inverse comes from the grid the eclipse layer reads when one is held or both layers draw at this size, from a fresh
 * grid where that is the faster path for the view, else from `projection.invert` per pixel (`reprojectObserved`); the
 * grids are shared and budgeted in src/lib/observedMapRaster.ts, and this layer's hold ends when it unmounts. */
export function ObservedMapCanvas({ map, projection, view, outline, width, height, moving }: {
  map: ObservedMap
  projection: GeoProjection
  view: string
  /** The SVG path of the map's outline (the sphere), in CSS pixels: nothing is drawn outside it. */
  outline: string
  width: number
  height: number
  moving: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scratch = useRef<{ canvas: HTMLCanvasElement; image: ImageData } | null>(null)
  const { image, pixels, setScale } = map
  const scale = projection.scale()
  useEffect(() => { setScale(scale) }, [scale, setScale])
  useEffect(() => {
    setObservedGridBudget(observedGridBudget((navigator as Navigator & { deviceMemory?: number }).deviceMemory))
    const release = retainObservedMapGrids()
    return () => { scratch.current = null; release() }
  }, [])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !image) return
    let frame = 0
    let rest = 0
    const paint = (still: boolean) => {
      const started = performance.now()
      const ratio = observedMapRatio(window.devicePixelRatio || 1, width, height, !still)
      const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio))
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, w, h)
      context.setTransform(w / width, 0, 0, h / height, 0, 0)
      context.save()
      context.clip(new Path2D(outline))
      const placement = equirectPlacement(projection, view)
      if (placement) {
        context.imageSmoothingEnabled = true
        context.drawImage(image, placement.x, placement.y, placement.width, placement.height)
        canvas.dataset.path = 'image'
        delete canvas.dataset.grid
      } else if (pixels) {
        let buffer = scratch.current
        if (!buffer || buffer.image.width !== w || buffer.image.height !== h) {
          const offscreen = buffer?.canvas ?? document.createElement('canvas')
          offscreen.width = w
          offscreen.height = h
          buffer = scratch.current = { canvas: offscreen, image: new ImageData(w, h) }
        }
        if (projection.invert) {
          // The eclipse layer draws at min(1, this ratio): the same raster whenever this one is at most 1.
          const shadow = observedGridStats().shadowHolders > 0 && ratio <= 1
          const drawn = reprojectObserved(pixels, buffer.image, projection, view, w / width, { shadow })
          buffer.canvas.getContext('2d')?.putImageData(buffer.image, 0, 0)
          context.imageSmoothingEnabled = !still
          context.drawImage(buffer.canvas, 0, 0, width, height)
          canvas.dataset.grid = drawn.path
          canvas.dataset.reprojectMs = drawn.ms.toFixed(1)
          const stats = observedGridStats()
          canvas.dataset.gridBytes = String(stats.bytes)
          canvas.dataset.grids = String(stats.grids)
        }
        canvas.dataset.path = 'reproject'
      }
      context.restore()
      canvas.dataset.ratio = ratio.toFixed(3)
      canvas.dataset.still = still ? 'true' : 'false'
      canvas.dataset.ms = (performance.now() - started).toFixed(1)
    }
    frame = requestAnimationFrame(() => {
      paint(!moving)
      // Moving frames are cheap; the last one is drawn again sharp once nothing has moved for a moment.
      if (moving) rest = window.setTimeout(() => paint(true), 160)
    })
    return () => { cancelAnimationFrame(frame); window.clearTimeout(rest) }
  }, [image, pixels, projection, view, outline, width, height, moving])

  if (!image) return null
  const imageWidth = 'naturalWidth' in image ? image.naturalWidth : image.width
  return <canvas ref={canvasRef} className="surface-map-observed" data-testid="surface-map-observed" data-width={imageWidth} aria-hidden="true"
    style={{ position: 'absolute', left: 0, top: 0, width, height, pointerEvents: 'none', borderRadius: 6 }} />
}

export type ObservedProbeHandle = { point(longitude: number, latitude: number): void; clear(): void }

const formatMetres = (metres: number, zh: boolean) => `${metres.toLocaleString(zh ? 'zh-CN' : 'en-US')} ${zh ? '米' : 'm'}`
const hex = (rgb: readonly [number, number, number]) => `#${rgb.map(value => value.toString(16).padStart(2, '0')).join('')}`

/** The probe read-out: the source values under the pointer (or the last tap), unchanged. Kept in its own state, so that
 * moving the pointer does not redraw the map. */
export function ObservedProbeLine({ map, zh, handle }: { map: ObservedMap; zh: boolean; handle: Ref<ObservedProbeHandle> }) {
  const [point, setPoint] = useState<[number, number] | null>(null)
  useImperativeHandle(handle, () => ({ point: (longitude, latitude) => setPoint([longitude, latitude]), clear: () => setPoint(null) }), [])
  const probe: ObservedProbe | null = point && map.image ? observedProbe(point[0], point[1], map.pixels, map.elevation) : null
  const datum = map.state?.elevation?.datum
  if (!map.image) return null
  if (!probe) return <p className="fine-print" data-testid="surface-map-probe" data-state="idle">
    {zh ? '探针：把指针移到图上，或轻点一处，读出该点的实测像素和高程。' : 'Probe: point at the map, or tap it, to read the measured pixel and elevation there.'}
  </p>
  const lat = `${Math.abs(probe.latitude).toFixed(2)}°${probe.latitude >= 0 ? 'N' : 'S'}`
  const lon = `${((probe.longitude + 360) % 360).toFixed(2)}°E`
  return <p className="fine-print surface-map-probe" data-testid="surface-map-probe" data-state="value" data-lon={probe.longitude.toFixed(3)} data-lat={probe.latitude.toFixed(3)}
    data-colour={probe.colour === null ? '' : probe.colour === 'no-data' ? 'no-data' : hex(probe.colour)} data-colour-width={probe.colourWidth}
    data-elevation={probe.elevation === undefined ? '' : probe.elevation === null ? 'no-data' : String(probe.elevation)} data-elevation-width={probe.elevationWidth}>
    {zh ? '探针' : 'Probe'} {lat}, {lon} ·{' '}
    {probe.colour === null ? (zh ? '像素未读出' : 'pixel not read')
      : probe.colour === 'no-data' ? (zh ? `像素无数据（${probe.colourWidth} 宽层级）` : `pixel: no data (${probe.colourWidth}-wide level)`)
        : <>{zh ? '像素' : 'pixel'} <span style={{ display: 'inline-block', width: '0.8em', height: '0.8em', verticalAlign: '-0.1em', background: hex(probe.colour), border: '1px solid rgb(255 255 255 / 40%)' }} /> RGB {probe.colour.join(', ')} {zh ? `（${probe.colourWidth} 宽层级，按出处的产品类型理解，不是反照率）` : `(${probe.colourWidth}-wide level; read it as the product the source describes, not albedo)`}</>}
    {probe.elevation !== undefined && <> · {probe.elevation === null
      ? (zh ? `高程无数据（${probe.elevationWidth} 宽层级）` : `elevation: no data (${probe.elevationWidth}-wide level)`)
      : <>{zh ? '高程' : 'elevation'} {formatMetres(probe.elevation, zh)} {zh ? `（${probe.elevationWidth} 宽层级的像元值；基准：${datum ?? '见来源'}）` : `(cell value of the ${probe.elevationWidth}-wide level; datum: ${datum ?? 'see the source'})`}</>}</>}
  </p>
}
