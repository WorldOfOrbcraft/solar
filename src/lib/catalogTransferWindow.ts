import { Admission, deadlineSignal, type Deadline } from '@dajiaohuang/orbcraft/data/concurrency'
import { Generation } from '@dajiaohuang/orbcraft/render/worker'

export const CATALOG_TRANSFER_WINDOW = 4
export const CATALOG_UPLOAD_ACK_TIMEOUT_MS = 30_000

/** Bounds transferred tiles independently of network admission. Acknowledging
 * one tile returns one credit; completion waits for every accepted tile. */
export function createCatalogTransferWindow(signal: AbortSignal, capacity = CATALOG_TRANSFER_WINDOW, timeoutMs = CATALOG_UPLOAD_ACK_TIMEOUT_MS) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error('Invalid catalog transfer window')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) throw new Error('Invalid catalog upload ACK deadline')
  // One slot per unacknowledged tile. The gate aborts every waiter with the
  // terminal reason: cancellation, the first failure or disposal.
  const credits = new Admission(capacity)
  const gate = new AbortController()
  const pending = new Map<number, { release: () => void; deadline: Deadline }>()
  const ids = new Generation()
  let failure: Error | null = null, disposed = false
  const timeoutError = () => new Error(`Catalog upload ACK exceeded ${timeoutMs} ms`)
  const check = () => {
    signal.throwIfAborted()
    expire()
    if (failure) throw failure
    if (disposed) throw new Error('Catalog transfer window is closed')
  }
  const release = (id: number) => {
    const credit = pending.get(id)
    if (!credit) return
    pending.delete(id)
    credit.deadline.clear()
    credit.release()
  }
  const clear = () => { for (const id of [...pending.keys()]) release(id) }
  const stop = (reason: unknown) => { gate.abort(reason); clear() }
  const fail = (error: Error) => {
    if (failure || disposed) return
    failure = error
    stop(error)
  }
  // Timers can run late while the event loop is busy; recheck the clock.
  const expire = () => {
    if (failure || disposed) return
    for (const credit of pending.values()) if (!credit.deadline.remaining()) { fail(timeoutError()); return }
  }
  const cancel = () => stop(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) cancel()
  /** Wait until a credit is free without taking it. */
  const awaitCredit = async () => (await credits.acquire(gate.signal))()
  return {
    async publish(send: (tileId: number) => void) {
      check()
      const releaseCredit = await credits.acquire(gate.signal)
      if (ids.current >= Number.MAX_SAFE_INTEGER) {
        releaseCredit()
        fail(new Error('Catalog transfer identifiers exhausted'))
        throw failure
      }
      const id = ids.bump()
      // Resolve credits rather than rejecting unobserved per-tile promises.
      // Every blocked publish/drain then reports the same terminal failure.
      const deadline = deadlineSignal(timeoutMs, { reason: timeoutError })
      deadline.signal.addEventListener('abort', () => { if (pending.has(id)) fail(deadline.signal.reason) }, { once: true })
      pending.set(id, { release: releaseCredit, deadline })
      try { send(id) }
      catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)))
        throw failure
      }
      // Stop the producer before it computes a fifth tile.
      check()
      if (pending.size >= capacity) await awaitCredit()
      check()
    },
    acknowledge(id: number) {
      // A late ACK must not erase the deadline before its timer gets a turn.
      expire()
      if (!failure && !disposed) release(id)
    },
    async drain() {
      check()
      // Every credit free means every accepted tile was acknowledged.
      const held: Array<() => void> = []
      try { for (let index = 0; index < capacity; index++) held.push(await credits.acquire(gate.signal)) }
      finally { for (const releaseCredit of held) releaseCredit() }
      check()
    },
    dispose() {
      if (disposed) return
      disposed = true
      signal.removeEventListener('abort', cancel)
      stop(new Error('Catalog transfer window is closed'))
    },
  }
}
