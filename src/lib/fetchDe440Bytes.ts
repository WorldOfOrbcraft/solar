import { deadlineSignal } from '@dajiaohuang/orbcraft/data/concurrency'
import { ByteLimitError, readBoundedStream } from '@dajiaohuang/orbcraft/data/stream'
import { DE440_DYNAMICS_SOURCE } from '../engine/dynamics/de440Source'

const deadlineMessage = 'DE440 source download was cancelled or exceeded its 30-second deadline'

/** Bounded transport only. Scientific consumers still verify the pinned hash. */
export async function fetchDe440Bytes(signal?: AbortSignal): Promise<ArrayBuffer> {
  const deadline = deadlineSignal(30_000, { signal })
  const check = () => {
    try { deadline.check() } catch { throw new Error(deadlineMessage) }
  }
  // A cancelled or expired transfer reports the deadline message, an oversized one its own.
  const transfer = async <T>(work: Promise<T>) => {
    try { return await work } catch (error) {
      if (error instanceof ByteLimitError) throw new Error('Oversized DE440 source', { cause: error })
      if (deadline.signal.aborted) throw new Error(deadlineMessage, { cause: error })
      throw error
    }
  }
  try {
    check()
    const response = await transfer(fetch(`${import.meta.env.BASE_URL}data/ephemerides/${DE440_DYNAMICS_SOURCE.path}`, { signal: deadline.signal }))
    try {
      check()
      if (!response.ok) throw new Error(`DE440 source unavailable: HTTP ${response.status}`)
    } catch (error) {
      // Preserve the original transport failure.
      await response.body?.cancel().catch(() => undefined)
      throw error
    }
    if (!response.body) throw new Error('DE440 response body unavailable')
    const bytes = await transfer(readBoundedStream(response.body, DE440_DYNAMICS_SOURCE.bytes, deadline.signal, { expectedBytes: DE440_DYNAMICS_SOURCE.bytes }))
    check()
    if (bytes.byteLength !== DE440_DYNAMICS_SOURCE.bytes) throw new Error('Truncated DE440 source')
    return bytes
  } finally {
    deadline.clear()
  }
}
