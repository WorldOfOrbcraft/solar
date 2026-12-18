// Loads the measured global colour image and elevation of the bodies a reader looks at, one level at a time.
// It owns no Three objects: a target (an Orbcraft PlanetObject) receives the decoded image and the
// elevation grid. Levels are checksum-pinned by the pack's manifest and read through orbcraft's shared
// reader; this file schedules them (smallest first, one step up, nothing past what the screen,
// the quality tier or the device allows), cancels what is stale and keeps the marker's own colour
// whenever a step fails. It never alters a measured value.
//
// One manager outlives a quality change and a target swap: `setBudget` moves the width limits (and, for another cache
// budget, the reader) without starting over, and a level shown on a target that is replaced in the same turn (a new
// PlanetObject for the new tier) is handed to its successor, so nothing is read again and nothing flickers back to 512.
import type { SolarElevation, SolarSurface, SolarWaterMask, surfaceElevationGrid } from '@dajiaohuang/orbcraft/solar/surface'
import type { SurfaceImageSource } from '@dajiaohuang/orbcraft/three/planet'
import {
  goalObservedWidth, naifFromBodyId, nextObservedWidth, observedBudget, observedGapFraction, observedProductNotes, transparentFraction,
  wantedImageWidth, type ObservedBudget, type ObservedProductNote,
} from './observedSurface.ts'

export type ObservedElevationGrid = ReturnType<typeof surfaceElevationGrid>

/** What the manager needs from orbcraft's `createSolarSurfaces` reader. */
export interface ObservedReader {
  surface(body: number | string): SolarSurface | undefined
  cloudImage?(body: number | string, width: number, signal?: AbortSignal, limit?: number): Promise<SurfaceImageSource | undefined>
  image(body: number | string, width: number, signal?: AbortSignal, limit?: number): Promise<SurfaceImageSource | undefined>
  elevation(body: number | string, width: number, signal?: AbortSignal, limit?: number): Promise<SolarElevation | undefined>
  /** The static water coverage of exactly this colour width, when the pack has one. Absent on readers without the layer API. */
  waterMask?(body: number | string, width: number, signal?: AbortSignal): Promise<SolarWaterMask | undefined>
  /** Whether this reader still holds the level (reading it costs no download). A hint only; absent when it cannot tell. */
  cached?(body: number | string, kind: 'image' | 'elevation', width: number): boolean
  /** Lets go of this view's hold. The reader itself may stay a while for the next view; `immediate` ends it now. */
  dispose(immediate?: boolean): void
}
export interface ObservedPack {
  reader: ObservedReader
  elevationGrid(elevation: SolarElevation): ObservedElevationGrid
}
/** What receives the layers: the methods of `PlanetObject` the manager calls (3D), or a flat map (2D) that keeps the
 * original elevation samples for its probe and needs no seam-inclusive display grid. */
export interface ObservedTarget {
  /** Only the 3D globe opts in. Maps and sample probes use unmodified ground colour. */
  setCloudImage?(image: SurfaceImageSource | null): unknown
  setSurfaceImage(image: SurfaceImageSource | null): unknown
  /** The display grid for a mesh; built only for a target that has this method. */
  setTerrain?(grid?: ObservedElevationGrid): unknown
  /** The original (pixel-is-area) samples of the level shown, or null when it is removed. Shared cache data: read only. */
  setElevation?(elevation: SolarElevation | null): unknown
  /** Only the 3D globe opts in: open-water coverage of exactly the colour level shown, for its sun glint; null removes it.
   * Shared cache data: read only. */
  setWaterMask?(mask: SolarWaterMask | null): unknown
}

