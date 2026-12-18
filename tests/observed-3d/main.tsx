// Isolated TrajectoryCanvas3D fixture: the real canvas, Solar's real body registry and the offline JPL SPK kernels in
// public/data/ephemerides (non-segmented transport, no backend). One synthetic body is clearly marked: Mimas (naif:601)
// is not in Solar's registry, so it is placed at a fixed stated offset from Saturn only to exercise the catalog-radius
// supplement; its position is not an ephemeris result.
import '@dajiaohuang/orbcraft/styles/tokens.css'
import '@dajiaohuang/orbcraft/styles/base.css'
import '@dajiaohuang/orbcraft/styles/components.css'
import '@dajiaohuang/orbcraft/styles/ui.css'
import '../../src/index.css'
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nProvider } from '../../src/i18n/provider'
import { uiActions } from '../../src/state/ui-store'
import { selectionActions } from '../../src/state/selection-store'
import { majorBodiesWithPhysicalData } from '../../src/app/bodyRegistry'
import { TrajectoryCanvas3D } from '../../src/components/TrajectoryCanvas3D'
import { ensureKernelFiles, kernelFilesForBodies, kernelCoverage } from '../../src/engine/ephemeris/kernelStore'
import { buildCurrentPositions } from '../../src/lib/trajectory'
import { concatCurrentPositions, CurrentPositions, packedCurrentPositions } from '../../src/lib/currentPositions'
import type { CelestialBody, RenderQuality } from '../../src/types'
import type { PlanetSurfaceMode } from '../../src/lib/planetSurface3d'

import { bodyPositionOrNull, createBodyPositionResolver, subtractVector3 } from '../../src/lib/ephemeris'
import * as THREE from 'three'
import { definePlanet } from '@dajiaohuang/orbcraft'
import { PlanetObject } from '@dajiaohuang/orbcraft/three/planet'
import { createGlobeLighting } from '../../src/lib/observedLight'
import { sceneFromEcliptic } from '../../src/lib/sceneFrame3d'
;(window as unknown as { __bench: unknown }).__bench = { THREE, definePlanet, PlanetObject, createGlobeLighting }

const JD = 2461391.5 // 2026-12-17 00:00 UTC
const MIMAS: CelestialBody = { id: 'naif:601', naifId: 601, name: 'Mimas (fixture)', kind: 'moon', color: '#c8c8c8', size: 1.6, source: 'custom', parentId: 'saturn' }
const MIMAS_OFFSET_AU = [185_539 / 149_597_870.7, 0, 0] // stated, synthetic: Saturn + semi-major axis along +x
const bodiesById = new Map<string, CelestialBody>([...majorBodiesWithPhysicalData, MIMAS].map(b => [b.id, b]))

export type FxConfig = {
  reference: string
  others: string[]
  observed?: string[] | null // null → let the canvas default (focused + reference)
  focus?: string | null
  zoom: number
  quality: RenderQuality
  surface: PlanetSurfaceMode
  lang: 'en' | 'zh'
  reset: number
  jd: number
  sun: boolean
}
const query = new URLSearchParams(location.search)
const initial: FxConfig = {
  jd: Number(query.get('jd') ?? JD), sun: query.get('sun') === '1',
  reference: query.get('reference') ?? 'mars', others: (query.get('others') ?? '').split(',').filter(Boolean),
  observed: query.has('observed') ? query.get('observed')!.split(',').filter(Boolean) : null,
  zoom: Number(query.get('zoom') ?? 1), quality: (query.get('quality') ?? 'auto') as RenderQuality,
  surface: (query.get('surface') ?? 'orbcraft') as PlanetSurfaceMode, lang: query.get('lang') === 'zh' ? 'zh' : 'en', reset: 0,
}
type V3 = { x: number; y: number; z: number }
declare global { interface Window { __fx: { set(patch: Partial<FxConfig>): void; config(): FxConfig; ephemeris(): unknown; sun(): V3|null; sunScene(): V3|null; positions(): Record<string,[number,number,number]>; ready: boolean } } }

let setExternal: (patch: Partial<FxConfig>) => void = () => undefined
let current = initial
let ephemerisReport: unknown = null
let lastSun: V3 | null = null, lastPositions: Record<string, [number, number, number]> = {}
// The Sun's scene position goes through the canvas's own ECLIPJ2000 → scene rotation, never a copy of it.
const toScene = (v: V3 | null) => { if (!v) return null; const [x, y, z] = sceneFromEcliptic([v.x, v.y, v.z]); return { x, y, z } }
window.__fx = { sun: () => lastSun, sunScene: () => toScene(lastSun), positions: () => lastPositions, set: patch => setExternal(patch), config: () => current, ephemeris: () => ephemerisReport, ready: false }

