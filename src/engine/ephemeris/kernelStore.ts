import { selectedEphemerisManifest as manifestData } from '../../data/selectedEphemerisManifest'
import { bodyNaifId } from '../../data/ephemerisTargets'
import { exactEphemerisFiles, selectEphemerisFiles } from '../../data/ephemerisSelection'
import { SpkKernel } from './spk'
import { createKernelResolver, kernelsCoveringInterval, type LoadedKernel } from './kernelPool'
import { utcJulianDayToEt } from './timeScales'
import type { CelestialBody } from '../../types'
import type { RuntimeKernelFile } from './runtimeManifest'
import { reserveKernelBuffers } from './kernelBufferBudget'
import { SEGMENTED_WEB } from '../../lib/webExecution'
import { Admission, deadlineSignal, mapBounded, raceAbort, SharedFlights } from '@dajiaohuang/orbcraft/data/concurrency'
import { ByteLimitError, readBoundedStream } from '@dajiaohuang/orbcraft/data/stream'
import { assertSha256 } from '@dajiaohuang/orbcraft/data/verified'

export type KernelFile = RuntimeKernelFile & { sourceIdentity?: unknown }
export const EPHEMERIS_MANIFEST = manifestData as { schemaVersion: number; id: string; profile?: string; files: KernelFile[] }
const installed = new Map<string, LoadedKernel>()
// Only successful byte verification may create these receipts. Weak keys do
// not extend a kernel's lifetime, and an identical name cannot borrow a receipt.
const verifiedSources = new WeakMap<SpkKernel, { id: string; sha256: string }>()
export function verifiedKernelSha256(source: Pick<LoadedKernel, 'id' | 'kernel'>): string | null {
  const receipt = verifiedSources.get(source.kernel)
  return receipt?.id === source.id ? receipt.sha256 : null
}
let orderedSnapshot: { ids: readonly string[]; kernels: LoadedKernel[] } | null = null
function orderedInstalled() {
  if (!orderedSnapshot) {
    const ids = EPHEMERIS_MANIFEST.files.filter(file => installed.has(file.id)).map(file => file.id)
    orderedSnapshot = { ids: Object.freeze(ids), kernels: ids.map(id => installed.get(id)!) }
  }
  return orderedSnapshot
}
// The status panel asks for many bodies at the same epoch. Share the immutable
// pool snapshot and center cache rather than rebuilding them for every row.
let currentResolver: { et: number; resolver: ReturnType<typeof createKernelResolver> } | null = null
// One shared load per file; the last caller to leave aborts an unsettled load.
const flights = new SharedFlights<string, void>()
// An abandoned load leaves `flights` at once but may still be unwinding; a
// later load of the same file starts only after it settled.
const runningLoads = new Map<string, Promise<void>>()
const failures = new Map<string, string>()
const failureMessage = () => [...failures.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, message]) => message).join('\n') || null
let loadingCount = 0
const loadSlots = new Admission(4)
function abortReason(signal: AbortSignal) {
  return signal.reason instanceof Error ? signal.reason : new DOMException('Ephemeris loading cancelled', 'AbortError')
}
function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortReason(signal)
}
async function withLoadSlot(load: () => Promise<void>, signal: AbortSignal) {
  throwIfAborted(signal)
  let release: () => void
  try { release = await loadSlots.acquire(signal) }
  catch (error) { throw signal.aborted ? abortReason(signal) : error }
  try { await load() }
  finally { release() }
}
const listeners = new Set<() => void>()
let snapshot = { revision: 0, loading: 0, error: null as string | null }
let pendingPublish: Partial<typeof snapshot> | null = null
let pendingInvalidation = false
let publishTimer: ReturnType<typeof setTimeout> | null = null
const emit = (patch: Partial<typeof snapshot>, invalidates = false) => {
  snapshot = { ...snapshot, ...patch, revision: snapshot.revision + (invalidates ? 1 : 0) }
  listeners.forEach((listener) => listener())
}
const flushPendingPublish = () => {
  if (publishTimer !== null) { clearTimeout(publishTimer); publishTimer = null }
  if (!pendingPublish) return
  const patch = pendingPublish
  pendingPublish = null
  const invalidates = pendingInvalidation
  pendingInvalidation = false
  emit({ ...patch, loading: loadingCount }, invalidates)
}
const publish = (patch: Partial<typeof snapshot> = {}, invalidates = false) => {
  flushPendingPublish()
  emit({ ...patch, loading: patch.loading ?? loadingCount }, invalidates)
}
const publishSoon = (patch: Partial<typeof snapshot> = {}, invalidates = false) => {
  pendingPublish = { ...pendingPublish, ...patch, loading: loadingCount }
  pendingInvalidation ||= invalidates
  if (publishTimer !== null) return
  publishTimer = setTimeout(flushPendingPublish, 100)
}
export const subscribeEphemerides = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const getEphemerisSnapshot = () => snapshot
export const loadedKernelIds = () => [...orderedInstalled().ids]
export const loadedKernels = () => [...orderedInstalled().kernels]
export function kernelsForWindow(startUtcJd: number, endUtcJd: number, ids = loadedKernelIds()) {
  try {
    const wanted = new Set(ids)
    return kernelsCoveringInterval(loadedKernels().filter((kernel) => wanted.has(kernel.id)), utcJulianDayToEt(startUtcJd), utcJulianDayToEt(endUtcJd))
  } catch { return [] }
}