export type ObservedLayerState = {
  /** Width of the level on the globe now; 0 while only the marker's colour is shown. */
  width: number
  /** Width of the level being read, or 0. */
  loadingWidth: number
  /** The level this view is heading for (limited by the screen, the quality tier and the device), 0 when none fits. */
  goalWidth: number
  availableWidths: readonly number[]
  /** The last level that could not be read or decoded; the previous level stays in use. */
  failed?: { width: number; message: string }
  credit: string
  sourceUrl: string
  licenseUrl: string
  description: string
  notes: readonly ObservedProductNote[]
}
export type ObservedImageState = ObservedLayerState & {
  /** Share of the globe the source left without data (alpha 0), measured on the first level; null when not measured. */
  noDataFraction: number | null
}
export type ObservedElevationState = ObservedLayerState & {
  /** Reference surface the metres are above; differs by body. */
  datum: string
  /** Share of the shown level that has no elevation (-32768); null until a level is shown. */
  noDataFraction: number | null
}
export type ObservedStatus = 'pending' | 'loading' | 'ready' | 'unavailable' | 'error'
export type ObservedState = {
  bodyId: string
  status: ObservedStatus
  image?: ObservedImageState
  clouds?: ObservedLayerState & { enabled: boolean }
  elevation?: ObservedElevationState
  /** Hard width limits in force for this view, from the quality tier and device. */
  limit: Pick<ObservedBudget, 'tier' | 'imageWidth' | 'elevationWidth' | 'imageLimit'>
  /** Why nothing observed is shown, when it is not. The marker's colour stays. */
  message?: string
}

/** What a replaced target showed, kept until the same turn ends for the target that takes its place. */
type Handoff = {
  image?: { width: number; source: SurfaceImageSource; noData: number | null }
  elevation?: { width: number; value: SolarElevation; noData: number | null }
}
type LayerKind = 'image' | 'elevation' | 'clouds'
type Run = {
  running: boolean
  abort: AbortController | null
  inflight: number
  applied: number
  failed: { width: number; message: string } | null
  failedWidths: Set<number>
}
type Entry = {
  id: string
  naifId?: number
  target: ObservedTarget
  wantedPx: number
  surface?: SolarSurface
  image: Run
  clouds: Run
  elevation: Run
  imageNoData: number | null
  elevationNoData: number | null
  /** The decoded level on the target now, so that a successor target can show it at once. */
  imageSource: SurfaceImageSource | null
  elevationValue: SolarElevation | null
  /** The water mask on the target (its width, 0 when none) and the read in flight for the colour level shown. */
  water: { width: number; abort: AbortController | null }
  dead: boolean
  state: ObservedState
}

export type ObservedManagerOptions = {
  budget: ObservedBudget
  /** Reads the manifest and builds the shared reader; called once on first need and again after a failure. */
  loadPack: (budget: ObservedBudget, signal: AbortSignal) => Promise<ObservedPack>
  /** Device pixels per CSS pixel of the drawing surface. */
  pixelRatio?: () => number
  /** Share of transparent pixels of a small image, or null. Defaults to a canvas read of levels up to 1024 wide. */
  measureTransparency?: (image: SurfaceImageSource) => number | null
  /** Called after a level has been applied, so that the owner draws a frame. */
  onApplied?: () => void
  /** The smallest on-screen diameter (CSS pixels) at which elevation is read. */
  elevationMinPixels?: number
  /** Samples around the equator the displayed mesh can use (a few per vertex). Relief is displayed by displacing that mesh,
   * so levels finer than this add memory and no detail. Unbounded when absent. */
  elevationDisplayWidth?: number
  retryAfterMs?: number
  now?: () => number
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Reads a decoded image's transparency through a canvas; levels wider than 1024 are not measured. */
export function measureImageTransparency(image: SurfaceImageSource): number | null {
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height
  if (!(width > 0 && height > 0 && width <= 1024) || typeof document === 'undefined') return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(image, 0, 0)
    return transparentFraction(context.getImageData(0, 0, width, height).data)
  } catch {
    return null
  }
}

const cacheKey = (budget: ObservedBudget) => `${budget.imageCacheBytes}:${budget.terrainCacheBytes}`

export class ObservedSurfaceManager {
  private readonly hiddenClouds = new Set<string>()
  private readonly entries = new Map<string, Entry>()
  private readonly handoff = new Map<string, Handoff>()
  private readonly listeners = new Set<() => void>()
  private pack: ObservedPack | null = null
  /** The cache budget the held reader was made for. */
  private packCaches = ''
  private packLoading: AbortController | null = null
  private repacking: AbortController | null = null
  private packError: { message: string; at: number } | null = null
  private disposed = false
  private options: ObservedManagerOptions

