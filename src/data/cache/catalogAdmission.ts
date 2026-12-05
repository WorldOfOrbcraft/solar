import { Admission } from '@dajiaohuang/orbcraft/data/concurrency'

export const MAX_QUEUED_CATALOG_ACQUISITIONS = 32
export const CATALOG_ACQUISITION_WAIT_MS = 15_000

const timeout = () => new DOMException('Catalog acquisition queue wait exceeded its deadline', 'TimeoutError')

/** Per-realm FIFO admission. Queued requests retain no acquired artifact bytes.
 * A lease covers source loading and all consumers' active format validation. */
export class CatalogAdmission {
  private readonly slots: Admission
  private readonly maximumQueued: number
  private readonly waitMs: number

  constructor(maximum: number, maximumQueued = MAX_QUEUED_CATALOG_ACQUISITIONS, waitMs = CATALOG_ACQUISITION_WAIT_MS) {
    if (!Number.isSafeInteger(maximum) || maximum < 1 || !Number.isSafeInteger(maximumQueued) || maximumQueued < 0 || maximumQueued > 4096 ||
        !Number.isSafeInteger(waitMs) || waitMs < 1 || waitMs > 60_000) throw new RangeError('Invalid catalog acquisition limits')
    this.slots = new Admission(maximum)
    this.maximumQueued = maximumQueued
    this.waitMs = waitMs
  }

  async acquire(signal?: AbortSignal): Promise<() => void> {
    signal?.throwIfAborted()
    const { active, waiting } = this.slots.diagnostics
    if (active >= this.slots.limit && waiting >= this.maximumQueued) {
      throw new Error('Catalog acquisition queue is full; reduce concurrent loads')
    }
    const deadline = performance.now() + this.waitMs
    let release: () => void
    try {
      release = await this.slots.acquire(signal, this.waitMs)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError' && error !== signal?.reason) throw timeout()
      throw error
    }
    // A delayed timer must not grant an expired waiter when a lease is
    // released before its timeout callback gets an event-loop turn.
    if (performance.now() >= deadline) { release(); throw timeout() }
    return release
  }
}

// Four independent artifacts allow paired metadata/binary hydration to overlap.
// Main thread and each worker have separate budgets; this is not a process-wide
// memory bound or a substitute for streaming compute/GPU budgets.
export const MAX_ACTIVE_CATALOG_ACQUISITIONS = 4
export const catalogAdmission = new CatalogAdmission(MAX_ACTIVE_CATALOG_ACQUISITIONS)
