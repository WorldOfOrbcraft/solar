import { MAX_CATALOG_ARTIFACT_BYTES, readBoundedStream } from './boundedStream'
import { decodeGzipBytes } from '@dajiaohuang/orbcraft/data/stream'
import { deadlineSignal, raceAbort, SharedFlights } from '@dajiaohuang/orbcraft/data/concurrency'
import { assertSha256, isGzip, isSha256Hex, parseVerifiedJson } from '@dajiaohuang/orbcraft/data/verified'
import { PersistentByteStore } from '@dajiaohuang/orbcraft/data/persistent'
import { acquireCatalogSlot, catalogAdmission, catalogAdmissionSlots } from './catalogAdmission'
import { CatalogHttpError } from './catalogHttpError'

const CATALOG_ACQUISITION_MS = 60_000
const CATALOG_VALIDATION_MS = 30_000
// Shared downloads do not bound copies: every consumer owns its validator input.
// Two admitted copies of at most 64 MiB each; parsed objects, decompression,
// retained caller results and other realms have separate lifetime/budget scopes.
const validationAdmission = catalogAdmissionSlots(2)

type Payload = { buffer: ArrayBuffer; cached: boolean }
// One acquisition per URL. Its catalog slot is released only after the transfer
// settled and every consumer finished validating its own copy of the bytes.
const inFlight = new SharedFlights<string, Payload>()

function acquireRequest(url: string, signal?: AbortSignal) {
  return inFlight.join(url, async (shared, onDone) => {
    onDone(await acquireCatalogSlot(catalogAdmission, shared))
    shared.throwIfAborted()
    const controller = new AbortController()
    const abort = () => controller.abort(shared.reason)
    shared.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(() => controller.abort(new DOMException('Catalog acquisition exceeded 60 seconds', 'TimeoutError')), CATALOG_ACQUISITION_MS)
    try { return await loadImmutableArrayBuffer(url, controller.signal) }
    finally { clearTimeout(timeout); shared.removeEventListener('abort', abort) }
  }, signal)
}

