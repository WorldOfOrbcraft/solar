import { useEffect, useMemo, useRef, useState } from 'react'
import { buildCurrentPositions } from '../lib/trajectory'
import { kernelFilesForBodies } from '../engine/ephemeris/kernelStore'
import { SEGMENTED_WEB } from '../lib/webExecution'
import { useEphemerisBusy, useEphemerisRevision } from './useEphemerides'
import type {
  BodyId,
  CelestialBody,
  TrajectorySample,
  TrajectoryWorkerRequest,
  TrajectoryWorkerResponse,
  Vector3,
} from '../types'
import type { BackendFrame } from '../lib/backendFrames'
import { EMPTY_CURRENT_POSITIONS } from '../lib/currentPositions'
import { trajectoryViews } from '../lib/trajectorySamples'
import { PRODUCT_PROFILE } from '../lib/productAvailability'
import { useBackendTrajectoryWorker } from './useBackendTrajectoryWorker'
import { managedEphemerisWorker } from '../lib/managedEphemerisWorker'
import { LatestFrameScheduler } from '@dajiaohuang/orbcraft/render/worker'

type Params = {
  bodies: CelestialBody[]
  trajectoryBodies?: CelestialBody[]
  resolveBodyPosition?: (id: BodyId) => Vector3
  resolutionBodies: CelestialBody[]
  referenceId: BodyId
  currentJulianDay: number
  trajectoryJulianDay: number
  historyDays: number
  sampleCount: number
  seekRevision?: number
  currentFrame?: BackendFrame | null
  isPlaying?: boolean
}

type TrajectoryRun = {
  worker: Worker
  message: Omit<TrajectoryWorkerRequest, 'requestId'>
  bodiesById: Map<BodyId, CelestialBody>
  requestKey: string
  sceneKey: string
  epoch: number
}
type TrajectoryReply = { packed: NonNullable<TrajectoryWorkerResponse['packed']> } | { error: string }