export async function installKernel(id: string, buffer: ArrayBuffer, publishNow = true) {
  // Replacements can remain referenced by existing resolvers. Do not treat
  // their old buffer as reclaimable before those consumers have released it.
  if (installed.has(id)) throw new Error(`Ephemeris ${id}: already installed`)
  const source = EPHEMERIS_MANIFEST.files.find(file => file.id === id)
  if (!source) throw new Error(`Unknown ephemeris file ${id}`)
  const file = { ...source, solutionKernelIds: source.solutionKernelIds?.slice() }
  if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 128 * 1024 * 1024 || buffer.byteLength !== file.bytes) throw new Error(`Ephemeris ${id}: unexpected size`)
  const release = reserveKernelBuffers(buffer.byteLength)
  let retained = false
  try {
    // Own the bytes before the first await: callers cannot mutate or detach
    // the scientific source while hashing or after registration.
    const owned = buffer.slice(0)
    const digest = await assertSha256(owned, file.sha256, `Ephemeris ${id}`, () => new Error(`Ephemeris ${id}: checksum mismatch`))
    if (installed.has(id)) throw new Error(`Ephemeris ${id}: already installed`)
    const kernel = new SpkKernel(owned)
    registerKernel(file, kernel, digest, false)
    retained = true
    if (publishNow) publish({ error: failureMessage() }, true)
  } finally {
    if (!retained) release()
  }
}

function registerKernel(file: KernelFile, kernel: SpkKernel, verifiedSha256: string, publishNow: boolean) {
  const id = file.id
  verifiedSources.set(kernel, { id, sha256: verifiedSha256 })
  installed.set(id, Object.freeze({ id, kernel, sha256: verifiedSha256,
    solutionKernelIds: file.solutionKernelIds === undefined ? undefined : Object.freeze(file.solutionKernelIds.slice()),
    dependencyOnly: file.dependencyOnly }))
  orderedSnapshot = null
  currentResolver = null
  // A different successful file must not hide a still-missing dependency.
  failures.delete(id)
  if (publishNow) publish({ error: failureMessage() }, true)
}

async function loadFile(source: KernelFile, signal: AbortSignal) {
  const file = { ...source, solutionKernelIds: source.solutionKernelIds?.slice() }
  if (file.bytes <= 0 || file.bytes > 128 * 1024 * 1024 || !Number.isSafeInteger(file.bytes)) throw new Error('Invalid ephemeris size limit')
  throwIfAborted(signal)
  if (installed.has(file.id)) return
  const deadline = deadlineSignal(60000, { signal, reason: () => new Error(`Ephemeris ${file.id}: loading deadline exceeded`) })
  const checkDeadline = () => {
    if (signal.aborted) throw abortReason(signal)
    deadline.check()
  }
  let release: (() => void) | undefined
  let retained = false
  try {
    release = reserveKernelBuffers(file.bytes)
    const response = await fetch(`${import.meta.env.BASE_URL}data/ephemerides/${file.path}`, { signal: deadline.signal })
    try {
      checkDeadline()
      if (!response.ok) throw new Error(`Ephemeris ${file.id}: HTTP ${response.status}`)
    } catch (error) {
      // Cleanup must not replace the original fetch failure.
      await response.body?.cancel().catch(() => undefined)
      throw error
    }
    if (!response.body) throw new Error(`Ephemeris ${file.id}: response body unavailable`)
    let buffer: ArrayBuffer
    try {
      buffer = await readBoundedStream(response.body, file.bytes, deadline.signal, { expectedBytes: file.bytes })
    } catch (error) {
      if (error instanceof ByteLimitError) throw new Error(`Ephemeris ${file.id}: oversized response`, { cause: error })
      throw error
    }
    checkDeadline()
    if (buffer.byteLength !== file.bytes) throw new Error(`Ephemeris ${file.id}: truncated response`)
    const digest = await assertSha256(buffer, file.sha256, `Ephemeris ${file.id}`, () => new Error(`Ephemeris ${file.id}: checksum mismatch`))
    checkDeadline()
    const kernel = new SpkKernel(buffer)
    checkDeadline()
    // A direct installer may have supplied this identity while fetch awaited.
    if (installed.has(file.id)) return
    registerKernel(file, kernel, digest, false)
    retained = true
    publishSoon({ error: failureMessage() }, true)
  } finally {
    deadline.clear()
    if (!retained) release?.()
  }
}

