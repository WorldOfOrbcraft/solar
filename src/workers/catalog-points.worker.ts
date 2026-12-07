/// <reference lib="webworker" />

import type { CatalogPointWorkerRequest, CatalogPointWorkerResponse } from './catalog-points.protocol'
import { CATALOG_ELEMENT_STRIDE, PREPARED_CATALOG_STRIDE, createCatalogPointWorkspace, prepareCatalogElementRange, prepareCatalogElements, propagatePreparedCatalogPositions, type CatalogPointMode, type PreparedCatalogElements } from '../engine/ephemeris/catalogPoints'
import { utcJulianDayToTt } from '../engine/ephemeris/timeScales'
import { Admission } from '@dajiaohuang/orbcraft/data/concurrency'
import { serveWorkerRpc } from '@dajiaohuang/orbcraft/render/worker'

let prepared: PreparedCatalogElements = prepareCatalogElements(new Float64Array())
let initializing = false
const CHUNK_ROWS = 20_000
const CHECK_ROWS = 1024
// Scheduling policy only: a single row's solve is not preemptible.
const SLICE_MS = 4
let channel: MessageChannel | null = null
const continuations: (() => void)[] = []
function yieldToMessages() {
  if (!channel) { channel = new MessageChannel(); channel.port1.onmessage = () => continuations.shift()?.() }
  return new Promise<void>(resolve => { continuations.push(resolve); channel!.port2.postMessage(null) })
}
// A cancelled job stops at its next checkpoint; the next one waits for it to exit
// before allocating another prepared/output buffer.
const turn = new Admission(1)

async function initialize(elements: Float64Array, signal: AbortSignal): Promise<CatalogPointWorkerResponse> {
  initializing = true
  prepared = prepareCatalogElements(new Float64Array())
  if (elements.length % CATALOG_ELEMENT_STRIDE !== 0) throw new Error('Catalog element buffer has an invalid stride')
  const count = elements.length / CATALOG_ELEMENT_STRIDE
  const next = { data: new Float64Array(count * PREPARED_CATALOG_STRIDE), count }
  let sliceStarted = performance.now()
  for (let start = 0; start < count; start += CHUNK_ROWS) {
    const chunkEnd = Math.min(count, start + CHUNK_ROWS)
    for (let row = start; row < chunkEnd; row += CHECK_ROWS) {
      const end = Math.min(chunkEnd, row + CHECK_ROWS)
      prepareCatalogElementRange(elements, next, row, end)
      if (end < count && (end === chunkEnd || performance.now()-sliceStarted >= SLICE_MS)) {
        await yieldToMessages()
        signal.throwIfAborted()
        sliceStarted = performance.now()
      }
    }
  }
  signal.throwIfAborted()
  prepared = next; initializing = false
  return { op: 'initialized' }
}

async function compute(julianDay: number, mode: CatalogPointMode,
  signal: AbortSignal, progress: (value: number) => void): Promise<CatalogPointWorkerResponse> {
  if (initializing) throw new Error('Catalog elements are still initializing')
  const propagationWorkspace = createCatalogPointWorkspace()
  // The scene clock is UTC; MPCORB's unchanged source epochs are TT. Convert
  // once per job, not once per record. Reject pre-1972 dates because the
  // project's leap-second table cannot provide a defensible UTC-to-TT offset.
  const epochTt = utcJulianDayToTt(julianDay)
  // Keep the shared heliocentric snapshot in Float64. Each reference pane
  // subtracts its own origin before rounding coordinates for GPU upload.
  const source = prepared, positions = new Float64Array(source.count * (mode === '2d' ? 2 : 3))
  // Empty sets still validate mode and epoch.
  propagatePreparedCatalogPositions(source, epochTt, mode, positions, 0, 0, propagationWorkspace)
  let sliceStarted = performance.now()
  for (let start = 0; start < source.count; start += CHUNK_ROWS) {
    const chunkEnd = Math.min(source.count, start + CHUNK_ROWS)
    for (let row = start; row < chunkEnd; row += CHECK_ROWS) {
      const end = Math.min(chunkEnd, row + CHECK_ROWS)
      propagatePreparedCatalogPositions(source, epochTt, mode, positions, row, end, propagationWorkspace)
      if (end < source.count && (end === chunkEnd || performance.now()-sliceStarted >= SLICE_MS)) {
        // Preserve progress-message cadence; extra cancellation checkpoints
        // must not create a new stream of main-thread UI updates.
        if (end === chunkEnd) progress(end / source.count)
        await yieldToMessages()
        signal.throwIfAborted()
        sliceStarted = performance.now()
      }
    }
  }
  return { op: 'computed', julianDay, mode, positions }
}

serveWorkerRpc<CatalogPointWorkerRequest, CatalogPointWorkerResponse>(async (request, { signal, progress }) => {
  const release = await turn.acquire(signal)
  try {
    if (request.op === 'initialize') return await initialize(request.elements, signal)
    return await compute(request.julianDay, request.mode, signal, progress)
  } catch (error) {
    initializing = false
    throw error
  } finally { release() }
}, {
  scope: self as unknown as DedicatedWorkerGlobalScope,
  transfer: result => (result as CatalogPointWorkerResponse).op === 'computed' ? [(result as Extract<CatalogPointWorkerResponse, { op: 'computed' }>).positions.buffer] : [],
})

export {}