  constructor(options: ObservedManagerOptions) { this.options = options }

  get budget() { return this.options.budget }

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  state(id: string): ObservedState | undefined { return this.entries.get(id)?.state }

  /** Starts watching a body. The target is the object whose surface this manager may change. Idempotent. */
  bind(body: { id: string; naifId?: number }, target: ObservedTarget) {
    if (this.disposed) return
    const existing = this.entries.get(body.id)
    if (existing?.target === target) return
    if (existing) this.unbind(body.id, { clear: false })
    const run = (): Run => ({ running: false, abort: null, inflight: 0, applied: 0, failed: null, failedWidths: new Set() })
    const entry: Entry = {
      id: body.id, naifId: body.naifId, target, wantedPx: 0, image: run(), elevation: run(), clouds: run(),
      imageNoData: null, elevationNoData: null, imageSource: null, elevationValue: null, water: { width: 0, abort: null }, dead: false,
      state: { bodyId: body.id, status: 'pending', limit: this.limit() },
    }
    this.entries.set(body.id, entry)
    this.resolve(entry)
    this.adopt(entry, this.handoff.get(body.id))
    this.handoff.delete(body.id)
    this.publish(entry)
  }

  /** A target that takes over from one replaced in the same turn shows the levels already read at once, within the limits in force. */
  private adopt(entry: Entry, carried: Handoff | undefined) {
    if (!carried?.image || !this.pack || !entry.surface) return
    const { budget } = this.options
    const { image, elevation } = carried
    if (image.width > budget.imageWidth || !this.widths(entry, 'image').includes(image.width)) return
    try { entry.target.setSurfaceImage(image.source) } catch { return }
    entry.image.applied = image.width
    entry.imageSource = image.source
    entry.imageNoData = image.noData
    this.pairWater(entry)
    if (elevation && elevation.width <= budget.elevationWidth && this.widths(entry, 'elevation').includes(elevation.width)) {
      try {
        if (entry.target.setTerrain) entry.target.setTerrain(this.pack.elevationGrid(elevation.value))
        entry.target.setElevation?.(elevation.value)
        entry.elevation.applied = elevation.width
        entry.elevationValue = elevation.value
        entry.elevationNoData = elevation.noData
      } catch { /* The relief is read again at its turn. */ }
    }
    this.options.onApplied?.()
  }

  private keep(entry: Entry) {
    if (!entry.imageSource || entry.image.applied <= 0) return
    const carried: Handoff = {
      image: { width: entry.image.applied, source: entry.imageSource, noData: entry.imageNoData },
      ...(entry.elevationValue && entry.elevation.applied > 0 ? { elevation: { width: entry.elevation.applied, value: entry.elevationValue, noData: entry.elevationNoData } } : {}),
    }
    this.handoff.set(entry.id, carried)
    // Only for a successor bound in this same turn; a body that left does not keep its image alive.
    queueMicrotask(() => { if (this.handoff.get(entry.id) === carried) this.handoff.delete(entry.id) })
  }

  /** Stops loading for a body. With `clear` its image and relief are removed from the target (back to the marker colour);
   * without it the target is already gone, and its levels wait (for this turn only) for the target that replaces it. */
  unbind(id: string, { clear = true }: { clear?: boolean } = {}) {
    if (clear) this.handoff.delete(id)
    const entry = this.entries.get(id)
    if (!entry) return
    entry.dead = true
    entry.image.abort?.abort()
    entry.elevation.abort?.abort()
    entry.clouds.abort?.abort()
    entry.water.abort?.abort()
    this.entries.delete(id)
    if (clear) {
      try {
        entry.target.setSurfaceImage(null); entry.target.setCloudImage?.(null); entry.target.setTerrain?.(undefined); entry.target.setElevation?.(null)
        entry.target.setWaterMask?.(null)
      } catch { /* The target may already be disposed. */ }
    } else this.keep(entry)
    this.notify()
  }

