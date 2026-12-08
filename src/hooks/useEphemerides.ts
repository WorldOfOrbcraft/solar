import { useSyncExternalStore } from 'react'
import { ensureKernelFiles, getEphemerisSnapshot, kernelFilesForBodies, subscribeEphemerides } from '../engine/ephemeris/kernelStore'
import { isOnboardingRendererReady, ONBOARDING_RENDER_READY_EVENT } from '../lib/onboarding'
import { builtInSceneBodies } from '../app/bodyRegistry'
import { selectionStore } from '../state/selection-store'
import { simulationStore } from '../state/simulation-store'
import { uiStore } from '../state/ui-store'
import { POSITION_ROUTES } from '../lib/positionRoutes'
import { missionStore } from '../state/mission-store'
import { simulationClock } from '../engine/clock/SimulationClock'
import { SEGMENTED_WEB } from '../lib/webExecution'
import { approximationRequestKey, ensureApproximation, getApproximationManifest, loadApproximationManifest, getApproximationSnapshot, subscribeApproximation } from '../engine/ephemeris/segmentedStore'
import { NewestResultGate } from '@dajiaohuang/orbcraft/render/worker'
import { retry } from '@dajiaohuang/orbcraft/data/concurrency'

const builtInById = new Map(builtInSceneBodies.map(body => [body.id, body]))
const subscribe = SEGMENTED_WEB ? subscribeApproximation : subscribeEphemerides
const getSnapshot = SEGMENTED_WEB ? getApproximationSnapshot : getEphemerisSnapshot

export function useEphemerides() {
  return useSyncExternalStore(subscribe, getSnapshot)
}

const getRevision = () => getSnapshot().revision
const getBusy = () => getSnapshot().loading > 0
const getError = () => getSnapshot().error

/** Stable primitive snapshots avoid rendering scientific views on status-only
 * changes while retaining React's external-store consistency checks. */
export function useEphemerisRevision() {
  return useSyncExternalStore(subscribe, getRevision)
}

export function useEphemerisBusy() {
  return useSyncExternalStore(subscribe, getBusy)
}

export function useEphemerisError() {
  return useSyncExternalStore(subscribe, getError)
}

/**
 * Keeps the selected bodies' ephemerides loaded while a position route is shown; returns the
 * stop function. No large transfer before the first-visit choice; Web assets load on demand.
 * The application shell imports this module only once a position route opens.
 */
export function startEphemerisLoading(): () => void {
  {
    let requested: string | null = null
    let currentKey: string | null = null
    // Each load attempt owns an id; unmount rejects every attempt issued so far.
    const attempts = new NewestResultGate()
    let active = true
    let pendingController: AbortController | null = null
    const load = () => {
      const route = uiStore.getState().route
      if (!isOnboardingRendererReady() && route === 'explorer') return
      // Timeline, catalog, stories and evidence pages draw no ephemeris positions.
      // Defer the manifest and coefficient downloads until a positional view opens.
      if (!POSITION_ROUTES.has(route)) return
      const selection = selectionStore.getState()
      const simulation = simulationStore.getState()
      const selected = new Set([...selection.selectedIds, selection.focusedId, simulation.referenceId, simulation.comparisonReferenceId])
      if (uiStore.getState().route === 'mission') {
        const mission = missionStore.getState()
        selected.add(mission.departureId)
        selected.add(mission.arrivalId)
      }
      const bodies = [...selected].flatMap(id => {
        if (!id) return []
        const body = Object.hasOwn(selection.catalogBodies, id) ? selection.catalogBodies[id] : builtInById.get(id)
        return body ? [body] : []
      })
      const ids = SEGMENTED_WEB ? [] : kernelFilesForBodies(bodies)
      const julianDay = simulationClock.getJulianDay()
      const key = SEGMENTED_WEB ? approximationRequestKey(bodies, julianDay) : JSON.stringify(ids)
      if (requested === key) return
      if (currentKey !== key) {
        pendingController?.abort()
        pendingController = null
        currentKey = key
      }
      requested = key
      const attempt = attempts.next()
      const controller = new AbortController()
      pendingController = controller
      // URL restoration can change the scene while its manifest is loading.
      // Re-read the selected bodies afterwards, rather than downloading the
      // initial default scene that the user never requested.
      // Clock/store updates cannot turn a persistent failure into a busy retry
      // loop: three backed-off retries, stopped by a new scene or unmount.
      // Manual loading remains available afterwards.
      const operation = retry(async () => {
        if (!SEGMENTED_WEB) await ensureKernelFiles(ids, controller.signal)
        else if (getApproximationManifest()) await ensureApproximation(bodies, julianDay, julianDay, controller.signal)
        else await loadApproximationManifest()
      }, {
        attempts: 4, signal: controller.signal, delayMs: (_error, retryIndex) => 1000 * 2 ** retryIndex,
        retryIf: () => active && attempts.isLatest(attempt),
      })
      void operation.then(() => {
        if (SEGMENTED_WEB && active && attempts.isLatest(attempt) && !controller.signal.aborted) load()
      }).catch(() => {
        // The last failure stays in the store snapshot.
      }).finally(() => {
        if (pendingController === controller) pendingController = null
      })
    }
    load()
    const unsubscribe = [selectionStore.subscribe(load), simulationStore.subscribe(load), uiStore.subscribe(load), missionStore.subscribe(load)]
    if (SEGMENTED_WEB) unsubscribe.push(simulationClock.subscribe(load))
    window.addEventListener(ONBOARDING_RENDER_READY_EVENT, load)
    return () => {
      active = false
      attempts.cancel()
      pendingController?.abort()
      pendingController = null
      unsubscribe.forEach((fn) => fn())
      window.removeEventListener(ONBOARDING_RENDER_READY_EVENT, load)
    }
  }
}
