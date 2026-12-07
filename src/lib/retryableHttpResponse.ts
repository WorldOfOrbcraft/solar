import { retryAfterMs, type FetchRetryOptions } from '@dajiaohuang/orbcraft/data/verified'

const MAX_RETRY_AFTER_MS = 30_000

/** One replay of a request the backend queue rejected with 429 and an advertised
 * Retry-After (capped at 30 s). Safe for deterministic or read-only requests
 * rejected before work starts; transport failures are not replayed. */
export const ADVERTISED_QUEUE_RETRY: Omit<FetchRetryOptions, 'signal' | 'fetch'> = Object.freeze({
  attempts: 2,
  delayMs: 100,
  maxRetryAfterMs: MAX_RETRY_AFTER_MS,
  retryStatus: (status: number) => status === 429,
  retryNetworkErrors: false,
  requireRetryAfter: true,
})

/** Retry-After as delta seconds or an HTTP date, capped at 30 s; undefined when absent or invalid. */
export function retryAfterDelayMs(response: Response) {
  return retryAfterMs(response, MAX_RETRY_AFTER_MS)
}
