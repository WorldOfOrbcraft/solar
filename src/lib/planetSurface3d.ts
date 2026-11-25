import { definePlanet, type QualityPreset } from '@dajiaohuang/orbcraft'
import { createGasPlanet } from '@dajiaohuang/orbcraft/procedural'
import { PlanetObject } from '@dajiaohuang/orbcraft/three/planet'
import { createStellarObject } from '@dajiaohuang/orbcraft/three/stellar'
import { gasSurfaceRecipe } from './gasSurfaceRecipes'
import type { CelestialBody, RenderQuality } from '../types'

export type PlanetSurfaceMode = 'orbcraft' | 'marker'

const surfaceQuality = {
  auto: { preset: 'performance', sphereSegments: 16 },
  balanced: { preset: 'balanced', sphereSegments: 32 },
  max: { preset: 'quality', sphereSegments: 64 },
} satisfies Record<RenderQuality, { preset: QualityPreset; sphereSegments: number }>

type BodySurface = { quality: RenderQuality } & (
  | { kind: 'surface'; object: PlanetObject }
  | { kind: 'stellar'; object: ReturnType<typeof createStellarObject> }
  | { kind: 'gas'; object: ReturnType<typeof createGasPlanet> }
)

export function createPlanetSurface(body: CelestialBody, quality: RenderQuality): BodySurface | null {
  const budget = surfaceQuality[quality]
  if (!body.radiusKm) return null
  if (body.kind === 'star') {
    const object = createStellarObject({ kind: 'stellar', appearance: 'photosphere', color: body.color }, 10, budget)
    return { kind: 'stellar', object, quality }
  }
  const gas = gasSurfaceRecipe(body)
  if (gas) {
    const object = createGasPlanet(gas, budget.preset)
    return { kind: 'gas', object, quality }
  }
  if (body.kind !== 'planet' && body.kind !== 'dwarfPlanet' && body.kind !== 'moon') return null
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
  surface.setQuality(budget)
  return { kind: 'surface', object: surface, quality }
}
