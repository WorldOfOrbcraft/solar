// Draws the compared spheres with Orbcraft's planet discs: one WebGL2 context for every body (`createPlanetDiscs`, shaders
// compiled in the background with `deferCompile`), or, where WebGL2 is unavailable or fails, the same discs through the
// Canvas2D rasteriser (`drawPlanetCanvas`). Both are loaded only when the section is first drawn.
//
// A change to the layout, the view angle, a decoded level or a linked program schedules a frame.
// During compilation only the driver completion flag is polled. A disc whose measured image could not be bound would fall
// back to the library's procedural ground, which this page must never show; the images are therefore composed onto an
// opaque neutral base first (see `composeOpaque`) and kept well inside the renderer's resident budget. `stats().uploads`
// lets a check confirm that every image was bound.
//
// A sphere may carry the pack's static water coverage of exactly its level (`surfaceWater`, ObservedComparisonWater.ts):
// it only decides which pixels are open water for the illustrative light (gloss and roughness); colour is unchanged.
// The mask program compiles in the background like the others; until it links the library draws the colour rule and
// counts `waterMaskFallbacks`, and the painter draws again once it can.
import type { DiscWaterMask, PlanetDisc } from '@dajiaohuang/orbcraft/gpu/planet-discs'
import type { SurfaceImageSource } from '@dajiaohuang/orbcraft/three/planet'
import { NO_DATA_COLOUR, UNIFORM_LIGHT, sphereSeed } from './ObservedComparisonModel.ts'
import { NO_LAYER_TIMEOUT_MS, PollHandle, gpuOutcome, pollDelay } from './ObservedComparisonRecovery.ts'

type DiscsApi = typeof import('@dajiaohuang/orbcraft/gpu/planet-discs')
export type Backend = 'webgl' | 'canvas'

export type SphereSpec = {
  id: string
  /** Centre and radius in CSS pixels of the figure. */
  cx: number
  cy: number
  radius: number
  /** An opaque, decoded 2:1 equirectangular image (see `composeOpaque`). */
  image: HTMLCanvasElement
  /** Open-water coverage of exactly `image`'s size, or none (the disc keeps the library's colour rule). */
  water?: DiscWaterMask
  angle: number
  pitch: number
}
export type Frame = { width: number; height: number; ratio: number }

export interface Painter {
  readonly backend: Backend
  /** Draws these spheres now, or as soon as the renderer is ready. Replaces any earlier request. */
  paint(specs: readonly SphereSpec[], frame: Frame): void
  /** Lets go of an image's or a water mask's GPU copy as soon as its owner retires it. */
  release(image: HTMLCanvasElement | DiscWaterMask): void
  /** Counters for checks: frames drawn, GPU uploads (images and masks), compile state, discs whose mask did not apply. */
  stats(): { frames: number; uploads: number; status: string; backend: Backend; waterFallbacks: number }
  dispose(): void
}

/** Resident GPU bytes the discs may hold: six 2048-wide levels with mipmaps are about 67 MiB, a 2048-wide water mask 2.7 MiB. */
export const DISC_IMAGE_BYTES = 128 * 1024 * 1024

/**
 * A copy of a decoded level for drawing: the source's pixels over a flat neutral base, so that pixels the source left
 * transparent show as plain "no data" grey (the renderer would otherwise fill them with its own procedural ground) and
 * every pixel is opaque. The source (the shared reader's cached level) is only read.
 */
export function composeOpaque(source: SurfaceImageSource, into?: HTMLCanvasElement): HTMLCanvasElement {
  const width = 'naturalWidth' in source ? source.naturalWidth : source.width
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height
  const canvas = into ?? document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('A 2D canvas is not available')
  context.fillStyle = NO_DATA_COLOUR
  context.fillRect(0, 0, width, height)
  context.drawImage(source, 0, 0)
  return canvas
}
/**
 * The alpha of a decoded level, for gating its water mask (`gateWaterByAlpha`): RGBA bytes at the level's own size,
 * or null where it cannot be read (no 2D canvas, a tainted image, or wider than `maxWidth`). The source is only read.
 */
