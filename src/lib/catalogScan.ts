import { loadAsteroidRecordsByLocators, loadAsteroidSearchLocators } from './catalogLoader'
import { requireCatalogAccess } from './productAccess'
import { catalogBatch } from '../data/cache/sharedCatalogCache'
import { WorkerRpc } from '@dajiaohuang/orbcraft/render/worker'
import type {
  AsteroidManifest,
  AsteroidRecord,
  CatalogFilters,
  CatalogScanWorkerCancelRequest,
  CatalogScanWorkerRequest,
  CatalogScanWorkerResponse,
} from '../types'

export const EXACT_CATALOG_LOCATOR_LIMIT = 2_000
export const EXACT_HYDRATION_RECORD_LIMIT = 480
export const EXACT_HYDRATION_CHUNK_LIMIT = 32

type LocatorPage = { locators: Uint32Array; remaining: Uint32Array }
type HydrationQueue = { manifestIdentity: string; remaining: Uint32Array; controller: AbortController; loading: boolean }
const hydrationQueues = new Map<string, HydrationQueue>()

export function takeCatalogLocatorPage(
  locators: Uint32Array,
  recordLimit = EXACT_HYDRATION_RECORD_LIMIT,
  chunkLimit = EXACT_HYDRATION_CHUNK_LIMIT,
): LocatorPage {
  if (locators.length % 2 !== 0) throw new Error('Catalog locator array must contain chunk/row pairs')
  const selectedChunks = new Set<number>()
  for (let index = 0; index < locators.length && selectedChunks.size < chunkLimit; index += 2) {
    selectedChunks.add(locators[index])
  }
  const selected: number[] = []
  const remaining: number[] = []
  for (let index = 0; index < locators.length; index += 2) {
    const pair = [locators[index], locators[index + 1]]
    if (selected.length / 2 < recordLimit && selectedChunks.has(pair[0])) selected.push(...pair)
    else remaining.push(...pair)
  }
  return { locators: Uint32Array.from(selected), remaining: Uint32Array.from(remaining) }
}

function recordsForLocatorPage(sampleLocators: Uint32Array, pageLocators: Uint32Array, records: AsteroidRecord[]) {
  if (sampleLocators.length !== records.length * 2) throw new Error('Catalog scan records do not match their source locators')
  const byLocator = new Map<string, AsteroidRecord>()
  for (let index = 0; index < records.length; index += 1) {
    const chunkIndex = sampleLocators[index * 2], rowIndex = sampleLocators[index * 2 + 1]
    const record = records[index]
    if (record.chunkIndex !== chunkIndex || record.rowIndex !== rowIndex) throw new Error('Catalog scan record identity differs from its source locator')
    const key = `${chunkIndex}:${rowIndex}`
    if (byLocator.has(key)) throw new Error('Catalog scan contains a duplicate source locator')
    byLocator.set(key, record)
  }
  const page: AsteroidRecord[] = []
  for (let index = 0; index < pageLocators.length; index += 2) {
    const record = byLocator.get(`${pageLocators[index]}:${pageLocators[index + 1]}`)
    if (!record) throw new Error('Catalog result page does not match its scanned records')
    page.push(record)
  }
  return page
}

type ScanCall = { message: Omit<CatalogScanWorkerRequest, 'requestId'>; onProgress?: (progress: number) => void }
// Progress side channel for calls awaiting their reply, by WorkerRpc id.
const scanCalls = new Map<number, ScanCall>()
const scanWorker = new WorkerRpc<ScanCall, CatalogScanWorkerResponse>({
  create: () => new Worker(new URL('../workers/catalog-scan.worker.ts', import.meta.url), { type: 'module' }),
  encode: (requestId, call) => { scanCalls.set(requestId, call); return { ...call.message, requestId } satisfies CatalogScanWorkerRequest },
  cancel: requestId => { scanCalls.delete(requestId); return { type: 'cancel', requestId } satisfies CatalogScanWorkerCancelRequest },
  decode: message => {
    const reply = message as CatalogScanWorkerResponse
    const call = scanCalls.get(reply.requestId)
    if (!call || reply.scanKey !== call.message.scanKey) return undefined
    if (reply.type === 'progress') { call.onProgress?.(reply.progress ?? 0); return undefined }
    scanCalls.delete(reply.requestId)
    return { id: reply.requestId, data: reply, error: reply.type === 'error' ? reply.error || 'Catalog scan failed' : undefined }
  },
  workerError: event => { scanCalls.clear(); return new Error(event.message || 'Catalog scan failed') },
})
// Aborted by a worker reset, which also stops scans still hydrating records.
let resets = new AbortController()
const cancelledScan = () => new DOMException('Catalog scan was cancelled', 'AbortError')

