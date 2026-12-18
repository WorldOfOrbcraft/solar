// Private helpers for ObservedComparisonPaint: when to look at the GPU again, and a temporary software layer.
//
// The WebGL2 discs compile in the background. Until a frame has drawn every requested sphere, or while the context is
// lost, failed or could not upload an image, the same measured images are shown by Orbcraft's Canvas2D rasteriser on a
// separate canvas above the GPU one, so no sphere ever disappears. The software layer is drawn only when the request
// changes (never as part of a poll) and is cleared, not kept, once the GPU draws the whole scene again.
//
// Polling looks only at the driver's completion flag (`needsRedraw`). It runs every animation frame for a short while,
// then on a slow wall-clock timer for as long as a program is still compiling, so a slow driver or a water program that
// links late is still picked up without any user input. It is never counted in frames.

/** How long to poll every animation frame before slowing down. */
export const FAST_POLL_MS = 2000
/** Then poll this often, and after `SLOW_AFTER_MS` of waiting, every `SLOWEST_POLL_MS`. */
export const SLOW_POLL_MS = 250
export const SLOW_AFTER_MS = 10_000
export const SLOWEST_POLL_MS = 1000
/** Without a software layer the painter gives up on WebGL after this long without a complete frame (old behaviour). */
export const NO_LAYER_TIMEOUT_MS = 10_000

/** The next poll: on the next animation frame, or after this many milliseconds. */
export function pollDelay(waitedMs: number): 'frame' | number {
  if (!(waitedMs >= 0) || waitedMs < FAST_POLL_MS) return 'frame'
  return waitedMs < SLOW_AFTER_MS ? SLOW_POLL_MS : SLOWEST_POLL_MS
}

/** What a GPU frame achieved. */
export type GpuOutcome =
  | 'complete' // every requested sphere drawn
  | 'compiling' // nothing or not every sphere drawn yet, a program is still linking
  | 'upload' // a required image could not be bound and nothing is compiling (retry on the next request)
  | 'lost' | 'failed'

export function gpuOutcome(input: { status: string; ok: boolean; skipped: number; pending: boolean }): GpuOutcome {
  if (input.status === 'lost') return 'lost'
  if (input.status === 'failed' || input.status === 'disposed') return 'failed'
  if (input.ok && input.skipped === 0) return 'complete'
  if (input.skipped > 0 && !input.pending) return 'upload'
  return 'compiling'
}

/** A single pending callback, by animation frame or by timer; scheduling another replaces nothing until it fires or is cancelled. */
export class PollHandle {
  private frame = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  get active() { return this.frame !== 0 || this.timer !== null }
  /** Schedules `run` unless a callback is already pending. */
  request(run: () => void, delay: 'frame' | number) {
    if (this.active) return
    if (delay === 'frame') this.frame = requestAnimationFrame(() => { this.frame = 0; run() })
    else this.timer = setTimeout(() => { this.timer = null; run() }, delay)
  }
  /** Drops a slow timer so that an input can be drawn on the next frame instead. */
  hurry(run: () => void) {
    if (this.timer === null) return this.request(run, 'frame')
    clearTimeout(this.timer)
    this.timer = null
    this.request(run, 'frame')
  }
  cancel() {
    if (this.frame) cancelAnimationFrame(this.frame)
    if (this.timer !== null) clearTimeout(this.timer)
    this.frame = 0
    this.timer = null
  }
}
