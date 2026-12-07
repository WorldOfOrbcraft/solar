import { LatestFrameScheduler, WorkerRpc, type RpcEndpoint } from '@dajiaohuang/orbcraft/render/worker'
import type { CatalogPointWorkerRequest, CatalogPointWorkerResponse } from '../workers/catalog-points.protocol'
import { CATALOG_ELEMENT_STRIDE, type CatalogPointMode } from '../engine/ephemeris/catalogPoints'
import { catalogMaximumSpeedAUPerTtDay, catalogTemporalDisplacementAU } from '../engine/ephemeris/catalogTemporalBudget'

export type CatalogPointResult = {
  requestId: number
  julianDay: number
  positions: Float64Array
  mode: CatalogPointMode
  maximumSpeedAUPerTtDay?: number | null
}

type Computed = Extract<CatalogPointWorkerResponse, { op: 'computed' }>
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Keeps one element set in the worker and coalesces clock updates while busy:
 * one compute runs at a time and only the newest waiting epoch is kept. */
export function createCatalogPointWorkerScheduler(
  worker: RpcEndpoint,
  callbacks: {
    onProgress: (progress: number) => void
    onResult: (result: CatalogPointResult) => void
    onError: (message: string) => void
  },
  mode: CatalogPointMode,
) {
  let given = false, disposed = false
  const rpc = new WorkerRpc<CatalogPointWorkerRequest, CatalogPointWorkerResponse>({
    // One worker per scheduler; a crashed worker is not replaced.
    create: () => given ? null : (given = true, worker),
    workerError: event => new Error(event.message || 'Catalog point propagation failed'),
    terminated: reason => { if (!disposed) callbacks.onError(message(reason)) },
  })
  let elements: AbortController | null = null, initialized = false
  let elementCount = 0, maximumSpeed: number | null = null, maximumDriftAU = 0
  let completedEpoch: number | null = null, latestEpoch: number | null = null, waitingEpoch: number | null = null
  const computes = new Map<number, AbortController>()
  // The displayed epoch is close enough: skip the compute.
  const unnecessary = (julianDay: number) => {
    if (completedEpoch === julianDay) return true
    const drift = completedEpoch === null ? null : catalogTemporalDisplacementAU(completedEpoch, julianDay, maximumSpeed)
    return maximumDriftAU > 0 && drift !== null && drift <= maximumDriftAU
  }
  const failCurrent = (text: string) => { completedEpoch = null; waitingEpoch = null; callbacks.onError(text) }
  const frames: LatestFrameScheduler<number, Computed, number> = new LatestFrameScheduler<number, Computed, number>({
    send(id, julianDay) {
      // Checked when the compute would start, against the newest completed epoch.
      if (unnecessary(julianDay)) { frames.fail(id); return }
      const controller = new AbortController()
      computes.set(id, controller)
      rpc.call({ op: 'compute', julianDay, mode }, { signal: controller.signal, onProgress: value => frames.report(id, value as number) })
        .then(response => frames.complete(id, response as Computed),
          error => { if (frames.fail(id)) failCurrent(message(error) || 'Catalog point propagation failed') })
        .finally(() => computes.delete(id))
    },
    progress: value => callbacks.onProgress(value),
    // A finished epoch is shown even while a newer one waits; the scene keeps moving.
    canPresent: () => true,
    abort: id => computes.get(id)?.abort(),
    present(response, julianDay, id) {
      if (!(response?.positions instanceof Float64Array) || response.mode !== mode || response.julianDay !== julianDay ||
          response.positions.length !== elementCount * (mode === '2d' ? 2 : 3)) {
        failCurrent('Catalog point result does not match the requested precision, mode, epoch or record count')
        return
      }
      completedEpoch = response.julianDay
      callbacks.onResult({ requestId: id, julianDay: response.julianDay, positions: response.positions, mode: response.mode, maximumSpeedAUPerTtDay: maximumSpeed })
    },
  })
  const request = (julianDay: number | null) => {
    if (julianDay === null) return
    if (!initialized) { waitingEpoch = julianDay; return }
    frames.request(julianDay)
  }
  // Forget every compute and the worker's element set; running work stops at its next checkpoint.
  const invalidate = () => {
    frames.cancel({ abort: true })
    elements?.abort(); elements = null
    initialized = false
    completedEpoch = null; waitingEpoch = null
  }

  return {
    setElements(next: Float64Array, knownMaximumSpeedAUPerTtDay?: number | null) {
      invalidate()
      maximumSpeed = knownMaximumSpeedAUPerTtDay === undefined ? catalogMaximumSpeedAUPerTtDay(next) : knownMaximumSpeedAUPerTtDay
      elementCount = next.length / CATALOG_ELEMENT_STRIDE
      const controller = elements = new AbortController()
      rpc.call({ op: 'initialize', elements: next }, { signal: controller.signal, transfer: [next.buffer] }).then(() => {
        if (elements !== controller) return
        initialized = true
        const epoch = waitingEpoch
        waitingEpoch = null
        request(epoch)
      }, error => {
        if (elements !== controller) return
        elements = null
        failCurrent(message(error) || 'Catalog point worker initialization failed')
      })
    },
    requestJulianDay(julianDay: number) {
      latestEpoch = julianDay
      request(julianDay)
    },
    setTemporalBudget(maximumAU: number) {
      if (!Number.isFinite(maximumAU) || maximumAU < 0 || maximumAU > 1) throw new RangeError('Invalid catalog temporal display budget')
      maximumDriftAU = maximumAU
      request(latestEpoch)
    },
    reset() {
      invalidate()
      latestEpoch = null; maximumSpeed = null
    },
    /** Reset and terminate the worker. */
    dispose() {
      if (disposed) return
      this.reset()
      disposed = true
      frames.dispose()
      rpc.fail(new DOMException('Catalog point worker was released', 'AbortError'))
    },
  }
}
