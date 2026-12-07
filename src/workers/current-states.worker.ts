/// <reference lib="webworker" />
import { currentStateObservationTransfers, loadCurrentStateObservation, type CurrentStateObservation } from '../lib/currentStateObservation'
import type { CurrentStateWorkerCall, CurrentStateWorkerRequest } from './current-states.protocol'
import { createWorkerTileAdmission } from '../lib/stateTileAdmission'
import { Admission, deadlineSignal } from '@dajiaohuang/orbcraft/data/concurrency'
import { serveWorkerRpc } from '@dajiaohuang/orbcraft/render/worker'

const DEADLINE_MS = 120_000
let admission: ReturnType<typeof createWorkerTileAdmission> | null = null
// The page cancels the previous load before sending the next; jobs still run one at a time.
const turn = new Admission(1)

serveWorkerRpc<CurrentStateWorkerCall, CurrentStateObservation>(async ({ request }, { signal: cancelled, progress }) => {
  const release = await turn.acquire(cancelled)
  // Cancellation aborts `cancelled` and sends no reply; the deadline is a failure
  // of the still-current job and must reach the UI.
  const deadline = deadlineSignal(DEADLINE_MS, { signal: cancelled, reason: () => new Error('Current-state worker deadline exceeded') })
  const signal = deadline.signal
  try {
    if (!admission) throw new Error('Current-state tile admission is not configured')
    const result = await loadCurrentStateObservation({ ...request, signal, acquireTile: admission.acquire,
      onInitialPartial: partial => { if (!signal.aborted) progress(partial) } })
    signal.throwIfAborted()
    return result
  } catch (error) {
    throw signal.aborted ? signal.reason : error
  } finally { deadline.clear(); release() }
}, {
  decode: message => {
    const data = message as CurrentStateWorkerRequest
    if (data && 'type' in data && data.type === 'init-tile-admission') {
      if (admission) data.port.close()
      else admission = createWorkerTileAdmission(data.port)
      return undefined
    }
    if (!data || !('id' in data) || typeof data.id !== 'number') return undefined
    return 'cancel' in data ? { id: data.id, cancel: true } : { id: data.id, request: { request: data.request } }
  },
  transfer: result => currentStateObservationTransfers(result as CurrentStateObservation),
})
