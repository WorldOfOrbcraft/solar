// Static water coverage for the compared spheres (docs/observed-comparison.md, "Water"). The discs here use one neutral
// material (`biome: 'metal'`), so Orbcraft's colour rule for open water never fires and every sea is shaded as dry
// ground. Where the pack publishes a water layer for the exact width of the colour level on the sphere (Earth: NASA's
// Blue Marble land/water mask), this pairs it with that level as the disc's `surfaceWater`; nothing else changes.
//
// Pure (no DOM, no network, no GPU): the component hands in composed images and a reader bound to one body and width.
// Pairing is exact: a mask is attached only to the image whose width and height it has, so a level change never shows
// a neighbouring level's coast. While the next level's mask is read, the pair already on screen stays (up to
// `settleMs`), so the water does not blink off and on at each level step; a first image is shown at once.
// A failure, a missing layer or a mismatch leaves the image as it was without the mask. The pack's mask is shared cache
// data and is never written; where the image has missing pixels, a gated copy is drawn instead (`gateWaterByAlpha`).
import type { DiscWaterMask } from '@dajiaohuang/orbcraft/gpu/planet-discs'

/**
 * - `none`: the pack has no water layer at this width (every body but Earth): the disc is as before.
 * - `loading`: the image is shown, its mask is being read.
 * - `on`: the image is drawn with the mask of exactly its size.
 * - `failed`: the mask could not be read, did not verify, or does not fit the image: the image is drawn without it.
 * - `unavailable`: the pack lists a layer but this reader has no water API: the image is drawn without it.
 */
export type WaterStatus = 'none' | 'loading' | 'on' | 'failed' | 'unavailable'

type Sized = { readonly width: number; readonly height: number }

export type WaterPair<I extends Sized> = {
  readonly image: I
  readonly water?: DiscWaterMask
  readonly status: WaterStatus
  /** Why the mask is not on, for checks and the label. */
  readonly reason?: string
}

export interface WaterOffer<I extends Sized> {
  /** The composed level for the sphere. */
  readonly image: I
  /** Widths of the body's water layer in the pack (empty when it has none). */
  readonly waterWidths: readonly number[]
  /** Reads the mask of exactly this image's width; undefined when the reader has none. */
  read(signal: AbortSignal): Promise<DiscWaterMask | undefined>
  /** The mask to draw for this image: the pack's own, a gated copy, or null when it cannot be paired. Must not write `mask`. */
  prepare(mask: DiscWaterMask): DiscWaterMask | null
}

export type WaterOptions<I extends Sized> = {
  /** A pair left the screen (replaced or dropped): release its image and mask. Called once per pair. */
  retire(pair: WaterPair<I>): void
  /** An image offered but never shown (superseded while waiting): release it now. */
  discard(image: I): void
  /** The pairs on screen changed. */
  onChange(): void
  /** How long a new level waits for its mask while the previous pair stays on screen. */
  settleMs?: number
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
}

type Read<I extends Sized> = { image: I; width: number; controller: AbortController }
type Entry<I extends Sized> = {
  shown?: WaterPair<I>
  /** The next level, waiting for its mask while `shown` stays. */
  staged?: { image: I; timer: unknown }
  read?: Read<I>
  /** Widths whose mask failed for this body, not asked for again while this view lives. */
  failed: Map<number, string>
}

const describe = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Whether `mask` has exactly `image`'s pixel size (the library's own pairing test, without a decoded image). */
export function waterFits(mask: Sized, image: Sized) {
  return mask.width === image.width && mask.height === image.height && mask.width === 2 * mask.height
}

/**
 * The mask as drawn over an image with missing pixels: open water times the image's alpha, so a pixel the source left
 * without data is never water (the image is composed onto an opaque no-data grey before drawing, which would otherwise
 * hide its alpha from the renderer). Returns `mask` itself when every pixel is opaque; otherwise a new mask. Neither
 * input is written. Null when the sizes disagree.
 */
export function gateWaterByAlpha(mask: DiscWaterMask, rgba: ArrayLike<number>): DiscWaterMask | null {
  const count = mask.width * mask.height
  if (mask.data.length !== count || rgba.length !== count * 4) return null
  let index = 0
  while (index < count && rgba[index * 4 + 3] === 255) index++
  if (index === count) return mask
  const data = new Uint8Array(count)
  data.set(mask.data.subarray(0, index))
  for (; index < count; index++) {
    const alpha = rgba[index * 4 + 3]
    data[index] = alpha === 255 ? mask.data[index] : Math.round(mask.data[index] * alpha / 255)
  }
  return { width: mask.width, height: mask.height, data }
}

