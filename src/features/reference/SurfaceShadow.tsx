// Eclipse shadows on the surface map: the geometric umbra, antumbra and penumbra other bodies cast on the mapped body at
// the simulation's UTC instant, drawn by the map's own projection under its graticule and labels, with a probe of the
// solar disc's uncovered fraction. Shown with the map's day-and-night switch. States: Solar's SPK resolver (or its
// segmented fit), light-time corrected; attitude: the pinned PCK, as the 3D globes; shadow model: Orbcraft's
// eclipse field (src/lib/surfaceShadow.ts, src/lib/surfaceShadowSource.ts, docs/surface-shadow.md).
//
// Cost: nothing is drawn, and no pixel inverted, unless some body can shade the mapped body at this instant. The map's
// inverse at every pixel is Orbcraft's grid (src/lib/observedMapRaster.ts `observedMapGrid`), kept while the map does
// not move, so a new instant (the clock running) inverts nothing; the measured image reads the same grid when both
// draw at one size (ObservedMapLayer.tsx), and the grids held by both layers stay within one byte budget. While the map moves or the clock runs, the layer is
// drawn at the measured image's lower moving resolution and once more sharp when it rests. `?shadowgrid=0` draws by
// `projection.invert` per pixel instead (the reference path), for comparison.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { GeoProjection } from 'd3-geo'
import { heldObservedMapGrid, observedGridBudget, observedGridStats, observedMapGrid, prepareShadowPlayback,
  retainObservedMapGrids, setObservedGridBudget, shadowRasterSize } from '../../lib/observedMapRaster'
import { rasterizeShadow, shadowAt, type PreparedShadow, type ShadowRasterScratch, type ShadowReading } from '../../lib/surfaceShadow'
import type { SurfaceShadowState } from '../../lib/surfaceShadowState'

/** `?shadowgrid=0`: the reference path, `projection.invert` per pixel and no grid. */
const REFERENCE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shadowgrid') === '0'

/**
 * The shadow layer, drawn between the measured image (or, without one, the sphere's own fill, `base`) and the map's
 * SVG. Returns null when no body can shade the mapped body at this instant.
 */