export function datasetVersionFromUrl(url: string) {
  try {
    const pathname = new URL(url, globalThis.location?.href ?? 'https://solar-atlas.invalid/').pathname
    if (/\/data\/approximation\/(?:chunks|manifests|indices)\//.test(pathname)) return 'approximation'
    const preview = pathname.match(/\/data\/asteroids\/preview\/([a-f0-9]{64})\/releases\/([^/]+)\//)
    if (preview) return `preview:${preview[1]}:${decodeURIComponent(preview[2])}`
    const match = pathname.match(/\/data\/asteroids\/releases\/([^/]+)\//)
    return match ? decodeURIComponent(match[1]) : 'legacy'
  } catch {
    return 'legacy'
  }
}

export function isObsoleteDatasetVersion(storedVersion: string, activeVersion: string) {
  if (storedVersion === activeVersion) return false
  // Content-addressed approximation chunks coexist with catalog releases.
  // A catalog upgrade must not discard still reusable scientific coefficients.
  if (storedVersion !== 'legacy' && (storedVersion === 'approximation' || activeVersion === 'approximation')) return false
  // Pre-profile records have no trustworthy release identity. Other products
  // coexist in this database and share its global LRU byte budget.
  if (storedVersion === 'legacy') return true
  if (activeVersion === 'legacy') return false
  return storedVersion.startsWith('preview:') === activeVersion.startsWith('preview:')
}

// Records keep the database, store and receipt layout written by earlier Solar
// releases, so existing users' cached artifacts stay readable. Every phase
// times out and fails open; persistence never blocks or fails network delivery.
// The write-behind queue holds at most 4 entries / 64 MiB per realm, so
// completed network buffers are not retained after their acquisition lease.
const persistentStore = new PersistentByteStore({
  database: 'solar-atlas-data-v1',
  version: 3,
  payloadStore: 'immutable-responses',
  accessStore: 'immutable-access',
  totalKey: '__solar_cache_total_v1__',
  maxBytes: 256 * 1024 * 1024,
  minFreeBytes: 16 * 1024 * 1024,
  timeoutMs: 1500,
  // Unversioned legacy buffers cannot establish the identity of a release URL:
  // a record is only returned under the namespace its URL names.
  maxEntryBytes: MAX_CATALOG_ARTIFACT_BYTES,
  namespaceOf: datasetVersionFromUrl,
  isObsolete: isObsoleteDatasetVersion,
  maxPendingWrites: 4,
  maxPendingBytes: 64 * 1024 * 1024,
})

export function fetchImmutableArrayBuffer(url: string, validate?: (buffer: ArrayBuffer) => void | Promise<void>, signal?: AbortSignal) {
  // Keep the public callback single-argument: existing validators may have
  // optional numeric parameters that must never receive an AbortSignal.
  return fetchValidatedArrayBuffer(url, validate ? buffer => validate(buffer) : undefined, signal)
}

async function fetchValidatedArrayBuffer(url: string, validate?: (buffer: ArrayBuffer, signal: AbortSignal) => void | Promise<void>, signal?: AbortSignal) {
  // Callers may transfer or modify their buffer without detaching a sibling
  // consumer's result. Only active requests, not completed data, live here.
  const request = acquireRequest(url, signal)
  let validationWork: Promise<void> | undefined
  let releaseValidation: (() => void) | undefined
  try {
    const { buffer, cached } = await raceAbort(request.promise, signal)
    signal?.throwIfAborted()
    releaseValidation = await acquireCatalogSlot(validationAdmission, signal)
    signal?.throwIfAborted()
    // A callback can write to or transfer its argument. Never expose the
    // shared transport bytes used by siblings and deferred persistence.
    const owned = buffer.slice(0)
    const validation = deadlineSignal(CATALOG_VALIDATION_MS, { signal,
      reason: () => new DOMException('Catalog validation exceeded 30 seconds', 'TimeoutError') })
    try {
      validation.signal.throwIfAborted()
      validationWork = Promise.resolve().then(() => {
        validation.signal.throwIfAborted()
        return validate?.(owned, validation.signal)
      })
      await raceAbort(validationWork, validation.signal)
      validation.check()
      if (owned.byteLength !== buffer.byteLength) throw new Error('Catalog validation detached or resized its source buffer')
    }
    catch (error) {
      // Cancellation says nothing about the validity of a shared artifact.
      if (cached && !validation.signal.aborted) await persistentStore.delete(url)
      throw error
    } finally { validation.clear() }
    signal?.throwIfAborted()
    // Never persist a network payload before its caller's format validation.
    if (!cached) persistentStore.schedule(url, buffer)
    return owned
  } finally {
    // The public promise may reject promptly on abort/timeout while a custom
    // validator still holds its owned buffer. Keep the shared acquisition lease
    // until that work actually settles; observe either outcome without a late
    // result being persisted or published to the cancelled caller.
    const release = () => { releaseValidation?.(); request.release() }
    if (validationWork) void validationWork.then(release, release)
    else release()
  }
}

async function loadImmutableArrayBuffer(url: string, signal: AbortSignal) {
  // Pruning is shared once per active release; a cancelled caller does not wait for it.
  await raceAbort(persistentStore.prepare(datasetVersionFromUrl(url)), signal)
  signal.throwIfAborted()
  const cached = await persistentStore.read(url, signal)
  signal.throwIfAborted()
  if (cached) return { buffer: cached, cached: true }
  const response = await fetch(url, { signal })
  if (signal.aborted) {
    await response.body?.cancel().catch(() => undefined)
    signal.throwIfAborted()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new CatalogHttpError(url, response.status)
  }
  if (Number(response.headers.get('content-length')) > MAX_CATALOG_ARTIFACT_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(`Catalog artifact exceeds ${MAX_CATALOG_ARTIFACT_BYTES} bytes`)
  }
  const buffer = response.body ? await readBoundedStream(response.body, MAX_CATALOG_ARTIFACT_BYTES, signal) : new ArrayBuffer(0)
  return { buffer, cached: false }
}

async function decodeSourceJson<T>(bytes: ArrayBuffer, signal?: AbortSignal, expectedSha256?: string): Promise<T> {
  signal?.throwIfAborted()
  if (bytes.byteLength > MAX_CATALOG_ARTIFACT_BYTES) throw new Error(`Catalog artifact exceeds ${MAX_CATALOG_ARTIFACT_BYTES} bytes`)
  if (expectedSha256 !== undefined) {
    if (!isSha256Hex(expectedSha256)) throw new Error('Invalid expected catalog JSON hash')
    await assertSha256(bytes, expectedSha256, 'catalog JSON', () => new Error('Catalog JSON source SHA-256 mismatch'))
    signal?.throwIfAborted()
  }
  return parseVerifiedJson<T>(bytes)
}

export async function fetchImmutableJson<T>(url: string, signal?: AbortSignal, expectedSha256?: string): Promise<T> {
  let parsed!: T
  await fetchValidatedArrayBuffer(url, async (buffer, validationSignal) => { parsed = await decodeSourceJson<T>(buffer, validationSignal, expectedSha256) }, signal)
  return parsed
}

export async function parseMaybeGzipJson<T>(buffer: ArrayBuffer, maximumBytes = MAX_CATALOG_ARTIFACT_BYTES, signal?: AbortSignal, expectedSha256?: string): Promise<T> {
  signal?.throwIfAborted()
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0 || maximumBytes > MAX_CATALOG_ARTIFACT_BYTES) {
    throw new RangeError(`Catalog JSON byte limit must be an integer between 0 and ${MAX_CATALOG_ARTIFACT_BYTES}`)
  }
  if (expectedSha256 !== undefined && !isSha256Hex(expectedSha256)) throw new Error('Invalid expected catalog JSON hash')
  if (buffer.byteLength > maximumBytes) throw new Error(`Catalog artifact exceeds ${maximumBytes} bytes`)
  if (!isGzip(buffer)) return decodeSourceJson<T>(buffer, signal, expectedSha256)
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support streamed gzip dataset delivery.')
  }
  const decompressed = await decodeGzipBytes(buffer, maximumBytes, signal)
  return decodeSourceJson<T>(decompressed, signal, expectedSha256)
}

export async function fetchImmutableGzipJson<T>(url: string, signal?: AbortSignal, expectedSha256?: string): Promise<T> {
  let parsed!: T
  await fetchValidatedArrayBuffer(url, async (buffer, validationSignal) => { parsed = await parseMaybeGzipJson<T>(buffer, MAX_CATALOG_ARTIFACT_BYTES, validationSignal, expectedSha256) }, signal)
  return parsed
}
