import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { createPlanetRings, useShoulderToneMapping as applyShoulderToneMapping } from '@dajiaohuang/orbcraft/three/planet'
import { saturnRingProfile } from '@dajiaohuang/orbcraft/solar/surface'
import { mountViewport, observeContextLoss } from '@dajiaohuang/orbcraft/view'
import { memoLastReuse } from '@dajiaohuang/orbcraft/data/cache'
import { frameLoop } from '@dajiaohuang/orbcraft/data/concurrency'
import { ScreenPointIndex } from '../lib/screenPointIndex'
import { CooperativeScreenPicker } from '../lib/cooperativeScreenPicker'
import { catalogFramingRadius } from '../lib/catalogScenePresentation'
import { usePointPickGesture } from '../hooks/usePointPickGesture'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { PREPARE_CANVAS_CAPTURE_EVENT } from '../lib/canvasCapture'
import { cameraDistanceForFit, cameraRangeForFit, clamp3dZoom, sceneFramingForRadius } from '../lib/camera3d'
import type { LagrangePoint } from '../lib/lagrange'
import { createCatalogPointMaterial, createTrajectoryScene, updateTrajectoryLineGeometry } from '../lib/trajectoryScene3d'
import { updateCurrentPointGeometry, updateCatalogPointGeometry } from '../lib/pointGeometry3d'
import type { AsteroidRecord, CelestialBody, RenderedBodyPosition, RenderQuality, TrajectorySample, Vector3 } from '../types'
import type { CurrentPositions } from '../lib/currentPositions'
import { simulationClock } from '../engine/clock/SimulationClock'
import { SEGMENTED_WEB } from '../lib/webExecution'
import { updateBodyMarkerInstances } from '../lib/bodyMarkerInstances3d'
import { updateTrailBatch } from '../lib/trailBatches3d'
import { createGasRenderer, type GasPlanet, type GasRenderer } from '@dajiaohuang/orbcraft/procedural'
import { createPlanetSurface, observedElevationDisplayWidth, observedSurfaceTarget, surfaceQualityBudget, wantsObservedGlobe, type PlanetSurfaceMode } from '../lib/planetSurface3d'
import { createObservedShadow, type ShadowLightTime } from '../lib/observedShadow'
import { shadowLightTimeOffsets } from '../lib/surfaceShadowSource'
import { useBodyRegistry } from '../app/bodyRegistry'
import { createGlobeLighting, type GlobeLighting } from '../lib/observedLight'
import { sceneFromEcliptic, writeSceneFromEcliptic } from '../lib/sceneFrame3d'
import { canCarryObservedSurface, loadObservedCatalog, observedCatalogFailure, observedGlobeRadius } from '../lib/observedBodies'
import { apparentDiameterPixels, observedBudget } from '../lib/observedSurface'
import { createObservedSurfaceManager, type ObservedState, type ObservedSurfaceManager } from '../lib/observedSurfaceLoader'
import { observedPackLoader, observedPackUrl } from '../lib/observedSurfaceReader'
import { selectionStore } from '../state/selection-store'
import { ObservedSurfaceNotice } from './ObservedSurfaceNotice'
import { createProgramGate } from '../lib/programGate3d'

type Props = {
  referenceBody: CelestialBody
  trajectories: TrajectorySample[]
  currentPositions: CurrentPositions
  livePositions?: (julianDay: number) => CurrentPositions
  julianDay?: number
  sunPosition?: Vector3 | null
  liveSunPosition?: (julianDay: number) => Vector3 | null
  stateFitToken: object
  stateFitRadius?: number
  detailBodyIds?: string[]
  onReferenceChange?: (bodyId: string) => void
  onBodySelect?: (bodyId: string) => void
  onHover?: (body: CelestialBody | null, distance: number, x: number, y: number) => void
  lagrangePoints?: { body: CelestialBody; points: LagrangePoint[] }[]
  showEcliptic?: boolean
  showSaturnRings?: boolean
  showGlow?: boolean
  ariaLabel?: string
  fallbackLabel?: string
  onUnavailable?: () => void
  catalogAppearance?: Uint8Array
  onCatalogSelect?: (ordinal: number) => void
  catalogRecords?: AsteroidRecord[]
  catalogPositions3D?: Float64Array
  catalogDrawCount?: number
  catalogOrigin?: Vector3
  catalogFitKey?: string
  continuous?: boolean
  pixelRatioLimit?: number
  planetSurface?: PlanetSurfaceMode
  /** Bodies whose measured global image and elevation are read as they are zoomed into; the reference and the focused body by default. */
  observedBodyIds?: readonly string[]
  renderQuality?: RenderQuality
  onFrameDuration?: (durationMs: number) => void
  zoomLevel?: number
  resetViewKey?: number
}

type SceneResources = {
  invalidate: () => void
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  camera: THREE.PerspectiveCamera
  viewport: ReturnType<typeof mountViewport> | null
  controls: OrbitControls
  bodyGeometry: THREE.SphereGeometry
  bodyMeshes: Map<string, THREE.Mesh>
  bodySurfaces: Map<string, NonNullable<ReturnType<typeof createPlanetSurface>>>
  /** Measured-surface reader; recreated with the render quality that bounds it. Bound bodies by id. */
  observed: ObservedSurfaceManager | null
  observedQuality: RenderQuality | null
  observedBound: Map<string, CelestialBody>
  observedChanged: () => void
  gasRenderer: GasRenderer | null
  visibleGas: GasPlanet[]
  sunPosition: THREE.Vector3 | null
  /** Sunlight, IAU turn and mesh resolution of the Orbcraft globes, updated each draw. */
  globeLight: GlobeLighting
  shadow: ReturnType<typeof createObservedShadow>
  /** Light-time offsets of the Sun and the shadow candidates (the 2D map's states); replaced when ephemerides change. */
  shadowLightTime: ShadowLightTime | undefined
  surfaceEpoch: number
  bodyInstances: THREE.InstancedMesh | null
  trajectoryLines: Map<string, THREE.LineSegments>
  trailBatches: [THREE.LineSegments, THREE.LineSegments] | null
  trailSources: TrajectorySample[]
  auxiliaryGroup: THREE.Group
  lagrangeGeometry: THREE.SphereGeometry
  lagrangeMeshes: Map<string, THREE.Mesh>
  rings: ReturnType<typeof createPlanetRings>
  ringScene: THREE.Scene
  saturnRing: THREE.Mesh
  ringSun: THREE.Vector3
  eclipticGroup: THREE.Group
  glow: THREE.Sprite
  glowTexture: THREE.Texture
  catalogPoints: THREE.Points
  currentPoints: THREE.Points
  pointOrdinalStorage: Uint32Array
  pointBodyOrdinals: Uint32Array
  pointBodies: CelestialBody[]
  pointPartitionKey: object | null
  pointDetailedIds: Set<string>
  pointBodyPositions: Map<string, RenderedBodyPosition>
  pointBodyPositionOrdinals: Map<string, number>
  bodyScale: number
  fitDistance: number
  contentRadius: number
  nearestRadius: number
  grid: THREE.PolarGridHelper
}

const EMPTY_CATALOG_RECORDS: AsteroidRecord[] = []
const EMPTY_CATALOG_POSITIONS = new Float64Array()
const HELIOCENTRIC_ORIGIN = { x: 0, y: 0, z: 0 }