export function readImageRgba(source: SurfaceImageSource, maxWidth = 4096): Uint8ClampedArray | null {
  const width = 'naturalWidth' in source ? source.naturalWidth : source.width
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height
  if (!(width > 0 && height > 0 && width <= maxWidth)) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(source, 0, 0)
    const { data } = context.getImageData(0, 0, width, height)
    canvas.width = 0
    canvas.height = 0
    return data
  } catch {
    return null
  }
}
/** Frees a composed canvas's pixels. */
export function releaseComposed(canvas: HTMLCanvasElement) { canvas.width = 0; canvas.height = 0 }

function discOf(spec: SphereSpec, ratio: number): PlanetDisc {
  return {
    x: spec.cx * ratio, y: spec.cy * ratio, radius: spec.radius * ratio,
    seed: sphereSeed(spec.id), angle: spec.angle, pitch: spec.pitch,
    surfaceImage: spec.image, opaqueSurface: true, requireSurfaceImage: true, natural: true,
    ...(spec.water ? { surfaceWater: spec.water } : {}),
    biome: 'metal', color: NO_DATA_COLOUR, accent: NO_DATA_COLOUR, shadow: '#101214',
    // No limb haze, no generated rings, clouds, relief or strokes: only the measured image, lit.
    atmosphere: 0, textureScale: 0.1,
    light: [...UNIFORM_LIGHT],
  }
}

type Failure = (reason: string) => void
/** What the figure currently shows: the GPU discs, or the temporary software layer (with why). */
export type Drawn = { by: 'gpu' | 'software'; reason: string }
export type Recovery = {
  /** A transparent canvas over the GPU one, for the temporary software discs. Without it the painter keeps its old
   * behaviour: a failure or a long wait reports `onUnavailable` and the host switches to Canvas2D. */
  layer?: HTMLCanvasElement | null
  /** Called when the figure changes between GPU and software drawing. */
  onDrawn?: (drawn: Drawn) => void
  /** Software samples per body. */
  samples?: number
}
type DiscsOptions = NonNullable<Parameters<DiscsApi['createPlanetDiscs']>[1]>

/** The software discs on `layer`, drawn only when asked (a changed request), cleared when the GPU takes over. */
function softwareLayer(api: DiscsApi, layer: HTMLCanvasElement, samples: number) {
  const context = layer.getContext('2d')
  if (!context) return null
  let drawn: unknown = null
  let frames = 0
  return {
    get frames() { return frames },
    show(request: { specs: readonly SphereSpec[]; frame: Frame }) {
      layer.style.visibility = ''
      if (drawn === request) return
      drawn = request
      const { specs, frame } = request
      const width = Math.max(1, Math.round(frame.width * frame.ratio)), height = Math.max(1, Math.round(frame.height * frame.ratio))
      if (layer.width !== width) layer.width = width
      if (layer.height !== height) layer.height = height
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, width, height)
      context.setTransform(frame.ratio, 0, 0, frame.ratio, 0, 0)
      for (const spec of specs) {
        if (spec.image.width <= 0) continue
        try { api.drawPlanetCanvas(context, discOf(spec, 1), { time: 0, samples }) } catch (error) { layer.dataset.error = error instanceof Error ? error.message : String(error) }
      }
      frames++
      layer.dataset.frames = String(frames)
    },
    hide() {
      if (drawn === null) return
      drawn = null
      layer.style.visibility = 'hidden'
      // Give the pixels back; the next `show` sizes it again.
      layer.width = 1
      layer.height = 1
    },
    dispose() { this.hide(); api.clearPlanetCanvasCaches() },
  }
}

