import { definePlanet, type QualityPreset } from '@dajiaohuang/orbcraft'
import { PlanetObject } from '@dajiaohuang/orbcraft/three'
import type { CelestialBody, RenderQuality } from '../types'

export type PlanetSurfaceMode = 'orbcraft' | 'marker'

const surfaceQuality = {
  auto: { preset: 'performance', sphereSegments: 16 },
  balanced: { preset: 'balanced', sphereSegments: 32 },
  max: { preset: 'quality', sphereSegments: 64 },
} satisfies Record<RenderQuality, { preset: QualityPreset; sphereSegments: number }>

export function setPlanetSurfaceQuality(surface: PlanetObject, quality: RenderQuality) {
  surface.setQuality(surfaceQuality[quality])
}

export function createPlanetSurface(body: CelestialBody, quality: RenderQuality) {
  if ((body.kind !== 'planet' && body.kind !== 'dwarfPlanet' && body.kind !== 'moon') || !body.radiusKm) return null
  const surface = new PlanetObject(definePlanet({
    id: body.id,
    name: body.name,
    radiusM: body.radiusKm * 1_000,
    coordinates: 'body-fixed-east-north-degrees',
  }))
  // Solar's markers have an unlit body color. The marker parent owns display
  // scale and position. Any future terrain or vectors use Orbcraft's body-fixed
  // Y north, X east and Z prime meridian, independent of the inertial frame.
  surface.setStyle(0, 1, false)
  surface.setBaseColor(body.color)
  setPlanetSurfaceQuality(surface, quality)
  return surface
}