  /** Moves the limits to a new quality tier or device state without starting over. Levels in use stay (a level above the new
   * limit is replaced by the largest one that fits); a tier with other cache budgets reads on through a reader made for it,
   * from the level already shown, so what was read is not read again. Reads resume when the turn ends. */
  setBudget(budget: ObservedBudget, extras: { elevationDisplayWidth?: number } = {}) {
    if (this.disposed) return
    const previous = this.options.budget
    const display = 'elevationDisplayWidth' in extras ? extras.elevationDisplayWidth : this.options.elevationDisplayWidth
    if (JSON.stringify(previous) === JSON.stringify(budget) && display === this.options.elevationDisplayWidth) return
    this.options = { ...this.options, budget, elevationDisplayWidth: display }
    if (this.pack && cacheKey(budget) !== this.packCaches) this.repack()
    for (const entry of this.entries.values()) this.publish(entry)
    queueMicrotask(() => { if (!this.disposed) for (const entry of [...this.entries.values()]) this.schedule(entry) })
  }

  setClouds(id: string, enabled: boolean) {
    const entry = this.entries.get(id)
    if (!entry?.target.setCloudImage || entry.dead) return
    if (enabled) {
      this.hiddenClouds.delete(id)
      entry.clouds.failedWidths.clear()
      entry.clouds.failed = null
    } else {
      this.hiddenClouds.add(id)
      entry.clouds.abort?.abort()
      if (entry.clouds.applied) {
        entry.target.setCloudImage(null)
        entry.clouds.applied = 0
        this.options.onApplied?.()
      }
    }
    this.schedule(entry)
  }

  /** The pack's entry for a bound body once the manifest is read (undefined before that, or when the pack lacks it). */
  surface(id: string): SolarSurface | undefined { return this.entries.get(id)?.surface }

  /**
   * The pack's static water coverage at exactly `width` for a bound body, read on request only (no view asks for it
   * unless it draws a material that uses it). Undefined when the body, the pack, the layer or that width is absent, or
   * the reader has no water API. Shares the reader's cache and cancellation; the result is shared data: read only.
   */
  async waterMask(id: string, width: number, signal?: AbortSignal): Promise<SolarWaterMask | undefined> {
    if (this.disposed) return undefined
    const entry = this.entries.get(id)
    const pack = this.pack
    const layer = entry?.surface?.water
    if (!entry || !pack || !layer || !pack.reader.waterMask || !layer.levels.some(level => level.width === width)) return undefined
    return pack.reader.waterMask(entry.surface!.id, width, signal)
  }

  /**
   * Gives a target that draws a sun glint (the 3D globe) the water mask of exactly the colour level it shows: the mask of
   * another level is removed at once, so a coast never comes from a neighbouring level. Nothing is attached where the
   * pack has no water layer at that width (every body but Earth), where the measured first level had transparent pixels
   * (a pixel without data must not glint) or when the read fails; the globe then draws as before, without glint.
   */
  private pairWater(entry: Entry) {
    const target = entry.target
    if (!target.setWaterMask) return
    const width = entry.image.applied
    if (entry.water.width === width && width > 0) return
    entry.water.abort?.abort()
    entry.water.abort = null
    if (entry.water.width) {
      try { target.setWaterMask(null) } catch { /* The target may already be disposed. */ }
      entry.water.width = 0
    }
    if (width <= 0 || (entry.imageNoData ?? 0) > 0) return
    const controller = new AbortController()
    entry.water.abort = controller
    this.waterMask(entry.id, width, controller.signal).then(mask => {
      if (controller.signal.aborted || entry.dead || this.disposed || entry.image.applied !== width || !mask) return
      if (mask.width !== width || mask.height * 2 !== width) return
      target.setWaterMask!(mask)
      entry.water.width = width
      this.options.onApplied?.()
    }, () => { /* No glint: the colour level stays as it is. */ }).finally(() => {
      if (entry.water.abort === controller) entry.water.abort = null
    })
  }