export function SurfaceShadowCanvas({ prepared, projection, outline, width, height, moving, base }: {
  prepared: PreparedShadow
  projection: GeoProjection
  outline: string
  width: number
  height: number
  moving: boolean
  /** Fill of the sphere under the shadow when no measured image is shown (the SVG's sphere is then transparent). */
  base: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scratch = useRef<{ canvas: HTMLCanvasElement; image: ImageData; work?: ShadowRasterScratch } | null>(null)
  // The clock running counts as moving: each new instant is drawn coarse, the last one sharp.
  const lastEpoch = useRef<{ jd: number; at: number }>({ jd: NaN, at: 0 })
  // The layer's hold on the shared grids (src/lib/observedMapRaster.ts): while a field is drawn it also tells the
  // measured image to make the grid both layers read. Unmounting ends only this hold; the grids go a moment after the
  // last one, so the measured image keeps its grids and a shadow back with the next instant finds them.
  const drawing = !!prepared.field
  useEffect(() => {
    setObservedGridBudget(observedGridBudget((navigator as Navigator & { deviceMemory?: number }).deviceMemory))
    return retainObservedMapGrids(drawing)
  }, [drawing])
  useEffect(() => () => { scratch.current = null }, [])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const now = performance.now()
    const epoch = prepared.geometry.epochUtcJd
    const ticking = Number.isFinite(lastEpoch.current.jd) && lastEpoch.current.jd !== epoch && now - lastEpoch.current.at < 600
    if (lastEpoch.current.jd !== epoch) lastEpoch.current = { jd: epoch, at: now }
    const coarse = moving || ticking
    let frame = 0, rest = 0
    let cancelWarmup: (() => void) | undefined
    const paint = (still: boolean) => {
      const started = performance.now()
      // The shadow is smooth apart from its outlines: one device pixel per CSS pixel at most, so a 3× phone pays as a 1× one.
      const dpr = window.devicePixelRatio || 1
      const { w, h, ratio } = shadowRasterSize(dpr, width, height, !still)
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, w, h)
      context.setTransform(w / width, 0, 0, h / height, 0, 0)
      context.save()
      context.clip(new Path2D(outline))
      if (base) {
        context.fillStyle = getComputedStyle(canvas).getPropertyValue('--oc-map-ocean').trim() || '#1d2633'
        context.fillRect(0, 0, width, height)
      }
      let buffer = scratch.current
      if (!buffer || buffer.image.width !== w || buffer.image.height !== h) {
        const offscreen = buffer?.canvas ?? document.createElement('canvas')
        offscreen.width = w
        offscreen.height = h
        buffer = scratch.current = { canvas: offscreen, image: new ImageData(w, h) }
      }
      const invert = projection.invert?.bind(projection)
      if (invert && prepared.field) {
        const gridStarted = performance.now()
        const wasHeld = !REFERENCE && !!heldObservedMapGrid(projection, w, h, w / width)
        // Held within the byte budget, else made for this draw only (a 3× phone's grid at rest stays within it: ratio ≤ 1).
        const grid = REFERENCE ? null : observedMapGrid(projection, w, h, w / width)
        canvas.dataset.gridMs = (performance.now() - gridStarted).toFixed(1)
        canvas.dataset.grid = grid ? grid.method : 'off'
        canvas.dataset.gridHeld = grid ? (wasHeld ? 'reused' : heldObservedMapGrid(projection, w, h, w / width) === grid ? 'made' : 'unheld') : ''
        canvas.dataset.gridBytes = String(observedGridStats().bytes)
        const stats = rasterizeShadow(prepared, buffer.image, w / width, grid ?? (pixel => invert(pixel)), buffer.work)
        buffer.work = stats.scratch
        buffer.canvas.getContext('2d')?.putImageData(buffer.image, 0, 0)
        context.imageSmoothingEnabled = !still
        context.drawImage(buffer.canvas, 0, 0, width, height)
        canvas.dataset.pixels = String(stats.pixels)
        canvas.dataset.evaluated = String(stats.evaluated)
        canvas.dataset.shaded = String(stats.shaded)
        canvas.dataset.central = String(stats.central)
        canvas.dataset.minimum = stats.minimum.toFixed(4)
        if (still && !moving && grid && typeof requestIdleCallback === 'function') {
          const idle = requestIdleCallback(() => prepareShadowPlayback(projection, dpr, width, height))
          cancelWarmup = () => cancelIdleCallback(idle)
        }
      } else {
        canvas.dataset.shaded = '0'
        canvas.dataset.central = '0'
      }
      context.restore()
      canvas.dataset.ratio = ratio.toFixed(3)
      canvas.dataset.still = still ? 'true' : 'false'
      canvas.dataset.ms = (performance.now() - started).toFixed(1)
      canvas.dataset.epoch = String(epoch)
    }
    frame = requestAnimationFrame(() => {
      paint(!coarse)
      if (coarse) rest = window.setTimeout(() => paint(true), 200)
    })
    return () => { cancelAnimationFrame(frame); window.clearTimeout(rest); cancelWarmup?.() }
  }, [prepared, projection, outline, width, height, moving, base])

  return <canvas ref={canvasRef} className="surface-map-shadow" data-testid="surface-map-shadow" aria-hidden="true"
    data-casters={prepared.field?.count ?? 0} data-omitted={prepared.field?.omitted ?? 0}
    style={{ position: 'absolute', left: 0, top: 0, width, height, pointerEvents: 'none', borderRadius: 6 }} />
}

export type SurfaceShadowProbeHandle = { point(longitude: number, latitude: number): void; clear(): void }

const KIND_TEXT = {
  night: { en: 'night (the Sun has set)', zh: '夜间（太阳已落）' },
  none: { en: 'no eclipse', zh: '无食' },
  partial: { en: 'partial eclipse (penumbra)', zh: '偏食（半影）' },
  annular: { en: 'annular eclipse (antumbra)', zh: '环食（伪本影）' },
  total: { en: 'total eclipse (umbra)', zh: '全食（本影）' },
} as const