export function createCatalogScanKey(source: string | AsteroidManifest, filters: CatalogFilters, sampleLimit: number) {
  // Legacy callers may still supply a version string. Production scans supply
  // their complete manifest so same-name releases cannot share retained results.
  const datasetVersion = typeof source === 'string' ? source : source.version
  return JSON.stringify({ datasetVersion, ...(typeof source === 'string' ? {} : { manifest: source }), filters, sampleLimit })
}

export function resetCatalogScanWorker() {
  const error = new Error('Catalog worker was reset')
  resets.abort(error)
  resets = new AbortController()
  scanWorker.fail(error)
  scanCalls.clear()
  for (const key of hydrationQueues.keys()) discardCatalogScanPages(key)
}

export function discardCatalogScanPages(scanKey: string) {
  hydrationQueues.get(scanKey)?.controller.abort()
  hydrationQueues.delete(scanKey)
}

export async function loadNextCatalogScanPage(scanKey: string, manifest: AsteroidManifest, signal?: AbortSignal) {
  requireCatalogAccess('scan')
  manifest = structuredClone(manifest)
  const queue = hydrationQueues.get(scanKey)
  if (!queue) return { records: [], hasMore: false }
  if (queue.manifestIdentity !== JSON.stringify(manifest)) throw new Error('Catalog page manifest differs from its scan snapshot')
  if (queue.loading) throw new Error('Catalog page is already loading')
  queue.loading = true
  const page = takeCatalogLocatorPage(queue.remaining)
  try {
    const records = await catalogBatch([queue.controller.signal, ...(signal ? [signal] : [])],
      batchSignal => loadAsteroidRecordsByLocators(manifest, page.locators, batchSignal))
    if (hydrationQueues.get(scanKey) !== queue) throw new DOMException('Catalog page was replaced', 'AbortError')
    queue.remaining = page.remaining
    if (!page.remaining.length) hydrationQueues.delete(scanKey)
    return { records, hasMore: page.remaining.length > 0 }
  } finally { queue.loading = false }
}

export async function scanAsteroidCatalog(params: {
  manifest: AsteroidManifest
  filters: CatalogFilters
  sampleLimit: number
  signal?: AbortSignal
  onProgress?: (progress: number) => void
}) {
  params = { ...params, manifest: structuredClone(params.manifest), filters: structuredClone(params.filters) }
  const scanKey = createCatalogScanKey(params.manifest, params.filters, params.sampleLimit)
  requireCatalogAccess('scan')
  if (params.signal?.aborted) throw new DOMException('Catalog scan was cancelled', 'AbortError')
  const candidateLocators = params.filters.query.trim()
    ? await loadAsteroidSearchLocators(params.filters.query, params.manifest, params.signal)
    : null
  if (params.signal?.aborted) throw cancelledScan()
  discardCatalogScanPages(scanKey)
  const reset = resets.signal
  const call: ScanCall = { onProgress: params.onProgress, message: {
    type: 'scan', scanKey, manifest: params.manifest, filters: params.filters, sampleLimit: params.sampleLimit,
    ...(candidateLocators ? { candidateLocators } : {}),
  } }
  let reply: CatalogScanWorkerResponse
  try {
    reply = await scanWorker.call(call, { signal: params.signal, abortError: cancelledScan, transfer: candidateLocators ? [candidateLocators.buffer] : [] })
  } finally {
    for (const [id, pending] of scanCalls) if (pending === call) scanCalls.delete(id)
  }
  // Hydration follows the caller and worker resets; its controller then owns
  // the retained pages until they are discarded.
  const controller = new AbortController()
  const stop = () => controller.abort()
  params.signal?.addEventListener('abort', stop, { once: true })
  reset.addEventListener('abort', stop, { once: true })
  if (params.signal?.aborted || reset.aborted) stop()
  try {
    const page = reply.locators ? takeCatalogLocatorPage(reply.locators) : null
    const records = page
      ? reply.records ? recordsForLocatorPage(reply.locators!, page.locators, reply.records)
        : await loadAsteroidRecordsByLocators(params.manifest, page.locators, controller.signal)
      : reply.records ?? []
    controller.signal.throwIfAborted()
    if (page?.remaining.length) {
      hydrationQueues.set(scanKey, { manifestIdentity: JSON.stringify(params.manifest), remaining: page.remaining, controller, loading: false })
    }
    return { scanKey, total: reply.total ?? 0, records, hasMore: Boolean(page?.remaining.length) }
  } catch (error) {
    controller.abort()
    if (reset.aborted) throw reset.reason
    if (params.signal?.aborted) throw cancelledScan()
    throw error instanceof Error ? error : new Error(String(error))
  } finally {
    params.signal?.removeEventListener('abort', stop)
    reset.removeEventListener('abort', stop)
  }
}
