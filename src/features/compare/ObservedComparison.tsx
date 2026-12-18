// Observed spheres at one linear scale for the bodies the compare page shows (docs/observed-comparison.md). Loaded on
// demand by ObservedComparisonSlot; it never runs with the table's first screen.
//
// Each body that can carry a measured surface is read through the same shared reader and level scheduler as the 3D
// globes and the 2D surface map (src/lib/observedSurfaceReader.ts, observedSurfaceLoader.ts), drawn by Orbcraft's planet
// discs in one WebGL2 context (Canvas2D where that is unavailable). A body without a measured image, or one that is
// still loading, is a dashed outline of its diameter; a body without a radius, or under one pixel at this scale, is
// named under the figure. The sources and licences are the shared notice's, per body.
//
// Where the pack also has static water coverage for the exact colour level on a sphere (Earth), that mask is read after
// the level is shown and paired with it (ObservedComparisonWater.ts), so open water is lit as water; no other body and
// no other view reads it.
import type { DiscWaterMask } from '@dajiaohuang/orbcraft/gpu/planet-discs'
import type { SurfaceImageSource } from '@dajiaohuang/orbcraft/three/planet'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localized } from '@dajiaohuang/orbcraft/content'
import { useI18n } from '../../i18n/context'
import { ObservedSurfaceNotice } from '../../components/ObservedSurfaceNotice'
import { BODY_PHYSICAL } from '../../data/physical'
import { loadObservedCatalog, observedCatalogReady } from '../../lib/observedBodies'
import { naifFromBodyId, observedBudget } from '../../lib/observedSurface'
import { createObservedSurfaceManager, type ObservedState, type ObservedSurfaceManager } from '../../lib/observedSurfaceLoader'
import { observedPackLoader, observedPackUrl } from '../../lib/observedSurfaceReader'
import { simulationStore } from '../../state/simulation-store'
import type { ReferenceIndex } from '../reference/referenceData'
import {
  centralAngle, centralPitch, formatKm, formatPixels, layoutSpheres, scaleBarKm, sphereCanCarry, sphereMode, sphereRadius,
  type SphereBody, type SphereMode, type SphereRadius,
} from './ObservedComparisonModel'
import {
  composeOpaque, createCanvasPainter, createWebglPainter, loadDiscs, readImageRgba, releaseComposed, type Backend, type Drawn, type Painter, type SphereSpec,
} from './ObservedComparisonPaint'
import { ComparisonWater, gateWaterByAlpha, type WaterPair, type WaterStatus } from './ObservedComparisonWater'

/** The widest level this view reads. The tier and device memory can only lower it further. */
const TEXTURE_LIMIT = 4096
const MAX_RATIO = 2
/** A replaced or retired image is let go this long after its successor was handed over, so that a frame already queued still has it. */
const RELEASE_DELAY_MS = 600
const NOTE: Record<string, { en: string; zh: string }> = {
  radar: { en: 'radar', zh: '雷达' },
  'near-infrared': { en: 'near-infrared', zh: '近红外' },
  monochrome: { en: 'monochrome', zh: '单色' },
  'enhanced-colour': { en: 'enhanced colour', zh: '增强色' },
  'approximate-natural-colour': { en: 'approx. natural colour', zh: '近似自然色' },
  snapshot: { en: 'one-rotation snapshot', zh: '一次自转快照' },
}
const WATER_NOTE: Record<WaterStatus, { en: string; zh: string } | null> = {
  none: null,
  loading: { en: 'reading water mask', zh: '正在读取水面掩膜' },
  on: { en: 'water from a static mask', zh: '水面取自静态掩膜' },
  failed: { en: 'water mask unavailable, seas lit as ground', zh: '水面掩膜不可用，海面按陆地打光' },
  unavailable: { en: 'water mask unavailable, seas lit as ground', zh: '水面掩膜不可用，海面按陆地打光' },
}
const ORIGIN: Record<SphereRadius['origin'], { en: string; zh: string }> = {
  solar: { en: "Solar's physical table", zh: 'Solar 物理参数表' },
  'solar-pack': { en: "this page's cited mean radius", zh: '本页引用的平均半径' },
  'orbcraft-catalog': { en: 'Orbcraft Solar System catalog', zh: 'Orbcraft 太阳系目录' },
}

