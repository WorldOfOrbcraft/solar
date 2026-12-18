// The state behind the surface map's eclipse layer (src/features/reference/SurfaceShadow.tsx): the simulation clock,
// the body registry and the pinned PCK in, the prepared shadow (src/lib/surfaceShadow.ts) out. Nothing is loaded or
// computed while the layer is off.
import { useEffect, useMemo, useState } from 'react'
import { useSimulationClock } from '../engine/clock/useSimulationClock'
import { ensureKernelFiles } from '../engine/ephemeris/kernelStore'
import { utcJulianDayToEt } from '../engine/ephemeris/timeScales'
import { useBodyRegistry } from '../app/bodyRegistry'
import { bodyDisplayName } from './bodyNames'
import type { AttitudeModels } from './observedAttitudeModels'
import { prepareShadow, shadowShape, type PreparedShadow } from './surfaceShadow'
import { missingKernelFiles, shadowSourceAt, type ShadowSource } from './surfaceShadowSource'
import type { CitedEllipsoid } from '../features/reference/SurfaceMap'

export type SurfaceShadowState = {
  status: 'off' | 'pending' | 'ready' | 'unavailable' | 'failed'
  source: ShadowSource | null
  prepared: PreparedShadow | null
  /** Bodies that could shade this one but have no ephemeris state now (their shadows are not drawn). */
  missing: string[]
  loadMissing: (() => void) | null
  loading: boolean
  /** A body's display name in the page's language. */
  name: (id: string) => string
}

let attitude: Promise<AttitudeModels> | null = null
const loadAttitude = () => attitude ??= import('./observedAttitudeModels').then(module => module.loadAttitudeModels())
  .catch(error => { attitude = null; throw error })

/** The shadows of one body at the simulation time; does nothing (and loads nothing) while `enabled` is false. */
export function useSurfaceShadow({ bodyId, enabled, ellipsoid, sphereKm, zh }: { bodyId: string; enabled: boolean; ellipsoid: CitedEllipsoid | null; sphereKm: number | null; zh: boolean }): SurfaceShadowState {
  const clock = useSimulationClock()
  const { bodiesById, ephemerisRevision } = useBodyRegistry()
  const [models, setModels] = useState<AttitudeModels | 'failed' | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!enabled || models) return
    let cancelled = false
    loadAttitude().then(loaded => { if (!cancelled) setModels(loaded) }, () => { if (!cancelled) setModels('failed') })
    return () => { cancelled = true }
  }, [enabled, models])

  const jd = clock.julianDay
  const source = useMemo(() => {
    void ephemerisRevision
    if (!enabled || !models || models === 'failed') return null
    const receiver = bodiesById.get(bodyId)
    let et = NaN
    try { et = utcJulianDayToEt(jd) } catch { /* outside the supported civil-time range: no attitude */ }
    const rotation = receiver && Number.isFinite(et) ? models.j2000ToBodyFixed(bodyId, receiver.naifId, et) : null
    return shadowSourceAt(bodyId, jd, bodiesById, rotation)
  }, [enabled, models, bodiesById, bodyId, jd, ephemerisRevision])

  const shapeKey = ellipsoid ? `${ellipsoid.a}/${ellipsoid.b}/${ellipsoid.c}/${ellipsoid.latitude}` : `${sphereKm}`
  // shapeKey stands for the ellipsoid's radii and latitude kind.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shape = useMemo(() => source?.status === 'ready' ? shadowShape(bodyId, sphereKm ?? source.geometry.receiverRadiusKm, ellipsoid) : null, [bodyId, shapeKey, source?.status, sphereKm])
  const prepared = useMemo(() => {
    if (source?.status !== 'ready' || !shape) return null
    try { return prepareShadow(source.geometry, shape) } catch { return null }
  }, [source, shape])

  const missing = source?.missing ?? []
  const missingKey = missing.join(',')
  const loadMissing = useMemo(() => {
    if (!missingKey) return null
    const files = missingKernelFiles(missingKey.split(','), bodiesById)
    if (!files.length) return null
    return () => {
      setLoading(true)
      void ensureKernelFiles(files).catch(() => undefined).finally(() => setLoading(false))
    }
  }, [missingKey, bodiesById])

  const name = (id: string) => { const body = bodiesById.get(id); return body ? bodyDisplayName(body, zh ? 'zh' : 'en') : id }
  if (!enabled) return { status: 'off', source: null, prepared: null, missing: [], loadMissing: null, loading: false, name }
  if (models === 'failed') return { status: 'failed', source: null, prepared: null, missing: [], loadMissing: null, loading, name }
  if (!source) return { status: 'pending', source: null, prepared: null, missing: [], loadMissing: null, loading, name }
  if (source.status !== 'ready' || !prepared) return { status: 'unavailable', source, prepared: null, missing, loadMissing, loading, name }
  return { status: 'ready', source, prepared, missing, loadMissing, loading, name }
}
