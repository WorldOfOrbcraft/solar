import { abortableDelay } from '@dajiaohuang/orbcraft/data/concurrency'
import { fetchWithRetry, retryAfterMs } from '@dajiaohuang/orbcraft/data/verified'

const MAX_RETRY_AFTER_MS = 30_000
const DEFAULT_RETRY_DELAY_MS = 100

function defaultRetryableStatus(status: number) { return status === 408 || status === 429 || status >= 500 }

export type RetryableHttpPolicy = {
  /** Override status handling for callers that retry only explicit queue rejection. */
  retryableStatuses?: readonly number[]
  /** Replaying a request after a transport failure may repeat expensive server work. */
  retryNetworkErrors?: boolean
  /** Require an advertised Retry-After value instead of using the short fallback. */
  requireRetryAfter?: boolean
}

/** Safe for deterministic or read-only requests rejected before work starts. */
export const ADVERTISED_QUEUE_RETRY: RetryableHttpPolicy = Object.freeze({
  retryableStatuses: Object.freeze([429]),
  retryNetworkErrors: false,
  requireRetryAfter: true,
})

/** Retry-After as delta seconds or an HTTP date, capped at 30 s; undefined when absent or invalid. */
export function retryAfterDelayMs(response: Response) {
  return retryAfterMs(response, MAX_RETRY_AFTER_MS)
}

export async function waitForRetry(milliseconds: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (milliseconds <= 0) return
  await abortableDelay(milliseconds, signal)
  signal.throwIfAborted()
}

/** Retry a transient response once. The failed response is cancelled before
 * waiting; successful bodies remain owned by the caller for validation. */
export async function fetchRetryableResponse(
  fetcher: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit,
  signal: AbortSignal,
  policy: RetryableHttpPolicy = {},
) {
  const statuses = policy.retryableStatuses
  return fetchWithRetry(input, init, {
    signal, fetch: fetcher, attempts: 2, delayMs: DEFAULT_RETRY_DELAY_MS, maxRetryAfterMs: MAX_RETRY_AFTER_MS,
    retryStatus: statuses ? status => statuses.includes(status) : defaultRetryableStatus,
    retryNetworkErrors: policy.retryNetworkErrors !== false, requireRetryAfter: policy.requireRetryAfter,
  })
}
