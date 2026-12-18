// Sunlight and mesh resolution of the Orbcraft globes in the 3D Explorer (TrajectoryCanvas3D). Each draw, every
// visible globe gets the real Sun direction from the scene's own positions (the Sun's and the body's, both relative
// to the reference body in Solar's ECLIPJ2000), turned into the globe's body-fixed frame through the pinned IAU text
// PCK at the displayed epoch; its sphere gets more segments as it grows on screen. Frame conventions and their limits
// are in observedAttitude.ts and docs/observed-light.md.
import * as THREE from 'three'
import type { QualityPreset } from '@dajiaohuang/orbcraft'
import { SHOULDER_TONE_MAPPING, type PlanetObject } from '@dajiaohuang/orbcraft/three/planet'
import { utcJulianDayToEt } from '../engine/ephemeris/timeScales'
import { apparentDiameterPixels } from './observedSurface'
import { bodyFixedOrientation, eclipticFromScene, globeAttitude, globeOrientation, globePhotometry, IDENTITY_QUATERNION, nextGlobeSegments,
  type GlobePhotometry, type GlobeQuality, type Quat, type Vec3 } from './observedAttitude'
import type { AttitudeModels } from './observedAttitudeModels'

/** What a globe is drawn with now; also kept on `globe.userData.observedLight` for inspection and browser checks. */
export type GlobeLightState = {
  photometry: GlobePhotometry
  /** 'iau': turned by the pole and prime meridian of pck00011; 'sun-only': lit by the real Sun but not turned (no PCK
   * model for the body or epoch); 'pending': the PCK is still loading; 'none': not turned. */
  attitude: 'iau' | 'sun-only' | 'pending' | 'none'
  /** Why the globe is evenly lit: no measured image (an orbit marker) or no Sun position; null when sunlit or pending. */
  reason: 'no-image' | 'no-sun' | null
  /** Subsolar planetocentric east longitude and latitude, degrees, when the attitude is 'iau'. */
  subsolar: [number, number] | null
  /** Unit Sun direction in globe-local coordinates, or null. */
  lightLocal: Vec3 | null
  segments: number
  /** Apparent diameter in device pixels at the last draw (0 off screen). */
  diameterPixels: number
  /** Whether the installed Orbcraft accepted `setPhotometry` (0.28.0-preview.3 has only the lighting flag). */
  photometryApi: boolean
}

type PhotometryGlobe = PlanetObject & { setPhotometry?: (mode: GlobePhotometry) => unknown }

export type GlobeInput = {
  id: string
  naifId?: number
  globe: PlanetObject
  /** The marker the globe hangs under: its position is the body's in the scene, its scale the globe's radius. */
  marker: THREE.Object3D
  quality: GlobeQuality
  base: { preset: QualityPreset; sphereSegments: number }
}

type Entry = {
  /** Epoch, Sun x/y/z and body x/y/z of the last update. */
  cache: Float64Array
  models: string
  image: boolean
  lighting: boolean | null
  photometry: GlobePhotometry | null
  state: GlobeLightState
}

export type GlobeLighting = ReturnType<typeof createGlobeLighting>

/**
 * `invalidate` asks for one more draw (once the PCK has loaded). `loadModels` defaults to the pinned PCK; tests pass
 * their own.
 */
