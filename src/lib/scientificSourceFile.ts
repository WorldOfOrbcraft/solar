import { deadlineSignal } from '@dajiaohuang/orbcraft/data/concurrency'

/** Bounded browser source read. Cancellation stops FileReader itself, while
 * callers still guard subsequent digest/parse work against stale generations. */
export function readScientificSourceFile(file: File, signal: AbortSignal, limit = 2 * 1024 * 1024): Promise<ArrayBuffer> {
  signal.throwIfAborted()
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 8 * 1024 * 1024) return Promise.reject(new RangeError('Invalid scientific source byte budget'))
  if (file.size < 1 || file.size > limit) return Promise.reject(new RangeError(`Scientific source must contain 1 to ${limit} bytes`))
  const deadline = deadlineSignal(25_000, { signal, reason: () => new Error('Scientific source read exceeded 25 seconds') })
  return new Promise((resolve,reject) => {
    const reader = new FileReader()
    let settled = false

    const finish = (error?: unknown, bytes?: ArrayBuffer) => {
      if (settled) return
      settled = true
      deadline.clear()
      deadline.signal.removeEventListener('abort',cancel)
      reader.onload = null; reader.onerror = null; reader.onabort = null
      if (reader.readyState === FileReader.LOADING) reader.abort()
      if (bytes) resolve(bytes)
      else reject(error ?? new Error('Scientific source read failed'))
    }
    // The caller's reason, or the deadline's.
    const cancel = () => finish(deadline.signal.reason)
    // FileReader and timer callbacks may both be queued after a busy task.
    // A late load event must not clear the deadline and publish stale bytes.
    const expired = () => { try { deadline.check(); return false } catch (error) { finish(error); return true } }
    deadline.signal.addEventListener('abort',cancel,{ once: true })
    reader.onload = () => {
      const bytes = reader.result
      if (expired()) return
      if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== file.size || bytes.byteLength > limit) {
        finish(new Error('Scientific source size changed or exceeds its budget')); return
      }
      finish(undefined,bytes)
    }
    reader.onerror = () => finish(reader.error ?? new Error('Scientific source could not be read'))
    reader.onabort = () => finish(new DOMException('Source read cancelled','AbortError'))
    if (expired()) return
    try { reader.readAsArrayBuffer(file) } catch (error) { finish(error) }
  })
}
