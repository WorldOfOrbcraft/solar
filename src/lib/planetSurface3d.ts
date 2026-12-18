import { definePlanet, type QualityPreset } from '@dajiaohuang/orbcraft'
import { bodyPreset } from '@dajiaohuang/orbcraft/geodesy/bodies'
import { createGasPlanet } from '@dajiaohuang/orbcraft/procedural'
import { EARTH_ATMOSPHERE, PlanetObject } from '@dajiaohuang/orbcraft/three/planet'
import { createStellarObject } from '@dajiaohuang/orbcraft/three/stellar'
import { gasSurfaceRecipe } from './gasSurfaceRecipes'
import { canCarryObservedSurface } from './observedBodies'
import type { CelestialBody, RenderQuality } from '../types'

export type PlanetSurfaceMode = 'orbcraft' | 'marker'

const surfaceQuality = {
  auto: { preset: 'performance', sphereSegments: 16 },
  balanced: { preset: 'balanced', sphereSegments: 32 },
  max: { preset: 'quality', sphereSegments: 64 },
} satisfies Record<RenderQuality, { preset: QualityPreset; sphereSegments: number }>

type BodySurface = {
  quality: RenderQuality
  /** True for a globe that exists only because the body is watched for its measured surface: a gas giant drawn as a
   * plain globe for its observed map instead of its procedural illustration, or a body whose radius came from the catalog. */
  observedGlobe: boolean
} & (
  | { kind: 'surface'; object: PlanetObject }
  | { kind: 'stellar'; object: ReturnType<typeof createStellarObject> }
  | { kind: 'gas'; object: ReturnType<typeof createGasPlanet> }
)

/** The Orbcraft planet whose globe can carry the measured image and elevation. Stars and the procedural gas giants
 * (not watched) are illustrations and take no measured layer. */
export function observedSurfaceTarget(surface: BodySurface | null | undefined): PlanetObject | undefined {
  return surface?.kind === 'surface' ? surface.object : undefined
}

/** The quality tier's own Orbcraft preset and sphere segments: the least a globe is drawn with (observedLight raises
 * the segments of a globe that is large on screen). */
export function surfaceQualityBudget(quality: RenderQuality) {
  return surfaceQuality[quality]
}

/** Elevation samples around the equator worth reading for the mesh a quality tier draws: four per vertex ring step. */
export function observedElevationDisplayWidth(quality: RenderQuality) {
  return 4 * surfaceQuality[quality].sphereSegments
}

export type PlanetSurfaceOptions = {
  /** The body is watched for its measured surface: a gas giant becomes a plain globe that can carry its observed map. */
  observed?: boolean
  /** Radius for a watched body Solar has no radius for (from `observedGlobeRadius`); never overrides Solar's own. */
  supplementRadiusKm?: number
}

/** Whether a globe for this body exists only while it is watched (see `BodySurface.observedGlobe`). */
export function wantsObservedGlobe(body: CelestialBody, options: PlanetSurfaceOptions) {
  if (!options.observed || body.kind === 'star') return false
  return !!gasSurfaceRecipe(body) || (!body.radiusKm && !!options.supplementRadiusKm && canCarryObservedSurface(body))
}

export function createPlanetSurface(body: CelestialBody, quality: RenderQuality, options: PlanetSurfaceOptions = {}): BodySurface | null {
  const budget = surfaceQuality[quality]
  const observedGlobe = wantsObservedGlobe(body, options)
  const radiusKm = body.radiusKm || (observedGlobe ? options.supplementRadiusKm : undefined)
  if (!radiusKm) return null
  if (body.kind === 'star') {
    const object = createStellarObject({ kind: 'stellar', appearance: 'photosphere', color: body.color }, 10, budget)
    return { kind: 'stellar', object, quality, observedGlobe: false }
  }
  const gas = gasSurfaceRecipe(body)
  if (gas && !observedGlobe) {
    const object = createGasPlanet(gas, budget.preset)
    return { kind: 'gas', object, quality, observedGlobe: false }
  }
  if (!canCarryObservedSurface(body) || (body.kind === 'asteroid' && !observedGlobe)) return null
  // OPAL has already been remapped to planetocentric latitude. Keep image
  // directions fixed and intersect the radial vector with the PCK figure.
  // A uniform Y scale would move every feature at intermediate latitudes.
  const axes = gas ? bodyPreset(body.naifId ?? body.id)?.radii : undefined
  const reference = axes ? Math.max(...axes) : radiusKm * 1_000
  const surface = new PlanetObject(definePlanet({
    id: body.id,
    name: body.name,
    radiusM: reference,
    coordinates: 'body-fixed-east-north-degrees',
  }))
  // Evenly lit in the body color until observedLight has the Sun direction (and, for the globe's turn, the IAU pole):
  // it then lights a globe that carries a measured image and keeps a plain marker globe evenly lit. The marker parent
  // owns display scale and position; observedLight owns this object's rotation. Terrain and vectors use Orbcraft's
  // body-fixed Y north, X toward 90° E and Z toward 0° E.
  if (axes) surface.setReferenceAxes([axes[0] / reference, axes[1] / reference, axes[2] / reference])
  surface.setStyle(0, 1, false)
  surface.setBaseColor(body.color)
  surface.setQuality(budget)
  // Earth only: single-scattering Rayleigh/Mie air with Orbcraft's default clear-sky coefficients (Bruneton & Neyret
  // 2008). It acts in solar photometry alone, so an evenly lit marker globe is unchanged; other bodies wait for sourced
  // coefficients. The sun glint's water mask arrives with each colour level (observedSurfaceLoader). The air ignores a
  // moon's shadow, so observedShadow suspends it while a shadow can fall on the globe.
  if (isEarth(body)) {
    surface.setAtmosphere(EARTH_ATMOSPHERE)
    surface.userData.observedAir = EARTH_ATMOSPHERE
  }
  return { kind: 'surface', object: surface, quality, observedGlobe }
}

function isEarth(body: CelestialBody) {
  return body.naifId === 399 || body.id === 'earth'
}
