import { Admission } from '@dajiaohuang/orbcraft/data/concurrency'

export const MAX_QUEUED_CATALOG_ACQUISITIONS = 32
export const CATALOG_ACQUISITION_WAIT_MS = 15_000

/** Per-realm FIFO admission. Queued requests retain no acquired artifact bytes.
 * A lease covers source loading and all consumers' active format validation. */
export function catalogAdmissionSlots(maximum: number) {
  return new Admission(maximum, { maxWaiting: MAX_QUEUED_CATALOG_ACQUISITIONS })
}

/** Acquire within the catalog queue deadline, keeping Solar's error wording. */
export async function acquireCatalogSlot(slots: Admission, signal?: AbortSignal): Promise<() => void> {
  signal?.throwIfAborted()
  if (slots.diagnostics.active >= slots.limit && slots.diagnostics.waiting >= slots.maxWaiting) {
    throw new Error('Catalog acquisition queue is full; reduce concurrent loads')
  }
  try {
    return await slots.acquire(signal, CATALOG_ACQUISITION_WAIT_MS)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError' && error !== signal?.reason) {
      throw new DOMException('Catalog acquisition queue wait exceeded its deadline', 'TimeoutError')
    }
    throw error
  }
}

// Four independent artifacts allow paired metadata/binary hydration to overlap.
// Main thread and each worker have separate budgets; this is not a process-wide
// memory bound or a substitute for streaming compute/GPU budgets.
export const MAX_ACTIVE_CATALOG_ACQUISITIONS = 4
export const catalogAdmission = catalogAdmissionSlots(MAX_ACTIVE_CATALOG_ACQUISITIONS)