type Item = SphereBody & { name: string; radius: SphereRadius | null }
type Pair = WaterPair<HTMLCanvasElement>

function devicePixelRatioNow() { return Math.min(MAX_RATIO, Math.max(1, window.devicePixelRatio || 1)) }
function device() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return { maxTextureSize: TEXTURE_LIMIT, deviceMemoryGiB: typeof memory === 'number' ? memory : undefined }
}

export function ObservedComparison({ ids, index }: { ids: readonly string[]; index: ReferenceIndex }) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const quality = simulationStore.useStore(state => state.renderQuality)
  const figureRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // The temporary software discs over the GPU canvas while it cannot draw every sphere (ObservedComparisonRecovery.ts).
  const layerRef = useRef<HTMLCanvasElement>(null)
  const managerRef = useRef<ObservedSurfaceManager | null>(null)
  const painterRef = useRef<Painter | null>(null)
  // The composed copies of the decoded levels and their water masks: owned by `water` (changed only in callbacks), shown
  // to rendering as snapshots.
  const waterRef = useRef<ComparisonWater<HTMLCanvasElement> | null>(null)
  const publishRef = useRef<(() => void) | null>(null)
  const bound = useRef(new Set<string>())
  const graveyard = useRef(new Map<HTMLCanvasElement | DiscWaterMask, ReturnType<typeof setTimeout>>())
  const ratioRef = useRef(1)
  const [width, setWidth] = useState(0)
  const [ratio, setRatio] = useState(1)
  const [backend, setBackend] = useState<Backend | 'none'>('webgl')
  const [painterEpoch, setPainterEpoch] = useState(0)
  // What the figure shows right now: the GPU discs or, for a while, the software ones (null before the first frame).
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  const [composed, setComposed] = useState<ReadonlyMap<string, Pair>>(() => new Map())
  const [states, setStates] = useState<ReadonlyMap<string, ObservedState>>(() => new Map())
  const [waterLayers, setWaterLayers] = useState<ReadonlyMap<string, { credit: string; sourceUrl: string }>>(() => new Map())
  const [catalogEpoch, setCatalogEpoch] = useState(0)
  const [longitude, setLongitude] = useState(0)
  const [latitude, setLatitude] = useState(0)

  // ---- the bodies: names, kinds and radii. Solar's table first, then this page's cited radius, then Orbcraft's catalog.
  const idKey = ids.join('\n')
  const bodies = useMemo<Item[]>(() => (idKey ? idKey.split('\n') : []).map(id => {
    const entity = index.entities.get(id)
    const sameAs = entity?.sameAs as { naif?: unknown } | undefined
    const fact = index.facts(id).find(item => item.name === 'meanRadius')
    const body: SphereBody = {
      id, type: entity?.type,
      naifId: naifFromBodyId(id) ?? (typeof sameAs?.naif === 'number' ? sameAs.naif : undefined),
      tableKm: BODY_PHYSICAL[id]?.radiusKm,
      factKm: fact?.value,
    }
    return { ...body, name: localized(entity?.name, language) || id, radius: null }
  }), [idKey, index, language])
  const needsCatalog = bodies.some(body => !body.tableKm && !body.factKm)
  useEffect(() => {
    if (!needsCatalog || observedCatalogReady()) return
    let active = true
    void loadObservedCatalog().then(() => { if (active) setCatalogEpoch(value => value + 1) })
    return () => { active = false }
  }, [needsCatalog])
  const items = useMemo<Item[]>(() => bodies.map(body => ({ ...body, radius: sphereRadius(body) })), [bodies, catalogEpoch]) // eslint-disable-line react-hooks/exhaustive-deps
  const catalogPending = needsCatalog && !observedCatalogReady()

  // ---- width of the figure
  useEffect(() => {
    const element = figureRef.current
    if (!element) return
    const measure = () => setWidth(Math.floor(element.clientWidth))
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(element)
    const onResize = () => { const next = devicePixelRatioNow(); ratioRef.current = next; setRatio(next); measure() }
    ratioRef.current = devicePixelRatioNow()
    setRatio(ratioRef.current)
    window.addEventListener('resize', onResize)
    return () => { observer?.disconnect(); window.removeEventListener('resize', onResize) }
  }, [])

  const layout = useMemo(() => layoutSpheres(items.map(item => ({ id: item.id, radiusKm: item.radius?.km ?? null })), { width }), [items, width])
  const cells = useMemo(() => new Map(layout.cells.map(cell => [cell.id, cell])), [layout])
  // The bodies the reader is asked about: drawn at 1 px or more, and of a kind that can carry a measured image.
  const reading = useMemo(() => items.filter(item => cells.has(item.id) && sphereCanCarry(item)), [items, cells])
  const readingKey = reading.map(item => item.id).join('|')

  // ---- the renderer: WebGL2 discs, then Canvas2D, then outlines only
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || backend === 'none') return
    let cancelled = false
    let painter: Painter | null = null
    setDrawn(null)
    loadDiscs().then(api => {
      if (cancelled) return
      const layer = layerRef.current
      if (layer) layer.style.visibility = 'hidden'
      painter = backend === 'webgl'
        ? createWebglPainter(api, canvas, () => { if (!cancelled) setBackend('canvas') }, {
          layer,
          onDrawn: next => { if (!cancelled) setDrawn(next) },
        })
        : createCanvasPainter(api, canvas)
      if (!painter) { setBackend(backend === 'webgl' ? 'canvas' : 'none'); return }
      canvas.dataset.backend = painter.backend
      painterRef.current = painter
      setPainterEpoch(value => value + 1)
    }, () => { if (!cancelled) setBackend('none') })
    return () => {
      cancelled = true
      painter?.dispose()
      if (painterRef.current === painter) painterRef.current = null
    }
  }, [backend])

  // ---- the shared reader and level scheduler (one manager for the section's life)
  useEffect(() => {
    const manager = createObservedSurfaceManager({
      quality: simulationStore.getState().renderQuality,
      device: device(),
      loadPack: observedPackLoader(observedPackUrl(import.meta.env.BASE_URL)),
      pixelRatio: () => ratioRef.current,
      // Only the colour image is wanted here: no relief, no clouds, and no elevation download.
      elevationMinPixels: Number.POSITIVE_INFINITY,
    })
    managerRef.current = manager
    const buried = graveyard.current
    // Let go of a retired image or mask a little later, so that a frame already queued still has it. A mask is shared
    // reader data: only its GPU copy is released, its bytes are never touched.
    const later = (item: HTMLCanvasElement | DiscWaterMask) => {
      if (buried.has(item)) return
      buried.set(item, setTimeout(() => {
        buried.delete(item)
        painterRef.current?.release(item)
        if (item instanceof HTMLCanvasElement) releaseComposed(item)
      }, RELEASE_DELAY_MS))
    }
    const water = new ComparisonWater<HTMLCanvasElement>({
      retire: pair => { later(pair.image); if (pair.water) later(pair.water) },
      discard: image => later(image),
      onChange: () => setComposed(new Map(water.ids().map(id => [id, water.pair(id)!] as const))),
    })
    waterRef.current = water
    const publish = () => {
      setStates(new Map([...bound.current].flatMap(id => { const state = manager.state(id); return state ? [[id, state] as const] : [] })))
      setWaterLayers(previous => {
        const next = new Map([...bound.current].flatMap(id => {
          const layer = manager.surface(id)?.water
          return layer ? [[id, { credit: layer.credit, sourceUrl: layer.sourceUrl }] as const] : []
        }))
        return next.size === previous.size && [...next.keys()].every(id => previous.has(id)) ? previous : next
      })
    }
    publishRef.current = publish
    const unsubscribe = manager.subscribe(publish)
    const kept = bound.current
    return () => {
      unsubscribe()
      // Water first: it aborts mask reads and hands every image and mask to the graveyard, which is emptied at once.
      water.dispose()
      waterRef.current = null
      publishRef.current = null
      manager.dispose()
      managerRef.current = null
      kept.clear()
      for (const [item, timer] of buried) { clearTimeout(timer); if (item instanceof HTMLCanvasElement) releaseComposed(item) }
      buried.clear()
    }
  }, [])
  useEffect(() => { managerRef.current?.setBudget(observedBudget(quality, device())) }, [quality])

  const retire = useCallback((id: string) => { waterRef.current?.drop(id) }, [])

  /** Hands a decoded level to the sphere, with the pack's water mask of exactly its width when there is one. */
  const offer = useCallback((id: string, source: SurfaceImageSource) => {
    const manager = managerRef.current
    const water = waterRef.current
    if (!manager || !water) return
    let image: HTMLCanvasElement
    try { image = composeOpaque(source) } catch { return }
    const surface = manager.surface(id)
    const width = image.width
    // The manifest attests this exact level fully covered: its mask is drawn as published. Otherwise missing pixels are
    // taken out of the mask first, so that "no data" grey is never lit as water.
    const opaque = surface?.color.levels.find(level => level.width === width)?.opaque === true
    water.offer(id, {
      image,
      waterWidths: surface?.water?.levels.map(level => level.width) ?? [],
      read: signal => manager.waterMask(id, width, signal),
      prepare: mask => {
        if (opaque) return mask
        const rgba = readImageRgba(source)
        return rgba ? gateWaterByAlpha(mask, rgba) : null
      },
    })
  }, [])

  // Bodies enter and leave the manager as the picker changes; a body that leaves lets go of its level at once.
  useEffect(() => {
    const manager = managerRef.current
    if (!manager) return
    const wanted = new Set(reading.map(item => item.id))
    for (const item of reading) {
      if (bound.current.has(item.id)) continue
      bound.current.add(item.id)
      manager.bind({ id: item.id, naifId: item.naifId }, {
        setSurfaceImage: image => { if (image) offer(item.id, image); else retire(item.id) },
      })
    }
    for (const id of [...bound.current]) {
      if (wanted.has(id)) continue
      bound.current.delete(id)
      manager.unbind(id)
      retire(id)
    }
    publishRef.current?.()
  }, [readingKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // The wanted level follows the drawn diameter.
  useEffect(() => {
    const manager = managerRef.current
    if (!manager) return
    for (const item of reading) manager.setView(item.id, cells.get(item.id)?.diameter ?? 0)
  }, [reading, cells, readingKey])

  const stateOf = (id: string): ObservedState | undefined => states.get(id)
  // The drawn bodies whose pack entry has a water layer (states change when the manifest arrives), with its credit.
  const watered = reading.flatMap(item => {
    const layer = waterLayers.get(item.id)
    return layer ? [{ id: item.id, name: item.name, ...layer }] : []
  })
  const modes = useMemo(() => new Map<string, SphereMode>(items.map(item => [item.id, sphereMode(item, states.get(item.id), composed.has(item.id))])), [items, states, composed])

  // ---- draw
  useEffect(() => {
    const painter = painterRef.current
    if (!painter || !layout.height) return
    const specs: SphereSpec[] = []
    for (const cell of layout.cells) {
      const pair = composed.get(cell.id)
      if (!pair || modes.get(cell.id) !== 'sphere') continue
      specs.push({
        id: cell.id, cx: cell.cx, cy: cell.cy, radius: cell.diameter / 2, image: pair.image, ...(pair.water ? { water: pair.water } : {}),
        angle: centralAngle(longitude), pitch: centralPitch(latitude),
      })
    }
    painter.paint(specs, { width: layout.width, height: layout.height, ratio })
  }, [layout, longitude, latitude, ratio, painterEpoch, composed, modes])

  const drawnNames = layout.cells.map(cell => items.find(item => item.id === cell.id)).filter((item): item is Item => !!item)
  const outside = layout.outside.flatMap(entry => {
    const item = items.find(candidate => candidate.id === entry.id)
    return item ? [{ item, entry }] : []
  })
  const bar = scaleBarKm(layout.pxPerKm)
  const largest = items.find(item => item.id === layout.largestId)
  const kmPerPixel = layout.pxPerKm > 0 ? 1 / layout.pxPerKm : 0
  const lonLabel = `${longitude}°E`
  const latLabel = `${Math.abs(latitude)}°${latitude < 0 ? 'S' : 'N'}`

  const statusText = (item: Item, mode: SphereMode, state: ObservedState | undefined) => {
    switch (mode) {
      case 'sphere': {
        const notes = state?.image?.notes.map(note => NOTE[note]?.[zh ? 'zh' : 'en']).filter(Boolean) ?? []
        const water = WATER_NOTE[composed.get(item.id)?.status ?? 'none']
        if (water) notes.push(water[zh ? 'zh' : 'en'])
        // The title says these are measured images; the line names what kind of product each one is.
        return notes.length ? notes.join(' · ') : (zh ? '实测图' : 'measured image')
      }
      case 'loading': return state?.image?.failed ? (zh ? '图像读取失败，仅显示直径轮廓' : 'image failed, outline only') : (zh ? '读取中，先显示直径轮廓' : 'loading, outline only')
      case 'no-surface': return zh ? '图包没有此天体的全球实测图，仅显示直径轮廓' : 'no global measured image in the pack, outline only'
      case 'unsupported': return zh ? '此类天体没有全球实测图，仅显示直径轮廓' : 'no global measured image for this kind of body, outline only'
      case 'error': return zh ? '实测图不可用，仅显示直径轮廓' : 'measured image unavailable, outline only'
    }
    return item.id
  }

  return <div className="observed-comparison-body" data-testid="observed-comparison" data-backend={backend}
    data-drawn={backend === 'webgl' ? drawn?.by ?? 'pending' : backend === 'canvas' ? 'software' : 'none'} data-bodies={layout.cells.map(cell => cell.id).join(',')}>
    <div className="oc-compare-controls">
      <label className="oc-compare-slider">
        <span>{zh ? '中心经度' : 'Central longitude'} <output>{lonLabel}</output></span>
        <input type="range" min={0} max={355} step={5} value={longitude} onChange={event => setLongitude(Number(event.currentTarget.value))}
          aria-valuetext={lonLabel} data-testid="observed-comparison-longitude" />
      </label>
      <label className="oc-compare-slider">
        <span>{zh ? '中心纬度' : 'Central latitude'} <output>{latLabel}</output></span>
        <input type="range" min={-90} max={90} step={5} value={latitude} onChange={event => setLatitude(Number(event.currentTarget.value))}
          aria-valuetext={latLabel} data-testid="observed-comparison-latitude" />
      </label>
      <button type="button" className="quiet-button" disabled={longitude === 0 && latitude === 0} onClick={() => { setLongitude(0); setLatitude(0) }}>
        {zh ? '回到 0°E, 0°' : 'Reset to 0°E, 0°'}
      </button>
    </div>

    <div ref={figureRef} className="oc-compare-figure" style={{ height: layout.height || undefined }} data-testid="observed-comparison-figure">
      <canvas key={backend} ref={canvasRef} className="oc-compare-canvas" aria-hidden="true" style={{ width: layout.width, height: layout.height }} />
      {backend === 'webgl' && <canvas ref={layerRef} className="oc-compare-soft" aria-hidden="true" data-testid="observed-comparison-soft"
        style={{ position: 'absolute', left: 0, top: 0, maxWidth: 'none', pointerEvents: 'none', width: layout.width, height: layout.height }} />}
      <svg className="oc-compare-outlines" width={layout.width} height={layout.height} aria-hidden="true" focusable="false">
        {layout.cells.map(cell => {
          const mode = modes.get(cell.id)
          return <circle key={cell.id} cx={cell.cx} cy={cell.cy} r={cell.diameter / 2 + (mode === 'sphere' ? 0.5 : 0)} data-body={cell.id} data-mode={mode}
            className={mode === 'sphere' ? 'oc-ring' : 'oc-ring oc-ring-outline'} />
        })}
      </svg>
      <ul className="oc-compare-labels" aria-label={zh ? '同比例球面上的天体' : 'Bodies drawn at one scale'}>
        {drawnNames.map(item => {
          const cell = cells.get(item.id)!
          const mode = modes.get(item.id)!
          const state = stateOf(item.id)
          return <li key={item.id} style={{ left: cell.x, top: cell.labelY, width: cell.width }} data-body={item.id} data-mode={mode}
            data-water={composed.get(item.id)?.status ?? 'none'}>
            <strong>{item.name}</strong>
            <span>{zh ? '半径' : 'R'} {formatKm(item.radius!.km, zh)}</span>
            <small>{formatPixels(cell.diameter, zh)}{zh ? ' 直径' : ' across'}</small>
            <small className="oc-status">{statusText(item, mode, state)}</small>
          </li>
        })}
      </ul>
      {!layout.cells.length && <p className="oc-compare-empty" role="status">{catalogPending ? (zh ? '正在查找半径…' : 'Looking up radii…') : (zh ? '所选天体都没有可用的半径，无法画出。' : 'None of the chosen bodies has a radius to draw.')}</p>}
    </div>

    {backend === 'none' && <p className="fine-print" role="status">{zh ? '此浏览器无法绘制球面（WebGL2 与 Canvas 均不可用），仅显示直径轮廓。' : 'This browser can draw neither with WebGL2 nor Canvas, so only the diameter outlines are shown.'}</p>}
    {backend === 'webgl' && drawn?.reason === 'water-unavailable' && <p className="fine-print" role="status">
      {zh ? '地球底图仍可见，当前 GPU 无法显示水面反光。' : 'Earth’s image is visible. Water reflections are unavailable on the GPU.'}
    </p>}
    {backend === 'webgl' && drawn?.by === 'software' && <p className="fine-print" role="status" data-testid="observed-comparison-interim" data-reason={drawn.reason}>
      {drawn.reason === 'compiling'
        ? (zh ? 'GPU 着色器正在编译。画面暂由 Canvas 绘制，编译完成后会自动切回 GPU。' : 'Canvas is drawing the spheres while the shaders compile. The GPU will take over automatically.')
        : drawn.reason === 'lost'
          ? (zh ? 'GPU 上下文已丢失。画面暂由 Canvas 绘制，浏览器恢复 GPU 后会自动切回。' : 'The GPU context was lost, so the spheres are drawn in software until the browser restores it.')
          : (zh ? 'GPU 无法绘制全部实测图，暂用 Canvas 软件绘制。' : 'The GPU cannot draw every measured image, so the spheres are drawn in software for now.')}
    </p>}
    {backend === 'canvas' && <p className="fine-print" role="status" data-testid="observed-comparison-fallback">{zh ? 'WebGL2 不可用，已改用 Canvas 软件绘制。' : 'WebGL2 is unavailable, so the spheres are drawn in software with Canvas.'}</p>}

    {layout.pxPerKm > 0 && <p className="oc-compare-scale" data-testid="observed-comparison-scale" data-px-per-km={layout.pxPerKm}>
      {bar !== null && <span className="oc-scale-bar" style={{ width: bar * layout.pxPerKm }} aria-hidden="true" />}
      <span>
        {zh ? '同一线性比例：' : 'One linear scale: '}
        {bar !== null && `${formatKm(bar, zh)} = ${formatPixels(bar * layout.pxPerKm, zh)}；`}
        {zh ? `1 像素 ≈ ${formatKm(kmPerPixel, zh)}` : `1 px ≈ ${formatKm(kmPerPixel, zh)}`}
        {largest && (zh ? `；最大的 ${largest.name} 直径 ${formatPixels(layout.largestDiameter, zh)}。` : `; the largest, ${largest.name}, is ${formatPixels(layout.largestDiameter, zh)} across.`)}
      </span>
    </p>}

    {outside.length > 0 && <ul className="oc-compare-outside fine-print" data-testid="observed-comparison-outside" aria-label={zh ? '未画出的天体' : 'Bodies not drawn'}>
      {outside.map(({ item, entry }) => <li key={item.id} data-body={item.id} data-reason={entry.reason}>
        <strong>{item.name}</strong>{' — '}
        {entry.reason === 'subpixel'
          ? (zh ? `半径 ${formatKm(item.radius!.km, zh)}，在此比例下直径约 ${formatPixels(entry.diameter, zh)}，不足 1 像素，不放大也不画出。`
            : `radius ${formatKm(item.radius!.km, zh)}; at this scale it is ${formatPixels(entry.diameter, zh)} across, under 1 px, so it is neither enlarged nor drawn.`)
          : catalogPending
            ? (zh ? '正在从 Orbcraft 目录查找半径…' : 'Looking up a radius in the Orbcraft catalog…')
            : (zh ? '没有可引用的半径（Solar 物理表、本页参数表、Orbcraft 目录均未给出），不画出。' : 'No radius is stated (not in Solar’s table, this page’s table or the Orbcraft catalog), so nothing is drawn.')}
      </li>)}
    </ul>}

    <details className="oc-compare-radii">
      <summary>{zh ? '半径来源与画法限制' : 'Radius sources and what is not drawn'}</summary>
      <ul className="fine-print">
        {items.map(item => <li key={item.id}>
          <strong>{item.name}</strong>{': '}
          {item.radius
            ? <>{formatKm(item.radius.km, zh)} · {ORIGIN[item.radius.origin][zh ? 'zh' : 'en']}
              {item.radius.origin === 'orbcraft-catalog' && <> ({item.radius.source}{item.radius.basis ? `, ${item.radius.basis === 'derived' ? (zh ? '推算' : 'derived') : (zh ? '测得' : 'measured')}` : ''})</>}</>
            : (zh ? '无半径' : 'no radius')}
        </li>)}
      </ul>
      <p className="fine-print">{zh
        ? '每个天体按其半径画成圆球：不画形状模型（小天体、扁率）、大气、云、环（包括土星环）和地形起伏，只显示实测颜色图。半径取 Solar 自己的物理表，其次是本页表格引用的平均半径，最后是 Orbcraft 目录并注明其出处；这只决定球的大小，不改动任何数据。'
        : 'Every body is a sphere of its radius: no shape models (small bodies, flattening), atmospheres, clouds, rings (Saturn’s included) or relief, only the measured colour image. The radius comes from Solar’s own physical table, then the mean radius this page’s table prints, then the Orbcraft catalog with the source it names. This sets the size of the sphere only; no data is changed.'}</p>
    </details>
    <p className="fine-print">{zh
      ? `光照：所有天体用同一个示意方向的光，不是各天体当时的真实太阳相位；每个球的朝向（经纬度）相同，可用滑块转动，不随时间变化。灰色平涂表示该处图像无数据（保持原样、不填充）。颜色是各图像产品本身的颜色（雷达、近红外、增强或假彩色，见各天体标注与下方来源），不是照片，除非来源这样说明。`
      : 'Lighting: one illustrative direction for every body, not the real Sun phase of any body; all spheres face the same longitude and latitude (turn them with the sliders), and nothing changes with time. Flat grey marks pixels the source left without data (kept as they are, not filled). Colours are those of each image product (radar, near-infrared, enhanced or false colour; see each body’s tag and the sources below), not photographs unless the source says so.'}</p>

    {watered.length > 0 && <p className="fine-print" data-testid="observed-comparison-water">
      {zh
        ? `在${watered.map(entry => entry.name).join('、')}上，静态水陆掩膜只控制反光和粗糙度。它无法反映当时的岸线、海冰或潮汐。地球的极区显示修正参考了 NOAA 地形。掩膜缺失时海陆统一打光。数据来自 `
        : `A static land/water mask sets gloss and roughness on ${watered.map(entry => entry.name).join(', ')}. It cannot track the coastline, sea ice or tides at the displayed time. Earth’s polar display uses a correction based on NOAA relief. Without a mask, land and water share one lighting model. Data from `}
      {watered.map((entry, index) => <span key={entry.id}>{index > 0 && '; '}<a href={entry.sourceUrl} target="_blank" rel="noreferrer">{entry.credit.split(';')[0]}</a></span>)}
    </p>}

    <div className="oc-compare-notices" data-testid="observed-comparison-notices">
      {reading.map(item => <ObservedSurfaceNotice key={item.id} state={stateOf(item.id)} bodyName={item.name} placement="inline" />)}
    </div>
  </div>
}

export default ObservedComparison