function radiusFor(body: CelestialBody) {
  const base = body.kind === 'star' ? 0.12 : body.kind === 'planet' ? 0.075 : body.kind === 'moon' ? 0.042 : 0.032
  if (body.absoluteMagnitude === undefined) return base
  return base * Math.max(0.65, Math.min(2.6, 1 + (15 - body.absoluteMagnitude) * 0.1))
}

// ECLIPJ2000 → scene through the one shared rotation (lib/sceneFrame3d); the buffer writers use the same function.
function toThree(position: { x: number; y: number; z: number }) {
  return new THREE.Vector3(...sceneFromEcliptic([position.x, position.y, position.z]))
}
const sceneScratch = new Float64Array(3)
function setScene(target: THREE.Vector3, x: number, y: number, z: number) {
  return target.fromArray(writeSceneFromEcliptic(sceneScratch, 0, x, y, z))
}

// The annulus is defined in the body's XY plane, with its normal toward IAU north.
// Do not guess an inclination before the signed orientation model is available.
function updateSaturnRing(resources: SceneResources) {
  const ring = resources.saturnRing, saturn = resources.bodyMeshes.get('saturn')
  const turn = ring.userData.wanted && saturn?.visible
    ? resources.globeLight.bodyFixedTurn('saturn', saturn.userData.naifId as number | undefined ?? 699, resources.surfaceEpoch) : null
  ring.visible = !!turn
  const globe = turn ? observedSurfaceTarget(resources.bodySurfaces.get('saturn')) : undefined
  resources.rings.castOn(globe)
  if (!turn || !saturn) return
  ring.position.copy(saturn.position)
  ring.scale.copy(saturn.scale)
  ring.quaternion.set(...turn)
  resources.rings.setSun(resources.sunPosition ? resources.ringSun.subVectors(resources.sunPosition, ring.position) : null)
}

const MAX_OBSERVED_BODIES = 3

function disposeObserved(resources: SceneResources) {
  resources.observed?.dispose()
  resources.observed = null
  resources.observedQuality = null
  resources.observedBound.clear()
  resources.observedChanged()
}

function observedDevice(resources: SceneResources) {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return { maxTextureSize: resources.renderer.capabilities.maxTextureSize, deviceMemoryGiB: typeof memory === 'number' ? memory : undefined }
}

// One manager for the whole watch. A quality change moves its limits (and its reader, for another cache budget) in place:
// the levels shown are handed to the surfaces the new tier builds, so nothing is read again or falls back to 512.
function ensureObserved(resources: SceneResources, quality: RenderQuality) {
  if (resources.observed) {
    if (resources.observedQuality !== quality) {
      resources.observed.setBudget(observedBudget(quality, observedDevice(resources)), { elevationDisplayWidth: observedElevationDisplayWidth(quality) })
      resources.observedQuality = quality
    }
    return resources.observed
  }
  const manager = createObservedSurfaceManager({
    quality,
    device: observedDevice(resources),
    loadPack: observedPackLoader(observedPackUrl(import.meta.env.BASE_URL)),
    pixelRatio: () => resources.renderer.getPixelRatio(),
    elevationDisplayWidth: observedElevationDisplayWidth(quality),
    onApplied: () => resources.invalidate(),
  })
  manager.subscribe(() => resources.observedChanged())
  resources.observed = manager
  resources.observedQuality = quality
  return manager
}

const observedCenter = new THREE.Vector3()
// The on-screen diameter of each watched body drives which level is read; a body off screen asks for nothing.
function updateObservedViews(resources: SceneResources) {
  const manager = resources.observed
  if (!manager || resources.observedBound.size === 0) return
  const height = resources.renderer.domElement.clientHeight
  const { camera } = resources
  camera.updateMatrixWorld()
  for (const id of resources.observedBound.keys()) {
    const mesh = resources.bodyMeshes.get(id)
    let pixels = 0
    if (mesh?.visible && height > 0) {
      observedCenter.copy(mesh.position).project(camera)
      if (observedCenter.z < 1 && Math.abs(observedCenter.x) < 1.5 && Math.abs(observedCenter.y) < 1.5) {
        pixels = apparentDiameterPixels(mesh.scale.x, camera.position.distanceTo(mesh.position), camera.fov, height)
      }
    }
    manager.setView(id, pixels)
  }
}

// Every Orbcraft globe of a visible body: the real Sun direction (scene positions → ECLIPJ2000 → IAU body-fixed at the
// displayed epoch) and segments for its size on screen. Cached per globe; a still scene recomputes nothing.
function updateGlobeLight(resources: SceneResources) {
  const height = resources.renderer.domElement.height
  for (const [id, surface] of resources.bodySurfaces) {
    const marker = resources.bodyMeshes.get(id)
    if (!marker?.visible) continue
    // An illustrative gas giant takes no light from here, but its bands follow its real IAU pole.
    if (surface.kind === 'gas') resources.globeLight.orient(surface.object, id, marker.userData.naifId as number | undefined, resources.surfaceEpoch)
    if (surface.kind !== 'surface') continue
    const lighting = resources.globeLight.update({
      id, naifId: marker.userData.naifId as number | undefined, globe: surface.object, marker,
      quality: surface.quality, base: surfaceQualityBudget(surface.quality),
    }, resources.sunPosition, resources.surfaceEpoch, resources.camera, height)
    if (lighting.photometry === 'solar' || surface.object.userData.observedEclipse) {
      resources.shadow(surface.object, marker, lighting.photometry === 'solar' ? resources.sunPosition : null, resources.bodyMeshes,
        resources.surfaceEpoch, resources.shadowLightTime)
    }
  }
}

function removeSurface(resources: SceneResources, id: string) {
  if (resources.observedBound.delete(id)) resources.observed?.unbind(id, { clear: false })
  const surface = resources.bodySurfaces.get(id)
  if (!surface) return
  if (surface.kind === 'gas') resources.gasRenderer?.release(surface.object)
  surface.object.removeFromParent()
  surface.object.dispose()
  resources.bodySurfaces.delete(id)
}

function applySceneFraming(resources: SceneResources) {
  const framing = sceneFramingForRadius(resources.contentRadius, resources.camera.aspect, resources.nearestRadius)
  resources.fitDistance = framing.fitDistance
  resources.bodyScale = framing.bodyScale
  for (const mesh of resources.bodyMeshes.values()) mesh.scale.setScalar(mesh.userData.markerRadius * framing.bodyScale)
  for (const mesh of resources.lagrangeMeshes.values()) mesh.scale.setScalar(framing.bodyScale)
  resources.glow.scale.setScalar(0.9 * framing.bodyScale)
  resources.grid.scale.setScalar(framing.auxiliaryScale)
  resources.eclipticGroup.scale.setScalar(framing.auxiliaryScale)
  const range = cameraRangeForFit(framing.fitDistance, resources.contentRadius)
  resources.camera.near = range.near
  resources.camera.far = range.far
  resources.controls.minDistance = range.minDistance
  resources.controls.maxDistance = range.maxDistance
  resources.camera.updateProjectionMatrix()
}

function resetCameraToFit(resources: SceneResources, zoom: number) {
  const distance = Math.max(resources.controls.minDistance, cameraDistanceForFit(resources.fitDistance, zoom))
  resources.camera.position.set(0.16, 0.48, 1).setLength(distance)
  resources.controls.target.set(0, 0, 0)
  resources.controls.update()
}

