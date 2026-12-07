import { linkSignals, WeightedAdmission } from '@dajiaohuang/orbcraft/data/concurrency'
import { serveWorkerRpc, WorkerRpc } from '@dajiaohuang/orbcraft/render/worker'

/** A permit covers one tile's HTTP body and integrity decoding, not retained
 * scientific snapshots or display budgets. Release only after that work ends. */
export type StateTileWorkload = 'interactive' | 'trajectory' | 'bulk'
export type AcquireStateTile = (signal: AbortSignal, workload?: StateTileWorkload) => Promise<() => void>

export const WEB_STATE_TILE_IN_FLIGHT = 2
export const WEB_STATE_TILE_QUEUED = 32
export type StateTileAdmissionInit = { type: 'init-tile-admission'; port: MessagePort }
type AdmissionCall = { workload?: StateTileWorkload }
const aborted = () => new DOMException('Aborted', 'AbortError')
const ADMISSION_SCHEDULE: readonly StateTileWorkload[] = ['interactive', 'interactive', 'interactive', 'interactive', 'trajectory', 'trajectory', 'bulk']

function isWorkload(value: unknown): value is StateTileWorkload {
  return value === 'interactive' || value === 'trajectory' || value === 'bulk'
}

/** Weighted FIFO admission across current/history workers. Interactive state
 * gets four grants per two trajectory grants and one bulk grant under load. */
export function createStateTileAdmissionPool(capacity = WEB_STATE_TILE_IN_FLIGHT, maxQueued = WEB_STATE_TILE_QUEUED) {
  if (!Number.isInteger(capacity) || capacity < 1 || !Number.isInteger(maxQueued) || maxQueued < 0) throw new Error('Invalid tile admission limits')
  const pool = new WeightedAdmission<StateTileWorkload>(capacity, { schedule: ADMISSION_SCHEDULE, maxWaiting: maxQueued,
    queueFullError: () => new Error('Web state-tile admission queue is full') })
  const acquire: AcquireStateTile = (signal, workload = 'interactive') => {
    if (signal.aborted) return Promise.reject(signal.reason ?? aborted())
    if (!isWorkload(workload)) return Promise.reject(new Error('Invalid state-tile workload'))
    return pool.acquire(workload, signal)
  }
  return { acquire, snapshot: () => {
    const { active, waiting, waitingByClass, peakActive, admitted, rejected } = pool.diagnostics
    return { capacity, maxQueued, active, queued: waiting, interactiveQueued: waitingByClass.interactive,
      trajectoryQueued: waitingByClass.trajectory, bulkQueued: waitingByClass.bulk, peakActive, admitted, rejected }
  } }
}

/** Main-thread endpoint. Only integer permit messages cross this channel;
 * all scientific fetch/parse/Float64 work remains inside the requesting worker.
 * A permit is one RPC call: a partial reply grants it, and cancelling the call
 * (or closing the endpoint) releases it. */
export function serveStateTileAdmission(port: MessagePort, pool: ReturnType<typeof createStateTileAdmissionPool>) {
  const stop = serveWorkerRpc<AdmissionCall, never>(async ({ workload }, { signal, progress }) => {
    if (workload !== undefined && !isWorkload(workload)) throw new Error('Invalid state-tile workload')
    const release = await pool.acquire(signal, workload ?? 'interactive')
    try {
      progress(true)
      await new Promise<void>(resolve => {
        if (signal.aborted) resolve()
        else signal.addEventListener('abort', () => resolve(), { once: true })
      })
    } finally { release() }
    throw signal.reason
  }, { scope: port, decode: message => {
    const { id, cancel, workload } = (message ?? {}) as { id?: unknown; cancel?: unknown; workload?: unknown }
    if (!Number.isSafeInteger(id) || (id as number) < 1) return undefined
    return { id: id as number, cancel: cancel === true, request: { workload: workload as StateTileWorkload | undefined } }
  } })
  let closed = false
  return () => {
    if (closed) return
    closed = true; stop(); port.close()
  }
}

/** Worker endpoint. Cancelling a queued acquisition retires it immediately;
 * a racing late grant is released without ever starting its HTTP request. */
export function createWorkerTileAdmission(port: MessagePort) {
  let closed = false
  const permits = new WorkerRpc<AdmissionCall, never>({ create: () => closed ? null : port })
  const acquire: AcquireStateTile = (signal, workload = 'interactive') => {
    if (closed) return Promise.reject(new Error('Web state-tile admission is closed'))
    if (signal.aborted) return Promise.reject(signal.reason ?? aborted())
    if (!isWorkload(workload)) return Promise.reject(new Error('Invalid state-tile workload'))
    return new Promise((resolve, reject) => {
      // The call outlives the caller's signal once granted: it is the permit.
      const permit = linkSignals([signal])
      let granted = false
      permits.call({ workload }, { signal: permit.signal, abortError: () => permit.signal.reason ?? aborted(), onProgress: () => {
        if (granted) return
        granted = true
        permit.unlink()
        resolve(() => permit.abort(new DOMException('Released', 'AbortError')))
      } }).then(() => { if (!granted) reject(new Error('Invalid state-tile admission reply')) },
        error => { if (!granted) reject(error) })
    })
  }
  return { acquire, dispose() {
    if (closed) return
    closed = true
    permits.fail(new DOMException('Disposed', 'AbortError'))
    port.close()
  } }
}

let sharedPool: ReturnType<typeof createStateTileAdmissionPool> | undefined
function pagePool() { return sharedPool ??= createStateTileAdmissionPool() }
export function stateTileAdmissionSnapshot() { return pagePool().snapshot() }

/** Attach once before posting jobs. The owner must terminate its worker before
 * detaching, so no outstanding transport can keep using a returned permit. */
export function attachStateTileAdmission(worker: Pick<Worker, 'postMessage'>) {
  const channel = new MessageChannel()
  const detach = serveStateTileAdmission(channel.port1, pagePool())
  try { worker.postMessage({ type: 'init-tile-admission', port: channel.port2 } satisfies StateTileAdmissionInit, [channel.port2]) }
  catch (error) { detach(); channel.port2.close(); throw error }
  return () => { detach(); channel.port2.close() }
}