export function Fixture() {
  const [config, setConfig] = useState(initial)
  const [revision, setRevision] = useState(0)
  useEffect(() => { setExternal = patch => setConfig(previous => ({ ...previous, ...patch })) }, [])
  useEffect(() => { current = config; uiActions.setLanguage(config.lang) }, [config])
  useEffect(() => { if (config.focus !== undefined) selectionActions.focus(config.focus) }, [config.focus])
  const realIds = useMemo(() => [config.reference, ...config.others].filter(id => id !== MIMAS.id), [config.reference, config.others])
  useEffect(() => {
    const controller = new AbortController()
    const bodies = realIds.map(id => bodiesById.get(id)!).filter(Boolean)
    const ids = kernelFilesForBodies(config.sun ? [...bodies, bodiesById.get('sun')!] : bodies)
    const started = performance.now()
    void ensureKernelFiles(ids, controller.signal).then(() => {
      if (controller.signal.aborted) return
      ephemerisReport = { kernels: ids, ms: Math.round(performance.now() - started), coverage: bodies.map(b => ({ id: b.id, ...kernelCoverage(b, initial.jd) })) }
      setRevision(r => r + 1)
    }, (error: unknown) => { if (controller.signal.aborted) return
      ephemerisReport = { kernels: ids, error: String(error) }; setRevision(r => r + 1) })
    return () => controller.abort()
  }, [realIds, config.sun])
  const frame = useMemo(() => {
    void revision
    if (!ephemerisReport) return null
    const bodies = realIds.map(id => bodiesById.get(id)!).filter(Boolean)
    const real = buildCurrentPositions({ bodies, bodiesById, referenceId: config.reference === MIMAS.id ? 'saturn' : config.reference, julianDay: config.jd })
    let positions = real.currentPositions
    if (config.reference === MIMAS.id || config.others.includes(MIMAS.id)) {
      const saturn = positions.indexOf('saturn')
      const base = saturn >= 0 ? [0, 1, 2].map(a => positions.coordinateAt(saturn, a)) : [0, 0, 0]
      const mimas = packedCurrentPositions([MIMAS], new Float64Array(base.map((v, a) => v + MIMAS_OFFSET_AU[a])))
      positions = concatCurrentPositions(positions, mimas)
      if (config.reference === MIMAS.id) {
        // The canvas puts the reference body at the origin: re-centre the frame on the (synthetic) Mimas position.
        const centre = [0, 1, 2].map(a => base[a] + MIMAS_OFFSET_AU[a])
        const shifted = positions
        positions = new CurrentPositions(shifted.length, i => shifted.bodyAt(i), (i, a) => shifted.coordinateAt(i, a) - centre[a])
      }
    }
    const resolve = createBodyPositionResolver(bodiesById, config.jd)
    const sun = bodyPositionOrNull(resolve, 'sun'), reference = bodyPositionOrNull(resolve, config.reference)
    const sunPosition = config.sun && sun && reference ? subtractVector3(sun, reference) : null
    return { positions, sunPosition, missing: real.missingBodyIds }
  }, [config.others, config.reference, config.sun, config.jd, realIds, revision])
  const token = useMemo(() => ({ reference: config.reference, others: config.others.join() }), [config.reference, config.others])
  useEffect(() => {
    window.__fx.ready = frame !== null
    lastSun = frame?.sunPosition ?? null
    const positions = frame?.positions
    lastPositions = !positions ? {} : Object.fromEntries(Array.from({ length: positions.length }, (_, i) =>
      [positions.bodyAt(i).id, [0, 1, 2].map(a => positions.coordinateAt(i, a)) as [number, number, number]]))
  }, [frame])
  const reference = bodiesById.get(config.reference)!
  const detail = [config.reference, ...config.others]
  return <div id="stage">
    {frame && <TrajectoryCanvas3D referenceBody={reference} trajectories={[]} currentPositions={frame.positions} julianDay={config.jd} sunPosition={frame.sunPosition}
      stateFitToken={token} detailBodyIds={detail} planetSurface={config.surface} renderQuality={config.quality}
      observedBodyIds={config.observed ?? undefined} zoomLevel={config.zoom} resetViewKey={config.reset} pixelRatioLimit={1}
      ariaLabel="fixture 3D" fallbackLabel="WebGL unavailable" />}
    <div id="fx-status" data-testid="fx-status">{JSON.stringify({ ...config, positioned: frame?.positions.length ?? 0, missing: frame?.missing ?? null })}</div>
  </div>
}
createRoot(document.getElementById('root')!).render(<I18nProvider><Fixture /></I18nProvider>)
