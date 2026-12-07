import type { CurrentStateObservationRequest } from '../lib/currentStateObservation'

/** One load call over orbcraft's WorkerRpc protocol: `{id, request}`, `{id, cancel}`
 * from the page; `{id, progress}` (an initial partial), `{id, data}` or `{id, error}` back. */
export type CurrentStateWorkerCall = { request: CurrentStateObservationRequest }

export type CurrentStateWorkerRequest =
  | import('../lib/stateTileAdmission').StateTileAdmissionInit
  | ({ id: number } & CurrentStateWorkerCall)
  | { id: number; cancel: true }