/** The probe read-out: what the solar disc looks like from the probed point. Its own state, so pointing does not redraw the map. */
export function SurfaceShadowProbe({ shadow, zh, handle }: { shadow: SurfaceShadowState; zh: boolean; handle: Ref<SurfaceShadowProbeHandle> }) {
  const names = shadow.name
  const [point, setPoint] = useState<[number, number] | null>(null)
  useImperativeHandle(handle, () => ({ point: (longitude, latitude) => setPoint([longitude, latitude]), clear: () => setPoint(null) }), [])
  if (shadow.status !== 'ready' || !shadow.prepared) return null
  const reading: ShadowReading | null = point ? shadowAt(shadow.prepared, point[0], point[1]) : null
  if (!reading) return <p className="fine-print" data-testid="surface-map-shadow-probe" data-state="idle">
    {zh ? '食影探针：指向或轻点地图，读出该处太阳圆面未被遮住的比例。' : 'Eclipse probe: point at or tap the map to read how much of the solar disc is uncovered there.'}
  </p>
  const lat = `${Math.abs(reading.latitude).toFixed(2)}°${reading.latitude >= 0 ? 'N' : 'S'}`
  const lon = `${((reading.longitude + 360) % 360).toFixed(2)}°E`
  const deepest = reading.contacts.filter(contact => contact.classification !== 'none').sort((a, b) => a.separationDeg - b.separationDeg)[0]
  return <p className="fine-print" data-testid="surface-map-shadow-probe" data-state="value" data-lon={reading.longitude.toFixed(3)} data-lat={reading.latitude.toFixed(3)}
    data-kind={reading.kind} data-visibility={reading.visibility === null ? '' : reading.visibility.toFixed(6)} data-altitude={reading.sunAltitudeDeg.toFixed(3)}>
    {zh ? '食影探针' : 'Eclipse probe'} {lat}, {lon} · {KIND_TEXT[reading.kind][zh ? 'zh' : 'en']}
    {reading.visibility !== null && <> · {zh ? '日面可见' : 'solar disc visible'} {(reading.visibility * 100).toFixed(reading.visibility > 0 && reading.visibility < 0.01 ? 2 : 1)}%</>}
    {' · '}{zh ? '太阳高度' : 'Sun altitude'} {reading.sunAltitudeDeg.toFixed(1)}°
    {deepest && reading.kind !== 'night' && <> · {names(deepest.id)} {zh ? '视半径' : 'apparent radius'} {(deepest.casterRadiusDeg * 60).toFixed(2)}′ / {zh ? '太阳' : 'Sun'} {(deepest.sunRadiusDeg * 60).toFixed(2)}′</>}
  </p>
}