export class ComparisonWater<I extends Sized> {
  private readonly entries = new Map<string, Entry<I>>()
  private disposed = false
  private readonly options: WaterOptions<I>

  constructor(options: WaterOptions<I>) { this.options = options }

  /** What the sphere of `id` draws now: an image and, when paired, its mask. */
  pair(id: string): WaterPair<I> | undefined { return this.entries.get(id)?.shown }

  /** Every body with something on screen. */
  ids() { return [...this.entries.keys()].filter(id => this.entries.get(id)!.shown) }

  /** A read in flight, for checks. */
  reading(id: string) { const read = this.entries.get(id)?.read; return read ? read.width : 0 }

  /** A new composed level for the sphere of `id`. */
  offer(id: string, offer: WaterOffer<I>) {
    if (this.disposed) { this.options.discard(offer.image); return }
    const entry: Entry<I> = this.entries.get(id) ?? { failed: new Map() }
    this.entries.set(id, entry)
    const { image } = offer
    if (entry.staged?.image === image || (entry.shown?.image === image && !entry.staged)) return
    this.unstage(entry)
    const width = image.width
    if (entry.read && (entry.read.width !== width || entry.read.image !== image)) this.stopRead(entry)
    if (!offer.waterWidths.includes(width)) { this.show(entry, { image, status: 'none' }); return }
    const failed = entry.failed.get(width)
    if (failed !== undefined) { this.show(entry, { image, status: 'failed', reason: failed }); return }
    // The pair on screen has water: keep it until this level's mask is in (or `settleMs` passes).
    if (entry.shown?.status === 'on') {
      const timer = (this.options.setTimer ?? setTimeout)(() => {
        if (entry.staged?.image !== image) return
        entry.staged = undefined
        this.show(entry, { image, status: 'loading' })
      }, this.options.settleMs ?? 2500)
      entry.staged = { image, timer }
    } else this.show(entry, { image, status: 'loading' })
    this.startRead(id, entry, offer)
  }

  /** The body left the figure, or its level was taken away: release everything it holds. */
  drop(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.delete(id)
    this.stopRead(entry)
    this.unstage(entry)
    if (entry.shown) this.options.retire(entry.shown)
    this.options.onChange()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const entry of this.entries.values()) {
      this.stopRead(entry)
      this.unstage(entry)
      if (entry.shown) this.options.retire(entry.shown)
    }
    this.entries.clear()
  }

  private unstage(entry: Entry<I>) {
    if (!entry.staged) return
    ;(this.options.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>)))(entry.staged.timer)
    this.options.discard(entry.staged.image)
    entry.staged = undefined
  }

  private stopRead(entry: Entry<I>) {
    entry.read?.controller.abort()
    entry.read = undefined
  }

  private show(entry: Entry<I>, pair: WaterPair<I>) {
    const previous = entry.shown
    entry.shown = pair
    if (previous && previous.image !== pair.image) this.options.retire(previous)
    this.options.onChange()
  }

  private startRead(id: string, entry: Entry<I>, offer: WaterOffer<I>) {
    const { image } = offer
    if (entry.read?.image === image) return
    const read: Read<I> = { image, width: image.width, controller: new AbortController() }
    entry.read = read
    const settle = (water: DiscWaterMask | undefined, status: WaterStatus, reason?: string) => {
      if (this.disposed || read.controller.signal.aborted || this.entries.get(id) !== entry || entry.read !== read) return
      entry.read = undefined
      if (status === 'failed' && reason !== undefined) entry.failed.set(read.width, reason)
      const pair: WaterPair<I> = { image, status, ...(water ? { water } : {}), ...(reason ? { reason } : {}) }
      if (entry.staged?.image === image) {
        ;(this.options.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>)))(entry.staged.timer)
        entry.staged = undefined
        this.show(entry, pair)
      } else if (entry.shown?.image === image) {
        entry.shown = pair
        this.options.onChange()
      }
    }
    let pending: Promise<DiscWaterMask | undefined>
    try { pending = offer.read(read.controller.signal) } catch (error) { pending = Promise.reject(error) }
    pending.then(mask => {
      if (!mask) { settle(undefined, 'unavailable', 'This reader has no water layer'); return }
      if (!waterFits(mask, image)) { settle(undefined, 'failed', `Water mask ${mask.width} × ${mask.height} does not fit the ${image.width} × ${image.height} image`); return }
      let drawn: DiscWaterMask | null
      try { drawn = offer.prepare(mask) } catch (error) { settle(undefined, 'failed', describe(error)); return }
      if (!drawn || !waterFits(drawn, image)) settle(undefined, 'failed', 'Water mask could not be paired with the image')
      else settle(drawn, 'on')
    }, error => settle(undefined, 'failed', describe(error)))
  }
}
