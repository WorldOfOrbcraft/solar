import { ByteCache } from '@dajiaohuang/orbcraft/data/cache'
import { mapBounded } from '@dajiaohuang/orbcraft/data/concurrency'

/** Decoded catalog values keyed by a string, retained by entry count and an
 * optional deterministic weight (count-only without a budget). `prepare` (e.g.
 * freezing in place) runs once as the value is admitted, before it is retained;
 * it must return the value it was given, which every caller of the load receives. */
export function sharedCatalogCache<T>(maximumEntries: number, prepare: (value: T) => T = value => value,
  budget?: { maximumWeight: number; weigh: (value: T) => number }) {
  const cache = new ByteCache<T, string>(budget?.maximumWeight ?? Number.POSITIVE_INFINITY, budget?.weigh ?? (() => 0), {
    maxEntries: maximumEntries,
    admit: value => {
      const prepared = prepare(value)
      if (prepared !== value) throw new Error('Catalog cache preparation must not replace the loaded value')
      return prepared
    },
  })
  return {
    get: (key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal) => cache.get(key, load, { signal }),
    // Always abort: a detached load would skip admission and publish an unprepared value.
    clear: (options: { reason?: unknown } = {}) => cache.clear({ abort: true, reason: options.reason }),
    get diagnostics() { return cache.diagnostics },
  }
}

/** Failure or cancellation also releases unfinished sibling reads. */
export async function catalogBatch<T>(signal: AbortSignal | readonly AbortSignal[] | undefined, run: (signal: AbortSignal) => Promise<T>) {
  const signals: readonly AbortSignal[] = signal ? ('aborted' in signal ? [signal] : signal) : []
  for (const source of signals) source.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort(signals.find(source => source.aborted)?.reason)
  for (const source of signals) source.addEventListener('abort', abort, { once: true })
  try {
    const result = await run(controller.signal)
    controller.signal.throwIfAborted()
    return result
  } finally {
    for (const source of signals) source.removeEventListener('abort', abort)
    controller.abort()
  }
}

/** Bound decoded-result lifetimes as well as network admission. Consumers must
 * retain only requested records; returning whole shards defeats this bound.
 * A failed task aborts siblings; all active consumers drain before settling. */
export async function catalogForEachBounded<T>(items: readonly T[], signal: AbortSignal | undefined,
  consume: (item: T, signal: AbortSignal) => Promise<void>) {
  await mapBounded(items, 4, (item, _index, taskSignal) => consume(item, taskSignal), signal, {
    // Cancellation is a request, not proof that acquired resources have
    // finished cleanup. Drain all active consumers before allowing a retry.
    waitForRunning: true,
    // Cache hits may otherwise form an uninterrupted microtask chain,
    // preventing input events (including cancellation) from running.
    between: () => new Promise<void>(resolve => setTimeout(resolve, 0)),
  })
  signal?.throwIfAborted()
}
