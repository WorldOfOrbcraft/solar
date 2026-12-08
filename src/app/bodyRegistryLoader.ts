import { useEffect, useState } from 'react'

type BodyRegistryModule = typeof import('./bodyRegistry')

// The body registry (majorBodies with the ephemeris fallback and satellite identity tables)
// is a large chunk that only position routes, search and the inspector need. Everything in the
// application shell reaches it through this loader, so other first screens do not wait for it.
let loaded: BodyRegistryModule | undefined
let pending: Promise<BodyRegistryModule> | undefined

export function loadBodyRegistry(): Promise<BodyRegistryModule> {
  pending ??= import('./bodyRegistry').then(module => (loaded = module), (error: unknown) => { pending = undefined; throw error })
  return pending
}

export const loadedBodyRegistry = (): BodyRegistryModule | undefined => loaded

/** The registry once loaded; `enabled` starts the load. */
export function useLoadedBodyRegistry(enabled: boolean): BodyRegistryModule | undefined {
  const [module, setModule] = useState(loaded)
  useEffect(() => {
    if (!enabled || module) return
    let active = true
    loadBodyRegistry().then(next => { if (active) setModule(next) }, () => undefined)
    return () => { active = false }
  }, [enabled, module])
  return module
}