/** What the layer shows, from what, and what it leaves out; one status line when nothing can be drawn. */
export function SurfaceShadowNotice({ shadow, zh, bodyName }: { shadow: SurfaceShadowState; zh: boolean; bodyName: string }) {
  const names = shadow.name
  if (shadow.status === 'off') return null
  if (shadow.status === 'pending') return <p className="fine-print" role="status" data-testid="surface-map-shadow-status" data-status="pending">{zh ? '正在读取自转模型以计算食影…' : 'Reading the rotation model for eclipse shadows…'}</p>
  if (shadow.status === 'failed') return <p className="fine-print" role="status" data-testid="surface-map-shadow-status" data-status="failed">{zh ? '自转模型读取失败，不显示食影。' : 'The rotation model could not be read; no eclipse shadows are shown.'}</p>
  const missing = shadow.missing.length ? <>{' '}{zh ? `此时刻没有星历状态、因此未画出其影子的天体：${shadow.missing.map(names).join('、')}。` : `No ephemeris state at this time, so no shadow drawn for: ${shadow.missing.map(names).join(', ')}.`}
    {shadow.loadMissing && <>{' '}<button type="button" className="quiet-button" disabled={shadow.loading} onClick={shadow.loadMissing} data-testid="surface-map-shadow-load">
      {shadow.loading ? (zh ? '正在读取星历…' : 'Loading ephemerides…') : (zh ? '读取它们的星历' : 'Load their ephemerides')}</button></>}</> : null
  if (shadow.status === 'unavailable') {
    const reason = shadow.source?.status === 'unavailable' ? shadow.source.reason : 'no-receiver-state'
    const text = {
      'no-receiver-state': zh ? `此时刻没有${bodyName}的星历状态（只有示意轨道或预报），不画食影。` : `No ephemeris state for ${bodyName} at this time (only a schematic orbit or a forecast), so no eclipse shadows are drawn.`,
      'no-sun': zh ? '此时刻没有太阳的位置，不画食影。' : 'No position for the Sun at this time, so no eclipse shadows are drawn.',
      'no-attitude': zh ? `pck00011 没有${bodyName}在此时刻的自转模型，不画食影。` : `pck00011 has no rotation model for ${bodyName} at this time, so no eclipse shadows are drawn.`,
      'no-radius': zh ? `本站没有${bodyName}的半径，不画食影。` : `Solar has no radius for ${bodyName}, so no eclipse shadows are drawn.`,
    }[reason]
    return <p className="fine-print" role="status" data-testid="surface-map-shadow-status" data-status="unavailable" data-reason={reason}>{text}{missing}</p>
  }
  const { prepared } = shadow
  const geometry = prepared!.geometry
  const field = prepared!.field
  const casters = geometry.casters.map(caster => names(caster.id))
  const shape = prepared!.shape.kind === 'wgs84' ? (zh ? 'WGS 84 椭球（大地纬度，与图包一致）' : 'the WGS 84 ellipsoid (geodetic latitude, as the surface pack)')
    : prepared!.shape.kind === 'triaxial' ? (zh ? '引用的三轴椭球' : 'the cited triaxial ellipsoid') : (zh ? '平均半径的球面' : 'the sphere of the mean radius')
  return <p className="fine-print" data-testid="surface-map-shadow-status" data-status={field ? 'shadow' : 'clear'} data-source={geometry.source} data-casters={geometry.casters.map(caster => caster.id).join(',')}>
    {field ? (zh ? `食影：${casters.join('、')}在${bodyName}上的几何本影（红边）、伪本影（橙边）与半影（黄边，深浅为日面被遮比例，细线为遮住 25%、50%、75% 处）。` : `Eclipse shadows: the geometric umbra (red edge), antumbra (orange edge) and penumbra (yellow edge, darker where more of the solar disc is covered, fine lines at 25, 50 and 75 % covered) of ${casters.join(', ')} on ${bodyName}.`)
      : casters.length ? (zh ? `此时刻${casters.join('、')}都不在太阳与${bodyName}之间，没有食影。` : `At this time none of ${casters.join(', ')} lies between the Sun and ${bodyName}: no eclipse shadow.`)
        : (zh ? `本站没有可能遮住${bodyName}日光的天体。` : `Solar has no body that could shade ${bodyName}.`)}
    {field && field.omitted > 0 && <>{' '}{zh ? `另有 ${field.omitted} 个影子因每次最多计 4 个遮挡体而未画。` : `${field.omitted} more shadows are left out (at most 4 casters at once).`}</>}
    {' '}{geometry.source === 'segmented' ? (zh ? '位置取自本站对 JPL SPK 的分段拟合' : 'Positions from Solar\'s segmented fit of the JPL SPK') : (zh ? '位置取自 JPL SPK' : 'Positions from the JPL SPK')}
    {zh ? '（太阳与遮挡体按光行时取推迟位置），朝向取自 pck00011 的 IAU 自转模型，与三维视图同源；' : ' (the Sun and casters at their light-time retarded positions), orientation from the IAU rotation model of pck00011, as in the 3D view; '}
    {zh ? `日面视为均匀亮盘，天体视为球体，地面点在${shape}上；不计大气、折射、月面边缘地形与地形遮挡。` : `the solar disc is taken as uniformly bright and the bodies as spheres, ground points on ${shape}; no atmosphere, refraction, lunar limb profile or terrain.`}
    {missing}
  </p>
}