  /** The body's current apparent diameter in CSS pixels (0 when hidden). Starts, upgrades or cancels reads. */
  setView(id: string, apparentPixels: number) {
    const entry = this.entries.get(id)
    if (!entry || this.disposed) return
    entry.wantedPx = Number.isFinite(apparentPixels) && apparentPixels > 0 ? apparentPixels : 0
    if (entry.wantedPx > 0) this.ensurePack()
    this.schedule(entry)
  }

  dispose() {
    this.disposed = true
    this.packLoading?.abort()
    this.repacking?.abort()
    this.handoff.clear()
    for (const entry of this.entries.values()) {
      entry.dead = true
      entry.image.abort?.abort()
      entry.elevation.abort?.abort()
      entry.clouds.abort?.abort()
      entry.water.abort?.abort()
    }
    this.entries.clear()
    this.pack?.reader.dispose()
    this.pack = null
    this.listeners.clear()
  }

  private limit(): ObservedState['limit'] {
    const { tier, imageWidth, elevationWidth, imageLimit } = this.options.budget
    return { tier, imageWidth, elevationWidth, imageLimit }
  }

  private ensurePack() {
    if (this.pack || this.packLoading || this.disposed) return
    const now = (this.options.now ?? Date.now)()
    if (this.packError && now - this.packError.at < (this.options.retryAfterMs ?? 30_000)) return
    const controller = new AbortController()
    this.packLoading = controller
    const { budget } = this.options
    this.options.loadPack(budget, controller.signal).then(pack => {
      if (this.disposed || controller.signal.aborted) { pack.reader.dispose(true); return }
      this.pack = pack
      this.packCaches = cacheKey(budget)
      this.packError = null
      // The tier changed while the manifest was loading: continue on a reader made for the tier now in force.
      if (cacheKey(this.options.budget) !== this.packCaches) this.repack()
      for (const entry of this.entries.values()) { this.resolve(entry); this.schedule(entry) }
    }, error => {
      if (controller.signal.aborted) return
      this.packError = { message: message(error), at: (this.options.now ?? Date.now)() }
      for (const entry of this.entries.values()) this.publish(entry)
    }).finally(() => { if (this.packLoading === controller) this.packLoading = null })
  }

  private repack() {
    if (this.disposed || !this.pack) return
    this.repacking?.abort()
    const controller = new AbortController()
    this.repacking = controller
    const { budget } = this.options
    this.options.loadPack(budget, controller.signal).then(pack => {
      if (this.disposed || controller.signal.aborted) { pack.reader.dispose(true); return }
      const old = this.pack
      this.pack = pack
      this.packCaches = cacheKey(budget)
      this.repacking = null
      // Reads in flight belong to the previous reader; they end and the loop plans the next step on the new one.
      for (const entry of this.entries.values()) { entry.image.abort?.abort(); entry.elevation.abort?.abort(); entry.clouds.abort?.abort() }
      old?.reader.dispose(true)
      for (const entry of this.entries.values()) this.schedule(entry)
    }, () => {
      // The held reader keeps serving, under the new width limits.
      if (this.repacking === controller) this.repacking = null
      if (!controller.signal.aborted) for (const entry of this.entries.values()) this.schedule(entry)
    })
  }

  private resolve(entry: Entry) {
    if (!this.pack || entry.surface) return
    const naif = entry.naifId ?? naifFromBodyId(entry.id)
    entry.surface = this.pack.reader.surface(entry.id) ?? (naif === undefined ? undefined : this.pack.reader.surface(naif))
  }

  private widths(entry: Entry, kind: LayerKind) {
    const levels = kind === 'image' ? entry.surface?.color.levels : entry.surface?.[kind]?.levels
    return levels?.map(level => level.width) ?? []
  }

  private wanted(entry: Entry) {
    return wantedImageWidth(entry.wantedPx, this.options.pixelRatio?.() ?? 1)
  }

  private limitFor(kind: LayerKind) {
    return kind === 'elevation' ? this.options.budget.elevationWidth : this.options.budget.imageWidth
  }