async function loadKernelFile(file: KernelFile, signal: AbortSignal) {
  const previous = runningLoads.get(file.id)
  if (previous) await previous
  throwIfAborted(signal)
  loadingCount += 1
  if (loadingCount === 1) publish({ loading: loadingCount })
  else publishSoon()
  const load = withLoadSlot(() => loadFile(file, signal), signal).catch((error: unknown) => {
    // A request that lost its final consumer is not a source failure and must
    // not poison the persistent status or suppress a later retry.
    if (!signal.aborted) {
      failures.set(file.id, error instanceof Error ? error.message : String(error))
      publishSoon({ error: failureMessage() })
    }
    throw error
  }).finally(() => {
    loadingCount = Math.max(0, loadingCount - 1)
    publishSoon({ error: failureMessage() })
  })
  const settled = load.catch(() => undefined).finally(() => {
    if (runningLoads.get(file.id) === settled) runningLoads.delete(file.id)
  })
  runningLoads.set(file.id, settled)
  return load
}

async function awaitKernelFile(file: KernelFile, signal?: AbortSignal) {
  throwIfAborted(signal)
  if (installed.has(file.id)) return
  const flight = flights.join(file.id, loadSignal => loadKernelFile(file, loadSignal), signal)
  try {
    await raceAbort(flight.promise, signal)
  } catch (error) {
    if (signal?.aborted) throw abortReason(signal)
    throw error
  } finally {
    flight.release()
  }
}

/** Exact file set is sent to workers: no hidden high/low precision divergence.
 * Cancellation stops this caller's remaining queue; a shared file download is
 * aborted only after its final consumer leaves. */
export async function ensureKernelFiles(ids: string[], signal?: AbortSignal) {
  throwIfAborted(signal)
  const files = exactEphemerisFiles(EPHEMERIS_MANIFEST.files, ids)
  // Bound transient read/hash buffers. Hundreds of small per-body files should
  // not pay a complete serial network round trip each, nor all load at once.
  // A failure stops scheduling but leaves peers' shared loads to their consumers.
  try {
    await mapBounded(files, 4, file => awaitKernelFile(file, signal), signal, { abortOnFailure: false })
  } catch (error) {
    throw signal?.aborted ? abortReason(signal) : error
  } finally {
    // Do not leave the last successful batch waiting on a timer. On an early
    // rejection, peers may still be loading, so their non-zero state remains.
    if (loadingCount === 0) flushPendingPublish()
  }
}

export function kernelFilesForBodies(bodies: { id: string; naifId?: number }[]) {
  if (SEGMENTED_WEB) return []
  const targets = new Set(bodies.map(bodyNaifId).filter((id) => id !== undefined))
  return selectEphemerisFiles(EPHEMERIS_MANIFEST.files, targets).map(file => file.id)
}

export function kernelStateForBody(body: { id: string; naifId?: number }, utcJd: number) {
  const target = bodyNaifId(body)
  if (target === undefined || !installed.size) return null
  // The civil-time conversion declares its supported historical boundary.
  // Older scenes retain their documented approximate model, never fake UTC.
  let et: number
  try { et = utcJulianDayToEt(utcJd) } catch { return null }
  if (!currentResolver || currentResolver.et !== et) currentResolver = { et, resolver: createKernelResolver(loadedKernels(), et) }
  return currentResolver.resolver.relative(target, 10)
}

export function kernelCoverage(body: Pick<CelestialBody, 'id' | 'naifId' | 'orbit'>, utcJd: number) {
  const target = bodyNaifId(body)
  const state = kernelStateForBody(body, utcJd)
  return { target, model: state ? 'jpl-spk' : body.id === 'sun' ? 'heliocentric-origin' : body.orbit ? 'approximate-fallback' : 'unavailable', kernelIds: orderedInstalled().ids, manifestId: EPHEMERIS_MANIFEST.id }
}
