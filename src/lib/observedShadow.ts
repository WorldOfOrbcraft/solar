import * as THREE from 'three'
import { createEclipseField, type EclipseBody, type PlanetObject } from '@dajiaohuang/orbcraft/three/planet'
import { BODY_PHYSICAL } from '../data/physical.ts'
import { AU_IN_KM } from '../engine/units.ts'
import type { ShadowLightTimeOffsets } from './surfaceShadowSource'

/** Light-time offsets for a receiver at a UTC Julian day (surfaceShadowSource's `shadowLightTimeOffsets`), or null. */
export type ShadowLightTime = (receiverId: string, epochUtcJd: number) => ShadowLightTimeOffsets | null

/** What a globe's eclipse was drawn from; kept on `globe.userData.observedEclipse` for inspection and browser checks. */
export type ObservedEclipseState = {
  candidates: number
  omitted: number
  /** 'retarded': the Sun and every caster at their light-time states, as on the 2D map; 'partial': some at their scene
   * state at t; 'instantaneous': no light-time states (no ephemeris resolver here), everything at t. */
  lightTime: 'retarded' | 'partial' | 'instantaneous'
  /** Bodies (the Sun included) drawn at their uncorrected state at t. */
  instantaneous: string[]
}

/**
 * Scene positions are relative AU in a common frame. Marker radii can be enlarged
 * hundreds of times for visibility, so only the physical km recorded on each
 * body can enter this calculation. The globe's inverse turn takes the positions
 * into the same body-local frame as its sunlight and surface texture.
 *
 * Light time (src/lib/shadowLightTime.ts): with `lightTime`, the Sun and the receiver's shadow candidates (the same
 * set as the 2D map's) are moved from their drawn state at t to where they were when the light now reaching the
 * receiver's centre passed them; offsets are computed once per receiver and epoch, so a camera drag costs nothing
 * extra. A candidate without an ephemeris state there keeps its drawn position and is listed as instantaneous.
 */
export function createObservedShadow() {
  const local = new THREE.Quaternion()
  const delta = new THREE.Vector3()
  const bodies: EclipseBody[] = []
  const offsets = new Map<string, { epoch: number; provider: ShadowLightTime; value: ShadowLightTimeOffsets | null }>()

  const offsetsFor = (provider: ShadowLightTime | undefined, receiverId: unknown, epoch: number) => {
    if (!provider || typeof receiverId !== 'string' || !Number.isFinite(epoch)) return null
    const cached = offsets.get(receiverId)
    if (cached && cached.epoch === epoch && cached.provider === provider) return cached.value
    const value = provider(receiverId, epoch)
    offsets.set(receiverId, { epoch, provider, value })
    return value
  }
  // Scene = (x, z, −y) of ECLIPJ2000 (src/lib/sceneFrame3d.ts), applied to an AU offset.
  const addOffset = (v: THREE.Vector3, o: readonly [number, number, number] | null | undefined) => o ? v.set(v.x + o[0], v.y + o[2], v.z - o[1]) : v

  return function updateShadow(
    globe: PlanetObject, target: THREE.Object3D, sun: THREE.Vector3 | null,
    markers: ReadonlyMap<string, THREE.Object3D>, epochUtcJd = NaN, lightTime?: ShadowLightTime,
  ) {
    let field
    let state: ObservedEclipseState | null = null
    if (sun) {
      const radius = globe.planet.radiusM / 1000
      const star = BODY_PHYSICAL.sun.radiusKm
      const light = offsetsFor(lightTime, target.userData.bodyId, epochUtcJd)
      const instantaneous: string[] = []
      local.copy(globe.quaternion).invert()
      delta.copy(sun)
      if (light?.sun) addOffset(delta, light.sun)
      else instantaneous.push('sun')
      delta.sub(target.position).multiplyScalar(AU_IN_KM).applyQuaternion(local)
      if (delta.length() > star + radius) {
        const source = { x: delta.x, y: delta.y, z: delta.z, radius: star }
        bodies.length = 0
        const add = (id: string, marker: THREE.Object3D | undefined) => {
          if (!marker || target === marker || id === 'sun' || !marker.visible) return
          const km = marker.userData.physicalRadiusKm
          if (typeof km !== 'number' || !(km > 0)) return
          const offset = light?.casters.get(id)
          if (!offset) instantaneous.push(id)
          addOffset(delta.copy(marker.position), offset).sub(target.position).multiplyScalar(AU_IN_KM).applyQuaternion(local)
          bodies.push({ x: delta.x, y: delta.y, z: delta.z, radius: km })
        }
        if (light) for (const id of light.candidates) add(id, markers.get(id))
        else for (const [id, marker] of markers) add(id, marker)
        if (bodies.length) field = createEclipseField(radius, source, bodies)
        if (field) state = {
          candidates: field.count, omitted: field.omitted, instantaneous,
          lightTime: instantaneous.length === 0 ? 'retarded' : instantaneous.length > bodies.length ? 'instantaneous' : 'partial',
        }
      }
    }
    if (field || globe.userData.observedEclipse) globe.setEclipse(field)
    globe.userData.observedEclipse = state
    // Orbcraft's single-scattering air (planetSurface3d) does not see a caster's shadow in the air column: in totality it
    // would fill the umbra with daylight skylight. It is suspended while a shadow can fall here and restored after.
    const air = globe.userData.observedAir as PlanetObject['atmosphere'] | undefined
    if (air) {
      const want = field ? null : air
      if (globe.atmosphere !== want) globe.setAtmosphere(want)
    }
  }
}