  private elevationWanted(entry: Entry) {
    if (entry.wantedPx < (this.options.elevationMinPixels ?? 64) || entry.image.applied <= 0) return 0
    return Math.min(this.wanted(entry), this.options.elevationDisplayWidth ?? Infinity)
  }

  private layerWanted(entry: Entry, kind: LayerKind) {
    if (kind === 'clouds' && (entry.wantedPx < 64 || !entry.image.applied ||
        this.hiddenClouds.has(entry.id) || !entry.target.setCloudImage || !this.pack?.reader.cloudImage)) return 0
    return kind === 'elevation' ? this.elevationWanted(entry) : this.wanted(entry)
  }

  private goal(entry: Entry, kind: LayerKind) {
    const wanted = this.layerWanted(entry, kind)
    return wanted > 0 ? goalObservedWidth(this.widths(entry, kind), wanted, this.limitFor(kind)) : 0
  }

  private schedule(entry: Entry) {
    if (entry.dead || !this.pack || !entry.surface) { this.publish(entry); return }
    for (const kind of ['image', 'elevation', 'clouds'] as const) {
      if (kind === 'clouds' && (!entry.surface.clouds || !entry.target.setCloudImage)) continue
      const run = entry[kind]
      // Zoomed out while a larger level is arriving: that read is stale.
      if (run.abort && run.inflight > this.goal(entry, kind)) run.abort.abort()
      void this.pump(entry, kind)
    }
    this.publish(entry)
  }

  private plan(entry: Entry, kind: LayerKind) {
    const run = entry[kind]
    const wanted = this.layerWanted(entry, kind)
    const widths = this.widths(entry, kind)
    const limit = this.limitFor(kind)
    if (run.applied > limit) {
      if (kind === 'elevation' && entry.image.applied <= 0) return undefined
      // A lower tier than the level shown: replace it at once with the one this limit allows, seen or not.
      const down = goalObservedWidth(widths, wanted > 0 ? wanted : 1, limit)
      return down > 0 && !run.failedWidths.has(down) ? down : undefined
    }
    if (!(wanted > 0)) return undefined
    let next = nextObservedWidth(widths, run.applied, wanted, limit)
    if (next === undefined) return undefined
    // A level the reader still holds costs no download: take the largest such level on the way to the goal.
    const cached = this.pack?.reader.cached
    if (kind !== 'clouds' && cached && entry.surface) {
      const goal = goalObservedWidth(widths, wanted, limit)
      for (const width of [...widths].sort((a, b) => a - b)) {
        if (width > next && width <= goal && width <= limit && cached.call(this.pack!.reader, entry.surface.id, kind, width)) next = width
      }
    }
    return run.failedWidths.has(next) ? undefined : next
  }

