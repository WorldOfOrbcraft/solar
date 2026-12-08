import { useSyncExternalStore } from 'react'
import { simulationClock } from './SimulationClock'

const serverSnapshot = simulationClock.getSnapshot()

export function useSimulationClock() {
  return useSyncExternalStore(
    simulationClock.subscribe,
    simulationClock.getSnapshot,
    () => serverSnapshot,
  )
}