export function useTrajectoryWorker(params: Params) {
  const {
    bodies,
    trajectoryBodies = bodies,
    resolveBodyPosition,
    resolutionBodies,
    referenceId,
    currentJulianDay,
    trajectoryJulianDay: requestedTrajectoryJulianDay,
    historyDays,
    sampleCount,
    currentFrame,
  } = params
  const workerRef = useRef<Worker | null>(null)
  const workerKernelIdsRef = useRef<Set<string>>(new Set())
  const [trajectories, setTrajectories] = useState<TrajectorySample[]>([])
  const [trajectoryUnavailableBodyIds, setTrajectoryUnavailableBodyIds] = useState<BodyId[]>([])
  const [progress, setProgress] = useState(0)
  const [isComputing, setIsComputing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [playbackEpoch, setPlaybackEpoch] = useState(requestedTrajectoryJulianDay)
  const latestPlayback = useRef({ epoch: requestedTrajectoryJulianDay, busy: isComputing })
  useEffect(() => { latestPlayback.current = { epoch: requestedTrajectoryJulianDay, busy: isComputing } }, [requestedTrajectoryJulianDay, isComputing])
  useEffect(() => {
    if (!params.isPlaying) return
    // Seek immediately. Otherwise admit a new history only after the previous
    // worker has settled; rapid playback must not continually cancel it.
    const refresh = () => { if (!latestPlayback.current.busy) setPlaybackEpoch(latestPlayback.current.epoch) }
    queueMicrotask(() => setPlaybackEpoch(latestPlayback.current.epoch))
    const timer = setInterval(refresh, 1000)
    return () => clearInterval(timer)
  }, [params.isPlaying, params.seekRevision])
  const trajectoryJulianDay = params.isPlaying ? playbackEpoch : requestedTrajectoryJulianDay
  const backendEnabled = PRODUCT_PROFILE === 'full' && !SEGMENTED_WEB
  const ephemerisRevision = useEphemerisRevision()
  const ephemerisBusy = useEphemerisBusy()
  const bodiesById = useMemo(
    () => new Map<BodyId, CelestialBody>(resolutionBodies.map((body) => [body.id, body])),
    [resolutionBodies],
  )
  const trajectoryKernelIdsKey = useMemo(() => {
    void ephemerisRevision
    if (backendEnabled || SEGMENTED_WEB) return '[]'
    const targets = [...trajectoryBodies]
    const referenceBody = bodiesById.get(referenceId) ?? bodies.find(body => body.id === referenceId)
    if (referenceBody && !targets.some(body => body.id === referenceId)) targets.push(referenceBody)
    return JSON.stringify(kernelFilesForBodies(targets))
  }, [backendEnabled, trajectoryBodies, bodies, bodiesById, referenceId, ephemerisRevision])
  const trajectoryKernelIds = useMemo(() => JSON.parse(trajectoryKernelIdsKey) as string[], [trajectoryKernelIdsKey])
  const kernelKey = backendEnabled ? '' : trajectoryKernelIdsKey
  // Segmented workers acquire their own bounded immutable window. A main-
  // thread seek/download must not terminate a history already in flight;
  // at high playback rates it otherwise never reaches a complete result.
  const ephemerisLoading = !backendEnabled && !SEGMENTED_WEB && ephemerisBusy
  const requestKey = useMemo(() => backendEnabled ? '' : JSON.stringify([referenceId, trajectoryJulianDay, historyDays, sampleCount, kernelKey, trajectoryBodies, resolutionBodies]),
    [backendEnabled, referenceId, trajectoryJulianDay, historyDays, sampleCount, kernelKey, trajectoryBodies, resolutionBodies])
  const [completedRequestKey, setCompletedRequestKey] = useState<string | null>(null)
  const sceneKey = useMemo(() => JSON.stringify([referenceId, historyDays, sampleCount, kernelKey, trajectoryBodies, resolutionBodies, params.seekRevision]),
    [referenceId, historyDays, sampleCount, kernelKey, trajectoryBodies, resolutionBodies, params.seekRevision])
  const [completedSceneKey, setCompletedSceneKey] = useState<string | null>(null)
  const [completedEpoch, setCompletedEpoch] = useState<number | null>(null)
  const configured = import.meta.env.VITE_SOLAR_API_BASE_URL
  const backend = useBackendTrajectoryWorker({ enabled: backendEnabled && currentFrame !== null,
    base: typeof configured === 'string' && configured.trim() ? configured.trim().replace(/\/+$/, '') : null,
    bodies: trajectoryBodies, referenceBody: bodiesById.get(referenceId), centerUtcJd: trajectoryJulianDay, historyDays, sampleCount,
    sourceKey: `${currentFrame?.catalogManifestSha256 ?? ''}:${currentFrame?.inventoryManifestSha256 ?? ''}`, seekRevision: params.seekRevision ?? 0,
    expectedCatalogManifestSha256: currentFrame?.catalogManifestSha256, expectedInventoryManifestSha256: currentFrame?.inventoryManifestSha256 })

  const localCurrent = useMemo(() => {
    void ephemerisRevision
    return !backendEnabled && currentFrame === undefined ? buildCurrentPositions({
      bodies,
      bodiesById,
      referenceId,
      julianDay: currentJulianDay,
      resolveBodyPosition,
    }) : { currentPositions: EMPTY_CURRENT_POSITIONS, missingBodyIds: bodies.map(body => body.id), maxDistance: 0, trajectoryUnavailableBodyIds: [] as BodyId[] }
  }, [backendEnabled, bodies, bodiesById, currentFrame, currentJulianDay, referenceId, resolveBodyPosition, ephemerisRevision])

  // One local history runs at a time. A newer request is sent at once and the
  // superseded one is cancelled in the worker; its late replies are dropped.
  const [scheduler] = useState(() => {
    let sent: { id: number; worker: Worker } | undefined
    const failCurrent = (message: string, worker: Worker) => {
      setTrajectories([]); setTrajectoryUnavailableBodyIds([])
      setProgress(0); setError(message); setIsComputing(false)
      worker.terminate()
      if (workerRef.current === worker) { workerRef.current = null; workerKernelIdsRef.current.clear() }
    }
    const instance: LatestFrameScheduler<TrajectoryRun, TrajectoryReply, number> = new LatestFrameScheduler<TrajectoryRun, TrajectoryReply, number>({
      preempt: true,
      abortOnCancel: true,
      send(id, run) {
        sent = { id, worker: run.worker }
        try { run.worker.postMessage({ ...run.message, requestId: id } satisfies TrajectoryWorkerRequest) }
        catch (reason) { instance.fail(id, { error: reason instanceof Error ? reason.message : String(reason) }) }
      },
      abort(id) {
        const worker = sent?.id === id ? sent.worker : undefined
        if (!worker || workerRef.current !== worker) return
        try { worker.postMessage({ type: 'cancel', requestId: id }) }
        catch { worker.terminate(); workerRef.current = null }
      },
      progress: value => setProgress(value),
      present(reply, run) {
        if ('error' in reply) { failCurrent(reply.error, run.worker); return }
        let views: TrajectorySample[]
        try { views = trajectoryViews(reply.packed, run.bodiesById) }
        catch (reason) { failCurrent(reason instanceof Error ? reason.message : String(reason), run.worker); return }
        setTrajectories(views)
        setTrajectoryUnavailableBodyIds(reply.packed.trajectoryUnavailableBodyIds ?? [])
        setCompletedRequestKey(run.requestKey)
        setCompletedSceneKey(run.sceneKey)
        setCompletedEpoch(run.epoch)
        setProgress(1)
        setIsComputing(false)
      },
    })
    return instance
  })

  useEffect(() => {
    // Paths below that send no request still cancel the running local history.
    if (backendEnabled) { scheduler.cancel(); return }
    // A large preset may install hundreds of files. Current positions can
    // update progressively, but do not restart a full sampled trajectory for
    // every partial pool and repeatedly send all those kernels to the worker.
    if (ephemerisLoading) {
      scheduler.cancel()
      // Free the previous worker's retained pool while the main thread admits
      // new files; keeping both pools can otherwise exhaust their shared cap.
      workerRef.current?.terminate()
      workerRef.current = null
      workerKernelIdsRef.current.clear()
      let active = true
      queueMicrotask(() => {
        if (!active) return
        setIsComputing(true)
        setProgress(0)
      })
      return () => { active = false }
    }
    // Preserve verified kernel buffers across clock updates; recreating a
    // worker every trail tick would repeatedly download/hash/parse megabytes.
    let active = true
    let worker: Worker
    const requestedKernelIds = new Set(trajectoryKernelIds)
    // A persistent worker keeps parsed SPKs installed. Reuse is safe when its
    // retained source set is contained by this request; discard stale pools
    // when the selected body set moves to different source solutions.
    if (workerRef.current && [...workerKernelIdsRef.current].some(id => !requestedKernelIds.has(id))) {
      workerRef.current.terminate()
      workerRef.current = null
      workerKernelIdsRef.current.clear()
    }
    try { worker = workerRef.current ?? managedEphemerisWorker(new Worker(new URL('../workers/trajectory.worker.ts', import.meta.url), { type: 'module' })) }
    catch (reason) {
      scheduler.cancel()
      queueMicrotask(() => {
        if (!active) return
        setTrajectories([]); setTrajectoryUnavailableBodyIds([])
        setProgress(0); setIsComputing(false); setError(String(reason))
      })
      return () => { active = false }
    }
    workerRef.current = worker
    for (const id of requestedKernelIds) workerKernelIdsRef.current.add(id)

    worker.onmessage = (event: MessageEvent<TrajectoryWorkerResponse>) => {
      const response = event.data
      if (!active || !response || response.requestId !== scheduler.runningId) return
      const id = response.requestId
      if (response.type === 'progress') {
        if (typeof response.progress !== 'number' || !Number.isFinite(response.progress) || response.progress < 0 || response.progress > 1) { scheduler.fail(id, { error: 'Invalid trajectory progress' }); return }
        scheduler.report(id, response.progress)
      } else if (response.type === 'result' && response.packed) {
        scheduler.complete(id, { packed: response.packed })
      } else if (response.type === 'error') {
        scheduler.fail(id, { error: response.error ?? 'Trajectory worker failed' })
      } else scheduler.fail(id, { error: 'Invalid trajectory worker response' })
    }
    const workerFailed = (message: string) => {
      const id = scheduler.runningId
      if (active && id !== undefined) scheduler.fail(id, { error: message })
      // A worker that fails after delivering a valid result cannot be reused.
      if (workerRef.current === worker) { worker.terminate(); workerRef.current = null }
    }
    worker.onerror = event => workerFailed(event.message || 'Trajectory worker failed')
    worker.onmessageerror = () => workerFailed('Trajectory worker response could not be decoded')

    scheduler.request({
      worker, bodiesById, requestKey, sceneKey, epoch: trajectoryJulianDay,
      message: {
        type: 'compute',
        ephemerisFiles: trajectoryKernelIds,
        bodies: trajectoryBodies,
        resolutionBodies,
        referenceId,
        centerJulianDay: trajectoryJulianDay,
        historyDays,
        sampleCount,
      },
    })
    const requestId = scheduler.runningId
    queueMicrotask(() => {
      if (!active || requestId === undefined || scheduler.runningId !== requestId) return
      setIsComputing(true)
      setProgress(0)
      setError(null)
    })

    // The next request (or unmount) cancels this one in the worker.
    return () => { active = false }
  }, [scheduler, backendEnabled, trajectoryBodies, trajectoryKernelIds, bodiesById, ephemerisLoading, historyDays, referenceId, requestKey, resolutionBodies, sampleCount, trajectoryJulianDay, sceneKey])

  useEffect(() => () => {
    scheduler.cancel()
    workerRef.current?.terminate()
    workerRef.current = null
    workerKernelIdsRef.current.clear()
  }, [scheduler])

  const historyReady = completedRequestKey === requestKey || Boolean(params.isPlaying && completedSceneKey === sceneKey)
  const frame = useMemo(() => ({
    ...(currentFrame !== undefined
      ? (currentFrame ? { ...currentFrame, trajectoryUnavailableBodyIds: [] as BodyId[] } : { currentPositions: EMPTY_CURRENT_POSITIONS, missingBodyIds: bodies.map(body => body.id), maxDistance: 0, trajectoryUnavailableBodyIds: [] as BodyId[] })
      : localCurrent),
    trajectories: backendEnabled ? backend.trajectories : historyReady
      ? SEGMENTED_WEB && params.isPlaying ? trajectories
        : trajectories.filter(sample => !(currentFrame ? currentFrame.missingBodyIds : localCurrent.missingBodyIds).includes(sample.body.id))
      : [],
    trajectoryUnavailableBodyIds: backendEnabled ? backend.unavailableBodyIds : historyReady ? trajectoryUnavailableBodyIds : [],
    trajectoryAudit: backendEnabled ? backend.audit : undefined,
  }), [backendEnabled, backend.audit, backend.trajectories, backend.unavailableBodyIds, bodies, historyReady, currentFrame, localCurrent, params.isPlaying, trajectories, trajectoryUnavailableBodyIds])

  return {
    frame,
    progress: backendEnabled ? backend.progress : progress,
    isComputing: backendEnabled ? backend.isComputing : isComputing,
    error: backendEnabled ? backend.error : error,
    historyEpochUtcJd: !backendEnabled && historyReady ? completedEpoch : null,
  }
}