function disposeObject(object: THREE.Object3D) {
  if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.LineSegments || object instanceof THREE.Points) {
    object.geometry.dispose()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) material.dispose()
  }
}

function createGlowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 96
  const context = canvas.getContext('2d')
  if (context) {
    const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48)
    gradient.addColorStop(0, 'rgba(255,240,170,1)')
    gradient.addColorStop(0.18, 'rgba(255,190,72,.75)')
    gradient.addColorStop(0.55, 'rgba(255,121,30,.13)')
    gradient.addColorStop(1, 'rgba(255,80,0,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 96, 96)
  }
  return new THREE.CanvasTexture(canvas)
}

export function TrajectoryCanvas3D({
  referenceBody,
  trajectories,
  currentPositions,
  livePositions,
  julianDay = simulationClock.getJulianDay(),
  sunPosition = null,
  liveSunPosition,
  stateFitToken,
  stateFitRadius,
  detailBodyIds,
  onReferenceChange,
  onBodySelect,
  onHover,
  lagrangePoints,
  showEcliptic = true,
  showSaturnRings = true,
  showGlow = true,
  ariaLabel = 'Interactive three-dimensional Solar System trajectory view',
  fallbackLabel = 'Three-dimensional WebGL rendering is unavailable.',
  onUnavailable,
  catalogAppearance,
  onCatalogSelect,
  catalogRecords = EMPTY_CATALOG_RECORDS,
  catalogPositions3D = EMPTY_CATALOG_POSITIONS,
  catalogDrawCount = 0,
  catalogOrigin = HELIOCENTRIC_ORIGIN,
  catalogFitKey = '',
  continuous = false,
  pixelRatioLimit = 1.75,
  planetSurface = 'marker',
  observedBodyIds,
  renderQuality = 'auto',
  onFrameDuration,
  zoomLevel = 1,
  resetViewKey = 0,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const resourcesRef = useRef<SceneResources | null>(null)
  const pixelRatioLimitRef = useRef(pixelRatioLimit)
  // The visible bulk-point membership and style depend on scene identity,
  // detail exclusions and count, not on the positions' epoch identity.
  const pointColorKey = useMemo(() => ({ stateFitToken, detailBodyIds, count: currentPositions.length, referenceBody }),
    [currentPositions.length, detailBodyIds, referenceBody, stateFitToken])
  const pointPositionKey = useMemo(() => ({ source: currentPositions, membership: pointColorKey }),
    [currentPositions, pointColorKey])
  const catalogPositionKey = useMemo(() => ({ source: catalogPositions3D, x: catalogOrigin.x, y: catalogOrigin.y, z: catalogOrigin.z }),
    [catalogPositions3D, catalogOrigin.x, catalogOrigin.y, catalogOrigin.z])
  const raycasterRef = useRef(new THREE.Raycaster())
  // Rebuilt when the drawn points, viewport or camera change; an index of the
  // same size and capacity is cleared and refilled instead of reallocated.
  const [pickingIndex] = useState(() => memoLastReuse((previous: ScreenPointIndex | undefined, _key: string,
    positions: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, width: number, height: number, count: number, camera: THREE.Camera) => {
    let index: ScreenPointIndex
    if (previous && previous.width === width && previous.height === height && previous.count === count) {
      index = previous
      index.clear()
    } else index = new ScreenPointIndex(width, height, count)
    const projected = new THREE.Vector3()
    for (let ordinal = 0; ordinal < count; ordinal++) {
      projected.fromBufferAttribute(positions, ordinal).project(camera)
      if (projected.z < -1 || projected.z > 1) continue
      index.add(ordinal, (projected.x + 1) * width / 2, (1 - projected.y) * height / 2)
    }
    return index
  }))
  const [catalogPicker] = useState(() => new CooperativeScreenPicker())
  const pickGesture = usePointPickGesture()
  useEffect(() => () => catalogPicker.cancel(), [catalogPicker])
  useEffect(() => { catalogPicker.cancel() }, [catalogPicker, catalogPositions3D, catalogDrawCount, catalogOrigin.x, catalogOrigin.y, catalogOrigin.z])
  const positionsRef = useRef(currentPositions)
  const lastTouchTapRef = useRef<{ bodyId: string; timestamp: number } | null>(null)
  const touchGestureRef = useRef<{ pointerId: number; startX: number; startY: number; moved: boolean } | null>(null)
  const activeTouchPointersRef = useRef(new Set<number>())
  const fitKeyRef = useRef('')
  const stateFitTokenRef = useRef<object | undefined>(undefined)
  // Bodies framed by the last automatic fit, and whether the camera has been
  // turned or zoomed by hand since. Positions that resolve after the fit (an
  // ephemeris chunk arriving after mount) refit only an untouched camera.
  const fittedBodyIdsRef = useRef<ReadonlySet<string>>(new Set())
  const cameraMovedRef = useRef(false)
  const appliedZoomRef = useRef(clamp3dZoom(zoomLevel))
  const appliedResetKeyRef = useRef(resetViewKey)
  const onUnavailableRef = useRef(onUnavailable)
  const fallbackLabelRef = useRef(fallbackLabel)
  const [unavailable, setUnavailable] = useState<string | null>(null)
  // Bodies that read their measured surface: the reference and the focused body unless the owner names them.
  const focusedBodyId = selectionStore.useStore(state => state.focusedId)
  const observedKey = (observedBodyIds ?? [focusedBodyId, referenceBody.id]).filter((id, index, ids): id is string => !!id && ids.indexOf(id) === index)
    .slice(0, MAX_OBSERVED_BODIES).join('|')
  const observedIdsRef = useRef<readonly string[]>([])
  // Eclipse light time from the same resolver and candidates as the 2D surface map (src/lib/surfaceShadowSource.ts).
  const { bodiesById, ephemerisRevision } = useBodyRegistry()
  const shadowLightTime = useMemo<ShadowLightTime>(() => {
    void ephemerisRevision
    return (receiverId, epoch) => shadowLightTimeOffsets(receiverId, epoch, bodiesById)
  }, [bodiesById, ephemerisRevision])
  const shadowLightTimeRef = useRef(shadowLightTime)
  useEffect(() => {
    shadowLightTimeRef.current = shadowLightTime
    const resources = resourcesRef.current
    if (resources && resources.shadowLightTime !== shadowLightTime) { resources.shadowLightTime = shadowLightTime; resources.invalidate() }
  }, [shadowLightTime])
  useEffect(() => { observedIdsRef.current = observedKey ? observedKey.split('|') : [] }, [observedKey])
  const [observed, setObserved] = useState<{ state: ObservedState; body: CelestialBody } | null>(null)
  // Bumped when the shared catalog has loaded, so that a watched body Solar has no radius for gets its globe.
  const [catalogRevision, setCatalogRevision] = useState(0)
  // The notice describes the first watched body (focus first) that has something to say.
  const publishObserved = useCallback(() => {
    const resources = resourcesRef.current
    let next: { state: ObservedState; body: CelestialBody } | null = null
    if (resources?.observed) {
      for (const id of observedIdsRef.current) {
        const body = resources.observedBound.get(id)
        const state = resources.observed.state(id)
        if (body && state && state.status !== 'pending' && state.status !== 'unavailable') { next = { state, body }; break }
      }
    }
    setObserved(previous => previous?.state === next?.state && previous?.body === next?.body ? previous : next)
  }, [])
  useEffect(() => { onUnavailableRef.current = onUnavailable; fallbackLabelRef.current = fallbackLabel }, [fallbackLabel, onUnavailable])
  useEffect(() => { positionsRef.current = currentPositions }, [currentPositions])

  useEffect(() => {
    if (!livePositions) return
    // The simulation engine owns this cadence. Only coordinates are uploaded;
    // neither React, sampled histories nor the camera are rebuilt per frame.
    return simulationClock.subscribeFrames(epoch => {
      const resources = resourcesRef.current, container = containerRef.current
      if (!resources || !container || document.hidden) return
      const next = livePositions(epoch), previous = positionsRef.current
      let sameMembership = next.length === previous.length
      for (let index = 0; sameMembership && index < next.length; index++) sameMembership = next.bodyAt(index).id === previous.bodyAt(index).id
      const ordinals = sameMembership ? null : new Map(Array.from({ length: next.length }, (_, index) => [next.bodyAt(index).id, index]))
      positionsRef.current = next
      for (const [id, mesh] of resources.bodyMeshes) {
        const ordinal = ordinals ? ordinals.get(id) ?? -1 : mesh.userData.positionOrdinal as number
        mesh.userData.positionOrdinal = ordinal
        mesh.visible = ordinal >= 0 || id === referenceBody.id && (next.length > 0 || id === 'sun')
        if (ordinal >= 0) setScene(mesh.position, next.coordinateAt(ordinal, 0), next.coordinateAt(ordinal, 1), next.coordinateAt(ordinal, 2))
      }
      resources.surfaceEpoch = epoch
      if (liveSunPosition) {
        const sun = liveSunPosition(epoch)
        resources.sunPosition = sun ? setScene(resources.sunPosition ?? new THREE.Vector3(), sun.x, sun.y, sun.z) : null
      }
      let colorKey: unknown = resources.currentPoints.geometry.userData.colorKey
      if (ordinals) {
        // A missing chunk removes only affected bodies, never the whole scene.
        let count = 0
        const pointIds: string[] = []
        for (const body of resources.pointBodies) {
          const ordinal = ordinals.get(body.id)
          if (ordinal === undefined) continue
          resources.pointOrdinalStorage[count++] = ordinal
          pointIds.push(body.id)
        }
        resources.pointBodyOrdinals = resources.pointOrdinalStorage.subarray(0, count)
        colorKey = pointIds.join('\0')
      }
      resources.saturnRing.userData.wanted = showSaturnRings
      resources.currentPoints.geometry = updateCurrentPointGeometry(resources.currentPoints.geometry, next, resources.pointBodyOrdinals,
        colorKey, epoch)
      resources.currentPoints.visible = resources.pointBodyOrdinals.length > 0
      resources.invalidate()
    })
  }, [livePositions, liveSunPosition, referenceBody.id, showSaturnRings])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const scene = createTrajectoryScene()
    const camera = new THREE.PerspectiveCamera(42, container.clientWidth / Math.max(container.clientHeight, 1), 0.005, 500)
    camera.position.set(0, 4.2, 7.5)
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    } catch (error) {
      const failureFrame = window.requestAnimationFrame(() => {
        setUnavailable(error instanceof Error ? error.message : fallbackLabelRef.current)
        onUnavailableRef.current?.()
      })
      return () => window.cancelAnimationFrame(failureFrame)
    }
    renderer.setPixelRatio(1)
    renderer.setSize(container.clientWidth, container.clientHeight)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    // Orbcraft's shoulder curve (docs/observed-light.md): identity up to a linear 0.76 in the largest channel, so measured
    // albedo, no-data base colours and the night floor stay linear (three's Neutral toe and ACES darken them); only the
    // glint, the lit limb of Earth's air and other highlights are compressed instead of clipped. Markers, trails, guides
    // and the Sun's glow are symbols, not photometry, and opt out (toneMapped: false).
    applyShoulderToneMapping(renderer)
    container.appendChild(renderer.domElement)
    const stopObservingContext = observeContextLoss(renderer.domElement, { lost: () => {
      setUnavailable(fallbackLabelRef.current)
      onUnavailableRef.current?.()
    }, restored: () => {
      // three.js has already rebuilt its GL state and re-uploads scene buffers and textures on the next draw.
      setUnavailable(null)
      resourcesRef.current?.invalidate()
    } })
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = false
    controls.minDistance = 0.08
    controls.maxDistance = 220

    const grid = new THREE.PolarGridHelper(8, 24, 12, 96, 0x33465a, 0x172431)
    // Guides are annotations behind the bodies. A transparent plane in the
    // primary pass paints over half of a globe even without depth writes.
    const guides = new THREE.Scene()
    guides.name = 'reference-guides'
    guides.background = scene.background
    scene.background = null
    ;(grid.material as THREE.Material).depthWrite = false
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.42
    guides.add(grid)

    const eclipticGroup = new THREE.Group()
    const plane = new THREE.Mesh(
      new THREE.CircleGeometry(8, 96),
      new THREE.MeshBasicMaterial({ color: 0x36506c, side: THREE.DoubleSide, transparent: true, depthWrite: false, opacity: 0.075, toneMapped: false }),
    )
    plane.rotation.x = -Math.PI / 2
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(8, 0.008, 6, 128),
      new THREE.MeshBasicMaterial({ color: 0x5e87a5, transparent: true, depthWrite: false, opacity: 0.38, toneMapped: false }),
    )
    ring.rotation.x = Math.PI / 2
    eclipticGroup.add(plane, ring)
    guides.add(eclipticGroup)

    const auxiliaryGroup = new THREE.Group()
    scene.add(auxiliaryGroup)
    const lagrangeGeometry = new THREE.SphereGeometry(0.026, 8, 6)
    const ringScene = new THREE.Scene()
    ringScene.name = 'equatorial-rings'
    const rings = createPlanetRings(saturnRingProfile())
    const saturnRing = rings.mesh
    saturnRing.visible = false
    saturnRing.userData.wanted = false
    ringScene.add(saturnRing)
    const glowTexture = createGlowTexture()
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
    glow.scale.setScalar(0.9)
    scene.add(glow)
    const catalogPoints = new THREE.Points(
      new THREE.BufferGeometry(),
      createCatalogPointMaterial(),
    )
    catalogPoints.frustumCulled = false
    scene.add(catalogPoints)
    // Unbudgeted valid state points use one draw call, not one mesh per body.
    // Fixed pixel size keeps distant points visible; no distance fade.
    const currentPoints = new THREE.Points(new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, toneMapped: false }))
    currentPoints.frustumCulled = false
    scene.add(currentPoints)

    const resources: SceneResources = {
      invalidate: () => undefined,
      scene,
      renderer,
      camera,
      controls,
      bodyGeometry: new THREE.SphereGeometry(1, 16, 12),
      bodyMeshes: new Map(),
      bodySurfaces: new Map(),
      observed: null,
      observedQuality: null,
      observedBound: new Map(),
      observedChanged: publishObserved,
      viewport: null,
      gasRenderer: null,
      visibleGas: [],
      sunPosition: null,
      shadow: createObservedShadow(),
      shadowLightTime: shadowLightTimeRef.current,
      globeLight: createGlobeLighting({ invalidate: () => resources.invalidate() }),
      surfaceEpoch: 2_451_545,
      bodyInstances: null,
      trajectoryLines: new Map(),
      trailBatches: null,
      trailSources: [],
      auxiliaryGroup,
      lagrangeGeometry,
      lagrangeMeshes: new Map(),
      saturnRing, ringScene, rings, ringSun: new THREE.Vector3(),
      eclipticGroup,
      glow,
      glowTexture,
      catalogPoints,
      currentPoints,
      pointOrdinalStorage: new Uint32Array(),
      pointBodyOrdinals: new Uint32Array(),
      pointBodies: [],
      pointPartitionKey: null,
      pointDetailedIds: new Set(),
      pointBodyPositions: new Map(),
      pointBodyPositionOrdinals: new Map(),
      bodyScale: 1,
      fitDistance: 8.7,
      contentRadius: 0,
      nearestRadius: 0,
      grid,
    }
    resourcesRef.current = resources
    if (SEGMENTED_WEB) {
      resources.bodyInstances = new THREE.InstancedMesh(resources.bodyGeometry, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 161)
      resources.bodyInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      resources.bodyInstances.frustumCulled = false
      resources.bodyInstances.count = 0
      scene.add(resources.bodyInstances)
      const trailBatch = (opacity: number) => new THREE.LineSegments(new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, toneMapped: false }))
      resources.trailBatches = [trailBatch(0.68), trailBatch(0.3)]
      scene.add(...resources.trailBatches)
    }
    // New shader programs link off the main thread where the driver can say when they are done;
    // the picture before them stays until then. A canvas capture draws at once.
    const programs = createProgramGate(renderer, scene, camera, () => resources.invalidate())
    let capturing = false
    const viewport = mountViewport(container, { render: () => {
      updateObservedViews(resources)
      camera.updateMatrixWorld()
      updateGlobeLight(resources)
      updateSaturnRing(resources)
      if (resources.bodyInstances) updateBodyMarkerInstances(resources.bodyInstances, resources.bodyMeshes, controls.target)
      if (resources.trailBatches) {
        updateTrailBatch(resources.trailBatches[0], resources.trailSources, false, controls.target)
        updateTrailBatch(resources.trailBatches[1], resources.trailSources, true, controls.target)
      }
      if (!capturing && programs.pending()) return
      renderer.render(guides, camera)
      const clear = renderer.autoClear
      renderer.autoClear = false
      try { renderer.render(scene, camera) } finally { renderer.autoClear = clear }
      const gas = resources.visibleGas
      gas.length = 0
      // Shader time is illustrative and follows the displayed epoch, including
      // pause and reverse playback. Keep its magnitude small for GPU precision.
      const shaderTime = ((resources.surfaceEpoch - 2_451_545) % 1024 + 1024) % 1024 / 10
      for (const [id, surface] of resources.bodySurfaces) {
        if (surface.kind !== 'gas' || !resources.bodyMeshes.get(id)?.visible) continue
        surface.object.time = shaderTime
        surface.object.lightSource = resources.sunPosition
        gas.push(surface.object)
      }
      if (gas.length) {
        resources.gasRenderer ??= createGasRenderer(renderer, { depthTest: true, depthWrite: true })
        resources.gasRenderer.render(gas, camera)
        if (resources.gasRenderer.pending) resources.invalidate()
      }
      // Composite against the depth of both kinds of planet. In particular the front
      // of the C ring transmits the gas globe, while the far side is occulted by it.
      if (saturnRing.visible) {
        const previous = renderer.autoClear
        renderer.autoClear = false
        try { renderer.render(ringScene, camera) } finally { renderer.autoClear = previous }
      }
    }, pixelRatio: () => Math.min(window.devicePixelRatio || 1, pixelRatioLimitRef.current),
    onResize: ({ viewport: { width, height }, pixelRatio }) => {
      camera.aspect = width / height
      if (resources.contentRadius > 0 && resources.contentRadius < 0.1) {
        const previousFit = resources.fitDistance
        applySceneFraming(resources)
        const offset = camera.position.clone().sub(controls.target).multiplyScalar(resources.fitDistance / previousFit)
        camera.position.copy(controls.target).add(offset)
        controls.update()
      }
      camera.updateProjectionMatrix()
      if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio)
      renderer.setSize(width, height)
    } })
    const render = viewport.invalidate
    resources.viewport = viewport
    resources.invalidate = render
    controls.addEventListener('change', render)
    const markCameraMoved = () => { cameraMovedRef.current = true }
    controls.addEventListener('start', markCameraMoved)
    const prepareCapture = () => {
      capturing = true
      try { viewport.flush() } finally { capturing = false }
    }
    renderer.domElement.addEventListener(PREPARE_CANVAS_CAPTURE_EVENT, prepareCapture)
    render()

    return () => {
      viewport.dispose()
      programs.dispose()
      stopObservingContext()
      renderer.domElement.removeEventListener(PREPARE_CANVAS_CAPTURE_EVENT, prepareCapture)
      controls.removeEventListener('change', render)
      controls.removeEventListener('start', markCameraMoved)
      controls.dispose()
      for (const line of resources.trajectoryLines.values()) disposeObject(line)
      for (const line of resources.trailBatches ?? []) disposeObject(line)
      for (const id of resources.bodySurfaces.keys()) removeSurface(resources, id)
      resources.observedChanged = () => undefined
      resources.globeLight.dispose()
      disposeObserved(resources)
      resources.gasRenderer?.dispose()
      for (const mesh of resources.bodyMeshes.values()) (mesh.material as THREE.Material).dispose()
      resources.bodyGeometry.dispose()
      if (resources.bodyInstances) {
        const material = resources.bodyInstances.material as THREE.Material
        resources.bodyInstances.dispose()
        material.dispose()
      }
      for (const mesh of resources.lagrangeMeshes.values()) (mesh.material as THREE.Material).dispose()
      resources.lagrangeGeometry.dispose()
      resources.rings.dispose()
      for (const object of [...resources.eclipticGroup.children]) disposeObject(object)
      disposeObject(grid)
      ;(resources.glow.material as THREE.Material).dispose()
      resources.glowTexture.dispose()
      disposeObject(resources.catalogPoints)
      disposeObject(resources.currentPoints)
      renderer.dispose()
      container.removeChild(renderer.domElement)
      resourcesRef.current = null
    }
  }, [publishObserved])

  useEffect(() => {
    pixelRatioLimitRef.current = pixelRatioLimit
    resourcesRef.current?.viewport?.invalidate()
  }, [pixelRatioLimit])

  useEffect(() => {
    if (!continuous) return
    // A frame's duration counts only when the previous frame was rendered too.
    let measure = false
    const loop = frameLoop(elapsedMs => {
      const resources = resourcesRef.current
      if (!resources) return false
      if (document.hidden) measure = false
      else {
        resources.invalidate()
        if (measure) onFrameDuration?.(elapsedMs)
        measure = true
      }
    })
    return () => loop.stop()
  }, [continuous, onFrameDuration])

  useEffect(() => {
    const resources = resourcesRef.current
    if (!resources) return
    resources.catalogPoints.geometry = updateCatalogPointGeometry(resources.catalogPoints.geometry, catalogPositions3D, catalogRecords,
      { x: catalogOrigin.x, y: catalogOrigin.y, z: catalogOrigin.z }, catalogDrawCount, catalogPositionKey, catalogAppearance)
  }, [catalogAppearance, catalogDrawCount, catalogRevision, catalogPositions3D, catalogPositionKey, catalogRecords, catalogOrigin.x, catalogOrigin.y, catalogOrigin.z])

  useEffect(() => {
    const resources = resourcesRef.current
    if (!resources) return
    // The geometry writer materializes the visible prefix only; keep the draw
    // range aligned after source, origin, or adaptive-budget changes.
    const available = Math.min(catalogAppearance ? catalogAppearance.length / 2 : catalogRecords.length, Math.floor(catalogPositions3D.length / 3))
    resources.catalogPoints.geometry.setDrawRange(0, Math.min(catalogDrawCount, available))
    resources.catalogPoints.visible = catalogDrawCount > 0 && available > 0
    resources.invalidate()
  }, [catalogAppearance, catalogDrawCount, catalogRevision, catalogPositions3D, catalogRecords, catalogOrigin.x, catalogOrigin.y, catalogOrigin.z])

  useEffect(() => {
    const resources = resourcesRef.current
    if (!resources) return
    resources.eclipticGroup.visible = showEcliptic
    // A history result can commit between throttled UI ticks. Installing it
    // must not rewind live markers to the older UI epoch.
    const epoch = livePositions ? simulationClock.getJulianDay() : julianDay
    const framePositions = livePositions?.(epoch) ?? currentPositions
    const frameSun = liveSunPosition ? liveSunPosition(epoch) : sunPosition
    resources.surfaceEpoch = epoch
    resources.sunPosition = frameSun ? toThree(frameSun) : null
    const framePositionKey = livePositions ? framePositions : pointPositionKey
    positionsRef.current = framePositions
    resources.trailSources = trajectories

    const activeLineIds = new Set<string>()
    // Segmented builds draw trails from trailSources in two batches; per-body lines would never join the scene.
    for (const trajectory of resources.trailBatches ? [] : trajectories) {
      const source = trajectory.coordinates
      if (source.length < 6) continue
      activeLineIds.add(trajectory.body.id)
      let line = resources.trajectoryLines.get(trajectory.body.id)
      if (!line) {
        const geometry = updateTrajectoryLineGeometry(new THREE.BufferGeometry(), source, trajectory.breakBefore)
        line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
          color: trajectory.body.color,
          transparent: true,
          opacity: trajectory.body.kind === 'asteroid' || trajectory.body.kind === 'comet' ? 0.3 : 0.68,
          toneMapped: false,
        }))
        resources.trajectoryLines.set(trajectory.body.id, line)
        if (!resources.trailBatches) resources.scene.add(line)
      } else {
        line.geometry = updateTrajectoryLineGeometry(line.geometry, source, trajectory.breakBefore)
      }
    }
    for (const [id, line] of resources.trajectoryLines) {
      if (!activeLineIds.has(id)) {
        resources.scene.remove(line)
        disposeObject(line)
        resources.trajectoryLines.delete(id)
      }
    }

    if (resources.pointPartitionKey !== framePositionKey) {
      const detailedIds = new Set(detailBodyIds?.slice(0, 160) ?? Array.from({ length: Math.min(160, framePositions.length) }, (_, index) => framePositions.bodyAt(index).id))
      detailedIds.add(referenceBody.id)
      const bodyPositions = new Map<string, RenderedBodyPosition>()
      const bodyPositionOrdinals = new Map<string, number>()
      // Reuse ordinal storage across frame epochs; geometric growth avoids
      // reallocating for every incremental increase in selection.
      if (resources.pointOrdinalStorage.length < framePositions.length) {
        const capacity = Math.max(256, 2 ** Math.ceil(Math.log2(framePositions.length)))
        resources.pointOrdinalStorage = new Uint32Array(capacity)
      }
      let pointCount = 0
      for (let index = 0; index < framePositions.length; index++) {
        const id = framePositions.bodyAt(index).id
        if (detailedIds.has(id)) {
          bodyPositions.set(id, framePositions.rowAt(index))
          bodyPositionOrdinals.set(id, index)
        }
        else resources.pointOrdinalStorage[pointCount++] = index
      }
      bodyPositions.set(referenceBody.id, {
        body: referenceBody,
        planarPosition: { x: 0, y: 0 },
        position3D: { x: 0, y: 0, z: 0 },
        distance: 0,
      })
      resources.pointDetailedIds = detailedIds
      resources.pointBodyPositions = bodyPositions
      resources.pointBodyPositionOrdinals = bodyPositionOrdinals
      resources.pointBodyOrdinals = resources.pointOrdinalStorage.subarray(0, pointCount)
      resources.pointBodies = Array.from(resources.pointBodyOrdinals, index => framePositions.bodyAt(index))
      resources.pointPartitionKey = framePositionKey
    }
    const { pointDetailedIds: detailedIds, pointBodyPositions: bodyPositions, pointBodyPositionOrdinals: bodyPositionOrdinals } = resources
    const pointCount = resources.pointBodyOrdinals.length
    for (const [id, item] of bodyPositions) {
      if (!detailedIds.has(id)) continue
      let mesh = resources.bodyMeshes.get(id)
      if (!mesh) {
        mesh = new THREE.Mesh(resources.bodyGeometry, new THREE.MeshBasicMaterial({ color: item.body.color, toneMapped: false }))
        mesh.userData.bodyId = id
        mesh.userData.naifId = item.body.naifId
        resources.bodyMeshes.set(id, mesh)
        if (!resources.bodyInstances) resources.scene.add(mesh)
      }
      mesh.userData.markerRadius = radiusFor(item.body)
      mesh.visible = true
      mesh.userData.positionOrdinal = bodyPositionOrdinals.get(id) ?? -1
      mesh.scale.setScalar(mesh.userData.markerRadius * resources.bodyScale)
      if (item.position3D) mesh.position.copy(toThree(item.position3D))
      let surface = resources.bodySurfaces.get(id)
      // A watched body may need a globe it would not otherwise have: a gas giant's plain globe for its observed map, or a
      // body Solar has no radius for, drawn from the catalog's radius (loaded on first need, never with the first screen).
      const watched = planetSurface === 'orbcraft' && observedIdsRef.current.includes(id)
      let supplementRadiusKm: number | undefined
      if (watched && !item.body.radiusKm && canCarryObservedSurface(item.body)) {
        const radius = observedGlobeRadius(item.body)
        if (radius) supplementRadiusKm = radius.km
        else if (!observedCatalogFailure()) void loadObservedCatalog().then(module => { if (module) setCatalogRevision(revision => revision + 1) })
      }
      mesh.userData.physicalRadiusKm = item.position3D ? observedGlobeRadius(item.body)?.km : undefined
      const surfaceOptions = { observed: watched, supplementRadiusKm }
      if (planetSurface === 'marker' || surface?.quality !== renderQuality || (surface && surface.observedGlobe !== wantsObservedGlobe(item.body, surfaceOptions))) {
        removeSurface(resources, id)
        surface = undefined
      }
      if (planetSurface === 'orbcraft' && !surface) {
        surface = createPlanetSurface(item.body, renderQuality, surfaceOptions) ?? undefined
        if (surface) {
          resources.bodySurfaces.set(id, surface)
          mesh.add(surface.object)
        }
      }
      if (surface?.kind === 'stellar') {
        const corona = surface.object.getObjectByName('corona')
        if (corona) corona.visible = showGlow
      }
      // Watched bodies read their measured image and relief; every other body keeps what it has (the gas giants their
      // illustration, the Sun its photosphere).
      const observedTarget = observedSurfaceTarget(surface)
      if (watched && observedTarget) {
        const manager = ensureObserved(resources, renderQuality)
        resources.observedBound.set(id, item.body)
        manager.bind({ id, naifId: item.body.naifId }, observedTarget)
      } else if (resources.observedBound.delete(id)) resources.observed?.unbind(id)
      ;(mesh.material as THREE.Material).visible = !surface
      if (resources.bodyInstances) {
        if (surface && !mesh.parent) resources.scene.add(mesh)
        if (!surface && mesh.parent) mesh.removeFromParent()
      }
    }
    resources.glow.visible = showGlow && referenceBody.id === 'sun' && !resources.bodySurfaces.has('sun')
    if (planetSurface !== 'orbcraft' && resources.observed) disposeObserved(resources)
    updateObservedViews(resources)
    publishObserved()
    for (const [id, mesh] of resources.bodyMeshes) {
      if (!bodyPositions.has(id) || !detailedIds.has(id)) {
        resources.scene.remove(mesh)
        removeSurface(resources, id)
        ;(mesh.material as THREE.Material).dispose()
        resources.bodyMeshes.delete(id)
      }
    }
    let sameMembership = framePositions.length === currentPositions.length
    for (let index = 0; sameMembership && index < framePositions.length; index++) sameMembership = framePositions.bodyAt(index).id === currentPositions.bodyAt(index).id
    resources.currentPoints.geometry = updateCurrentPointGeometry(resources.currentPoints.geometry, framePositions, resources.pointBodyOrdinals, sameMembership ? pointColorKey : framePositionKey, framePositionKey)
    resources.currentPoints.visible = pointCount > 0

    // Reframe only when the scene composition changes, preserving deliberate
    // user camera moves during clock playback while keeping story/catalog
    // scenes (including outbound spacecraft paths) discoverable.
    const catalogReady = catalogDrawCount > 0 && catalogPositions3D.length >= 3
    const fitKey = `${referenceBody.id}|selected-state|${catalogReady ? catalogFitKey : ''}|${resetViewKey}`
    let positionsArrived = false
    if (!cameraMovedRef.current && framePositions.length > fittedBodyIdsRef.current.size) {
      const fitted = fittedBodyIdsRef.current
      for (let index = 0; !positionsArrived && index < framePositions.length; index++) positionsArrived = !fitted.has(framePositions.bodyAt(index).id)
    }
    if (fitKeyRef.current !== fitKey || stateFitTokenRef.current !== stateFitToken || positionsArrived) {
      fitKeyRef.current = fitKey
      const fittedIds = new Set<string>()
      for (let index = 0; index < framePositions.length; index++) fittedIds.add(framePositions.bodyAt(index).id)
      fittedBodyIdsRef.current = fittedIds
      cameraMovedRef.current = false
      stateFitTokenRef.current = stateFitToken
      let radius = stateFitRadius ?? 0
      let nearest = Infinity
      for (let index = 0; index < framePositions.length; index++) {
        const distance = framePositions.distanceAt(index)
        radius = Math.max(radius, distance)
        if (distance > 0) nearest = Math.min(nearest, distance)
      }
      for (const trajectory of trajectories) {
        if (trajectory.body.source === 'schematic') continue
        const coordinates = trajectory.coordinates
        for (let offset = 0; offset < coordinates.length; offset += 3) radius = Math.max(radius, Math.hypot(coordinates[offset], coordinates[offset + 1], coordinates[offset + 2]))
      }
      // Fit the main population; outliers remain available by zooming out.
      const catalogCount = Math.min(catalogAppearance ? catalogAppearance.length / 2 : catalogRecords.length, Math.floor(catalogPositions3D.length / 3))
      radius = Math.max(radius, catalogFramingRadius(catalogPositions3D, 3, catalogCount, { x: catalogOrigin.x, y: catalogOrigin.y, z: catalogOrigin.z }))
      resources.contentRadius = radius
      resources.nearestRadius = nearest
      applySceneFraming(resources)
      resetCameraToFit(resources, zoomLevel)
      appliedZoomRef.current = clamp3dZoom(zoomLevel)
    }

    const activeLagrangeIds = new Set<string>()
    for (const group of lagrangePoints ?? []) {
      for (const point of group.points) {
        const markerId = `${group.body.id}:${point.label}`
        activeLagrangeIds.add(markerId)
        let marker = resources.lagrangeMeshes.get(markerId)
        if (!marker) {
          marker = new THREE.Mesh(resources.lagrangeGeometry, new THREE.MeshBasicMaterial({ color: point.color, toneMapped: false }))
          resources.lagrangeMeshes.set(markerId, marker)
          resources.auxiliaryGroup.add(marker)
        }
        setScene(marker.position, point.position.x, point.position.y, 0)
        marker.scale.setScalar(resources.bodyScale)
      }
    }
    for (const [id, marker] of resources.lagrangeMeshes) {
      if (activeLagrangeIds.has(id)) continue
      resources.auxiliaryGroup.remove(marker)
      ;(marker.material as THREE.Material).dispose()
      resources.lagrangeMeshes.delete(id)
    }
    resources.saturnRing.userData.wanted = showSaturnRings && !!bodyPositions.get('saturn')?.position3D
    resources.invalidate()
  }, [catalogAppearance, catalogDrawCount, catalogRevision, catalogFitKey, catalogOrigin.x, catalogOrigin.y, catalogOrigin.z, catalogPositions3D, catalogRecords.length, currentPositions, detailBodyIds, julianDay, lagrangePoints, livePositions, liveSunPosition, observedKey, planetSurface, pointColorKey, pointPositionKey, publishObserved, referenceBody, renderQuality, resetViewKey, showEcliptic, showGlow, showSaturnRings, stateFitToken, stateFitRadius, sunPosition, trajectories, zoomLevel])

  useEffect(() => {
    const resources = resourcesRef.current
    const container = containerRef.current
    if (!resources || !container) return
    const nextZoom = clamp3dZoom(zoomLevel)
    const previousZoom = appliedZoomRef.current
    if (Math.abs(nextZoom - previousZoom) < 1e-9) return
    const cameraOffset = resources.camera.position.clone().sub(resources.controls.target)
    const nextDistance = Math.max(resources.controls.minDistance, Math.min(resources.controls.maxDistance, cameraDistanceForFit(resources.fitDistance, nextZoom)))
    cameraOffset.setLength(nextDistance)
    resources.camera.position.copy(resources.controls.target).add(cameraOffset)
    appliedZoomRef.current = nextZoom
    cameraMovedRef.current = true
    resources.controls.update()
    resources.invalidate()
  }, [zoomLevel])

  useEffect(() => {
    const resources = resourcesRef.current
    const container = containerRef.current
    if (!resources || !container || appliedResetKeyRef.current === resetViewKey) return
    appliedResetKeyRef.current = resetViewKey
    appliedZoomRef.current = clamp3dZoom(zoomLevel)
    resetCameraToFit(resources, zoomLevel)
    resources.invalidate()
  }, [resetViewKey, zoomLevel])

  const intersectBody = useCallback((event: { clientX: number; clientY: number }) => {
    const container = containerRef.current
    const resources = resourcesRef.current
    if (!container || !resources) return null
    const rect = container.getBoundingClientRect()
    const pointer = new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1,
    )
    resources.camera.updateMatrixWorld()
    raycasterRef.current.setFromCamera(pointer, resources.camera)
    const pickable: THREE.Mesh[] = []
    const inverse = new THREE.Matrix4(), ray = new THREE.Ray(), point = new THREE.Vector3()
    let best = Infinity, picked: THREE.Object3D | undefined
    for (const [id, mesh] of resources.bodyMeshes) {
      if (!mesh.visible) continue
      // Batched marker proxies do not belong to the scene graph.
      mesh.updateMatrixWorld()
      const globe = observedSurfaceTarget(resources.bodySurfaces.get(id))
      if (!globe) { pickable.push(mesh); continue }
      ray.copy(raycasterRef.current.ray).applyMatrix4(inverse.copy(globe.matrixWorld).invert())
      if (!globe.intersectReference(ray, point)) continue
      const distance = point.applyMatrix4(globe.matrixWorld).distanceTo(raycasterRef.current.ray.origin)
      if (distance < best) { best = distance; picked = mesh }
    }
    const hit = raycasterRef.current.intersectObjects(pickable, false)[0]
    if (hit && hit.distance < best) picked = hit.object
    if (picked) return {
      id: picked.userData.bodyId as string,
      positionIndex: picked.userData.positionOrdinal as number,
    }
    if (resources.pointBodyOrdinals.length === 0) return null
    // Pixel-distance picking matches the fixed-pixel points at every zoom.
    const positions = resources.currentPoints.geometry.getAttribute('position')
    const version = positions instanceof THREE.BufferAttribute ? positions.version : positions.data.version
    const key = `${rect.width}:${rect.height}:${version}:${resources.pointBodyOrdinals.length}:${resources.camera.matrixWorld.elements.join(',')}:${resources.camera.projectionMatrix.elements.join(',')}`
    const index = pickingIndex(key, positions, rect.width, rect.height, resources.pointBodyOrdinals.length, resources.camera)
    const nearest = index.nearest(event.clientX - rect.left, event.clientY - rect.top)
    if (nearest < 0) return null
    const positionIndex = resources.pointBodyOrdinals[nearest]
    return { id: positionsRef.current.bodyAt(positionIndex).id, positionIndex }
  }, [pickingIndex])

  return (
    <>
    <div
      ref={containerRef}
      className="viz-canvas canvas-mode"
      data-testid="trajectory-canvas-3d"
      role="img"
      aria-label={ariaLabel}
      onPointerDownCapture={event => { pickGesture.start(event); catalogPicker.supersede() }}
      onPointerMoveCapture={event => pickGesture.move(event)}
      onPointerUpCapture={event => pickGesture.end(event)}
      onPointerCancelCapture={event => pickGesture.cancel(event)}
      onClick={(event) => {
        catalogPicker.supersede()
        if (!pickGesture.allowClick()) return
        const hit = intersectBody(event)
        if (hit) { onBodySelect?.(hit.id); return }
        const resources = resourcesRef.current
        if (!onCatalogSelect || !resources?.catalogPoints.visible) return
        const rect = event.currentTarget.getBoundingClientRect(), positions = resources.catalogPoints.geometry.getAttribute('position')
        resources.camera.updateMatrixWorld()
        const count = resources.catalogPoints.geometry.drawRange.count
        const cameraKey = () => `${resources.camera.matrixWorld.elements.join(',')}:${resources.camera.projectionMatrix.elements.join(',')}`
        const matrixKey = cameraKey()
        const version = positions instanceof THREE.BufferAttribute ? positions.version : positions.data.version
        const key = `${rect.width}:${rect.height}:${count}:${version}:${matrixKey}`
        const projected = new THREE.Vector3(), camera = resources.camera.clone()
        void catalogPicker.nearest(positions, key, rect.width, rect.height, count, row => {
          projected.fromBufferAttribute(positions, row).project(camera)
          return projected.z < -1 || projected.z > 1 ? null : { x: (projected.x + 1) * rect.width / 2, y: (1 - projected.y) * rect.height / 2 }
        }, () => {
          const currentRect = containerRef.current?.getBoundingClientRect()
          return resourcesRef.current === resources && resources.catalogPoints.visible && resources.catalogPoints.geometry.getAttribute('position') === positions
            && resources.catalogPoints.geometry.drawRange.count === count && (positions instanceof THREE.BufferAttribute ? positions.version : positions.data.version) === version
            && currentRect?.width === rect.width && currentRect.height === rect.height && cameraKey() === matrixKey
        }, event.clientX - rect.left, event.clientY - rect.top).then(nearest => { if (nearest >= 0) onCatalogSelect(nearest) })
      }}
      onDoubleClick={(event) => { if (!pickGesture.allowClick()) return; const hit = intersectBody(event); if (hit) onReferenceChange?.(hit.id) }}
      onPointerDown={(event) => {
        if (event.pointerType !== 'touch') return
        activeTouchPointersRef.current.add(event.pointerId)
        if (activeTouchPointersRef.current.size !== 1) {
          touchGestureRef.current = null
          lastTouchTapRef.current = null
          return
        }
        touchGestureRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
        }
      }}
      onPointerMove={(event) => {
        if (event.pointerType !== 'touch') return
        const gesture = touchGestureRef.current
        if (!gesture || gesture.pointerId !== event.pointerId) return
        if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 12) {
          gesture.moved = true
          lastTouchTapRef.current = null
        }
      }}
      onPointerUp={(event) => {
        if (event.pointerType !== 'touch') return
        activeTouchPointersRef.current.delete(event.pointerId)
        const gesture = touchGestureRef.current
        touchGestureRef.current = null
        if (!gesture || gesture.pointerId !== event.pointerId || gesture.moved || !pickGesture.allowClick()) { lastTouchTapRef.current = null; return }
        const hit = intersectBody(event)
        if (!hit) {
          lastTouchTapRef.current = null
          return
        }
        const now = performance.now()
        const previous = lastTouchTapRef.current
        onBodySelect?.(hit.id)
        if (previous?.bodyId === hit.id && now - previous.timestamp < 420) {
          onReferenceChange?.(hit.id)
          lastTouchTapRef.current = null
        } else {
          lastTouchTapRef.current = { bodyId: hit.id, timestamp: now }
        }
      }}
      onPointerCancel={(event) => {
        if (event.pointerType !== 'touch') return
        activeTouchPointersRef.current.delete(event.pointerId)
        touchGestureRef.current = null
        lastTouchTapRef.current = null
      }}
      onMouseMove={(event) => {
        if (pickGesture.isInteracting()) { onHover?.(null, 0, 0, 0); return }
        const hit = intersectBody(event)
        const position = hit && hit.positionIndex >= 0 ? positionsRef.current.rowAt(hit.positionIndex) : null
        if (position) onHover?.(position.body, position.distance, event.clientX, event.clientY)
        else onHover?.(null, 0, 0, 0)
      }}
      onMouseLeave={() => onHover?.(null, 0, 0, 0)}
    >{unavailable && <div className="webgl-fallback" role="status"><span>◌</span><p>{fallbackLabel}</p></div>}</div>
    <ObservedSurfaceNotice state={observed?.state} body={observed?.body}
      onClouds={enabled => { if (observed) resourcesRef.current?.observed?.setClouds(observed.state.bodyId, enabled) }} />
    </>
  )
}