  private async pump(entry: Entry, kind: LayerKind) {
    const run = entry[kind]
    if (run.running) return
    run.running = true
    try {
      for (;;) {
        const pack = this.pack
        // While a reader for the new cache budget is being made nothing new starts: it would be read twice.
        if (entry.dead || this.disposed || !pack || this.repacking) return
        const width = this.plan(entry, kind)
        if (width === undefined) return
        const controller = new AbortController()
        run.abort = controller
        run.inflight = width
        this.publish(entry)
        try {
          if (kind === 'clouds') {
            const image = await pack.reader.cloudImage?.(entry.surface!.id, width, controller.signal, width)
            if (controller.signal.aborted || entry.dead) continue
            if (!image) throw new Error('Cloud composite unavailable')
            entry.target.setCloudImage?.(image)
            run.applied = width
            run.failed = null
          } else if (kind === 'image') {
            const image = await pack.reader.image(entry.surface!.id, width, controller.signal, width)
            if (controller.signal.aborted || entry.dead) continue
            if (!image) throw new Error(`The surface pack has no ${width}-wide colour level`)
            const first = run.applied === 0
            entry.target.setSurfaceImage(image)
            entry.imageSource = image
            run.applied = width
            run.failed = null
            if (first) entry.imageNoData = (this.options.measureTransparency ?? measureImageTransparency)(image)
            this.pairWater(entry)
          } else {
            const elevation = await pack.reader.elevation(entry.surface!.id, width, controller.signal, width)
            if (controller.signal.aborted || entry.dead) continue
            if (!elevation) throw new Error(`The surface pack has no ${width}-wide elevation level`)
            // Relief is shown only over the measured image: without it the terrain palette would paint elevation as colour.
            if (entry.image.applied <= 0) return
            if (entry.target.setTerrain) entry.target.setTerrain(pack.elevationGrid(elevation))
            entry.target.setElevation?.(elevation)
            entry.elevationValue = elevation
            run.applied = width
            run.failed = null
            entry.elevationNoData = observedGapFraction(elevation.samples)
          }
        } catch (error) {
          if (controller.signal.aborted) continue
          run.failedWidths.add(width)
          run.failed = { width, message: message(error) }
          return
        } finally {
          run.abort = null
          run.inflight = 0
        }
        this.publish(entry)
        this.options.onApplied?.()
        // Relief and cloud imagery wait for their underlying colour image.
        if (kind === 'image') {
          void this.pump(entry, 'elevation')
          if (entry.target.setCloudImage && entry.surface?.clouds) void this.pump(entry, 'clouds')
        }
      }
    } finally {
      run.running = false
      this.publish(entry)
    }
  }

  private layer(entry: Entry, kind: LayerKind): ObservedLayerState | undefined {
    const info = kind === 'image' ? entry.surface?.color : entry.surface?.[kind]
    if (!info) return undefined
    const run = entry[kind]
    return {
      width: run.applied, loadingWidth: run.inflight, goalWidth: this.goal(entry, kind), availableWidths: this.widths(entry, kind),
      ...(run.failed ? { failed: run.failed } : {}),
      credit: info.credit, sourceUrl: info.sourceUrl, licenseUrl: info.licenseUrl, description: info.description,
      notes: observedProductNotes(info.description),
    }
  }

  private publish(entry: Entry) {
    if (entry.dead) return
    const image = this.layer(entry, 'image')
    const elevation = this.layer(entry, 'elevation')
    const clouds = entry.target.setCloudImage && this.pack?.reader.cloudImage ? this.layer(entry, 'clouds') : undefined
    let status: ObservedStatus
    let text: string | undefined
    if (this.packError && !this.pack) { status = 'error'; text = this.packError.message }
    else if (!this.pack) status = 'pending'
    else if (!entry.surface) { status = 'unavailable'; text = 'No measured global surface for this body' }
    else if (entry.image.failed && entry.image.applied === 0) { status = 'error'; text = entry.image.failed.message }
    else if (entry.image.running || entry.clouds.running || entry.elevation.running || entry.image.inflight || entry.elevation.inflight) status = 'loading'
    else status = entry.image.applied > 0 ? 'ready' : 'pending'
    const state: ObservedState = {
      bodyId: entry.id, status, limit: this.limit(),
      ...(clouds ? { clouds: { ...clouds, enabled: !this.hiddenClouds.has(entry.id) } } : {}),
      ...(image ? { image: { ...image, noDataFraction: entry.imageNoData } } : {}),
      ...(elevation && entry.surface?.elevation ? { elevation: { ...elevation, datum: entry.surface.elevation.datum, noDataFraction: entry.elevationNoData } } : {}),
      ...(text ? { message: text } : {}),
    }
    const previous = entry.state
    if (JSON.stringify(previous) === JSON.stringify(state)) return
    entry.state = state
    this.notify()
  }

  private notify() { for (const listener of [...this.listeners]) listener() }
}

export function createObservedSurfaceManager(options: Omit<ObservedManagerOptions, 'budget'> & {
  quality: Parameters<typeof observedBudget>[0]
  device: Parameters<typeof observedBudget>[1]
}) {
  const { quality, device, ...rest } = options
  return new ObservedSurfaceManager({ ...rest, budget: observedBudget(quality, device) })
}