export function createGlobeLighting(options: { invalidate: () => void; loadModels?: () => Promise<AttitudeModels> }) {
  const entries = new WeakMap<PlanetObject, Entry>()
  let models: AttitudeModels | null = null
  let modelStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
  let disposed = false
  const center = new THREE.Vector3()
  const projected = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  const light = new THREE.Vector3()

  function requestModels() {
    if (modelStatus !== 'idle') return
    modelStatus = 'loading'
    const load = options.loadModels ?? (() => import('./observedAttitudeModels').then(module => module.loadAttitudeModels()))
    load().then(loaded => { models = loaded; modelStatus = 'ready' }, () => { modelStatus = 'failed' })
      .finally(() => { if (!disposed) options.invalidate() })
  }

  function setLighting(globe: PhotometryGlobe, entry: Entry, photometry: GlobePhotometry) {
    const lit = photometry === 'solar'
    if (entry.lighting !== lit) {
      const uniforms = globe.surface.material.uniforms
      // Keep the sea level and exaggeration the globe already has; only the lighting flag changes.
      globe.setStyle(uniforms.seaLevel?.value ?? 0, uniforms.exaggeration?.value ?? 1, lit)
      entry.lighting = lit
    }
    if (entry.photometry !== photometry) {
      globe.setPhotometry?.(photometry)
      // The shoulder curve is for sunlit radiance, on this globe's surface and air alone (Orbcraft 0.30). An evenly lit
      // globe shows its marker colour or image as a map and follows the renderer, which keeps colours exactly.
      globe.setToneMapping(lit ? SHOULDER_TONE_MAPPING : null)
      entry.photometry = photometry
    }
  }

  /**
   * Update one globe for this draw. `sunScene` is the Sun's scene position (null when unknown), `epochUtcJd` the
   * displayed UTC Julian day, `viewportHeight` the drawing buffer's height in device pixels.
   */
  function update(input: GlobeInput, sunScene: THREE.Vector3 | null, epochUtcJd: number, camera: THREE.PerspectiveCamera, viewportHeight: number) {
    const globe = input.globe as PhotometryGlobe
    let entry = entries.get(globe)
    if (!entry) {
      entry = { cache: new Float64Array(7).fill(NaN), models: '', image: false, lighting: null, photometry: null, state: {
        photometry: 'map', attitude: 'none', reason: null, subsolar: null, lightLocal: null, segments: input.base.sphereSegments, diameterPixels: 0,
        photometryApi: typeof globe.setPhotometry === 'function',
      } }
      entries.set(globe, entry)
      globe.userData.observedLight = entry.state
    }
    const state = entry.state
    const marker = input.marker

    // Mesh resolution: from the globe's size on screen, only when it is in front of the camera; an off-screen globe
    // keeps its mesh so that panning back does not rebuild it.
    marker.getWorldPosition(center)
    projected.copy(center).project(camera)
    const onScreen = marker.visible && projected.z < 1 && Math.abs(projected.x) < 1.5 && Math.abs(projected.y) < 1.5
    state.diameterPixels = onScreen ? apparentDiameterPixels(marker.scale.x, camera.position.distanceTo(center), camera.fov, viewportHeight) : 0
    if (onScreen) {
      const segments = nextGlobeSegments(state.segments, state.diameterPixels, input.base.sphereSegments, input.quality)
      if (segments !== state.segments) {
        globe.setQuality({ preset: input.base.preset, sphereSegments: segments })
        state.segments = segments
      }
    }

    // Light and turn: only a globe with a measured image is lit or turned (an evenly coloured marker looks the same
    // either way), and only when the epoch, the Sun or the body has moved, or the PCK has arrived.
    const hasImage = globe.surfaceImage != null
    const cache = entry.cache
    const sx = sunScene?.x ?? NaN, sy = sunScene?.y ?? NaN, sz = sunScene?.z ?? NaN
    const { x: bx, y: by, z: bz } = marker.position
    if (cache[0] === epochUtcJd && Object.is(cache[1], sx) && Object.is(cache[2], sy) && Object.is(cache[3], sz) && cache[4] === bx &&
      cache[5] === by && cache[6] === bz && entry.models === modelStatus && entry.image === hasImage) return state
    cache[0] = epochUtcJd; cache[1] = sx; cache[2] = sy; cache[3] = sz; cache[4] = bx; cache[5] = by; cache[6] = bz
    entry.models = modelStatus
    entry.image = hasImage
    let turn: Quat = IDENTITY_QUATERNION
    state.subsolar = null
    state.lightLocal = null
    if (!hasImage) {
      state.attitude = 'none'
      state.reason = 'no-image'
    } else {
      if (modelStatus === 'idle') requestModels()
      const etSeconds = Number.isFinite(epochUtcJd) ? utcJulianDayToEt(epochUtcJd) : NaN
      const rotation = models && Number.isFinite(etSeconds) ? models.j2000ToBodyFixed(input.id, input.naifId, etSeconds) : null
      state.reason = sunScene ? null : 'no-sun'
      if (modelStatus === 'loading') state.attitude = 'pending'
      else if (sunScene) {
        // Sun minus body, both in the scene (relative to the reference body), back into ECLIPJ2000.
        const attitude = globeAttitude(eclipticFromScene([sx - bx, sy - by, sz - bz]), rotation)
        if (attitude) {
          turn = attitude.quaternion
          state.attitude = attitude.attitude
          state.subsolar = attitude.subsolar
          state.lightLocal = attitude.lightLocal
          globe.setLightDirection(light.set(...attitude.lightLocal))
        } else {
          state.attitude = 'none'
          state.reason = 'no-sun'
        }
      } else {
        // No Sun: the PCK may still turn the globe, but it is drawn evenly lit and says so.
        const orientation = rotation && globeOrientation(rotation)
        turn = orientation ?? IDENTITY_QUATERNION
        state.attitude = orientation ? 'iau' : 'none'
      }
    }
    globe.quaternion.copy(quaternion.set(...turn))
    state.photometry = globePhotometry(state.lightLocal !== null, hasImage)
    setLighting(globe, entry, state.photometry)
    return state
  }

  /**
   * The PCK's J2000 → body-fixed rotation at the displayed UTC Julian day: undefined while the PCK loads (the first
   * call starts the load and the draw after it arrives asks again), null when there is no model for the body or epoch.
   */
  function rotationAt(id: string, naifId: number | undefined, epochUtcJd: number): readonly number[] | null | undefined {
    if (modelStatus === 'idle') requestModels()
    if (modelStatus === 'loading') return undefined
    const etSeconds = Number.isFinite(epochUtcJd) ? utcJulianDayToEt(epochUtcJd) : NaN
    return models && Number.isFinite(etSeconds) ? models.j2000ToBodyFixed(id, naifId, etSeconds) : null
  }

  const turns = new Map<string, { epoch: number; status: string; local: Quat | null; bodyFixed: Quat | null }>()
  function turnsAt(id: string, naifId: number | undefined, epochUtcJd: number) {
    let entry = turns.get(id)
    if (entry && entry.epoch === epochUtcJd && entry.status === modelStatus) return entry
    const rotation = rotationAt(id, naifId, epochUtcJd)
    entry = { epoch: epochUtcJd, status: modelStatus, local: rotation ? globeOrientation(rotation) : null, bodyFixed: rotation ? bodyFixedOrientation(rotation) : null }
    turns.set(id, entry)
    return entry
  }

  /**
   * Turn an illustrative globe (a procedural gas giant: it takes no light from here) by its IAU pole and prime
   * meridian, so that its bands lie on its real equator; untilted while the PCK loads or has no model.
   */
  function orient(object: THREE.Object3D, id: string, naifId: number | undefined, epochUtcJd: number): 'iau' | 'pending' | 'none' {
    const turn = turnsAt(id, naifId, epochUtcJd).local
    object.quaternion.copy(quaternion.set(...(turn ?? IDENTITY_QUATERNION)))
    return turn ? 'iau' : modelStatus === 'loading' ? 'pending' : 'none'
  }

  return {
    update,
    orient,
    /** IAU body-fixed → scene turn (x 0° E, y 90° E, z north) at the epoch, or null while loading or without a model. */
    bodyFixedTurn: (id: string, naifId: number | undefined, epochUtcJd: number) => turnsAt(id, naifId, epochUtcJd).bodyFixed,
    state: (globe: PlanetObject) => entries.get(globe)?.state,
    /** PCK loading state, for the notice and tests. */
    get models() { return modelStatus },
    dispose() { disposed = true },
  }
}
