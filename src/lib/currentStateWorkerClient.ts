import type { CurrentStateObservation, CurrentStateObservationPartial, CurrentStateObservationRequest } from './currentStateObservation'
import type { CurrentStateWorkerCall } from '../workers/current-states.protocol'
import { attachStateTileAdmission } from './stateTileAdmission'
import { linkSignals } from '@dajiaohuang/orbcraft/data/concurrency'
import { WorkerRpc, type RpcEndpoint } from '@dajiaohuang/orbcraft/render/worker'

type WorkerPort = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'> & Partial<Pick<Worker, 'onmessageerror'>>

/** One reusable worker and one caller-owned request. Cancellation retires the
 * promise immediately; its late messages can never resolve another request.
 * A crashed worker fails its request and the next load starts a fresh one. */
export function createCurrentStateWorkerClient(createWorker: () => WorkerPort = () => new Worker(new URL('../workers/current-states.worker.ts', import.meta.url), { type: 'module' })) {
  let detach: (() => void) | undefined, closed = false
  let active: ReturnType<typeof linkSignals> | undefined
  const rpc = new WorkerRpc<CurrentStateWorkerCall, CurrentStateObservation>({
    create() {
      const worker = createWorker()
      try { detach = attachStateTileAdmission(worker) }
      catch (error) { worker.terminate(); throw error }
      return worker as RpcEndpoint
    },
    workerError: event => new Error(event.message || 'Current-state worker failed'),
    // The worker is terminated before its tile permits are returned.
    terminated: () => { detach?.(); detach = undefined },
  })
  return {
    get closed() { return closed },
    async load(request: CurrentStateObservationRequest, signal: AbortSignal, onPartial?: (value: CurrentStateObservationPartial) => void): Promise<CurrentStateObservation> {
      if (closed) throw new Error('Current-state worker is closed')
      active?.abort(new DOMException('Replaced', 'AbortError'))
      if (signal.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
      const call = active = linkSignals([signal])
      const sameEpoch = (value: { epochTdbJd: number; epochUtcJd: number } | undefined) =>
        value?.epochTdbJd === request.epochTdbJd && value.epochUtcJd === request.epochUtcJd
      try {
        const result = await rpc.call({ request }, { signal: call.signal, abortError: () => call.signal.reason ?? new DOMException('Aborted', 'AbortError'),
          onProgress: progress => {
            const partial = progress as CurrentStateObservationPartial
            if (!sameEpoch(partial?.observation)) { call.abort(new Error('Current-state worker partial epoch mismatch')); return }
            try { onPartial?.(partial) }
            catch (error) { call.abort(error) }
          } })
        if (!result) throw new Error('Invalid current-state worker response')
        if (!sameEpoch(result)) throw new Error('Current-state worker epoch mismatch')
        return result
      } finally {
        call.unlink()
        if (active === call) active = undefined
      }
    },
    dispose() {
      if (closed) return
      closed = true
      active?.abort(new DOMException('Disposed', 'AbortError'))
      rpc.fail(new DOMException('Disposed', 'AbortError'))
    },
  }
}