/**
 * A WebGL2 painter on `canvas`, or null where the context cannot be made (the caller then uses a fresh canvas for Canvas2D).
 *
 * With a `recovery.layer`, every request is visible at once: until the GPU draws all of it (compiling, lost, failed, an
 * image that could not be bound) the software discs are shown on the layer, and the GPU takes over again on its own as
 * soon as a poll or a context restore lets it draw the whole scene. Polls keep going, slowly, while a program compiles.
 */
export function createWebglPainter(api: DiscsApi, canvas: HTMLCanvasElement, onUnavailable: Failure, recovery: Recovery = {}): Painter | null {
  // All measured images are composed onto opaque grey, so the measured-image shaders suffice.
  const options: DiscsOptions = { deferCompile: true, mappedOnly: true, imageCacheBytes: DISC_IMAGE_BYTES }
  const discs: ReturnType<DiscsApi['createPlanetDiscs']> = api.createPlanetDiscs(canvas, options)
  if (!discs) return null
  const soft = recovery.layer ? softwareLayer(api, recovery.layer, recovery.samples ?? 32_000) : null
  let request: { specs: readonly SphereSpec[]; frame: Frame } | null = null
  const poll = new PollHandle()
  let frames = 0
  /** Wall-clock start of the current wait for a complete GPU frame, or null when the GPU frame is current. */
  let since: number | null = null
  let dirty = false
  let disposed = false
  let shown: Drawn = { by: 'gpu', reason: 'starting' }
  const now = () => (typeof performance === 'object' ? performance.now() : Date.now())

  const report = (by: Drawn['by'], reason: string) => {
    canvas.dataset.drawn = by
    canvas.dataset.gpu = reason
    if (shown.by === by && shown.reason === reason) return
    shown = { by, reason }
    recovery.onDrawn?.(shown)
  }
  const resize = (frame: Frame) => {
    const width = Math.max(1, Math.round(frame.width * frame.ratio)), height = Math.max(1, Math.round(frame.height * frame.ratio))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
  }
  /** Shows the software discs for the current request; false where there is no layer. */
  const fallback = (reason: string) => {
    if (!soft || !request) return false
    soft.show(request)
    canvas.style.visibility = 'hidden'
    report('software', reason)
    return true
  }
  const waitMore = () => {
    if (since === null) since = now()
    const waited = now() - since
    if (!soft && waited > NO_LAYER_TIMEOUT_MS) { onUnavailable('WebGL2 discs did not become ready'); return }
    poll.request(draw, pollDelay(waited))
  }
  const draw = () => {
    if (disposed || !request) return
    // Keep the last complete frame (or the software one) while a program is in flight. A new image or camera request
    // takes precedence even when a poll is already queued.
    if (!dirty && discs.needsRedraw?.() === false) {
      // Without a software layer an unfinished wait keeps its old deadline even when nothing is compiling (lost).
      if (discs.pending() || (!soft && since !== null)) waitMore()
      return
    }
    dirty = false
    resize(request.frame)
    let ok = false
    let status = discs.status()
    if (status !== 'lost' && status !== 'failed' && status !== 'disposed') {
      try {
        // An image whose owner has just retired it (width 0) is skipped; the next request replaces it.
        ok = discs.render(request.specs.filter(spec => spec.image.width > 0).map(spec => discOf(spec, request!.frame.ratio)), 0)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!fallback(`error: ${message}`)) onUnavailable(message)
        return
      }
      status = discs.status()
    }
    // status() can finish the last link just after render() drew the older material.
    // Its redraw notification remains set until the next render, even with an empty queue.
    const unmasked = discs.waterMaskFallbacks > 0
    const pending = discs.pending() || Boolean((unmasked || !ok || discs.skippedSurfaces) && discs.needsRedraw?.())
    const outcome = gpuOutcome({ status, ok, skipped: discs.skippedSurfaces, pending })
    canvas.dataset.uploads = String(discs.imageUploads)
    canvas.dataset.waterFallbacks = String(discs.waterMaskFallbacks)
    canvas.dataset.skipped = String(discs.skippedSurfaces)
    switch (outcome) {
      case 'complete': {
        frames++
        canvas.dataset.frames = String(frames)
        if (soft) { canvas.style.visibility = ''; soft.hide() }
        report('gpu', unmasked ? (pending ? 'water-pending' : 'water-unavailable') : 'ready')
        if (unmasked && pending) { if (since === null) since = now(); poll.request(draw, pollDelay(now() - since)) }
        else since = null
        return
      }
      case 'lost':
        // `webglcontextrestored` schedules the next attempt; nothing to poll meanwhile.
        if (!fallback('lost')) waitMore()
        return
      case 'failed':
        if (!fallback(`failed: ${status}`)) onUnavailable(`WebGL2 discs ${status}`)
        return
      case 'upload':
        // Retried with the next request (a new image or view); a restore also retries.
        if (!fallback('upload')) onUnavailable('Required surface image unavailable on GPU')
        return
      case 'compiling':
        fallback('compiling')
        waitMore()
        return
    }
  }
  const schedule = () => {
    dirty = true
    if (!disposed) poll.hurry(draw)
  }
  const lost = () => { if (!disposed) schedule() }
  const restored = () => { if (!disposed) { since = null; schedule() } }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)

  return {
    backend: 'webgl',
    paint(specs, frame) { request = { specs, frame }; schedule() },
    release(image) { discs.releaseImage(image) },
    stats: () => ({ frames, uploads: discs.imageUploads, status: discs.status(), backend: 'webgl', waterFallbacks: discs.waterMaskFallbacks }),
    dispose() {
      if (disposed) return
      disposed = true
      poll.cancel()
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      soft?.dispose()
      discs.dispose()
      // Give the context back at once instead of waiting for collection.
      try { (canvas.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* Already gone. */ }
      if (soft) canvas.style.visibility = ''
      canvas.width = 1
      canvas.height = 1
    },
  }
}

/** The Canvas2D rasteriser painter: the same discs, shaded on the CPU, at most `samples` samples per body. */
export function createCanvasPainter(api: DiscsApi, canvas: HTMLCanvasElement, samples = 32_000): Painter | null {
  const context = canvas.getContext('2d')
  if (!context) return null
  let frames = 0
  let timer = 0
  let disposed = false
  let request: { specs: readonly SphereSpec[]; frame: Frame } | null = null
  const draw = () => {
    timer = 0
    if (disposed || !request) return
    const { specs, frame } = request
    const width = Math.max(1, Math.round(frame.width * frame.ratio)), height = Math.max(1, Math.round(frame.height * frame.ratio))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, width, height)
    context.setTransform(frame.ratio, 0, 0, frame.ratio, 0, 0)
    // The disc's coordinates are CSS pixels here: the context is scaled to the device.
    for (const spec of specs) {
      if (spec.image.width <= 0) continue
      try { api.drawPlanetCanvas(context, discOf(spec, 1), { time: 0, samples }) } catch (error) { canvas.dataset.error = error instanceof Error ? error.message : String(error) }
    }
    frames++
    canvas.dataset.frames = String(frames)
  }
  return {
    backend: 'canvas',
    paint(specs, frame) { request = { specs, frame }; if (!timer && !disposed) timer = requestAnimationFrame(draw) },
    release() { /* The rasteriser caches by image identity in weak maps. */ },
    stats: () => ({ frames, uploads: 0, status: 'ready', backend: 'canvas', waterFallbacks: 0 }),
    dispose() {
      disposed = true
      if (timer) cancelAnimationFrame(timer)
      api.clearPlanetCanvasCaches()
      canvas.width = 1
      canvas.height = 1
    },
  }
}

/** Loads Orbcraft's disc module (first use only). */
export const loadDiscs = (): Promise<DiscsApi> => import('@dajiaohuang/orbcraft/gpu/planet-discs')
